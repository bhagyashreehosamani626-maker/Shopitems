import {
  FoodItem,
  WasteRecord,
  ShoppingItem,
  Recipe,
  AppUser,
  AppNotification,
  GroceryMasterItem,
  FreshnessRule,
  PurchaseLog,
  ConsumptionLog,
  NotificationRecord,
  HouseholdMember
} from '../types';
import {
  INITIAL_USER,
  INITIAL_FOOD_ITEMS,
  SAMPLE_PRESET_FOOD_ITEMS,
  INITIAL_WASTE_RECORDS,
  INITIAL_SHOPPING_ITEMS,
  INITIAL_RECIPES,
  SIMULATED_TODAY
} from '../data/mockData';
import {
  buildSeedMasterItems,
  buildSeedFreshnessRules
} from '../data/masterDefaults';
import { calculateDaysRemaining } from '../utils/expiryCalculator';

const STORAGE_KEYS = {
  USER: 'freshtrack_user_v1',
  AUTH_SESSION: 'freshtrack_auth_session_v1',
  REGISTERED_USERS: 'freshtrack_registered_users_v1',
  HOUSEHOLD_MEMBERS: 'freshtrack_household_members_v1',
  FOOD_ITEMS: 'freshtrack_food_items_v2',
  WASTE_RECORDS: 'freshtrack_waste_records_v1',
  SHOPPING_ITEMS: 'freshtrack_shopping_items_v1',
  RECIPES: 'freshtrack_recipes_v1',
  CURRENT_DATE: 'freshtrack_current_date_v1',
  USE_SIMULATED_DATE: 'freshtrack_use_simulated_date_v1',
  GROCERY_MASTER: 'freshtrack_grocery_master_v1',
  FRESHNESS_RULES: 'freshtrack_freshness_rules_v1',
  PURCHASE_LOGS: 'freshtrack_purchase_logs_v1',
  CONSUMPTION_LOGS: 'freshtrack_consumption_logs_v1',
  NOTIFICATIONS: 'freshtrack_notifications_v1',
  SEEDED_DEFAULT_MEMBERS: 'freshtrack_seeded_default_members_v1'
};

export interface RegisteredAccountUser extends AppUser {
  password?: string;
  relation?: string;
}

const DEMO_ACCOUNT_IDS = new Set(['usr_divya_01', 'usr_divya_goudar', 'usr_bhagya_01']);
const LEGACY_PLACEHOLDER_EMAILS = new Set([
  'divya@gmail.com',
  'bhagyashreehosamani626@household.local',
  'bhagya@household.local'
]);
const DEFAULT_HOUSEHOLD_MEMBERS: Array<{ name: string; email: string; relation: string }> = [
  {
    name: 'Divya Goudar',
    email: 'divyagoudardivyagoudar@gmail.com',
    relation: 'Primary Household Member'
  },
  {
    name: 'Bhagyashree Hosamani',
    email: 'bhagyashreehosamani626@gmail.com',
    relation: 'Household Member'
  }
];

function safeGet<T>(key: string, fallback: T): T {
  try {
    const item = localStorage.getItem(key);
    return item !== null ? JSON.parse(item) : fallback;
  } catch (err) {
    console.error(`Error reading key ${key} from storage:`, err);
    return fallback;
  }
}

function safeSet<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`Error writing key ${key} to storage:`, err);
  }
}

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function resolveScopeUid(explicitUserId?: string): string {
  if (explicitUserId) return explicitUserId;
  const session = safeGet<AppUser | null>(STORAGE_KEYS.AUTH_SESSION, null);
  return session?.id || '';
}

function readScopedList<T extends { userId?: string }>(key: string, userId?: string): T[] {
  const uid = resolveScopeUid(userId);
  if (!uid) return [];
  const all = safeGet<T[]>(key, []);
  return all.filter(item => item.userId === uid);
}

function writeScopedList<T extends { userId?: string }>(
  key: string,
  items: T[],
  userId?: string
): void {
  const uid = resolveScopeUid(userId);
  if (!uid) return;
  const all = safeGet<T[]>(key, []);
  const others = all.filter(item => item.userId && item.userId !== uid);
  const stamped = items.map(item => ({ ...item, userId: uid }));
  safeSet(key, [...others, ...stamped]);
}

export const StorageService = {
  // Authentication & Session
  getAuthSession(): AppUser | null {
    const session = safeGet<AppUser | null>(STORAGE_KEYS.AUTH_SESSION, null);
    if (!session) return null;
    // Enforce household-only sessions
    if (session.role !== 'Household') {
      return { ...session, role: 'Household' };
    }
    return session;
  },

  setAuthSession(user: AppUser | null): void {
    if (user) {
      const householdUser: AppUser = { ...user, role: 'Household' };
      safeSet(STORAGE_KEYS.AUTH_SESSION, householdUser);
      safeSet(STORAGE_KEYS.USER, householdUser);
    } else {
      try {
        localStorage.removeItem(STORAGE_KEYS.AUTH_SESSION);
      } catch (e) {
        console.error(e);
      }
    }
  },

  getRegisteredUsers(): RegisteredAccountUser[] {
    const stored = safeGet<RegisteredAccountUser[] | null>(STORAGE_KEYS.REGISTERED_USERS, null);
    if (!stored) return [];
    const cleaned = stored.filter(
      a =>
        a.role === 'Household' &&
        !DEMO_ACCOUNT_IDS.has(a.id) &&
        !LEGACY_PLACEHOLDER_EMAILS.has(a.email.trim().toLowerCase())
    );
    if (cleaned.length !== stored.length) {
      safeSet(STORAGE_KEYS.REGISTERED_USERS, cleaned);
    }
    return cleaned;
  },

  getHouseholdMembers(userId = ''): HouseholdMember[] {
    const targetUserId = resolveScopeUid(userId);
    if (!targetUserId) return [];
    const stored = safeGet<HouseholdMember[] | null>(STORAGE_KEYS.HOUSEHOLD_MEMBERS, null);
    const allStored: HouseholdMember[] = stored
      ? stored.filter(
          m =>
            !m.memberId.startsWith('hm_def_') &&
            !LEGACY_PLACEHOLDER_EMAILS.has(m.email.trim().toLowerCase())
        )
      : [];
    if (stored && allStored.length !== stored.length) {
      safeSet(STORAGE_KEYS.HOUSEHOLD_MEMBERS, allStored);
    }

    return allStored.filter(m => m.userId === targetUserId);
  },

  saveHouseholdMembers(members: HouseholdMember[], userId?: string): void {
    const targetUserId = resolveScopeUid(userId || members[0]?.userId);
    if (!targetUserId) {
      return;
    }
    const all = safeGet<HouseholdMember[]>(STORAGE_KEYS.HOUSEHOLD_MEMBERS, []);
    const others = all.filter(m => m.userId && m.userId !== targetUserId);
    const stamped = members.map(m => ({ ...m, userId: targetUserId }));
    safeSet(STORAGE_KEYS.HOUSEHOLD_MEMBERS, [...others, ...stamped]);
  },

  ensureHouseholdMemberEmail(
    userId: string,
    name: string,
    email: string,
    relation = 'Household Member',
    maxMembers?: number
  ): HouseholdMember[] {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || cleanEmail.endsWith('.local')) return this.getHouseholdMembers(userId);
    const list = this.getHouseholdMembers(userId);
    const existing = list.find(m => m.email.toLowerCase() === cleanEmail);
    if (existing) {
      return list;
    }
    if (maxMembers !== undefined && list.length >= maxMembers) {
      return list;
    }
    const newMember: HouseholdMember = {
      memberId: `hm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      userId,
      name: name.trim() || cleanEmail.split('@')[0],
      email: cleanEmail,
      relation,
      receiveExpiryAlerts: true,
      addedDate: todayIsoDate()
    };
    const next = [...list, newMember];
    this.saveHouseholdMembers(next, userId);
    return next;
  },

  findRegisteredHouseholdByEmail(email: string): {
    owner: RegisteredAccountUser;
    member?: HouseholdMember;
  } | null {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return null;
    const accounts = this.getRegisteredUsers();

    const directOwner = accounts.find(a => a.email.toLowerCase() === cleanEmail);
    if (directOwner) {
      const members = this.getHouseholdMembers(directOwner.id);
      const member = members.find(m => m.email.toLowerCase() === cleanEmail);
      return { owner: directOwner, member };
    }

    const accountById = new Map(accounts.map(a => [a.id, a]));
    const allMembers = safeGet<HouseholdMember[]>(STORAGE_KEYS.HOUSEHOLD_MEMBERS, []);
    const matchedMember = allMembers.find(
      m => m.email.trim().toLowerCase() === cleanEmail && accountById.has(m.userId)
    );
    if (matchedMember) {
      const owner = accountById.get(matchedMember.userId);
      if (owner) {
        return { owner, member: matchedMember };
      }
    }

    return null;
  },

  loginWithRegisteredGoogleEmail(
    email: string,
    displayName?: string | null,
    avatarUrl?: string | null
  ): { success: boolean; user?: AppUser; error?: string } {
    const cleanEmail = email.trim().toLowerCase();
    const match = this.findRegisteredHouseholdByEmail(cleanEmail);
    if (!match) {
      return {
        success: false,
        error: `Access denied: ${cleanEmail} is not a registered household member. Only registered members can access this app. Please register your household first.`
      };
    }

    const { owner, member } = match;
    const appUser: AppUser = {
      id: owner.id,
      name: member?.name || displayName?.trim() || owner.name,
      email: cleanEmail,
      role: 'Household',
      householdSize: owner.householdSize,
      currency: owner.currency,
      expiryWarningDays: owner.expiryWarningDays,
      lowStockThreshold: owner.lowStockThreshold ?? 1,
      notifyOnDayOfExpiry: owner.notifyOnDayOfExpiry,
      browserNotificationsEnabled: owner.browserNotificationsEnabled ?? false,
      avatar: avatarUrl || owner.avatar,
      authProvider: 'local'
    };

    this.ensureHouseholdMemberEmail(
      appUser.id,
      appUser.name,
      appUser.email,
      member?.relation || owner.relation || 'Household Member',
      appUser.householdSize
    );
    this.setAuthSession(appUser);
    return { success: true, user: appUser };
  },

  login(email: string, password?: string): { success: boolean; user?: AppUser; error?: string } {
    const cleanEmail = email.trim().toLowerCase();
    const match = this.findRegisteredHouseholdByEmail(cleanEmail);

    if (!match) {
      return {
        success: false,
        error: 'Access denied: this email is not registered. Only registered household members can sign in. Please register first.'
      };
    }

    const { owner, member } = match;
    if (!password || !owner.password || owner.password !== password) {
      return { success: false, error: 'Incorrect password. Please try again.' };
    }

    const appUser: AppUser = {
      id: owner.id,
      name: member?.name || owner.name,
      email: cleanEmail,
      role: 'Household',
      householdSize: owner.householdSize,
      currency: owner.currency,
      expiryWarningDays: owner.expiryWarningDays,
      lowStockThreshold: owner.lowStockThreshold ?? 1,
      notifyOnDayOfExpiry: owner.notifyOnDayOfExpiry,
      browserNotificationsEnabled: owner.browserNotificationsEnabled ?? false,
      avatar: owner.avatar,
      authProvider: 'local'
    };
    this.ensureHouseholdMemberEmail(
      appUser.id,
      appUser.name,
      appUser.email,
      member?.relation || owner.relation || 'Household Member',
      appUser.householdSize
    );
    this.setAuthSession(appUser);
    return { success: true, user: appUser };
  },

  register(userData: {
    name: string;
    email: string;
    password?: string;
    relation?: string;
    role?: 'Household' | 'Shared Apartment' | 'Hostel' | 'Restaurant';
    householdSize: number;
    currency: string;
    expiryWarningDays: number;
    additionalMemberEmails?: string[];
  }): { success: boolean; user?: AppUser; error?: string } {
    const cleanEmail = userData.email.trim().toLowerCase();
    const accounts = this.getRegisteredUsers();
    const maxMembers = Math.max(1, Math.min(25, Number(userData.householdSize) || 1));

    const alreadyExists = accounts.some(a => a.email.toLowerCase() === cleanEmail);
    if (alreadyExists) {
      return {
        success: false,
        error: 'This email is already registered. Please sign in with your registered email and password.'
      };
    }

    if (!userData.password || userData.password.length < 4) {
      return {
        success: false,
        error: 'Please enter a password of at least 4 characters.'
      };
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return {
        success: false,
        error: 'Please enter a valid primary household member email address.'
      };
    }

    const seenEmails = new Set<string>([cleanEmail]);
    const uniqueExtraEmails: string[] = [];
    for (const rawExtra of userData.additionalMemberEmails || []) {
      const cleanExtra = rawExtra.trim().toLowerCase();
      if (!cleanExtra) continue;
      if (!emailRegex.test(cleanExtra)) {
        return {
          success: false,
          error: `Invalid household member email format: "${cleanExtra}".`
        };
      }
      if (seenEmails.has(cleanExtra)) {
        return {
          success: false,
          error: `Duplicate household member email "${cleanExtra}". Each member must have a unique email.`
        };
      }
      seenEmails.add(cleanExtra);
      uniqueExtraEmails.push(cleanExtra);
    }

    if (1 + uniqueExtraEmails.length > maxMembers) {
      return {
        success: false,
        error: `You selected ${maxMembers} household member(s). You can connect at most ${maxMembers} member email(s) including your own.`
      };
    }

    const newUser: AppUser = {
      id: `usr_${Date.now()}`,
      name: userData.name.trim(),
      email: cleanEmail,
      role: 'Household',
      householdSize: maxMembers,
      currency: userData.currency || '₹',
      expiryWarningDays: userData.expiryWarningDays || 1,
      lowStockThreshold: 1,
      notifyOnDayOfExpiry: true,
      browserNotificationsEnabled: false,
      avatar: '/assets/aistudio/WhatsApp_Image_2026-12-03_at_9.44.13_PM_8e880a32.jpeg',
      authProvider: 'local'
    };

    const accountRecord: RegisteredAccountUser = {
      ...newUser,
      password: userData.password,
      relation: userData.relation?.trim() || 'Primary Household Member'
    };

    accounts.push(accountRecord);
    safeSet(STORAGE_KEYS.REGISTERED_USERS, accounts);

    // Connect ONLY the primary registrant and the entered additional member emails (capped to householdSize)
    const today = todayIsoDate();
    const initialMembers: HouseholdMember[] = [
      {
        memberId: `hm_${Date.now()}_1`,
        userId: newUser.id,
        name: newUser.name,
        email: newUser.email,
        relation: userData.relation?.trim() || 'Primary Household Member',
        receiveExpiryAlerts: true,
        addedDate: today
      }
    ];

    uniqueExtraEmails.forEach((cleanExtra, idx) => {
      const derived = cleanExtra.split('@')[0].replace(/[._-]/g, ' ');
      const display = derived.charAt(0).toUpperCase() + derived.slice(1);
      initialMembers.push({
        memberId: `hm_${Date.now()}_${idx + 2}`,
        userId: newUser.id,
        name: display,
        email: cleanExtra,
        relation: 'Household Member',
        receiveExpiryAlerts: true,
        addedDate: today
      });
    });

    this.saveHouseholdMembers(initialMembers, newUser.id);
    return { success: true, user: newUser };
  },

  logout(): void {
    this.setAuthSession(null);
  },

  // Current Date Management
  getCurrentDate(): string {
    const useSimulated = safeGet<boolean>(STORAGE_KEYS.USE_SIMULATED_DATE, false);
    if (useSimulated) {
      return safeGet<string>(STORAGE_KEYS.CURRENT_DATE, SIMULATED_TODAY);
    }
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  },

  setCurrentDate(dateStr: string): void {
    safeSet(STORAGE_KEYS.CURRENT_DATE, dateStr);
    safeSet(STORAGE_KEYS.USE_SIMULATED_DATE, true);
  },

  isUsingSimulatedDate(): boolean {
    return safeGet<boolean>(STORAGE_KEYS.USE_SIMULATED_DATE, false);
  },

  setUseSimulatedDate(val: boolean): void {
    safeSet(STORAGE_KEYS.USE_SIMULATED_DATE, val);
  },

  // User Profile
  getUser(): AppUser {
    const session = this.getAuthSession();
    if (session) return session;
    return safeGet<AppUser>(STORAGE_KEYS.USER, INITIAL_USER);
  },

  setUser(user: AppUser): void {
    safeSet(STORAGE_KEYS.USER, user);
    safeSet(STORAGE_KEYS.AUTH_SESSION, user);
    const accounts = this.getRegisteredUsers();
    const idx = accounts.findIndex(a => a.id === user.id);
    if (idx !== -1) {
      accounts[idx] = {
        ...accounts[idx],
        householdSize: user.householdSize,
        currency: user.currency,
        expiryWarningDays: user.expiryWarningDays,
        lowStockThreshold: user.lowStockThreshold,
        notifyOnDayOfExpiry: user.notifyOnDayOfExpiry,
        browserNotificationsEnabled: user.browserNotificationsEnabled,
        avatar: user.avatar
      };
      safeSet(STORAGE_KEYS.REGISTERED_USERS, accounts);
    }
  },

  // Food Items (strictly scoped per household userId)
  getFoodItems(userId?: string): FoodItem[] {
    return readScopedList<FoodItem>(STORAGE_KEYS.FOOD_ITEMS, userId);
  },

  saveFoodItems(items: FoodItem[], userId?: string): void {
    writeScopedList<FoodItem>(STORAGE_KEYS.FOOD_ITEMS, items, userId);
  },

  addFoodItem(item: Omit<FoodItem, 'id' | 'status'>): FoodItem {
    const uid = resolveScopeUid(item.userId);
    const items = this.getFoodItems(uid);
    const newItem: FoodItem = {
      ...item,
      userId: uid,
      id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      status: 'active'
    };
    items.unshift(newItem);
    this.saveFoodItems(items, uid);
    return newItem;
  },

  updateFoodItem(updated: FoodItem): void {
    const uid = resolveScopeUid(updated.userId);
    const items = this.getFoodItems(uid);
    const idx = items.findIndex(i => i.id === updated.id);
    if (idx !== -1) {
      items[idx] = { ...updated, userId: uid };
      this.saveFoodItems(items, uid);
    }
  },

  deleteFoodItem(id: string, userId?: string): void {
    const uid = resolveScopeUid(userId);
    const items = this.getFoodItems(uid).filter(i => i.id !== id);
    this.saveFoodItems(items, uid);
  },

  clearAllFoodItems(userId?: string): void {
    this.saveFoodItems([], userId);
  },

  loadSampleFoodItems(userId?: string): void {
    const uid = resolveScopeUid(userId);
    if (!uid) return;
    const stamped = SAMPLE_PRESET_FOOD_ITEMS.map(item => ({ ...item, userId: uid }));
    this.saveFoodItems(stamped, uid);
  },

  consumeFoodItem(id: string, quantityUsed: number, userId?: string): { fullyConsumed: boolean; updatedItem?: FoodItem } {
    const uid = resolveScopeUid(userId);
    const items = this.getFoodItems(uid);
    const item = items.find(i => i.id === id);
    if (!item) return { fullyConsumed: false };

    if (quantityUsed >= item.quantity) {
      item.quantity = 0;
      item.status = 'consumed';
      item.consumedDate = this.getCurrentDate();
      this.saveFoodItems(items, uid);
      return { fullyConsumed: true, updatedItem: item };
    } else {
      item.quantity = Number((item.quantity - quantityUsed).toFixed(2));
      this.saveFoodItems(items, uid);
      return { fullyConsumed: false, updatedItem: item };
    }
  },

  markItemAsWasted(
    item: FoodItem,
    quantityWasted: number,
    reason: WasteRecord['reason'],
    notes?: string
  ): WasteRecord {
    const uid = resolveScopeUid(item.userId);
    const currentDate = this.getCurrentDate();
    const costRatio = Math.min(1, quantityWasted / (item.quantity || 1));
    const estimatedValue = Math.round(item.price * costRatio);

    const wasteRecord: WasteRecord = {
      id: `waste_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      userId: uid,
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      quantity: quantityWasted,
      unit: item.unit,
      reason,
      estimatedValue,
      wastedDate: currentDate,
      notes: notes || `Wasted from inventory on ${currentDate}`
    };

    const wasteList = this.getWasteRecords(uid);
    wasteList.unshift(wasteRecord);
    this.saveWasteRecords(wasteList, uid);

    if (quantityWasted >= item.quantity) {
      item.quantity = 0;
      item.status = 'wasted';
      this.updateFoodItem({ ...item, userId: uid });
    } else {
      item.quantity = Number((item.quantity - quantityWasted).toFixed(2));
      this.updateFoodItem({ ...item, userId: uid });
    }

    return wasteRecord;
  },

  // Grocery Master List (scoped per household userId)
  getMasterItems(userId: string): GroceryMasterItem[] {
    const uid = resolveScopeUid(userId);
    if (!uid) return [];
    const all = safeGet<GroceryMasterItem[]>(STORAGE_KEYS.GROCERY_MASTER, []);
    const userItems = all.filter(m => m.userId === uid);
    if (userItems.length === 0) {
      const seeded = buildSeedMasterItems(uid);
      const others = all.filter(m => m.userId && m.userId !== uid);
      safeSet(STORAGE_KEYS.GROCERY_MASTER, [...others, ...seeded]);
      return seeded;
    }
    return userItems;
  },

  saveMasterItems(items: GroceryMasterItem[], userId?: string): void {
    writeScopedList<GroceryMasterItem>(STORAGE_KEYS.GROCERY_MASTER, items, userId);
  },

  // Freshness Rules (scoped per household userId)
  getFreshnessRules(userId: string): FreshnessRule[] {
    const uid = resolveScopeUid(userId);
    if (!uid) return [];
    const all = safeGet<FreshnessRule[]>(STORAGE_KEYS.FRESHNESS_RULES, []);
    const userRules = all.filter(r => r.userId === uid);
    if (userRules.length === 0) {
      const seeded = buildSeedFreshnessRules(uid);
      const others = all.filter(r => r.userId && r.userId !== uid);
      safeSet(STORAGE_KEYS.FRESHNESS_RULES, [...others, ...seeded]);
      return seeded;
    }
    return userRules;
  },

  saveFreshnessRules(rules: FreshnessRule[], userId?: string): void {
    writeScopedList<FreshnessRule>(STORAGE_KEYS.FRESHNESS_RULES, rules, userId);
  },

  // Purchase Logs (scoped per household userId)
  getPurchaseLogs(userId?: string): PurchaseLog[] {
    return readScopedList<PurchaseLog>(STORAGE_KEYS.PURCHASE_LOGS, userId);
  },

  savePurchaseLogs(logs: PurchaseLog[], userId?: string): void {
    writeScopedList<PurchaseLog>(STORAGE_KEYS.PURCHASE_LOGS, logs, userId);
  },

  // Consumption Logs (scoped per household userId)
  getConsumptionLogs(userId?: string): ConsumptionLog[] {
    return readScopedList<ConsumptionLog>(STORAGE_KEYS.CONSUMPTION_LOGS, userId);
  },

  saveConsumptionLogs(logs: ConsumptionLog[], userId?: string): void {
    writeScopedList<ConsumptionLog>(STORAGE_KEYS.CONSUMPTION_LOGS, logs, userId);
  },

  // Persistent Notifications (scoped per household userId)
  getNotificationRecords(userId?: string): NotificationRecord[] {
    return readScopedList<NotificationRecord>(STORAGE_KEYS.NOTIFICATIONS, userId);
  },

  saveNotificationRecords(records: NotificationRecord[], userId?: string): void {
    writeScopedList<NotificationRecord>(STORAGE_KEYS.NOTIFICATIONS, records, userId);
  },

  // Waste Records (scoped per household userId, starts empty for each new household)
  getWasteRecords(userId?: string): WasteRecord[] {
    return readScopedList<WasteRecord>(STORAGE_KEYS.WASTE_RECORDS, userId);
  },

  saveWasteRecords(records: WasteRecord[], userId?: string): void {
    writeScopedList<WasteRecord>(STORAGE_KEYS.WASTE_RECORDS, records, userId);
  },

  addWasteRecord(record: Omit<WasteRecord, 'id'>): WasteRecord {
    const uid = resolveScopeUid(record.userId);
    const records = this.getWasteRecords(uid);
    const newRecord: WasteRecord = {
      ...record,
      userId: uid,
      id: `waste_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`
    };
    records.unshift(newRecord);
    this.saveWasteRecords(records, uid);
    return newRecord;
  },

  // Shopping Items (scoped per household userId, starts empty for each new household)
  getShoppingItems(userId?: string): ShoppingItem[] {
    return readScopedList<ShoppingItem>(STORAGE_KEYS.SHOPPING_ITEMS, userId);
  },

  saveShoppingItems(items: ShoppingItem[], userId?: string): void {
    writeScopedList<ShoppingItem>(STORAGE_KEYS.SHOPPING_ITEMS, items, userId);
  },

  addShoppingItem(item: Omit<ShoppingItem, 'id' | 'status' | 'addedDate'>): ShoppingItem {
    const uid = resolveScopeUid(item.userId);
    const items = this.getShoppingItems(uid);
    const newItem: ShoppingItem = {
      ...item,
      userId: uid,
      id: `shop_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      status: 'pending',
      addedDate: this.getCurrentDate()
    };
    items.unshift(newItem);
    this.saveShoppingItems(items, uid);
    return newItem;
  },

  toggleShoppingItem(id: string, userId?: string): void {
    const uid = resolveScopeUid(userId);
    const items = this.getShoppingItems(uid);
    const target = items.find(i => i.id === id);
    if (target) {
      target.status = target.status === 'purchased' ? 'pending' : 'purchased';
      this.saveShoppingItems(items, uid);
    }
  },

  deleteShoppingItem(id: string, userId?: string): void {
    const uid = resolveScopeUid(userId);
    const items = this.getShoppingItems(uid).filter(i => i.id !== id);
    this.saveShoppingItems(items, uid);
  },

  checkForDuplicates(itemName: string, userId?: string): FoodItem[] {
    if (!itemName || itemName.trim().length < 2) return [];
    const query = itemName.trim().toLowerCase();
    const activeItems = this.getFoodItems(userId).filter(i => i.status === 'active' && i.quantity > 0);
    return activeItems.filter(item => {
      const name = item.name.toLowerCase();
      return name.includes(query) || query.includes(name);
    });
  },

  // Recipes
  getRecipes(): Recipe[] {
    const stored = safeGet<Recipe[] | null>(STORAGE_KEYS.RECIPES, null);
    if (!stored || stored.length === 0) {
      safeSet(STORAGE_KEYS.RECIPES, INITIAL_RECIPES);
      return INITIAL_RECIPES;
    }
    const defaultById = new Map(INITIAL_RECIPES.map(r => [r.id, r]));
    let changed = false;

    const updatedStored = stored.map(r => {
      const def = defaultById.get(r.id);
      if (def && def.imageUrl && r.imageUrl !== def.imageUrl) {
        changed = true;
        return { ...r, imageUrl: def.imageUrl };
      }
      return r;
    });

    const existingIds = new Set(updatedStored.map(r => r.id));
    const missing = INITIAL_RECIPES.filter(r => !existingIds.has(r.id));
    if (missing.length > 0) {
      changed = true;
      updatedStored.push(...missing);
    }

    if (changed) {
      safeSet(STORAGE_KEYS.RECIPES, updatedStored);
    }
    return updatedStored;
  },

  saveRecipes(recipes: Recipe[]): void {
    safeSet(STORAGE_KEYS.RECIPES, recipes);
  },

  addRecipe(recipe: Omit<Recipe, 'id'>): Recipe {
    const recipes = this.getRecipes();
    const newRecipe: Recipe = {
      ...recipe,
      id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`
    };
    recipes.unshift(newRecipe);
    this.saveRecipes(recipes);
    return newRecipe;
  },

  getNotifications(): AppNotification[] {
    const currentDate = this.getCurrentDate();
    const user = this.getUser();
    const items = this.getFoodItems(user.id).filter(i => i.status === 'active' && i.quantity > 0);
    const notifications: AppNotification[] = [];

    for (const item of items) {
      const days = calculateDaysRemaining(item.expiryDate, currentDate);

      if (days < 0) {
        notifications.push({
          id: `notif_exp_${item.id}`,
          itemId: item.id,
          title: `Expired: ${item.name}`,
          message: `${item.name} (${item.quantity} ${item.unit}) expired ${Math.abs(days)} day(s) ago.`,
          type: 'danger',
          date: currentDate,
          read: false,
          actionLabel: 'Expiry Tracker',
          actionView: 'expiry'
        });
      } else if (days === 0) {
        notifications.push({
          id: `notif_today_${item.id}`,
          itemId: item.id,
          title: `Expires Today: ${item.name}`,
          message: `Urgent: ${item.name} expires today (${item.quantity} ${item.unit} left).`,
          type: 'warning',
          date: currentDate,
          read: false,
          actionLabel: 'Find Recipes',
          actionView: 'recipes'
        });
      } else if (days <= user.expiryWarningDays) {
        notifications.push({
          id: `notif_soon_${item.id}`,
          itemId: item.id,
          title: `Expiring Soon: ${item.name}`,
          message: `${item.name} expires in ${days} day(s).`,
          type: 'warning',
          date: currentDate,
          read: false,
          actionLabel: 'Find Recipes',
          actionView: 'recipes'
        });
      }
    }

    return notifications;
  },

  resetAllData(userId?: string): void {
    const uid = resolveScopeUid(userId);
    if (!uid) return;
    this.saveFoodItems([], uid);
    this.saveWasteRecords([], uid);
    this.saveShoppingItems([], uid);
    this.saveMasterItems(buildSeedMasterItems(uid), uid);
    this.saveFreshnessRules(buildSeedFreshnessRules(uid), uid);
    this.savePurchaseLogs([], uid);
    this.saveConsumptionLogs([], uid);
    this.saveNotificationRecords([], uid);
    safeSet(STORAGE_KEYS.USE_SIMULATED_DATE, false);
  },

  exportAllDataJson(userId?: string): string {
    const u = this.getUser();
    const uid = resolveScopeUid(userId || u.id);
    const data = {
      user: u,
      masterItems: this.getMasterItems(uid),
      freshnessRules: this.getFreshnessRules(uid),
      foodItems: this.getFoodItems(uid),
      purchaseLogs: this.getPurchaseLogs(uid),
      consumptionLogs: this.getConsumptionLogs(uid),
      notifications: this.getNotificationRecords(uid),
      wasteRecords: this.getWasteRecords(uid),
      shoppingItems: this.getShoppingItems(uid),
      recipes: this.getRecipes(),
      currentDate: this.getCurrentDate(),
      exportedAt: new Date().toISOString()
    };
    return JSON.stringify(data, null, 2);
  },

  importDataJson(jsonStr: string, userId?: string): boolean {
    try {
      const uid = resolveScopeUid(userId);
      const data = JSON.parse(jsonStr);
      if (data.foodItems) this.saveFoodItems(data.foodItems, uid);
      if (data.masterItems) this.saveMasterItems(data.masterItems, uid);
      if (data.freshnessRules) this.saveFreshnessRules(data.freshnessRules, uid);
      if (data.purchaseLogs) this.savePurchaseLogs(data.purchaseLogs, uid);
      if (data.consumptionLogs) this.saveConsumptionLogs(data.consumptionLogs, uid);
      if (data.notifications) this.saveNotificationRecords(data.notifications, uid);
      if (data.wasteRecords) this.saveWasteRecords(data.wasteRecords, uid);
      if (data.shoppingItems) this.saveShoppingItems(data.shoppingItems, uid);
      if (data.recipes) this.saveRecipes(data.recipes);
      return true;
    } catch (err) {
      console.error('Import failed:', err);
      return false;
    }
  }
};
