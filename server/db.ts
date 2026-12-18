import fs from 'node:fs';
import path from 'node:path';
import { Collection, Db, MongoClient } from 'mongodb';
import type {
  ConsumptionLog,
  EmailDispatchLog,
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
  ShoppingItem,
  WasteRecord
} from '../src/types.ts';

export interface ServerUserRecord {
  userId: string;
  householdId: string;
  name: string;
  email: string;
  notificationEmail: string;
  phoneNumber?: string;
  smsNotificationsEnabled?: boolean;
  passwordHash: string;
  passwordRecoveryCodeHashes?: string[];
  passwordResetTokenHash?: string | null;
  passwordResetExpiresAt?: string | null;
  relation: string;
  memberRole: HouseholdMemberRole;
  emailNotificationsEnabled: boolean;
  expiryWarningDays: number;
  lowStockThreshold: number;
  notifyOnDayOfExpiry: boolean;
  notifyOnExpired: boolean;
  browserNotificationsEnabled: boolean;
  avatar: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailDedupRecord {
  dedupId: string;
  householdId: string;
  userId: string;
  sentDate: string;
  status: 'pending' | 'sent' | 'queued_no_smtp';
  createdAt: string;
}

export interface SmsDedupRecord {
  dedupId: string;
  householdId: string;
  userId: string;
  sentDate: string;
  status: 'pending' | 'accepted';
  createdAt: string;
}

interface LocalDbSchema {
  households: HouseholdInfo[];
  users: ServerUserRecord[];
  household_members: HouseholdMember[];
  grocery_master: GroceryMasterItem[];
  freshness_rules: FreshnessRule[];
  inventory: FoodItem[];
  purchase_logs: PurchaseLog[];
  consumption_logs: ConsumptionLog[];
  waste_records: WasteRecord[];
  shopping_items: ShoppingItem[];
  notifications: NotificationRecord[];
  email_logs: EmailDispatchLog[];
  email_dispatch_dedup: EmailDedupRecord[];
  sms_logs: SmsDispatchLog[];
  sms_dispatch_dedup: SmsDedupRecord[];
  recipes: Recipe[];
}

const EMPTY_DB: LocalDbSchema = {
  households: [],
  users: [],
  household_members: [],
  grocery_master: [],
  freshness_rules: [],
  inventory: [],
  purchase_logs: [],
  consumption_logs: [],
  waste_records: [],
  shopping_items: [],
  notifications: [],
  email_logs: [],
  email_dispatch_dedup: [],
  sms_logs: [],
  sms_dispatch_dedup: [],
  recipes: []
};

const DATA_DIR = path.resolve(process.env.FRESHKEEP_DATA_DIR || path.join(process.cwd(), 'data'));
const DB_FILE_PATH = path.resolve(DATA_DIR, 'freshtrack-db.json');

let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;
let fileCache: LocalDbSchema | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function loadFileDb(): LocalDbSchema {
  if (fileCache) return fileCache;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE_PATH)) {
      fileCache = structuredClone(EMPTY_DB);
      fs.writeFileSync(DB_FILE_PATH, JSON.stringify(fileCache, null, 2), 'utf8');
      return fileCache;
    }
    const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDbSchema>;
    fileCache = {
      households: Array.isArray(parsed.households) ? parsed.households : [],
      users: Array.isArray(parsed.users) ? parsed.users : [],
      household_members: Array.isArray(parsed.household_members) ? parsed.household_members : [],
      grocery_master: Array.isArray(parsed.grocery_master) ? parsed.grocery_master : [],
      freshness_rules: Array.isArray(parsed.freshness_rules) ? parsed.freshness_rules : [],
      inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
      purchase_logs: Array.isArray(parsed.purchase_logs) ? parsed.purchase_logs : [],
      consumption_logs: Array.isArray(parsed.consumption_logs) ? parsed.consumption_logs : [],
      waste_records: Array.isArray(parsed.waste_records) ? parsed.waste_records : [],
      shopping_items: Array.isArray(parsed.shopping_items) ? parsed.shopping_items : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      email_logs: Array.isArray(parsed.email_logs) ? parsed.email_logs : [],
      email_dispatch_dedup: Array.isArray(parsed.email_dispatch_dedup)
        ? parsed.email_dispatch_dedup
        : [],
      sms_logs: Array.isArray(parsed.sms_logs) ? parsed.sms_logs : [],
      sms_dispatch_dedup: Array.isArray(parsed.sms_dispatch_dedup)
        ? parsed.sms_dispatch_dedup
        : [],
      recipes: Array.isArray(parsed.recipes) ? parsed.recipes : []
    };
    return fileCache;
  } catch (err) {
    console.error('Failed to load server store, starting clean:', err);
    fileCache = structuredClone(EMPTY_DB);
    return fileCache;
  }
}

async function flushFileDb(): Promise<void> {
  if (!fileCache) return;
  const snapshot = JSON.stringify(fileCache, null, 2);
  writeQueue = writeQueue.then(async () => {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${DB_FILE_PATH}.tmp`;
    await fs.promises.writeFile(tmpPath, snapshot, 'utf8');
    await fs.promises.rename(tmpPath, DB_FILE_PATH);
  });
  await writeQueue;
}

export async function initDatabase(): Promise<'mongodb' | 'file-store'> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri && process.env.NODE_ENV === 'production') {
    console.warn('[FreshTrack DB] MONGODB_URI not set in production — falling back to local file store.');
  }
  if (uri) {
    try {
      const dbName = process.env.MONGODB_DB_NAME?.trim() || 'freshtrack';
      const isSrvUri = /^mongodb\+srv:\/\//i.test(uri);
      mongoClient = new MongoClient(uri, {
        serverSelectionTimeoutMS: 8000,
        ...(isSrvUri ? { tls: true, tlsAllowInvalidCertificates: false } : {})
      });
      await mongoClient.connect();
      mongoDb = mongoClient.db(dbName);

      // Ensure unique & query indexes for multi-household isolation
      await Promise.all([
        mongoDb.collection('users').createIndex({ email: 1 }, { unique: true }),
        mongoDb.collection('users').createIndex({ userId: 1 }, { unique: true }),
        mongoDb.collection('users').createIndex({ householdId: 1 }),
        mongoDb.collection('households').createIndex({ householdId: 1 }, { unique: true }),
        mongoDb.collection('households').createIndex({ inviteCode: 1 }, { unique: true }),
        mongoDb.collection('household_members').createIndex({ householdId: 1, memberId: 1 }, { unique: true }),
        mongoDb.collection('grocery_master').createIndex({ householdId: 1, groceryId: 1 }, { unique: true }),
        mongoDb.collection('freshness_rules').createIndex({ householdId: 1, ruleId: 1 }, { unique: true }),
        mongoDb.collection('inventory').createIndex({ householdId: 1, id: 1 }, { unique: true }),
        mongoDb.collection('purchase_logs').createIndex({ householdId: 1, purchaseDate: -1 }),
        mongoDb.collection('consumption_logs').createIndex({ householdId: 1, consumedDate: -1 }),
        mongoDb.collection('waste_records').createIndex({ householdId: 1, wastedDate: -1 }),
        mongoDb.collection('shopping_items').createIndex({ householdId: 1, id: 1 }, { unique: true }),
        mongoDb.collection('notifications').createIndex({ householdId: 1, dedupKey: 1 }, { unique: true }),
        mongoDb.collection('email_logs').createIndex({ householdId: 1, userId: 1, sentAt: -1 }),
        mongoDb.collection('email_dispatch_dedup').createIndex({ dedupId: 1 }, { unique: true }),
        mongoDb.collection('sms_logs').createIndex({ householdId: 1, userId: 1, sentAt: -1 }),
        mongoDb.collection('sms_dispatch_dedup').createIndex({ dedupId: 1 }, { unique: true })
      ]);

      console.log(`[FreshTrack DB] Connected to MongoDB (${dbName})`);
      return 'mongodb';
    } catch (err) {
      console.warn('[FreshTrack DB] MongoDB connection failed, falling back to server file store:', err);
      mongoClient = null;
      mongoDb = null;
    }
  }

  loadFileDb();
  console.log(`[FreshTrack DB] Using persistent server file store at ${DB_FILE_PATH}`);
  return 'file-store';
}

export function getStorageMode(): 'mongodb' | 'file-store' {
  return mongoDb ? 'mongodb' : 'file-store';
}

export async function pingDatabase(): Promise<void> {
  if (!mongoDb) {
    return;
  }
  await mongoDb.command({ ping: 1 });
}

function stripMongoId<T>(doc: T & { _id?: unknown }): T {
  const copy = { ...doc };
  delete copy._id;
  return copy;
}

function col<T extends object>(name: keyof LocalDbSchema): Collection<T> {
  if (!mongoDb) {
    throw new Error('MongoDB not connected');
  }
  return mongoDb.collection<T>(name);
}

export const ServerDB = {
  // --- Households ---
  async getAllHouseholds(): Promise<HouseholdInfo[]> {
    if (mongoDb) {
      const docs = await col<HouseholdInfo>('households').find({}).toArray();
      return docs.map(stripMongoId);
    }
    return [...loadFileDb().households];
  },

  async findHouseholdById(householdId: string): Promise<HouseholdInfo | null> {
    if (mongoDb) {
      const doc = await col<HouseholdInfo>('households').findOne({ householdId });
      return doc ? stripMongoId(doc) : null;
    }
    return loadFileDb().households.find(h => h.householdId === householdId) || null;
  },

  async findHouseholdByInviteCode(inviteCode: string): Promise<HouseholdInfo | null> {
    const clean = inviteCode.trim().toUpperCase();
    if (mongoDb) {
      const doc = await col<HouseholdInfo>('households').findOne({ inviteCode: clean });
      return doc ? stripMongoId(doc) : null;
    }
    return loadFileDb().households.find(h => h.inviteCode.toUpperCase() === clean) || null;
  },

  async insertHousehold(household: HouseholdInfo): Promise<void> {
    if (mongoDb) {
      await col<HouseholdInfo>('households').insertOne({ ...household });
      return;
    }
    const db = loadFileDb();
    db.households.push(household);
    await flushFileDb();
  },

  async updateHousehold(householdId: string, patch: Partial<HouseholdInfo>): Promise<HouseholdInfo | null> {
    if (mongoDb) {
      await col<HouseholdInfo>('households').updateOne({ householdId }, { $set: patch });
      return this.findHouseholdById(householdId);
    }
    const db = loadFileDb();
    const idx = db.households.findIndex(h => h.householdId === householdId);
    if (idx === -1) return null;
    db.households[idx] = { ...db.households[idx], ...patch };
    await flushFileDb();
    return db.households[idx];
  },

  // --- Users ---
  async findUserByEmail(email: string): Promise<ServerUserRecord | null> {
    const clean = email.trim().toLowerCase();
    if (mongoDb) {
      const doc = await col<ServerUserRecord>('users').findOne({ email: clean });
      return doc ? stripMongoId(doc) : null;
    }
    return loadFileDb().users.find(u => u.email.toLowerCase() === clean) || null;
  },

  async findUserById(userId: string): Promise<ServerUserRecord | null> {
    if (mongoDb) {
      const doc = await col<ServerUserRecord>('users').findOne({ userId });
      return doc ? stripMongoId(doc) : null;
    }
    return loadFileDb().users.find(u => u.userId === userId) || null;
  },

  async getUsersByHousehold(householdId: string): Promise<ServerUserRecord[]> {
    if (mongoDb) {
      const docs = await col<ServerUserRecord>('users').find({ householdId }).toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb().users.filter(u => u.householdId === householdId);
  },

  async insertUser(user: ServerUserRecord): Promise<void> {
    if (mongoDb) {
      await col<ServerUserRecord>('users').insertOne({ ...user });
      return;
    }
    const db = loadFileDb();
    db.users.push(user);
    await flushFileDb();
  },

  async updateUser(userId: string, patch: Partial<ServerUserRecord>): Promise<ServerUserRecord | null> {
    if (mongoDb) {
      await col<ServerUserRecord>('users').updateOne({ userId }, { $set: patch });
      return this.findUserById(userId);
    }
    const db = loadFileDb();
    const idx = db.users.findIndex(u => u.userId === userId);
    if (idx === -1) return null;
    db.users[idx] = { ...db.users[idx], ...patch };
    await flushFileDb();
    return db.users[idx];
  },

  async replacePasswordRecoveryCodeHashes(
    userId: string,
    codeHashes: string[],
    updatedAt: string
  ): Promise<boolean> {
    if (mongoDb) {
      const result = await col<ServerUserRecord>('users').updateOne(
        { userId },
        {
          $set: { passwordRecoveryCodeHashes: codeHashes, updatedAt },
          $unset: { passwordResetTokenHash: '', passwordResetExpiresAt: '' }
        }
      );
      return result.matchedCount === 1;
    }
    const user = loadFileDb().users.find(candidate => candidate.userId === userId);
    if (!user) return false;
    user.passwordRecoveryCodeHashes = codeHashes;
    user.updatedAt = updatedAt;
    user.passwordResetTokenHash = null;
    user.passwordResetExpiresAt = null;
    await flushFileDb();
    return true;
  },

  async consumePasswordRecoveryCode(
    userId: string,
    email: string,
    codeHash: string,
    passwordHash: string,
    updatedAt: string
  ): Promise<boolean> {
    if (mongoDb) {
      const result = await col<ServerUserRecord>('users').updateOne(
        {
          userId,
          email,
          passwordRecoveryCodeHashes: codeHash
        },
        {
          $set: { passwordHash, updatedAt },
          $pull: { passwordRecoveryCodeHashes: codeHash },
          $unset: { passwordResetTokenHash: '', passwordResetExpiresAt: '' }
        }
      );
      return result.modifiedCount === 1;
    }
    const user = loadFileDb().users.find(
      candidate =>
        candidate.userId === userId &&
        candidate.email === email &&
        candidate.passwordRecoveryCodeHashes?.includes(codeHash)
    );
    if (!user) return false;
    user.passwordHash = passwordHash;
    user.updatedAt = updatedAt;
    user.passwordRecoveryCodeHashes = user.passwordRecoveryCodeHashes?.filter(
      storedHash => storedHash !== codeHash
    );
    user.passwordResetTokenHash = null;
    user.passwordResetExpiresAt = null;
    await flushFileDb();
    return true;
  },

  // --- Household Members ---
  async getHouseholdMembers(householdId: string): Promise<HouseholdMember[]> {
    if (mongoDb) {
      const docs = await col<HouseholdMember>('household_members')
        .find({ householdId })
        .sort({ addedDate: 1 })
        .toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb().household_members.filter(m => m.householdId === householdId);
  },

  async upsertHouseholdMember(member: HouseholdMember): Promise<void> {
    if (mongoDb) {
      await col<HouseholdMember>('household_members').updateOne(
        { householdId: member.householdId, memberId: member.memberId },
        { $set: member },
        { upsert: true }
      );
      return;
    }
    const db = loadFileDb();
    const idx = db.household_members.findIndex(
      m => m.householdId === member.householdId && m.memberId === member.memberId
    );
    if (idx >= 0) {
      db.household_members[idx] = member;
    } else {
      db.household_members.push(member);
    }
    await flushFileDb();
  },

  async deleteHouseholdMember(householdId: string, memberId: string): Promise<void> {
    if (mongoDb) {
      await col<HouseholdMember>('household_members').deleteOne({ householdId, memberId });
      return;
    }
    const db = loadFileDb();
    db.household_members = db.household_members.filter(
      m => !(m.householdId === householdId && m.memberId === memberId)
    );
    await flushFileDb();
  },

  // --- Grocery Master ---
  async getMasterItems(householdId: string): Promise<GroceryMasterItem[]> {
    if (mongoDb) {
      const docs = await col<GroceryMasterItem>('grocery_master').find({ householdId }).toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb().grocery_master.filter(m => m.householdId === householdId);
  },

  async saveMasterItemsBulk(householdId: string, items: GroceryMasterItem[]): Promise<void> {
    const stamped = items.map(i => ({ ...i, householdId }));
    if (mongoDb) {
      if (stamped.length > 0) {
        await col<GroceryMasterItem>('grocery_master').insertMany(stamped);
      }
      return;
    }
    const db = loadFileDb();
    db.grocery_master.push(...stamped);
    await flushFileDb();
  },

  async upsertMasterItem(item: GroceryMasterItem): Promise<void> {
    if (mongoDb) {
      await col<GroceryMasterItem>('grocery_master').updateOne(
        { householdId: item.householdId, groceryId: item.groceryId },
        { $set: item },
        { upsert: true }
      );
      return;
    }
    const db = loadFileDb();
    const idx = db.grocery_master.findIndex(
      m => m.householdId === item.householdId && m.groceryId === item.groceryId
    );
    if (idx >= 0) {
      db.grocery_master[idx] = item;
    } else {
      db.grocery_master.unshift(item);
    }
    await flushFileDb();
  },

  async deleteMasterItem(householdId: string, groceryId: string): Promise<void> {
    if (mongoDb) {
      await col<GroceryMasterItem>('grocery_master').deleteOne({ householdId, groceryId });
      return;
    }
    const db = loadFileDb();
    db.grocery_master = db.grocery_master.filter(
      m => !(m.householdId === householdId && m.groceryId === groceryId)
    );
    await flushFileDb();
  },

  // --- Freshness Rules ---
  async getFreshnessRules(householdId: string): Promise<FreshnessRule[]> {
    if (mongoDb) {
      const docs = await col<FreshnessRule>('freshness_rules').find({ householdId }).toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb().freshness_rules.filter(r => r.householdId === householdId);
  },

  async saveFreshnessRulesBulk(householdId: string, rules: FreshnessRule[]): Promise<void> {
    const stamped = rules.map(r => ({ ...r, householdId }));
    if (mongoDb) {
      if (stamped.length > 0) {
        await col<FreshnessRule>('freshness_rules').insertMany(stamped);
      }
      return;
    }
    const db = loadFileDb();
    db.freshness_rules.push(...stamped);
    await flushFileDb();
  },

  async upsertFreshnessRule(rule: FreshnessRule): Promise<void> {
    if (mongoDb) {
      await col<FreshnessRule>('freshness_rules').updateOne(
        { householdId: rule.householdId, ruleId: rule.ruleId },
        { $set: rule },
        { upsert: true }
      );
      return;
    }
    const db = loadFileDb();
    const idx = db.freshness_rules.findIndex(
      r => r.householdId === rule.householdId && r.ruleId === rule.ruleId
    );
    if (idx >= 0) {
      db.freshness_rules[idx] = rule;
    } else {
      db.freshness_rules.unshift(rule);
    }
    await flushFileDb();
  },

  // --- Inventory ---
  async getInventory(householdId: string): Promise<FoodItem[]> {
    if (mongoDb) {
      const docs = await col<FoodItem>('inventory').find({ householdId }).toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb().inventory.filter(i => i.householdId === householdId);
  },

  async upsertInventoryItem(item: FoodItem): Promise<void> {
    if (mongoDb) {
      await col<FoodItem>('inventory').updateOne(
        { householdId: item.householdId, id: item.id },
        { $set: item },
        { upsert: true }
      );
      return;
    }
    const db = loadFileDb();
    const idx = db.inventory.findIndex(i => i.householdId === item.householdId && i.id === item.id);
    if (idx >= 0) {
      db.inventory[idx] = item;
    } else {
      db.inventory.unshift(item);
    }
    await flushFileDb();
  },

  async deleteInventoryItem(householdId: string, id: string): Promise<void> {
    if (mongoDb) {
      await col<FoodItem>('inventory').deleteOne({ householdId, id });
      return;
    }
    const db = loadFileDb();
    db.inventory = db.inventory.filter(i => !(i.householdId === householdId && i.id === id));
    await flushFileDb();
  },

  async clearInventory(householdId: string): Promise<void> {
    if (mongoDb) {
      await col<FoodItem>('inventory').deleteMany({ householdId });
      return;
    }
    const db = loadFileDb();
    db.inventory = db.inventory.filter(i => i.householdId !== householdId);
    await flushFileDb();
  },

  // --- Purchase Logs ---
  async getPurchaseLogs(householdId: string): Promise<PurchaseLog[]> {
    if (mongoDb) {
      const docs = await col<PurchaseLog>('purchase_logs')
        .find({ householdId })
        .sort({ purchaseDate: -1 })
        .toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb()
      .purchase_logs.filter(l => l.householdId === householdId)
      .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  },

  async insertPurchaseLog(log: PurchaseLog): Promise<void> {
    if (mongoDb) {
      await col<PurchaseLog>('purchase_logs').insertOne({ ...log });
      return;
    }
    const db = loadFileDb();
    db.purchase_logs.unshift(log);
    await flushFileDb();
  },

  // --- Consumption Logs ---
  async getConsumptionLogs(householdId: string): Promise<ConsumptionLog[]> {
    if (mongoDb) {
      const docs = await col<ConsumptionLog>('consumption_logs')
        .find({ householdId })
        .sort({ consumedDate: -1 })
        .toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb()
      .consumption_logs.filter(l => l.householdId === householdId)
      .sort((a, b) => b.consumedDate.localeCompare(a.consumedDate));
  },

  async insertConsumptionLog(log: ConsumptionLog): Promise<void> {
    if (mongoDb) {
      await col<ConsumptionLog>('consumption_logs').insertOne({ ...log });
      return;
    }
    const db = loadFileDb();
    db.consumption_logs.unshift(log);
    await flushFileDb();
  },

  // --- Waste Records ---
  async getWasteRecords(householdId: string): Promise<WasteRecord[]> {
    if (mongoDb) {
      const docs = await col<WasteRecord>('waste_records')
        .find({ householdId })
        .sort({ wastedDate: -1 })
        .toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb()
      .waste_records.filter(r => r.householdId === householdId)
      .sort((a, b) => b.wastedDate.localeCompare(a.wastedDate));
  },

  async insertWasteRecord(record: WasteRecord): Promise<void> {
    if (mongoDb) {
      await col<WasteRecord>('waste_records').insertOne({ ...record });
      return;
    }
    const db = loadFileDb();
    db.waste_records.unshift(record);
    await flushFileDb();
  },

  // --- Shopping List ---
  async getShoppingItems(householdId: string): Promise<ShoppingItem[]> {
    if (mongoDb) {
      const docs = await col<ShoppingItem>('shopping_items').find({ householdId }).toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb().shopping_items.filter(s => s.householdId === householdId);
  },

  async upsertShoppingItem(item: ShoppingItem): Promise<void> {
    if (mongoDb) {
      await col<ShoppingItem>('shopping_items').updateOne(
        { householdId: item.householdId, id: item.id },
        { $set: item },
        { upsert: true }
      );
      return;
    }
    const db = loadFileDb();
    const idx = db.shopping_items.findIndex(
      s => s.householdId === item.householdId && s.id === item.id
    );
    if (idx >= 0) {
      db.shopping_items[idx] = item;
    } else {
      db.shopping_items.unshift(item);
    }
    await flushFileDb();
  },

  async deleteShoppingItem(householdId: string, id: string): Promise<void> {
    if (mongoDb) {
      await col<ShoppingItem>('shopping_items').deleteOne({ householdId, id });
      return;
    }
    const db = loadFileDb();
    db.shopping_items = db.shopping_items.filter(
      s => !(s.householdId === householdId && s.id === id)
    );
    await flushFileDb();
  },

  // --- Notifications ---
  async getNotifications(householdId: string): Promise<NotificationRecord[]> {
    if (mongoDb) {
      const docs = await col<NotificationRecord>('notifications')
        .find({ householdId })
        .sort({ notificationDate: -1 })
        .toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb()
      .notifications.filter(n => n.householdId === householdId)
      .sort((a, b) => b.notificationDate.localeCompare(a.notificationDate));
  },

  async insertNotificationsBulk(records: NotificationRecord[]): Promise<void> {
    if (records.length === 0) return;
    if (mongoDb) {
      for (const rec of records) {
        await col<NotificationRecord>('notifications').updateOne(
          { householdId: rec.householdId, dedupKey: rec.dedupKey },
          { $setOnInsert: rec },
          { upsert: true }
        );
      }
      return;
    }
    const db = loadFileDb();
    for (const rec of records) {
      const exists = db.notifications.some(
        n => n.householdId === rec.householdId && n.dedupKey === rec.dedupKey
      );
      if (!exists) {
        db.notifications.unshift(rec);
      }
    }
    await flushFileDb();
  },

  async markNotificationsRead(householdId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    if (mongoDb) {
      await col<NotificationRecord>('notifications').updateMany(
        { householdId, notificationId: { $in: ids } },
        { $set: { status: 'read' } }
      );
      return;
    }
    const db = loadFileDb();
    const idSet = new Set(ids);
    db.notifications = db.notifications.map(n =>
      n.householdId === householdId && idSet.has(n.notificationId) ? { ...n, status: 'read' } : n
    );
    await flushFileDb();
  },

  // --- Email Logs & Deduplication ---
  async getEmailLogsForHousehold(householdId: string): Promise<EmailDispatchLog[]> {
    if (mongoDb) {
      const docs = await col<EmailDispatchLog>('email_logs')
        .find({ householdId })
        .sort({ sentAt: -1 })
        .limit(100)
        .toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb()
      .email_logs.filter(l => l.householdId === householdId)
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
      .slice(0, 100);
  },

  async insertEmailLog(log: EmailDispatchLog): Promise<void> {
    if (mongoDb) {
      await col<EmailDispatchLog>('email_logs').insertOne({ ...log });
      return;
    }
    const db = loadFileDb();
    db.email_logs.unshift(log);
    if (db.email_logs.length > 500) {
      db.email_logs = db.email_logs.slice(0, 500);
    }
    await flushFileDb();
  },

  async hasEmailDedupKey(dedupId: string): Promise<boolean> {
    if (mongoDb) {
      const doc = await col<EmailDedupRecord>('email_dispatch_dedup').findOne({ dedupId });
      return Boolean(doc);
    }
    return loadFileDb().email_dispatch_dedup.some(d => d.dedupId === dedupId);
  },

  async claimEmailDedupKey(rec: EmailDedupRecord): Promise<boolean> {
    const pending = { ...rec, status: 'pending' as const };
    const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    if (mongoDb) {
      try {
        const reclaimed = await col<EmailDedupRecord>('email_dispatch_dedup').updateOne(
          {
            dedupId: rec.dedupId,
            status: 'pending',
            createdAt: { $lt: staleBefore }
          },
          { $set: pending }
        );
        if (reclaimed.modifiedCount === 1) return true;

        const result = await col<EmailDedupRecord>('email_dispatch_dedup').updateOne(
          { dedupId: rec.dedupId },
          { $setOnInsert: pending },
          { upsert: true }
        );
        return result.upsertedCount === 1;
      } catch (err: any) {
        if (err?.code === 11000) return false;
        throw err;
      }
    }
    const db = loadFileDb();
    const existingIndex = db.email_dispatch_dedup.findIndex(d => d.dedupId === rec.dedupId);
    if (existingIndex >= 0) {
      const existing = db.email_dispatch_dedup[existingIndex];
      if (
        existing.status !== 'pending' ||
        Date.parse(existing.createdAt) >= Date.parse(staleBefore)
      ) {
        return false;
      }
      db.email_dispatch_dedup[existingIndex] = pending;
      await flushFileDb();
      return true;
    }
    db.email_dispatch_dedup.push(pending);
    await flushFileDb();
    return true;
  },

  async releaseEmailDedupKeys(dedupIds: string[]): Promise<void> {
    if (dedupIds.length === 0) return;
    const dedupIdSet = new Set(dedupIds);
    if (mongoDb) {
      await col<EmailDedupRecord>('email_dispatch_dedup').deleteMany({
        dedupId: { $in: dedupIds },
        status: 'pending'
      });
      return;
    }
    const db = loadFileDb();
    db.email_dispatch_dedup = db.email_dispatch_dedup.filter(
      d => !dedupIdSet.has(d.dedupId) || d.status !== 'pending'
    );
    await flushFileDb();
  },

  async recordEmailDedupKey(rec: EmailDedupRecord): Promise<void> {
    if (mongoDb) {
      await col<EmailDedupRecord>('email_dispatch_dedup').updateOne(
        { dedupId: rec.dedupId },
        { $set: rec },
        { upsert: true }
      );
      return;
    }
    const db = loadFileDb();
    const idx = db.email_dispatch_dedup.findIndex(d => d.dedupId === rec.dedupId);
    if (idx >= 0) {
      db.email_dispatch_dedup[idx] = rec;
    } else {
      db.email_dispatch_dedup.push(rec);
    }
    await flushFileDb();
  },

  // --- SMS Logs & Deduplication ---
  async getSmsLogsForHousehold(householdId: string): Promise<SmsDispatchLog[]> {
    if (mongoDb) {
      const docs = await col<SmsDispatchLog>('sms_logs')
        .find({ householdId })
        .sort({ sentAt: -1 })
        .limit(100)
        .toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb()
      .sms_logs.filter(log => log.householdId === householdId)
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
      .slice(0, 100);
  },

  async insertSmsLog(log: SmsDispatchLog): Promise<void> {
    if (mongoDb) {
      await col<SmsDispatchLog>('sms_logs').insertOne({ ...log });
      return;
    }
    const db = loadFileDb();
    db.sms_logs.unshift(log);
    if (db.sms_logs.length > 500) db.sms_logs = db.sms_logs.slice(0, 500);
    await flushFileDb();
  },

  async hasSmsDedupKey(dedupId: string): Promise<boolean> {
    if (mongoDb) {
      return Boolean(await col<SmsDedupRecord>('sms_dispatch_dedup').findOne({ dedupId }));
    }
    return loadFileDb().sms_dispatch_dedup.some(record => record.dedupId === dedupId);
  },

  async claimSmsDedupKey(rec: SmsDedupRecord): Promise<boolean> {
    const pending = { ...rec, status: 'pending' as const };
    const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    if (mongoDb) {
      try {
        const reclaimed = await col<SmsDedupRecord>('sms_dispatch_dedup').updateOne(
          {
            dedupId: rec.dedupId,
            status: 'pending',
            createdAt: { $lt: staleBefore }
          },
          { $set: pending }
        );
        if (reclaimed.modifiedCount === 1) return true;

        const result = await col<SmsDedupRecord>('sms_dispatch_dedup').updateOne(
          { dedupId: rec.dedupId },
          { $setOnInsert: pending },
          { upsert: true }
        );
        return result.upsertedCount === 1;
      } catch (err: any) {
        if (err?.code === 11000) return false;
        throw err;
      }
    }
    const db = loadFileDb();
    const existingIndex = db.sms_dispatch_dedup.findIndex(record => record.dedupId === rec.dedupId);
    if (existingIndex >= 0) {
      const existing = db.sms_dispatch_dedup[existingIndex];
      if (
        existing.status !== 'pending' ||
        Date.parse(existing.createdAt) >= Date.parse(staleBefore)
      ) {
        return false;
      }
      db.sms_dispatch_dedup[existingIndex] = pending;
      await flushFileDb();
      return true;
    }
    db.sms_dispatch_dedup.push(pending);
    await flushFileDb();
    return true;
  },

  async releaseSmsDedupKeys(dedupIds: string[]): Promise<void> {
    if (dedupIds.length === 0) return;
    const dedupIdSet = new Set(dedupIds);
    if (mongoDb) {
      await col<SmsDedupRecord>('sms_dispatch_dedup').deleteMany({
        dedupId: { $in: dedupIds },
        status: 'pending'
      });
      return;
    }
    const db = loadFileDb();
    db.sms_dispatch_dedup = db.sms_dispatch_dedup.filter(
      record => !dedupIdSet.has(record.dedupId) || record.status !== 'pending'
    );
    await flushFileDb();
  },

  async recordSmsDedupKey(rec: SmsDedupRecord): Promise<void> {
    if (mongoDb) {
      await col<SmsDedupRecord>('sms_dispatch_dedup').updateOne(
        { dedupId: rec.dedupId },
        { $set: rec },
        { upsert: true }
      );
      return;
    }
    const db = loadFileDb();
    const idx = db.sms_dispatch_dedup.findIndex(record => record.dedupId === rec.dedupId);
    if (idx >= 0) db.sms_dispatch_dedup[idx] = rec;
    else db.sms_dispatch_dedup.push(rec);
    await flushFileDb();
  },

  // --- Custom Recipes ---
  async getCustomRecipes(householdId: string): Promise<Recipe[]> {
    if (mongoDb) {
      const docs = await col<Recipe>('recipes').find({ householdId }).toArray();
      return docs.map(stripMongoId);
    }
    return loadFileDb().recipes.filter(r => r.householdId === householdId);
  },

  async insertCustomRecipe(recipe: Recipe): Promise<void> {
    if (mongoDb) {
      await col<Recipe>('recipes').insertOne({ ...recipe });
      return;
    }
    const db = loadFileDb();
    db.recipes.unshift(recipe);
    await flushFileDb();
  },

  // --- Household Workspace Reset / Import ---
  async resetHouseholdWorkspace(
    householdId: string,
    seedMasters: GroceryMasterItem[],
    seedRules: FreshnessRule[]
  ): Promise<void> {
    if (mongoDb) {
      await Promise.all([
        col('inventory').deleteMany({ householdId }),
        col('purchase_logs').deleteMany({ householdId }),
        col('consumption_logs').deleteMany({ householdId }),
        col('waste_records').deleteMany({ householdId }),
        col('shopping_items').deleteMany({ householdId }),
        col('notifications').deleteMany({ householdId }),
        col('grocery_master').deleteMany({ householdId }),
        col('freshness_rules').deleteMany({ householdId }),
        col('email_dispatch_dedup').deleteMany({ householdId }),
        col('sms_dispatch_dedup').deleteMany({ householdId })
      ]);
      if (seedMasters.length > 0) await col<GroceryMasterItem>('grocery_master').insertMany(seedMasters);
      if (seedRules.length > 0) await col<FreshnessRule>('freshness_rules').insertMany(seedRules);
      return;
    }
    const db = loadFileDb();
    db.inventory = db.inventory.filter(x => x.householdId !== householdId);
    db.purchase_logs = db.purchase_logs.filter(x => x.householdId !== householdId);
    db.consumption_logs = db.consumption_logs.filter(x => x.householdId !== householdId);
    db.waste_records = db.waste_records.filter(x => x.householdId !== householdId);
    db.shopping_items = db.shopping_items.filter(x => x.householdId !== householdId);
    db.notifications = db.notifications.filter(x => x.householdId !== householdId);
    db.grocery_master = db.grocery_master.filter(x => x.householdId !== householdId);
    db.freshness_rules = db.freshness_rules.filter(x => x.householdId !== householdId);
    db.email_dispatch_dedup = db.email_dispatch_dedup.filter(x => x.householdId !== householdId);
    db.sms_dispatch_dedup = db.sms_dispatch_dedup.filter(x => x.householdId !== householdId);
    db.grocery_master.push(...seedMasters);
    db.freshness_rules.push(...seedRules);
    await flushFileDb();
  }
};
