import React, { useMemo, useState } from 'react';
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
  BarChart3,
  PieChart,
  Download,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  FileSpreadsheet,
  IndianRupee
} from 'lucide-react';
import {
  WasteRecord,
  FoodItem,
  ConsumptionLog,
  PurchaseLog,
  HouseholdInfo,
  AppUser
} from '../types';
import { formatCurrency, formatDate, calculateDaysRemaining } from '../utils/expiryCalculator';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Title, Tooltip, Legend);

type ReportId =
  | 'total_inventory'
  | 'expired'
  | 'expiring_soon'
  | 'low_excess_stock'
  | 'purchase_history'
  | 'stock_movements'
  | 'damaged_wasted'
  | 'inventory_value';

interface WasteAnalyticsProps {
  wasteRecords: WasteRecord[];
  foodItems: FoodItem[];
  consumptionLogs: ConsumptionLog[];
  purchaseLogs?: PurchaseLog[];
  household?: HouseholdInfo | null;
  currentDate: string;
  user: AppUser;
  onNavigateToShopping: () => void;
  onNavigateToExpiry: () => void;
}

const REPORT_TABS: Array<{ id: ReportId; label: string }> = [
  { id: 'total_inventory', label: '1. Total Inventory' },
  { id: 'expired', label: '2. Expired Products' },
  { id: 'expiring_soon', label: '3. Expiring Soon (≤30d)' },
  { id: 'low_excess_stock', label: '4. Low & Excess Stock' },
  { id: 'purchase_history', label: '5. Purchase History' },
  { id: 'stock_movements', label: '6. Stock Movements' },
  { id: 'damaged_wasted', label: '7. Damaged & Wasted' },
  { id: 'inventory_value', label: '8. Inventory Value' }
];

const CATEGORY_COLORS = [
  '#15803d',
  '#0284c7',
  '#d97706',
  '#7c3aed',
  '#dc2626',
  '#0d9488',
  '#ea580c',
  '#4f46e5'
];

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export const WasteAnalytics: React.FC<WasteAnalyticsProps> = ({
  wasteRecords,
  foodItems,
  consumptionLogs,
  purchaseLogs = [],
  household,
  currentDate,
  user,
  onNavigateToShopping,
  onNavigateToExpiry
}) => {
  const [activeReport, setActiveReport] = useState<ReportId>('total_inventory');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const activeItems = useMemo(() => {
    return foodItems
      .filter(i => i.status === 'active' && i.quantity > 0)
      .map(item => ({
        ...item,
        daysRemaining: calculateDaysRemaining(item.expiryDate, currentDate),
        isLowStock: item.quantity <= (item.lowStockThreshold ?? user.lowStockThreshold ?? 5),
        isExcessStock: item.quantity > (item.excessStockThreshold ?? 40)
      }));
  }, [foodItems, currentDate, user.lowStockThreshold]);

  const filteredActiveItems = useMemo(() => {
    if (selectedCategory === 'all') return activeItems;
    return activeItems.filter(i => i.category === selectedCategory);
  }, [activeItems, selectedCategory]);

  const filteredWasteRecords = useMemo(() => {
    if (selectedCategory === 'all') return wasteRecords;
    return wasteRecords.filter(r => r.category === selectedCategory);
  }, [wasteRecords, selectedCategory]);

  const categoriesPresent = useMemo(() => {
    return Array.from(
      new Set([...activeItems.map(i => i.category), ...wasteRecords.map(r => r.category)])
    ).sort();
  }, [activeItems, wasteRecords]);

  // Derived Datasets for the 8 Business Reports
  const expiredBatches = useMemo(
    () =>
      filteredActiveItems
        .filter(i => i.daysRemaining < 0)
        .sort((a, b) => a.daysRemaining - b.daysRemaining),
    [filteredActiveItems]
  );

  const expiringSoonBatches = useMemo(
    () =>
      filteredActiveItems
        .filter(i => i.daysRemaining >= 0 && i.daysRemaining <= 30)
        .sort((a, b) => a.daysRemaining - b.daysRemaining),
    [filteredActiveItems]
  );

  const lowOrExcessBatches = useMemo(
    () => filteredActiveItems.filter(i => i.isLowStock || i.isExcessStock),
    [filteredActiveItems]
  );

  const categoryValuationRows = useMemo(() => {
    const map: Record<
      string,
      { category: string; batchCount: number; totalUnits: number; costValue: number; sellValue: number }
    > = {};
    filteredActiveItems.forEach(item => {
      const cat = item.category || 'Other Packaged';
      if (!map[cat]) {
        map[cat] = { category: cat, batchCount: 0, totalUnits: 0, costValue: 0, sellValue: 0 };
      }
      map[cat].batchCount += 1;
      map[cat].totalUnits += Number(item.quantity) || 0;
      const cost = Number(item.price) || (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0);
      const sell =
        item.sellingPrice && item.sellingPrice > 0
          ? Number(item.sellingPrice) * (Number(item.quantity) || 0)
          : cost;
      map[cat].costValue += cost;
      map[cat].sellValue += sell;
    });
    return Object.values(map).sort((a, b) => b.costValue - a.costValue);
  }, [filteredActiveItems]);

  // KPI Metrics
  const totalInventoryCostValue = useMemo(
    () => categoryValuationRows.reduce((s, r) => s + r.costValue, 0),
    [categoryValuationRows]
  );

  const totalInventorySellValue = useMemo(
    () => categoryValuationRows.reduce((s, r) => s + r.sellValue, 0),
    [categoryValuationRows]
  );

  const totalWriteOffLoss = useMemo(
    () => filteredWasteRecords.reduce((acc, curr) => acc + (Number(curr.estimatedValue) || 0), 0),
    [filteredWasteRecords]
  );

  const expiredAtRiskValue = useMemo(
    () => expiredBatches.reduce((sum, i) => sum + (Number(i.price) || 0), 0),
    [expiredBatches]
  );

  const utilizationRate = useMemo(() => {
    const soldOrUsed = consumptionLogs.filter(l => l.consumedQuantity > 0).length;
    const writeOffs = wasteRecords.length;
    const total = soldOrUsed + writeOffs;
    if (total === 0) return 100;
    return Math.round((soldOrUsed / total) * 100);
  }, [consumptionLogs, wasteRecords]);

  // Monthly loss chart
  const monthlyStats = useMemo(() => {
    const byMonth: Record<string, { value: number; count: number }> = {};
    filteredWasteRecords.forEach(rec => {
      const ym = (rec.wastedDate || currentDate).slice(0, 7);
      if (!byMonth[ym]) byMonth[ym] = { value: 0, count: 0 };
      byMonth[ym].value += Number(rec.estimatedValue) || 0;
      byMonth[ym].count += 1;
    });

    return Object.keys(byMonth)
      .sort()
      .slice(-6)
      .map(ym => ({
        month: formatMonthLabel(ym),
        value: byMonth[ym].value,
        count: byMonth[ym].count
      }));
  }, [filteredWasteRecords, currentDate]);

  const monthlyChartData = {
    labels: monthlyStats.length > 0 ? monthlyStats.map(m => m.month) : ['No Write-Offs'],
    datasets: [
      {
        label: `Write-Off Loss (${user.currency})`,
        data: monthlyStats.length > 0 ? monthlyStats.map(m => m.value) : [0],
        backgroundColor: '#dc2626',
        borderRadius: 6,
        maxBarThickness: 38
      }
    ]
  };

  const categoryValueChartData = {
    labels:
      categoryValuationRows.length > 0
        ? categoryValuationRows.map(c => c.category)
        : ['No Stock Data'],
    datasets: [
      {
        data:
          categoryValuationRows.length > 0
            ? categoryValuationRows.map(c => Math.max(1, c.costValue))
            : [1],
        backgroundColor:
          categoryValuationRows.length > 0
            ? categoryValuationRows.map((_, idx) => CATEGORY_COLORS[idx % CATEGORY_COLORS.length])
            : ['#e2e8f0'],
        borderColor: '#ffffff',
        borderWidth: 2
      }
    ]
  };

  const buildReportCsv = (reportId: ReportId): { filename: string; content: string } => {
    const prefix = (household?.name || 'FreshKeep_Business').replace(/[^a-zA-Z0-9_-]+/g, '_');
    if (reportId === 'total_inventory') {
      const header =
        'Product Name,Category,Brand,Barcode,Batch Number,Supplier,Available Qty,Unit,Storage,Purchase Date,Expiry Date,Cost Value,Selling Price';
      const rows = filteredActiveItems.map(i =>
        [
          i.name,
          i.category,
          i.brand || '',
          i.barcode || '',
          i.batchNumber || '',
          i.supplierName || '',
          i.quantity,
          i.unit,
          i.storageLocation,
          i.purchaseDate,
          i.expiryDate,
          i.price,
          i.sellingPrice ?? ''
        ]
          .map(csvEscape)
          .join(',')
      );
      return {
        filename: `${prefix}_Total_Inventory_${currentDate}.csv`,
        content: [header, ...rows].join('\n')
      };
    }

    if (reportId === 'expired') {
      const header =
        'Product Name,Brand,Batch Number,Supplier,Available Qty,Unit,Expiry Date,Days Overdue,Cost Value At Risk';
      const rows = expiredBatches.map(i =>
        [
          i.name,
          i.brand || '',
          i.batchNumber || '',
          i.supplierName || '',
          i.quantity,
          i.unit,
          i.expiryDate,
          Math.abs(i.daysRemaining),
          i.price
        ]
          .map(csvEscape)
          .join(',')
      );
      return {
        filename: `${prefix}_Expired_Products_${currentDate}.csv`,
        content: [header, ...rows].join('\n')
      };
    }

    if (reportId === 'expiring_soon') {
      const header =
        'Product Name,Brand,Batch Number,Supplier,Available Qty,Unit,Expiry Date,Days Remaining,Cost Value';
      const rows = expiringSoonBatches.map(i =>
        [
          i.name,
          i.brand || '',
          i.batchNumber || '',
          i.supplierName || '',
          i.quantity,
          i.unit,
          i.expiryDate,
          i.daysRemaining,
          i.price
        ]
          .map(csvEscape)
          .join(',')
      );
      return {
        filename: `${prefix}_Expiring_Soon_${currentDate}.csv`,
        content: [header, ...rows].join('\n')
      };
    }

    if (reportId === 'low_excess_stock') {
      const header =
        'Product Name,Category,Batch Number,Available Qty,Unit,Min Alert Qty,Excess Threshold,Stock Alert Status';
      const rows = lowOrExcessBatches.map(i =>
        [
          i.name,
          i.category,
          i.batchNumber || '',
          i.quantity,
          i.unit,
          i.lowStockThreshold ?? 5,
          i.excessStockThreshold ?? 40,
          i.isLowStock ? 'Low Stock' : 'Excess Stock'
        ]
          .map(csvEscape)
          .join(',')
      );
      return {
        filename: `${prefix}_Low_Excess_Stock_${currentDate}.csv`,
        content: [header, ...rows].join('\n')
      };
    }

    if (reportId === 'purchase_history') {
      const header =
        'Purchase Date,Product Name,Brand,Batch Number,Supplier,Purchased Qty,Unit,Unit Price,Total Cost,Selling Price,Expiry Date,Added By';
      const rows = purchaseLogs.map(l =>
        [
          l.purchaseDate,
          l.groceryName,
          l.brand || '',
          l.batchNumber || '',
          l.supplierName || '',
          l.purchasedQuantity,
          l.unit,
          l.unitPrice ?? '',
          l.price,
          l.sellingPrice ?? '',
          l.expiryDate,
          l.addedByName || ''
        ]
          .map(csvEscape)
          .join(',')
      );
      return {
        filename: `${prefix}_Purchase_History_${currentDate}.csv`,
        content: [header, ...rows].join('\n')
      };
    }

    if (reportId === 'stock_movements') {
      const header =
        'Date,Product Name,Batch Number,Operation Type,Updated By,Previous Qty,Removed,Added,Balance,Unit,Notes';
      const rows = consumptionLogs.map(l =>
        [
          l.consumedDate,
          l.groceryName,
          l.batchNumber || '',
          l.operationType || 'sale_usage',
          l.actorName || '',
          l.previousQuantity,
          l.consumedQuantity,
          l.newlyPurchasedQuantity,
          l.remainingQuantity,
          l.unit,
          l.notes || ''
        ]
          .map(csvEscape)
          .join(',')
      );
      return {
        filename: `${prefix}_Stock_Movements_${currentDate}.csv`,
        content: [header, ...rows].join('\n')
      };
    }

    if (reportId === 'damaged_wasted') {
      const header =
        'Date,Product Name,Batch Number,Category,Quantity,Unit,Reason,Estimated Value,Staff,Notes';
      const rows = filteredWasteRecords.map(r =>
        [
          r.wastedDate,
          r.itemName,
          r.batchNumber || '',
          r.category,
          r.quantity,
          r.unit,
          r.reason,
          r.estimatedValue,
          r.actorName || '',
          r.notes || ''
        ]
          .map(csvEscape)
          .join(',')
      );
      return {
        filename: `${prefix}_Damaged_Wasted_${currentDate}.csv`,
        content: [header, ...rows].join('\n')
      };
    }

    // inventory_value
    const header =
      'Category,Active Batches,Total Units,Purchase Cost Value,Potential Selling Value,Estimated Margin';
    const rows = categoryValuationRows.map(r =>
      [
        r.category,
        r.batchCount,
        r.totalUnits,
        r.costValue.toFixed(2),
        r.sellValue.toFixed(2),
        (r.sellValue - r.costValue).toFixed(2)
      ]
        .map(csvEscape)
        .join(',')
    );
    return {
      filename: `${prefix}_Inventory_Value_${currentDate}.csv`,
      content: [header, ...rows].join('\n')
    };
  };

  const handleExportActiveCsv = () => {
    const { filename, content } = buildReportCsv(activeReport);
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJsonBundle = () => {
    const payload = {
      businessName: household?.name || user.householdName,
      businessType: household?.businessType || user.businessType || 'Shop',
      generatedAt: new Date().toISOString(),
      referenceDate: currentDate,
      summary: {
        totalActiveBatches: filteredActiveItems.length,
        expiredCount: expiredBatches.length,
        expiringWithin30DaysCount: expiringSoonBatches.length,
        lowOrExcessCount: lowOrExcessBatches.length,
        totalInventoryCostValue,
        totalInventorySellValue,
        totalWriteOffLoss
      },
      reports: {
        totalInventory: filteredActiveItems,
        expiredProducts: expiredBatches,
        expiringSoonProducts: expiringSoonBatches,
        lowAndExcessStock: lowOrExcessBatches,
        purchaseHistory: purchaseLogs,
        stockMovements: consumptionLogs,
        damagedAndWasted: filteredWasteRecords,
        inventoryValueByCategory: categoryValuationRows
      }
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `FreshKeep_Business_Reports_${currentDate}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-teal-600 via-emerald-600 to-indigo-600 p-5 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#ffd200]" />
            <span>Business Reports &amp; Inventory Analytics</span>
          </h1>
          <p className="text-xs sm:text-sm text-emerald-50/90 mt-0.5">
            8 exportable operational reports covering stock valuation, expiry exposure, purchases, movements, and spoilage
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {categoriesPresent.length > 0 && (
            <select
              value={selectedCategory}
              onChange={e => setSelectedCategory(e.target.value)}
              className="px-3 py-2 text-xs font-semibold bg-white/15 border border-white/25 rounded-xl text-white focus:outline-hidden cursor-pointer"
            >
              <option value="all" className="text-slate-900">
                All Categories
              </option>
              {categoriesPresent.map(c => (
                <option key={c} value={c} className="text-slate-900">
                  {c}
                </option>
              ))}
            </select>
          )}

          <button
            onClick={handleExportActiveCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#ffd200] hover:bg-amber-300 text-slate-950 font-bold text-xs rounded-xl transition-colors cursor-pointer shadow-sm"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Report CSV</span>
          </button>

          <button
            onClick={handleExportJsonBundle}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white/15 hover:bg-white/25 text-white border border-white/25 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>All Reports JSON</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl p-4 border border-emerald-200">
          <div className="flex items-center justify-between text-xs text-emerald-800 mb-1">
            <span>Inventory Cost Valuation</span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 tabular-nums">
            {formatCurrency(totalInventoryCostValue, user.currency)}
          </div>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            Across {filteredActiveItems.length} active packaged batches
          </p>
        </div>

        <div className="bg-white rounded-xl p-4 border border-sky-200">
          <div className="flex items-center justify-between text-xs text-sky-800 mb-1">
            <span>Potential Retail / Sale Value</span>
            <PieChart className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-bold text-sky-700 tabular-nums">
            {formatCurrency(totalInventorySellValue, user.currency)}
          </div>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            Est. margin {formatCurrency(Math.max(0, totalInventorySellValue - totalInventoryCostValue), user.currency)}
          </p>
        </div>

        <div className="bg-white rounded-xl p-4 border border-rose-200">
          <div className="flex items-center justify-between text-xs text-rose-800 mb-1">
            <span>Damaged &amp; Expired Write-Off Loss</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-bold text-rose-700 tabular-nums">
            {formatCurrency(totalWriteOffLoss, user.currency)}
          </div>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {filteredWasteRecords.length} logged write-off event(s)
          </p>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200">
          <div className="flex items-center justify-between text-xs text-slate-700 mb-1">
            <span>Stock Sell-Through Efficiency</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{utilizationRate}%</div>
          <p className="text-[11px] text-slate-500 mt-1">
            Sales/usage transactions vs write-off losses
          </p>
        </div>
      </div>

      {/* Expired At-Risk Alert Strip */}
      {expiredBatches.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-rose-900 block">
                {expiredBatches.length} Active Expired Batch(es) On Shelf (Value:{' '}
                {formatCurrency(expiredAtRiskValue, user.currency)})
              </span>
              <span className="text-rose-700">
                Open the 7-Tier Expiry Tracker to write off expired inventory immediately.
              </span>
            </div>
          </div>
          <button
            onClick={onNavigateToExpiry}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0"
          >
            <span>Open Expiry Tracker</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Monthly Write-Off Loss Trend ({user.currency})
              </h2>
              <p className="text-xs text-slate-500">
                Damaged packaging and expired stock losses over recent months
              </p>
            </div>
            <span className="text-[11px] font-semibold bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-md">
              {monthlyStats.length} Month(s)
            </span>
          </div>

          <div className="h-56">
            {monthlyStats.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Zero write-off losses recorded yet.
              </div>
            ) : (
              <Bar
                data={monthlyChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    y: { beginAtZero: true },
                    x: { grid: { display: false } }
                  }
                }}
              />
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Stock Value by Packaged Category</h2>
            <p className="text-xs text-slate-500">Purchase valuation distribution across active inventory</p>
          </div>

          <div className="h-44 flex items-center justify-center">
            <Doughnut
              data={categoryValueChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } }
                }
              }}
            />
          </div>
        </div>
      </div>

      {/* 8 Business Reports Selector & Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="p-4 border-b border-slate-200 bg-slate-50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Operational Business Reports
            </h2>
            <button
              type="button"
              onClick={handleExportActiveCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Current CSV</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {REPORT_TABS.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveReport(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeReport === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {activeReport === 'total_inventory' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Product &amp; Brand</th>
                  <th className="py-2.5 px-3">Batch / Supplier</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Available Qty</th>
                  <th className="py-2.5 px-3">Expiry Date</th>
                  <th className="py-2.5 px-3 text-right">Cost Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredActiveItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No active inventory batches.
                    </td>
                  </tr>
                ) : (
                  filteredActiveItems.map(i => (
                    <tr key={i.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {i.name}
                        {i.brand && <span className="block text-[10px] text-slate-400">{i.brand}</span>}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {i.batchNumber || '—'} · {i.supplierName || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{i.category}</td>
                      <td className="py-2.5 px-3 tabular-nums font-semibold">
                        {i.quantity} {i.unit}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{formatDate(i.expiryDate)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                        {formatCurrency(i.price, user.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'expired' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-rose-50 text-rose-900 font-semibold border-b border-rose-200">
                <tr>
                  <th className="py-2.5 px-3">Product &amp; Brand</th>
                  <th className="py-2.5 px-3">Batch #</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3">Qty On Hand</th>
                  <th className="py-2.5 px-3">Expiry Date</th>
                  <th className="py-2.5 px-3">Overdue</th>
                  <th className="py-2.5 px-3 text-right">Value At Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expiredBatches.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      Zero expired products on shelf.
                    </td>
                  </tr>
                ) : (
                  expiredBatches.map(i => (
                    <tr key={i.id} className="bg-rose-50/25">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {i.name} {i.brand ? `(${i.brand})` : ''}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{i.batchNumber || '—'}</td>
                      <td className="py-2.5 px-3">{i.supplierName || '—'}</td>
                      <td className="py-2.5 px-3 tabular-nums">
                        {i.quantity} {i.unit}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{formatDate(i.expiryDate)}</td>
                      <td className="py-2.5 px-3 font-bold text-rose-700 tabular-nums">
                        {Math.abs(i.daysRemaining)}d overdue
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-rose-700 tabular-nums">
                        {formatCurrency(i.price, user.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'expiring_soon' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-amber-50 text-amber-900 font-semibold border-b border-amber-200">
                <tr>
                  <th className="py-2.5 px-3">Product &amp; Brand</th>
                  <th className="py-2.5 px-3">Batch #</th>
                  <th className="py-2.5 px-3">Qty Available</th>
                  <th className="py-2.5 px-3">Expiry Date</th>
                  <th className="py-2.5 px-3">Days Left</th>
                  <th className="py-2.5 px-3 text-right">Stock Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expiringSoonBatches.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No products expiring within the next 30 days.
                    </td>
                  </tr>
                ) : (
                  expiringSoonBatches.map(i => (
                    <tr key={i.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {i.name} {i.brand ? `(${i.brand})` : ''}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{i.batchNumber || '—'}</td>
                      <td className="py-2.5 px-3 tabular-nums">
                        {i.quantity} {i.unit}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{formatDate(i.expiryDate)}</td>
                      <td className="py-2.5 px-3 font-bold text-amber-700 tabular-nums">
                        {i.daysRemaining === 0 ? 'Today' : `${i.daysRemaining}d`}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                        {formatCurrency(i.price, user.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'low_excess_stock' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Product &amp; Batch</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Available Qty</th>
                  <th className="py-2.5 px-3">Min Alert</th>
                  <th className="py-2.5 px-3">Excess Limit</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lowOrExcessBatches.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      All packaged batches are within healthy min/max stock levels.
                    </td>
                  </tr>
                ) : (
                  lowOrExcessBatches.map(i => (
                    <tr key={i.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {i.name} {i.batchNumber ? `(${i.batchNumber})` : ''}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{i.category}</td>
                      <td className="py-2.5 px-3 tabular-nums font-bold">
                        {i.quantity} {i.unit}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums">{i.lowStockThreshold ?? 5}</td>
                      <td className="py-2.5 px-3 tabular-nums">{i.excessStockThreshold ?? 40}</td>
                      <td className="py-2.5 px-3">
                        {i.isLowStock ? (
                          <span className="text-amber-700 font-bold">Low Stock</span>
                        ) : (
                          <span className="text-indigo-700 font-bold">Excess Stock</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={onNavigateToShopping}
                          className="text-emerald-700 hover:underline font-semibold cursor-pointer"
                        >
                          Reorder List
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'purchase_history' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Product &amp; Batch</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3">Purchased Qty</th>
                  <th className="py-2.5 px-3">Expiry</th>
                  <th className="py-2.5 px-3 text-right">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchaseLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No purchase records found.
                    </td>
                  </tr>
                ) : (
                  purchaseLogs.map(l => (
                    <tr key={l.purchaseId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono">{formatDate(l.purchaseDate)}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {l.groceryName} {l.batchNumber ? `(${l.batchNumber})` : ''}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{l.supplierName || '—'}</td>
                      <td className="py-2.5 px-3 tabular-nums text-emerald-700 font-medium">
                        +{l.purchasedQuantity} {l.unit}
                      </td>
                      <td className="py-2.5 px-3 font-mono">{formatDate(l.expiryDate)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                        {formatCurrency(l.price, user.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'stock_movements' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Product &amp; Batch</th>
                  <th className="py-2.5 px-3">Operation</th>
                  <th className="py-2.5 px-3">Staff</th>
                  <th className="py-2.5 px-3">Out / In</th>
                  <th className="py-2.5 px-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {consumptionLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No stock movement transactions recorded.
                    </td>
                  </tr>
                ) : (
                  consumptionLogs.map(l => (
                    <tr key={l.logId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono">{formatDate(l.consumedDate)}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {l.groceryName} {l.batchNumber ? `(${l.batchNumber})` : ''}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {l.operationType || 'sale_usage'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{l.actorName || 'Staff'}</td>
                      <td className="py-2.5 px-3 tabular-nums">
                        {l.consumedQuantity > 0 ? `−${l.consumedQuantity}` : `+${l.newlyPurchasedQuantity}`}{' '}
                        {l.unit}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold">
                        {l.remainingQuantity} {l.unit}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'damaged_wasted' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Product &amp; Batch</th>
                  <th className="py-2.5 px-3">Reason</th>
                  <th className="py-2.5 px-3">Qty Lost</th>
                  <th className="py-2.5 px-3">Logged By</th>
                  <th className="py-2.5 px-3 text-right">Est. Loss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredWasteRecords.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No damaged or wasted stock records logged.
                    </td>
                  </tr>
                ) : (
                  filteredWasteRecords.map(r => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono">{formatDate(r.wastedDate)}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {r.itemName} {r.batchNumber ? `(${r.batchNumber})` : ''}
                      </td>
                      <td className="py-2.5 px-3 text-rose-700 font-medium">{r.reason}</td>
                      <td className="py-2.5 px-3 tabular-nums">
                        {r.quantity} {r.unit}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{r.actorName || 'Staff'}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-rose-700">
                        {formatCurrency(r.estimatedValue, user.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'inventory_value' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-emerald-50 text-emerald-950 font-semibold border-b border-emerald-200">
                <tr>
                  <th className="py-2.5 px-3">Packaged Category</th>
                  <th className="py-2.5 px-3">Batches</th>
                  <th className="py-2.5 px-3">Total Units</th>
                  <th className="py-2.5 px-3 text-right">Purchase Cost Value</th>
                  <th className="py-2.5 px-3 text-right">Potential Sell Value</th>
                  <th className="py-2.5 px-3 text-right">Est. Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categoryValuationRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No active inventory batches to value.
                    </td>
                  </tr>
                ) : (
                  categoryValuationRows.map(row => (
                    <tr key={row.category} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{row.category}</td>
                      <td className="py-2.5 px-3 tabular-nums">{row.batchCount}</td>
                      <td className="py-2.5 px-3 tabular-nums">{row.totalUnits}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                        {formatCurrency(row.costValue, user.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700 font-semibold">
                        {formatCurrency(row.sellValue, user.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-sky-700 font-bold">
                        {formatCurrency(Math.max(0, row.sellValue - row.costValue), user.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
