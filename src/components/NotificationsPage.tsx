import React, { useState, useEffect } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  RefreshCw,
  Mail,
  BellRing,
  ShieldCheck,
  Send,
  Save,
  Users,
  AlertTriangle,
  CheckCircle2,
  Smartphone
} from 'lucide-react';
import {
  AppUser,
  EmailDispatchLog,
  EmailSystemStatus,
  FoodItem,
  HouseholdMember,
  NotificationRecord,
  SmsDispatchLog,
  SmsSystemStatus
} from '../types';
import { formatDate, calculateDaysRemaining } from '../utils/expiryCalculator';
import { SchedulerService } from '../services/schedulerService';
import type { NotificationRunResult } from '../services/apiClient';
import { getRoleDisplayLabel, isBusinessOwner } from '../utils/roles';

interface NotificationsPageProps {
  notifications: NotificationRecord[];
  foodItems: FoodItem[];
  user: AppUser;
  householdMembers: HouseholdMember[];
  emailLogs: EmailDispatchLog[];
  smsLogs: SmsDispatchLog[];
  emailSystemStatus: EmailSystemStatus;
  smsSystemStatus: SmsSystemStatus;
  currentDate: string;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: (ids: string[]) => Promise<void>;
  onRunScheduledCheck: () => Promise<NotificationRunResult>;
  onSendExpiryEmails: () => Promise<NotificationRunResult>;
  onSendTestEmail: () => Promise<NotificationRunResult>;
  onUpdatePreferences: (payload: {
    notificationEmail?: string;
    emailNotificationsEnabled?: boolean;
    phoneNumber?: string;
    smsNotificationsEnabled?: boolean;
    expiryWarningDays?: number;
    notifyOnDayOfExpiry?: boolean;
    notifyOnExpired?: boolean;
    browserNotificationsEnabled?: boolean;
  }) => Promise<void>;
}

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  notifications,
  foodItems,
  user,
  householdMembers,
  emailLogs,
  smsLogs,
  emailSystemStatus,
  smsSystemStatus,
  currentDate,
  onMarkRead,
  onMarkAllRead,
  onRunScheduledCheck,
  onSendExpiryEmails,
  onSendTestEmail,
  onUpdatePreferences
}) => {
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [checking, setChecking] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [confirmKind, setConfirmKind] = useState<'expiry' | 'test' | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusKind, setStatusKind] = useState<'success' | 'error'>('success');
  const emailSenderReady = emailSystemStatus.configured;

  const [notificationEmail, setNotificationEmail] = useState(
    user.notificationEmail || user.email
  );
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(
    user.emailNotificationsEnabled !== false
  );
  const [expiryWarningDays, setExpiryWarningDays] = useState(user.expiryWarningDays || 7);
  const [notifyOnDayOfExpiry, setNotifyOnDayOfExpiry] = useState(
    user.notifyOnDayOfExpiry !== false
  );
  const [notifyOnExpired, setNotifyOnExpired] = useState(user.notifyOnExpired !== false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState(user.phoneNumber || '');
  const [smsNotificationsEnabled, setSmsNotificationsEnabled] = useState(
    user.smsNotificationsEnabled === true
  );
  const [savingSmsPrefs, setSavingSmsPrefs] = useState(false);

  useEffect(() => {
    setNotificationEmail(user.notificationEmail || user.email);
    setEmailNotificationsEnabled(user.emailNotificationsEnabled !== false);
    setExpiryWarningDays(user.expiryWarningDays || 7);
    setNotifyOnDayOfExpiry(user.notifyOnDayOfExpiry !== false);
    setNotifyOnExpired(user.notifyOnExpired !== false);
    setPhoneNumber(user.phoneNumber || '');
    setSmsNotificationsEnabled(user.smsNotificationsEnabled === true);
  }, [
    user.notificationEmail,
    user.email,
    user.emailNotificationsEnabled,
    user.expiryWarningDays,
    user.notifyOnDayOfExpiry,
    user.notifyOnExpired,
    user.phoneNumber,
    user.smsNotificationsEnabled
  ]);

  const enabledMembers = householdMembers.filter(m => m.receiveExpiryAlerts !== false);
  const recipientEmails = enabledMembers
    .map(m => (m.notificationEmail || m.email || '').trim().toLowerCase())
    .filter(Boolean);
  const recipientDisplay = recipientEmails.join(', ') || user.notificationEmail || user.email;
  const enabledSmsMembers = householdMembers.filter(m => m.receiveSmsAlerts === true);

  const unreadList = notifications.filter(n => n.status === 'unread');
  const displayed = notifications.filter(n => {
    if (filter === 'unread') return n.status === 'unread';
    if (filter === 'read') return n.status === 'read';
    return true;
  });

  const expiringToEmail = foodItems
    .filter(i => i.status === 'active' && i.quantity > 0)
    .map(i => ({ ...i, daysRemaining: calculateDaysRemaining(i.expiryDate, currentDate) }))
    .filter(i => i.daysRemaining <= Math.max(1, expiryWarningDays || 7));

  const handleSaveMyPreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = notificationEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setStatusKind('error');
      setStatusMsg('Please enter a valid notification email address.');
      return;
    }

    setSavingPrefs(true);
    setStatusMsg(null);
    try {
      await onUpdatePreferences({
        notificationEmail: cleanEmail,
        emailNotificationsEnabled,
        expiryWarningDays,
        notifyOnDayOfExpiry,
        notifyOnExpired
      });
      setStatusKind('success');
      setStatusMsg(
        emailNotificationsEnabled
          ? `Notification preferences saved. Expiry alerts will be sent to ${cleanEmail}.`
          : 'Notification preferences saved. Expiry email alerts are currently paused for your account.'
      );
    } catch (err: any) {
      setStatusKind('error');
      setStatusMsg(err?.message || 'Failed to save notification settings.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSaveSmsPreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = phoneNumber.replace(/[()\s.-]/g, '');
    if (cleanPhone && !/^\+[1-9]\d{7,14}$/.test(cleanPhone)) {
      setStatusKind('error');
      setStatusMsg('Enter a mobile number in international format, for example +14155552671.');
      return;
    }
    if (smsNotificationsEnabled && !cleanPhone) {
      setStatusKind('error');
      setStatusMsg('Enter a valid mobile number before enabling SMS alerts.');
      return;
    }

    setSavingSmsPrefs(true);
    setStatusMsg(null);
    try {
      await onUpdatePreferences({
        phoneNumber: cleanPhone,
        smsNotificationsEnabled
      });
      setPhoneNumber(cleanPhone);
      setStatusKind('success');
      setStatusMsg(
        smsNotificationsEnabled
          ? 'SMS preferences saved. Twilio acceptance will be shown in SMS history.'
          : 'SMS preferences saved. SMS expiry alerts are paused for your account.'
      );
    } catch (err: any) {
      setStatusKind('error');
      setStatusMsg(err?.message || 'Failed to save SMS settings.');
    } finally {
      setSavingSmsPrefs(false);
    }
  };

  const handleManualCheck = async () => {
    setChecking(true);
    setStatusMsg(null);
    try {
      const result = await onRunScheduledCheck();
      const emailError = result.dispatchedEmails.find(log => log.status === 'failed')?.errorMessage;
      const smsError = result.dispatchedSms?.find(log => log.status === 'failed')?.errorMessage;
      const failed =
        result.summary.emailsFailedCount > 0 || (result.summary.smsFailedCount || 0) > 0;
      setStatusKind(failed ? 'error' : 'success');
      setStatusMsg(
        [
          `Check complete: ${result.createdNotifications.length} new in-app reminder(s), ${result.summary.emailsSentCount} email(s) accepted, ${result.summary.smsAcceptedCount || 0} SMS accepted.`,
          emailError,
          smsError
        ]
          .filter(Boolean)
          .join(' ')
      );
    } catch (err: any) {
      setStatusKind('error');
      setStatusMsg(err?.message || 'Failed to run scheduled notification check.');
    } finally {
      setChecking(false);
    }
  };

  const handleBrowserToggle = async () => {
    if (!user.browserNotificationsEnabled) {
      const perm = await SchedulerService.requestBrowserPermission();
      if (perm === 'granted') {
        await onUpdatePreferences({ browserNotificationsEnabled: true });
        SchedulerService.sendTestBrowserNotification(
          'FreshKeep Alerts Enabled',
          'Browser notifications will alert you when packaged products approach expiry or drop below minimum stock.'
        );
        setStatusKind('success');
        setStatusMsg('Browser notifications enabled.');
      } else {
        setStatusKind('error');
        setStatusMsg('Browser notification permission was not granted.');
      }
    } else {
      await onUpdatePreferences({ browserNotificationsEnabled: false });
      setStatusKind('success');
      setStatusMsg('Browser notifications paused.');
    }
  };

  const handleRequestSendEmail = () => {
    if (expiringToEmail.length === 0) {
      setStatusKind('success');
      setStatusMsg(
        'No expiring or expired packaged batches found to email right now. Use "Send Test Email" to verify delivery.'
      );
      return;
    }
    if (recipientEmails.length === 0 && enabledSmsMembers.length === 0) {
      setStatusKind('error');
      setStatusMsg('No staff accounts currently have email or SMS expiry alerts enabled.');
      return;
    }
    setConfirmKind('expiry');
  };

  const handleRequestSendTestEmail = () => {
    if (recipientEmails.length === 0) {
      setStatusKind('error');
      setStatusMsg('No staff accounts currently have expiry email notifications enabled.');
      return;
    }
    setConfirmKind('test');
  };

  const handleConfirmSendEmails = async () => {
    if (!confirmKind) return;
    const kind = confirmKind;
    setConfirmKind(null);
    setSendingEmail(true);
    setStatusMsg(null);
    try {
      const result = kind === 'test' ? await onSendTestEmail() : await onSendExpiryEmails();
      const emailsAccepted = result.summary.emailsSentCount;
      const smsAccepted = kind === 'test' ? 0 : result.summary.smsAcceptedCount || 0;
      const emailFailures = result.summary.emailsFailedCount;
      const smsFailures = kind === 'test' ? 0 : result.summary.smsFailedCount || 0;
      const messages: string[] = [];
      if (emailsAccepted > 0) {
        messages.push(
          `Email provider accepted ${emailsAccepted} ${kind === 'test' ? 'verification' : 'expiry'} email(s).`
        );
      }
      if (smsAccepted > 0) {
        messages.push(`Twilio accepted ${smsAccepted} SMS message(s).`);
      }
      if (emailFailures > 0) {
        const errText = result.dispatchedEmails.find(d => d.status === 'failed')?.errorMessage;
        messages.push(errText || 'The email provider rejected one or more messages.');
      }
      if (smsFailures > 0) {
        const errText = result.dispatchedSms?.find(d => d.status === 'failed')?.errorMessage;
        messages.push(errText || 'Twilio rejected one or more SMS messages.');
      }
      if (result.summary.emailsQueuedNoSmtpCount > 0 && emailsAccepted === 0) {
        messages.push(
          emailSystemStatus.setupHint || 'The backend email provider is not configured.'
        );
      }
      if (
        kind !== 'test' &&
        (result.summary.smsQueuedNoProviderCount || 0) > 0 &&
        smsAccepted === 0
      ) {
        messages.push(smsSystemStatus.setupHint || 'The backend SMS provider is not configured.');
      }
      if (messages.length === 0) {
        messages.push(
          'No duplicate alerts sent (enabled staff already notified for current expiry events).'
        );
      }
      setStatusKind(emailFailures > 0 || smsFailures > 0 ? 'error' : 'success');
      setStatusMsg(messages.join(' '));
    } catch (err: any) {
      setStatusKind('error');
      setStatusMsg(err?.message || 'Failed to send expiry alert emails.');
    } finally {
      setSendingEmail(false);
    }
  };

  const isOwner = isBusinessOwner(user.memberRole);
  const canDispatchAlerts =
    (emailSenderReady && recipientEmails.length > 0) ||
    (smsSystemStatus.configured && enabledSmsMembers.length > 0);

  return (
    <div className="space-y-6 pb-10">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-rose-500 via-fuchsia-600 to-indigo-600 p-5 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#ffd200]" />
            <span>Business Alert Center, Email &amp; SMS</span>
          </h1>
          <p className="text-xs sm:text-sm text-rose-50/90 mt-0.5">
            Deduplicated expiry and low-stock notifications, staff channels, and delivery logs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleBrowserToggle}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white border border-white/25 rounded-xl cursor-pointer transition-colors"
          >
            <BellRing className="w-3.5 h-3.5 text-[#ffd200]" />
            <span>
              {user.browserNotificationsEnabled ? 'Browser Alerts On' : 'Enable Browser Alerts'}
            </span>
          </button>

          <button
            onClick={handleManualCheck}
            disabled={checking}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-[#ffd200] hover:bg-amber-300 rounded-xl cursor-pointer disabled:opacity-50 shadow-sm transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>Run Check Now</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            statusKind === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusKind === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            )}
            <span>{statusMsg}</span>
          </div>
          <button onClick={() => setStatusMsg(null)} className="text-xs font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* Personal Email Notification Settings Card */}
      <form
        onSubmit={handleSaveMyPreferences}
        className="bg-white rounded-2xl border border-emerald-200 p-5 space-y-4 text-xs shadow-xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                My Expiry Email Notification Settings
              </h2>
              <p className="text-[11px] text-slate-500">
                Account email: <strong className="text-slate-700">{user.email}</strong> · Alerts use
                the FreshKeep backend mailer.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={emailNotificationsEnabled}
              onChange={e => setEmailNotificationsEnabled(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span className="font-semibold text-slate-800">
              {emailNotificationsEnabled ? 'Email Alerts Enabled' : 'Email Alerts Disabled'}
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">
              Notification Email Address
            </label>
            <input
              type="email"
              required
              value={notificationEmail}
              onChange={e => setNotificationEmail(e.target.value)}
              placeholder="manager@business.com"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Alert Lead Time</label>
            <select
              value={expiryWarningDays}
              onChange={e => setExpiryWarningDays(parseInt(e.target.value, 10) || 7)}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
            >
              <option value={1}>1 day before expiry</option>
              <option value={3}>3 days before expiry</option>
              <option value={7}>7 days before expiry</option>
              <option value={15}>15 days before expiry</option>
              <option value={30}>30 days before expiry</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={notifyOnDayOfExpiry}
                onChange={e => setNotifyOnDayOfExpiry(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Alert on expiry day</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={notifyOnExpired}
                onChange={e => setNotifyOnExpired(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Alert on already expired products</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={savingPrefs}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingPrefs ? 'Saving...' : 'Save Email Settings'}</span>
          </button>
        </div>
      </form>

      {/* Personal SMS Notification Settings */}
      <form
        onSubmit={handleSaveSmsPreferences}
        className="bg-white rounded-2xl border border-sky-200 p-5 space-y-4 text-xs shadow-xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">My Expiry SMS Settings</h2>
              <p className="text-[11px] text-slate-500">
                Your mobile number is private and used only for opted-in SMS alerts.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={smsNotificationsEnabled}
              onChange={e => setSmsNotificationsEnabled(e.target.checked)}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span className="font-semibold text-slate-800">
              {smsNotificationsEnabled ? 'SMS Alerts Enabled' : 'SMS Alerts Disabled'}
            </span>
          </label>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1">
            <label className="block font-semibold text-slate-700 mb-1">Mobile Number</label>
            <input
              type="tel"
              autoComplete="tel"
              value={phoneNumber}
              onChange={e => setPhoneNumber(e.target.value)}
              placeholder="+14155552671"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:border-sky-500"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Use international E.164 format, including leading + and country code.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingSmsPrefs}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-sky-700 hover:bg-sky-800 text-white font-bold rounded-xl cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingSmsPrefs ? 'Saving...' : 'Save SMS Settings'}</span>
          </button>
        </div>
      </form>

      {/* Email & SMS Delivery Banners */}
      <div className="bg-gradient-to-r from-emerald-800 via-teal-800 to-sky-900 text-white rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 font-bold text-sm">
              <Mail className="w-4 h-4 text-[#ffd200]" />
              <span>Staff Email Delivery Service</span>
              {emailSystemStatus.configured ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-700/80 text-emerald-100 border border-emerald-400/30 px-2 py-0.5 rounded-md">
                  <ShieldCheck className="w-3 h-3 text-[#ffd200]" />
                  <span>
                    Configured Sender
                    {emailSystemStatus.senderEmailMasked
                      ? ` (${emailSystemStatus.senderEmailMasked})`
                      : ''}
                  </span>
                </span>
              ) : (
                <span className="text-[11px] font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/30 px-2 py-0.5 rounded-md">
                  Mail Not Connected
                </span>
              )}
            </div>
            <p className="text-emerald-100/90">
              Enabled staff recipients ({recipientEmails.length}):{' '}
              <strong className="text-white">{recipientDisplay}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRequestSendTestEmail}
              disabled={sendingEmail}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/15 hover:bg-white/25 text-white border border-white/25 font-semibold text-xs rounded-lg cursor-pointer shrink-0 disabled:opacity-60"
            >
              <Mail className="w-3.5 h-3.5 text-[#ffd200]" />
              <span>Send Test Email</span>
            </button>
            <button
              type="button"
              onClick={handleRequestSendEmail}
              disabled={sendingEmail}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#ffd200] hover:bg-[#ffc400] text-slate-950 font-bold text-xs rounded-lg cursor-pointer shrink-0 disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingEmail ? 'Sending...' : 'Send Expiry Alerts Now'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Staff Directory Alert Overview (Owner) */}
      {isOwner && householdMembers.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden text-xs">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-700" />
              <h2 className="text-sm font-bold text-slate-900">
                Business Staff Alert Directory (Owner Overview)
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-emerald-700">
              {enabledMembers.length} email enabled · {enabledSmsMembers.length} SMS opted in
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {householdMembers.map(member => (
              <div
                key={member.memberId}
                className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{member.name}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                      {getRoleDisplayLabel(member.memberRole)}
                    </span>
                    {!member.hasAccount && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                        Invited
                      </span>
                    )}
                  </div>
                  <div className="text-slate-500">
                    Alert Email: {member.notificationEmail || member.email} · Lead:{' '}
                    {member.expiryWarningDays || 7}d
                  </div>
                </div>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-md self-start sm:self-auto ${
                    member.receiveExpiryAlerts !== false
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-slate-100 text-slate-500 border border-slate-200'
                  }`}
                >
                  {member.receiveExpiryAlerts !== false ? 'Alerts Enabled' : 'Paused'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmKind && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  {confirmKind === 'test'
                    ? 'Confirm Test Alert Email'
                    : 'Confirm Staff Expiry Alerts'}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {confirmKind === 'test'
                    ? `Send a verification email to ${recipientEmails.length} enabled staff account(s)?`
                    : `Send expiry alerts to ${recipientEmails.length} email recipient(s) and ${enabledSmsMembers.length} SMS recipient(s) covering ${expiringToEmail.length} batch(es)?`}
                </p>
              </div>
            </div>

            {confirmKind === 'expiry' && (
              <div className="max-h-32 overflow-y-auto bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1 text-xs text-slate-700">
                {expiringToEmail.map(item => (
                  <div key={item.id} className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">{item.name}</span>
                    <span className="text-[11px] font-semibold text-amber-700 shrink-0 tabular-nums">
                      {item.daysRemaining < 0
                        ? 'Expired'
                        : item.daysRemaining === 0
                        ? 'Today'
                        : `${item.daysRemaining}d left`}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmKind(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmKind === 'test' ? !emailSenderReady : !canDispatchAlerts}
                onClick={handleConfirmSendEmails}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                Confirm &amp; Dispatch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App Notification History */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg text-xs">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1 rounded-md cursor-pointer ${
                filter === 'all' ? 'bg-white text-slate-900 font-semibold shadow-xs' : 'text-slate-600'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              onClick={() => setFilter('unread')}
              className={`px-3 py-1 rounded-md cursor-pointer ${
                filter === 'unread' ? 'bg-white text-emerald-800 font-semibold shadow-xs' : 'text-slate-600'
              }`}
            >
              Unread ({unreadList.length})
            </button>
            <button
              onClick={() => setFilter('read')}
              className={`px-3 py-1 rounded-md cursor-pointer ${
                filter === 'read' ? 'bg-white text-slate-700 font-semibold shadow-xs' : 'text-slate-600'
              }`}
            >
              Read ({notifications.length - unreadList.length})
            </button>
          </div>

          {unreadList.length > 0 && (
            <button
              onClick={() => onMarkAllRead(unreadList.map(n => n.notificationId))}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark All as Read</span>
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100">
          {displayed.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No notifications in this view.
            </div>
          ) : (
            displayed.map(n => (
              <div
                key={n.notificationId}
                className={`p-4 flex items-start justify-between gap-3 ${
                  n.status === 'unread' ? 'bg-emerald-50/40' : 'bg-white'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`font-bold ${
                        n.notificationType === 'expired'
                          ? 'text-rose-700'
                          : n.notificationType === 'expiring_soon'
                          ? 'text-amber-700'
                          : 'text-orange-700'
                      }`}
                    >
                      {n.notificationType === 'expired'
                        ? 'Expired'
                        : n.notificationType === 'expiring_soon'
                        ? 'Expiring Soon'
                        : 'Low Stock'}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500">{formatDate(n.notificationDate)}</span>
                    {n.status === 'unread' && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-emerald-700 font-semibold">Unread</span>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-slate-800">{n.message}</p>
                </div>

                {n.status === 'unread' && (
                  <button
                    onClick={() => onMarkRead(n.notificationId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md cursor-pointer shrink-0"
                  >
                    <Check className="w-3 h-3" />
                    <span>Mark Read</span>
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Email & SMS Dispatch Histories */}
      <div className="grid grid-cols-1 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">
              Email Notification History ({emailLogs.length})
            </h3>
            <span className="text-[11px] text-slate-400">
              {isOwner ? 'Business-wide logs' : 'Your personal logs'}
            </span>
          </div>
          {emailLogs.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">
              No expiry email dispatches recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {emailLogs.slice(0, 15).map(log => (
                <div
                  key={log.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 truncate">{log.subject}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      To {log.recipientName} ({log.recipientEmail}) · {log.itemCount} batch(es) ·{' '}
                      {new Date(log.sentAt).toLocaleString()}
                    </div>
                    {log.errorMessage && (
                      <div className="text-[11px] text-rose-600 mt-0.5">{log.errorMessage}</div>
                    )}
                  </div>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded shrink-0 self-start sm:self-auto ${
                      log.status === 'sent'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : log.status === 'failed'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {log.status === 'sent'
                      ? 'Delivered'
                      : log.status === 'failed'
                      ? 'Failed'
                      : 'Logged'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-sky-200 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">
              SMS Notification History ({smsLogs.length})
            </h3>
            <span className="text-[11px] text-slate-400">
              {isOwner ? 'Business-wide logs' : 'Your personal logs'}
            </span>
          </div>
          {smsLogs.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">No expiry SMS dispatches recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {smsLogs.slice(0, 15).map(log => (
                <div
                  key={log.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 truncate">{log.preview}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      To {log.recipientName} ({log.recipientPhoneMasked}) · {log.itemCount} item(s) ·{' '}
                      {new Date(log.sentAt).toLocaleString()}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded shrink-0 self-start sm:self-auto ${
                      log.status === 'accepted'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}
                  >
                    {log.status === 'accepted' ? 'Accepted' : 'Failed'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
