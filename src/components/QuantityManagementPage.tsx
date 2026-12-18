import React, { useState } from 'react';
import {
  SlidersHorizontal,
  AlertTriangle,
  Minus,
  Plus,
  CheckCircle2,
  PackageCheck
} from 'lucide-react';
import { AppUser, FoodItem, StockOperationType, WasteReason } from '../types';
import { formatDate } from '../utils/expiryCalculator';

type StockActionMode =
  | 'restock'
  | 'sale_usage'
  | 'audit_correction'
  | 'damaged'
  | 'expired_writeoff';

interface QuantityManagementPageProps {
  foodItems: FoodItem[];
  user: AppUser;
  currentDate: string;
  onAdjustQuantity: (input: {
    inventoryItem: FoodItem;
    consumedQuantity: number;
    newlyPurchasedQuantity: number;
    targetQuantity?: number;
    operationType?: StockOperationType;
    date: string;
    notes?: string;
  }) => Promise<{ remainingQuantity: number }>;
  onRecordWriteOff?: (
    item: FoodItem,
    quantity: number,
    reason: WasteReason,
    notes?: string,
    operationType?: 'damaged' | 'expired_writeoff'
  ) => Promise<void>;
}

export const QuantityManagementPage: React.FC<QuantityManagementPageProps> = ({
  foodItems,
  user,
  currentDate,
  onAdjustQuantity,
  onRecordWriteOff
}) => {
  const activeItems = foodItems.filter(i => i.status === 'active' && i.quantity > 0);
  const globalLow = user.lowStockThreshold ?? 5;

  const [selectedId, setSelectedId] = useState<string>(() => activeItems[0]?.id || '');
  const [actionMode, setActionMode] = useState<StockActionMode>('sale_usage');
  const [qtyInput, setQtyInput] = useState<number>(1);
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedItem = activeItems.find(i => i.id === selectedId) || activeItems[0] || null;
  const prevQty = selectedItem ? Number(selectedItem.quantity) : 0;

  let projectedRemaining = prevQty;
  if (actionMode === 'restock') {
    projectedRemaining = Number((prevQty + (Number(qtyInput) || 0)).toFixed(2));
  } else if (actionMode === 'audit_correction') {
    projectedRemaining = Number((Number(qtyInput) || 0).toFixed(2));
  } else {
    projectedRemaining = Number((prevQty - (Number(qtyInput) || 0)).toFixed(2));
  }
  const isNegative = projectedRemaining < 0;

  const handleSelectMode = (mode: StockActionMode) => {
    setActionMode(mode);
    if (mode === 'audit_correction' && selectedItem) {
      setQtyInput(selectedItem.quantity);
    } else {
      setQtyInput(1);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    setFeedback(null);

    if (qtyInput < 0 || isNegative) {
      setFeedback({
        type: 'error',
        text: 'Negative remaining stock is not allowed. Check available batch quantity before applying.'
      });
      return;
    }

    setSaving(true);
    try {
      if ((actionMode === 'damaged' || actionMode === 'expired_writeoff') && onRecordWriteOff) {
        const reason: WasteReason =
          actionMode === 'expired_writeoff' ? 'Expired Stock' : 'Damaged Packaging';
        await onRecordWriteOff(
          selectedItem,
          Number(qtyInput) || 1,
          reason,
          notes || undefined,
          actionMode
        );
        setFeedback({
          type: 'success',
          text: `Recorded ${actionMode === 'expired_writeoff' ? 'expired stock' : 'damaged stock'} write-off for ${selectedItem.name} (-${qtyInput} ${selectedItem.unit}).`
        });
      } else {
        const res = await onAdjustQuantity({
          inventoryItem: selectedItem,
          consumedQuantity: actionMode === 'sale_usage' ? Number(qtyInput) || 0 : 0,
          newlyPurchasedQuantity: actionMode === 'restock' ? Number(qtyInput) || 0 : 0,
          targetQuantity:
            actionMode === 'audit_correction' ? Number(qtyInput) : undefined,
          operationType: actionMode,
          date: currentDate,
          notes:
            notes.trim() ||
            (actionMode === 'restock'
              ? 'Supplier restock'
              : actionMode === 'audit_correction'
              ? 'Physical shelf audit correction'
              : 'POS sale / kitchen usage')
        });
        setFeedback({
          type: 'success',
          text: `Updated ${selectedItem.name}: Remaining stock is now ${res.remainingQuantity} ${selectedItem.unit}.`
        });
      }
      setQtyInput(actionMode === 'audit_correction' ? projectedRemaining : 1);
      setNotes('');
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to update quantity.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAdjust = async (item: FoodItem, consumeAmount: number, addAmount: number) => {
    setFeedback(null);
    try {
      const res = await onAdjustQuantity({
        inventoryItem: item,
        consumedQuantity: consumeAmount,
        newlyPurchasedQuantity: addAmount,
        operationType: addAmount > 0 ? 'restock' : 'sale_usage',
        date: currentDate,
        notes: addAmount > 0 ? 'Quick restock' : 'Quick sale / kitchen deduction'
      });
      setFeedback({
        type: 'success',
        text: `Adjusted ${item.name} -> Remaining: ${res.remainingQuantity} ${item.unit}`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not adjust stock.' });
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="pb-3 border-b border-emerald-100">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <SlidersHorizontal className="w-5 h-5 text-emerald-700" />
          <span>Quantity &amp; Stock Operations</span>
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Increase stock on purchase, deduct sales/kitchen usage, perform audit counts, or write off damaged &amp; expired batches.
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Operation Form */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'sale_usage', label: 'Decrease Stock (Sale / Usage)' },
            { id: 'restock', label: 'Increase Stock (Restock)' },
            { id: 'audit_correction', label: 'Audit Stock Correction' },
            { id: 'damaged', label: 'Record Damaged Stock' },
            { id: 'expired_writeoff', label: 'Record Expired Write-Off' }
          ].map(op => (
            <button
              key={op.id}
              type="button"
              onClick={() => handleSelectMode(op.id as StockActionMode)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                actionMode === op.id
                  ? op.id === 'damaged' || op.id === 'expired_writeoff'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {op.label}
            </button>
          ))}
        </div>

        {activeItems.length === 0 ? (
          <p className="text-xs text-slate-500">
            No active packaged batches available. Add packaged products first to manage stock.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="lg:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Select Product Batch</label>
                <select
                  value={selectedItem?.id || ''}
                  onChange={e => {
                    setSelectedId(e.target.value);
                    const next = activeItems.find(i => i.id === e.target.value);
                    if (actionMode === 'audit_correction' && next) {
                      setQtyInput(next.quantity);
                    }
                  }}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {activeItems.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {item.batchNumber ? ` [${item.batchNumber}]` : ''} · {item.quantity} {item.unit} · Exp{' '}
                      {formatDate(item.expiryDate)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Available Stock ({selectedItem?.unit})
                </label>
                <input
                  type="text"
                  readOnly
                  value={`${prevQty} ${selectedItem?.unit || ''}`}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-semibold text-slate-700 tabular-nums"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  {actionMode === 'restock'
                    ? `Added Quantity (+${selectedItem?.unit || ''})`
                    : actionMode === 'audit_correction'
                    ? `Verified Physical Count (${selectedItem?.unit || ''})`
                    : `Deducted Quantity (-${selectedItem?.unit || ''})`}
                </label>
                <input
                  type="number"
                  min={actionMode === 'audit_correction' ? '0' : '0.1'}
                  step="any"
                  required
                  value={qtyInput}
                  onChange={e => setQtyInput(Math.max(0, parseFloat(e.target.value) || 0))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">
                  Stock Transaction Note (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="e.g. Daily billing counter deduction / Supplier restock invoice #220"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div
                className={`p-2.5 rounded-lg border text-xs flex items-center justify-between ${
                  isNegative
                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <span className="font-medium">New Stock Balance:</span>
                <span className="text-base font-bold tabular-nums">
                  {projectedRemaining} {selectedItem?.unit}
                </span>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || isNegative}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
              >
                <PackageCheck className="w-4 h-4" />
                <span>{saving ? 'Updating...' : 'Apply Stock Transaction'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Stock Overview Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            Active Packaged Batches &amp; Stock Health Indicators
          </h2>
          <span className="text-xs text-slate-500 tabular-nums">{activeItems.length} batches</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/60 text-emerald-900 font-semibold border-b border-emerald-100">
              <tr>
                <th className="py-2.5 px-3">Product &amp; Batch</th>
                <th className="py-2.5 px-3">Location</th>
                <th className="py-2.5 px-3">Expiry Date</th>
                <th className="py-2.5 px-3">Available Stock</th>
                <th className="py-2.5 px-3">Stock Health</th>
                <th className="py-2.5 px-3 text-right">Quick Adjust</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeItems.map(item => {
                const lowThreshold = item.lowStockThreshold ?? globalLow;
                const excessThreshold = item.excessStockThreshold ?? 40;
                const isLow = item.quantity <= lowThreshold;
                const isExcess = item.quantity > excessThreshold;
                const step =
                  item.unit === 'g' || item.unit === 'ml' ? 100 : item.unit === 'kg' ? 1 : 1;

                return (
                  <tr
                    key={item.id}
                    className={
                      isLow ? 'bg-amber-50/35' : isExcess ? 'bg-indigo-50/25' : 'hover:bg-slate-50'
                    }
                  >
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {item.name}
                      {(item.brand || item.batchNumber) && (
                        <span className="block text-[10px] text-slate-400 font-normal">
                          {[item.brand, item.batchNumber ? `Batch ${item.batchNumber}` : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{item.storageLocation}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-600">
                      {formatDate(item.expiryDate)}
                    </td>
                    <td className="py-2.5 px-3 font-bold tabular-nums text-slate-900">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="py-2.5 px-3">
                      {isLow ? (
                        <span className="text-amber-700 font-semibold">
                          Low Stock (≤ {lowThreshold} {item.unit})
                        </span>
                      ) : isExcess ? (
                        <span className="text-indigo-700 font-semibold">
                          Excess Stock (&gt; {excessThreshold} {item.unit})
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-medium">Optimal Stock</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() =>
                            handleQuickAdjust(item, Math.min(step, item.quantity), 0)
                          }
                          className="px-2 py-1 border border-slate-200 hover:bg-amber-50 text-slate-700 rounded inline-flex items-center gap-1 cursor-pointer"
                          title={`Deduct ${step} ${item.unit}`}
                        >
                          <Minus className="w-3 h-3" />
                          <span>{step}</span>
                        </button>
                        <button
                          onClick={() => handleQuickAdjust(item, 0, step)}
                          className="px-2 py-1 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded inline-flex items-center gap-1 cursor-pointer"
                          title={`Restock +${step} ${item.unit}`}
                        >
                          <Plus className="w-3 h-3" />
                          <span>{step}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
