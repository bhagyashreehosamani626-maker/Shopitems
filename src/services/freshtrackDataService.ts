import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  runTransaction,
  writeBatch,
  query,
  where,
  serverTimestamp,
  Unsubscribe
} from 'firebase/firestore';
import { User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  db,
  ensureFirestoreOnline,
  getDocResilient,
  OperationType,
  handleFirestoreError
} from './firebaseClient';
import type { NotificationRunResult, PurchaseEntryPayload } from './apiClient';
import {
  AppUser,
  ConsumptionLog,
  EmailDispatchLog,
  ExpirySource,
  FoodCategory,
  FoodItem,
  FreshnessRule,
  GroceryMasterItem,
  HouseholdInfo,
  HouseholdMember,
  HouseholdMemberRole,
  NotificationRecord,
  PurchaseLog,
  Recipe,
  ShoppingItem,
  StorageLocation,
  WasteReason,
  WasteRecord
} from '../types';
import {
  buildSeedMasterItems,
  buildSeedFreshnessRules
} from '../data/masterDefaults';
import { SAMPLE_PRESET_FOOD_ITEMS } from '../data/mockData';
import { calculateDaysRemaining } from '../utils/expiryCalculator';

export type { NotificationRunResult, PurchaseEntryPayload };

export const ACCESS_DENIED_MESSAGE =
  'Access Denied! Your email address is not authorized for this household. Please contact the household owner.';

const DEFAULT_AVATAR =
  '/assets/aistudio/WhatsApp_Image_2026-12-03_at_9.44.13_PM_8e880a32.jpeg';

const INVITE_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase().slice(0, 150);
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

function todayIsoDate(): string {
  return new Date().toISOString().split('T')[0];
}

function toIsoTimestamp(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as any).toDate === 'function') {
    return (value as any).toDate().toISOString();
  }
  return new Date().toISOString();
}

function cleanPayload<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

function hashDigestId(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(36);
  const part2 = (h2 >>> 0).toString(36);
  return `${part1}${part2}`;
}

function buildEmailDedupDocId(
  householdId: string,
  recipientEmail: string,
  sentDate: string,
  digestKey: string,
  mode: 'live' | 'queued'
): string {
  const cleanDate = sentDate.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 12);
  const digest = hashDigestId(`${householdId}|${recipientEmail.toLowerCase()}|${sentDate}|${digestKey}|${mode}`);
  return `dedup_${cleanDate}_${mode}_${digest}`.slice(0, 128);
}

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidInviteCodeFormat(code: string): boolean {
  return /^FRESH-[A-Z0-9]{6}$/.test(code);
}

export interface HouseholdInviteRecord {
  inviteCode: string;
  householdId: string;
  householdName: string;
  adminUserId: string;
  active: boolean;
}

export interface CreateHouseholdInput {
  name: string;
  notificationEmail?: string;
  relation?: string;
  householdName?: string;
  householdSize?: number;
  currency?: string;
  expiryWarningDays?: number;
  additionalMemberEmails?: string[];
}

export interface JoinHouseholdInput {
  name?: string;
  notificationEmail?: string;
  relation?: string;
  expiryWarningDays?: number;
}

export interface HouseholdWorkspaceCallbacks {
  onHousehold?: (household: HouseholdInfo) => void;
  onUser?: (user: AppUser) => void;
  onMembers: (members: HouseholdMember[]) => void;
  onMasterItems: (items: GroceryMasterItem[]) => void;
  onFreshnessRules: (rules: FreshnessRule[]) => void;
  onInventory: (items: FoodItem[]) => void;
  onPurchaseLogs: (logs: PurchaseLog[]) => void;
  onConsumptionLogs: (logs: ConsumptionLog[]) => void;
  onWasteRecords: (records: WasteRecord[]) => void;
  onShoppingItems: (items: ShoppingItem[]) => void;
  onNotifications: (notifications: NotificationRecord[]) => void;
  onCustomRecipes: (recipes: Recipe[]) => void;
  onEmailLogs: (logs: EmailDispatchLog[]) => void;
  onAccessRevoked?: () => void;
}

export interface PurchaseEntryInput extends PurchaseEntryPayload {}

export interface QuantityAdjustmentInput {
  inventoryItem: FoodItem;
  consumedQuantity: number;
  newlyPurchasedQuantity: number;
  date: string;
  notes?: string;
}

function buildAppUserFromDocs(
  uid: string,
  fbUser: FirebaseUser | null,
  userData: Record<string, any>,
  householdData: Record<string, any>,
  memberData?: Record<string, any>
): { user: AppUser; household: HouseholdInfo } {
  const householdId = String(householdData.householdId || userData.householdId);
  const inviteCode = String(householdData.inviteCode || '');
  const householdName = String(householdData.name || 'Shared Household');
  const maxMembers = Math.min(25, Math.max(1, Number(householdData.maxMembers || userData.householdSize || 4)));
  const currency = String(householdData.currency || userData.currency || '₹');
  const referenceDate =
    typeof householdData.referenceDate === 'string' && householdData.referenceDate.length >= 8
      ? householdData.referenceDate
      : todayIsoDate();

  const isAdmin =
    householdData.adminUserId === uid || memberData?.memberRole === 'household_admin';

  const household: HouseholdInfo = {
    householdId,
    name: householdName,
    inviteCode,
    adminUserId: String(householdData.adminUserId || uid),
    maxMembers,
    currency,
    referenceDate,
    createdAt: toIsoTimestamp(householdData.createdAt)
  };

  const user: AppUser = {
    id: uid,
    householdId,
    householdName,
    inviteCode,
    memberRole: isAdmin ? 'household_admin' : 'member',
    name: String(userData.name || memberData?.name || fbUser?.displayName || 'Household User'),
    email: String(userData.email || memberData?.email || fbUser?.email || ''),
    notificationEmail: String(
      userData.notificationEmail || memberData?.notificationEmail || userData.email || fbUser?.email || ''
    ),
    emailNotificationsEnabled: userData.emailNotificationsEnabled !== false,
    role: (userData.role || 'Household') as AppUser['role'],
    householdSize: maxMembers,
    currency,
    expiryWarningDays: Math.min(30, Math.max(1, Number(userData.expiryWarningDays || 1))),
    lowStockThreshold: Math.max(0, Number(userData.lowStockThreshold ?? 1)),
    notifyOnDayOfExpiry: userData.notifyOnDayOfExpiry !== false,
    notifyOnExpired: userData.notifyOnExpired !== false,
    browserNotificationsEnabled: Boolean(userData.browserNotificationsEnabled),
    avatar: String(userData.avatar || fbUser?.photoURL || DEFAULT_AVATAR),
    authProvider: fbUser?.providerData?.some(p => p.providerId === 'google.com') ? 'google' : 'local'
  };

  return { user, household };
}

async function commitBatchedWrites(ops: Array<(batch: ReturnType<typeof writeBatch>) => void>): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const op of slice) {
      op(batch);
    }
    await batch.commit();
  }
}

export const FreshTrackDataService = {
  async generateUniqueInviteCode(): Promise<string> {
    await ensureFirestoreOnline(auth.currentUser);
    for (let attempt = 0; attempt < 20; attempt++) {
      let suffix = '';
      for (let i = 0; i < 6; i++) {
        suffix += INVITE_CODE_CHARS[Math.floor(Math.random() * INVITE_CODE_CHARS.length)];
      }
      const code = `FRESH-${suffix}`;
      const ref = doc(db, 'household_invites', code);
      try {
        const snap = await getDocResilient(ref);
        if (!snap.exists()) {
          return code;
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `household_invites/${code}`);
      }
    }
    throw new Error('Could not generate a unique invite code. Please try again.');
  },

  async lookupInviteCode(inviteCodeRaw: string): Promise<HouseholdInviteRecord> {
    const code = normalizeInviteCode(inviteCodeRaw);
    if (!isValidInviteCodeFormat(code)) {
      throw new Error(
        'Invalid invite code format. Please enter a 12-character code like FRESH-7K4M2P.'
      );
    }

    await ensureFirestoreOnline(auth.currentUser);
    const path = `household_invites/${code}`;
    let snap;
    try {
      snap = await getDocResilient(doc(db, 'household_invites', code));
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (!snap.exists()) {
      throw new Error(
        `No household found for invite code "${code}". Ask your household admin to verify the current code.`
      );
    }
    const data = snap.data();
    if (!data.active) {
      throw new Error(
        `Invite code "${code}" is no longer active because a newer code was generated.`
      );
    }

    return {
      inviteCode: code,
      householdId: String(data.householdId),
      householdName: String(data.householdName || 'Shared Household'),
      adminUserId: String(data.adminUserId),
      active: Boolean(data.active)
    };
  },

  async isEmailInvited(email: string): Promise<boolean> {
    const cleanEmail = normalizeEmailKey(email);
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) return false;
    await ensureFirestoreOnline(auth.currentUser);
    try {
      const snap = await getDocResilient(doc(db, 'invited_emails', cleanEmail));
      if (snap.exists()) return true;
    } catch {
      // ignore
    }
    return false;
  },

  async backfillHouseholdEmailAuthorizations(
    householdId: string,
    hhData: Record<string, any>,
    ownerUid: string,
    ownerEmail: string
  ): Promise<void> {
    if (!ownerEmail || !EMAIL_REGEX.test(ownerEmail)) return;
    const ownerAuthRef = doc(db, 'households', householdId, 'authorized_emails', ownerEmail);
    try {
      const existingOwnerAuth = await getDocResilient(ownerAuthRef);
      if (existingOwnerAuth.exists()) return;

      const inviteCode = String(hhData.inviteCode || '');
      const householdName = String(hhData.name || 'Shared Household').slice(0, 100);
      if (!isValidInviteCodeFormat(inviteCode)) return;

      const todayDate = todayIsoDate();
      const membersSnap = await getDocs(
        query(collection(db, 'households', householdId, 'members'), where('householdId', '==', householdId))
      );

      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      const seen = new Set<string>();

      const addAuthOps = (emailRaw: string, role: HouseholdMemberRole) => {
        const em = normalizeEmailKey(emailRaw);
        if (!em || !EMAIL_REGEX.test(em) || seen.has(em)) return;
        seen.add(em);
        ops.push(b =>
          b.set(
            doc(db, 'households', householdId, 'authorized_emails', em),
            cleanPayload({
              email: em,
              householdId,
              inviteCode,
              memberRole: role,
              addedBy: ownerUid,
              addedDate: todayDate
            })
          )
        );
        if (role !== 'household_admin') {
          ops.push(b =>
            b.set(
              doc(db, 'invited_emails', em),
              cleanPayload({
                email: em,
                householdId,
                householdName,
                inviteCode,
                adminUserId: ownerUid,
                addedDate: todayDate
              })
            )
          );
        }
      };

      addAuthOps(ownerEmail, 'household_admin');
      for (const mDoc of membersSnap.docs) {
        const m = mDoc.data() as HouseholdMember;
        if (m.email) {
          addAuthOps(m.email, m.memberRole === 'household_admin' ? 'household_admin' : 'member');
        }
      }

      if (ops.length > 0) {
        await commitBatchedWrites(ops);
      }
    } catch {
      // non-fatal background upgrade
    }
  },

  async getUserHouseholdContext(
    fbUser: FirebaseUser
  ): Promise<{ user: AppUser; household: HouseholdInfo } | null> {
    if (!auth.currentUser || auth.currentUser.uid !== fbUser.uid) {
      return null;
    }
    await ensureFirestoreOnline(fbUser);
    if (!auth.currentUser || auth.currentUser.uid !== fbUser.uid) {
      return null;
    }
    const uid = fbUser.uid;
    const authEmail = normalizeEmailKey(fbUser.email || '');
    const userPath = `users/${uid}`;
    let userSnap;
    try {
      userSnap = await getDocResilient(doc(db, 'users', uid));
    } catch (error) {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
      handleFirestoreError(error, OperationType.GET, userPath);
    }

    if (!userSnap.exists()) {
      return null;
    }

    const userData = userSnap.data();
    const householdId = typeof userData.householdId === 'string' ? userData.householdId : '';
    if (!householdId) {
      return null;
    }

    const memberPath = `households/${householdId}/members/${uid}`;
    let memberSnap;
    try {
      memberSnap = await getDocResilient(doc(db, 'households', householdId, 'members', uid));
    } catch (error) {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
      handleFirestoreError(error, OperationType.GET, memberPath);
    }

    if (!memberSnap.exists()) {
      return null;
    }

    const hhPath = `households/${householdId}`;
    let hhSnap;
    try {
      hhSnap = await getDocResilient(doc(db, 'households', householdId));
    } catch (error) {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
      handleFirestoreError(error, OperationType.GET, hhPath);
    }

    if (!hhSnap.exists()) {
      return null;
    }

    const hhData = hhSnap.data();
    const memberData = memberSnap.data();
    const isAdmin = hhData.adminUserId === uid || memberData.memberRole === 'household_admin';

    if (isAdmin && authEmail) {
      void this.backfillHouseholdEmailAuthorizations(householdId, hhData, uid, authEmail);
    } else if (authEmail) {
      try {
        const authEmailSnap = await getDocResilient(
          doc(db, 'households', householdId, 'authorized_emails', authEmail)
        );
        if (authEmailSnap.exists() && authEmailSnap.data().householdId !== householdId) {
          return null;
        }
        // If authorized_emails wasn't present for member email, check whether household uses authorized_emails
        if (!authEmailSnap.exists()) {
          const memberEmail = normalizeEmailKey(String(memberData.email || userData.email || ''));
          if (memberEmail !== authEmail) {
            return null;
          }
          const anyAuthDocs = await getDocs(
            query(
              collection(db, 'households', householdId, 'authorized_emails'),
              where('householdId', '==', householdId)
            )
          ).catch(() => null);
          if (anyAuthDocs && !anyAuthDocs.empty) {
            // Household actively maintains authorized_emails and this member's email was removed
            return null;
          }
        }
      } catch {
        // Ignore transient offline error; Firestore rules still enforce membership
      }
    }

    return buildAppUserFromDocs(uid, fbUser, userData, hhData, memberData);
  },

  async acceptPendingInviteIfAuthorized(
    fbUser: FirebaseUser
  ): Promise<{ user: AppUser; household: HouseholdInfo; alreadyExisted?: boolean } | null> {
    if (!auth.currentUser || auth.currentUser.uid !== fbUser.uid) {
      return null;
    }
    const cleanEmail = normalizeEmailKey(fbUser.email || '');
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      return null;
    }
    await ensureFirestoreOnline(fbUser);

    let inviteLookupSnap;
    try {
      inviteLookupSnap = await getDocResilient(doc(db, 'invited_emails', cleanEmail));
    } catch {
      return null;
    }

    if (!inviteLookupSnap.exists()) {
      return null;
    }

    const inviteData = inviteLookupSnap.data();
    const householdId = String(inviteData.householdId || '');
    if (!householdId) return null;

    let authEmailSnap;
    try {
      authEmailSnap = await getDocResilient(
        doc(db, 'households', householdId, 'authorized_emails', cleanEmail)
      );
    } catch {
      return null;
    }

    if (!authEmailSnap.exists()) {
      return null;
    }

    const inviteCode = String(authEmailSnap.data().inviteCode || inviteData.inviteCode || '');
    if (!isValidInviteCodeFormat(inviteCode)) {
      return null;
    }

    try {
      const ctx = await this.joinHouseholdByInviteCode(fbUser, inviteCode);
      return { ...ctx, alreadyExisted: false };
    } catch {
      return null;
    }
  },

  async resolveAuthorizedHouseholdOnSignIn(
    fbUser: FirebaseUser,
    optionalInviteCode?: string
  ): Promise<{ user: AppUser; household: HouseholdInfo; alreadyExisted?: boolean }> {
    const cleanCode = optionalInviteCode ? normalizeInviteCode(optionalInviteCode) : '';
    if (cleanCode) {
      const ctx = await this.joinHouseholdByInviteCode(fbUser, cleanCode);
      return { ...ctx, alreadyExisted: false };
    }

    const existingCtx = await this.getUserHouseholdContext(fbUser);
    if (existingCtx) {
      return { ...existingCtx, alreadyExisted: true };
    }

    const invitedCtx = await this.acceptPendingInviteIfAuthorized(fbUser);
    if (invitedCtx) {
      return invitedCtx;
    }

    throw new Error(ACCESS_DENIED_MESSAGE);
  },

  async createSharedHousehold(
    fbUser: FirebaseUser,
    input: CreateHouseholdInput
  ): Promise<{ user: AppUser; household: HouseholdInfo; alreadyExisted?: boolean }> {
    await ensureFirestoreOnline(fbUser);
    if (!auth.currentUser || auth.currentUser.uid !== fbUser.uid) {
      throw new Error('Authentication session expired. Please sign in again.');
    }
    const uid = fbUser.uid;
    const cleanEmail = normalizeEmailKey(fbUser.email || '');
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      throw new Error('Your account must have a valid email address.');
    }

    // Always create a brand new household with a fresh unique invite code

    const extraList = Array.from(
      new Set(
        (input.additionalMemberEmails || [])
          .map(e => normalizeEmailKey(e))
          .filter(e => e && EMAIL_REGEX.test(e) && e !== cleanEmail)
      )
    );

    const cleanName =
      (input.name || fbUser.displayName || cleanEmail.split('@')[0] || 'Household User')
        .trim()
        .slice(0, 100) || 'Household User';
    const cleanNotifEmail =
      normalizeEmailKey(input.notificationEmail || cleanEmail) || cleanEmail;
    const cleanRelation = (input.relation || 'Primary Household Member').trim().slice(0, 50);
    const householdSize = Math.min(
      25,
      Math.max(1, Number(input.householdSize) || 4, 1 + extraList.length)
    );
    const currency = (input.currency || '₹').trim().slice(0, 8) || '₹';
    const warningDays = Math.min(30, Math.max(1, Number(input.expiryWarningDays) || 1));
    const cleanHouseholdName =
      (input.householdName || `${cleanName.split(' ')[0]}'s Household`)
        .trim()
        .slice(0, 100) || 'Shared Household';

    const householdId = genId('hh');
    const inviteCode = await this.generateUniqueInviteCode();
    const todayDate = todayIsoDate();

    const userPath = `users/${uid}`;
    let existingUserSnap;
    try {
      existingUserSnap = await getDocResilient(doc(db, 'users', uid));
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }

    const hhDocData = cleanPayload({
      householdId,
      name: cleanHouseholdName,
      inviteCode,
      adminUserId: uid,
      maxMembers: householdSize,
      currency,
      referenceDate: todayDate,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    const inviteDocData = cleanPayload({
      inviteCode,
      householdId,
      householdName: cleanHouseholdName,
      adminUserId: uid,
      active: true,
      createdAt: serverTimestamp()
    });

    const adminMemberDocData = cleanPayload({
      memberId: uid,
      userId: uid,
      householdId,
      name: cleanName,
      email: cleanEmail,
      notificationEmail: cleanNotifEmail,
      relation: cleanRelation,
      memberRole: 'household_admin' as HouseholdMemberRole,
      receiveExpiryAlerts: true,
      expiryWarningDays: warningDays,
      notifyOnDayOfExpiry: true,
      notifyOnExpired: true,
      hasAccount: true,
      addedDate: todayDate
    });

    const adminAuthorizedEmailDoc = cleanPayload({
      email: cleanEmail,
      householdId,
      inviteCode,
      memberRole: 'household_admin' as HouseholdMemberRole,
      addedBy: uid,
      addedDate: todayDate
    });

    const avatar = (fbUser.photoURL || DEFAULT_AVATAR).slice(0, 500);

    try {
      const batch1 = writeBatch(db);
      batch1.set(doc(db, 'households', householdId), hhDocData);
      batch1.set(doc(db, 'household_invites', inviteCode), inviteDocData);
      batch1.set(doc(db, 'households', householdId, 'members', uid), adminMemberDocData);
      batch1.set(doc(db, 'households', householdId, 'authorized_emails', cleanEmail), adminAuthorizedEmailDoc);

      if (existingUserSnap.exists()) {
        const existingRole = existingUserSnap.data().role;
        const allowedRoles = ['Household', 'Shared Apartment', 'Hostel', 'Restaurant'];
        const safeRole = allowedRoles.includes(existingRole) ? existingRole : 'Household';
        const rawThreshold = Number(existingUserSnap.data().lowStockThreshold ?? 1);
        const safeThreshold = Math.min(1000, Math.max(0, Number.isFinite(rawThreshold) ? rawThreshold : 1));
        batch1.update(doc(db, 'users', uid), {
          householdId,
          name: cleanName,
          notificationEmail: cleanNotifEmail,
          relation: cleanRelation,
          role: safeRole,
          householdSize,
          currency,
          emailNotificationsEnabled: true,
          expiryWarningDays: warningDays,
          lowStockThreshold: safeThreshold,
          notifyOnDayOfExpiry: true,
          notifyOnExpired: true,
          avatar,
          updatedAt: serverTimestamp()
        });
      } else {
        batch1.set(
          doc(db, 'users', uid),
          cleanPayload({
            userId: uid,
            householdId,
            name: cleanName,
            email: cleanEmail,
            notificationEmail: cleanNotifEmail,
            relation: cleanRelation,
            role: 'Household',
            householdSize,
            currency,
            emailNotificationsEnabled: true,
            expiryWarningDays: warningDays,
            lowStockThreshold: 1,
            notifyOnDayOfExpiry: true,
            notifyOnExpired: true,
            browserNotificationsEnabled: false,
            avatar,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          })
        );
      }

      await batch1.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `households/${householdId}`);
    }

    // Batch 2: Pre-invited member directory entries + authorized_emails + invited_emails + seed catalog
    try {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      let extraCount = 0;

      for (const extraEmail of extraList) {
        if (1 + extraCount >= householdSize) break;
        extraCount++;

        const sanitizedEmail = extraEmail.slice(0, 150);
        const rawPrefix = extraEmail.split('@')[0].replace(/[^a-zA-Z0-9]/g, '').slice(0, 16) || 'member';
        const memberId = `hm_${extraCount}_${rawPrefix}_${Date.now().toString(36)}`;
        const memberRecord = cleanPayload({
          memberId,
          userId: '',
          householdId,
          name: (extraEmail.split('@')[0] || 'Family Member').slice(0, 100),
          email: sanitizedEmail,
          notificationEmail: sanitizedEmail,
          relation: 'Household Member',
          memberRole: 'member' as HouseholdMemberRole,
          receiveExpiryAlerts: true,
          expiryWarningDays: warningDays,
          notifyOnDayOfExpiry: true,
          notifyOnExpired: true,
          hasAccount: false,
          inviteCode,
          addedDate: todayDate
        });

        ops.push(b =>
          b.set(doc(db, 'households', householdId, 'members', memberId), memberRecord)
        );
        ops.push(b =>
          b.set(
            doc(db, 'households', householdId, 'authorized_emails', sanitizedEmail),
            cleanPayload({
              email: sanitizedEmail,
              householdId,
              inviteCode,
              memberRole: 'member' as HouseholdMemberRole,
              addedBy: uid,
              addedDate: todayDate
            })
          )
        );
        ops.push(b =>
          b.set(
            doc(db, 'invited_emails', sanitizedEmail),
            cleanPayload({
              email: sanitizedEmail,
              householdId,
              householdName: cleanHouseholdName,
              inviteCode,
              adminUserId: uid,
              addedDate: todayDate
            })
          )
        );
      }

      const seedMasters = buildSeedMasterItems(uid);
      for (const m of seedMasters) {
        ops.push(b =>
          b.set(
            doc(db, 'households', householdId, 'grocery_master', m.groceryId),
            cleanPayload({
              ...m,
              householdId,
              groceryName: m.groceryName.slice(0, 120),
              normalizedName: m.normalizedName.slice(0, 120),
              category: m.category.slice(0, 60),
              unit: m.unit.slice(0, 30)
            })
          )
        );
      }

      const seedRules = buildSeedFreshnessRules(uid);
      for (const r of seedRules) {
        ops.push(b =>
          b.set(
            doc(db, 'households', householdId, 'freshness_rules', r.ruleId),
            cleanPayload({
              ...r,
              householdId,
              groceryName: r.groceryName.slice(0, 120)
            })
          )
        );
      }

      if (ops.length > 0) {
        await commitBatchedWrites(ops);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `households/${householdId}/grocery_master`);
    }

    const household: HouseholdInfo = {
      householdId,
      name: cleanHouseholdName,
      inviteCode,
      adminUserId: uid,
      maxMembers: householdSize,
      currency,
      referenceDate: todayDate,
      createdAt: new Date().toISOString()
    };

    const user: AppUser = {
      id: uid,
      householdId,
      householdName: cleanHouseholdName,
      inviteCode,
      memberRole: 'household_admin',
      name: cleanName,
      email: cleanEmail,
      notificationEmail: cleanNotifEmail,
      emailNotificationsEnabled: true,
      role: 'Household',
      householdSize,
      currency,
      expiryWarningDays: warningDays,
      lowStockThreshold: 1,
      notifyOnDayOfExpiry: true,
      notifyOnExpired: true,
      browserNotificationsEnabled: false,
      avatar,
      authProvider: fbUser.providerData?.some(p => p.providerId === 'google.com') ? 'google' : 'local'
    };

    return { user, household, alreadyExisted: false };
  },

  async joinHouseholdByInviteCode(
    fbUser: FirebaseUser,
    inviteCodeRaw: string,
    options: JoinHouseholdInput = {}
  ): Promise<{ user: AppUser; household: HouseholdInfo }> {
    const invite = await this.lookupInviteCode(inviteCodeRaw);
    const uid = fbUser.uid;
    const householdId = invite.householdId;

    const cleanEmail = normalizeEmailKey(fbUser.email || '');
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      throw new Error('Your account did not provide a valid email address.');
    }

    const userRef = doc(db, 'users', uid);
    const memberRef = doc(db, 'households', householdId, 'members', uid);
    const authEmailRef = doc(db, 'households', householdId, 'authorized_emails', cleanEmail);

    let existingUserSnap;
    let existingMemberSnap;
    let authEmailSnap;
    try {
      [existingUserSnap, existingMemberSnap, authEmailSnap] = await Promise.all([
        getDocResilient(userRef),
        getDocResilient(memberRef),
        getDocResilient(authEmailRef).catch(() => null)
      ]);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `households/${householdId}/members/${uid}`);
    }

    const isAdminUser = invite.adminUserId === uid;
    const isEmailAuthorized = Boolean(authEmailSnap && authEmailSnap.exists());

    // Strict Access Control Gate: Only owner or explicitly invited emails can join this household
    if (!isAdminUser && !isEmailAuthorized && !existingMemberSnap.exists()) {
      throw new Error(ACCESS_DENIED_MESSAGE);
    }

    const cleanName =
      (options.name || fbUser.displayName || cleanEmail.split('@')[0] || 'Household Member')
        .trim()
        .slice(0, 100) || 'Household Member';
    const cleanNotifEmail =
      normalizeEmailKey(options.notificationEmail || cleanEmail) || cleanEmail;
    const cleanRelation = (options.relation || 'Household Member').trim().slice(0, 50);
    const warningDays = Math.min(30, Math.max(1, Number(options.expiryWarningDays) || 1));
    const avatar = (fbUser.photoURL || DEFAULT_AVATAR).slice(0, 500);
    const todayDate = todayIsoDate();

    const hasProfileOverrides = Boolean(
      options.name || options.notificationEmail || options.relation || options.expiryWarningDays
    );
    if (
      existingMemberSnap.exists() &&
      existingUserSnap.exists() &&
      existingUserSnap.data().householdId === householdId &&
      !hasProfileOverrides
    ) {
      const existingCtx = await this.getUserHouseholdContext(fbUser);
      if (existingCtx) return existingCtx;
    }

    const batch = writeBatch(db);

    if (existingMemberSnap.exists()) {
      batch.update(memberRef, {
        name: options.name ? cleanName : existingMemberSnap.data().name || cleanName,
        notificationEmail: options.notificationEmail
          ? cleanNotifEmail
          : existingMemberSnap.data().notificationEmail || cleanNotifEmail,
        relation: options.relation ? cleanRelation : existingMemberSnap.data().relation || cleanRelation,
        expiryWarningDays: options.expiryWarningDays
          ? warningDays
          : existingMemberSnap.data().expiryWarningDays || warningDays,
        hasAccount: true,
        inviteCode: invite.inviteCode
      });
    } else {
      batch.set(
        memberRef,
        cleanPayload({
          memberId: uid,
          userId: uid,
          householdId,
          name: cleanName,
          email: cleanEmail,
          notificationEmail: cleanNotifEmail,
          relation: cleanRelation,
          memberRole: (isAdminUser ? 'household_admin' : 'member') as HouseholdMemberRole,
          receiveExpiryAlerts: true,
          expiryWarningDays: warningDays,
          notifyOnDayOfExpiry: true,
          notifyOnExpired: true,
          hasAccount: true,
          inviteCode: invite.inviteCode,
          addedDate: todayDate
        })
      );
    }

    if (existingUserSnap.exists()) {
      const prev = existingUserSnap.data();
      batch.update(userRef, {
        householdId,
        name: options.name ? cleanName : prev.name || cleanName,
        notificationEmail: options.notificationEmail
          ? cleanNotifEmail
          : prev.notificationEmail || cleanNotifEmail,
        relation: options.relation ? cleanRelation : prev.relation || cleanRelation,
        expiryWarningDays: options.expiryWarningDays
          ? warningDays
          : Math.min(30, Math.max(1, Number(prev.expiryWarningDays) || 1)),
        avatar,
        updatedAt: serverTimestamp()
      });
    } else {
      batch.set(
        userRef,
        cleanPayload({
          userId: uid,
          householdId,
          name: cleanName,
          email: cleanEmail,
          notificationEmail: cleanNotifEmail,
          relation: cleanRelation,
          role: 'Household',
          householdSize: 4,
          currency: '₹',
          emailNotificationsEnabled: true,
          expiryWarningDays: warningDays,
          lowStockThreshold: 1,
          notifyOnDayOfExpiry: true,
          notifyOnExpired: true,
          browserNotificationsEnabled: false,
          avatar,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }

    try {
      await batch.commit();
    } catch (error: any) {
      const code = String(error?.code || '');
      if (code === 'permission-denied') {
        throw new Error(ACCESS_DENIED_MESSAGE);
      }
      handleFirestoreError(error, OperationType.WRITE, `households/${householdId}/members/${uid}`);
    }

    const ctx = await this.getUserHouseholdContext(fbUser);
    if (!ctx) {
      throw new Error(ACCESS_DENIED_MESSAGE);
    }
    return ctx;
  },

  subscribeHouseholdWorkspace(
    householdId: string,
    uid: string,
    fbUser: FirebaseUser | null,
    callbacks: HouseholdWorkspaceCallbacks
  ): () => void {
    const unsubs: Unsubscribe[] = [];
    let disposed = false;
    let latestUserDoc: Record<string, any> | null = null;
    let latestHouseholdDoc: Record<string, any> | null = null;
    let latestSelfMemberDoc: Record<string, any> | undefined;

    const onListenerError = (op: OperationType, path: string) => (err: unknown) => {
      if (disposed || !auth.currentUser || auth.currentUser.uid !== uid) {
        return;
      }
      const code = (err as { code?: string } | null)?.code;
      if (code === 'permission-denied') {
        void getDocResilient(doc(db, 'households', householdId, 'members', uid))
          .then(memberSnap => {
            if (disposed || !auth.currentUser || auth.currentUser.uid !== uid) return;
            if (!memberSnap.exists()) {
              disposed = true;
              unsubs.forEach(unsub => unsub());
              callbacks.onAccessRevoked?.();
            } else {
              handleFirestoreError(err, op, path);
            }
          })
          .catch(() => {
            if (!disposed && auth.currentUser?.uid === uid) {
              handleFirestoreError(err, op, path);
            }
          });
        return;
      }
      handleFirestoreError(err, op, path);
    };

    const emitUserAndHousehold = () => {
      if (disposed || !latestUserDoc || !latestHouseholdDoc) return;
      const { user, household } = buildAppUserFromDocs(
        uid,
        fbUser,
        latestUserDoc,
        latestHouseholdDoc,
        latestSelfMemberDoc
      );
      if (callbacks.onHousehold) callbacks.onHousehold(household);
      if (callbacks.onUser) callbacks.onUser(user);
    };

    unsubs.push(
      onSnapshot(
        doc(db, 'households', householdId),
        snap => {
          if (snap.exists()) {
            latestHouseholdDoc = snap.data();
            emitUserAndHousehold();
          }
        },
        onListenerError(OperationType.GET, `households/${householdId}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        snap => {
          if (snap.exists()) {
            latestUserDoc = snap.data();
            emitUserAndHousehold();
          }
        },
        onListenerError(OperationType.GET, `users/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'households', householdId, 'members'), where('householdId', '==', householdId)),
        snap => {
          const allMembers = snap.docs.map(d => d.data() as HouseholdMember);
          const selfDoc = allMembers.find(m => m.memberId === uid || m.userId === uid);
          if (selfDoc) {
            latestSelfMemberDoc = selfDoc;
            emitUserAndHousehold();
          }

          // Deduplicate placeholder invite rows if the real member account has joined with the same email
          const registeredEmails = new Set(
            allMembers
              .filter(m => m.hasAccount && m.email)
              .map(m => m.email.trim().toLowerCase())
          );

          const deduped = allMembers
            .filter(m => {
              if (!m.hasAccount && registeredEmails.has(m.email.trim().toLowerCase())) {
                return false;
              }
              return true;
            })
            .sort((a, b) => {
              if (a.memberRole === 'household_admin' && b.memberRole !== 'household_admin') return -1;
              if (b.memberRole === 'household_admin' && a.memberRole !== 'household_admin') return 1;
              return a.addedDate.localeCompare(b.addedDate);
            });

          callbacks.onMembers(deduped);
        },
        onListenerError(OperationType.LIST, `households/${householdId}/members`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'grocery_master'),
          where('householdId', '==', householdId)
        ),
        snap => {
          const list = snap.docs
            .map(d => d.data() as GroceryMasterItem)
            .sort((a, b) => a.groceryName.localeCompare(b.groceryName));
          callbacks.onMasterItems(list);
        },
        onListenerError(OperationType.LIST, `households/${householdId}/grocery_master`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'freshness_rules'),
          where('householdId', '==', householdId)
        ),
        snap => {
          callbacks.onFreshnessRules(snap.docs.map(d => d.data() as FreshnessRule));
        },
        onListenerError(OperationType.LIST, `households/${householdId}/freshness_rules`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'inventory'),
          where('householdId', '==', householdId)
        ),
        snap => {
          const list = snap.docs
            .map(d => d.data() as FoodItem)
            .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
          callbacks.onInventory(list);
        },
        onListenerError(OperationType.LIST, `households/${householdId}/inventory`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'purchase_log'),
          where('householdId', '==', householdId)
        ),
        snap => {
          const list = snap.docs
            .map(d => d.data() as PurchaseLog)
            .sort(
              (a, b) =>
                b.purchaseDate.localeCompare(a.purchaseDate) ||
                b.purchaseId.localeCompare(a.purchaseId)
            );
          callbacks.onPurchaseLogs(list);
        },
        onListenerError(OperationType.LIST, `households/${householdId}/purchase_log`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'consumption_log'),
          where('householdId', '==', householdId)
        ),
        snap => {
          const list = snap.docs
            .map(d => d.data() as ConsumptionLog)
            .sort(
              (a, b) =>
                b.consumedDate.localeCompare(a.consumedDate) ||
                b.logId.localeCompare(a.logId)
            );
          callbacks.onConsumptionLogs(list);
        },
        onListenerError(OperationType.LIST, `households/${householdId}/consumption_log`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'waste_records'),
          where('householdId', '==', householdId)
        ),
        snap => {
          const list = snap.docs
            .map(d => d.data() as WasteRecord)
            .sort(
              (a, b) =>
                b.wastedDate.localeCompare(a.wastedDate) ||
                b.id.localeCompare(a.id)
            );
          callbacks.onWasteRecords(list);
        },
        onListenerError(OperationType.LIST, `households/${householdId}/waste_records`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'shopping_items'),
          where('householdId', '==', householdId)
        ),
        snap => {
          const list = snap.docs
            .map(d => d.data() as ShoppingItem)
            .sort(
              (a, b) =>
                b.addedDate.localeCompare(a.addedDate) ||
                b.id.localeCompare(a.id)
            );
          callbacks.onShoppingItems(list);
        },
        onListenerError(OperationType.LIST, `households/${householdId}/shopping_items`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'notifications'),
          where('householdId', '==', householdId)
        ),
        snap => {
          const list = snap.docs
            .map(d => d.data() as NotificationRecord)
            .sort(
              (a, b) =>
                b.notificationDate.localeCompare(a.notificationDate) ||
                b.notificationId.localeCompare(a.notificationId)
            );
          callbacks.onNotifications(list);
        },
        onListenerError(OperationType.LIST, `households/${householdId}/notifications`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'recipes'),
          where('householdId', '==', householdId)
        ),
        snap => {
          callbacks.onCustomRecipes(snap.docs.map(d => d.data() as Recipe));
        },
        onListenerError(OperationType.LIST, `households/${householdId}/recipes`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'households', householdId, 'email_logs'),
          where('householdId', '==', householdId)
        ),
        snap => {
          const list = snap.docs
            .map(d => d.data() as EmailDispatchLog)
            .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
          callbacks.onEmailLogs(list);
        },
        onListenerError(OperationType.LIST, `households/${householdId}/email_logs`)
      )
    );

    return () => {
      disposed = true;
      unsubs.forEach(unsub => unsub());
    };
  },

  async updateHouseholdSettings(
    user: AppUser,
    household: HouseholdInfo,
    patch: {
      name?: string;
      maxMembers?: number;
      currency?: string;
      referenceDate?: string;
    }
  ): Promise<void> {
    const householdId = household.householdId;
    const isAdmin = user.memberRole === 'household_admin' || household.adminUserId === user.id;
    const updateData: Record<string, unknown> = {
      updatedAt: serverTimestamp()
    };

    if (patch.referenceDate && patch.referenceDate.length >= 8) {
      updateData.referenceDate = patch.referenceDate.slice(0, 20);
    }

    if (isAdmin) {
      if (patch.name && patch.name.trim()) {
        updateData.name = patch.name.trim().slice(0, 100);
      }
      if (patch.maxMembers !== undefined) {
        updateData.maxMembers = Math.min(25, Math.max(1, Number(patch.maxMembers) || 4));
      }
      if (patch.currency) {
        updateData.currency = patch.currency.slice(0, 8) || '₹';
      }
    }

    const hhPath = `households/${householdId}`;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'households', householdId), updateData);
      if (isAdmin && updateData.name && household.inviteCode) {
        const invSnap = await getDocResilient(doc(db, 'household_invites', household.inviteCode));
        if (invSnap.exists()) {
          batch.update(doc(db, 'household_invites', household.inviteCode), {
            householdName: updateData.name
          });
        }
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, hhPath);
    }
  },

  async regenerateInviteCode(user: AppUser, household: HouseholdInfo): Promise<string> {
    if (user.memberRole !== 'household_admin' && household.adminUserId !== user.id) {
      throw new Error('Only the household admin can regenerate the invite code.');
    }

    const newCode = await this.generateUniqueInviteCode();
    const oldCode = household.inviteCode;
    const hhPath = `households/${household.householdId}`;

    try {
      const batch = writeBatch(db);
      if (oldCode && isValidInviteCodeFormat(oldCode)) {
        const oldInviteSnap = await getDocResilient(doc(db, 'household_invites', oldCode));
        if (oldInviteSnap.exists()) {
          batch.update(doc(db, 'household_invites', oldCode), { active: false });
        }
      }
      batch.set(
        doc(db, 'household_invites', newCode),
        cleanPayload({
          inviteCode: newCode,
          householdId: household.householdId,
          householdName: household.name.slice(0, 100),
          adminUserId: user.id,
          active: true,
          createdAt: serverTimestamp()
        })
      );
      batch.update(doc(db, 'households', household.householdId), {
        inviteCode: newCode,
        updatedAt: serverTimestamp()
      });

      const authEmailsSnap = await getDocs(
        query(
          collection(db, 'households', household.householdId, 'authorized_emails'),
          where('householdId', '==', household.householdId)
        )
      ).catch(() => null);
      if (authEmailsSnap) {
        for (const aDoc of authEmailsSnap.docs) {
          const emailKey = aDoc.id;
          batch.update(aDoc.ref, { inviteCode: newCode });
          if (aDoc.data().memberRole !== 'household_admin') {
            const invRef = doc(db, 'invited_emails', emailKey);
            const invSnap = await getDocResilient(invRef).catch(() => null);
            if (invSnap?.exists() && invSnap.data().householdId === household.householdId) {
              batch.update(invRef, { inviteCode: newCode });
            }
          }
        }
      }

      await batch.commit();
      return newCode;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, hhPath);
    }
  },

  async updateUserPreferences(
    user: AppUser,
    household: HouseholdInfo,
    payload: {
      name?: string;
      notificationEmail?: string;
      emailNotificationsEnabled?: boolean;
      expiryWarningDays?: number;
      lowStockThreshold?: number;
      notifyOnDayOfExpiry?: boolean;
      notifyOnExpired?: boolean;
      browserNotificationsEnabled?: boolean;
      householdName?: string;
      householdSize?: number;
      currency?: string;
    }
  ): Promise<void> {
    const householdId = household.householdId;
    const isAdmin = user.memberRole === 'household_admin' || household.adminUserId === user.id;

    const cleanName =
      payload.name !== undefined
        ? payload.name.trim().slice(0, 100) || user.name
        : user.name.slice(0, 100);
    const cleanNotifEmail =
      payload.notificationEmail !== undefined
        ? payload.notificationEmail.trim().toLowerCase().slice(0, 150) || user.email
        : (user.notificationEmail || user.email).slice(0, 150);
    const cleanEmailEnabled =
      payload.emailNotificationsEnabled !== undefined
        ? Boolean(payload.emailNotificationsEnabled)
        : user.emailNotificationsEnabled !== false;
    const warningDays = Math.min(
      30,
      Math.max(1, Number(payload.expiryWarningDays ?? user.expiryWarningDays ?? 1))
    );
    const lowStock = Math.min(
      1000,
      Math.max(0, Number(payload.lowStockThreshold ?? user.lowStockThreshold ?? 1))
    );
    const notifyDayOf =
      payload.notifyOnDayOfExpiry !== undefined
        ? Boolean(payload.notifyOnDayOfExpiry)
        : user.notifyOnDayOfExpiry !== false;
    const notifyExpired =
      payload.notifyOnExpired !== undefined
        ? Boolean(payload.notifyOnExpired)
        : user.notifyOnExpired !== false;
    const browserNotifs =
      payload.browserNotificationsEnabled !== undefined
        ? Boolean(payload.browserNotificationsEnabled)
        : Boolean(user.browserNotificationsEnabled);

    const nextHouseholdSize =
      isAdmin && payload.householdSize !== undefined
        ? Math.min(25, Math.max(1, Number(payload.householdSize) || 1))
        : household.maxMembers;
    const nextCurrency =
      isAdmin && payload.currency !== undefined
        ? payload.currency.slice(0, 8) || '₹'
        : household.currency;
    const nextHouseholdName =
      isAdmin && payload.householdName !== undefined && payload.householdName.trim()
        ? payload.householdName.trim().slice(0, 100)
        : household.name;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', user.id), {
        name: cleanName,
        notificationEmail: cleanNotifEmail,
        emailNotificationsEnabled: cleanEmailEnabled,
        expiryWarningDays: warningDays,
        lowStockThreshold: lowStock,
        notifyOnDayOfExpiry: notifyDayOf,
        notifyOnExpired: notifyExpired,
        browserNotificationsEnabled: browserNotifs,
        householdSize: nextHouseholdSize,
        currency: nextCurrency,
        updatedAt: serverTimestamp()
      });

      batch.update(doc(db, 'households', householdId, 'members', user.id), {
        name: cleanName,
        notificationEmail: cleanNotifEmail,
        receiveExpiryAlerts: cleanEmailEnabled,
        expiryWarningDays: warningDays,
        notifyOnDayOfExpiry: notifyDayOf,
        notifyOnExpired: notifyExpired
      });

      if (isAdmin && (payload.householdName !== undefined || payload.householdSize !== undefined || payload.currency !== undefined)) {
        batch.update(doc(db, 'households', householdId), {
          name: nextHouseholdName,
          maxMembers: nextHouseholdSize,
          currency: nextCurrency,
          updatedAt: serverTimestamp()
        });
        if (payload.householdName !== undefined && household.inviteCode) {
          const invSnap = await getDocResilient(doc(db, 'household_invites', household.inviteCode));
          if (invSnap.exists()) {
            batch.update(doc(db, 'household_invites', household.inviteCode), {
              householdName: nextHouseholdName
            });
          }
        }
      }

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.id}`);
    }
  },

  async upsertHouseholdMember(
    user: AppUser,
    household: HouseholdInfo,
    input: {
      memberId?: string;
      name: string;
      email: string;
      notificationEmail?: string;
      relation?: string;
      receiveExpiryAlerts: boolean;
    },
    existingMembers: HouseholdMember[]
  ): Promise<HouseholdMember> {
    const householdId = household.householdId;
    const isAdmin = user.memberRole === 'household_admin' || household.adminUserId === user.id;
    const cleanEmail = input.email.trim().toLowerCase().slice(0, 150);
    const cleanNotifEmail = (input.notificationEmail || cleanEmail).trim().toLowerCase().slice(0, 150);
    const cleanName = input.name.trim().slice(0, 100) || cleanEmail.split('@')[0];
    const cleanRelation = (input.relation || 'Household Member').trim().slice(0, 50);

    const existingById = input.memberId
      ? existingMembers.find(m => m.memberId === input.memberId)
      : undefined;
    const existingByEmail = existingMembers.find(
      m => m.email.toLowerCase() === cleanEmail && (!input.memberId || m.memberId !== input.memberId)
    );
    const matched = existingById || existingByEmail;
    const isUpdate = Boolean(matched);
    const targetId = matched?.memberId || input.memberId || genId('hm');

    if (!isUpdate && !isAdmin) {
      throw new Error('Only the household admin can add new members.');
    }
    if (!isUpdate && existingMembers.length >= Math.max(1, household.maxMembers || 4)) {
      throw new Error(
        `Household limit reached (${household.maxMembers} member${household.maxMembers === 1 ? '' : 's'}). Remove a member or increase Max Members below.`
      );
    }

    const isSelf = matched ? matched.memberId === user.id || matched.userId === user.id : false;
    if (isUpdate && !isAdmin && !isSelf) {
      throw new Error('You can only edit your own member notification settings.');
    }

    const path = `households/${householdId}/members/${targetId}`;
    const todayDate = todayIsoDate();
    try {
      const batch = writeBatch(db);
      if (isUpdate && matched) {
        const oldEmail = normalizeEmailKey(matched.email || '');
        if (isAdmin) {
          batch.update(doc(db, 'households', householdId, 'members', targetId), {
            name: cleanName,
            email: cleanEmail,
            notificationEmail: cleanNotifEmail,
            relation: cleanRelation,
            receiveExpiryAlerts: Boolean(input.receiveExpiryAlerts)
          });

          if (oldEmail && oldEmail !== cleanEmail && matched.memberRole !== 'household_admin') {
            const oldAuthSnap = await getDocResilient(
              doc(db, 'households', householdId, 'authorized_emails', oldEmail)
            ).catch(() => null);
            if (oldAuthSnap?.exists() && oldAuthSnap.data().memberRole !== 'household_admin') {
              batch.delete(oldAuthSnap.ref);
            }
            const oldInviteSnap = await getDocResilient(
              doc(db, 'invited_emails', oldEmail)
            ).catch(() => null);
            if (oldInviteSnap?.exists() && oldInviteSnap.data().householdId === householdId) {
              batch.delete(oldInviteSnap.ref);
            }
          }

          if (EMAIL_REGEX.test(cleanEmail)) {
            batch.set(
              doc(db, 'households', householdId, 'authorized_emails', cleanEmail),
              cleanPayload({
                email: cleanEmail,
                householdId,
                inviteCode: household.inviteCode,
                memberRole: matched.memberRole,
                addedBy: user.id,
                addedDate: matched.addedDate || todayDate
              })
            );
            if (matched.memberRole !== 'household_admin') {
              batch.set(
                doc(db, 'invited_emails', cleanEmail),
                cleanPayload({
                  email: cleanEmail,
                  householdId,
                  householdName: household.name.slice(0, 100),
                  inviteCode: household.inviteCode,
                  adminUserId: household.adminUserId || user.id,
                  addedDate: todayDate
                })
              );
            }
          }
        } else {
          batch.update(doc(db, 'households', householdId, 'members', targetId), {
            name: cleanName,
            notificationEmail: cleanNotifEmail,
            relation: cleanRelation,
            receiveExpiryAlerts: Boolean(input.receiveExpiryAlerts)
          });
        }
        if (isSelf) {
          batch.update(doc(db, 'users', user.id), {
            name: cleanName,
            notificationEmail: cleanNotifEmail,
            emailNotificationsEnabled: Boolean(input.receiveExpiryAlerts),
            updatedAt: serverTimestamp()
          });
        }
        await batch.commit();
        return {
          ...matched,
          name: cleanName,
          email: isAdmin ? cleanEmail : matched.email,
          notificationEmail: cleanNotifEmail,
          relation: cleanRelation,
          receiveExpiryAlerts: Boolean(input.receiveExpiryAlerts)
        };
      } else {
        const record: HouseholdMember = {
          memberId: targetId,
          userId: '',
          householdId,
          name: cleanName,
          email: cleanEmail,
          notificationEmail: cleanNotifEmail,
          relation: cleanRelation,
          memberRole: 'member',
          receiveExpiryAlerts: Boolean(input.receiveExpiryAlerts),
          expiryWarningDays: user.expiryWarningDays || 1,
          notifyOnDayOfExpiry: true,
          notifyOnExpired: true,
          hasAccount: false,
          inviteCode: household.inviteCode,
          addedDate: todayDate
        };
        batch.set(doc(db, 'households', householdId, 'members', targetId), cleanPayload(record));
        batch.set(
          doc(db, 'households', householdId, 'authorized_emails', cleanEmail),
          cleanPayload({
            email: cleanEmail,
            householdId,
            inviteCode: household.inviteCode,
            memberRole: 'member' as HouseholdMemberRole,
            addedBy: user.id,
            addedDate: todayDate
          })
        );
        batch.set(
          doc(db, 'invited_emails', cleanEmail),
          cleanPayload({
            email: cleanEmail,
            householdId,
            householdName: household.name.slice(0, 100),
            inviteCode: household.inviteCode,
            adminUserId: household.adminUserId || user.id,
            addedDate: todayDate
          })
        );
        await batch.commit();
        return record;
      }
    } catch (error) {
      handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  },

  async deleteHouseholdMember(
    user: AppUser,
    household: HouseholdInfo,
    memberId: string,
    existingMembers: HouseholdMember[] = []
  ): Promise<void> {
    if (user.memberRole !== 'household_admin' && household.adminUserId !== user.id) {
      throw new Error('Only the household admin can remove household members.');
    }
    if (memberId === user.id) {
      throw new Error('You cannot remove the household admin.');
    }
    const householdId = household.householdId;
    const path = `households/${householdId}/members/${memberId}`;
    try {
      const targetSnap = await getDocResilient(doc(db, 'households', householdId, 'members', memberId));
      const matchedEmail = normalizeEmailKey(
        String(
          targetSnap.data()?.email ||
            existingMembers.find(m => m.memberId === memberId)?.email ||
            ''
        )
      );

      const batch = writeBatch(db);
      if (targetSnap.exists() && targetSnap.data().memberRole !== 'household_admin') {
        batch.delete(targetSnap.ref);
      }

      if (matchedEmail) {
        const allMembersSnap = await getDocs(
          query(
            collection(db, 'households', householdId, 'members'),
            where('householdId', '==', householdId)
          )
        ).catch(() => null);
        if (allMembersSnap) {
          for (const mDoc of allMembersSnap.docs) {
            if (
              mDoc.id !== user.id &&
              mDoc.data().memberRole !== 'household_admin' &&
              normalizeEmailKey(String(mDoc.data().email || '')) === matchedEmail
            ) {
              batch.delete(mDoc.ref);
            }
          }
        }

        const authSnap = await getDocResilient(
          doc(db, 'households', householdId, 'authorized_emails', matchedEmail)
        ).catch(() => null);
        if (authSnap?.exists() && authSnap.data().memberRole !== 'household_admin') {
          batch.delete(authSnap.ref);
        }

        const invSnap = await getDocResilient(doc(db, 'invited_emails', matchedEmail)).catch(
          () => null
        );
        if (invSnap?.exists() && invSnap.data().householdId === householdId) {
          batch.delete(invSnap.ref);
        }
      }

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  async upsertGroceryMaster(
    user: AppUser,
    input: {
      groceryId?: string;
      groceryName: string;
      category: FoodCategory;
      unit: string;
      defaultStorageType: StorageLocation;
      defaultShelfLifeDays: number;
      lowStockThreshold: number;
      defaultPrice: number;
    },
    existingList: GroceryMasterItem[]
  ): Promise<GroceryMasterItem> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');

    const cleanName = input.groceryName.trim().slice(0, 120) || 'Grocery Item';
    const normalizedName = cleanName.toLowerCase();

    const duplicate = existingList.find(
      m =>
        m.normalizedName === normalizedName &&
        (!input.groceryId || m.groceryId !== input.groceryId)
    );
    if (duplicate && !input.groceryId) {
      return duplicate;
    }

    const isUpdate = Boolean(input.groceryId && existingList.some(m => m.groceryId === input.groceryId));
    const groceryId = input.groceryId || genId('gm');

    const record: GroceryMasterItem = {
      groceryId,
      userId: user.id,
      householdId,
      groceryName: cleanName,
      normalizedName,
      category: input.category,
      unit: input.unit.trim().slice(0, 30) || 'Pieces',
      defaultStorageType: input.defaultStorageType,
      defaultShelfLifeDays: Math.min(3650, Math.max(1, Number(input.defaultShelfLifeDays) || 7)),
      lowStockThreshold: Math.min(10000, Math.max(0, Number(input.lowStockThreshold) || 1)),
      defaultPrice: Math.min(1000000, Math.max(0, Number(input.defaultPrice) || 0)),
      createdAt: new Date().toISOString()
    };

    const path = `households/${householdId}/grocery_master/${groceryId}`;
    try {
      if (isUpdate) {
        await updateDoc(doc(db, 'households', householdId, 'grocery_master', groceryId), {
          groceryName: record.groceryName,
          normalizedName: record.normalizedName,
          category: record.category,
          unit: record.unit,
          defaultStorageType: record.defaultStorageType,
          defaultShelfLifeDays: record.defaultShelfLifeDays,
          lowStockThreshold: record.lowStockThreshold,
          defaultPrice: record.defaultPrice
        });
      } else {
        await setDoc(doc(db, 'households', householdId, 'grocery_master', groceryId), cleanPayload(record));
      }
      return record;
    } catch (error) {
      handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  },

  async deleteGroceryMaster(user: AppUser, groceryId: string): Promise<void> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');
    const path = `households/${householdId}/grocery_master/${groceryId}`;
    try {
      await deleteDoc(doc(db, 'households', householdId, 'grocery_master', groceryId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  async upsertFreshnessRule(
    user: AppUser,
    input: {
      ruleId?: string;
      groceryId: string;
      groceryName: string;
      storageType: StorageLocation;
      estimatedShelfLife: number;
      unit: 'days' | 'weeks' | 'months';
    }
  ): Promise<FreshnessRule> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');

    const ruleId =
      input.ruleId ||
      `rule_${input.groceryId}_${input.storageType.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

    const rule: FreshnessRule = {
      ruleId,
      userId: user.id,
      householdId,
      groceryId: input.groceryId,
      groceryName: input.groceryName.slice(0, 120),
      storageType: input.storageType,
      estimatedShelfLife: Math.min(3650, Math.max(1, Number(input.estimatedShelfLife) || 1)),
      unit: input.unit
    };

    const path = `households/${householdId}/freshness_rules/${ruleId}`;
    const ref = doc(db, 'households', householdId, 'freshness_rules', ruleId);
    try {
      const existing = await getDocResilient(ref);
      if (existing.exists()) {
        await updateDoc(ref, {
          storageType: rule.storageType,
          estimatedShelfLife: rule.estimatedShelfLife,
          unit: rule.unit
        });
      } else {
        await setDoc(ref, cleanPayload(rule));
      }
      return rule;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  async addPurchaseBatches(
    user: AppUser,
    entries: PurchaseEntryInput[],
    masterItems: GroceryMasterItem[],
    currentInventory: FoodItem[]
  ): Promise<{ createdBatches: FoodItem[]; purchaseLogs: PurchaseLog[] }> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');

    const validEntries = entries.filter(e => e.groceryName.trim() && Number(e.quantity) > 0);
    if (validEntries.length === 0) {
      throw new Error('Please provide at least one grocery item with positive quantity.');
    }

    const createdBatches: FoodItem[] = [];
    const purchaseLogs: PurchaseLog[] = [];
    let workingMasters = [...masterItems];
    const workingInventory = [...currentInventory];

    for (const entry of validEntries) {
      const cleanName = entry.groceryName.trim().slice(0, 120);
      const norm = cleanName.toLowerCase();
      let master = workingMasters.find(
        m => (entry.groceryId && m.groceryId === entry.groceryId) || m.normalizedName === norm
      );

      if (!master) {
        const estDays = Math.max(
          1,
          calculateDaysRemaining(entry.expiryDate, entry.purchaseDate) || 7
        );
        master = await this.upsertGroceryMaster(
          user,
          {
            groceryName: cleanName,
            category: entry.category,
            unit: entry.unit,
            defaultStorageType: entry.storageLocation,
            defaultShelfLifeDays: estDays,
            lowStockThreshold: entry.lowStockThreshold ?? (user.lowStockThreshold ?? 1),
            defaultPrice: Number(entry.price) || 0
          },
          workingMasters
        );
        workingMasters = [master, ...workingMasters];
      }

      const matchingBatch = workingInventory.find(
        inv =>
          inv.status === 'active' &&
          inv.name.trim().toLowerCase() === norm &&
          inv.expiryDate === entry.expiryDate &&
          inv.storageLocation === entry.storageLocation
      );

      let targetInventoryId: string;
      const entryQty = Math.min(100000, Math.max(0.01, Number(entry.quantity) || 1));
      const entryPrice = Math.min(1000000, Math.max(0, Number(entry.price) || 0));

      if (matchingBatch) {
        targetInventoryId = matchingBatch.id;
        const invPath = `households/${householdId}/inventory/${targetInventoryId}`;
        let nextQty = Number((matchingBatch.quantity + entryQty).toFixed(2));
        let nextPrice = Number(((matchingBatch.price || 0) + entryPrice).toFixed(2));

        try {
          await runTransaction(db, async tx => {
            const ref = doc(db, 'households', householdId, 'inventory', targetInventoryId);
            const snap = await tx.get(ref);
            if (!snap.exists()) {
              throw new Error('Batch missing during merge.');
            }
            const curQty = Number(snap.data().quantity || 0);
            const curPrice = Number(snap.data().price || 0);
            nextQty = Math.min(100000, Number((curQty + entryQty).toFixed(2)));
            nextPrice = Math.min(1000000, Number((curPrice + entryPrice).toFixed(2)));
            tx.update(ref, {
              quantity: nextQty,
              price: nextPrice,
              expirySource: entry.expirySource || 'estimated',
              status: 'active'
            });
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, invPath);
        }

        const updatedBatch: FoodItem = {
          ...matchingBatch,
          quantity: nextQty,
          price: nextPrice,
          expirySource: entry.expirySource,
          status: 'active'
        };
        createdBatches.push(updatedBatch);
      } else {
        targetInventoryId = genId('inv');
        const newBatch: FoodItem = cleanPayload<FoodItem>({
          id: targetInventoryId,
          userId: user.id,
          householdId,
          addedByName: user.name.slice(0, 100),
          groceryId: master.groceryId,
          name: cleanName,
          category: entry.category.slice(0, 60) as FoodCategory,
          quantity: entryQty,
          unit: entry.unit.trim().slice(0, 30) || 'Pieces',
          purchaseDate: entry.purchaseDate.slice(0, 20),
          expiryDate: entry.expiryDate.slice(0, 20),
          expirySource: entry.expirySource || 'estimated',
          price: entryPrice,
          storageLocation: entry.storageLocation,
          lowStockThreshold: Math.min(
            10000,
            Math.max(0, Number(entry.lowStockThreshold ?? user.lowStockThreshold ?? 1))
          ),
          status: 'active',
          notes: entry.notes?.trim() ? entry.notes.trim().slice(0, 300) : undefined,
          barcode: entry.barcode?.trim() ? entry.barcode.trim().slice(0, 64) : undefined,
          brand: entry.brand?.trim() ? entry.brand.trim().slice(0, 80) : undefined
        });

        const invPath = `households/${householdId}/inventory/${targetInventoryId}`;
        try {
          await setDoc(doc(db, 'households', householdId, 'inventory', targetInventoryId), newBatch);
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, invPath);
        }
        workingInventory.unshift(newBatch);
        createdBatches.push(newBatch);
      }

      const purchaseId = genId('pur');
      const purchaseLog: PurchaseLog = cleanPayload({
        purchaseId,
        userId: user.id,
        householdId,
        addedByName: user.name.slice(0, 100),
        groceryId: master.groceryId,
        inventoryId: targetInventoryId,
        groceryName: cleanName,
        category: entry.category.slice(0, 60) as FoodCategory,
        purchasedQuantity: entryQty,
        unit: entry.unit.trim().slice(0, 30) || 'Pieces',
        purchaseDate: entry.purchaseDate.slice(0, 20),
        expiryDate: entry.expiryDate.slice(0, 20),
        storageType: entry.storageLocation,
        price: entryPrice
      });

      const purPath = `households/${householdId}/purchase_log/${purchaseId}`;
      try {
        await setDoc(doc(db, 'households', householdId, 'purchase_log', purchaseId), purchaseLog);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, purPath);
      }
      purchaseLogs.push(purchaseLog);
    }

    return { createdBatches, purchaseLogs };
  },

  async updateInventoryBatch(user: AppUser, updated: FoodItem): Promise<void> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');

    const path = `households/${householdId}/inventory/${updated.id}`;
    const patch = cleanPayload({
      name: updated.name.trim().slice(0, 120) || 'Item',
      category: updated.category.slice(0, 60),
      quantity: Math.min(100000, Math.max(0, Number(updated.quantity) || 0)),
      unit: updated.unit.trim().slice(0, 30) || 'Pieces',
      purchaseDate: updated.purchaseDate.slice(0, 20),
      expiryDate: updated.expiryDate.slice(0, 20),
      expirySource: updated.expirySource || 'estimated',
      price: Math.min(1000000, Math.max(0, Number(updated.price || 0))),
      storageLocation: updated.storageLocation,
      lowStockThreshold: Math.min(10000, Math.max(0, Number(updated.lowStockThreshold ?? 1))),
      status: updated.status,
      notes: updated.notes !== undefined ? updated.notes.slice(0, 300) : undefined,
      barcode: updated.barcode !== undefined ? updated.barcode.slice(0, 64) : undefined,
      brand: updated.brand !== undefined ? updated.brand.slice(0, 80) : undefined,
      openedDate: updated.openedDate !== undefined ? updated.openedDate.slice(0, 20) : undefined,
      consumedDate: updated.consumedDate !== undefined ? updated.consumedDate.slice(0, 20) : undefined
    });

    try {
      await updateDoc(doc(db, 'households', householdId, 'inventory', updated.id), patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteInventoryBatch(user: AppUser, inventoryId: string): Promise<void> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');
    const path = `households/${householdId}/inventory/${inventoryId}`;
    try {
      await deleteDoc(doc(db, 'households', householdId, 'inventory', inventoryId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  async clearAllInventory(user: AppUser, currentInventory: FoodItem[]): Promise<void> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');
    if (currentInventory.length === 0) return;
    const colPath = `households/${householdId}/inventory`;
    try {
      const ops = currentInventory.map(item => (b: ReturnType<typeof writeBatch>) => {
        b.delete(doc(db, 'households', householdId, 'inventory', item.id));
      });
      await commitBatchedWrites(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, colPath);
    }
  },

  async loadSampleInventory(
    user: AppUser,
    masterItems: GroceryMasterItem[],
    currentInventory: FoodItem[]
  ): Promise<FoodItem[]> {
    const entries: PurchaseEntryInput[] = SAMPLE_PRESET_FOOD_ITEMS.map(item => ({
      groceryName: item.name,
      category: item.category,
      quantity: item.quantity,
      unit: item.unit,
      purchaseDate: item.purchaseDate,
      expiryDate: item.expiryDate,
      expirySource: item.expirySource || 'estimated',
      storageLocation: item.storageLocation,
      price: item.price,
      lowStockThreshold: item.lowStockThreshold ?? 1,
      notes: item.notes,
      barcode: item.barcode,
      brand: item.brand
    }));

    const { createdBatches } = await this.addPurchaseBatches(
      user,
      entries,
      masterItems,
      currentInventory
    );
    return createdBatches;
  },

  async adjustInventoryQuantity(
    user: AppUser,
    input: QuantityAdjustmentInput
  ): Promise<{ remainingQuantity: number; log: ConsumptionLog }> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');

    const consumed = Math.min(100000, Math.max(0, Number(input.consumedQuantity) || 0));
    const newlyPurchased = Math.min(100000, Math.max(0, Number(input.newlyPurchasedQuantity) || 0));
    const item = input.inventoryItem;

    if (consumed === 0 && newlyPurchased === 0) {
      throw new Error('Enter a consumed or newly purchased quantity greater than 0.');
    }

    const logId = genId('clg');
    const invPath = `households/${householdId}/inventory/${item.id}`;

    try {
      return await runTransaction(db, async tx => {
        const invRef = doc(db, 'households', householdId, 'inventory', item.id);
        const snap = await tx.get(invRef);
        if (!snap.exists()) {
          throw new Error('Inventory batch no longer exists.');
        }

        const prevQty = Number(snap.data().quantity || 0);
        const remaining = Number((prevQty - consumed + newlyPurchased).toFixed(2));
        if (remaining < 0) {
          throw new Error(
            `Negative stock prevented: available (${prevQty}) + purchased (${newlyPurchased}) < consumed (${consumed}).`
          );
        }

        const updateFields: Record<string, unknown> = {
          quantity: remaining,
          status: remaining === 0 ? 'consumed' : 'active'
        };
        if (remaining === 0) {
          updateFields.consumedDate = input.date.slice(0, 20);
        }
        tx.update(invRef, updateFields);

        const log: ConsumptionLog = cleanPayload({
          logId,
          userId: user.id,
          householdId,
          actorName: user.name.slice(0, 100),
          inventoryId: item.id,
          groceryName: item.name.slice(0, 120),
          previousQuantity: prevQty,
          consumedQuantity: consumed,
          newlyPurchasedQuantity: newlyPurchased,
          remainingQuantity: remaining,
          unit: item.unit.slice(0, 30) || 'Pieces',
          consumedDate: input.date.slice(0, 20),
          notes: input.notes?.trim() ? input.notes.trim().slice(0, 300) : undefined
        });

        tx.set(doc(db, 'households', householdId, 'consumption_log', logId), log);

        if (newlyPurchased > 0) {
          const purchaseId = genId('pur');
          const purLog: PurchaseLog = cleanPayload({
            purchaseId,
            userId: user.id,
            householdId,
            addedByName: user.name.slice(0, 100),
            groceryId: item.groceryId,
            inventoryId: item.id,
            groceryName: item.name.slice(0, 120),
            category: item.category.slice(0, 60) as FoodCategory,
            purchasedQuantity: newlyPurchased,
            unit: item.unit.slice(0, 30) || 'Pieces',
            purchaseDate: input.date.slice(0, 20),
            expiryDate: item.expiryDate.slice(0, 20),
            storageType: item.storageLocation,
            price: 0
          });
          tx.set(doc(db, 'households', householdId, 'purchase_log', purchaseId), purLog);
        }

        return { remainingQuantity: remaining, log };
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes('Negative stock prevented') ||
          error.message.includes('no longer exists'))
      ) {
        throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, invPath);
    }
  },

  async recordWasteEvent(
    user: AppUser,
    item: FoodItem,
    quantityWasted: number,
    reason: WasteReason,
    currentDate: string,
    notes?: string
  ): Promise<WasteRecord> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');

    const qty = Math.min(100000, Math.max(0.01, Number(quantityWasted) || Number(item.quantity) || 1));
    const wasteId = genId('wst');
    const invPath = `households/${householdId}/inventory/${item.id}`;
    const costRatio = Math.min(1, qty / (item.quantity || 1));
    const estimatedValue = Math.min(1000000, Math.max(0, Math.round((item.price || 0) * costRatio)));

    const wasteRecord: WasteRecord = cleanPayload({
      id: wasteId,
      userId: user.id,
      householdId,
      actorName: user.name.slice(0, 100),
      itemId: item.id,
      itemName: item.name.trim().slice(0, 120) || 'Item',
      category: item.category.slice(0, 60) as FoodCategory,
      quantity: qty,
      unit: item.unit.trim().slice(0, 30) || 'Pieces',
      reason,
      estimatedValue,
      wastedDate: currentDate.slice(0, 20),
      notes: notes ? notes.trim().slice(0, 300) : `Marked wasted (${reason})`
    });

    try {
      await runTransaction(db, async tx => {
        const invRef = doc(db, 'households', householdId, 'inventory', item.id);
        const snap = await tx.get(invRef);
        if (snap.exists()) {
          const prevQty = Number(snap.data().quantity || 0);
          const remaining = Math.max(0, Number((prevQty - qty).toFixed(2)));
          tx.update(invRef, {
            quantity: remaining,
            status: remaining === 0 ? 'wasted' : 'active',
            notes: wasteRecord.notes || ''
          });
        }
        tx.set(doc(db, 'households', householdId, 'waste_records', wasteId), wasteRecord);
      });
      return wasteRecord;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, invPath);
    }
  },

  async addShoppingItem(
    user: AppUser,
    item: Omit<ShoppingItem, 'id' | 'status' | 'addedDate' | 'userId'>
  ): Promise<ShoppingItem> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');

    const id = genId('shp');
    const record: ShoppingItem = cleanPayload({
      id,
      userId: user.id,
      householdId,
      addedByName: user.name.slice(0, 100),
      itemName: item.itemName.trim().slice(0, 120) || 'Grocery Item',
      category: item.category.slice(0, 60) as FoodCategory,
      quantity: Math.min(100000, Math.max(0.01, Number(item.quantity) || 1)),
      unit: item.unit.trim().slice(0, 30) || 'Pieces',
      estimatedPrice:
        item.estimatedPrice !== undefined
          ? Math.min(1000000, Math.max(0, Number(item.estimatedPrice) || 0))
          : undefined,
      priority: item.priority || 'Medium',
      status: 'pending',
      notes: item.notes?.trim() ? item.notes.trim().slice(0, 300) : undefined,
      addedDate: todayIsoDate()
    });

    const path = `households/${householdId}/shopping_items/${id}`;
    try {
      await setDoc(doc(db, 'households', householdId, 'shopping_items', id), record);
      return record;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async toggleShoppingItem(user: AppUser, item: ShoppingItem): Promise<void> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');
    const path = `households/${householdId}/shopping_items/${item.id}`;
    const nextStatus = item.status === 'pending' ? 'purchased' : 'pending';
    try {
      await updateDoc(doc(db, 'households', householdId, 'shopping_items', item.id), {
        status: nextStatus
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteShoppingItem(user: AppUser, shoppingId: string): Promise<void> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');
    const path = `households/${householdId}/shopping_items/${shoppingId}`;
    try {
      await deleteDoc(doc(db, 'households', householdId, 'shopping_items', shoppingId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  async addCustomRecipe(user: AppUser, recipe: Omit<Recipe, 'id'>): Promise<Recipe> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');

    const id = genId('rec');
    const cleanIngredients = recipe.ingredients.slice(0, 30).map(ing => ({
      name: (ing.name || 'Ingredient').slice(0, 100),
      quantity: (ing.quantity || '1').slice(0, 60),
      ...(ing.category ? { category: ing.category } : {})
    }));
    const cleanInstructions = recipe.instructions
      .slice(0, 30)
      .map(step => step.slice(0, 400))
      .filter(Boolean);

    const record: Recipe = cleanPayload({
      id,
      householdId,
      name: recipe.name.trim().slice(0, 140) || 'Custom Recipe',
      category: recipe.category.trim().slice(0, 60) || 'Dinner',
      prepTime: recipe.prepTime.trim().slice(0, 30) || '10 mins',
      cookTime: recipe.cookTime.trim().slice(0, 30) || '15 mins',
      servings: Math.min(100, Math.max(1, Number(recipe.servings) || 2)),
      difficulty: recipe.difficulty || 'Easy',
      description: (recipe.description || '').slice(0, 500),
      ingredients: cleanIngredients.length > 0 ? cleanIngredients : [{ name: 'Water', quantity: '1 cup' }],
      instructions: cleanInstructions.length > 0 ? cleanInstructions : ['Prepare and serve fresh.'],
      tips: (recipe.tips || '').slice(0, 400),
      targetExpiringItems: recipe.targetExpiringItems?.slice(0, 20),
      imageEmoji: (recipe.imageEmoji || '🍳').slice(0, 16),
      imageUrl: recipe.imageUrl ? recipe.imageUrl.slice(0, 500) : undefined,
      isAiGenerated: recipe.isAiGenerated
    });

    const path = `households/${householdId}/recipes/${id}`;
    try {
      await setDoc(doc(db, 'households', householdId, 'recipes', id), record);
      return record;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async markNotificationRead(user: AppUser, notificationId: string): Promise<void> {
    const householdId = user.householdId;
    if (!householdId) throw new Error('No active household connected.');
    const path = `households/${householdId}/notifications/${notificationId}`;
    try {
      await updateDoc(doc(db, 'households', householdId, 'notifications', notificationId), {
        status: 'read'
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async markAllNotificationsRead(user: AppUser, unreadIds: string[]): Promise<void> {
    const householdId = user.householdId;
    if (!householdId || unreadIds.length === 0) return;
    const colPath = `households/${householdId}/notifications`;
    try {
      const ops = unreadIds.map(id => (b: ReturnType<typeof writeBatch>) => {
        b.update(doc(db, 'households', householdId, 'notifications', id), { status: 'read' });
      });
      await commitBatchedWrites(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, colPath);
    }
  },

  async runNotificationAndEmailCheck(params: {
    user: AppUser;
    household: HouseholdInfo;
    inventory: FoodItem[];
    existingNotifications: NotificationRecord[];
    members: HouseholdMember[];
    referenceDate: string;
    forceOnDateChange?: boolean;
    manualConfirmSend?: boolean;
    isTestEmail?: boolean;
    minWarningDaysOverride?: number;
  }): Promise<NotificationRunResult> {
    const {
      user,
      household,
      inventory,
      existingNotifications,
      members,
      referenceDate,
      forceOnDateChange = false,
      manualConfirmSend = false,
      isTestEmail = false,
      minWarningDaysOverride
    } = params;

    const householdId = household.householdId;
    const activeBatches = inventory.filter(i => i.status === 'active' && i.quantity > 0);
    const warningDays = Math.min(
      30,
      Math.max(1, Number(minWarningDaysOverride ?? user.expiryWarningDays ?? 1))
    );
    const globalLowStock = user.lowStockThreshold ?? 1;
    const existingDedupKeys = new Set(existingNotifications.map(n => n.dedupKey));
    const newlyCreated: NotificationRecord[] = [];

    if (!isTestEmail) {
      for (const item of activeBatches) {
        const days = calculateDaysRemaining(item.expiryDate, referenceDate);
        const itemLowThreshold = item.lowStockThreshold ?? globalLowStock;

        if (days < 0) {
          const dedupKey = `expired_${item.id}_${item.expiryDate}`.slice(0, 180);
          if (!existingDedupKeys.has(dedupKey)) {
            newlyCreated.push({
              notificationId: genId('ntf'),
              userId: user.id,
              householdId,
              inventoryId: item.id,
              itemName: item.name.slice(0, 120),
              message: `${item.name} (${item.quantity} ${item.unit}) expired ${Math.abs(days)} day(s) ago on ${item.expiryDate}.`.slice(
                0,
                400
              ),
              notificationType: 'expired',
              notificationDate: referenceDate.slice(0, 30),
              status: 'unread',
              dedupKey
            });
            existingDedupKeys.add(dedupKey);
          }
        } else if (days <= warningDays) {
          const dedupKey = `expiring_${item.id}_${item.expiryDate}_${referenceDate}`.slice(0, 180);
          if (!existingDedupKeys.has(dedupKey)) {
            newlyCreated.push({
              notificationId: genId('ntf'),
              userId: user.id,
              householdId,
              inventoryId: item.id,
              itemName: item.name.slice(0, 120),
              message: (days === 0
                ? `${item.name} (${item.quantity} ${item.unit}) expires TODAY!`
                : days === 1
                ? `${item.name} (${item.quantity} ${item.unit}) expires tomorrow (1 day left).`
                : `${item.name} (${item.quantity} ${item.unit}) expires in ${days} days.`
              ).slice(0, 400),
              notificationType: 'expiring_soon',
              notificationDate: referenceDate.slice(0, 30),
              status: 'unread',
              dedupKey
            });
            existingDedupKeys.add(dedupKey);
          }
        }

        if (item.quantity <= itemLowThreshold) {
          const dedupKey = `lowstock_${item.id}_${item.quantity}`.slice(0, 180);
          if (!existingDedupKeys.has(dedupKey)) {
            newlyCreated.push({
              notificationId: genId('ntf'),
              userId: user.id,
              householdId,
              inventoryId: item.id,
              itemName: item.name.slice(0, 120),
              message: `Low stock alert: ${item.name} is down to ${item.quantity} ${item.unit} (threshold: ${itemLowThreshold}).`.slice(
                0,
                400
              ),
              notificationType: 'low_stock',
              notificationDate: referenceDate.slice(0, 30),
              status: 'unread',
              dedupKey
            });
            existingDedupKeys.add(dedupKey);
          }
        }
      }

      if (newlyCreated.length > 0) {
        try {
          const ops = newlyCreated.map(n => (b: ReturnType<typeof writeBatch>) => {
            b.set(
              doc(db, 'households', householdId, 'notifications', n.notificationId),
              cleanPayload(n)
            );
          });
          await commitBatchedWrites(ops);
        } catch (error) {
          handleFirestoreError(
            error,
            OperationType.CREATE,
            `households/${householdId}/notifications`
          );
        }

        if (
          user.browserNotificationsEnabled &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          const first = newlyCreated[0];
          try {
            new Notification(`${household.name} Alert`, {
              body:
                newlyCreated.length === 1
                  ? first.message
                  : `${newlyCreated.length} new alerts: ${first.message}`
            });
          } catch {
            // ignore browser notification block
          }
        }
      }
    }

    // Determine enabled members and due expiry items
    const enabledMembers = members.filter(m => m.receiveExpiryAlerts !== false);
    const recipientEmails = Array.from(
      new Set(
        enabledMembers
          .map(member => normalizeEmailKey(member.notificationEmail || member.email))
          .filter(email => EMAIL_REGEX.test(email))
      )
    );

    const itemsDue = activeBatches
      .map(item => ({
        ...item,
        daysRemaining: calculateDaysRemaining(item.expiryDate, referenceDate)
      }))
      .filter(i => {
        if (i.daysRemaining < 0) return user.notifyOnExpired !== false;
        if (i.daysRemaining === 0) return user.notifyOnDayOfExpiry !== false;
        return i.daysRemaining <= warningDays || i.daysRemaining <= 1;
      })
      .sort((a, b) => a.daysRemaining - b.daysRemaining);

    const dispatchedEmails: EmailDispatchLog[] = [];
    let emailsSentCount = 0;
    let emailsQueuedNoSmtpCount = 0;
    let emailsFailedCount = 0;
    let gmailAuthExpired = false;
    let pendingAlertsCount = 0;

    if (recipientEmails.length === 0 || (!isTestEmail && itemsDue.length === 0)) {
      return {
        createdNotifications: newlyCreated,
        dispatchedEmails,
        emailSystemConfigured: false,
        pendingAlertsCount: 0,
        summary: {
          activeMembersCount: members.length,
          enabledMembersCount: enabledMembers.length,
          itemsDueCount: itemsDue.length,
          emailsSentCount: 0,
          emailsQueuedNoSmtpCount: 0,
          emailsFailedCount: 0
        }
      };
    }

    const digestItems = isTestEmail ? itemsDue.slice(0, 10) : itemsDue;
    const digestKey = isTestEmail
      ? `test_${Date.now()}`
      : digestItems
          .map(i => `${i.id}_${i.expiryDate}_${i.daysRemaining}`)
          .sort()
          .join('|');

    const recipientDigest = recipientEmails.slice().sort().join(',');
    const dedupDocId = buildEmailDedupDocId(
      householdId,
      recipientDigest,
      referenceDate,
      digestKey,
      'queued'
    );

    // Check dedup unless manual test or explicit manual send
    let dedupExists = false;
    if (!isTestEmail) {
      try {
        const dedupSnap = await getDocResilient(
          doc(db, 'households', householdId, 'email_dedup', dedupDocId)
        );
        dedupExists = dedupSnap.exists();
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.GET,
          `households/${householdId}/email_dedup/${dedupDocId}`
        );
      }
    }

    const alreadyDispatched = dedupExists && !manualConfirmSend && !forceOnDateChange;
    if (alreadyDispatched) {
      return {
        createdNotifications: newlyCreated,
        dispatchedEmails,
        emailSystemConfigured: false,
        pendingAlertsCount: 0,
        summary: {
          activeMembersCount: members.length,
          enabledMembersCount: enabledMembers.length,
          itemsDueCount: itemsDue.length,
          emailsSentCount: 0,
          emailsQueuedNoSmtpCount: 0,
          emailsFailedCount: 0
        }
      };
    }

    if (!manualConfirmSend && !isTestEmail) {
      // Prompt user via Global Modal in App.tsx rather than silently queuing
      pendingAlertsCount = itemsDue.length;
      return {
        createdNotifications: newlyCreated,
        dispatchedEmails,
        emailSystemConfigured: false,
        pendingAlertsCount,
        summary: {
          activeMembersCount: members.length,
          enabledMembersCount: enabledMembers.length,
          itemsDueCount: itemsDue.length,
          emailsSentCount: 0,
          emailsQueuedNoSmtpCount: 0,
          emailsFailedCount: 0
        }
      };
    }

    const subject = `${isTestEmail ? '[Test Alert] ' : ''}${household.name} expiry alert`;
    const preview = digestItems
      .map(item => `${item.name} (${item.daysRemaining < 0 ? 'expired' : `${item.daysRemaining}d left`})`)
      .join(', ');

    const finalLogStatus: EmailDispatchLog['status'] = 'queued_no_smtp';

    const logId = genId('eml');
    const logEntry: EmailDispatchLog = cleanPayload({
      id: logId,
      householdId,
      userId: user.id,
      recipientEmail: recipientEmails.join(', ').slice(0, 150),
      recipientName:
        recipientEmails.length > 1
          ? `${recipientEmails.length} Household Members`
          : (enabledMembers[0]?.name || user.name).slice(0, 100),
      subject,
      itemCount: digestItems.length,
      preview,
      status: finalLogStatus,
      sentAt: new Date().toISOString()
    });

    dispatchedEmails.push(logEntry);
    emailsQueuedNoSmtpCount = recipientEmails.length;

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'households', householdId, 'email_logs', logId), logEntry);
      if (!isTestEmail) {
        const dedupRef = doc(db, 'households', householdId, 'email_dedup', dedupDocId);
        if (dedupExists) {
          batch.update(dedupRef, {
            status: finalLogStatus,
            sentDate: referenceDate.slice(0, 20)
          });
        } else {
          batch.set(dedupRef, {
            dedupId: dedupDocId,
            householdId,
            userId: user.id,
            sentDate: referenceDate.slice(0, 20),
            status: finalLogStatus,
            createdAt: new Date().toISOString()
          });
        }
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `households/${householdId}/email_logs/${logId}`);
    }

    return {
      createdNotifications: newlyCreated,
      dispatchedEmails,
      emailSystemConfigured: false,
      gmailAuthExpired,
      pendingAlertsCount: 0,
      summary: {
        activeMembersCount: members.length,
        enabledMembersCount: enabledMembers.length,
        itemsDueCount: itemsDue.length,
        emailsSentCount,
        emailsQueuedNoSmtpCount,
        emailsFailedCount
      }
    };
  },

  async resetHouseholdWorkspace(user: AppUser, household: HouseholdInfo): Promise<void> {
    if (user.memberRole !== 'household_admin' && household.adminUserId !== user.id) {
      throw new Error('Only the household admin can reset household inventory.');
    }

    const householdId = household.householdId;
    const subcollections = [
      'inventory',
      'purchase_log',
      'consumption_log',
      'waste_records',
      'shopping_items',
      'notifications',
      'recipes',
      'email_logs',
      'email_dedup'
    ];

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    for (const sub of subcollections) {
      const path = `households/${householdId}/${sub}`;
      try {
        const snap = await getDocs(
          query(collection(db, 'households', householdId, sub), where('householdId', '==', householdId))
        );
        snap.docs.forEach(d => {
          ops.push(b => b.delete(d.ref));
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }

    if (ops.length > 0) {
      try {
        await commitBatchedWrites(ops);
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `households/${householdId}`);
      }
    }
  },

  exportHouseholdSnapshot(params: {
    household: HouseholdInfo | null;
    members: HouseholdMember[];
    masterItems: GroceryMasterItem[];
    freshnessRules: FreshnessRule[];
    foodItems: FoodItem[];
    purchaseLogs: PurchaseLog[];
    consumptionLogs: ConsumptionLog[];
    wasteRecords: WasteRecord[];
    shoppingItems: ShoppingItem[];
    notifications: NotificationRecord[];
    recipes: Recipe[];
    emailLogs: EmailDispatchLog[];
  }): Record<string, unknown> {
    return {
      exportedAt: new Date().toISOString(),
      household: params.household,
      members: params.members,
      masterItems: params.masterItems,
      freshnessRules: params.freshnessRules,
      foodItems: params.foodItems,
      purchaseLogs: params.purchaseLogs,
      consumptionLogs: params.consumptionLogs,
      wasteRecords: params.wasteRecords,
      shoppingItems: params.shoppingItems,
      notifications: params.notifications,
      recipes: params.recipes,
      emailLogs: params.emailLogs
    };
  }
};
