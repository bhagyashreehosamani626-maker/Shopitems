import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  fetchSignInMethodsForEmail,
  linkWithCredential,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  User
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  enableNetwork,
  memoryLocalCache,
  Firestore,
  DocumentReference,
  DocumentSnapshot,
  DocumentData,
  doc,
  getDoc,
  getDocFromServer
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export const app: FirebaseApp =
  getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

export const auth: Auth = getAuth(app);

export function isFirestoreConfigured(): boolean {
  return Boolean((firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId);
}

function createFirestoreInstance(): Firestore {
  const databaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || undefined;
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        localCache: memoryLocalCache()
      },
      databaseId
    );
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

export const db: Firestore = createFirestoreInstance();

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof error === 'object' && error !== null ? String((error as any).code || '') : '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('could not reach cloud firestore backend')
  );
}

export function isTargetIdCollisionError(error: unknown): boolean {
  if (!error) return false;
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return msg.includes('target id already exists');
}

export async function ensureFirestoreOnline(fbUser?: User | null): Promise<void> {
  const activeUser = fbUser ?? auth.currentUser;
  if (activeUser) {
    await activeUser.getIdToken().catch(() => {});
  }
}

export async function getDocResilient<T = DocumentData>(
  ref: DocumentReference<T>,
  maxRetries = 3
): Promise<DocumentSnapshot<T>> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await getDoc(ref);
    } catch (error) {
      lastError = error;
      const offline = isFirestoreOfflineError(error);
      const targetCollision = isTargetIdCollisionError(error);
      if (!offline && !targetCollision) {
        throw error;
      }
      if (offline && typeof navigator !== 'undefined' && navigator.onLine === false) {
        break;
      }
      if (attempt < maxRetries) {
        if (offline) {
          await enableNetwork(db).catch(() => {});
        }
        await ensureFirestoreOnline();
        await new Promise(resolve => setTimeout(resolve, (targetCollision ? 150 : 350) * (attempt + 1)));
        continue;
      }
    }
  }
  if (isFirestoreOfflineError(lastError)) {
    throw new Error(
      'Unable to reach FreshKeep cloud database because your connection appears offline. Please check your internet connection and try again.'
    );
  }
  if (isTargetIdCollisionError(lastError)) {
    throw new Error(
      'Cloud database session collided while syncing. Please try that action once more.'
    );
  }
  throw lastError;
}

let authTransitionDepth = 0;

export function beginAuthTransition(): void {
  authTransitionDepth += 1;
}

export function endAuthTransition(): void {
  authTransitionDepth = Math.max(0, authTransitionDepth - 1);
}

export function isAuthTransitionActive(): boolean {
  return authTransitionDepth > 0;
}

async function withAuthNetworkRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const code = String(err?.code || '');
      if (code !== 'auth/network-request-failed' || attempt >= maxRetries) {
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, 450 * (attempt + 1)));
    }
  }
  throw lastError;
}

const AUTH_NETWORK_ERROR_MESSAGE =
  'Network connection error while contacting authentication service. Please check your internet connection and try again, or click "Sign In with Google".';

export async function signInWithGoogleAccount(
  forceSelectAccount = true,
  loginHint?: string
): Promise<User> {
  try {
    const provider = new GoogleAuthProvider();
    const customParameters: Record<string, string> = {};
    if (forceSelectAccount) {
      customParameters.prompt = 'select_account';
    }
    if (loginHint && loginHint.trim()) {
      customParameters.login_hint = loginHint.trim();
    }
    if (Object.keys(customParameters).length > 0) {
      provider.setCustomParameters(customParameters);
    }

    const result = await signInWithPopup(auth, provider);
    void syncRegisteredEmailHash(result.user);
    return result.user;
  } catch (err: any) {
    const code = err?.code || '';
    const msg = String(err?.message || '').toLowerCase();
    if (
      code === 'auth/internal-error' ||
      msg.includes('403') ||
      msg.includes('access_denied') ||
      msg.includes('verification') ||
      msg.includes('unverified')
    ) {
      throw new Error(
        'Google sign-in verification is pending for this Firebase project. Please sign in or register using your Email & Password below for instant access.'
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Popup was blocked by your browser. Please allow popups for this site and click Sign In again.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in popup was closed before completing login.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'This app domain is not yet authorized for Google sign-in. Please reopen the preview or verify Firebase Auth authorized domains.'
      );
    }
    if (code === 'auth/network-request-failed') {
      throw new Error(
        'Network connection error while contacting Google sign-in. Please check your internet connection and try again.'
      );
    }
    throw err;
  }
}

export async function syncRegisteredEmailHash(
  fbUser: User | null,
  action: 'add' | 'remove' = 'add'
): Promise<void> {
  if (!fbUser?.email) return;
  try {
    const token = await fbUser.getIdToken();
    if (!token) return;
    await fetch('/api/auth/sync-registered-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'FreshTrack',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ action })
    });
  } catch {
    // non-blocking helper
  }
}

async function checkEmailRegisteredWithProvidersOnServer(
  email: string
): Promise<{ registered: boolean; providers: string[] }> {
  try {
    const resp = await fetch('/api/auth/check-email-registered', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'FreshTrack'
      },
      body: JSON.stringify({ email: email.trim().toLowerCase() })
    });
    if (!resp.ok) return { registered: false, providers: [] };
    const data = (await resp.json()) as { registered?: boolean; providers?: string[] };
    return {
      registered: Boolean(data.registered),
      providers: Array.isArray(data.providers) ? data.providers : []
    };
  } catch {
    return { registered: false, providers: [] };
  }
}

export async function checkEmailRegisteredOnServer(email: string): Promise<boolean> {
  const res = await checkEmailRegisteredWithProvidersOnServer(email);
  return res.registered;
}

export async function checkFirebaseEmailStatus(
  emailRaw: string
): Promise<{ exists: boolean; providers: string[] }> {
  const cleanEmail = emailRaw.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { exists: false, providers: [] };
  }
  const [sdkMethods, serverStatus] = await Promise.all([
    fetchSignInMethodsForEmail(auth, cleanEmail).catch(() => [] as string[]),
    checkEmailRegisteredWithProvidersOnServer(cleanEmail)
  ]);
  const providers = Array.from(new Set([...sdkMethods, ...serverStatus.providers].filter(Boolean)));
  return {
    exists: sdkMethods.length > 0 || serverStatus.registered || providers.length > 0,
    providers
  };
}

export async function signInWithEmailAndPasswordAccount(
  emailRaw: string,
  password: string
): Promise<User> {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Invalid email. This email is not registered.');
  }
  if (!password) {
    throw new Error('Please enter your password.');
  }

  try {
    const result = await withAuthNetworkRetry(() =>
      signInWithEmailAndPassword(auth, email, password)
    );
    void syncRegisteredEmailHash(result.user, 'add');
    return result.user;
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/network-request-failed') {
      const netErr = new Error(AUTH_NETWORK_ERROR_MESSAGE);
      (netErr as any).code = 'auth/network-request-failed';
      throw netErr;
    }
    if (
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email' ||
      code === 'auth/user-disabled'
    ) {
      throw new Error('Invalid email. This email is not registered.');
    }
    if (code === 'auth/wrong-password' || code === 'auth/missing-password') {
      const wrongErr = new Error('Incorrect password. Please try again.');
      (wrongErr as any).code = 'auth/existing-email-wrong-password';
      throw wrongErr;
    }
    if (code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials') {
      const serverStatus = await checkEmailRegisteredWithProvidersOnServer(email);
      if (
        serverStatus.providers.includes('google.com') &&
        !serverStatus.providers.includes('password')
      ) {
        const googleErr = new Error(
          'This email uses Google Sign-In and has no password set yet. Click "Sign In with Google" below or use Reset / Set Password.'
        );
        (googleErr as any).code = 'auth/google-account-only';
        throw googleErr;
      }
      if (serverStatus.registered) {
        const wrongErr = new Error('Incorrect password. Please try again.');
        (wrongErr as any).code = 'auth/existing-email-wrong-password';
        throw wrongErr;
      }
      throw new Error('Invalid email. This email is not registered.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Too many failed sign-in attempts. Please wait a moment and try again.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password).'
      );
    }
    throw new Error(err?.message || 'Unable to sign in. Please verify your email and password.');
  }
}

function buildExistingAccountPasswordError(
  email: string,
  knownProviders: string[],
  flowMode: 'create' | 'join' = 'create'
): Error {
  if (knownProviders.includes('google.com') && !knownProviders.includes('password')) {
    const googleErr = new Error(
      `This email (${email}) uses Google Sign-In and has no password set yet. Click "Continue with Google" below to sign in and ${
        flowMode === 'create' ? 'create your household' : 'join the household'
      } (or send a password setup email).`
    );
    (googleErr as any).code = 'auth/google-account-only';
    return googleErr;
  }
  const msg = knownProviders.includes('password')
    ? flowMode === 'create'
      ? `An account already exists for ${email}, and the password entered does not match that existing account. Enter your existing password, click "Continue with Google", or reset your password below.`
      : 'Incorrect password. Please try again.'
    : `An account already exists for ${email} (with a different password or Google Sign-In). Enter your existing password, click "Continue with Google", or reset your password below.`;
  const wrongPassErr = new Error(msg);
  (wrongPassErr as any).code = 'auth/existing-email-wrong-password';
  return wrongPassErr;
}

export async function registerWithEmailAndPasswordAccount(
  emailRaw: string,
  password: string,
  displayName?: string,
  knownProviders: string[] = [],
  flowMode: 'create' | 'join' = 'create'
): Promise<{ user: User; createdNewAuthUser: boolean }> {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!password || password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  try {
    const result = await withAuthNetworkRetry(() =>
      createUserWithEmailAndPassword(auth, email, password)
    );
    if (displayName && displayName.trim()) {
      await updateProfile(result.user, { displayName: displayName.trim().slice(0, 100) }).catch(
        () => {}
      );
    }
    await sendEmailVerification(result.user).catch(() => {});
    await syncRegisteredEmailHash(result.user, 'add');
    return { user: result.user, createdNewAuthUser: true };
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/network-request-failed') {
      const netErr = new Error(AUTH_NETWORK_ERROR_MESSAGE);
      (netErr as any).code = 'auth/network-request-failed';
      throw netErr;
    }
    if (code === 'auth/email-already-in-use') {
      if (knownProviders.includes('google.com') && !knownProviders.includes('password')) {
        throw buildExistingAccountPasswordError(email, knownProviders, flowMode);
      }
      // Existing Firebase Auth user: authenticate with their existing password instead of creating a duplicate account
      try {
        const signInRes = await withAuthNetworkRetry(() =>
          signInWithEmailAndPassword(auth, email, password)
        );
        await syncRegisteredEmailHash(signInRes.user, 'add');
        return { user: signInRes.user, createdNewAuthUser: false };
      } catch (signInErr: any) {
        const sCode = String(signInErr?.code || '');
        if (sCode === 'auth/network-request-failed') {
          const netErr = new Error(AUTH_NETWORK_ERROR_MESSAGE);
          (netErr as any).code = 'auth/network-request-failed';
          throw netErr;
        }
        if (sCode === 'auth/too-many-requests') {
          const rateErr = new Error(
            'Too many failed sign-in attempts. Please wait a moment and try again.'
          );
          (rateErr as any).code = 'auth/existing-email-wrong-password';
          throw rateErr;
        }
        throw buildExistingAccountPasswordError(email, knownProviders, flowMode);
      }
    }
    if (code === 'auth/weak-password') {
      throw new Error('Password must be at least 6 characters long.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Please enter a valid email address.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password).'
      );
    }
    throw new Error(err?.message || 'Could not register account. Please try again.');
  }
}

export async function authenticateForCreateOrJoinAccount(
  emailRaw: string,
  password: string,
  displayName?: string,
  knownExists = false,
  knownProviders: string[] = [],
  flowMode: 'create' | 'join' = 'create'
): Promise<{ user: User; createdNewAuthUser: boolean }> {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid email address.');
  }

  // If the email isn't confirmed to have a password provider, register first (automatically signs in if email-already-in-use)
  if (!knownExists || !knownProviders.includes('password')) {
    if (knownExists && knownProviders.includes('google.com') && !knownProviders.includes('password')) {
      throw buildExistingAccountPasswordError(email, knownProviders, flowMode);
    }
    return registerWithEmailAndPasswordAccount(
      email,
      password,
      displayName,
      knownProviders,
      flowMode
    );
  }

  if (!password) {
    throw new Error('Please enter your existing password.');
  }

  try {
    const signInRes = await withAuthNetworkRetry(() =>
      signInWithEmailAndPassword(auth, email, password)
    );
    await syncRegisteredEmailHash(signInRes.user, 'add');
    return { user: signInRes.user, createdNewAuthUser: false };
  } catch (signInErr: any) {
    const sCode = String(signInErr?.code || '');
    if (sCode === 'auth/network-request-failed') {
      const netErr = new Error(AUTH_NETWORK_ERROR_MESSAGE);
      (netErr as any).code = 'auth/network-request-failed';
      throw netErr;
    }
    if (sCode === 'auth/too-many-requests') {
      const rateErr = new Error(
        'Too many failed sign-in attempts. Please wait a moment and try again.'
      );
      (rateErr as any).code = 'auth/existing-email-wrong-password';
      throw rateErr;
    }
    if (sCode === 'auth/operation-not-allowed') {
      throw new Error(
        'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password).'
      );
    }

    if (
      sCode === 'auth/user-not-found' ||
      sCode === 'auth/invalid-credential' ||
      sCode === 'auth/invalid-login-credentials'
    ) {
      if (password.length < 6) {
        // Distinguish stale local cache (nonexistent user) from an existing password account
        try {
          const probeRes = await withAuthNetworkRetry(() =>
            createUserWithEmailAndPassword(auth, email, password)
          );
          await syncRegisteredEmailHash(probeRes.user, 'add');
          return { user: probeRes.user, createdNewAuthUser: true };
        } catch (probeErr: any) {
          const pCode = String(probeErr?.code || '');
          if (pCode === 'auth/weak-password') {
            throw new Error('Password must be at least 6 characters long.');
          }
          if (pCode === 'auth/network-request-failed') {
            const netErr = new Error(AUTH_NETWORK_ERROR_MESSAGE);
            (netErr as any).code = 'auth/network-request-failed';
            throw netErr;
          }
          if (pCode !== 'auth/email-already-in-use') {
            throw new Error(probeErr?.message || 'Could not register account. Please try again.');
          }
        }
      } else {
        // Fallback: if local email cache was stale (e.g. account deleted in Firebase Console), create the account cleanly
        try {
          const regRes = await withAuthNetworkRetry(() =>
            createUserWithEmailAndPassword(auth, email, password)
          );
          if (displayName && displayName.trim()) {
            await updateProfile(regRes.user, {
              displayName: displayName.trim().slice(0, 100)
            }).catch(() => {});
          }
          await sendEmailVerification(regRes.user).catch(() => {});
          await syncRegisteredEmailHash(regRes.user, 'add');
          return { user: regRes.user, createdNewAuthUser: true };
        } catch (regErr: any) {
          const rCode = String(regErr?.code || '');
          if (rCode === 'auth/network-request-failed') {
            const netErr = new Error(AUTH_NETWORK_ERROR_MESSAGE);
            (netErr as any).code = 'auth/network-request-failed';
            throw netErr;
          }
          if (rCode !== 'auth/email-already-in-use') {
            if (rCode === 'auth/weak-password') {
              throw new Error('Password must be at least 6 characters long.');
            }
            if (rCode === 'auth/operation-not-allowed') {
              throw new Error(
                'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password).'
              );
            }
            throw new Error(regErr?.message || 'Could not register account. Please try again.');
          }
        }
      }
    }

    throw buildExistingAccountPasswordError(email, knownProviders, flowMode);
  }
}

export async function linkPasswordToSignedInGoogleUser(
  fbUser: User,
  emailRaw: string,
  password: string
): Promise<void> {
  const email = emailRaw.trim().toLowerCase();
  if (!fbUser || !email || !password || password.length < 6) return;
  if ((fbUser.email || '').trim().toLowerCase() !== email) return;
  if (fbUser.providerData.some(p => p.providerId === 'password')) return;
  try {
    const cred = EmailAuthProvider.credential(email, password);
    await linkWithCredential(fbUser, cred);
    await syncRegisteredEmailHash(fbUser, 'add');
  } catch {
    // Non-fatal: Google login succeeded even if credential linking is declined or already linked
  }
}

export async function deleteJustCreatedAuthUser(fbUser: User): Promise<boolean> {
  try {
    await syncRegisteredEmailHash(fbUser, 'remove');
    await deleteUser(fbUser);
    return true;
  } catch {
    await syncRegisteredEmailHash(fbUser, 'add');
    await firebaseSignOut(auth).catch(() => {});
    return false;
  }
}

export async function signOutFirebase(): Promise<void> {
  await firebaseSignOut(auth);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreOfflineError(error)) {
    throw new Error(
      'Unable to reach FreshKeep cloud database because your connection appears offline. Please check your internet connection and try again.'
    );
  }
  if (isTargetIdCollisionError(error)) {
    throw new Error(
      'Cloud database session collided while syncing. Please try that action once more.'
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: message,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map(provider => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL
        })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      connectionTested = true;
      return true;
    } catch (error) {
      if (!isFirestoreOfflineError(error)) {
        // Permission denied on nonexistent test doc confirms server reachability
        connectionTested = true;
        return true;
      }
      if (attempt === 0) {
        await enableNetwork(db).catch(() => {});
        await new Promise(resolve => setTimeout(resolve, 1200));
        continue;
      }
      return false;
    }
  }
  return false;
}
