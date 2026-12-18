export type BusinessType = 'Shop' | 'Supermarket' | 'Hotel' | 'Restaurant';

export type PackagedCategory =
  | 'Dairy & Milk Products'
  | 'Biscuits & Chocolates'
  | 'Rice, Flour & Pulses'
  | 'Edible Oils & Ghee'
  | 'Beverages & Juices'
  | 'Noodles & Pasta'
  | 'Spices & Masala'
  | 'Canned & Jarred Foods'
  | 'Packaged Snacks'
  | 'Bakery (Packaged)'
  | 'Frozen Packaged'
  | 'Condiments & Sauces'
  | 'Other Packaged';

// Legacy non-produce category strings retained strictly for backward compatibility with stored records/tests.
export type FoodCategory =
  | PackagedCategory
  | 'Dairy'
  | 'Bakery'
  | 'Grains & Pulses'
  | 'Frozen'
  | 'Canned'
  | 'Snacks'
  | 'Beverages'
  | 'Spices & Condiments'
  | 'Other';

export const PACKAGED_CATEGORIES: PackagedCategory[] = [
  'Dairy & Milk Products',
  'Biscuits & Chocolates',
  'Rice, Flour & Pulses',
  'Edible Oils & Ghee',
  'Beverages & Juices',
  'Noodles & Pasta',
  'Spices & Masala',
  'Canned & Jarred Foods',
  'Packaged Snacks',
  'Bakery (Packaged)',
  'Frozen Packaged',
  'Condiments & Sauces',
  'Other Packaged'
];

export type StorageLocation =
  | 'Warehouse / Dry Storage'
  | 'Display Shelf / Counter'
  | 'Refrigerator'
  | 'Freezer'
  | 'Cupboard / Pantry'
  | 'Countertop';

export const BUSINESS_STORAGE_LOCATIONS: StorageLocation[] = [
  'Warehouse / Dry Storage',
  'Display Shelf / Counter',
  'Refrigerator',
  'Freezer',
  'Cupboard / Pantry'
];

export const PACKAGED_UNITS: string[] = [
  'Packets',
  'Boxes',
  'Bottles',
  'Bags',
  'Pieces',
  'Cartons',
  'Cans',
  'Jars',
  'kg',
  'g',
  'Litres',
  'ml'
];

export type ExpiryStatus = 'fresh' | 'expiring_soon' | 'expired';

export type ExpirySource = 'manufacturer' | 'estimated';

export type StockOperationType =
  | 'purchase'
  | 'restock'
  | 'sale_usage'
  | 'audit_correction'
  | 'damaged'
  | 'expired_writeoff';

export type WasteReason =
  | 'Damaged Packaging'
  | 'Expired Stock'
  | 'Compromised Seal / Spoiled'
  | 'Overstocked / Unsold'
  | 'Quality Issue'
  | 'Past Expiry Date'
  | 'Other';

export const BUSINESS_WASTE_REASONS: WasteReason[] = [
  'Expired Stock',
  'Damaged Packaging',
  'Compromised Seal / Spoiled',
  'Overstocked / Unsold',
  'Quality Issue',
  'Other'
];

export interface GroceryMasterItem {
  groceryId: string;
  userId: string;
  householdId?: string;
  groceryName: string;
  normalizedName: string;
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
  createdAt: string;
}

export interface FreshnessRule {
  ruleId: string;
  userId: string;
  householdId?: string;
  groceryId: string;
  groceryName: string;
  storageType: StorageLocation;
  estimatedShelfLife: number;
  unit: 'days' | 'weeks' | 'months';
}

export interface FoodItem {
  id: string;
  userId: string;
  householdId?: string;
  addedByName?: string;
  groceryId?: string;
  name: string;
  category: FoodCategory;
  brand?: string;
  barcode?: string;
  batchNumber?: string;
  supplierName?: string;
  purchaseDate: string; // YYYY-MM-DD
  manufacturingDate?: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  expirySource?: ExpirySource;
  purchasedQuantity?: number;
  quantity: number; // Available quantity
  unit: string;
  unitPrice?: number;
  price: number; // Total purchase value / cost
  sellingPrice?: number;
  storageLocation: StorageLocation;
  lowStockThreshold?: number;
  excessStockThreshold?: number;
  status: 'active' | 'consumed' | 'wasted';
  notes?: string;
  openedDate?: string;
  consumedDate?: string;
}

export interface PurchaseLog {
  purchaseId: string;
  userId: string;
  householdId?: string;
  addedByName?: string;
  groceryId?: string;
  inventoryId: string;
  groceryName: string;
  category: FoodCategory;
  brand?: string;
  barcode?: string;
  batchNumber?: string;
  supplierName?: string;
  purchasedQuantity: number;
  unit: string;
  purchaseDate: string;
  manufacturingDate?: string;
  expiryDate: string;
  storageType: StorageLocation;
  unitPrice?: number;
  price: number;
  sellingPrice?: number;
}

export interface ConsumptionLog {
  logId: string;
  userId: string;
  householdId?: string;
  actorName?: string;
  inventoryId: string;
  groceryName: string;
  batchNumber?: string;
  operationType?: StockOperationType;
  previousQuantity: number;
  consumedQuantity: number;
  newlyPurchasedQuantity: number;
  remainingQuantity: number;
  unit: string;
  consumedDate: string;
  notes?: string;
}

export interface NotificationRecord {
  notificationId: string;
  userId: string;
  householdId?: string;
  inventoryId?: string;
  itemName?: string;
  message: string;
  notificationType: 'expiring_soon' | 'expired' | 'low_stock';
  notificationDate: string;
  status: 'unread' | 'read';
  dedupKey: string;
}

export interface WasteRecord {
  id: string;
  userId: string;
  householdId?: string;
  actorName?: string;
  itemId?: string;
  itemName: string;
  brand?: string;
  batchNumber?: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  reason: WasteReason;
  operationType?: 'damaged' | 'expired_writeoff';
  estimatedValue: number;
  wastedDate: string; // YYYY-MM-DD
  notes?: string;
}

export interface ShoppingItem {
  id: string;
  userId: string;
  householdId?: string;
  addedByName?: string;
  itemName: string;
  brand?: string;
  supplierName?: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  estimatedPrice?: number;
  priority: 'High' | 'Medium' | 'Low';
  status: 'pending' | 'purchased';
  notes?: string;
  addedDate: string;
}

export interface RecipeIngredient {
  name: string;
  quantity: string;
  category?: FoodCategory;
}

export interface Recipe {
  id: string;
  householdId?: string;
  name: string;
  category: string;
  prepTime: string;
  cookTime: string;
  servings: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  description: string;
  ingredients: RecipeIngredient[];
  instructions: string[];
  tips: string;
  targetExpiringItems?: string[];
  imageEmoji: string;
  imageUrl?: string;
  isAiGenerated?: boolean;
}

export type HouseholdMemberRole =
  | 'business_owner'
  | 'manager'
  | 'staff'
  | 'household_admin'
  | 'member';

export interface HouseholdInfo {
  householdId: string;
  name: string;
  businessType?: BusinessType;
  inviteCode: string;
  adminUserId: string;
  maxMembers: number;
  currency: string;
  referenceDate?: string;
  createdAt: string;
}

export interface HouseholdMember {
  memberId: string;
  userId: string;
  householdId?: string;
  name: string;
  email: string;
  notificationEmail?: string;
  relation?: string;
  memberRole?: HouseholdMemberRole;
  receiveExpiryAlerts: boolean;
  receiveSmsAlerts?: boolean;
  expiryWarningDays?: number;
  notifyOnDayOfExpiry?: boolean;
  notifyOnExpired?: boolean;
  hasAccount?: boolean;
  inviteCode?: string;
  addedDate: string;
}

export interface SmsDispatchLog {
  id: string;
  householdId: string;
  userId: string;
  recipientPhoneMasked: string;
  recipientName: string;
  itemCount: number;
  preview: string;
  status: 'accepted' | 'failed';
  providerMessageId?: string;
  providerStatus?: string;
  errorMessage?: string;
  sentAt: string;
}

export interface EmailDispatchLog {
  id: string;
  householdId: string;
  userId: string;
  recipientEmail: string;
  recipientName: string;
  subject: string;
  itemCount: number;
  preview: string;
  status: 'sent' | 'queued_no_smtp' | 'failed';
  errorMessage?: string;
  sentAt: string;
}

export interface EmailSystemStatus {
  configured: boolean;
  provider: 'emailjs' | 'resend' | 'gmail_app_password' | 'gmail_oauth2' | 'smtp' | 'unconfigured';
  senderEmailMasked: string | null;
  setupHint?: string;
}

export interface SmsSystemStatus {
  configured: boolean;
  provider: 'twilio' | 'unconfigured';
  senderPhoneMasked: string | null;
  setupHint?: string;
}

export interface AppUser {
  id: string;
  householdId?: string;
  householdName?: string;
  businessType?: BusinessType;
  inviteCode?: string;
  memberRole?: HouseholdMemberRole;
  name: string;
  email: string;
  notificationEmail?: string;
  emailNotificationsEnabled?: boolean;
  phoneNumber?: string;
  smsNotificationsEnabled?: boolean;
  role: BusinessType | 'Household' | 'Shared Apartment' | 'Hostel' | 'Restaurant';
  householdSize: number;
  currency: string;
  expiryWarningDays: number;
  lowStockThreshold?: number;
  notifyOnDayOfExpiry: boolean;
  notifyOnExpired?: boolean;
  browserNotificationsEnabled?: boolean;
  avatar: string;
  authProvider?: 'google' | 'local';
}

export interface AppNotification {
  id: string;
  itemId?: string;
  title: string;
  message: string;
  type: 'warning' | 'danger' | 'info' | 'success';
  date: string;
  read: boolean;
  actionLabel?: string;
  actionView?: string;
}
