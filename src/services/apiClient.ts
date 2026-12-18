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

export interface HouseholdStatePayload {
  user: AppUser;
  household: HouseholdInfo;
  members: HouseholdMember[];
  masterItems: GroceryMasterItem[];
  freshnessRules: FreshnessRule[];
  foodItems: FoodItem[];
  purchaseLogs: PurchaseLog[];
  consumptionLogs: ConsumptionLog[];
  wasteRecords: WasteRecord[];
  shoppingItems: ShoppingItem[];
  notifications: NotificationRecord[];
  emailLogs: EmailDispatchLog[];
  smsLogs: SmsDispatchLog[];
  customRecipes: Recipe[];
  emailSystemStatus: EmailSystemStatus;
  smsSystemStatus: SmsSystemStatus;
  referenceDate: string;
}

export interface PurchaseEntryPayload {
  groceryId?: string;
  groceryName: string;
  category: FoodCategory;
  brand?: string;
  barcode?: string;
  batchNumber?: string;
  supplierName?: string;
  quantity: number;
  purchasedQuantity?: number;
  unit: string;
  purchaseDate: string;
  manufacturingDate?: string;
  expiryDate: string;
  expirySource: 'manufacturer' | 'estimated';
  storageLocation: StorageLocation;
  unitPrice?: number;
  price: number;
  sellingPrice?: number;
  lowStockThreshold?: number;
  excessStockThreshold?: number;
  notes?: string;
}

export interface RegisterPayload {
  mode: 'create' | 'join';
  name: string;
  email: string;
  notificationEmail?: string;
  password: string;
  relation?: string;
  householdName?: string;
  businessType?: BusinessType;
  householdSize?: number;
  currency?: string;
  expiryWarningDays?: number;
  additionalMemberEmails?: string[];
  inviteCode?: string;
}

export interface NotificationRunResult {
  createdNotifications: NotificationRecord[];
  dispatchedEmails: EmailDispatchLog[];
  dispatchedSms?: SmsDispatchLog[];
  emailSystemConfigured?: boolean;
  smsSystemConfigured?: boolean;
  gmailAuthExpired?: boolean;
  pendingAlertsCount?: number;
  summary: {
    activeMembersCount: number;
    enabledMembersCount: number;
    itemsDueCount: number;
    emailsSentCount: number;
    emailsQueuedNoSmtpCount: number;
    emailsFailedCount: number;
    smsAcceptedCount?: number;
    smsFailedCount?: number;
    smsQueuedNoProviderCount?: number;
    smsSkippedInvalidPhoneCount?: number;
  };
}

// Configurable backend API base URL (empty string = same-origin HTTPS in production/preview)
export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');
  return configured;
}

export function buildApiUrl(path: string): string {
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

// Keep the short-lived API token in memory; the HttpOnly cookie restores sessions after reload.
let inMemoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'FreshTrack');
  if (inMemoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }

  const res = await fetch(buildApiUrl(path), {
    ...init,
    headers,
    credentials: 'include'
  });

  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    if (res.status === 401) {
      inMemoryAuthToken = null;
    }
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }

  return data as T;
}

export const ApiClient = {
  async health(): Promise<{
    ok: boolean;
    storageMode: string;
    emailSystemStatus: EmailSystemStatus;
    smsSystemStatus: SmsSystemStatus;
  }> {
    return apiFetch('/api/health');
  },

  async register(payload: RegisterPayload): Promise<{
    success: boolean;
    user: AppUser;
    household: HouseholdInfo;
    inviteCode?: string;
    token?: string;
    message: string;
  }> {
    const result = await apiFetch<{
      success: boolean;
      user: AppUser;
      household: HouseholdInfo;
      inviteCode?: string;
      token?: string;
      message: string;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (result.token) setAuthToken(result.token);
    return result;
  },

  async checkEmailRegistered(email: string): Promise<{ registered: boolean }> {
    return apiFetch('/api/auth/check-email-registered', {
      method: 'POST',
      body: JSON.stringify({ email })
    });
  },

  async login(
    email: string,
    password: string,
    inviteCode?: string
  ): Promise<{ token: string; user: AppUser; household: HouseholdInfo }> {
    const res = await apiFetch<{ token: string; user: AppUser; household: HouseholdInfo }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password, inviteCode })
      }
    );
    setAuthToken(res.token || null);
    return res;
  },

  async generateRecoveryCodes(currentPassword: string): Promise<{ codes: string[]; message: string }> {
    return apiFetch('/api/auth/recovery-codes', {
      method: 'POST',
      body: JSON.stringify({ currentPassword })
    });
  },

  async recoverPassword(
    email: string,
    recoveryCode: string,
    password: string,
    confirmPassword: string
  ): Promise<{ message: string }> {
    const result = await apiFetch<{ message: string }>('/api/auth/recover-password', {
      method: 'POST',
      body: JSON.stringify({ email, recoveryCode, password, confirmPassword })
    });
    setAuthToken(null);
    return result;
  },

  async logout(): Promise<void> {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', body: '{}' });
    } finally {
      setAuthToken(null);
    }
  },

  async me(): Promise<{ user: AppUser; household: HouseholdInfo }> {
    return apiFetch('/api/auth/me');
  },

  async getHouseholdState(): Promise<HouseholdStatePayload> {
    return apiFetch('/api/household/state');
  },

  async joinHousehold(inviteCode: string): Promise<{
    token?: string;
    user: AppUser;
    household: HouseholdInfo;
  }> {
    const res = await apiFetch<{ token?: string; user: AppUser; household: HouseholdInfo }>(
      '/api/household/join',
      {
        method: 'POST',
        body: JSON.stringify({ inviteCode })
      }
    );
    if (res.token) setAuthToken(res.token);
    return res;
  },

  async regenerateInviteCode(): Promise<{ household: HouseholdInfo }> {
    return apiFetch('/api/household/invite-code/regenerate', {
      method: 'POST',
      body: '{}'
    });
  },

  async updateHouseholdSettings(patch: {
    name?: string;
    businessType?: BusinessType;
    maxMembers?: number;
    currency?: string;
    referenceDate?: string;
  }): Promise<{ household: HouseholdInfo; emailResult?: NotificationRunResult | null }> {
    return apiFetch('/api/household/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch)
    });
  },

  async updatePreferences(payload: {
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
  }): Promise<{ user: AppUser; household: HouseholdInfo; emailResult?: NotificationRunResult | null }> {
    return apiFetch('/api/profile/preferences', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
  },

  async upsertMember(input: {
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
  }): Promise<{ member: HouseholdMember }> {
    return apiFetch('/api/household/members', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  async deleteMember(memberId: string): Promise<void> {
    await apiFetch(`/api/household/members/${encodeURIComponent(memberId)}`, {
      method: 'DELETE'
    });
  },

  async upsertMaster(input: {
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
  }): Promise<{ masterItem: GroceryMasterItem }> {
    return apiFetch('/api/master', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  async deleteMaster(groceryId: string): Promise<void> {
    await apiFetch(`/api/master/${encodeURIComponent(groceryId)}`, {
      method: 'DELETE'
    });
  },

  async upsertFreshnessRule(input: {
    ruleId?: string;
    groceryId: string;
    groceryName: string;
    storageType: StorageLocation;
    estimatedShelfLife: number;
    unit: 'days' | 'weeks' | 'months';
  }): Promise<{ rule: FreshnessRule }> {
    return apiFetch('/api/freshness-rules', {
      method: 'PUT',
      body: JSON.stringify(input)
    });
  },

  async addPurchases(entries: PurchaseEntryPayload[]): Promise<{
    createdBatches: FoodItem[];
    purchaseLogs: PurchaseLog[];
    emailResult?: NotificationRunResult | null;
  }> {
    return apiFetch('/api/purchases', {
      method: 'POST',
      body: JSON.stringify({ entries })
    });
  },

  async updateInventory(item: FoodItem): Promise<{ item: FoodItem; emailResult?: NotificationRunResult | null }> {
    return apiFetch(`/api/inventory/${encodeURIComponent(item.id)}`, {
      method: 'PUT',
      body: JSON.stringify(item)
    });
  },

  async deleteInventory(id: string): Promise<void> {
    await apiFetch(`/api/inventory/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  async clearInventory(): Promise<void> {
    await apiFetch('/api/inventory/clear', {
      method: 'POST',
      body: '{}'
    });
  },

  async loadSampleInventory(): Promise<{ createdBatches: FoodItem[]; emailResult?: NotificationRunResult | null }> {
    return apiFetch('/api/inventory/load-sample', {
      method: 'POST',
      body: '{}'
    });
  },

  async adjustQuantity(
    inventoryId: string,
    payload: {
      consumedQuantity: number;
      newlyPurchasedQuantity: number;
      targetQuantity?: number;
      operationType?: StockOperationType;
      date: string;
      notes?: string;
    }
  ): Promise<{ remainingQuantity: number; log: ConsumptionLog; item: FoodItem; emailResult?: NotificationRunResult | null }> {
    return apiFetch(`/api/inventory/${encodeURIComponent(inventoryId)}/adjust`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async recordWaste(
    inventoryId: string,
    payload: {
      quantityWasted: number;
      reason: WasteReason;
      operationType?: 'damaged' | 'expired_writeoff';
      currentDate: string;
      notes?: string;
    }
  ): Promise<{ wasteRecord: WasteRecord }> {
    return apiFetch(`/api/inventory/${encodeURIComponent(inventoryId)}/waste`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async addShoppingItem(
    item: Omit<ShoppingItem, 'id' | 'status' | 'addedDate' | 'userId'>
  ): Promise<{ item: ShoppingItem }> {
    return apiFetch('/api/shopping', {
      method: 'POST',
      body: JSON.stringify(item)
    });
  },

  async toggleShoppingItem(id: string): Promise<{ item: ShoppingItem }> {
    return apiFetch(`/api/shopping/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
      body: '{}'
    });
  },

  async deleteShoppingItem(id: string): Promise<void> {
    await apiFetch(`/api/shopping/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  async addRecipe(recipe: Omit<Recipe, 'id'>): Promise<{ recipe: Recipe }> {
    return apiFetch('/api/recipes', {
      method: 'POST',
      body: JSON.stringify(recipe)
    });
  },

  async markNotificationRead(id: string): Promise<void> {
    await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
      body: '{}'
    });
  },

  async markAllNotificationsRead(ids: string[]): Promise<void> {
    await apiFetch('/api/notifications/read-all', {
      method: 'POST',
      body: JSON.stringify({ ids })
    });
  },

  async runNotificationCheck(referenceDate?: string): Promise<NotificationRunResult> {
    return apiFetch('/api/notifications/check', {
      method: 'POST',
      body: JSON.stringify({ referenceDate })
    });
  },

  async sendExpiryEmails(
    referenceDate?: string,
    options?: { confirmed?: boolean; minWarningDays?: number }
  ): Promise<NotificationRunResult> {
    return apiFetch('/api/notifications/send-email', {
      method: 'POST',
      body: JSON.stringify({
        referenceDate,
        confirmed: options?.confirmed ?? true,
        minWarningDays: options?.minWarningDays
      })
    });
  },

  async sendTestEmail(options: {
    referenceDate?: string;
    confirmed: boolean;
  }): Promise<NotificationRunResult> {
    return apiFetch('/api/notifications/send-test-email', {
      method: 'POST',
      body: JSON.stringify({
        referenceDate: options.referenceDate,
        confirmed: options.confirmed
      })
    });
  },

  async resetHousehold(): Promise<void> {
    await apiFetch('/api/household/reset', {
      method: 'POST',
      body: '{}'
    });
  },

  async exportHousehold(): Promise<Record<string, unknown>> {
    return apiFetch('/api/household/export');
  },

  // Streaming SSE connection supporting both HttpOnly cookies and in-memory Bearer token
  subscribeHouseholdEvents(
    onUpdate: (event: { resource: string; actor: string; at: string }) => void
  ): () => void {
    let closed = false;
    let controller = new AbortController();
    let reconnectTimer: number | null = null;

    const connect = async () => {
      if (closed) return;
      controller = new AbortController();
      try {
        const headers = new Headers({
          Accept: 'text/event-stream',
          'X-Requested-With': 'FreshTrack'
        });
        if (inMemoryAuthToken) {
          headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
        }
        const res = await fetch(buildApiUrl('/api/events'), {
          headers,
          credentials: 'include',
          signal: controller.signal
        });
        if (!res.ok || !res.body) {
          throw new Error(`SSE status ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let currentEvent = 'message';

        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split('\n\n');
          buffer = chunks.pop() || '';
          for (const chunk of chunks) {
            const lines = chunk.split('\n');
            let dataStr = '';
            currentEvent = 'message';
            for (const line of lines) {
              if (line.startsWith('event:')) {
                currentEvent = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataStr += line.slice(5).trim();
              }
            }
            if (currentEvent === 'household_update' && dataStr) {
              try {
                onUpdate(JSON.parse(dataStr));
              } catch {
                // ignore malformed SSE chunk
              }
            }
          }
        }
      } catch {
        // Reconnect cleanly after brief backoff
      }

      if (!closed) {
        reconnectTimer = window.setTimeout(() => {
          connect();
        }, 4000);
      }
    };

    connect();

    return () => {
      closed = true;
      controller.abort();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
    };
  }
};
