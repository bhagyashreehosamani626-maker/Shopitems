import React, { useState } from 'react';
import { Receipt, Search, RotateCw, Check } from 'lucide-react';
import { PurchaseLog } from '../types';
import { formatDate, formatCurrency } from '../utils/expiryCalculator';

interface PurchaseHistoryPageProps {
  purchaseLogs: PurchaseLog[];
  currency: string;
  onRepeatPurchase?: (log: PurchaseLog) => Promise<void>;
}

export const PurchaseHistoryPage: React.FC<PurchaseHistoryPageProps> = ({
  purchaseLogs,
  currency,
  onRepeatPurchase
}) => {
  const [search, setSearch] = useState('');
  const [repeatingId, setRepeatingId] = useState<string | null>(null);
  const [repeatedId, setRepeatedId] = useState<string | null>(null);
  const [repeatError, setRepeatError] = useState<string | null>(null);

  const filtered = purchaseLogs.filter(log => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      log.groceryName.toLowerCase().includes(q) ||
      log.category.toLowerCase().includes(q) ||
      (log.brand && log.brand.toLowerCase().includes(q)) ||
      (log.batchNumber && log.batchNumber.toLowerCase().includes(q)) ||
      (log.supplierName && log.supplierName.toLowerCase().includes(q)) ||
      log.storageType.toLowerCase().includes(q)
    );
  });

  const totalSpent = filtered.reduce((sum, l) => sum + (l.price || 0), 0);

  const handleRepeat = async (log: PurchaseLog) => {
    if (!onRepeatPurchase || repeatingId) return;
    setRepeatingId(log.purchaseId);
    setRepeatError(null);
    try {
      await onRepeatPurchase(log);
      setRepeatedId(log.purchaseId);
      window.setTimeout(() => {
        setRepeatedId(prev => (prev === log.purchaseId ? null : prev));
      }, 2000);
    } catch (err: any) {
      setRepeatError(err?.message || `Could not repeat purchase for ${log.groceryName}.`);
    } finally {
      setRepeatingId(null);
    }
  };

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-emerald-100">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Receipt className="w-5 h-5 text-emerald-700" />
            <span>Purchase &amp; Supplier Records</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Complete purchase ledger of packaged product batches, suppliers, batch numbers, and cost pricing
          </p>
        </div>

        <div className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg tabular-nums">
          Total Recorded Spend: {formatCurrency(totalSpent, currency)}
        </div>
      </div>

      <div className="bg-white p-3 rounded-xl border border-slate-200">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by product, brand, batch #, supplier, or storage..."
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600"
          />
        </div>
      </div>

      {repeatError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
          <span>{repeatError}</span>
          <button
            type="button"
            onClick={() => setRepeatError(null)}
            className="font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-900 font-semibold border-b border-emerald-100">
              <tr>
                <th className="py-2.5 px-3">Purchase Date</th>
                <th className="py-2.5 px-3">Product &amp; Brand</th>
                <th className="py-2.5 px-3">Batch / Supplier</th>
                <th className="py-2.5 px-3">Qty</th>
                <th className="py-2.5 px-3">Unit / Sell Price</th>
                <th className="py-2.5 px-3">Expiry Date</th>
                <th className="py-2.5 px-3">Added By</th>
                <th className="py-2.5 px-3 text-right">Total Cost</th>
                {onRepeatPurchase && <th className="py-2.5 px-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={onRepeatPurchase ? 9 : 8} className="py-8 text-center text-slate-400">
                    No packaged product purchases recorded yet.
                  </td>
                </tr>
              ) : (
                filtered.map(log => {
                  const isRepeating = repeatingId === log.purchaseId;
                  const isRepeated = repeatedId === log.purchaseId;
                  return (
                    <tr key={log.purchaseId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono text-slate-600">
                        {formatDate(log.purchaseDate)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {log.groceryName}
                        <span className="block text-[10px] text-slate-400 font-normal">
                          {[log.brand, log.category].filter(Boolean).join(' · ')}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        <span className="font-mono text-[11px] block">
                          {log.batchNumber || '—'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {log.supplierName || '—'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums font-medium text-emerald-700">
                        +{log.purchasedQuantity} {log.unit}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-600">
                        {log.unitPrice ? `${formatCurrency(log.unitPrice, currency)}` : '—'}
                        {log.sellingPrice ? (
                          <span className="block text-[10px] text-emerald-700">
                            Sell: {formatCurrency(log.sellingPrice, currency)}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">
                        {formatDate(log.expiryDate)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{log.addedByName || 'Staff'}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-800 font-semibold">
                        {formatCurrency(log.price || 0, currency)}
                      </td>
                      {onRepeatPurchase && (
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            disabled={isRepeating}
                            onClick={() => handleRepeat(log)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold text-[11px] border transition-colors cursor-pointer disabled:opacity-50 ${
                              isRepeated
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                            }`}
                            title={`Repeat purchase of ${log.groceryName}`}
                          >
                            {isRepeated ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Added</span>
                              </>
                            ) : (
                              <>
                                <RotateCw className={`w-3 h-3 ${isRepeating ? 'animate-spin' : ''}`} />
                                <span>{isRepeating ? 'Adding...' : 'Repeat'}</span>
                              </>
                            )}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
