import React, { useState, useEffect } from 'react';
import {
  PlusCircle,
  Check,
  Trash2,
  Calendar,
  Info,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import {
  BUSINESS_STORAGE_LOCATIONS,
  FoodCategory,
  FreshnessRule,
  GroceryMasterItem,
  PACKAGED_CATEGORIES,
  PACKAGED_UNITS,
  StorageLocation
} from '../types';
import {
  addDaysToDate,
  getSuggestedShelfLifeDays
} from '../data/masterDefaults';
import { PurchaseEntryPayload as PurchaseEntryInput } from '../services/apiDataService';

interface AddGroceryPageProps {
  masterItems: GroceryMasterItem[];
  freshnessRules: FreshnessRule[];
  currentDate: string;
  currency: string;
  preselectedMasterIds?: string[];
  onClearPreselected?: () => void;
  onSubmitPurchases: (entries: PurchaseEntryInput[]) => Promise<void>;
  onNavigateToInventory: () => void;
}

interface DraftRow extends PurchaseEntryInput {
  tempId: string;
  suggestedDays: number;
}

export const AddGroceryPage: React.FC<AddGroceryPageProps> = ({
  masterItems,
  freshnessRules,
  currentDate,
  currency,
  preselectedMasterIds,
  onClearPreselected,
  onSubmitPurchases,
  onNavigateToInventory
}) => {
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [quickFilter, setQuickFilter] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const buildRowFromMaster = (m: GroceryMasterItem): DraftRow => {
    const suggestedDays = getSuggestedShelfLifeDays(
      m.groceryName,
      m.category,
      m.defaultStorageType,
      freshnessRules,
      masterItems
    );
    const qty = 10;
    const unitCost = m.defaultPrice || 0;
    return {
      tempId: `draft_${m.groceryId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      groceryId: m.groceryId,
      groceryName: m.groceryName,
      brand: m.brand || '',
      barcode: m.barcode || '',
      batchNumber: `B-${currentDate.replace(/-/g, '').slice(2)}-${Math.floor(100 + Math.random() * 900)}`,
      supplierName: m.defaultSupplier || '',
      category: m.category,
      purchasedQuantity: qty,
      quantity: qty,
      unit: m.unit,
      purchaseDate: currentDate,
      manufacturingDate: currentDate,
      expiryDate: addDaysToDate(currentDate, suggestedDays),
      expirySource: 'manufacturer',
      storageLocation: m.defaultStorageType,
      unitPrice: unitCost,
      price: Number((unitCost * qty).toFixed(2)),
      sellingPrice: m.sellingPrice ?? Math.round(unitCost * 1.15),
      lowStockThreshold: m.lowStockThreshold,
      excessStockThreshold: m.excessStockThreshold,
      suggestedDays,
      notes: ''
    };
  };

  useEffect(() => {
    if (preselectedMasterIds && preselectedMasterIds.length > 0) {
      const preRows = masterItems
        .filter(m => preselectedMasterIds.includes(m.groceryId))
        .map(buildRowFromMaster);
      if (preRows.length > 0) {
        setRows(prev => [...preRows, ...prev]);
      }
      if (onClearPreselected) onClearPreselected();
    }
  }, [preselectedMasterIds]);

  const addBlankRow = () => {
    const defaultDays = 90;
    setRows(prev => [
      ...prev,
      {
        tempId: `draft_new_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        groceryName: '',
        brand: '',
        barcode: '',
        batchNumber: `B-${currentDate.replace(/-/g, '').slice(2)}-${Math.floor(100 + Math.random() * 900)}`,
        supplierName: '',
        category: 'Dairy & Milk Products',
        purchasedQuantity: 10,
        quantity: 10,
        unit: 'Packets',
        purchaseDate: currentDate,
        manufacturingDate: currentDate,
        expiryDate: addDaysToDate(currentDate, defaultDays),
        expirySource: 'manufacturer',
        storageLocation: 'Warehouse / Dry Storage',
        unitPrice: 50,
        price: 500,
        sellingPrice: 60,
        lowStockThreshold: 5,
        excessStockThreshold: 50,
        suggestedDays: defaultDays,
        notes: ''
      }
    ]);
  };

  const toggleMasterSelection = (m: GroceryMasterItem) => {
    const existing = rows.find(r => r.groceryId === m.groceryId);
    if (existing) {
      setRows(prev => prev.filter(r => r.groceryId !== m.groceryId));
    } else {
      setRows(prev => [...prev, buildRowFromMaster(m)]);
    }
  };

  const updateRow = (tempId: string, patch: Partial<DraftRow>) => {
    setRows(prev =>
      prev.map(row => {
        if (row.tempId !== tempId) return row;
        const next = { ...row, ...patch };

        // Auto-recompute total cost when unitPrice or quantity changes (unless total price edited directly)
        if (patch.unitPrice !== undefined || patch.quantity !== undefined) {
          const qty = Number(next.quantity) || 0;
          const unitCost = Number(next.unitPrice) || 0;
          if (patch.price === undefined && unitCost >= 0) {
            next.price = Number((qty * unitCost).toFixed(2));
          }
          if (patch.quantity !== undefined && patch.purchasedQuantity === undefined) {
            next.purchasedQuantity = qty;
          }
        }

        if (
          (patch.storageLocation !== undefined ||
            patch.category !== undefined ||
            patch.purchaseDate !== undefined ||
            patch.groceryName !== undefined) &&
          next.expirySource === 'estimated'
        ) {
          const days = getSuggestedShelfLifeDays(
            next.groceryName,
            next.category,
            next.storageLocation,
            freshnessRules,
            masterItems
          );
          next.suggestedDays = days;
          next.expiryDate = addDaysToDate(next.purchaseDate, days);
        }
        return next;
      })
    );
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rows.length === 0) return;
    setSubmitting(true);
    setStatusMessage(null);
    try {
      await onSubmitPurchases(rows);
      setRows([]);
      setStatusMessage('Packaged product batches added to inventory and Purchase & Supplier History.');
    } catch (err: any) {
      setStatusMessage(err?.message || 'Could not save packaged product batch.');
    } finally {
      setSubmitting(false);
    }
  };

  const visibleMasters = masterItems.filter(m =>
    !quickFilter.trim() ||
    m.groceryName.toLowerCase().includes(quickFilter.trim().toLowerCase()) ||
    m.category.toLowerCase().includes(quickFilter.trim().toLowerCase()) ||
    (m.brand || '').toLowerCase().includes(quickFilter.trim().toLowerCase()) ||
    (m.barcode || '').toLowerCase().includes(quickFilter.trim().toLowerCase())
  );

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-emerald-100">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <PlusCircle className="w-5 h-5 text-emerald-700" />
            <span>Add Packaged Product</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Receive new packaged stock batches with barcode, batch/lot number, supplier, pricing, and printed expiry dates
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={addBlankRow}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-white hover:bg-emerald-50 border border-emerald-200 rounded-lg transition-colors cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Add Custom Packaged Product</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-900">
          <span className="font-medium">{statusMessage}</span>
          <button
            onClick={onNavigateToInventory}
            className="font-bold text-emerald-700 hover:underline cursor-pointer"
          >
            View Inventory →
          </button>
        </div>
      )}

      {/* Step 1: Select from Product Catalog */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              1. Quick Multi-Select from Packaged Product Catalog
            </h2>
            <p className="text-[11px] text-slate-500">
              Tap SKUs to prefill brand, barcode, supplier, unit, pricing, and stock thresholds
            </p>
          </div>
          <input
            type="text"
            value={quickFilter}
            onChange={e => setQuickFilter(e.target.value)}
            placeholder="Filter by product, brand, or barcode..."
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg w-full sm:w-64"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 max-h-52 overflow-y-auto pt-1">
          {visibleMasters.map(m => {
            const selected = rows.some(r => r.groceryId === m.groceryId);
            return (
              <button
                key={m.groceryId}
                type="button"
                onClick={() => toggleMasterSelection(m)}
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  selected
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-slate-50/70 hover:bg-emerald-50 text-slate-800 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold truncate">{m.groceryName}</span>
                  {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </div>
                <div className={`text-[10px] mt-0.5 truncate ${selected ? 'text-emerald-100' : 'text-slate-500'}`}>
                  {m.brand ? `${m.brand} · ` : ''}{m.unit} · {m.defaultStorageType}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Packaged Product Batch Form */}
      <form onSubmit={handleSaveAll} className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            2. Batch, Supplier, Pricing &amp; Expiry Details ({rows.length} selected)
          </h2>
          <span className="text-[11px] text-slate-500 flex items-center gap-1">
            <Info className="w-3.5 h-3.5 text-emerald-700" />
            <span>Printed manufacturer expiry dates ensure accurate shelf-life alerts.</span>
          </span>
        </div>

        {rows.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 space-y-2">
            <p>Select packaged SKUs above or click &quot;Add Custom Packaged Product&quot;.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {rows.map((row, idx) => (
              <div
                key={row.tempId}
                className="bg-white rounded-xl border border-slate-200 p-4 space-y-3.5 shadow-xs"
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <span className="text-xs font-bold text-emerald-800">
                    Packaged Batch #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRows(prev => prev.filter(r => r.tempId !== row.tempId))}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Remove batch"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Row 1: Identity */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Product Name *</label>
                    <input
                      type="text"
                      required
                      value={row.groceryName}
                      onChange={e => updateRow(row.tempId, { groceryName: e.target.value })}
                      placeholder="e.g. Amul Taaza Milk Packet (1L)"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Category</label>
                    <select
                      value={row.category}
                      onChange={e => updateRow(row.tempId, { category: e.target.value as FoodCategory })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    >
                      {PACKAGED_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Brand Name</label>
                    <input
                      type="text"
                      value={row.brand || ''}
                      onChange={e => updateRow(row.tempId, { brand: e.target.value })}
                      placeholder="e.g. Amul, Britannia, Maggi"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Barcode (if available)</label>
                    <input
                      type="text"
                      value={row.barcode || ''}
                      onChange={e => updateRow(row.tempId, { barcode: e.target.value })}
                      placeholder="EAN / UPC barcode"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                </div>

                {/* Row 2: Batch, Supplier, Quantities & Unit */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Batch / Lot Number</label>
                    <input
                      type="text"
                      value={row.batchNumber || ''}
                      onChange={e => updateRow(row.tempId, { batchNumber: e.target.value })}
                      placeholder="e.g. BATCH-209"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Supplier Name</label>
                    <input
                      type="text"
                      value={row.supplierName || ''}
                      onChange={e => updateRow(row.tempId, { supplierName: e.target.value })}
                      placeholder="Distributor / Vendor"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Purchase Qty *</label>
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      required
                      value={row.purchasedQuantity ?? row.quantity}
                      onChange={e => {
                        const pq = parseFloat(e.target.value) || 0;
                        updateRow(row.tempId, { purchasedQuantity: pq, quantity: pq });
                      }}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Available Qty *</label>
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      required
                      value={row.quantity}
                      onChange={e => updateRow(row.tempId, { quantity: parseFloat(e.target.value) || 0 })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Unit</label>
                    <select
                      value={row.unit}
                      onChange={e => updateRow(row.tempId, { unit: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    >
                      {PACKAGED_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 3: Dates & Expiry */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-2 border-t border-slate-100">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Purchase Date *</label>
                    <input
                      type="date"
                      required
                      value={row.purchaseDate}
                      onChange={e => updateRow(row.tempId, { purchaseDate: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Mfg. Date (optional)</label>
                    <input
                      type="date"
                      value={row.manufacturingDate || ''}
                      onChange={e => updateRow(row.tempId, { manufacturingDate: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Expiry Date *</label>
                    <div className="relative">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                      <input
                        type="date"
                        required
                        value={row.expiryDate}
                        onChange={e =>
                          updateRow(row.tempId, {
                            expiryDate: e.target.value,
                            expirySource: 'manufacturer'
                          })
                        }
                        className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Storage Location</label>
                    <select
                      value={row.storageLocation}
                      onChange={e => updateRow(row.tempId, { storageLocation: e.target.value as StorageLocation })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    >
                      {BUSINESS_STORAGE_LOCATIONS.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 4: Pricing, Stock Alerts & Notes */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs pt-2 border-t border-slate-100">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Unit Cost ({currency})</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={row.unitPrice ?? 0}
                      onChange={e => updateRow(row.tempId, { unitPrice: parseFloat(e.target.value) || 0 })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Total Cost ({currency})</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={row.price}
                      onChange={e => updateRow(row.tempId, { price: parseFloat(e.target.value) || 0 })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Selling Price ({currency})</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={row.sellingPrice ?? ''}
                      onChange={e =>
                        updateRow(row.tempId, {
                          sellingPrice: e.target.value === '' ? undefined : parseFloat(e.target.value) || 0
                        })
                      }
                      placeholder="Optional"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Min Stock Alert</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={row.lowStockThreshold}
                      onChange={e =>
                        updateRow(row.tempId, { lowStockThreshold: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Additional Notes</label>
                    <input
                      type="text"
                      value={row.notes || ''}
                      onChange={e => updateRow(row.tempId, { notes: e.target.value })}
                      placeholder="Rack / Shelf / Promo note"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="text-[11px] flex items-center gap-1.5 text-slate-500">
                  {row.expirySource === 'manufacturer' ? (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Manufacturer printed expiry date tracking active.</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                      <span>Estimated shelf life (~{row.suggestedDays} days in {row.storageLocation}).</span>
                    </>
                  )}
                </div>
              </div>
            ))}

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Saving Packaged Batches...' : `Receive ${rows.length} Packaged Product Batch(es)`}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
};
