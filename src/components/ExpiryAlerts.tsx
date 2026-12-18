import React, { useMemo, useState } from 'react';
import {
  BellRing,
  Trash2,
  Settings2,
  Mail,
  Send,
  ShieldCheck,
  Filter,
  Search
} from 'lucide-react';
import {
  FoodItem,
  AppUser,
  HouseholdMember,
  EmailDispatchLog,
  EmailSystemStatus,
  PACKAGED_CATEGORIES
} from '../types';
import {
  EXPIRY_BUCKETS,
  ExpiryBucketId,
  calculateDaysRemaining,
  classifyExpiryBucket,
  formatCurrency,
  formatDate,
  getDaysRemainingLabel
} from '../utils/expiryCalculator';
import type { NotificationRunResult } from '../services/apiClient';

interface ExpiryAlertsProps {
  foodItems: FoodItem[];
  currentDate: string;
  user: AppUser;
  householdMembers: HouseholdMember[];
  emailLogs: EmailDispatchLog[];
  emailSystemStatus: EmailSystemStatus;
  onUpdateWarningDays: (days: number) => Promise<void>;
  onSendExpiryEmails: () => Promise<NotificationRunResult>;
  onConsumeItem: (item: FoodItem) => void;
  onWasteItem: (item: FoodItem) => void;
}

export const ExpiryAlerts: React.FC<ExpiryAlertsProps> = ({
  foodItems,
  currentDate,
  user,
  householdMembers,
  emailLogs,
  emailSystemStatus,
  onUpdateWarningDays,
  onSendExpiryEmails,
  onConsumeItem,
  onWasteItem
}) => {
  const [selectedBucket, setSelectedBucket] = useState<'all' | ExpiryBucketId>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedBrand, setSelectedBrand] = useState<string>('all');
  const [batchSearch, setBatchSearch] = useState<string>('');
  const [expiryDateFilter, setExpiryDateFilter] = useState<string>('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [showEmailConfirm, setShowEmailConfirm] = useState(false);
  const [emailStatusMsg, setEmailStatusMsg] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const emailSenderReady = emailSystemStatus.configured;

  const warningWindow = Math.max(1, user.expiryWarningDays || 7);
  const enabledRecipients = householdMembers
    .filter(m => m.receiveExpiryAlerts !== false)
    .map(m => (m.notificationEmail || m.email || '').trim().toLowerCase())
    .filter(Boolean);
  const recipientDisplay = enabledRecipients.join(', ') || user.notificationEmail || user.email;

  const activeItems = useMemo(() => {
    return foodItems
      .filter(i => i.status === 'active' && i.quantity > 0)
      .map(item => {
        const daysRemaining = calculateDaysRemaining(item.expiryDate, currentDate);
        const bucket = classifyExpiryBucket(daysRemaining);
        return {
          ...item,
          daysRemaining,
          bucket
        };
      })
      .sort((a, b) => a.daysRemaining - b.daysRemaining);
  }, [foodItems, currentDate]);

  const bucketCounts = useMemo(() => {
    const counts: Record<ExpiryBucketId, number> = {
      expired: 0,
      today: 0,
      tomorrow: 0,
      within_7: 0,
      within_15: 0,
      within_30: 0,
      safe: 0
    };
    activeItems.forEach(item => {
      counts[item.bucket] += 1;
    });
    return counts;
  }, [activeItems]);

  const availableBrands = useMemo(() => {
    return Array.from(new Set(activeItems.map(i => (i.brand || '').trim()).filter(Boolean))).sort();
  }, [activeItems]);

  const availableCategories = useMemo(() => {
    return Array.from(new Set([...PACKAGED_CATEGORIES, ...activeItems.map(i => i.category)]));
  }, [activeItems]);

  const displayedItems = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return activeItems.filter(item => {
      if (selectedBucket !== 'all' && item.bucket !== selectedBucket) return false;
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (selectedBrand !== 'all' && (item.brand || '') !== selectedBrand) return false;
      if (expiryDateFilter && item.expiryDate !== expiryDateFilter) return false;
      if (q) {
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesBatch = (item.batchNumber || '').toLowerCase().includes(q);
        const matchesBrand = (item.brand || '').toLowerCase().includes(q);
        if (!matchesName && !matchesBatch && !matchesBrand) return false;
      }
      return true;
    });
  }, [activeItems, selectedBucket, selectedCategory, selectedBrand, expiryDateFilter, batchSearch]);

  const expiringSoonItems = activeItems.filter(
    i => i.daysRemaining >= 0 && i.daysRemaining <= Math.max(warningWindow, 30)
  );
  const expiredItems = activeItems.filter(i => i.daysRemaining < 0);
  const itemsNeedingAlert = activeItems.filter(i => i.daysRemaining <= warningWindow);

  const handleRequestSendExpiryEmail = () => {
    if (itemsNeedingAlert.length === 0) {
      setEmailStatusMsg({
        type: 'info',
        text: 'All packaged inventory batches are safe! No expiring or expired SKUs require alerts right now.'
      });
      return;
    }
    if (enabledRecipients.length === 0) {
      setEmailStatusMsg({
        type: 'info',
        text: 'No business staff members have email notifications enabled.'
      });
      return;
    }
    setShowEmailConfirm(true);
  };

  const handleSendExpiryEmailNow = async () => {
    setShowEmailConfirm(false);
    setIsSendingEmail(true);
    setEmailStatusMsg(null);

    try {
      const result = await onSendExpiryEmails();
      if (result.summary.emailsSentCount > 0) {
        setEmailStatusMsg({
          type: 'success',
          text: `Sent ${result.summary.emailsSentCount} expiry alert email(s) to enabled business staff: ${recipientDisplay}.`
        });
      } else if (result.summary.emailsFailedCount > 0) {
        const errText = result.dispatchedEmails.find(d => d.status === 'failed')?.errorMessage;
        setEmailStatusMsg({
          type: 'error',
          text:
            errText ||
            'Failed to deliver expiry alert email. Check the backend sender configuration and retry.'
        });
      } else if (result.summary.emailsQueuedNoSmtpCount > 0) {
        setEmailStatusMsg({
          type: 'error',
          text:
            emailSystemStatus.setupHint ||
            'The backend sender is not configured, so no email was delivered.'
        });
      } else {
        setEmailStatusMsg({
          type: 'info',
          text: 'No duplicate alerts dispatched (enabled staff already notified for current batch events).'
        });
      }
    } catch (err: any) {
      setEmailStatusMsg({
        type: 'error',
        text: err?.message || 'Failed to send alert email.'
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 p-5 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white flex items-center gap-2">
            <BellRing className="w-5 h-5 text-[#ffd200]" />
            <span>Expiry Date Management (7-Tier Tracker)</span>
          </h1>
          <p className="text-xs sm:text-sm text-amber-50/95 mt-0.5">
            Track expired, today, tomorrow, 7-day, 15-day, 30-day &amp; safe stock against reference date:{' '}
            {formatDate(currentDate)}
          </p>
        </div>
      </div>

      {/* 7-Tier Expiry Overview Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {EXPIRY_BUCKETS.map(bucket => {
          const count = bucketCounts[bucket.id];
          const isSelected = selectedBucket === bucket.id;
          return (
            <button
              key={bucket.id}
              type="button"
              onClick={() => setSelectedBucket(isSelected ? 'all' : bucket.id)}
              className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                isSelected
                  ? 'ring-2 ring-slate-900 border-slate-900 bg-white shadow-sm'
                  : `${bucket.badgeClass} hover:brightness-95`
              }`}
              title={bucket.description}
            >
              <div className="text-[11px] font-semibold truncate">{bucket.shortLabel}</div>
              <div className="text-xl font-extrabold tabular-nums mt-1">{count}</div>
            </button>
          );
        })}
      </div>

      {/* Shared Backend Email Dispatcher Card */}
      <div className="bg-gradient-to-r from-emerald-900 to-slate-900 text-white rounded-2xl p-4 sm:p-5 shadow-sm border border-emerald-800/50">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
                <Mail className="w-4 h-4 text-emerald-300" />
              </div>
              <h2 className="text-sm font-bold text-white flex flex-wrap items-center gap-2">
                <span>Business Staff Expiry Email Alerts</span>
                {emailSystemStatus.configured ? (
                  <span className="text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Backend Sender Ready</span>
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/30 px-2 py-0.5 rounded-md">
                    Mail Not Connected
                  </span>
                )}
              </h2>
            </div>

            <p className="text-xs text-emerald-100/90 leading-relaxed">
              Deduplicated alerts are sent to{' '}
              <strong className="text-white">{enabledRecipients.length} enabled staff account(s)</strong>:{' '}
              <strong className="text-white underline decoration-amber-400/60 font-semibold">
                {recipientDisplay}
              </strong>
              .
            </p>
          </div>

          <button
            onClick={handleRequestSendExpiryEmail}
            disabled={isSendingEmail || !emailSenderReady}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#ffd200] hover:bg-[#ffc400] text-slate-950 font-bold text-xs rounded-xl transition-all shadow-md cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSendingEmail ? 'Sending Alert...' : 'Dispatch Staff Expiry Alerts'}</span>
          </button>
        </div>

        {emailStatusMsg && (
          <div
            className={`mt-3 p-2.5 rounded-lg text-xs flex items-center justify-between gap-2 ${
              emailStatusMsg.type === 'success'
                ? 'bg-emerald-800/80 text-emerald-100 border border-emerald-400/30'
                : emailStatusMsg.type === 'error'
                ? 'bg-rose-900/80 text-rose-100 border border-rose-400/30'
                : 'bg-slate-800 text-slate-200 border border-slate-600'
            }`}
          >
            <span>{emailStatusMsg.text}</span>
            <button
              onClick={() => setEmailStatusMsg(null)}
              className="text-[11px] opacity-70 hover:opacity-100 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {emailLogs.length > 0 && (
          <div className="mt-4 pt-3 border-t border-emerald-800/40 text-[11px]">
            <span className="font-semibold text-emerald-300 block mb-1">
              Recent Staff Email Dispatches ({emailLogs.length}):
            </span>
            <div className="space-y-1 max-h-24 overflow-y-auto">
              {emailLogs.slice(0, 4).map(log => (
                <div
                  key={log.id}
                  className="flex items-center justify-between bg-black/25 px-2.5 py-1 rounded-md text-emerald-100/90 font-mono text-[10px] gap-2"
                >
                  <div className="flex items-center gap-2 truncate">
                    <span className="text-emerald-400 font-bold">
                      [{new Date(log.sentAt).toLocaleTimeString()}]
                    </span>
                    <span className="truncate">
                      {log.recipientEmail} · {log.subject}
                    </span>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] uppercase font-bold shrink-0 ${
                      log.status === 'sent'
                        ? 'bg-emerald-500 text-slate-950'
                        : log.status === 'failed'
                        ? 'bg-rose-500 text-white'
                        : 'bg-slate-700 text-slate-200'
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
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      {showEmailConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">Confirm Staff Expiry Alert Email</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Send an expiry alert email to <strong>{enabledRecipients.length}</strong> enabled
                  business staff recipient(s) covering <strong>{itemsNeedingAlert.length}</strong>{' '}
                  expiring or expired batch(es)?
                </p>
              </div>
            </div>

            <div className="max-h-36 overflow-y-auto bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1 text-xs text-slate-700">
              {itemsNeedingAlert.map(item => (
                <div key={item.id} className="flex items-center justify-between gap-2">
                  <span className="font-medium truncate">
                    {item.name}
                    {item.batchNumber ? ` (${item.batchNumber})` : ''}
                  </span>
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

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowEmailConfirm(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!emailSenderReady}
                onClick={handleSendExpiryEmailNow}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                Confirm &amp; Send Email
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alert Lead Window + Filter Controls */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-slate-700">
            <Settings2 className="w-4 h-4 text-slate-400" />
            <span>Notification lead window:</span>
            <div className="flex items-center gap-1">
              {[1, 3, 7, 15, 30].map(days => (
                <button
                  key={days}
                  onClick={() => onUpdateWarningDays(days)}
                  className={`px-2 py-0.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                    user.expiryWarningDays === days
                      ? 'bg-slate-900 text-white font-bold'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs tabular-nums">
            <span className="text-rose-700 font-semibold">{expiredItems.length} expired</span>
            <span className="text-slate-300">·</span>
            <span className="text-amber-700 font-semibold">
              {bucketCounts.today + bucketCounts.tomorrow + bucketCounts.within_7} ≤7d critical
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-emerald-700 font-semibold">{bucketCounts.safe} safe</span>
          </div>
        </div>

        {/* Multi-Filters: Bucket, Category, Brand, Batch #, Exact Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2.5 border-t border-slate-100">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={batchSearch}
              onChange={e => setBatchSearch(e.target.value)}
              placeholder="Filter by product or batch #..."
              className="w-full pl-8 pr-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50/50"
            />
          </div>

          <select
            value={selectedBucket}
            onChange={e => setSelectedBucket(e.target.value as 'all' | ExpiryBucketId)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All 7 Expiry Tiers ({activeItems.length})</option>
            {EXPIRY_BUCKETS.map(b => (
              <option key={b.id} value={b.id}>
                {b.label} ({bucketCounts[b.id]})
              </option>
            ))}
          </select>

          <select
            value={selectedCategory}
            onChange={e => setSelectedCategory(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Categories</option>
            {availableCategories.map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={selectedBrand}
            onChange={e => setSelectedBrand(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Brands</option>
            {availableBrands.map(b => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={expiryDateFilter}
              onChange={e => setExpiryDateFilter(e.target.value)}
              title="Filter by exact expiry date"
              className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-slate-700"
            />
            {(selectedBucket !== 'all' ||
              selectedCategory !== 'all' ||
              selectedBrand !== 'all' ||
              expiryDateFilter ||
              batchSearch) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedBucket('all');
                  setSelectedCategory('all');
                  setSelectedBrand('all');
                  setExpiryDateFilter('');
                  setBatchSearch('');
                }}
                className="px-2 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Batch List */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <Filter className="w-3.5 h-3.5 text-emerald-700" />
            <span>
              {selectedBucket === 'all'
                ? 'All Active Packaged Product Batches'
                : EXPIRY_BUCKETS.find(b => b.id === selectedBucket)?.label}
            </span>
          </div>
          <span className="text-[11px] text-slate-500 tabular-nums">
            Showing {displayedItems.length} batch{displayedItems.length === 1 ? '' : 'es'}
          </span>
        </div>

        {displayedItems.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            No packaged product batches found matching the selected expiry filters.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {displayedItems.map(item => {
              const label = getDaysRemainingLabel(item.daysRemaining);
              const isExpired = item.daysRemaining < 0;
              const isCritical = item.daysRemaining >= 0 && item.daysRemaining <= 7;

              return (
                <div
                  key={item.id}
                  className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isExpired
                      ? 'bg-rose-50/35'
                      : isCritical
                      ? 'bg-amber-50/25'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 text-sm">{item.name}</span>
                      {item.brand && (
                        <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                          {item.brand}
                        </span>
                      )}
                      {item.batchNumber && (
                        <span className="text-[11px] font-mono text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                          Batch {item.batchNumber}
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] tabular-nums ${label.badgeClass}`}
                      >
                        {label.text}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                      <span className="font-semibold text-slate-800 tabular-nums">
                        {item.quantity} {item.unit}
                      </span>
                      <span>·</span>
                      <span>{item.category}</span>
                      <span>·</span>
                      <span>{item.storageLocation}</span>
                      {item.supplierName && (
                        <>
                          <span>·</span>
                          <span>Supplier: {item.supplierName}</span>
                        </>
                      )}
                      <span>·</span>
                      <span className="font-mono text-slate-700">
                        Exp {formatDate(item.expiryDate)}
                      </span>
                      <span>·</span>
                      <span className="font-medium text-slate-700 tabular-nums">
                        Value {formatCurrency(item.price, user.currency)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                    <button
                      onClick={() => onConsumeItem(item)}
                      className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors cursor-pointer"
                      title="Deduct sold or used stock"
                    >
                      Mark Used / Sold
                    </button>
                    <button
                      onClick={() => onWasteItem(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md transition-colors cursor-pointer"
                      title="Write off expired or damaged stock"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Write Off</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
