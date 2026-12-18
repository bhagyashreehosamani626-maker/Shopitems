import { ApiClient, ApiError, type NotificationRunResult, type PurchaseEntryPayload } from './apiClient';
import type {
  AppUser,
  BusinessType,
  ConsumptionLog,
  EmailDispatchLog,
  EmailSystemStatus,
  FoodCategory,
  FoodItem,
  FreshnessRule,
  GroceryMasterItem,
  HouseholdInfo,
  HouseholdMember,
  HouseholdMemberRole,
  NotificationRecord,
  PurchaseLog,
  Recipe,
  SmsDispatchLog,
  SmsSystemStatus,
  ShoppingItem,
  StockOperationType,
  StorageLocation,
  WasteReason,
  WasteRecord
} from '../types';

export type { NotificationRunResult, PurchaseEntryPayload };

export const ACCESS_DENIED_MESSAGE =
  'Access denied. Sign in with a business staff account or ask the Business Owner for an invitation code.';

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidInviteCodeFormat(code: string): boolean {
  return /^FRESH-[A-Z0-9]{6}$/.test(code);
}

interface HouseholdWorkspaceCallbacks {
  onHousehold?: (household: HouseholdInfo) => void;
  onUser?: (user: AppUser) => void;
  onMembers: (members: HouseholdMember[]) => void;
  onMasterItems: (items: GroceryMasterItem[]) => void;
  onFreshnessRules: (rules: FreshnessRule[]) => void;
  onInventory: (items: FoodItem[]) => void;
  onPurchaseLogs: (logs: PurchaseLog[]) => void;
  onConsumptionLogs: (logs: ConsumptionLog[]) => void;
  onWasteRecords: (records: WasteRecord[]) => void;
  onShoppingItems: (items: ShoppingItem[]) => void;
  onNotifications: (notifications: NotificationRecord[]) => void;
  onCustomRecipes?: (recipes: Recipe[]) => void;
  onEmailLogs: (logs: EmailDispatchLog[]) => void;
  onSmsLogs?: (logs: SmsDispatchLog[]) => void;
  onEmailSystemStatus?: (status: EmailSystemStatus) => void;
  onSmsSystemStatus?: (status: SmsSystemStatus) => void;
  onAccessRevoked?: () => void;
}

function requireHousehold(user: AppUser): string {
  if (!user.householdId) throw new Error('No active household connected.');
  return user.householdId;
}

function emitState(
  state: Awaited<ReturnType<typeof ApiClient.getHouseholdState>>,
  callbacks: HouseholdWorkspaceCallbacks
): void {
  callbacks.onHousehold?.(state.household);
  callbacks.onUser?.(state.user);
  callbacks.onMembers(state.members);
  callbacks.onMasterItems(state.masterItems);
  callbacks.onFreshnessRules(state.freshnessRules);
  callbacks.onInventory(state.foodItems);
  callbacks.onPurchaseLogs(state.purchaseLogs);
  callbacks.onConsumptionLogs(state.consumptionLogs);
  callbacks.onWasteRecords(state.wasteRecords);
  callbacks.onShoppingItems(state.shoppingItems);
  callbacks.onNotifications(state.notifications);
  callbacks.onCustomRecipes?.(state.customRecipes);
  callbacks.onEmailLogs(state.emailLogs);
  callbacks.onSmsLogs?.(state.smsLogs);
  callbacks.onEmailSystemStatus?.(state.emailSystemStatus);
  callbacks.onSmsSystemStatus?.(state.smsSystemStatus);
}

export const FreshTrackDataService = {
  subscribeHouseholdWorkspace(
    householdId: string,
    _userId: string,
    callbacks: HouseholdWorkspaceCallbacks
  ): () => void {
    let active = true;
    let refreshTimer: number | undefined;
    const pollTimer = window.setInterval(() => void refresh(), 30000);
    let loading = false;
    let queued = false;

    const refresh = async () => {
      if (!active) return;
      if (loading) {
        queued = true;
        return;
      }
      loading = true;
      try {
        const state = await ApiClient.getHouseholdState();
        if (active && state.household.householdId === householdId) {
          emitState(state, callbacks);
        } else if (active) {
          callbacks.onAccessRevoked?.();
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          callbacks.onAccessRevoked?.();
          return;
        }
        if (error instanceof TypeError || (error instanceof Error && error.name === 'AbortError')) {
          return;
        }
        console.warn('Transient business workspace sync issue:', error);
      } finally {
        loading = false;
        if (queued && active) {
          queued = false;
          void refresh();
        }
      }
    };

    const scheduleRefresh = () => {
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void refresh(), 150);
    };

    void refresh();
    const unsubscribeEvents = ApiClient.subscribeHouseholdEvents(scheduleRefresh);
    window.addEventListener('focus', scheduleRefresh);
    document.addEventListener('visibilitychange', scheduleRefresh);

    return () => {
      active = false;
      unsubscribeEvents();
      window.removeEventListener('focus', scheduleRefresh);
      document.removeEventListener('visibilitychange', scheduleRefresh);
      window.clearInterval(pollTimer);
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
    };
  },

  async upsertGroceryMaster(
    user: AppUser,
    input: {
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
    }
  ): Promise<GroceryMasterItem> {
    requireHousehold(user);
    return (await ApiClient.upsertMaster(input)).masterItem;
  },

  async deleteGroceryMaster(user: AppUser, groceryId: string): Promise<void> {
    requireHousehold(user);
    await ApiClient.deleteMaster(groceryId);
  },

  async upsertFreshnessRule(user: AppUser, input: {
    ruleId?: string;
    groceryId: string;
    groceryName: string;
    storageType: StorageLocation;
    estimatedShelfLife: number;
    unit: 'days' | 'weeks' | 'months';
  }): Promise<FreshnessRule> {
    requireHousehold(user);
    return (await ApiClient.upsertFreshnessRule(input)).rule;
  },

  async addPurchaseBatches(
    user: AppUser,
    entries: PurchaseEntryPayload[],
    _masterItems: GroceryMasterItem[],
    _currentInventory: FoodItem[]
  ): Promise<{ createdBatches: FoodItem[]; purchaseLogs: PurchaseLog[] }> {
    requireHousehold(user);
    return ApiClient.addPurchases(entries);
  },

  async updateInventoryBatch(user: AppUser, updated: FoodItem): Promise<void> {
    requireHousehold(user);
    await ApiClient.updateInventory(updated);
  },

  async deleteInventoryBatch(user: AppUser, inventoryId: string): Promise<void> {
    requireHousehold(user);
    await ApiClient.deleteInventory(inventoryId);
  },

  async clearAllInventory(user: AppUser, _inventory: FoodItem[]): Promise<void> {
    requireHousehold(user);
    await ApiClient.clearInventory();
  },

  async loadSampleInventory(
    user: AppUser,
    _masterItems: GroceryMasterItem[],
    _inventory: FoodItem[]
  ): Promise<FoodItem[]> {
    requireHousehold(user);
    return (await ApiClient.loadSampleInventory()).createdBatches;
  },

  async adjustInventoryQuantity(
    user: AppUser,
    input: {
      inventoryItem: FoodItem;
      consumedQuantity: number;
      newlyPurchasedQuantity: number;
      targetQuantity?: number;
      operationType?: StockOperationType;
      date: string;
      notes?: string;
    }
  ): Promise<{ remainingQuantity: number; log: ConsumptionLog }> {
    requireHousehold(user);
    const result = await ApiClient.adjustQuantity(input.inventoryItem.id, {
      consumedQuantity: input.consumedQuantity,
      newlyPurchasedQuantity: input.newlyPurchasedQuantity,
      targetQuantity: input.targetQuantity,
      operationType: input.operationType,
      date: input.date,
      notes: input.notes
    });
    return { remainingQuantity: result.remainingQuantity, log: result.log };
  },

  async recordWasteEvent(
    user: AppUser,
    item: FoodItem,
    quantity: number,
    reason: WasteReason,
    currentDate: string,
    notes?: string,
    operationType?: 'damaged' | 'expired_writeoff'
  ): Promise<WasteRecord> {
    requireHousehold(user);
    return (await ApiClient.recordWaste(item.id, {
      quantityWasted: quantity,
      reason,
      operationType,
      currentDate,
      notes
    })).wasteRecord;
  },

  async addShoppingItem(
    user: AppUser,
    item: Omit<ShoppingItem, 'id' | 'status' | 'addedDate' | 'userId' | 'householdId'>
  ): Promise<ShoppingItem> {
    requireHousehold(user);
    return (await ApiClient.addShoppingItem(item)).item;
  },

  async toggleShoppingItem(user: AppUser, item: ShoppingItem): Promise<ShoppingItem> {
    requireHousehold(user);
    return (await ApiClient.toggleShoppingItem(item.id)).item;
  },

  async deleteShoppingItem(user: AppUser, id: string): Promise<void> {
    requireHousehold(user);
    await ApiClient.deleteShoppingItem(id);
  },

  async addCustomRecipe(user: AppUser, recipe: Omit<Recipe, 'id'>): Promise<Recipe> {
    requireHousehold(user);
    return (await ApiClient.addRecipe(recipe)).recipe;
  },

  async markNotificationRead(user: AppUser, id: string): Promise<void> {
    requireHousehold(user);
    await ApiClient.markNotificationRead(id);
  },

  async markAllNotificationsRead(user: AppUser, ids: string[]): Promise<void> {
    requireHousehold(user);
    await ApiClient.markAllNotificationsRead(ids);
  },

  async runNotificationAndEmailCheck(params: {
    user: AppUser;
    household: HouseholdInfo;
    inventory: FoodItem[];
    existingNotifications: NotificationRecord[];
    members: HouseholdMember[];
    referenceDate: string;
    forceOnDateChange?: boolean;
    manualConfirmSend?: boolean;
    isTestEmail?: boolean;
    minWarningDaysOverride?: number;
  }): Promise<NotificationRunResult> {
    requireHousehold(params.user);
    if (params.isTestEmail) {
      return ApiClient.sendTestEmail({ referenceDate: params.referenceDate, confirmed: true });
    }
    if (params.manualConfirmSend || params.forceOnDateChange) {
      return ApiClient.sendExpiryEmails(params.referenceDate, {
        confirmed: true,
        minWarningDays: params.minWarningDaysOverride
      });
    }
    return ApiClient.runNotificationCheck(params.referenceDate);
  },

  async updateHouseholdSettings(
    user: AppUser,
    _household: HouseholdInfo,
    patch: Partial<Pick<HouseholdInfo, 'name' | 'businessType' | 'maxMembers' | 'currency' | 'referenceDate'>>
  ): Promise<HouseholdInfo> {
    requireHousehold(user);
    return (await ApiClient.updateHouseholdSettings(patch)).household;
  },

  async updateUserPreferences(
    user: AppUser,
    _household: HouseholdInfo,
    patch: Parameters<typeof ApiClient.updatePreferences>[0] & { businessType?: BusinessType }
  ): Promise<AppUser> {
    requireHousehold(user);
    return (await ApiClient.updatePreferences(patch)).user;
  },

  async upsertHouseholdMember(
    user: AppUser,
    input: {
      memberId?: string;
      name: string;
      email: string;
      notificationEmail?: string;
      relation?: string;
      memberRole?: HouseholdMemberRole;
      receiveExpiryAlerts: boolean;
      expiryWarningDays?: number;
      notifyOnDayOfExpiry?: boolean;
      notifyOnExpired?: boolean;
    }
  ): Promise<HouseholdMember> {
    requireHousehold(user);
    return (await ApiClient.upsertMember(input)).member;
  },

  async deleteHouseholdMember(user: AppUser, memberId: string): Promise<void> {
    requireHousehold(user);
    await ApiClient.deleteMember(memberId);
  },

  async joinHouseholdByInviteCode(inviteCode: string): Promise<{
    user: AppUser;
    household: HouseholdInfo;
  }> {
    return ApiClient.joinHousehold(inviteCode);
  },

  async regenerateInviteCode(user: AppUser): Promise<string> {
    requireHousehold(user);
    return (await ApiClient.regenerateInviteCode()).household.inviteCode;
  },

  async resetHouseholdWorkspace(user: AppUser): Promise<void> {
    requireHousehold(user);
    await ApiClient.resetHousehold();
  },

  exportHouseholdSnapshot(snapshot: Record<string, unknown>): Record<string, unknown> {
    return { ...snapshot, exportedAt: new Date().toISOString() };
  }
};
