import React, { useState, useEffect } from 'react';
import {
  ShoppingBag,
  Mail,
  User,
  AlertTriangle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  LogIn,
  UserPlus,
  ArrowLeft,
  Leaf,
  Users,
  Home,
  Building2,
  Store,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  Plus
} from 'lucide-react';
import businessInventoryHero from '../assets/images/business_inventory_hero_1797605563062.jpg';
import { AppUser, BusinessType, HouseholdInfo, HouseholdMember } from '../types';
import { BUSINESS_TYPES } from '../utils/roles';
import { ApiClient } from '../services/apiClient';
import { isValidInviteCodeFormat, normalizeInviteCode } from '../services/apiDataService';

interface AuthLandingProps {
  onLoginSuccess: (ctx: { user: AppUser; household: HouseholdInfo; alreadyExisted?: boolean }) => void;
  initialMode?: 'login' | 'register';
  initialRegHouseholdMode?: 'create' | 'join';
  onBackToPantry?: () => void;
  householdMembers?: HouseholdMember[];
  infoBanner?: string | null;
}

const PASSWORD_RECOVERY_SUCCESS_MESSAGE =
  'Password reset successfully. Please log in with your new password.';

export const AuthLanding: React.FC<AuthLandingProps> = ({
  onLoginSuccess,
  initialMode = 'login',
  initialRegHouseholdMode = 'create',
  onBackToPantry,
  infoBanner = null
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'register'>(initialMode);
  const [authScreen, setAuthScreen] = useState<'auth' | 'forgot'>('auth');
  const [forgotEmail, setForgotEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [regHouseholdMode, setRegHouseholdMode] = useState<'create' | 'join'>(
    initialRegHouseholdMode
  );
  const [heroImageBroken, setHeroImageBroken] = useState<boolean>(false);

  const [fbUser, setFbUser] = useState<{ email: string } | null>(null);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [linkedCtx, setLinkedCtx] = useState<{
    user: AppUser;
    household: HouseholdInfo;
  } | null>(null);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginInviteCode, setLoginInviteCode] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginErrorCode, setLoginErrorCode] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(infoBanner);

  // Register / Household Setup state
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regEmailStatus, setRegEmailStatus] = useState<'idle' | 'checking' | 'new' | 'existing'>(
    'idle'
  );
  const [regEmailProviders, setRegEmailProviders] = useState<string[]>([]);
  const [checkedRegEmail, setCheckedRegEmail] = useState('');
  const [regName, setRegName] = useState('');
  const [regNotificationEmail, setRegNotificationEmail] = useState('');
  const [regRelation, setRegRelation] = useState('Business Owner');
  const [regHouseholdName, setRegHouseholdName] = useState('');
  const [regBusinessType, setRegBusinessType] = useState<BusinessType>('Shop');
  const [regInviteCode, setRegInviteCode] = useState('');
  const [regHouseholdSize, setRegHouseholdSize] = useState(6);
  const [regAdditionalEmails, setRegAdditionalEmails] = useState<string[]>(['', '', '', '', '']);
  const [regCurrency, setRegCurrency] = useState('₹');
  const [regExpiryWarningDays, setRegExpiryWarningDays] = useState(7);
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regErrorCode, setRegErrorCode] = useState<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    let removeLegacyResetData = false;
    if (url.hash.startsWith('#reset-password')) {
      url.hash = '';
      removeLegacyResetData = true;
    }
    if (url.searchParams.get('mode') === 'resetPassword') {
      url.search = '';
      removeLegacyResetData = true;
    }
    if (removeLegacyResetData) {
      window.history.replaceState({}, '', url.toString());
    }

    const params = new URLSearchParams(window.location.search);
    const inviteParam = params.get('invite')?.trim().toUpperCase();
    if (inviteParam) {
      setAuthMode('register');
      setRegHouseholdMode('join');
      setRegInviteCode(inviteParam);
      setLoginInviteCode(inviteParam);
      return;
    }
    setAuthMode(initialMode);
    setRegHouseholdMode(initialRegHouseholdMode);
  }, [initialMode, initialRegHouseholdMode]);

  useEffect(() => {
    if (forgotMessage !== PASSWORD_RECOVERY_SUCCESS_MESSAGE) return;
    const timeout = window.setTimeout(() => {
      setAuthScreen('auth');
      setAuthMode('login');
      setForgotMessage(null);
      setRecoveryCode('');
      setNewPassword('');
      setConfirmNewPassword('');
    }, 2500);
    return () => window.clearTimeout(timeout);
  }, [forgotMessage]);

  useEffect(() => {
    setStatusNotice(infoBanner || null);
  }, [infoBanner]);

  // Check whether this backend already has an account for the entered email.
  useEffect(() => {
    if (authMode !== 'register' || fbUser) {
      return;
    }
    const clean = regEmail.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setRegEmailStatus('idle');
      setRegEmailProviders([]);
      setCheckedRegEmail('');
      return;
    }
    if (checkedRegEmail === clean && (regEmailStatus === 'new' || regEmailStatus === 'existing')) {
      return;
    }

    let cancelled = false;
    setRegEmailStatus('checking');
    const timer = window.setTimeout(async () => {
      try {
        const res = await ApiClient.checkEmailRegistered(clean);
        if (cancelled) return;
        setCheckedRegEmail(clean);
        setRegEmailProviders(res.registered ? ['password'] : []);
        setRegEmailStatus(res.registered ? 'existing' : 'new');
      } catch {
        if (!cancelled) {
          setRegEmailStatus('idle');
        }
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authMode, fbUser, regEmail, checkedRegEmail, regEmailStatus]);

  const handleSwitchGoogleAccount = async () => {
    setLoginError('Sign in with the email and password registered for this FreshKeep account.');
  };

  const handleSignOutCurrentAuth = async () => {
    setFbUser(null);
    setLinkedCtx(null);
  };

  const openPasswordRecovery = (email = '') => {
    setForgotEmail(email);
    setForgotError(null);
    setForgotMessage(null);
    setRecoveryCode('');
    setNewPassword('');
    setConfirmNewPassword('');
    setAuthScreen('forgot');
  };

  const handlePasswordRecovery = async () => {
    setForgotError(null);
    setForgotMessage(null);

    const cleanEmail = forgotEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setForgotError('Please enter a valid email address.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setForgotError('The passwords do not match.');
      return;
    }
    const characterClasses = [
      /[a-z]/.test(newPassword),
      /[A-Z]/.test(newPassword),
      /\d/.test(newPassword),
      /[^A-Za-z0-9]/.test(newPassword)
    ].filter(Boolean).length;
    if (newPassword.length < 12 || newPassword.length > 200 || characterClasses < 3) {
      setForgotError(
        'Use at least 12 characters and include at least 3 of: lowercase, uppercase, number, and symbol.'
      );
      return;
    }
    if (!recoveryCode.trim()) {
      setForgotError('Enter one of your enrolled recovery codes.');
      return;
    }

    setForgotLoading(true);
    try {
      const result = await ApiClient.recoverPassword(
        cleanEmail,
        recoveryCode,
        newPassword,
        confirmNewPassword
      );
      setLoginEmail(cleanEmail);
      setRecoveryCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setForgotMessage(result.message);
    } catch (err: any) {
      setForgotError(err?.message || 'Unable to change your password right now.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginErrorCode(null);
    setStatusNotice(null);

    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLoginError('Please enter a valid email address.');
      return;
    }
    if (loginPassword.length < 8) {
      setLoginError('Please enter your password.');
      return;
    }

    const cleanCode = normalizeInviteCode(loginInviteCode);
    if (cleanCode && !isValidInviteCodeFormat(cleanCode)) {
      setLoginError('Invalid invitation code. Please enter a valid 12-character code like FRESH-7K4M2P.');
      return;
    }

    setLoginLoading(true);
    try {
      const signedIn = await ApiClient.login(cleanEmail, loginPassword, cleanCode || undefined);
      let ctx = { user: signedIn.user, household: signedIn.household };
      if (cleanCode && cleanCode !== signedIn.household.inviteCode) {
        ctx = await ApiClient.joinHousehold(cleanCode);
      }
      onLoginSuccess(ctx);
    } catch (err: any) {
      setLoginError(err?.message || 'Unable to sign in. Please verify your email and password.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleGoogleSignIn = async (forceChooser = false) => {
    setLoginError('Google sign-in is not enabled for backend household accounts. Use your email and password.');
  };

  const handleHouseholdSizeChange = (rawVal: string) => {
    const parsed = parseInt(rawVal, 10);
    const clamped = Math.max(1, Math.min(50, Number.isFinite(parsed) ? parsed : 1));
    setRegHouseholdSize(clamped);
    setRegError(null);
    const neededAdditional = Math.max(0, clamped - 1);
    setRegAdditionalEmails(prev => {
      if (prev.length === neededAdditional) return prev;
      if (prev.length > neededAdditional) return prev.slice(0, neededAdditional);
      return [...prev, ...Array(neededAdditional - prev.length).fill('')];
    });
  };

  const handleAdditionalEmailChange = (slotIdx: number, value: string) => {
    setRegError(null);
    const maxAdditional = Math.max(0, regHouseholdSize - 1);
    if (value.includes(',')) {
      const parts = value
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      const availableFromSlot = maxAdditional - slotIdx;
      if (parts.length > availableFromSlot) {
        setRegError(
          `You selected ${regHouseholdSize} staff seats, so only ${regHouseholdSize} emails (1 owner + ${maxAdditional} staff) can be connected.`
        );
      }
      setRegAdditionalEmails(prev => {
        const next = prev.slice(0, maxAdditional);
        parts.slice(0, availableFromSlot).forEach((emailPart, offset) => {
          next[slotIdx + offset] = emailPart;
        });
        return next;
      });
      return;
    }

    setRegAdditionalEmails(prev => {
      const next = prev.slice(0, maxAdditional);
      while (next.length < maxAdditional) next.push('');
      next[slotIdx] = value;
      return next;
    });
  };

  const handleAddEmailSlot = () => {
    setRegError(null);
    setRegHouseholdSize(prev => Math.min(50, Math.max(prev + 1, regAdditionalEmails.length + 2)));
    setRegAdditionalEmails(prev => (prev.length >= 49 ? prev : [...prev, '']));
  };

  const submitRegistrationWithAuth = async (useGoogleAuth: boolean) => {
    setRegError(null);
    setRegErrorCode(null);
    setStatusNotice(null);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const cleanRegEmail = regEmail.trim().toLowerCase();
    const cleanNotifEmail = regNotificationEmail.trim().toLowerCase();
    if (useGoogleAuth) {
      setRegError('Register with your work email and password.');
      return;
    }

    if (!cleanRegEmail || !emailRegex.test(cleanRegEmail)) {
      setRegError('Please enter a valid work email address.');
      return;
    }
    if (regPassword.length < 8) {
      setRegError('Password must be at least 8 characters long.');
      return;
    }

    if (cleanNotifEmail && !emailRegex.test(cleanNotifEmail)) {
      setRegError('Please enter a valid alert email address.');
      return;
    }

    const cleanCode = normalizeInviteCode(regInviteCode);
    if (regHouseholdMode === 'join' && (!cleanCode || !isValidInviteCodeFormat(cleanCode))) {
      setRegError(
        'Enter a valid business staff invitation code like FRESH-7K4M2P.'
      );
      return;
    }

    let extraEmails: string[] = [];
    if (regHouseholdMode === 'create') {
      const maxAdditional = Math.max(0, regHouseholdSize - 1);
      const rawExtras = regAdditionalEmails
        .slice(0, maxAdditional)
        .map(s => s.trim().toLowerCase())
        .filter(Boolean);

      const seenEmails = new Set<string>();
      for (const extra of rawExtras) {
        if (!emailRegex.test(extra)) {
          setRegError(`Invalid staff member email format: "${extra}".`);
          return;
        }
        if (seenEmails.has(extra)) {
          setRegError(
            `Duplicate email "${extra}". Each employee must have a unique email address.`
          );
          return;
        }
        seenEmails.add(extra);
        extraEmails.push(extra);
      }
    }

    setRegLoading(true);
    try {
      const result = await ApiClient.register({
        mode: regHouseholdMode,
        name: regName.trim() || cleanRegEmail.split('@')[0],
        email: cleanRegEmail,
        notificationEmail: cleanNotifEmail || cleanRegEmail,
        password: regPassword,
        relation: regHouseholdMode === 'create' ? 'Business Owner' : regRelation,
        householdName: regHouseholdName.trim() || undefined,
        businessType: regHouseholdMode === 'create' ? regBusinessType : undefined,
        householdSize: regHouseholdSize,
        currency: regCurrency,
        expiryWarningDays: regExpiryWarningDays,
        additionalMemberEmails: extraEmails,
        inviteCode: cleanCode || undefined
      });
      onLoginSuccess({
        user: result.user,
        household: result.household,
        alreadyExisted: false
      });
    } catch (err: any) {
      setRegErrorCode(null);
      const msg = err?.message || 'Could not complete setup. Please try again.';
      setRegError(msg);
    } finally {
      setRegLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitRegistrationWithAuth(false);
  };

  const switchMode = (mode: 'login' | 'register') => {
    setAuthScreen('auth');
    setAuthMode(mode);
    setLoginError(null);
    setLoginErrorCode(null);
    setRegError(null);
    setRegErrorCode(null);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-sky-50/50 to-amber-50/70 text-slate-900 flex flex-col font-sans selection:bg-emerald-500 selection:text-white">
      {/* Vibrant Top Accent Hairline */}
      <div className="h-1 w-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 shrink-0" />

      {/* Clean Single-Row Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-600 via-teal-600 to-sky-600 text-white flex items-center justify-center shadow-sm">
            <Building2 className="w-4 h-4" />
          </div>
          <span className="font-extrabold text-lg tracking-tight text-slate-900 whitespace-nowrap">
            FreshKeep
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {onBackToPantry && (
            <button
              type="button"
              onClick={onBackToPantry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 border border-slate-200 text-xs font-semibold text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </button>
          )}

          <div className="flex items-center p-1 rounded-xl bg-white border border-slate-200 shadow-xs">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                authMode === 'login'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                authMode === 'register'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register / Join Business
            </button>
          </div>
        </div>
      </header>

      {/* Main Balanced Split Layout */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-8 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Panel: Business Packaged Stock Showcase */}
          <div className="lg:col-span-6 order-2 lg:order-1 flex flex-col justify-between rounded-3xl bg-gradient-to-br from-emerald-700 via-teal-700 to-sky-800 p-6 sm:p-8 text-white shadow-xl">
            <div className="space-y-5">
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-amber-200 tracking-wide">
                  Retail Shops · Supermarkets · Hotels · Restaurants
                </p>
                <h1
                  className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white leading-tight"
                  style={{ textWrap: 'balance' }}
                >
                  Packaged Products Inventory &amp; Expiry Control.
                </h1>
                <p className="text-xs sm:text-sm text-emerald-50/90 leading-relaxed max-w-lg">
                  Track packaged stock batches, barcodes, suppliers, purchase prices, and multi-tier expiry dates across your store or hospitality storeroom with isolated staff workspaces.
                </p>
              </div>

              {/* Framed Packaged Storeroom Image */}
              <div className="relative aspect-[16/9] w-full rounded-2xl overflow-hidden border border-white/20 shadow-lg bg-emerald-900">
                {!heroImageBroken ? (
                  <img
                    src={businessInventoryHero}
                    alt="Clean retail store and hotel pantry shelves organized with packaged milk cartons, rice bags, cooking oil bottles, pasta boxes, and canned goods"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImageBroken(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-emerald-600 via-teal-600 to-amber-500">
                    <Store className="w-12 h-12 text-white/90" />
                  </div>
                )}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
                <div className="absolute bottom-3.5 left-4 right-4 flex items-center justify-between gap-2 text-xs text-white">
                  <span className="font-semibold">Barcode, Batch &amp; Lot Tracking</span>
                  <span className="text-amber-200 font-medium">Role-Based Staff Access</span>
                </div>
              </div>
            </div>

            {/* 3 Color-Coded Capability Highlights */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-6 mt-6 border-t border-white/15">
              <div className="flex items-start gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
                  <BellRing className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-xs font-bold text-white">7-Tier Expiry Tracker</div>
                  <p className="text-[11px] text-emerald-100/80 leading-snug">
                    Alerts 30d, 15d, 7d, 1d, today &amp; expired
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-emerald-400 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
                  <CheckCircle2 className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-xs font-bold text-white">Business Isolation</div>
                  <p className="text-[11px] text-emerald-100/80 leading-snug">
                    Dedicated staff codes per shop or hotel
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-sky-300 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
                  <Building2 className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-xs font-bold text-white">Audit &amp; Reports</div>
                  <p className="text-[11px] text-emerald-100/80 leading-snug">
                    Stock logs, purchase history &amp; CSV export
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Panel: Clean White Elevated Login & Register Card */}
          <div className="lg:col-span-6 order-1 lg:order-2 flex items-center">
            <div className="w-full max-w-lg mx-auto bg-white rounded-3xl border border-emerald-200/80 shadow-xl overflow-hidden">
              <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-amber-400" />

              <div className="p-6 sm:p-8 space-y-5">
                {/* Title & Segmented Switch */}
                <div className="space-y-4">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                      {authScreen === 'forgot'
                        ? 'Recover your password'
                        : authMode === 'login'
                        ? 'Sign in to your business'
                        : regHouseholdMode === 'create'
                        ? 'Register your business'
                        : 'Join business staff team'}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      {authScreen === 'forgot'
                        ? 'Enter your registered email, an enrolled recovery code, and a new password.'
                        : authMode === 'login'
                        ? 'Access your Shop, Supermarket, Hotel, or Restaurant inventory dashboard.'
                        : regHouseholdMode === 'create'
                        ? 'Set up an isolated workspace for your shop or hotel and generate a staff invite code.'
                        : 'Enter the Business Staff Invite Code provided by your Business Owner.'}
                    </p>
                  </div>

                  {authScreen === 'auth' && (
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/70">
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className={`py-2 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        authMode === 'login'
                          ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Sign In</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className={`py-2 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        authMode === 'register'
                          ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Register / Join Business</span>
                    </button>
                  </div>
                  )}
                </div>

                {/* Signed-In Account Status Pill */}
                {fbUser && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span className="text-slate-700 truncate">
                          Signed in: <strong className="text-slate-900">{fbUser.email}</strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={handleSwitchGoogleAccount}
                          disabled={switchingAccount}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-200 text-[11px] font-semibold text-emerald-800 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${switchingAccount ? 'animate-spin' : ''}`} />
                          <span>Switch</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSignOutCurrentAuth}
                          className="inline-flex items-center px-2 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 text-[11px] font-semibold text-slate-600 hover:text-rose-700 cursor-pointer"
                        >
                          Sign Out
                        </button>
                      </div>
                    </div>

                    {linkedCtx && (
                      <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold text-sky-950 truncate">
                            Saved Household: {linkedCtx.household.name}
                          </div>
                          <div className="text-[11px] text-sky-800 font-mono">
                            Permanent Code: {linkedCtx.household.inviteCode}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onLoginSuccess({ ...linkedCtx, alreadyExisted: true })}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer shrink-0"
                        >
                          <span>Open Dashboard</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {statusNotice && statusNotice !== loginError && statusNotice !== regError && (() => {
                  const isErrorNotice =
                    statusNotice.startsWith('Access Denied!') ||
                    statusNotice.toLowerCase().includes('removed') ||
                    statusNotice.toLowerCase().includes('not authorized');
                  return (
                    <div
                      role={isErrorNotice ? 'alert' : 'status'}
                      className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                        isErrorNotice
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      {isErrorNotice ? (
                        <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                      )}
                      <span>{statusNotice}</span>
                    </div>
                  );
                })()}

                {authScreen === 'forgot' ? (
                  <div className="space-y-4">
                    {forgotError && (
                      <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                        {forgotError}
                      </div>
                    )}
                    {forgotMessage && (
                      <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                        {forgotMessage}
                      </div>
                    )}
                    <div className="space-y-3">
                      <div>
                        <label htmlFor="forgot-password-email" className="block text-xs font-semibold text-slate-700 mb-1">
                          Registered Email
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-emerald-600 absolute left-3 top-2.5" />
                          <input
                            id="forgot-password-email"
                            type="email"
                            autoComplete="email"
                            value={forgotEmail}
                            onChange={e => {
                              setForgotEmail(e.target.value);
                              setRecoveryCode('');
                              setForgotMessage(null);
                              setForgotError(null);
                            }}
                            placeholder="member@example.com"
                            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                            required
                          />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="recovery-code" className="block text-xs font-semibold text-slate-700 mb-1">
                          Recovery Code
                        </label>
                        <input
                          id="recovery-code"
                          type="text"
                          autoComplete="off"
                          autoCapitalize="characters"
                          spellCheck={false}
                          value={recoveryCode}
                          onChange={e => setRecoveryCode(e.target.value)}
                          placeholder="ABCD-EF01-2345-6789-..."
                          className="w-full px-3 py-2 text-xs sm:text-sm font-mono tracking-wide bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                          required
                        />
                      </div>
                      <div>
                        <label htmlFor="recovery-new-password" className="block text-xs font-semibold text-slate-700 mb-1">
                          New Password
                        </label>
                        <input
                          id="recovery-new-password"
                          type="password"
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={e => setNewPassword(e.target.value)}
                          className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900"
                          required
                        />
                      </div>
                      <div>
                        <label htmlFor="recovery-confirm-password" className="block text-xs font-semibold text-slate-700 mb-1">
                          Confirm New Password
                        </label>
                        <input
                          id="recovery-confirm-password"
                          type="password"
                          autoComplete="new-password"
                          value={confirmNewPassword}
                          onChange={e => setConfirmNewPassword(e.target.value)}
                          className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900"
                          required
                        />
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Use at least 12 characters and at least 3 character types: lowercase,
                        uppercase, number, or symbol. Each enrolled recovery code works once.
                      </p>
                      <button
                        type="button"
                        onClick={handlePasswordRecovery}
                        disabled={forgotLoading}
                        className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-600 hover:brightness-105 text-white rounded-xl font-bold text-sm shadow-md shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {forgotLoading ? 'Resetting Password...' : 'Reset Password'}
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthScreen('auth');
                        setLoginEmail(forgotEmail.trim());
                        setForgotMessage(null);
                        setForgotError(null);
                        setRecoveryCode('');
                        setNewPassword('');
                        setConfirmNewPassword('');
                      }}
                      className="w-full text-center text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                    >
                      Back to Sign In
                    </button>
                  </div>
                ) : authMode === 'login' ? (
                  <div className="space-y-4">
                    {loginError && (
                      <div
                        role="alert"
                        className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-2"
                      >
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                          <span>{loginError}</span>
                        </div>
                        {(loginErrorCode === 'auth/existing-email-wrong-password' ||
                          loginErrorCode === 'auth/google-account-only' ||
                          loginErrorCode === 'auth/network-request-failed') && (
                          <div className="flex flex-wrap items-center gap-2 pl-6">
                            {loginEmail.trim() && (
                              <button
                                type="button"
                                onClick={() => openPasswordRecovery(loginEmail)}
                                className="px-2.5 py-1 rounded-lg bg-white hover:bg-sky-50 border border-rose-200 text-[11px] font-semibold text-sky-800 cursor-pointer"
                              >
                                Reset Password with Recovery Code
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <form onSubmit={handleEmailSignIn} className="space-y-3" noValidate>
                      <div>
                        <label
                          htmlFor="login-email"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Email Address
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-emerald-600 absolute left-3 top-2.5" />
                          <input
                            id="login-email"
                            type="email"
                            autoComplete="email"
                            value={loginEmail}
                            onChange={e => {
                              setLoginEmail(e.target.value);
                              if (loginError) setLoginError(null);
                              if (loginErrorCode) setLoginErrorCode(null);
                            }}
                            placeholder="member@example.com"
                            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                            required
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="login-password"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Password
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-emerald-600 absolute left-3 top-2.5" />
                          <input
                            id="login-password"
                            type={showLoginPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            value={loginPassword}
                            onChange={e => {
                              setLoginPassword(e.target.value);
                              if (loginError) setLoginError(null);
                            }}
                            placeholder="Enter your password"
                            className="w-full pl-9 pr-9 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowLoginPassword(v => !v)}
                            aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                          >
                            {showLoginPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => openPasswordRecovery(loginEmail)}
                            className="text-xs font-semibold text-sky-700 hover:text-sky-900 hover:underline cursor-pointer"
                          >
                            Forgot Password?
                          </button>
                        </div>
                      </div>

                      <div className="pt-1 space-y-1.5">
                        <label
                          htmlFor="login-invite-code"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Business Staff Code (Optional — auto-detected for existing staff)
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-sky-600 absolute left-3 top-2.5" />
                          <input
                            id="login-invite-code"
                            type="text"
                            value={loginInviteCode}
                            onChange={e => setLoginInviteCode(e.target.value.toUpperCase())}
                            placeholder="e.g. FRESH-7K4M2P"
                            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm font-mono uppercase bg-sky-50/50 focus:bg-white border border-sky-200 rounded-xl focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 text-slate-900"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loginLoading}
                        className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-600 hover:brightness-105 text-white rounded-xl font-bold text-sm shadow-md shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        <span>
                          {loginLoading
                            ? 'Verifying Business Access...'
                            : loginInviteCode.trim()
                            ? `Sign In & Join (${normalizeInviteCode(loginInviteCode)})`
                            : 'Sign In'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </form>

                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <button
                        type="button"
                        onClick={() => {
                          setRegHouseholdMode('create');
                          switchMode('register');
                        }}
                        className="font-bold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                      >
                        Register a new business
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRegHouseholdMode('join');
                          switchMode('register');
                        }}
                        className="font-bold text-sky-700 hover:text-sky-800 hover:underline cursor-pointer"
                      >
                        Join as Staff Member
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    {/* Register Business vs Join Staff Toggle */}
                    <div className="grid grid-cols-2 gap-2 mb-4">
                      <button
                        type="button"
                        onClick={() => {
                          setRegHouseholdMode('create');
                          setRegRelation('Business Owner');
                          setRegError(null);
                          setRegErrorCode(null);
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                          regHouseholdMode === 'create'
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-800 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        <span>Register Business</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRegHouseholdMode('join');
                          setRegRelation('Staff Member');
                          setRegError(null);
                          setRegErrorCode(null);
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                          regHouseholdMode === 'join'
                            ? 'bg-sky-50 border-sky-500 text-sky-900 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Join Business Staff</span>
                      </button>
                    </div>

                    {regError && (
                      <div
                        role="alert"
                        className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-2"
                      >
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                          <span>{regError}</span>
                        </div>
                        {(regErrorCode === 'auth/existing-email-wrong-password' ||
                          regErrorCode === 'auth/google-account-only' ||
                          regErrorCode === 'auth/network-request-failed') && (
                          <div className="flex flex-wrap items-center gap-2 pl-6">
                            {regEmail.trim() && (
                              <button
                                type="button"
                                onClick={() => openPasswordRecovery(regEmail)}
                                className="px-2.5 py-1 rounded-lg bg-white hover:bg-sky-50 border border-rose-200 text-[11px] font-semibold text-sky-800 cursor-pointer"
                              >
                                Reset Password with Recovery Code
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <form onSubmit={handleRegisterSubmit} className="space-y-3.5" noValidate>
                      {regHouseholdMode === 'join' ? (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Business Staff Invitation Code
                          </label>
                          <div className="relative">
                            <KeyRound className="w-4 h-4 text-sky-600 absolute left-3 top-2.5" />
                            <input
                              type="text"
                              value={regInviteCode}
                              onChange={e => setRegInviteCode(e.target.value.toUpperCase())}
                              placeholder="e.g. FRESH-7K4M2P"
                              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm font-mono uppercase bg-sky-50/50 focus:bg-white border border-sky-200 rounded-xl focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 text-slate-900"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Business / Shop / Hotel Name
                            </label>
                            <div className="relative">
                              <Building2 className="w-4 h-4 text-emerald-600 absolute left-3 top-2.5" />
                              <input
                                type="text"
                                value={regHouseholdName}
                                onChange={e => setRegHouseholdName(e.target.value)}
                                placeholder="e.g. Sunrise Mart or Grand Plaza Hotel"
                                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Business Type
                            </label>
                            <select
                              value={regBusinessType}
                              onChange={e => setRegBusinessType(e.target.value as BusinessType)}
                              className="w-full py-2 px-3 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 text-slate-900"
                            >
                              {BUSINESS_TYPES.map(bt => (
                                <option key={bt} value={bt}>
                                  {bt}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}

                      {!fbUser && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor="reg-email"
                                className="block text-xs font-semibold text-slate-700 mb-1"
                              >
                                {regHouseholdMode === 'join'
                                  ? 'Staff Work Email'
                                  : 'Owner Work Email'}
                              </label>
                              <div className="relative">
                                <Mail className="w-4 h-4 text-emerald-600 absolute left-3 top-2.5" />
                                <input
                                  id="reg-email"
                                  type="email"
                                  autoComplete="email"
                                  value={regEmail}
                                  onChange={e => {
                                    setRegEmail(e.target.value);
                                    if (regError) setRegError(null);
                                    if (regErrorCode) setRegErrorCode(null);
                                  }}
                                  placeholder="staff@business.com"
                                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                                  required
                                />
                              </div>
                            </div>

                            <div>
                              <label
                                htmlFor="reg-password"
                                className="block text-xs font-semibold text-slate-700 mb-1"
                              >
                                {regEmailStatus === 'existing' && regEmailProviders.includes('password')
                                  ? 'Existing Password'
                                  : 'Create Password (min 8 chars)'}
                              </label>
                              <div className="relative">
                                <Lock className="w-4 h-4 text-emerald-600 absolute left-3 top-2.5" />
                                <input
                                  id="reg-password"
                                  type={showRegPassword ? 'text' : 'password'}
                                  autoComplete={
                                    regEmailStatus === 'existing' &&
                                    regEmailProviders.includes('password')
                                      ? 'current-password'
                                      : 'new-password'
                                  }
                                  value={regPassword}
                                  onChange={e => {
                                    setRegPassword(e.target.value);
                                    if (regError) setRegError(null);
                                    if (regErrorCode) setRegErrorCode(null);
                                  }}
                                  placeholder="Minimum 8 characters"
                                  className="w-full pl-9 pr-9 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                                  required
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowRegPassword(v => !v)}
                                  aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                                >
                                  {showRegPassword ? (
                                    <EyeOff className="w-4 h-4" />
                                  ) : (
                                    <Eye className="w-4 h-4" />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Your Full Name
                          </label>
                          <div className="relative">
                            <User className="w-4 h-4 text-emerald-600 absolute left-3 top-2.5" />
                            <input
                              type="text"
                              value={regName}
                              onChange={e => setRegName(e.target.value)}
                              placeholder="Full name"
                              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Job Title / Position
                          </label>
                          {regHouseholdMode === 'create' ? (
                            <input
                              type="text"
                              value="Business Owner"
                              readOnly
                              className="w-full py-2 px-3 text-xs sm:text-sm bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-semibold"
                            />
                          ) : (
                            <select
                              value={regRelation}
                              onChange={e => setRegRelation(e.target.value)}
                              className="w-full py-2 px-3 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 text-slate-900"
                            >
                              <option value="Staff Member">Staff Member</option>
                              <option value="Store Manager">Store Manager</option>
                              <option value="Inventory Supervisor">Inventory Supervisor</option>
                              <option value="Hotel Steward / Kitchen Lead">Hotel Steward / Kitchen Lead</option>
                              <option value="Cashier & Stock Associate">Cashier &amp; Stock Associate</option>
                            </select>
                          )}
                        </div>
                      </div>

                      {regHouseholdMode === 'create' ? (
                        <div className="pt-1 pb-2 border-b border-slate-100">
                          <p className="text-[11px] font-semibold text-slate-500 mb-2">
                            Business Workspace Configuration
                          </p>
                          <div className="grid grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Staff Capacity
                              </label>
                              <select
                                value={regHouseholdSize}
                                onChange={e => handleHouseholdSizeChange(e.target.value)}
                                aria-label="Staff seats count"
                                className="w-full py-2 px-2 text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 text-slate-900 tabular-nums"
                              >
                                {Array.from({ length: 50 }, (_, i) => i + 1).map(count => (
                                  <option key={count} value={count}>
                                    {count} {count === 1 ? 'Staff' : 'Staff'}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Currency
                              </label>
                              <select
                                value={regCurrency}
                                onChange={e => setRegCurrency(e.target.value)}
                                className="w-full py-2 px-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900"
                              >
                                <option value="₹">₹ INR</option>
                                <option value="$">$ USD</option>
                                <option value="€">€ EUR</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Alert Window
                              </label>
                              <select
                                value={regExpiryWarningDays}
                                onChange={e => setRegExpiryWarningDays(parseInt(e.target.value, 10))}
                                className="w-full py-2 px-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900"
                              >
                                <option value={7}>7 days</option>
                                <option value={15}>15 days</option>
                                <option value={30}>30 days</option>
                                <option value={3}>3 days</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Personal Expiry Alert Lead Time
                          </label>
                          <select
                            value={regExpiryWarningDays}
                            onChange={e => setRegExpiryWarningDays(parseInt(e.target.value, 10))}
                            className="w-full py-2 px-3 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900"
                          >
                            <option value={7}>7 days before expiry (Recommended)</option>
                            <option value={15}>15 days before expiry</option>
                            <option value={30}>30 days before expiry</option>
                            <option value={1}>1 day before expiry</option>
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Expiry Alert Email (optional — defaults to work email)
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-emerald-600 absolute left-3 top-2.5" />
                          <input
                            type="email"
                            value={regNotificationEmail}
                            onChange={e => setRegNotificationEmail(e.target.value)}
                            placeholder="Same as your work email"
                            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                          />
                        </div>
                      </div>

                      {regHouseholdMode === 'create' && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5 text-teal-600" />
                              <span>Pre-authorize Employee Emails (Optional)</span>
                            </label>
                            <button
                              type="button"
                              onClick={handleAddEmailSlot}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer shrink-0"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Add Seat</span>
                            </button>
                          </div>
                          {regHouseholdSize > 1 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-28 overflow-y-auto pr-0.5">
                              {Array.from({ length: regHouseholdSize - 1 }, (_, idx) => (
                                <div key={idx}>
                                  <input
                                    type="email"
                                    value={regAdditionalEmails[idx] ?? ''}
                                    onChange={e => handleAdditionalEmailChange(idx, e.target.value)}
                                    placeholder={`Employee ${idx + 2} email`}
                                    aria-label={`Employee ${idx + 2} email`}
                                    className="w-full px-3 py-2 text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 placeholder-slate-400"
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={regLoading}
                        className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-600 hover:brightness-105 text-white rounded-xl font-bold text-sm shadow-md shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        <span>
                          {regLoading
                            ? 'Setting Up Business Workspace...'
                            : regHouseholdMode === 'create'
                            ? 'Register Business & Open Dashboard'
                            : 'Join Business Staff Team'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>

                      <p className="text-center text-xs text-slate-500 pt-1">
                        Already registered your business?{' '}
                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="font-bold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                        >
                          Sign in here
                        </button>
                      </p>
                    </form>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-emerald-200/70 bg-white/75 backdrop-blur-xs py-3.5 text-xs text-slate-500">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
          <p className="font-medium text-slate-700">
            FreshKeep · Packaged Products Inventory &amp; Expiry Management System
          </p>
          <span>Shop · Supermarket · Hotel · Restaurant Stock &amp; Expiry Control</span>
        </div>
      </footer>
    </div>
  );
};
