import React, { useState } from 'react';
import {
  ShoppingCart,
  Plus,
  Check,
  AlertTriangle,
  Trash2,
  PackagePlus
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  ShoppingItem,
  FoodCategory,
  FoodItem,
  PACKAGED_CATEGORIES,
  PACKAGED_UNITS
} from '../types';
import { formatCurrency } from '../utils/expiryCalculator';

interface ShoppingListProps {
  shoppingItems: ShoppingItem[];
  foodItems: FoodItem[];
  onAddItem: (item: Omit<ShoppingItem, 'id' | 'status' | 'addedDate'>) => void;
  onToggleItem: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onMoveToInventory: (item: ShoppingItem) => void;
  onCheckDuplicate: (name: string) => FoodItem[];
}

const QUICK_PACKAGED_STAPLES: Array<{
  name: string;
  brand: string;
  supplier: string;
  category: FoodCategory;
  unit: string;
  price: number;
}> = [
  {
    name: 'Amul Taaza Toned Milk Packet (1L)',
    brand: 'Amul',
    supplier: 'GCMMF Dairy Distributor',
    category: 'Dairy & Milk Products',
    unit: 'Packets',
    price: 54
  },
  {
    name: 'Fresh Curd Pouch (400g)',
    brand: 'Nandini',
    supplier: 'State Dairy Depot',
    category: 'Dairy & Milk Products',
    unit: 'Packets',
    price: 30
  },
  {
    name: 'Royal Basmati Rice Bag (5kg)',
    brand: 'India Gate',
    supplier: 'Metro Cash & Carry',
    category: 'Rice, Flour & Pulses',
    unit: 'Bags',
    price: 540
  },
  {
    name: 'Chakki Fresh Atta Flour Packet (5kg)',
    brand: 'Aashirvaad',
    supplier: 'ITC Wholesale',
    category: 'Rice, Flour & Pulses',
    unit: 'Packets',
    price: 265
  },
  {
    name: 'Refined Sunflower Cooking Oil Bottle (1L)',
    brand: 'Sunpure',
    supplier: 'Metro Cash & Carry',
    category: 'Edible Oils & Ghee',
    unit: 'Bottles',
    price: 155
  },
  {
    name: 'Britannia Good Day Biscuit Pack',
    brand: 'Britannia',
    supplier: 'Britannia Agency',
    category: 'Biscuits & Chocolates',
    unit: 'Packets',
    price: 35
  }
];

export const ShoppingList: React.FC<ShoppingListProps> = ({
  shoppingItems,
  foodItems,
  onAddItem,
  onToggleItem,
  onDeleteItem,
  onMoveToInventory,
  onCheckDuplicate
}) => {
  const [itemName, setItemName] = useState('');
  const [brand, setBrand] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [category, setCategory] = useState<FoodCategory>('Dairy & Milk Products');
  const [quantity, setQuantity] = useState<number>(10);
  const [unit, setUnit] = useState('Packets');
  const [priority, setPriority] = useState<'High' | 'Medium' | 'Low'>('Medium');
  const [estimatedPrice, setEstimatedPrice] = useState<number>(50);

  const duplicateMatches = onCheckDuplicate(itemName);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) return;

    onAddItem({
      userId: '',
      itemName: itemName.trim(),
      brand: brand.trim() || undefined,
      supplierName: supplierName.trim() || undefined,
      category,
      quantity,
      unit,
      priority,
      estimatedPrice
    });

    setItemName('');
    setBrand('');
    setSupplierName('');
    setQuantity(10);
  };

  const pendingItems = shoppingItems.filter(i => i.status === 'pending');
  const purchasedItems = shoppingItems.filter(i => i.status === 'purchased');

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-teal-700 via-emerald-700 to-cyan-700 p-5 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight flex items-center gap-2">
            <ShoppingCart className="w-6 h-6 text-[#ffd200]" />
            <span>Procurement &amp; Reorder List</span>
          </h2>
          <p className="text-xs sm:text-sm text-emerald-50/90 mt-0.5">
            Plan packaged restock orders with live duplicate stock checks to avoid over-ordering slow-moving batches.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-bold bg-[#ffd200] text-slate-950 px-3.5 py-1.5 rounded-xl shadow-xs tabular-nums">
            {pendingItems.length} To Order · {purchasedItems.length} Received
          </span>
        </div>
      </div>

      {/* Add Procurement Item Form */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs space-y-4">
        <h3 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
          <Plus className="w-4 h-4 text-emerald-600" />
          <span>Add Packaged Product to Reorder List</span>
        </h3>

        <form onSubmit={handleAdd} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label className="block text-xs font-bold text-slate-700">
                Packaged Product Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Amul Taaza Milk Packet, Basmati Rice Bag, Masala Packet..."
                value={itemName}
                onChange={e => setItemName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value as FoodCategory)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden bg-white"
              >
                {PACKAGED_CATEGORIES.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Priority
              </label>
              <select
                value={priority}
                onChange={e => setPriority(e.target.value as 'High' | 'Medium' | 'Low')}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden bg-white"
              >
                <option value="High">High Priority</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Brand (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Amul, Britannia"
                value={brand}
                onChange={e => setBrand(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Supplier (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Metro Wholesale"
                value={supplierName}
                onChange={e => setSupplierName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Quantity Needed
              </label>
              <input
                type="number"
                min="0.1"
                step="any"
                value={quantity}
                onChange={e => setQuantity(parseFloat(e.target.value) || 1)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Unit
              </label>
              <select
                value={unit}
                onChange={e => setUnit(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden bg-white"
              >
                {PACKAGED_UNITS.map(u => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Est. Total Cost (₹)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={estimatedPrice}
                onChange={e => setEstimatedPrice(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden tabular-nums"
              />
            </div>
          </div>

          {duplicateMatches.length > 0 && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 space-y-1">
                <p className="font-bold text-amber-800">
                  Duplicate Stock Check Alert
                </p>
                <p>
                  Active batches matching this packaged product already exist in your business inventory:
                </p>
                <div className="space-y-1 font-medium">
                  {duplicateMatches.map(m => (
                    <div
                      key={m.id}
                      className="bg-amber-100/80 px-2.5 py-1 rounded inline-block mr-2 text-amber-950 font-semibold tabular-nums"
                    >
                      {m.name}: <strong>{m.quantity} {m.unit}</strong> in <em>{m.storageLocation}</em> (Exp {m.expiryDate})
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-amber-700 pt-1">
                  Review existing shelf and warehouse batches before placing a duplicate supplier order.
                </p>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="submit"
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md shadow-emerald-600/20 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>Add to Reorder List</span>
            </button>
          </div>
        </form>

        {/* Quick Add Packaged Staples */}
        <div className="pt-3 border-t border-slate-100">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
            Quick Add Fast-Moving Packaged SKUs:
          </span>
          <div className="flex flex-wrap gap-2">
            {QUICK_PACKAGED_STAPLES.map(s => {
              const inStock = foodItems.some(
                f =>
                  f.status === 'active' &&
                  f.quantity > 0 &&
                  f.name.toLowerCase().includes(s.name.split('(')[0].trim().toLowerCase())
              );

              return (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => {
                    setItemName(s.name);
                    setBrand(s.brand);
                    setSupplierName(s.supplier);
                    setCategory(s.category);
                    setUnit(s.unit);
                    setEstimatedPrice(s.price * quantity);
                  }}
                  className={`text-xs px-2.5 py-1 rounded-lg border font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                    inStock
                      ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{s.name}</span>
                  {inStock && (
                    <span className="text-[10px] bg-amber-200 text-amber-900 px-1 rounded font-bold">
                      In Stock
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Procurement Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="font-extrabold text-slate-900 text-base">
              Pending Reorders ({pendingItems.length})
            </h3>
            <span className="text-xs text-slate-600 font-semibold tabular-nums">
              Est. Order: {formatCurrency(pendingItems.reduce((acc, curr) => acc + (curr.estimatedPrice || 0), 0))}
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {pendingItems.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                No packaged product reorders pending.
              </div>
            ) : (
              pendingItems.map(item => (
                <div
                  key={item.id}
                  className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => onToggleItem(item.id)}
                      className="w-5 h-5 rounded-md border border-slate-300 hover:border-emerald-500 flex items-center justify-center transition-colors cursor-pointer"
                      title="Mark order as received"
                    >
                      {item.status === 'purchased' && (
                        <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[3]" />
                      )}
                    </button>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-sm">
                          {item.itemName}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                            item.priority === 'High'
                              ? 'bg-rose-100 text-rose-700'
                              : item.priority === 'Medium'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {item.priority}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {item.quantity} {item.unit} · {item.category}
                        {item.brand ? ` · ${item.brand}` : ''}
                        {item.supplierName ? ` · Supplier: ${item.supplierName}` : ''}
                        {' '}· Est. {formatCurrency(item.estimatedPrice || 0)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => onToggleItem(item.id)}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Received
                    </button>
                    <button
                      onClick={() => onDeleteItem(item.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Delete reorder item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-emerald-200 shadow-xs overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-emerald-100 bg-emerald-50/60 flex items-center justify-between">
            <h3 className="font-extrabold text-emerald-950 text-base flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 stroke-[3]" />
              <span>Received Stock ({purchasedItems.length})</span>
            </h3>
            <span className="text-xs text-emerald-700 font-semibold">
              Ready to move to business stock
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {purchasedItems.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                Mark incoming supplier deliveries as Received, then add them directly to your business inventory in 1 click.
              </div>
            ) : (
              purchasedItems.map(item => (
                <div
                  key={item.id}
                  className="p-4 flex items-center justify-between gap-3 bg-emerald-50/20 hover:bg-emerald-50/40 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => onToggleItem(item.id)}
                      className="w-5 h-5 rounded-md bg-emerald-600 text-white flex items-center justify-center shadow-xs cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </button>
                    <div>
                      <span className="font-bold text-slate-900 line-through opacity-70 text-sm">
                        {item.itemName}
                      </span>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {item.quantity} {item.unit}
                        {item.supplierName ? ` · ${item.supplierName}` : ''} · {formatCurrency(item.estimatedPrice || 0)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        onMoveToInventory(item);
                        try {
                          confetti({ particleCount: 35, spread: 50, origin: { y: 0.8 } });
                        } catch {}
                      }}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1 shadow-xs cursor-pointer"
                      title="Add directly to active business inventory"
                    >
                      <PackagePlus className="w-3.5 h-3.5" />
                      <span>+ Stock</span>
                    </button>
                    <button
                      onClick={() => onDeleteItem(item.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
