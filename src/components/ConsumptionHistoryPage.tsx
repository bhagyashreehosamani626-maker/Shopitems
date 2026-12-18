import React, { useState } from 'react';
import { History, Search } from 'lucide-react';
import { ConsumptionLog, StockOperationType } from '../types';
import { formatDate } from '../utils/expiryCalculator';

interface ConsumptionHistoryPageProps {
  consumptionLogs: ConsumptionLog[];
}

const OP_LABELS: Record<StockOperationType, { label: string; cls: string }> = {
  purchase: { label: 'Purchase', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  restock: { label: 'Restock (+)', cls: 'bg-teal-50 text-teal-800 border-teal-200' },
  sale_usage: { label: 'Sale / Usage (−)', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  audit_correction: {
    label: 'Audit Correction',
    cls: 'bg-indigo-50 text-indigo-800 border-indigo-200'
  },
  damaged: { label: 'Damaged Write-Off', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  expired_writeoff: {
    label: 'Expired Write-Off',
    cls: 'bg-rose-50 text-rose-700 border-rose-200'
  }
};

export const ConsumptionHistoryPage: React.FC<ConsumptionHistoryPageProps> = ({
  consumptionLogs
}) => {
  const [search, setSearch] = useState('');
  const [opFilter, setOpFilter] = useState<'all' | StockOperationType>('all');

  const filtered = consumptionLogs.filter(log => {
    if (opFilter !== 'all' && (log.operationType || 'sale_usage') !== opFilter) {
      return false;
    }
    const q = search.trim().toLowerCase();
    return (
      !q ||
      log.groceryName.toLowerCase().includes(q) ||
      (log.batchNumber && log.batchNumber.toLowerCase().includes(q)) ||
      (log.actorName && log.actorName.toLowerCase().includes(q)) ||
      (log.notes && log.notes.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-5 pb-10">
      <div className="pb-3 border-b border-emerald-100">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <History className="w-5 h-5 text-emerald-700" />
          <span>Stock Movement History</span>
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Complete audit log of stock purchases, restocks, sales/usage, audit corrections, and damaged or expired write-offs
        </p>
      </div>

      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by product name, batch #, staff member, or note..."
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600"
          />
        </div>

        <select
          value={opFilter}
          onChange={e => setOpFilter(e.target.value as 'all' | StockOperationType)}
          className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
        >
          <option value="all">All Stock Movements ({consumptionLogs.length})</option>
          <option value="purchase">Purchases</option>
          <option value="restock">Restocks (+)</option>
          <option value="sale_usage">Sales / Usage (−)</option>
          <option value="audit_correction">Audit Corrections</option>
          <option value="damaged">Damaged Products</option>
          <option value="expired_writeoff">Expired Write-Offs</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-900 font-semibold border-b border-emerald-100">
              <tr>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Product &amp; Batch</th>
                <th className="py-2.5 px-3">Operation</th>
                <th className="py-2.5 px-3">Updated By</th>
                <th className="py-2.5 px-3">Prev Qty</th>
                <th className="py-2.5 px-3">Out (−)</th>
                <th className="py-2.5 px-3">In (+)</th>
                <th className="py-2.5 px-3">Balance</th>
                <th className="py-2.5 px-3">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    No stock movement entries found.
                  </td>
                </tr>
              ) : (
                filtered.map(log => {
                  const opMeta = OP_LABELS[log.operationType || 'sale_usage'] || OP_LABELS.sale_usage;
                  return (
                    <tr key={log.logId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono text-slate-600">
                        {formatDate(log.consumedDate)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {log.groceryName}
                        {log.batchNumber && (
                          <span className="block text-[10px] font-mono text-slate-400 font-normal">
                            Batch {log.batchNumber}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${opMeta.cls}`}
                        >
                          {opMeta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{log.actorName || 'Staff'}</td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-600">
                        {log.previousQuantity} {log.unit}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-amber-700 font-medium">
                        {log.consumedQuantity > 0 ? `−${log.consumedQuantity} ${log.unit}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-emerald-700 font-medium">
                        {log.newlyPurchasedQuantity > 0
                          ? `+${log.newlyPurchasedQuantity} ${log.unit}`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums font-bold text-slate-900">
                        {log.remainingQuantity} {log.unit}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">{log.notes || '—'}</td>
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
