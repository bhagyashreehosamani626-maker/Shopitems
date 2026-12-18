import React, { useState } from 'react';
import {
  ClipboardList,
  Plus,
  Search,
  CheckSquare,
  Square,
  Edit2,
  Trash2,
  ArrowRight,
  X
} from 'lucide-react';
import {
  BUSINESS_STORAGE_LOCATIONS,
  FoodCategory,
  GroceryMasterItem,
  HouseholdMemberRole,
  PACKAGED_CATEGORIES,
  PACKAGED_UNITS,
  StorageLocation
} from '../types';
import { isOwnerOrManager } from '../utils/roles';

interface GroceryMasterListProps {
  masterItems: GroceryMasterItem[];
  currency: string;
  userRole?: HouseholdMemberRole;
  onSaveMasterItem: (input: {
    groceryId?: string;
    groceryName: string;
    category: FoodCategory;
    brand?: string;
    barcode?: string;
    defaultSupplier?: string;
    unit: string;
    defaultStorageType: StorageLocation;
    defaultShelfLifeDays: number;
    lowStockThreshold: number;
    excessStockThreshold?: number;
    defaultPrice: number;
    sellingPrice?: number;
  }) => Promise<GroceryMasterItem>;
  onDeleteMasterItem: (groceryId: string) => Promise<void>;
  onProceedToPurchase: (selectedMasterIds: string[]) => void;
}

export const GroceryMasterList: React.FC<GroceryMasterListProps> = ({
  masterItems,
  currency,
  userRole,
  onSaveMasterItem,
  onDeleteMasterItem,
  onProceedToPurchase
}) => {
  const canEdit = isOwnerOrManager(userRole);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<GroceryMasterItem | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    groceryName: '',
    brand: '',
    barcode: '',
    defaultSupplier: '',
    category: 'Dairy & Milk Products' as FoodCategory,
    unit: 'Packets',
    defaultStorageType: 'Warehouse / Dry Storage' as StorageLocation,
    defaultShelfLifeDays: 90,
    lowStockThreshold: 5,
    excessStockThreshold: 50,
    defaultPrice: 50,
    sellingPrice: 60
  });

  const filtered = masterItems
    .filter(item => {
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        item.groceryName.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.brand || '').toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q) ||
        (item.defaultSupplier || '').toLowerCase().includes(q);
      const matchCat = categoryFilter === 'all' || item.category === categoryFilter;
      return matchSearch && matchCat;
    })
    .sort((a, b) => a.groceryName.localeCompare(b.groceryName));

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const openCreateModal = () => {
    if (!canEdit) return;
    setEditing(null);
    setErrorMsg(null);
    setForm({
      groceryName: '',
      brand: '',
      barcode: '',
      defaultSupplier: '',
      category: 'Dairy & Milk Products',
      unit: 'Packets',
      defaultStorageType: 'Warehouse / Dry Storage',
      defaultShelfLifeDays: 90,
      lowStockThreshold: 5,
      excessStockThreshold: 50,
      defaultPrice: 50,
      sellingPrice: 60
    });
    setModalOpen(true);
  };

  const openEditModal = (item: GroceryMasterItem) => {
    if (!canEdit) return;
    setEditing(item);
    setErrorMsg(null);
    setForm({
      groceryName: item.groceryName,
      brand: item.brand || '',
      barcode: item.barcode || '',
      defaultSupplier: item.defaultSupplier || '',
      category: item.category,
      unit: item.unit,
      defaultStorageType: item.defaultStorageType,
      defaultShelfLifeDays: item.defaultShelfLifeDays,
      lowStockThreshold: item.lowStockThreshold,
      excessStockThreshold: item.excessStockThreshold || Math.max(item.lowStockThreshold * 5, 40),
      defaultPrice: item.defaultPrice,
      sellingPrice: item.sellingPrice || Math.round(item.defaultPrice * 1.15)
    });
    setModalOpen(true);
  };

  const handleSubmitMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg(null);
    const clean = form.groceryName.trim();
    if (!clean) {
      setErrorMsg('Product name is required.');
      return;
    }

    const dup = masterItems.find(
      m => m.normalizedName === clean.toLowerCase() && (!editing || m.groceryId !== editing.groceryId)
    );
    if (dup) {
      setErrorMsg(`"${dup.groceryName}" already exists in the Product Catalog.`);
      return;
    }

    await onSaveMasterItem({
      groceryId: editing?.groceryId,
      groceryName: clean,
      category: form.category,
      brand: form.brand.trim() || undefined,
      barcode: form.barcode.trim() || undefined,
      defaultSupplier: form.defaultSupplier.trim() || undefined,
      unit: form.unit,
      defaultStorageType: form.defaultStorageType,
      defaultShelfLifeDays: form.defaultShelfLifeDays,
      lowStockThreshold: form.lowStockThreshold,
      excessStockThreshold: form.excessStockThreshold,
      defaultPrice: form.defaultPrice,
      sellingPrice: form.sellingPrice
    });
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-emerald-100">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-emerald-700" />
            <span>Packaged Product Catalog</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Standard SKUs, brands, barcodes, suppliers, pricing, and stock thresholds
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && (
            <button
              onClick={() => onProceedToPurchase(selectedIds)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-[#ffd200] hover:bg-[#ffc400] rounded-lg transition-colors cursor-pointer shadow-xs"
            >
              <span>Receive {selectedIds.length} Selected Product(s)</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {canEdit && (
            <button
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Catalog SKU</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filter */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by product name, brand, barcode, or supplier..."
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Categories</option>
            {PACKAGED_CATEGORIES.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          {selectedIds.length > 0 && (
            <button
              onClick={() => setSelectedIds([])}
              className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 cursor-pointer"
            >
              Clear ({selectedIds.length})
            </button>
          )}
        </div>
      </div>

      {/* Catalog Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-50/70 text-emerald-900 font-semibold border-b border-emerald-100">
              <tr>
                <th className="py-2.5 px-3 w-10">Select</th>
                <th className="py-2.5 px-3">Product &amp; Brand</th>
                <th className="py-2.5 px-3">Barcode</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Supplier</th>
                <th className="py-2.5 px-3">Storage &amp; Shelf</th>
                <th className="py-2.5 px-3">Stock Limits</th>
                <th className="py-2.5 px-3">Cost / Sell</th>
                {canEdit && <th className="py-2.5 px-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 9 : 8} className="py-8 text-center text-slate-400">
                    No matching packaged product SKUs found.
                  </td>
                </tr>
              ) : (
                filtered.map(item => {
                  const checked = selectedIds.includes(item.groceryId);
                  return (
                    <tr
                      key={item.groceryId}
                      className={`transition-colors ${checked ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}`}
                    >
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => toggleSelect(item.groceryId)}
                          className="text-emerald-700 cursor-pointer"
                          aria-label={`Select ${item.groceryName}`}
                        >
                          {checked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                        </button>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{item.groceryName}</div>
                        {item.brand && <div className="text-[11px] text-slate-500">{item.brand}</div>}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                        {item.barcode || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{item.category}</td>
                      <td className="py-2.5 px-3 text-slate-600">{item.defaultSupplier || '—'}</td>
                      <td className="py-2.5 px-3 text-slate-600">
                        <div>{item.defaultStorageType}</div>
                        <div className="text-[11px] text-emerald-700 tabular-nums">{item.defaultShelfLifeDays}d default</div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-600">
                        Min {item.lowStockThreshold} {item.unit}
                        {item.excessStockThreshold ? (
                          <span className="block text-[10px] text-slate-400">
                            Max {item.excessStockThreshold} {item.unit}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-700">
                        <div>{currency}{item.defaultPrice}</div>
                        {item.sellingPrice !== undefined && (
                          <div className="text-[10px] text-emerald-700">Sell: {currency}{item.sellingPrice}</div>
                        )}
                      </td>
                      {canEdit && (
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => openEditModal(item)}
                              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                              title="Edit SKU"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onDeleteMasterItem(item.groceryId)}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Delete SKU"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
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

      {/* Create / Edit Modal */}
      {modalOpen && canEdit && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-5 border border-slate-200 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 text-sm">
                {editing ? 'Edit Packaged Product SKU' : 'Add Packaged Product SKU'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {errorMsg && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmitMaster} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={form.groceryName}
                    onChange={e => setForm({ ...form, groceryName: e.target.value })}
                    placeholder="e.g. Amul Taaza Toned Milk Packet (1L)"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Brand Name</label>
                  <input
                    type="text"
                    value={form.brand}
                    onChange={e => setForm({ ...form, brand: e.target.value })}
                    placeholder="e.g. Amul, Britannia, Nestle"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Barcode / EAN</label>
                  <input
                    type="text"
                    value={form.barcode}
                    onChange={e => setForm({ ...form, barcode: e.target.value })}
                    placeholder="e.g. 8901262010016"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Default Supplier</label>
                  <input
                    type="text"
                    value={form.defaultSupplier}
                    onChange={e => setForm({ ...form, defaultSupplier: e.target.value })}
                    placeholder="e.g. Metro Wholesale Distributors"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={form.category}
                    onChange={e => setForm({ ...form, category: e.target.value as FoodCategory })}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {PACKAGED_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Unit</label>
                  <select
                    value={form.unit}
                    onChange={e => setForm({ ...form, unit: e.target.value })}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {PACKAGED_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Default Storage Location</label>
                  <select
                    value={form.defaultStorageType}
                    onChange={e => setForm({ ...form, defaultStorageType: e.target.value as StorageLocation })}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {BUSINESS_STORAGE_LOCATIONS.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Est. Shelf Life (Days)</label>
                  <input
                    type="number"
                    min="1"
                    max="3650"
                    value={form.defaultShelfLifeDays}
                    onChange={e => setForm({ ...form, defaultShelfLifeDays: parseInt(e.target.value) || 1 })}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Min Alert Qty</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.lowStockThreshold}
                    onChange={e => setForm({ ...form, lowStockThreshold: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Excess Qty</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={form.excessStockThreshold}
                    onChange={e => setForm({ ...form, excessStockThreshold: parseFloat(e.target.value) || 50 })}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Purchase ({currency})</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.defaultPrice}
                    onChange={e => setForm({ ...form, defaultPrice: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Selling ({currency})</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.sellingPrice}
                    onChange={e => setForm({ ...form, sellingPrice: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg cursor-pointer"
                >
                  {editing ? 'Update Catalog SKU' : 'Save Catalog SKU'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
