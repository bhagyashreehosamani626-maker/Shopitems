import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Boxes,
  Plus,
  Search,
  Edit2,
  Trash2,
  AlertOctagon,
  LayoutGrid,
  List,
  Mic,
  Volume2,
  MoreHorizontal,
  X
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  FoodItem,
  FoodCategory,
  HouseholdMemberRole,
  PACKAGED_CATEGORIES,
  PACKAGED_UNITS,
  BUSINESS_STORAGE_LOCATIONS,
  BUSINESS_WASTE_REASONS,
  StorageLocation,
  WasteReason
} from '../types';
import {
  calculateDaysRemaining,
  getDaysRemainingLabel,
  formatDate,
  formatCurrency
} from '../utils/expiryCalculator';
import { SHELF_LIFE_ESTIMATES } from '../data/mockData';
import { isOwnerOrManager } from '../utils/roles';

interface InventoryManagerProps {
  foodItems: FoodItem[];
  currentDate: string;
  currency?: string;
  userRole?: HouseholdMemberRole;
  onAddItem: (item: Omit<FoodItem, 'id' | 'status'>) => void;
  onUpdateItem: (item: FoodItem) => void;
  onDeleteItem: (id: string) => void;
  onConsumeItem: (id: string, qty: number) => void;
  onWasteItem: (item: FoodItem, qty: number, reason: WasteReason, notes?: string) => void;
  isAddModalOpenInitially?: boolean;
  onCloseAddModalInitial?: () => void;
  onClearAllInventory?: () => void;
  onLoadSampleData?: () => void;
  onOpenVoiceAssistant?: () => void;
  initialFoodName?: string;
  initialSearchQuery?: string;
}

export const InventoryManager: React.FC<InventoryManagerProps> = ({
  foodItems,
  currentDate,
  currency = '₹',
  userRole,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onConsumeItem,
  onWasteItem,
  isAddModalOpenInitially,
  onCloseAddModalInitial,
  onClearAllInventory,
  onLoadSampleData,
  onOpenVoiceAssistant,
  initialFoodName,
  initialSearchQuery
}) => {
  const canManageCatalog = userRole ? isOwnerOrManager(userRole) : true;

  // Filters & search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedStorage, setSelectedStorage] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [sortBy, setSortBy] = useState<
    'expiry_asc' | 'expiry_desc' | 'name' | 'price' | 'quantity'
  >('expiry_asc');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(isAddModalOpenInitially || false);
  const [isClearAllModalOpen, setIsClearAllModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<FoodItem | null>(null);
  const [consumingItem, setConsumingItem] = useState<FoodItem | null>(null);
  const [consumeQty, setConsumeQty] = useState<number>(1);
  const [wastingItem, setWastingItem] = useState<FoodItem | null>(null);
  const [wasteQty, setWasteQty] = useState<number>(1);
  const [wasteReason, setWasteReason] = useState<WasteReason>('Expired Stock');
  const [wasteNotes, setWasteNotes] = useState<string>('');
  const [itemToDelete, setItemToDelete] = useState<FoodItem | null>(null);

  // Speech-to-text dictation state
  const [activeDictationField, setActiveDictationField] = useState<'name' | 'search' | null>(null);
  const speechRecognitionRef = useRef<any>(null);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    category: 'Dairy & Milk Products' as FoodCategory,
    brand: '',
    barcode: '',
    batchNumber: '',
    supplierName: '',
    purchasedQuantity: 10,
    quantity: 10,
    unit: 'Packets',
    purchaseDate: currentDate,
    manufacturingDate: '',
    expiryDate: '',
    unitPrice: 35,
    price: 350,
    sellingPrice: 40,
    storageLocation: 'Refrigerator' as StorageLocation,
    lowStockThreshold: 5,
    excessStockThreshold: 40,
    notes: ''
  });

  const handleOpenAdd = () => {
    const d = new Date(currentDate);
    d.setDate(d.getDate() + 30);
    const exp = d.toISOString().split('T')[0];

    setFormData({
      name: '',
      category: 'Dairy & Milk Products',
      brand: '',
      barcode: '',
      batchNumber: `LOT-${currentDate.replace(/-/g, '').slice(-4)}-01`,
      supplierName: '',
      purchasedQuantity: 10,
      quantity: 10,
      unit: 'Packets',
      purchaseDate: currentDate,
      manufacturingDate: '',
      expiryDate: exp,
      unitPrice: 35,
      price: 350,
      sellingPrice: 40,
      storageLocation: 'Warehouse / Dry Storage',
      lowStockThreshold: 5,
      excessStockThreshold: 40,
      notes: ''
    });
    setEditingItem(null);
    setIsAddModalOpen(true);
  };

  const handleOpenEdit = (item: FoodItem) => {
    const qty = Number(item.quantity) || 1;
    const uPrice =
      item.unitPrice !== undefined
        ? Number(item.unitPrice)
        : qty > 0
        ? Number(((item.price || 0) / qty).toFixed(2))
        : 0;
    setEditingItem(item);
    setFormData({
      name: item.name,
      category: item.category,
      brand: item.brand || '',
      barcode: item.barcode || '',
      batchNumber: item.batchNumber || '',
      supplierName: item.supplierName || '',
      purchasedQuantity: item.purchasedQuantity ?? item.quantity,
      quantity: item.quantity,
      unit: item.unit,
      purchaseDate: item.purchaseDate,
      manufacturingDate: item.manufacturingDate || '',
      expiryDate: item.expiryDate,
      unitPrice: uPrice,
      price: item.price,
      sellingPrice: item.sellingPrice ?? Math.round(uPrice * 1.15),
      storageLocation: item.storageLocation,
      lowStockThreshold: item.lowStockThreshold ?? 5,
      excessStockThreshold: item.excessStockThreshold ?? 40,
      notes: item.notes || ''
    });
    setIsAddModalOpen(true);
  };

  const handleNameChange = (nameVal: string) => {
    if (editingItem) {
      setFormData(prev => ({
        ...prev,
        name: nameVal
      }));
      return;
    }

    let newStorage = formData.storageLocation;
    let newCategory = formData.category;
    let newExpiry = formData.expiryDate;

    for (const [key, info] of Object.entries(SHELF_LIFE_ESTIMATES)) {
      if (nameVal.toLowerCase().includes(key.toLowerCase())) {
        const d = new Date(formData.purchaseDate || currentDate);
        d.setDate(d.getDate() + info.days);
        newExpiry = d.toISOString().split('T')[0];
        newStorage = info.storage as StorageLocation;
        newCategory = info.category;
        break;
      }
    }

    setFormData(prev => ({
      ...prev,
      name: nameVal,
      category: newCategory,
      storageLocation: newStorage,
      expiryDate: newExpiry
    }));
  };

  // Live Speech Recognition for Dictation
  const stopDictation = () => {
    setActiveDictationField(null);
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.stop();
      } catch {
        // ignore stop failure
      }
      speechRecognitionRef.current = null;
    }
  };

  const startDictation = (field: 'name' | 'search') => {
    if (activeDictationField === field) {
      stopDictation();
      return;
    }

    stopDictation();

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      let savedLang = 'en-IN';
      try {
        const stored = localStorage.getItem('freshtrack_voice_lang_v1');
        if (stored === 'en-IN' || stored === 'kn-IN' || stored === 'hi-IN') {
          savedLang = stored;
        }
      } catch {
        // ignore storage error
      }
      recognition.lang = savedLang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 3;

      setActiveDictationField(field);

      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        const text = transcript.trim();
        if (text) {
          if (field === 'name') {
            handleNameChange(text);
          } else if (field === 'search') {
            setSearchQuery(text);
          }
        }
      };

      recognition.onerror = () => stopDictation();
      recognition.onend = () => stopDictation();

      speechRecognitionRef.current = recognition;
      recognition.start();
    } catch {
      stopDictation();
    }
  };

  useEffect(() => {
    if (initialFoodName) {
      handleOpenAdd();
      handleNameChange(initialFoodName);
    }
  }, [initialFoodName]);

  useEffect(() => {
    if (initialSearchQuery) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery]);

  const speakFoodItemDetails = (item: FoodItem) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const days = calculateDaysRemaining(item.expiryDate, currentDate);
      let statusStr = '';
      if (days < 0) statusStr = `expired ${Math.abs(days)} days ago`;
      else if (days === 0) statusStr = 'expires today';
      else if (days === 1) statusStr = 'expires tomorrow';
      else statusStr = `expires in ${days} days`;

      const batchText = item.batchNumber ? `Batch ${item.batchNumber}. ` : '';
      const text = `${item.name}. ${item.quantity} ${item.unit}. ${batchText}Stored in ${item.storageLocation}. ${statusStr}.`;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-IN';
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    } catch {
      // ignore synthesis failure
    }
  };

  // Active items calculation
  const activeItems = useMemo(() => {
    return foodItems
      .filter(i => i.status === 'active' && i.quantity > 0)
      .map(item => {
        const daysRemaining = calculateDaysRemaining(item.expiryDate, currentDate);
        const minThreshold = item.lowStockThreshold ?? 5;
        const maxThreshold = item.excessStockThreshold ?? 40;
        return {
          ...item,
          daysRemaining,
          isLowStock: item.quantity <= minThreshold,
          isExcessStock: item.quantity > maxThreshold
        };
      });
  }, [foodItems, currentDate]);

  // Filtered and sorted items
  const processedItems = useMemo(() => {
    let result = [...activeItems];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        i =>
          i.name.toLowerCase().includes(q) ||
          i.category.toLowerCase().includes(q) ||
          (i.brand && i.brand.toLowerCase().includes(q)) ||
          (i.barcode && i.barcode.toLowerCase().includes(q)) ||
          (i.batchNumber && i.batchNumber.toLowerCase().includes(q)) ||
          (i.supplierName && i.supplierName.toLowerCase().includes(q))
      );
    }

    if (selectedCategory !== 'all') {
      result = result.filter(i => i.category === selectedCategory);
    }

    if (selectedStorage !== 'all') {
      result = result.filter(i => i.storageLocation === selectedStorage);
    }

    if (selectedStatus === 'safe') {
      result = result.filter(i => i.daysRemaining > 30);
    } else if (selectedStatus === 'expiring_soon') {
      result = result.filter(i => i.daysRemaining >= 0 && i.daysRemaining <= 30);
    } else if (selectedStatus === 'expired') {
      result = result.filter(i => i.daysRemaining < 0);
    } else if (selectedStatus === 'low_stock') {
      result = result.filter(i => i.isLowStock);
    } else if (selectedStatus === 'excess_stock') {
      result = result.filter(i => i.isExcessStock);
    }

    result.sort((a, b) => {
      if (sortBy === 'expiry_asc') return a.daysRemaining - b.daysRemaining;
      if (sortBy === 'expiry_desc') return b.daysRemaining - a.daysRemaining;
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'price') return (b.price || 0) - (a.price || 0);
      if (sortBy === 'quantity') return b.quantity - a.quantity;
      return 0;
    });

    return result;
  }, [activeItems, searchQuery, selectedCategory, selectedStorage, selectedStatus, sortBy]);

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    const payload = {
      name: formData.name.trim(),
      category: formData.category,
      brand: formData.brand.trim() || undefined,
      barcode: formData.barcode.trim() || undefined,
      batchNumber: formData.batchNumber.trim() || undefined,
      supplierName: formData.supplierName.trim() || undefined,
      purchasedQuantity: Number(formData.purchasedQuantity) || formData.quantity,
      quantity: Number(formData.quantity) || 1,
      unit: formData.unit,
      purchaseDate: formData.purchaseDate || currentDate,
      manufacturingDate: formData.manufacturingDate || undefined,
      expiryDate: formData.expiryDate,
      unitPrice: Number(formData.unitPrice) || 0,
      price: Number(formData.price) || 0,
      sellingPrice: formData.sellingPrice > 0 ? Number(formData.sellingPrice) : undefined,
      storageLocation: formData.storageLocation,
      lowStockThreshold: Number(formData.lowStockThreshold) ?? 5,
      excessStockThreshold: Number(formData.excessStockThreshold) ?? 40,
      notes: formData.notes.trim() || undefined
    };

    if (editingItem) {
      onUpdateItem({
        ...editingItem,
        ...payload
      });
    } else {
      onAddItem({
        ...payload,
        userId: ''
      });
      try {
        confetti({ particleCount: 35, spread: 50, origin: { y: 0.8 } });
      } catch {
        // ignore confetti error
      }
    }

    stopDictation();
    setIsAddModalOpen(false);
    if (onCloseAddModalInitial) onCloseAddModalInitial();
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-r from-sky-600 via-teal-600 to-emerald-600 p-5 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
            Business Packaged Inventory
          </h1>
          <p className="text-xs sm:text-sm text-sky-50/90 mt-0.5 tabular-nums">
            {activeItems.length} active packaged product batches ·{' '}
            {activeItems.filter(i => i.isLowStock).length} low stock ·{' '}
            {activeItems.filter(i => i.daysRemaining < 0).length} expired
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onOpenVoiceAssistant && (
            <button
              onClick={onOpenVoiceAssistant}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl transition-colors cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5 text-[#ffd200]" />
              <span>Voice</span>
            </button>
          )}

          <button
            onClick={handleOpenAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-[#ffd200] hover:bg-amber-300 rounded-xl transition-colors cursor-pointer shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Packaged Product</span>
          </button>

          {/* Options Dropdown */}
          {(onLoadSampleData || (canManageCatalog && onClearAllInventory)) && (
            <div className="relative">
              <button
                onClick={() => setShowOptionsMenu(!showOptionsMenu)}
                className="p-2 text-white hover:bg-white/20 rounded-xl transition-colors cursor-pointer border border-white/25"
                title="Inventory options"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {showOptionsMenu && (
                <div className="absolute right-0 mt-1 w-48 bg-white border border-slate-200 rounded-xl shadow-lg z-20 py-1 text-xs">
                  {onLoadSampleData && (
                    <button
                      onClick={() => {
                        onLoadSampleData();
                        setShowOptionsMenu(false);
                      }}
                      className="w-full text-left px-3 py-2 text-slate-700 hover:bg-emerald-50 cursor-pointer"
                    >
                      Load Sample Packaged Stock
                    </button>
                  )}
                  {canManageCatalog && onClearAllInventory && (
                    <button
                      onClick={() => {
                        setIsClearAllModalOpen(true);
                        setShowOptionsMenu(false);
                      }}
                      className="w-full text-left px-3 py-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      Clear All Stock Batches
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Search and Filters Bar */}
      <div className="bg-white/95 p-3 rounded-2xl border border-sky-200/70 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          {/* Search Input with Speech Dictation */}
          <div className="relative flex-1 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={
                  activeDictationField === 'search'
                    ? 'Listening... Spoken words will type here'
                    : 'Search by product name, brand, barcode, batch #, or supplier...'
                }
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className={`w-full pl-9 pr-16 py-1.5 border rounded-lg text-xs focus:ring-1 focus:ring-emerald-500 focus:outline-hidden transition-colors ${
                  activeDictationField === 'search'
                    ? 'border-emerald-500 bg-emerald-50/30'
                    : 'border-slate-200 bg-slate-50/50'
                }`}
              />
              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="p-1 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startDictation('search')}
                  className={`p-1 rounded-md transition-colors cursor-pointer ${
                    activeDictationField === 'search'
                      ? 'text-rose-600 bg-rose-50'
                      : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                  }`}
                  title="Speak to search"
                >
                  <Mic className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Segmented Status Filter */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg text-xs font-medium overflow-x-auto">
            {[
              { id: 'all', label: `All (${activeItems.length})`, activeClass: 'text-slate-900' },
              { id: 'safe', label: 'Safe (>30d)', activeClass: 'text-emerald-700' },
              { id: 'expiring_soon', label: 'Expiring ≤30d', activeClass: 'text-amber-700' },
              { id: 'expired', label: 'Expired', activeClass: 'text-rose-700' },
              { id: 'low_stock', label: 'Low Stock', activeClass: 'text-orange-700' },
              { id: 'excess_stock', label: 'Excess Stock', activeClass: 'text-indigo-700' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setSelectedStatus(tab.id)}
                className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  selectedStatus === tab.id
                    ? `bg-white ${tab.activeClass} shadow-xs font-semibold`
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Secondary Filter Dropdowns & View Mode */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCategory}
              onChange={e => setSelectedCategory(e.target.value)}
              className="px-2.5 py-1 border border-slate-200 rounded-md bg-white text-slate-700 text-xs focus:outline-hidden"
            >
              <option value="all">All Packaged Categories</option>
              {PACKAGED_CATEGORIES.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={selectedStorage}
              onChange={e => setSelectedStorage(e.target.value)}
              className="px-2.5 py-1 border border-slate-200 rounded-md bg-white text-slate-700 text-xs focus:outline-hidden"
            >
              <option value="all">All Storage Locations</option>
              {BUSINESS_STORAGE_LOCATIONS.map(s => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as any)}
              className="px-2.5 py-1 border border-slate-200 rounded-md bg-white text-slate-700 text-xs focus:outline-hidden"
            >
              <option value="expiry_asc">Expiry (Earliest First / FEFO)</option>
              <option value="expiry_desc">Expiry (Latest First)</option>
              <option value="name">Product Name (A–Z)</option>
              <option value="price">Stock Value (Highest First)</option>
              <option value="quantity">Available Qty (Highest First)</option>
            </select>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-md">
            <button
              onClick={() => setViewMode('cards')}
              className={`p-1 rounded-md transition-colors cursor-pointer ${
                viewMode === 'cards' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'
              }`}
              title="Grid view"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`p-1 rounded-md transition-colors cursor-pointer ${
                viewMode === 'table' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'
              }`}
              title="Table view"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Product Batches View */}
      {processedItems.length === 0 ? (
        <div className="bg-white rounded-xl p-10 text-center border border-slate-200 max-w-md mx-auto my-6">
          <Boxes className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <h3 className="font-semibold text-slate-800 text-sm">
            {activeItems.length === 0 ? 'No packaged stock recorded yet' : 'No matching batches found'}
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            {activeItems.length === 0
              ? 'Add packaged product batches manually or load sample packaged inventory.'
              : 'Try clearing your search query, barcode, or status filter.'}
          </p>
          {activeItems.length === 0 && (
            <button
              onClick={handleOpenAdd}
              className="mt-4 px-3.5 py-1.5 bg-slate-900 text-white rounded-md text-xs font-medium hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Add First Packaged Product
            </button>
          )}
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {processedItems.map(item => {
            const label = getDaysRemainingLabel(item.daysRemaining);
            return (
              <div
                key={item.id}
                className="bg-white rounded-xl border border-slate-200 p-4 hover:border-slate-300 transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-slate-900 text-sm truncate">
                        {item.name}
                      </h3>
                      <p className="text-[11px] text-slate-500 truncate">
                        {[item.brand, item.batchNumber ? `Batch: ${item.batchNumber}` : null]
                          .filter(Boolean)
                          .join(' · ') || item.category}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[11px] shrink-0 tabular-nums ${label.badgeClass}`}
                    >
                      {label.text}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 mt-2.5 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900 tabular-nums">
                        {item.quantity} {item.unit}
                      </span>
                      {item.isLowStock && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                          Low Stock
                        </span>
                      )}
                      {item.isExcessStock && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                          Excess Stock
                        </span>
                      )}
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500">{item.storageLocation}</span>
                    </div>

                    <div className="text-[11px] text-slate-500">
                      <span>Exp: </span>
                      <span className="tabular-nums font-mono text-slate-700 font-medium">
                        {formatDate(item.expiryDate)}
                      </span>
                      {item.supplierName && <span> · {item.supplierName}</span>}
                    </div>

                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2">
                      <span>
                        Purchase Cost:{' '}
                        <strong className="text-slate-800 tabular-nums">
                          {formatCurrency(item.price, currency)}
                        </strong>
                      </span>
                      {item.sellingPrice ? (
                        <span>
                          · Sell:{' '}
                          <strong className="text-emerald-700 tabular-nums">
                            {formatCurrency(item.sellingPrice, currency)}/{item.unit}
                          </strong>
                        </span>
                      ) : null}
                      {item.barcode && (
                        <span className="font-mono text-slate-400">· SKU {item.barcode}</span>
                      )}
                    </div>
                  </div>

                  {item.notes && (
                    <p className="text-[11px] text-slate-500 italic mt-2 bg-slate-50 p-1.5 rounded">
                      &quot;{item.notes}&quot;
                    </p>
                  )}
                </div>

                {/* Card Action Row */}
                <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        setConsumingItem(item);
                        setConsumeQty(Math.min(1, item.quantity));
                      }}
                      className="px-2.5 py-1 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200 rounded-md font-medium transition-colors cursor-pointer"
                    >
                      Sale / Use
                    </button>
                    <button
                      onClick={() => speakFoodItemDetails(item)}
                      className="p-1 text-slate-500 hover:text-emerald-700 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                      title="Speak batch details"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {canManageCatalog && (
                      <button
                        onClick={() => handleOpenEdit(item)}
                        className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                        title="Edit product batch"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setWastingItem(item);
                        setWasteQty(Math.min(1, item.quantity));
                        setWasteReason(item.daysRemaining < 0 ? 'Expired Stock' : 'Damaged Packaging');
                      }}
                      className="p-1 text-slate-400 hover:text-rose-600 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                      title="Record damaged or expired write-off"
                    >
                      <AlertOctagon className="w-3.5 h-3.5" />
                    </button>
                    {canManageCatalog && (
                      <button
                        onClick={() => setItemToDelete(item)}
                        className="p-1 text-slate-400 hover:text-rose-700 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                        title="Delete batch"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Table View */
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Product &amp; Brand</th>
                  <th className="py-2.5 px-3">Batch / Supplier</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Available Stock</th>
                  <th className="py-2.5 px-3">Location</th>
                  <th className="py-2.5 px-3">Expiry Date</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Value</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {processedItems.map(item => {
                  const label = getDaysRemainingLabel(item.daysRemaining);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {item.name}
                        <span className="block text-[10px] text-slate-400 font-normal">
                          {[item.brand, item.barcode ? `SKU ${item.barcode}` : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        <span className="font-mono text-[11px] block">
                          {item.batchNumber || '—'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {item.supplierName || '—'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{item.category}</td>
                      <td className="py-2.5 px-3 tabular-nums font-medium text-slate-800">
                        {item.quantity} {item.unit}
                        {item.isLowStock && (
                          <span className="block text-[10px] text-amber-700 font-bold">Low Stock</span>
                        )}
                        {item.isExcessStock && (
                          <span className="block text-[10px] text-indigo-700 font-bold">Excess</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{item.storageLocation}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600 tabular-nums">
                        {formatDate(item.expiryDate)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold tabular-nums ${label.badgeClass}`}
                        >
                          {label.text}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-700">
                        {formatCurrency(item.price, currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => {
                              setConsumingItem(item);
                              setConsumeQty(Math.min(1, item.quantity));
                            }}
                            className="px-2 py-0.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded transition-colors cursor-pointer"
                          >
                            Use
                          </button>
                          {canManageCatalog && (
                            <button
                              onClick={() => handleOpenEdit(item)}
                              className="p-1 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                              title="Edit"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                          )}
                          {canManageCatalog && (
                            <button
                              onClick={() => setItemToDelete(item)}
                              className="p-1 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Packaged Product Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full shadow-xl p-5 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-semibold text-slate-900 text-sm sm:text-base">
                {editingItem ? 'Edit Packaged Product Batch' : 'Add Packaged Product'}
              </h3>
              <button
                onClick={() => {
                  stopDictation();
                  setIsAddModalOpen(false);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="py-4 space-y-3.5 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-medium text-slate-700">
                    Product Name <span className="text-rose-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => startDictation('name')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      activeDictationField === 'name'
                        ? 'bg-rose-100 text-rose-700'
                        : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                    }`}
                  >
                    <Mic className="w-3 h-3" />
                    <span>{activeDictationField === 'name' ? 'Listening...' : 'Speak Name'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  placeholder="e.g. Amul Taaza Milk Packet (1L), Britannia Good Day Biscuits"
                  value={formData.name}
                  onChange={e => handleNameChange(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-1 focus:ring-emerald-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={formData.category}
                    onChange={e =>
                      setFormData({ ...formData, category: e.target.value as FoodCategory })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white focus:outline-hidden"
                  >
                    {PACKAGED_CATEGORIES.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Brand Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Amul, Britannia, Tata"
                    value={formData.brand}
                    onChange={e => setFormData({ ...formData, brand: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Storage Location</label>
                  <select
                    value={formData.storageLocation}
                    onChange={e =>
                      setFormData({
                        ...formData,
                        storageLocation: e.target.value as StorageLocation
                      })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white focus:outline-hidden"
                  >
                    {BUSINESS_STORAGE_LOCATIONS.map(s => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Barcode / SKU</label>
                  <input
                    type="text"
                    placeholder="Enter SKU / barcode"
                    value={formData.barcode}
                    onChange={e => setFormData({ ...formData, barcode: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Batch / Lot Number</label>
                  <input
                    type="text"
                    placeholder="e.g. LOT-8821A"
                    value={formData.batchNumber}
                    onChange={e => setFormData({ ...formData, batchNumber: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Supplier Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Metro Cash & Carry"
                    value={formData.supplierName}
                    onChange={e => setFormData({ ...formData, supplierName: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Purchase Qty</label>
                  <input
                    type="number"
                    min="0.1"
                    step="any"
                    value={formData.purchasedQuantity}
                    onChange={e => {
                      const val = parseFloat(e.target.value) || 0;
                      setFormData(prev => ({
                        ...prev,
                        purchasedQuantity: val,
                        price: Number((val * (prev.unitPrice || 0)).toFixed(2))
                      }));
                    }}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Available Qty *</label>
                  <input
                    type="number"
                    min="0.1"
                    step="any"
                    required
                    value={formData.quantity}
                    onChange={e =>
                      setFormData({ ...formData, quantity: parseFloat(e.target.value) || 1 })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Unit</label>
                  <select
                    value={formData.unit}
                    onChange={e => setFormData({ ...formData, unit: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                  >
                    {PACKAGED_UNITS.map(u => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Min Alert Qty</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formData.lowStockThreshold}
                    onChange={e =>
                      setFormData({
                        ...formData,
                        lowStockThreshold: parseFloat(e.target.value) || 0
                      })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Unit Purchase Price ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formData.unitPrice}
                    onChange={e => {
                      const up = parseFloat(e.target.value) || 0;
                      setFormData(prev => ({
                        ...prev,
                        unitPrice: up,
                        price: Number((up * (prev.purchasedQuantity || prev.quantity || 1)).toFixed(2))
                      }));
                    }}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Total Purchase Cost ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formData.price}
                    onChange={e =>
                      setFormData({ ...formData, price: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Selling Price ({currency}, optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formData.sellingPrice}
                    onChange={e =>
                      setFormData({ ...formData, sellingPrice: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Purchase Date</label>
                  <input
                    type="date"
                    value={formData.purchaseDate}
                    onChange={e => setFormData({ ...formData, purchaseDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Mfg Date (optional)
                  </label>
                  <input
                    type="date"
                    value={formData.manufacturingDate}
                    onChange={e => setFormData({ ...formData, manufacturingDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Expiry Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.expiryDate}
                    onChange={e => setFormData({ ...formData, expiryDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Notes (optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Display shelf Aisle 3, Invoice #INV-409"
                  value={formData.notes}
                  onChange={e => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs focus:outline-hidden"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    stopDictation();
                    setIsAddModalOpen(false);
                  }}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-slate-900 text-white rounded-md text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer shadow-xs"
                >
                  {editingItem ? 'Save Batch Changes' : 'Save Packaged Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Sale / Usage Modal */}
      {consumingItem && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-xl p-5 border border-slate-200">
            <h3 className="font-semibold text-slate-900 text-sm">Record Stock Sale / Usage</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Deduct sold or used units of <strong>{consumingItem.name}</strong>
              {consumingItem.batchNumber ? ` (${consumingItem.batchNumber})` : ''}:
            </p>

            <div className="my-4">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Quantity Sold / Used ({consumingItem.unit}):
              </label>
              <input
                type="number"
                min="0.1"
                max={consumingItem.quantity}
                step="any"
                value={consumeQty}
                onChange={e => setConsumeQty(parseFloat(e.target.value) || 1)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-hidden tabular-nums"
              />
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                Remaining stock: {Math.max(0, consumingItem.quantity - consumeQty)}{' '}
                {consumingItem.unit}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setConsumingItem(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onConsumeItem(consumingItem.id, Math.min(consumeQty, consumingItem.quantity));
                  setConsumingItem(null);
                }}
                className="px-3.5 py-1.5 bg-emerald-600 text-white rounded-md text-xs font-medium hover:bg-emerald-700 cursor-pointer"
              >
                Confirm Deduction
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record Damaged / Expired Write-off Modal */}
      {wastingItem && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-xl p-5 border border-slate-200">
            <h3 className="font-semibold text-slate-900 text-sm">
              Record Damaged / Expired Write-Off
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Deduct unsaleable or expired packaged units from stock and log loss in Business Reports.
            </p>

            <div className="my-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-600 mb-1">
                  Write-Off Quantity ({wastingItem.unit}):
                </label>
                <input
                  type="number"
                  min="0.1"
                  max={wastingItem.quantity}
                  step="any"
                  value={wasteQty}
                  onChange={e => setWasteQty(parseFloat(e.target.value) || 1)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 mb-1">Write-Off Reason</label>
                <select
                  value={wasteReason}
                  onChange={e => setWasteReason(e.target.value as WasteReason)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                >
                  {BUSINESS_WASTE_REASONS.map(r => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 mb-1">Notes (optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Torn carton in Display shelf batch #104"
                  value={wasteNotes}
                  onChange={e => setWasteNotes(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setWastingItem(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onWasteItem(
                    wastingItem,
                    Math.min(wasteQty, wastingItem.quantity),
                    wasteReason,
                    wasteNotes
                  );
                  setWastingItem(null);
                  setWasteNotes('');
                }}
                className="px-3.5 py-1.5 bg-rose-600 text-white rounded-md text-xs font-medium hover:bg-rose-700 cursor-pointer"
              >
                Confirm Write-Off
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-xl p-5 border border-slate-200">
            <h3 className="font-semibold text-slate-900 text-sm">Delete Product Batch?</h3>
            <p className="text-xs text-slate-500 mt-1">
              Are you sure you want to delete <strong>{itemToDelete.name}</strong>? This removes it
              permanently without logging a loss event.
            </p>
            <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 mt-4">
              <button
                onClick={() => setItemToDelete(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onDeleteItem(itemToDelete.id);
                  setItemToDelete(null);
                }}
                className="px-3.5 py-1.5 bg-rose-600 text-white rounded-md text-xs font-medium hover:bg-rose-700 cursor-pointer"
              >
                Delete Batch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear All Confirmation Modal */}
      {isClearAllModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-xl p-5 border border-slate-200">
            <h3 className="font-semibold text-slate-900 text-sm">Clear All Stock Batches?</h3>
            <p className="text-xs text-slate-500 mt-1">
              This will remove all {activeItems.length} batches from your active business inventory.
            </p>
            <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 mt-4">
              <button
                onClick={() => setIsClearAllModalOpen(false)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (onClearAllInventory) onClearAllInventory();
                  setIsClearAllModalOpen(false);
                }}
                className="px-3.5 py-1.5 bg-rose-600 text-white rounded-md text-xs font-medium hover:bg-rose-700 cursor-pointer"
              >
                Clear All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
