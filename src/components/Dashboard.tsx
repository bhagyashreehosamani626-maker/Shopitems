import React from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';
import {
  Boxes,
  PackageCheck,
  AlertTriangle,
  XCircle,
  ArrowDownCircle,
  Plus,
  Bell,
  Receipt,
  History,
  Check,
  ArrowRight,
  Clock,
  SlidersHorizontal,
  BarChart3,
  KeyRound,
  Copy,
  Link2,
  Users,
  Wallet
} from 'lucide-react';
import {
  FoodItem,
  AppUser,
  PurchaseLog,
  ConsumptionLog,
  NotificationRecord,
  HouseholdInfo,
  HouseholdMember,
  EmailSystemStatus
} from '../types';
import {
  calculateDaysRemaining,
  formatCurrency,
  formatDate
} from '../utils/expiryCalculator';
import { getCategoryColor } from '../utils/categoryColors';
import { buildMemberInviteLink } from '../utils/shareLink';
import { getRoleDisplayLabel } from '../utils/roles';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend
);

interface DashboardProps {
  foodItems: FoodItem[];
  purchaseLogs: PurchaseLog[];
  consumptionLogs: ConsumptionLog[];
  notifications: NotificationRecord[];
  currentDate: string;
  user: AppUser;
  household?: HouseholdInfo | null;
  householdMembers?: HouseholdMember[];
  emailSystemStatus: EmailSystemStatus;
  onNavigate: (tab: string) => void;
  onMarkNotificationRead: (notificationId: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({
  foodItems,
  purchaseLogs,
  consumptionLogs,
  notifications,
  currentDate,
  user,
  household,
  householdMembers = [],
  onNavigate,
  onMarkNotificationRead
}) => {
  const [copiedCode, setCopiedCode] = React.useState(false);
  const [copiedLink, setCopiedLink] = React.useState(false);

  const activeInviteCode = household?.inviteCode || user.inviteCode || '';
  const activeBusinessName = household?.name || user.householdName || 'Business Workspace';
  const activeBusinessType = household?.businessType || user.businessType || 'Shop';
  const roleLabel = getRoleDisplayLabel(user.memberRole);

  const handleCopyCode = async () => {
    if (!activeInviteCode) return;
    try {
      await navigator.clipboard.writeText(activeInviteCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyInviteLink = async () => {
    if (!activeInviteCode) return;
    const link = buildMemberInviteLink(activeInviteCode);
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const activeItems = foodItems.filter(i => i.status === 'active' && i.quantity > 0);
  const globalLowThreshold = user.lowStockThreshold ?? 5;

  const analyzed = activeItems.map(item => ({
    ...item,
    daysRemaining: calculateDaysRemaining(item.expiryDate, currentDate)
  }));

  const safeItems = analyzed.filter(i => i.daysRemaining > 30);
  const expiringSoonItems = analyzed
    .filter(i => i.daysRemaining >= 0 && i.daysRemaining <= 30)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
  const expiredItems = analyzed
    .filter(i => i.daysRemaining < 0)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  const lowStockItems = analyzed.filter(
    i => i.quantity <= (i.lowStockThreshold ?? globalLowThreshold)
  );
  const excessStockItems = analyzed.filter(i => {
    const low = i.lowStockThreshold ?? globalLowThreshold;
    const excess = i.excessStockThreshold ?? Math.max(low * 4, 30);
    return i.quantity > excess;
  });
  const healthyStockItemsCount = Math.max(
    0,
    analyzed.length - lowStockItems.length - excessStockItems.length
  );

  const totalAvailableStock = Number(
    activeItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0).toFixed(2)
  );
  const totalInventoryValue = activeItems.reduce((sum, i) => sum + (Number(i.price) || 0), 0);

  // Category Distribution Chart
  const categoryMap = activeItems.reduce((acc, item) => {
    acc[item.category] = (acc[item.category] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
  const categoryLabels = Object.keys(categoryMap);
  const categoryValues = Object.values(categoryMap);
  const categoryColors =
    categoryLabels.length > 0
      ? categoryLabels.map(cat => getCategoryColor(cat).chartHex)
      : ['#10b981'];

  const categoryChartData = {
    labels: categoryLabels.length > 0 ? categoryLabels : ['No Products'],
    datasets: [
      {
        label: 'Packaged Batches',
        data: categoryValues.length > 0 ? categoryValues : [0],
        backgroundColor: categoryColors,
        borderRadius: 6,
        maxBarThickness: 36
      }
    ]
  };

  // Expiry Status Chart
  const expiryChartData = {
    labels: ['Safe (>30d)', 'Expiring Soon (<=30d)', 'Expired'],
    datasets: [
      {
        data: [safeItems.length, expiringSoonItems.length, expiredItems.length],
        backgroundColor: ['#10b981', '#f59e0b', '#f43f5e'],
        borderColor: '#ffffff',
        borderWidth: 3
      }
    ]
  };

  // Stock Availability Chart
  const stockChartData = {
    labels: ['Normal Stock', 'Low Stock', 'Excess Stock'],
    datasets: [
      {
        label: 'Batches',
        data: [healthyStockItemsCount, lowStockItems.length, excessStockItems.length],
        backgroundColor: ['#0ea5e9', '#ef4444', '#8b5cf6'],
        borderRadius: 6,
        maxBarThickness: 42
      }
    ]
  };

  const unreadNotifs = notifications.filter(n => n.status === 'unread');
  const recentPurchases = purchaseLogs.slice(0, 5);
  const recentStockUpdates = consumptionLogs.slice(0, 5);

  const opLabel = (op?: string): string => {
    switch (op) {
      case 'restock':
      case 'purchase':
        return 'Restock';
      case 'audit_correction':
        return 'Audit';
      case 'damaged':
        return 'Damaged';
      case 'expired_writeoff':
        return 'Expired';
      default:
        return 'Sale / Usage';
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Business Overview Banner + 5 Quick Actions */}
      <div className="rounded-2xl bg-gradient-to-r from-emerald-700 via-teal-700 to-sky-700 p-5 sm:p-6 text-white shadow-md space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <p className="text-xs font-semibold text-emerald-100">
              {activeBusinessType} Inventory Dashboard · {formatDate(currentDate)} · {roleLabel}
            </p>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              {activeBusinessName}
            </h1>
            <p className="text-xs sm:text-sm text-emerald-50/90 leading-relaxed">
              Managing {activeItems.length} packaged product batches ({totalAvailableStock} total units) valued at{' '}
              <span className="font-bold text-amber-200 tabular-nums">
                {formatCurrency(totalInventoryValue, user.currency)}
              </span>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => onNavigate('add_grocery')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-950 bg-[#ffd200] hover:bg-amber-300 rounded-xl transition-colors cursor-pointer shadow-sm whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add New Product</span>
            </button>
            <button
              onClick={() => onNavigate('inventory')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <Boxes className="w-3.5 h-3.5" />
              <span>View Inventory</span>
            </button>
            <button
              onClick={() => onNavigate('expiry')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Check Expiry Dates</span>
            </button>
            <button
              onClick={() => onNavigate('quantity')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Update Quantity</span>
            </button>
            <button
              onClick={() => onNavigate('waste')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>View Reports</span>
            </button>
          </div>
        </div>
      </div>

      {/* 6 Business KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <button
          onClick={() => onNavigate('inventory')}
          className="bg-white p-4 rounded-2xl border border-emerald-200 hover:border-emerald-400 transition-all text-left cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
            <span>Total Packaged Products</span>
            <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Boxes className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 tabular-nums">{activeItems.length}</div>
          <div className="text-[11px] font-medium text-emerald-700 mt-1">Active batches</div>
        </button>

        <button
          onClick={() => onNavigate('quantity')}
          className="bg-white p-4 rounded-2xl border border-sky-200 hover:border-sky-400 transition-all text-left cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
            <span>Total Available Stock</span>
            <span className="w-7 h-7 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
              <PackageCheck className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 tabular-nums">
            {totalAvailableStock}
          </div>
          <div className="text-[11px] font-medium text-sky-700 mt-1">Units on shelf</div>
        </button>

        <button
          onClick={() => onNavigate('expiry')}
          className="bg-white p-4 rounded-2xl border border-amber-200 hover:border-amber-400 transition-all text-left cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
            <span>Expiring Soon</span>
            <span className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-amber-700 tabular-nums">
            {expiringSoonItems.length}
          </div>
          <div className="text-[11px] font-medium text-amber-700 mt-1">Within 30 days</div>
        </button>

        <button
          onClick={() => onNavigate('expiry')}
          className="bg-white p-4 rounded-2xl border border-rose-200 hover:border-rose-400 transition-all text-left cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
            <span>Expired Products</span>
            <span className="w-7 h-7 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0">
              <XCircle className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-rose-700 tabular-nums">
            {expiredItems.length}
          </div>
          <div className="text-[11px] font-medium text-rose-700 mt-1">Requires write-off</div>
        </button>

        <button
          onClick={() => onNavigate('quantity')}
          className="bg-white p-4 rounded-2xl border border-violet-200 hover:border-violet-400 transition-all text-left cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
            <span>Low Stock Products</span>
            <span className="w-7 h-7 rounded-lg bg-violet-600 text-white flex items-center justify-center shrink-0">
              <ArrowDownCircle className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-violet-800 tabular-nums">
            {lowStockItems.length}
          </div>
          <div className="text-[11px] font-medium text-slate-600 mt-1 tabular-nums">
            {excessStockItems.length} excess batches
          </div>
        </button>

        <button
          onClick={() => onNavigate('waste')}
          className="bg-white p-4 rounded-2xl border border-teal-200 hover:border-teal-400 transition-all text-left cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
            <span>Total Inventory Value</span>
            <span className="w-7 h-7 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0">
              <Wallet className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold text-teal-900 tabular-nums truncate">
            {formatCurrency(totalInventoryValue, user.currency)}
          </div>
          <div className="text-[11px] font-medium text-teal-700 mt-1">Purchase cost basis</div>
        </button>
      </div>

      {/* Staff Workspace Strip */}
      {activeInviteCode && (
        <div className="rounded-2xl bg-white border border-emerald-200 shadow-xs p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 truncate">{activeBusinessName}</h2>
                <span className="text-[11px] font-semibold text-emerald-700">
                  {activeBusinessType} · {roleLabel}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700">
                  <Users className="w-3 h-3" />
                  <span>{Math.max(1, householdMembers.length)} staff synced</span>
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Isolated business inventory workspace. Only authorized employees with your business invite code can access this stock data.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 font-mono text-xs font-extrabold tracking-wider text-emerald-900 select-all">
              {activeInviteCode}
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl cursor-pointer"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl cursor-pointer"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Copied' : 'Invite Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer"
            >
              <span>Manage Staff</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 3 Analytics Charts: Category Distribution, Expiry Status, Stock Availability */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white rounded-2xl border border-emerald-200/70 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Product Category Distribution</h2>
              <p className="text-xs text-slate-500">Packaged batches by category</p>
            </div>
            <button
              onClick={() => onNavigate('master')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 flex items-center gap-1 cursor-pointer"
            >
              <span>Catalog</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="h-56">
            <Bar
              data={categoryChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  y: { beginAtZero: true, ticks: { stepSize: 1 } },
                  x: { grid: { display: false } }
                }
              }}
            />
          </div>
        </div>

        <div className="lg:col-span-3 bg-white rounded-2xl border border-amber-200/70 p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Expiry Status</h2>
              <p className="text-xs text-slate-500">Safe vs Expiring vs Expired</p>
            </div>
            <button
              onClick={() => onNavigate('expiry')}
              className="text-xs font-semibold text-amber-700 hover:text-amber-800 flex items-center gap-1 cursor-pointer"
            >
              <span>Tiers</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="h-44 flex items-center justify-center">
            {activeItems.length === 0 ? (
              <p className="text-xs text-slate-400">Add products to visualize expiry.</p>
            ) : (
              <Doughnut
                data={expiryChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  cutout: '62%',
                  plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } }
                  }
                }}
              />
            )}
          </div>
          <div className="pt-2 border-t border-slate-100 flex items-center justify-around text-[11px] tabular-nums">
            <span className="text-emerald-700 font-semibold">Safe: {safeItems.length}</span>
            <span className="text-amber-700 font-semibold">Soon: {expiringSoonItems.length}</span>
            <span className="text-rose-700 font-semibold">Expired: {expiredItems.length}</span>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white rounded-2xl border border-sky-200/70 p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Stock Availability</h2>
              <p className="text-xs text-slate-500">Normal vs Low Stock vs Excess Stock</p>
            </div>
            <button
              onClick={() => onNavigate('quantity')}
              className="text-xs font-semibold text-sky-700 hover:text-sky-800 flex items-center gap-1 cursor-pointer"
            >
              <span>Adjust</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="h-44">
            <Bar
              data={stockChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  y: { beginAtZero: true, ticks: { stepSize: 1 } },
                  x: { grid: { display: false } }
                }
              }}
            />
          </div>
          <div className="pt-2 border-t border-slate-100 flex items-center justify-around text-[11px] tabular-nums">
            <span className="text-sky-700 font-semibold">Normal: {healthyStockItemsCount}</span>
            <span className="text-rose-700 font-semibold">Low: {lowStockItems.length}</span>
            <span className="text-violet-700 font-semibold">Excess: {excessStockItems.length}</span>
          </div>
        </div>
      </div>

      {/* Bottom Row: Important Notifications, Recent Purchase Records, Recent Stock Updates */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Important Notifications */}
        <div className="bg-white rounded-2xl border border-rose-200/70 overflow-hidden flex flex-col shadow-xs">
          <div className="px-4 py-3 bg-rose-50/70 border-b border-rose-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-rose-600 text-white flex items-center justify-center">
                <Bell className="w-3.5 h-3.5" />
              </span>
              <h2 className="text-sm font-bold text-slate-900">
                Important Notifications ({unreadNotifs.length})
              </h2>
            </div>
            <button
              onClick={() => onNavigate('notifications')}
              className="text-xs font-semibold text-rose-700 hover:text-rose-800 cursor-pointer"
            >
              View All
            </button>
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            {unreadNotifs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No unread expiry or low-stock notifications.
              </div>
            ) : (
              unreadNotifs.slice(0, 5).map(n => (
                <div key={n.notificationId} className="p-3.5 flex items-start justify-between gap-2 hover:bg-rose-50/30 transition-colors">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-semibold text-slate-900">
                      {n.notificationType === 'expired'
                        ? 'Expired Stock Alert'
                        : n.notificationType === 'expiring_soon'
                        ? 'Expiry Reminder'
                        : 'Low-Stock Warning'}
                      <span className="text-slate-400 font-normal"> · {formatDate(n.notificationDate)}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-snug">{n.message}</p>
                  </div>
                  <button
                    onClick={() => onMarkNotificationRead(n.notificationId)}
                    className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-md shrink-0 cursor-pointer"
                    title="Mark as read"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Purchase Records */}
        <div className="bg-white rounded-2xl border border-sky-200/70 overflow-hidden flex flex-col shadow-xs">
          <div className="px-4 py-3 bg-sky-50/70 border-b border-sky-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-sky-600 text-white flex items-center justify-center">
                <Receipt className="w-3.5 h-3.5" />
              </span>
              <h2 className="text-sm font-bold text-slate-900">Recent Purchase Records</h2>
            </div>
            <button
              onClick={() => onNavigate('purchase_history')}
              className="text-xs font-semibold text-sky-700 hover:text-sky-800 cursor-pointer"
            >
              History
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            {recentPurchases.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No purchase records yet. Add packaged products to begin tracking.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-sky-50/40 text-slate-600 border-b border-slate-100">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Product</th>
                    <th className="py-2 px-3 font-semibold">Qty</th>
                    <th className="py-2 px-3 font-semibold">Expiry</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentPurchases.map(p => (
                    <tr key={p.purchaseId} className="hover:bg-sky-50/30 transition-colors">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-800">{p.groceryName}</div>
                        {(p.supplierName || p.batchNumber) && (
                          <div className="text-[10px] text-slate-500">
                            {[p.supplierName, p.batchNumber].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums font-semibold text-sky-700">
                        +{p.purchasedQuantity} {p.unit}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-500 tabular-nums">
                        {formatDate(p.expiryDate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Recent Stock Updates */}
        <div className="bg-white rounded-2xl border border-emerald-200/70 overflow-hidden flex flex-col shadow-xs">
          <div className="px-4 py-3 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                <History className="w-3.5 h-3.5" />
              </span>
              <h2 className="text-sm font-bold text-slate-900">Recent Stock Updates</h2>
            </div>
            <button
              onClick={() => onNavigate('consumption_history')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
            >
              History
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            {recentStockUpdates.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No stock adjustments logged yet.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50/40 text-slate-600 border-b border-slate-100">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Product</th>
                    <th className="py-2 px-3 font-semibold">Change</th>
                    <th className="py-2 px-3 font-semibold">Left</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentStockUpdates.map(c => (
                    <tr key={c.logId} className="hover:bg-emerald-50/30 transition-colors">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-800">{c.groceryName}</div>
                        <div className="text-[10px] text-slate-500">
                          {opLabel(c.operationType)}
                          {c.actorName ? ` · ${c.actorName}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums font-semibold">
                        {c.newlyPurchasedQuantity > 0 ? (
                          <span className="text-emerald-700">+{c.newlyPurchasedQuantity}</span>
                        ) : (
                          <span className="text-amber-700">-{c.consumedQuantity}</span>
                        )}{' '}
                        {c.unit}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums font-semibold text-slate-800">
                        {c.remainingQuantity} {c.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
