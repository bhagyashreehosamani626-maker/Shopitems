import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Mic, Package } from 'lucide-react';
import { ApiClient } from './services/apiClient';
import {
  ACCESS_DENIED_MESSAGE,
  FreshTrackDataService,
  isValidInviteCodeFormat,
  normalizeInviteCode,
  NotificationRunResult,
  PurchaseEntryPayload
} from './services/apiDataService';
import { addDaysToDate } from './data/masterDefaults';
import { calculateDaysRemaining, formatDate } from './utils/expiryCalculator';
import {
  BUSINESS_STORAGE_LOCATIONS,
  BusinessType,
  FoodItem,
  WasteReason,
  WasteRecord,
  ShoppingItem,
  AppUser,
  GroceryMasterItem,
  FreshnessRule,
  PurchaseLog,
  ConsumptionLog,
  NotificationRecord,
  HouseholdMember,
  HouseholdMemberRole,
  HouseholdInfo,
  EmailDispatchLog,
  EmailSystemStatus,
  SmsDispatchLog,
  SmsSystemStatus,
  StockOperationType
} from './types';
import { AuthLanding } from './components/AuthLanding';
import { SidebarLayout } from './components/SidebarLayout';
import { Dashboard } from './components/Dashboard';
import { GroceryMasterList } from './components/GroceryMasterList';
import { AddGroceryPage } from './components/AddGroceryPage';
import { InventoryManager } from './components/InventoryManager';
import { ExpiryAlerts } from './components/ExpiryAlerts';
import { QuantityManagementPage } from './components/QuantityManagementPage';
import { NotificationsPage } from './components/NotificationsPage';
import { PurchaseHistoryPage } from './components/PurchaseHistoryPage';
import { ConsumptionHistoryPage } from './components/ConsumptionHistoryPage';
import { ShoppingList } from './components/ShoppingList';
import { WasteAnalytics } from './components/WasteAnalytics';
import { UserProfilePage } from './components/UserProfilePage';
import { VoiceAssistantModal } from './components/VoiceAssistantModal';

function todayIsoDate(): string {
  return new Date().toISOString().split('T')[0];
}

function getInviteCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const raw = new URLSearchParams(window.location.search).get('invite') || '';
  const norm = normalizeInviteCode(raw);
  return isValidInviteCodeFormat(norm) ? norm : '';
}

function clearInviteQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('invite')) {
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // ignore URL manipulation error
  }
}

const PROTECTED_ROUTE_SEGMENTS = new Set([
  'dashboard',
  'master',
  'add_grocery',
  'add-grocery',
  'inventory',
  'expiry',
  'quantity',
  'notifications',
  'purchase_history',
  'purchase-history',
  'consumption_history',
  'consumption-history',
  'shopping',
  'waste',
  'profile'
]);

function hasProtectedDashboardUrlTarget(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const url = new URL(window.location.href);
    const pathSegment = url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
    const tabParam = (url.searchParams.get('tab') || '').trim().toLowerCase();
    const hashSegment = url.hash.replace(/^[#/]+/, '').toLowerCase();

    if (tabParam && PROTECTED_ROUTE_SEGMENTS.has(tabParam)) return true;
    if (hashSegment && PROTECTED_ROUTE_SEGMENTS.has(hashSegment)) return true;
    if (
      pathSegment &&
      pathSegment !== 'index.html' &&
      pathSegment !== 'login' &&
      pathSegment !== 'register'
    ) {
      return true;
    }
  } catch {
    // ignore URL inspection error
  }
  return false;
}

function redirectUnauthorizedDashboardUrl(): boolean {
  if (typeof window === 'undefined') return false;
  if (!hasProtectedDashboardUrlTarget()) return false;
  try {
    const inviteCode = getInviteCodeFromUrl();
    const nextUrl = inviteCode ? `/?invite=${encodeURIComponent(inviteCode)}` : '/';
    window.history.replaceState({}, '', nextUrl);
  } catch {
    // ignore history replace error
  }
  return true;
}

const DEFAULT_EMAIL_STATUS: EmailSystemStatus = {
  configured: false,
  provider: 'unconfigured',
  senderEmailMasked: null
};
const DEFAULT_SMS_STATUS: SmsSystemStatus = {
  configured: false,
  provider: 'unconfigured',
  senderPhoneMasked: null
};

export default function App() {
  const [checkingSession, setCheckingSession] = useState(true);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [household, setHousehold] = useState<HouseholdInfo | null>(null);
  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  const [currentDate, setCurrentDate] = useState<string>(() => todayIsoDate());

  const [masterItems, setMasterItems] = useState<GroceryMasterItem[]>([]);
  const [freshnessRules, setFreshnessRules] = useState<FreshnessRule[]>([]);
  const [foodItems, setFoodItems] = useState<FoodItem[]>([]);
  const [purchaseLogs, setPurchaseLogs] = useState<PurchaseLog[]>([]);
  const [consumptionLogs, setConsumptionLogs] = useState<ConsumptionLog[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [wasteRecords, setWasteRecords] = useState<WasteRecord[]>([]);
  const [shoppingItems, setShoppingItems] = useState<ShoppingItem[]>([]);
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMember[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailDispatchLog[]>([]);
  const [smsLogs, setSmsLogs] = useState<SmsDispatchLog[]>([]);

  const [preselectedMasterIds, setPreselectedMasterIds] = useState<string[]>([]);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [isAddModalOpenInitially, setIsAddModalOpenInitially] = useState(false);
  const [voiceTransferFoodName, setVoiceTransferFoodName] = useState<string>('');
  const [voiceTransferSearchQuery, setVoiceTransferSearchQuery] = useState<string>('');
  const [toastBanner, setToastBanner] = useState<string | null>(null);
  const [authInfoBanner, setAuthInfoBanner] = useState<string | null>(null);

  const [emailSystemStatus, setEmailSystemStatus] = useState<EmailSystemStatus>(DEFAULT_EMAIL_STATUS);
  const [smsSystemStatus, setSmsSystemStatus] = useState<SmsSystemStatus>(DEFAULT_SMS_STATUS);

  const currentUserRef = useRef<AppUser | null>(currentUser);
  const lastResolvedUidRef = useRef<string | null>(null);
  const authGenerationRef = useRef(0);
  const workspaceUnsubRef = useRef<(() => void) | null>(null);

  const latestStateRef = useRef({
    currentUser,
    household,
    foodItems,
    notifications,
    householdMembers,
    currentDate,
    masterItems,
    freshnessRules,
    purchaseLogs,
    consumptionLogs,
    wasteRecords,
    shoppingItems,
    emailLogs
  });

  useEffect(() => {
    currentUserRef.current = currentUser;
    latestStateRef.current = {
      currentUser,
      household,
      foodItems,
      notifications,
      householdMembers,
      currentDate,
      masterItems,
      freshnessRules,
      purchaseLogs,
      consumptionLogs,
      wasteRecords,
      shoppingItems,
      emailLogs
    };
  }, [
    currentUser,
    household,
    foodItems,
    notifications,
    householdMembers,
    currentDate,
    masterItems,
    freshnessRules,
    purchaseLogs,
    consumptionLogs,
    wasteRecords,
    shoppingItems,
    emailLogs
  ]);

  const clearSessionState = useCallback(() => {
    currentUserRef.current = null;
    lastResolvedUidRef.current = null;
    setCurrentUser(null);
    setHousehold(null);
    setMasterItems([]);
    setFreshnessRules([]);
    setFoodItems([]);
    setPurchaseLogs([]);
    setConsumptionLogs([]);
    setNotifications([]);
    setWasteRecords([]);
    setShoppingItems([]);
    setHouseholdMembers([]);
    setEmailLogs([]);
    setSmsLogs([]);
  }, []);

  // Block direct navigation attempts to dashboard/protected URLs when unauthenticated or unauthorized
  useEffect(() => {
    const enforceRouteAccess = () => {
      if (checkingSession) return;
      if (!currentUser || !household) {
        const wasProtected = redirectUnauthorizedDashboardUrl();
        if (wasProtected) {
          setAuthInfoBanner(prev => prev || ACCESS_DENIED_MESSAGE);
        }
      }
    };
    enforceRouteAccess();
    window.addEventListener('popstate', enforceRouteAccess);
    window.addEventListener('hashchange', enforceRouteAccess);
    return () => {
      window.removeEventListener('popstate', enforceRouteAccess);
      window.removeEventListener('hashchange', enforceRouteAccess);
    };
  }, [checkingSession, currentUser, household]);

  // Restore the backend JWT session from the HttpOnly cookie on each device.
  useEffect(() => {
    let active = true;
    const gen = ++authGenerationRef.current;
    ApiClient.me()
      .then(ctx => {
        if (!active || gen !== authGenerationRef.current) return;
        lastResolvedUidRef.current = ctx.user.id;
        currentUserRef.current = ctx.user;
        setCurrentUser(ctx.user);
        setHousehold(ctx.household);
        setCurrentDate(ctx.household.referenceDate || todayIsoDate());
        void ApiClient.health()
          .then(result => {
            setEmailSystemStatus(result.emailSystemStatus);
            setSmsSystemStatus(result.smsSystemStatus);
          })
          .catch(err => console.error('Could not load backend notification status:', err));
        setCurrentTab('dashboard');
      })
      .catch(err => {
        if (!active || gen !== authGenerationRef.current) return;
        clearSessionState();
        if (err?.status !== 401) {
          setToastBanner(err?.message || 'Could not connect to the FreshKeep backend.');
        }
        if (redirectUnauthorizedDashboardUrl()) {
          setAuthInfoBanner(ACCESS_DENIED_MESSAGE);
        }
      })
      .finally(() => {
        if (active && gen === authGenerationRef.current) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [clearSessionState]);

  // Live backend SSE updates and a full refresh on focus keep every device current.
  useEffect(() => {
    if (!currentUser?.householdId || !currentUser.id) return;

    const unsubscribe = FreshTrackDataService.subscribeHouseholdWorkspace(
      currentUser.householdId,
      currentUser.id,
      {
        onHousehold: hh => {
          setHousehold(hh);
          if (hh.referenceDate) {
            setCurrentDate(hh.referenceDate);
          }
        },
        onUser: updatedUser => {
          setCurrentUser(updatedUser);
        },
        onMembers: setHouseholdMembers,
        onMasterItems: setMasterItems,
        onFreshnessRules: setFreshnessRules,
        onInventory: setFoodItems,
        onPurchaseLogs: setPurchaseLogs,
        onConsumptionLogs: setConsumptionLogs,
        onWasteRecords: setWasteRecords,
        onShoppingItems: setShoppingItems,
        onNotifications: setNotifications,
        onEmailLogs: setEmailLogs,
        onSmsLogs: setSmsLogs,
        onEmailSystemStatus: setEmailSystemStatus,
        onSmsSystemStatus: setSmsSystemStatus,
        onAccessRevoked: () => {
          if (workspaceUnsubRef.current) {
            workspaceUnsubRef.current();
            workspaceUnsubRef.current = null;
          }
          clearSessionState();
          setAuthInfoBanner(
            'Your access to that business workspace was revoked by the Business Owner. Register a new business or join using a valid Business Invite Code.'
          );
          setCurrentTab('dashboard');
        }
      }
    );
    workspaceUnsubRef.current = unsubscribe;

    return () => {
      if (workspaceUnsubRef.current === unsubscribe) {
        workspaceUnsubRef.current = null;
      }
      unsubscribe();
      setMasterItems([]);
      setFreshnessRules([]);
      setFoodItems([]);
      setPurchaseLogs([]);
      setConsumptionLogs([]);
      setWasteRecords([]);
      setShoppingItems([]);
      setNotifications([]);
      setEmailLogs([]);
      setSmsLogs([]);
      setHouseholdMembers([]);
    };
  }, [currentUser?.householdId, currentUser?.id]);

  const processAutoEmailResult = useCallback(
    (emailResult?: NotificationRunResult | null, actionReason?: string) => {
      if (!emailResult) return;
      if (emailResult.gmailAuthExpired) {
        setToastBanner('Backend email authorization expired. Ask the deployment admin to refresh sender credentials.');
        return;
      }
      if (
        emailResult.summary.emailsFailedCount > 0 ||
        (emailResult.summary.smsFailedCount || 0) > 0
      ) {
        const firstEmailError = emailResult.dispatchedEmails.find(d => d.status === 'failed')?.errorMessage;
        const firstSmsError = emailResult.dispatchedSms?.find(d => d.status === 'failed')?.errorMessage;
        setToastBanner(
          firstEmailError ||
            firstSmsError ||
            'An email or SMS alert failed. Check the notification history for details.'
        );
        return;
      }
      if (emailResult.summary.emailsSentCount > 0) {
        const recipients = Array.from(
          new Set(
            emailResult.dispatchedEmails
              .filter(d => d.status === 'sent')
              .map(d => d.recipientEmail)
          )
        );
        const smsAccepted = emailResult.summary.smsAcceptedCount || 0;
        setToastBanner(
          `Email provider accepted ${emailResult.summary.emailsSentCount} expiry alert email${
            emailResult.summary.emailsSentCount === 1 ? '' : 's'
          } for: ${recipients.join(', ')}.${
            smsAccepted > 0
              ? ` Twilio accepted ${smsAccepted} SMS alert(s); handset delivery is not confirmed.`
              : ''
          }`
        );
        return;
      }
      if ((emailResult.summary.smsAcceptedCount || 0) > 0) {
        setToastBanner(
          `Twilio accepted ${emailResult.summary.smsAcceptedCount} SMS alert(s); handset delivery is not confirmed.`
        );
        return;
      }
      if ((emailResult.pendingAlertsCount ?? 0) > 0 && actionReason) {
        setToastBanner(
          `${actionReason}: ${
            emailSystemStatus.setupHint ||
            'expiry alerts are pending because the backend email sender is not configured.'
          }`
        );
      }
    },
    [emailSystemStatus.setupHint]
  );

  const triggerNotificationAndEmailCheck = useCallback(
    async (opts?: {
      referenceDate?: string;
      inventoryOverride?: FoodItem[];
      userOverride?: AppUser;
      householdOverride?: HouseholdInfo;
      forceOnDateChange?: boolean;
      manualConfirmSend?: boolean;
      isTestEmail?: boolean;
      minWarningDaysOverride?: number;
      actionReason?: string;
    }): Promise<NotificationRunResult | null> => {
      const snap = latestStateRef.current;
      const activeUser = opts?.userOverride || snap.currentUser;
      const activeHousehold = opts?.householdOverride || snap.household;
      if (!activeUser || !activeHousehold) return null;

      const res = await FreshTrackDataService.runNotificationAndEmailCheck({
        user: activeUser,
        household: activeHousehold,
        inventory: opts?.inventoryOverride || snap.foodItems,
        existingNotifications: snap.notifications,
        members: snap.householdMembers,
        referenceDate: opts?.referenceDate || snap.currentDate,
        forceOnDateChange: opts?.forceOnDateChange,
        manualConfirmSend: opts?.manualConfirmSend,
        isTestEmail: opts?.isTestEmail,
        minWarningDaysOverride: opts?.minWarningDaysOverride,
      });

      if (
        opts?.actionReason !== undefined ||
        res.dispatchedEmails.length > 0 ||
        (res.dispatchedSms?.length || 0) > 0 ||
        res.gmailAuthExpired
      ) {
        processAutoEmailResult(res, opts?.actionReason);
      }
      return res;
    },
    [processAutoEmailResult]
  );

  // Periodic background 1-day expiry notification & auto-email check while active
  useEffect(() => {
    if (!currentUser?.householdId) return;
    const intervalId = window.setInterval(async () => {
      try {
        await triggerNotificationAndEmailCheck();
      } catch {
        // ignore transient polling failure
      }
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, [currentUser?.householdId, triggerNotificationAndEmailCheck]);

  // Auto-hide toast banner
  useEffect(() => {
    if (!toastBanner) return;
    const t = window.setTimeout(() => setToastBanner(null), 5000);
    return () => window.clearTimeout(t);
  }, [toastBanner]);

  const user = currentUser;

  const handleDateChange = async (newDate: string) => {
    setCurrentDate(newDate);
    if (!user || !household) return;
    try {
      await FreshTrackDataService.updateHouseholdSettings(user, household, {
        referenceDate: newDate
      });
      await triggerNotificationAndEmailCheck({
        referenceDate: newDate,
        forceOnDateChange: true,
        actionReason: `Check Date changed to ${formatDate(newDate)}`
      });
    } catch (err: any) {
      setToastBanner(err?.message || 'Failed to update business check date.');
    }
  };

  const handleResetData = async () => {
    if (!user || !household) return;
    try {
      await FreshTrackDataService.resetHouseholdWorkspace(user);
      setToastBanner('Business workspace inventory reset to packaged product defaults.');
    } catch (err: any) {
      setToastBanner(err?.message || 'Only the Business Owner can reset workspace data.');
    }
  };

  // Master List handlers
  const handleSaveMasterItem = async (input: {
    groceryId?: string;
    groceryName: string;
    category: FoodItem['category'];
    brand?: string;
    barcode?: string;
    defaultSupplier?: string;
    unit: string;
    defaultStorageType: FoodItem['storageLocation'];
    defaultShelfLifeDays: number;
    lowStockThreshold: number;
    excessStockThreshold?: number;
    defaultPrice: number;
    sellingPrice?: number;
  }) => {
    if (!user) throw new Error('Not signed in.');
    return FreshTrackDataService.upsertGroceryMaster(user, input);
  };

  const handleDeleteMasterItem = async (groceryId: string) => {
    if (!user) return;
    try {
      await FreshTrackDataService.deleteGroceryMaster(user, groceryId);
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not delete catalog SKU.');
    }
  };

  // Multi-item batch purchase handler
  const handleSubmitPurchases = async (entries: PurchaseEntryPayload[]) => {
    if (!user) return;
    const { createdBatches } = await FreshTrackDataService.addPurchaseBatches(
      user,
      entries,
      masterItems,
      foodItems
    );

    const updatedMap = new Map(foodItems.map(item => [item.id, item]));
    createdBatches.forEach(b => updatedMap.set(b.id, b));
    const optimisticInventory = Array.from(updatedMap.values());

    try {
      await triggerNotificationAndEmailCheck({
        inventoryOverride: optimisticInventory,
        actionReason: 'New packaged stock batch(es) nearing expiry'
      });
    } catch {
      // Purchase already saved & synced; ignore non-critical alert check error
    }
  };

  const handleRepeatPurchase = async (log: PurchaseLog) => {
    if (!user) return;
    const rawDiff =
      log.expiryDate && log.purchaseDate
        ? calculateDaysRemaining(log.expiryDate, log.purchaseDate)
        : 30;
    const shelfDays = Math.min(3650, Math.max(1, Number.isFinite(rawDiff) ? rawDiff : 30));
    const nextExpiry = addDaysToDate(currentDate, shelfDays);
    const storageLoc = BUSINESS_STORAGE_LOCATIONS.includes(
      log.storageType as FoodItem['storageLocation']
    )
      ? (log.storageType as FoodItem['storageLocation'])
      : 'Warehouse / Dry Storage';

    const { createdBatches } = await FreshTrackDataService.addPurchaseBatches(
      user,
      [
        {
          groceryId: log.groceryId,
          groceryName: log.groceryName,
          category: (log.category || 'Other Packaged') as FoodItem['category'],
          brand: log.brand,
          barcode: log.barcode,
          batchNumber: log.batchNumber,
          supplierName: log.supplierName,
          quantity: log.purchasedQuantity,
          purchasedQuantity: log.purchasedQuantity,
          unit: log.unit,
          purchaseDate: currentDate,
          manufacturingDate: log.manufacturingDate,
          expiryDate: nextExpiry,
          expirySource: 'estimated',
          storageLocation: storageLoc,
          unitPrice: log.unitPrice,
          price: log.price || 0,
          sellingPrice: log.sellingPrice,
          lowStockThreshold: user.lowStockThreshold ?? 5
        }
      ],
      masterItems,
      foodItems
    );

    const updatedMap = new Map(foodItems.map(item => [item.id, item]));
    createdBatches.forEach(b => updatedMap.set(b.id, b));
    const optimisticInventory = Array.from(updatedMap.values());

    setToastBanner(
      `Repeated purchase: +${log.purchasedQuantity} ${log.unit} ${log.groceryName} added to business inventory.`
    );
    try {
      await triggerNotificationAndEmailCheck({
        inventoryOverride: optimisticInventory,
        actionReason: `Repeated purchase: ${log.groceryName}`
      });
    } catch {
      // Purchase already saved & synced
    }
  };

  // Single item handlers
  const handleAddSingleFoodItem = async (itemData: Omit<FoodItem, 'id' | 'status'>) => {
    if (!user) return;
    try {
      const { createdBatches } = await FreshTrackDataService.addPurchaseBatches(
        user,
        [
          {
            groceryId: itemData.groceryId,
            groceryName: itemData.name,
            category: itemData.category,
            brand: itemData.brand,
            barcode: itemData.barcode,
            batchNumber: itemData.batchNumber,
            supplierName: itemData.supplierName,
            quantity: itemData.quantity,
            purchasedQuantity: itemData.purchasedQuantity ?? itemData.quantity,
            unit: itemData.unit,
            purchaseDate: itemData.purchaseDate || currentDate,
            manufacturingDate: itemData.manufacturingDate,
            expiryDate: itemData.expiryDate,
            expirySource: itemData.expirySource || 'manufacturer',
            storageLocation: itemData.storageLocation,
            unitPrice: itemData.unitPrice,
            price: itemData.price || 0,
            sellingPrice: itemData.sellingPrice,
            lowStockThreshold: itemData.lowStockThreshold ?? (user.lowStockThreshold ?? 5),
            excessStockThreshold: itemData.excessStockThreshold,
            notes: itemData.notes
          }
        ],
        masterItems,
        foodItems
      );

      const updatedMap = new Map(foodItems.map(item => [item.id, item]));
      createdBatches.forEach(b => updatedMap.set(b.id, b));
      const optimisticInventory = Array.from(updatedMap.values());

      await triggerNotificationAndEmailCheck({
        inventoryOverride: optimisticInventory,
        actionReason: `Added ${itemData.name}`
      });
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not add packaged product.');
    }
  };

  const handleUpdateFoodItem = async (updated: FoodItem) => {
    if (!user) return;
    try {
      await FreshTrackDataService.updateInventoryBatch(user, updated);
      const optimisticInventory = foodItems.map(item => (item.id === updated.id ? updated : item));
      await triggerNotificationAndEmailCheck({
        inventoryOverride: optimisticInventory,
        actionReason: `Updated ${updated.name}`
      });
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not update packaged product.');
    }
  };

  const handleDeleteFoodItem = async (id: string) => {
    if (!user) return;
    try {
      await FreshTrackDataService.deleteInventoryBatch(user, id);
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not delete food item.');
    }
  };

  const handleClearAllInventory = async () => {
    if (!user) return;
    try {
      await FreshTrackDataService.clearAllInventory(user, foodItems);
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not clear inventory.');
    }
  };

  const handleLoadSampleData = async () => {
    if (!user) return;
    try {
      const createdBatches = await FreshTrackDataService.loadSampleInventory(
        user,
        masterItems,
        foodItems
      );
      setToastBanner('Loaded sample packaged business stock.');
      const updatedMap = new Map(foodItems.map(item => [item.id, item]));
      createdBatches.forEach(b => updatedMap.set(b.id, b));
      await triggerNotificationAndEmailCheck({
        inventoryOverride: Array.from(updatedMap.values()),
        actionReason: 'Loaded sample packaged stock'
      });
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not load sample packaged stock.');
    }
  };

  const handleAdjustQuantity = async (input: {
    inventoryItem: FoodItem;
    consumedQuantity: number;
    newlyPurchasedQuantity: number;
    targetQuantity?: number;
    operationType?: StockOperationType;
    date: string;
    notes?: string;
  }) => {
    if (!user) throw new Error('Not signed in.');
    const res = await FreshTrackDataService.adjustInventoryQuantity(user, input);

    const optimisticInventory = foodItems.map(item =>
      item.id === input.inventoryItem.id
        ? {
            ...item,
            quantity: res.remainingQuantity,
            status: res.remainingQuantity === 0 ? ('consumed' as const) : ('active' as const)
          }
        : item
    );
    try {
      await triggerNotificationAndEmailCheck({
        inventoryOverride: optimisticInventory
      });
    } catch {
      // Adjustment already persisted
    }

    return { remainingQuantity: res.remainingQuantity };
  };

  const handleConsumeItem = async (id: string, qty: number) => {
    const item = foodItems.find(f => f.id === id);
    if (!item || !user) return;
    try {
      await handleAdjustQuantity({
        inventoryItem: item,
        consumedQuantity: Math.min(qty, item.quantity),
        newlyPurchasedQuantity: 0,
        operationType: 'sale_usage',
        date: currentDate,
        notes: 'Sold / dispatched from stock'
      });
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not update stock quantity.');
    }
  };

  const handleWasteItem = async (
    item: FoodItem,
    qty: number,
    reason: WasteReason,
    notes?: string,
    operationType?: 'damaged' | 'expired_writeoff'
  ) => {
    if (!user) return;
    try {
      await FreshTrackDataService.recordWasteEvent(
        user,
        item,
        qty,
        reason,
        currentDate,
        notes,
        operationType
      );
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not record stock write-off.');
    }
  };

  const handleAddShoppingItem = async (
    itemData: Omit<ShoppingItem, 'id' | 'status' | 'addedDate'>
  ) => {
    if (!user) return;
    try {
      await FreshTrackDataService.addShoppingItem(user, itemData);
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not add shopping list item.');
    }
  };

  const handleToggleShoppingItem = async (id: string) => {
    if (!user) return;
    const item = shoppingItems.find(s => s.id === id);
    if (!item) return;
    try {
      await FreshTrackDataService.toggleShoppingItem(user, item);
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not update shopping list item.');
    }
  };

  const handleDeleteShoppingItem = async (id: string) => {
    if (!user) return;
    try {
      await FreshTrackDataService.deleteShoppingItem(user, id);
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not delete shopping list item.');
    }
  };

  const handleMoveShoppingToInventory = async (item: ShoppingItem) => {
    if (!user) return;
    const d = new Date(currentDate);
    d.setDate(d.getDate() + 30);
    const exp = d.toISOString().split('T')[0];

    try {
      await FreshTrackDataService.addPurchaseBatches(
        user,
        [
          {
            groceryName: item.itemName,
            category: item.category || 'Other Packaged',
            brand: item.brand,
            supplierName: item.supplierName,
            quantity: item.quantity,
            purchasedQuantity: item.quantity,
            unit: item.unit,
            purchaseDate: currentDate,
            expiryDate: exp,
            expirySource: 'estimated',
            storageLocation: 'Warehouse / Dry Storage',
            price: item.estimatedPrice || 100,
            notes: 'Transferred from Reorder List'
          }
        ],
        masterItems,
        foodItems
      );
      await FreshTrackDataService.deleteShoppingItem(user, item.id);
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not move item to business inventory.');
    }
  };

  const handleUpdatePreferences = async (payload: {
    name?: string;
    notificationEmail?: string;
    emailNotificationsEnabled?: boolean;
    phoneNumber?: string;
    smsNotificationsEnabled?: boolean;
    expiryWarningDays?: number;
    lowStockThreshold?: number;
    notifyOnDayOfExpiry?: boolean;
    notifyOnExpired?: boolean;
    browserNotificationsEnabled?: boolean;
    householdName?: string;
    businessType?: BusinessType;
    householdSize?: number;
    currency?: string;
  }) => {
    if (!user || !household) return;
    await FreshTrackDataService.updateUserPreferences(user, household, payload);
    const updatedUser: AppUser = {
      ...user,
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      ...(payload.notificationEmail !== undefined
        ? { notificationEmail: payload.notificationEmail }
        : {}),
      ...(payload.emailNotificationsEnabled !== undefined
        ? { emailNotificationsEnabled: payload.emailNotificationsEnabled }
        : {}),
      ...(payload.phoneNumber !== undefined ? { phoneNumber: payload.phoneNumber } : {}),
      ...(payload.smsNotificationsEnabled !== undefined
        ? { smsNotificationsEnabled: payload.smsNotificationsEnabled }
        : {}),
      ...(payload.expiryWarningDays !== undefined
        ? { expiryWarningDays: payload.expiryWarningDays }
        : {}),
      ...(payload.lowStockThreshold !== undefined
        ? { lowStockThreshold: payload.lowStockThreshold }
        : {}),
      ...(payload.notifyOnDayOfExpiry !== undefined
        ? { notifyOnDayOfExpiry: payload.notifyOnDayOfExpiry }
        : {}),
      ...(payload.notifyOnExpired !== undefined
        ? { notifyOnExpired: payload.notifyOnExpired }
        : {}),
      ...(payload.businessType !== undefined
        ? { businessType: payload.businessType, role: payload.businessType }
        : {})
    };
    await triggerNotificationAndEmailCheck({ userOverride: updatedUser });
  };

  const handleSaveHouseholdMember = async (input: {
    memberId?: string;
    name: string;
    email: string;
    notificationEmail?: string;
    relation?: string;
    memberRole?: HouseholdMemberRole;
    receiveExpiryAlerts: boolean;
  }) => {
    if (!user || !household) return;
    await FreshTrackDataService.upsertHouseholdMember(user, input);
  };

  const handleDeleteHouseholdMember = async (memberId: string) => {
    if (!user || !household) return;
    try {
      await FreshTrackDataService.deleteHouseholdMember(user, memberId);
      setToastBanner('Staff member removed from business.');
    } catch (err: any) {
      setToastBanner(err?.message || 'Could not remove staff member.');
    }
  };

  const handleJoinHousehold = async (inviteCode: string) => {
    if (!user) {
      throw new Error('Please sign in first.');
    }
    const ctx = await FreshTrackDataService.joinHouseholdByInviteCode(inviteCode);
    lastResolvedUidRef.current = ctx.user.id;
    currentUserRef.current = ctx.user;
    setCurrentUser(ctx.user);
    setHousehold(ctx.household);
    setCurrentDate(ctx.household.referenceDate || todayIsoDate());
    clearInviteQueryParam();
    setToastBanner(`Joined business workspace "${ctx.household.name}" (${ctx.household.inviteCode}).`);
  };

  const handleRegenerateInviteCode = async () => {
    if (!user || !household) return;
    const newCode = await FreshTrackDataService.regenerateInviteCode(user);
    setToastBanner(`Generated new business invite code: ${newCode}`);
  };

  const handleRunNotificationCheck = async (): Promise<NotificationRunResult> => {
    const res = await triggerNotificationAndEmailCheck();
    if (!res) {
      return {
        createdNotifications: [],
        dispatchedEmails: [],
        emailSystemConfigured: emailSystemStatus.configured,
        pendingAlertsCount: 0,
        summary: {
          activeMembersCount: householdMembers.length,
          enabledMembersCount: householdMembers.filter(m => m.receiveExpiryAlerts !== false).length,
          itemsDueCount: 0,
          emailsSentCount: 0,
          emailsQueuedNoSmtpCount: 0,
          emailsFailedCount: 0
        }
      };
    }
    return res;
  };

  const handleSendExpiryEmails = async (): Promise<NotificationRunResult> => {
    const res = await triggerNotificationAndEmailCheck({
      referenceDate: currentDate,
      manualConfirmSend: true,
      minWarningDaysOverride: currentUser?.expiryWarningDays || 1
    });
    return (
      res || {
        createdNotifications: [],
        dispatchedEmails: [],
        emailSystemConfigured: emailSystemStatus.configured,
        pendingAlertsCount: 0,
        summary: {
          activeMembersCount: householdMembers.length,
          enabledMembersCount: householdMembers.filter(m => m.receiveExpiryAlerts !== false).length,
          itemsDueCount: 0,
          emailsSentCount: 0,
          emailsQueuedNoSmtpCount: 0,
          emailsFailedCount: 0
        }
      }
    );
  };

  const handleSendTestEmail = async (): Promise<NotificationRunResult> => {
    const res = await triggerNotificationAndEmailCheck({
      referenceDate: currentDate,
      manualConfirmSend: true,
      isTestEmail: true
    });
    return (
      res || {
        createdNotifications: [],
        dispatchedEmails: [],
        emailSystemConfigured: emailSystemStatus.configured,
        pendingAlertsCount: 0,
        summary: {
          activeMembersCount: householdMembers.length,
          enabledMembersCount: householdMembers.filter(m => m.receiveExpiryAlerts !== false).length,
          itemsDueCount: 0,
          emailsSentCount: 0,
          emailsQueuedNoSmtpCount: 0,
          emailsFailedCount: 0
        }
      }
    );
  };

  const handleLogout = async () => {
    if (workspaceUnsubRef.current) {
      workspaceUnsubRef.current();
      workspaceUnsubRef.current = null;
    }
    clearSessionState();
    setAuthInfoBanner(null);
    clearInviteQueryParam();
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // ignore URL reset error
      }
    }
    setToastBanner(null);
    await ApiClient.logout().catch(err => {
      console.error('Backend logout failed:', err);
    });
  };

  const handleExportData = () => {
    try {
      const payload = FreshTrackDataService.exportHouseholdSnapshot({
        household,
        members: householdMembers,
        masterItems,
        freshnessRules,
        foodItems,
        purchaseLogs,
        consumptionLogs,
        wasteRecords,
        shoppingItems,
        notifications,
        emailLogs
      });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `FreshKeep_Business_${currentDate}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setToastBanner(err?.message || 'Failed to export business workspace data.');
    }
  };

  const handleAuthSuccess = (ctx: {
    user: AppUser;
    household: HouseholdInfo;
    alreadyExisted?: boolean;
  }) => {
    lastResolvedUidRef.current = ctx.user.id;
    currentUserRef.current = ctx.user;
    setCurrentUser(ctx.user);
    setHousehold(ctx.household);
    setCurrentDate(ctx.household.referenceDate || todayIsoDate());
    setAuthInfoBanner(null);
    clearInviteQueryParam();
    setCurrentTab('dashboard');
    void ApiClient.health()
      .then(result => {
        setEmailSystemStatus(result.emailSystemStatus);
        setSmsSystemStatus(result.smsSystemStatus);
      })
      .catch(err => console.error('Could not load backend notification status:', err));
    setToastBanner(
      ctx.alreadyExisted
        ? `Restored business workspace "${ctx.household.name}" (Code: ${ctx.household.inviteCode}).`
        : `Connected to business "${ctx.household.name}" (Code: ${ctx.household.inviteCode}).`
    );
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-sky-50/50 to-amber-50/70 flex flex-col items-center justify-center gap-3 text-slate-700">
        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-500 to-sky-500 text-white flex items-center justify-center shadow-md">
          <Package className="w-5 h-5" />
        </div>
        <p className="text-xs font-semibold text-emerald-900">
          Syncing your FreshKeep business workspace...
        </p>
      </div>
    );
  }

  // Unauthenticated or unlinked household Home / Login / Register screen
  if (!user || !household) {
    const hasInviteParam = Boolean(getInviteCodeFromUrl());
    return (
      <AuthLanding
        initialMode={hasInviteParam ? 'register' : 'login'}
        initialRegHouseholdMode={hasInviteParam ? 'join' : 'create'}
        infoBanner={authInfoBanner}
        onLoginSuccess={handleAuthSuccess}
      />
    );
  }

  if (currentTab === 'login_page' || currentTab === 'register_page') {
    const hasInviteParam = Boolean(getInviteCodeFromUrl());
    return (
      <AuthLanding
        key={currentTab}
        initialMode={currentTab === 'register_page' ? 'register' : 'login'}
        initialRegHouseholdMode={hasInviteParam ? 'join' : 'create'}
        householdMembers={householdMembers}
        infoBanner={authInfoBanner}
        onBackToPantry={() => {
          setAuthInfoBanner(null);
          clearInviteQueryParam();
          setCurrentTab('dashboard');
        }}
        onLoginSuccess={handleAuthSuccess}
      />
    );
  }

  const unreadCount = notifications.filter(n => n.status === 'unread').length;

  return (
    <SidebarLayout
      key={user.id}
      currentTab={currentTab}
      setCurrentTab={setCurrentTab}
      user={user}
      household={household}
      unreadNotificationsCount={unreadCount}
      currentDate={currentDate}
      onChangeDate={handleDateChange}
      onOpenVoiceAssistant={() => setIsVoiceModalOpen(true)}
      onLogout={handleLogout}
      emailSystemStatus={emailSystemStatus}
    >
      {toastBanner && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
          <span>{toastBanner}</span>
          <button onClick={() => setToastBanner(null)} className="font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {currentTab === 'dashboard' && (
        <Dashboard
          foodItems={foodItems}
          purchaseLogs={purchaseLogs}
          consumptionLogs={consumptionLogs}
          notifications={notifications}
          currentDate={currentDate}
          user={user}
          household={household}
          householdMembers={householdMembers}
          emailSystemStatus={emailSystemStatus}
          onNavigate={tab => setCurrentTab(tab)}
          onMarkNotificationRead={async id => {
            await FreshTrackDataService.markNotificationRead(user, id);
          }}
        />
      )}

      {currentTab === 'master' && (
        <GroceryMasterList
          masterItems={masterItems}
          currency={user.currency}
          userRole={user.memberRole}
          onSaveMasterItem={handleSaveMasterItem}
          onDeleteMasterItem={handleDeleteMasterItem}
          onProceedToPurchase={ids => {
            setPreselectedMasterIds(ids);
            setCurrentTab('add_grocery');
          }}
        />
      )}

      {currentTab === 'add_grocery' && (
        <AddGroceryPage
          masterItems={masterItems}
          freshnessRules={freshnessRules}
          currentDate={currentDate}
          currency={user.currency}
          preselectedMasterIds={preselectedMasterIds}
          onClearPreselected={() => setPreselectedMasterIds([])}
          onSubmitPurchases={handleSubmitPurchases}
          onNavigateToInventory={() => setCurrentTab('inventory')}
        />
      )}

      {currentTab === 'inventory' && (
        <InventoryManager
          foodItems={foodItems}
          currentDate={currentDate}
          currency={user.currency}
          userRole={user.memberRole}
          onAddItem={handleAddSingleFoodItem}
          onUpdateItem={handleUpdateFoodItem}
          onDeleteItem={handleDeleteFoodItem}
          onConsumeItem={handleConsumeItem}
          onWasteItem={handleWasteItem}
          isAddModalOpenInitially={isAddModalOpenInitially}
          onCloseAddModalInitial={() => {
            setIsAddModalOpenInitially(false);
            setVoiceTransferFoodName('');
          }}
          onClearAllInventory={handleClearAllInventory}
          onLoadSampleData={handleLoadSampleData}
          onOpenVoiceAssistant={() => setIsVoiceModalOpen(true)}
          initialFoodName={voiceTransferFoodName}
          initialSearchQuery={voiceTransferSearchQuery}
        />
      )}

      {currentTab === 'expiry' && (
        <ExpiryAlerts
          foodItems={foodItems}
          currentDate={currentDate}
          user={user}
          householdMembers={householdMembers}
          emailLogs={emailLogs}
          emailSystemStatus={emailSystemStatus}
          onUpdateWarningDays={days => handleUpdatePreferences({ expiryWarningDays: days })}
          onSendExpiryEmails={handleSendExpiryEmails}
          onConsumeItem={item => handleConsumeItem(item.id, item.quantity)}
          onWasteItem={item =>
            handleWasteItem(item, item.quantity, 'Expired Stock', undefined, 'expired_writeoff')
          }
        />
      )}

      {currentTab === 'quantity' && (
        <QuantityManagementPage
          foodItems={foodItems}
          user={user}
          currentDate={currentDate}
          onAdjustQuantity={handleAdjustQuantity}
          onRecordWriteOff={handleWasteItem}
        />
      )}

      {currentTab === 'notifications' && (
        <NotificationsPage
          notifications={notifications}
          foodItems={foodItems}
          user={user}
          householdMembers={householdMembers}
          emailLogs={emailLogs}
          smsLogs={smsLogs}
          emailSystemStatus={emailSystemStatus}
          smsSystemStatus={smsSystemStatus}
          currentDate={currentDate}
          onMarkRead={async id => {
            await FreshTrackDataService.markNotificationRead(user, id);
          }}
          onMarkAllRead={async ids => {
            await FreshTrackDataService.markAllNotificationsRead(user, ids);
          }}
          onRunScheduledCheck={handleRunNotificationCheck}
          onSendExpiryEmails={handleSendExpiryEmails}
          onSendTestEmail={handleSendTestEmail}
          onUpdatePreferences={handleUpdatePreferences}
        />
      )}

      {currentTab === 'purchase_history' && (
        <PurchaseHistoryPage
          purchaseLogs={purchaseLogs}
          currency={user.currency}
          onRepeatPurchase={handleRepeatPurchase}
        />
      )}

      {currentTab === 'consumption_history' && (
        <ConsumptionHistoryPage consumptionLogs={consumptionLogs} />
      )}

      {currentTab === 'shopping' && (
        <ShoppingList
          shoppingItems={shoppingItems}
          foodItems={foodItems}
          onAddItem={handleAddShoppingItem}
          onToggleItem={handleToggleShoppingItem}
          onDeleteItem={handleDeleteShoppingItem}
          onMoveToInventory={handleMoveShoppingToInventory}
          onCheckDuplicate={name =>
            foodItems.filter(
              f =>
                f.status === 'active' &&
                f.quantity > 0 &&
                (f.name.toLowerCase().includes(name.trim().toLowerCase()) ||
                  name.trim().toLowerCase().includes(f.name.toLowerCase()))
            )
          }
        />
      )}

      {currentTab === 'waste' && (
        <WasteAnalytics
          wasteRecords={wasteRecords}
          foodItems={foodItems}
          consumptionLogs={consumptionLogs}
          purchaseLogs={purchaseLogs}
          household={household}
          currentDate={currentDate}
          user={user}
          onNavigateToShopping={() => setCurrentTab('shopping')}
          onNavigateToExpiry={() => setCurrentTab('expiry')}
        />
      )}

      {currentTab === 'profile' && (
        <UserProfilePage
          user={user}
          household={household}
          householdMembers={householdMembers}
          emailSystemStatus={emailSystemStatus}
          onSendTestEmail={handleSendTestEmail}
          onSendExpiryEmails={handleSendExpiryEmails}
          foodItems={foodItems}
          currentDate={currentDate}
          onSaveHouseholdMember={handleSaveHouseholdMember}
          onDeleteHouseholdMember={handleDeleteHouseholdMember}
          onUpdatePreferences={handleUpdatePreferences}
          onJoinHousehold={handleJoinHousehold}
          onRegenerateInviteCode={handleRegenerateInviteCode}
          onResetData={handleResetData}
          onExportData={handleExportData}
          onLogout={handleLogout}
        />
      )}

      {/* Voice Assistant Modal */}
      <VoiceAssistantModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
        currentDate={currentDate}
        foodItems={foodItems}
        onAddItem={handleAddSingleFoodItem}
        onConsumeItem={handleConsumeItem}
        onAddShoppingItem={handleAddShoppingItem}
        onNavigate={tab => setCurrentTab(tab)}
        onOpenAddModalWithName={name => {
          setVoiceTransferFoodName(name);
          setIsAddModalOpenInitially(true);
          setCurrentTab('inventory');
          setIsVoiceModalOpen(false);
        }}
        onSearchInventory={query => {
          setVoiceTransferSearchQuery(query);
          setCurrentTab('inventory');
          setIsVoiceModalOpen(false);
        }}
      />

      {/* Floating Voice Assistant Trigger */}
      <button
        onClick={() => setIsVoiceModalOpen(true)}
        className="fixed bottom-6 right-6 z-40 bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-600 hover:brightness-110 text-white px-4 py-2.5 rounded-full shadow-lg shadow-teal-700/25 transition-all flex items-center gap-2 text-xs font-semibold cursor-pointer"
        title="Voice Assistant (Tap to Speak)"
      >
        <Mic className="w-4 h-4 text-[#ffd200]" />
        <span>Voice Assistant</span>
      </button>
    </SidebarLayout>
  );
}
