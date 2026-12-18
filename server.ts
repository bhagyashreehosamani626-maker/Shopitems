import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  buildSeedFreshnessRules,
  buildSeedMasterItems
} from './src/data/masterDefaults.ts';
import type {
  BusinessType,
  ConsumptionLog,
  FoodCategory,
  FoodItem,
  FreshnessRule,
  GroceryMasterItem,
  HouseholdInfo,
  HouseholdMember,
  PurchaseLog,
  Recipe,
  ShoppingItem,
  StockOperationType,
  StorageLocation,
  WasteReason,
  WasteRecord
} from './src/types.ts';
import { calculateDaysRemaining } from './src/utils/expiryCalculator.ts';
import {
  BUSINESS_TYPES,
  getRoleDisplayLabel,
  isBusinessOwner,
  isOwnerOrManager,
  normalizeBusinessRole
} from './src/utils/roles.ts';
import {
  asCleanString,
  clearSessionCookie,
  generateInviteCode,
  hashPassword,
  isStrongPassword,
  requireAuth,
  requireBusinessOwner,
  requireOwnerOrManager,
  setSessionCookie,
  signAuthToken,
  toPublicAppUser,
  verifyPassword,
  type AuthenticatedRequest
} from './server/auth.ts';
import {
  getStorageMode,
  initDatabase,
  pingDatabase,
  ServerDB,
  type ServerUserRecord
} from './server/db.ts';
import {
  getEmailSystemStatus,
  getSmsSystemStatus,
  runHouseholdNotificationsAndEmails,
  sendTestEmailToHouseholdMembers,
  startBackendEmailScheduler,
  todayIsoDate
} from './server/emailService.ts';
import { addSseClient, broadcastHouseholdUpdate } from './server/sse.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_E164_REGEX = /^\+[1-9]\d{7,14}$/;
const PASSWORD_RECOVERY_CODE_COUNT = 10;

function createPasswordRecoveryCode(): string {
  const rawCode = crypto.randomBytes(16).toString('hex').toUpperCase();
  return rawCode.match(/.{4}/g)?.join('-') || rawCode;
}

function hashPasswordRecoveryCode(value: unknown): string | null {
  const code = asCleanString(value, 100).replace(/[\s-]/g, '').toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(code)) return null;
  return crypto.createHash('sha256').update(code).digest('hex');
}

function resolveServerPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }

  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT) || 3000;

  // In containerized preview/dev environments, nginx listens on PORT/NGINX_PORT (8080)
  // and proxies traffic to the app on DEFAULT_APP_PORT (3000).
  if (
    process.env.NODE_ENV === 'development' ||
    (Number.isFinite(envPort) && Number.isFinite(nginxPort) && envPort === nginxPort)
  ) {
    return defaultAppPort;
  }

  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
}

const PORT = resolveServerPort();
const DEFAULT_AVATAR = '/assets/aistudio/WhatsApp_Image_2026-12-03_at_9.44.13_PM_8e880a32.jpeg';

const REGISTERED_EMAILS_FILE = path.resolve(process.cwd(), 'data', 'registered-email-hashes.json');
let registeredEmailHashCache: Map<string, string[]> | null = null;

function hashRegisteredEmail(email: string): string {
  return crypto
    .createHash('sha256')
    .update(`freshtrack-registered-email:${email.trim().toLowerCase()}`)
    .digest('hex');
}

function loadRegisteredEmailHashes(): Map<string, string[]> {
  if (registeredEmailHashCache) return registeredEmailHashCache;
  try {
    const dir = path.dirname(REGISTERED_EMAILS_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(REGISTERED_EMAILS_FILE)) {
      registeredEmailHashCache = new Map<string, string[]>();
      return registeredEmailHashCache;
    }
    const parsed = JSON.parse(fs.readFileSync(REGISTERED_EMAILS_FILE, 'utf8'));
    const nextMap = new Map<string, string[]>();
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string' && item) {
          nextMap.set(item, []);
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (k) {
          const providers = Array.isArray(v)
            ? v.filter((p): p is string => typeof p === 'string')
            : [];
          nextMap.set(k, providers);
        }
      }
    }
    registeredEmailHashCache = nextMap;
    return registeredEmailHashCache;
  } catch {
    registeredEmailHashCache = new Map<string, string[]>();
    return registeredEmailHashCache;
  }
}

function saveRegisteredEmailHashes(map: Map<string, string[]>): void {
  try {
    const dir = path.dirname(REGISTERED_EMAILS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const serialized: Record<string, string[]> = {};
    for (const [k, v] of map.entries()) {
      serialized[k] = v;
    }
    fs.writeFileSync(REGISTERED_EMAILS_FILE, JSON.stringify(serialized), 'utf8');
  } catch {
    // ignore non-critical cache write failure
  }
}

function recordRegisteredEmailHash(email: string, providers: string[] = []): void {
  const clean = email.trim().toLowerCase();
  if (!clean || !EMAIL_REGEX.test(clean)) return;
  const hashes = loadRegisteredEmailHashes();
  const h = hashRegisteredEmail(clean);
  const existing = hashes.get(h);
  const cleanProviders = Array.from(new Set(providers.filter(Boolean)));
  const nextProviders =
    cleanProviders.length > 0 ? cleanProviders : Array.from(new Set(existing || []));
  if (
    existing &&
    existing.length === nextProviders.length &&
    existing.every((p, idx) => p === nextProviders[idx])
  ) {
    return;
  }
  hashes.set(h, nextProviders);
  saveRegisteredEmailHashes(hashes);
}

function removeRegisteredEmailHash(email: string): void {
  const clean = email.trim().toLowerCase();
  if (!clean) return;
  const hashes = loadRegisteredEmailHashes();
  const h = hashRegisteredEmail(clean);
  if (!hashes.delete(h)) return;
  saveRegisteredEmailHashes(hashes);
}

function getFirebaseApiKeyFromConfig(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
      return typeof parsed.apiKey === 'string' ? parsed.apiKey : '';
    }
  } catch {
    // ignore
  }
  return '';
}

async function verifyFirebaseIdTokenAccount(
  idToken: string
): Promise<{ email: string; providers: string[] } | null> {
  const apiKey = getFirebaseApiKeyFromConfig();
  if (!apiKey || !idToken) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{
        email?: string;
        providerUserInfo?: Array<{ providerId?: string }>;
      }>;
    };
    const userObj = data?.users?.[0];
    const email = userObj?.email;
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email)) return null;
    const providers = Array.isArray(userObj?.providerUserInfo)
      ? userObj.providerUserInfo
          .map(p => (typeof p?.providerId === 'string' ? p.providerId : ''))
          .filter(Boolean)
      : [];
    return { email: email.trim().toLowerCase(), providers };
  } catch {
    return null;
  }
}

async function lookupFirebaseEmailAuthStatus(
  email: string
): Promise<{ registered: boolean; providers: string[] }> {
  const apiKey = getFirebaseApiKeyFromConfig();
  if (!apiKey) return { registered: false, providers: [] };
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: email,
          continueUri: 'http://localhost'
        }),
        signal: AbortSignal.timeout(2500)
      }
    );
    if (!resp.ok) return { registered: false, providers: [] };
    const data = (await resp.json()) as {
      registered?: boolean;
      allProviders?: string[];
      signinMethods?: string[];
    };
    const providers = Array.from(
      new Set([...(data.allProviders || []), ...(data.signinMethods || [])].filter(Boolean))
    );
    return {
      registered: Boolean(data.registered || providers.length > 0),
      providers
    };
  } catch {
    return { registered: false, providers: [] };
  }
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function getAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const envOrigins = (process.env.FRONTEND_ORIGIN || '')
    .split(',')
    .map(s => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  for (const o of envOrigins) allowed.add(o);

  const appUrl = process.env.APP_URL?.trim().replace(/\/$/, '');
  if (appUrl) allowed.add(appUrl);

  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  if (host) {
    allowed.add(`${proto}://${host}`);
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }
  return allowed;
}

function buildHouseholdSampleBatches(householdId: string, userId: string, actorName: string, refDate: string): FoodItem[] {
  const addDays = (days: number): string => {
    const d = new Date(refDate);
    d.setDate(d.getDate() + days);
    return d.toISOString().split('T')[0];
  };
  return [
    {
      id: genId('inv'),
      userId,
      householdId,
      addedByName: actorName,
      name: 'Fresh Curd Pouch',
      brand: 'Mother Dairy',
      barcode: '8901648002145',
      batchNumber: 'BATCH-CRD-104',
      supplierName: 'Metro Cold Chain Distributors',
      category: 'Dairy & Milk Products',
      quantity: 6,
      purchasedQuantity: 10,
      unit: 'Packets',
      purchaseDate: addDays(-7),
      manufacturingDate: addDays(-8),
      expiryDate: addDays(-2),
      expirySource: 'manufacturer',
      unitPrice: 35,
      price: 210,
      sellingPrice: 40,
      storageLocation: 'Refrigerator',
      lowStockThreshold: 4,
      excessStockThreshold: 25,
      status: 'active',
      notes: 'Expired chilled stock — schedule write-off'
    },
    {
      id: genId('inv'),
      userId,
      householdId,
      addedByName: actorName,
      name: 'Amul Taaza Toned Milk Packet (1L)',
      brand: 'Amul',
      barcode: '8901262010016',
      batchNumber: 'BATCH-MLK-209',
      supplierName: 'Anand Dairy Supply Co.',
      category: 'Dairy & Milk Products',
      quantity: 12,
      purchasedQuantity: 24,
      unit: 'Packets',
      purchaseDate: addDays(-2),
      manufacturingDate: addDays(-3),
      expiryDate: addDays(0),
      expirySource: 'manufacturer',
      unitPrice: 54,
      price: 648,
      sellingPrice: 58,
      storageLocation: 'Refrigerator',
      lowStockThreshold: 8,
      excessStockThreshold: 36,
      status: 'active',
      notes: 'Expiring today — move to front display shelf'
    },
    {
      id: genId('inv'),
      userId,
      householdId,
      addedByName: actorName,
      name: 'Alphonso Mango Juice Tetra Pak',
      brand: 'Tropicana',
      barcode: '8901491103418',
      batchNumber: 'BATCH-JCE-311',
      supplierName: 'PepsiCo Beverage Wholesale',
      category: 'Beverages & Juices',
      quantity: 18,
      purchasedQuantity: 24,
      unit: 'Packets',
      purchaseDate: addDays(-14),
      manufacturingDate: addDays(-60),
      expiryDate: addDays(1),
      expirySource: 'manufacturer',
      unitPrice: 110,
      price: 1980,
      sellingPrice: 125,
      storageLocation: 'Display Shelf / Counter',
      lowStockThreshold: 6,
      excessStockThreshold: 40,
      status: 'active',
      notes: 'Expiring tomorrow — promotional discount candidate'
    },
    {
      id: genId('inv'),
      userId,
      householdId,
      addedByName: actorName,
      name: 'Dairy Milk Silk Chocolate Bar',
      brand: 'Cadbury',
      barcode: '7622201440892',
      batchNumber: 'BATCH-CHC-418',
      supplierName: 'Mondelez Trade Partners',
      category: 'Biscuits & Chocolates',
      quantity: 4,
      purchasedQuantity: 20,
      unit: 'Pieces',
      purchaseDate: addDays(-20),
      manufacturingDate: addDays(-90),
      expiryDate: addDays(5),
      expirySource: 'manufacturer',
      unitPrice: 80,
      price: 320,
      sellingPrice: 95,
      storageLocation: 'Refrigerator',
      lowStockThreshold: 10,
      excessStockThreshold: 50,
      status: 'active',
      notes: 'Low stock & expiring within 7 days'
    },
    {
      id: genId('inv'),
      userId,
      householdId,
      addedByName: actorName,
      name: 'Marie Gold Biscuit Family Pack',
      brand: 'Britannia',
      barcode: '8901063010215',
      batchNumber: 'BATCH-BSC-522',
      supplierName: 'Britannia Institutional Supply',
      category: 'Biscuits & Chocolates',
      quantity: 22,
      purchasedQuantity: 30,
      unit: 'Packets',
      purchaseDate: addDays(-10),
      manufacturingDate: addDays(-45),
      expiryDate: addDays(12),
      expirySource: 'manufacturer',
      unitPrice: 30,
      price: 660,
      sellingPrice: 35,
      storageLocation: 'Display Shelf / Counter',
      lowStockThreshold: 8,
      excessStockThreshold: 45,
      status: 'active',
      notes: 'Expiring within 15 days'
    },
    {
      id: genId('inv'),
      userId,
      householdId,
      addedByName: actorName,
      name: '2-Minute Masala Instant Noodles',
      brand: 'Maggi',
      barcode: '8901058851298',
      batchNumber: 'BATCH-NDL-607',
      supplierName: 'Nestle Foodservice Logistics',
      category: 'Noodles & Pasta',
      quantity: 28,
      purchasedQuantity: 40,
      unit: 'Packets',
      purchaseDate: addDays(-18),
      manufacturingDate: addDays(-75),
      expiryDate: addDays(24),
      expirySource: 'manufacturer',
      unitPrice: 48,
      price: 1344,
      sellingPrice: 56,
      storageLocation: 'Warehouse / Dry Storage',
      lowStockThreshold: 10,
      excessStockThreshold: 60,
      status: 'active',
      notes: 'Expiring within 30 days'
    },
    {
      id: genId('inv'),
      userId,
      householdId,
      addedByName: actorName,
      name: 'Royal Basmati Rice Bag (5kg)',
      brand: 'India Gate',
      barcode: '8906002480112',
      batchNumber: 'BATCH-RIC-780',
      supplierName: 'KRBL Bulk Grains Agency',
      category: 'Rice, Flour & Pulses',
      quantity: 42,
      purchasedQuantity: 45,
      unit: 'Bags',
      purchaseDate: addDays(-5),
      manufacturingDate: addDays(-30),
      expiryDate: addDays(180),
      expirySource: 'manufacturer',
      unitPrice: 540,
      price: 22680,
      sellingPrice: 610,
      storageLocation: 'Warehouse / Dry Storage',
      lowStockThreshold: 8,
      excessStockThreshold: 30,
      status: 'active',
      notes: 'Excess bulk stock in dry warehouse rack B'
    },
    {
      id: genId('inv'),
      userId,
      householdId,
      addedByName: actorName,
      name: 'Refined Sunflower Cooking Oil Bottle',
      brand: 'Fortune',
      barcode: '8906007281140',
      batchNumber: 'BATCH-OIL-905',
      supplierName: 'Adani Wilmar Depot',
      category: 'Edible Oils & Ghee',
      quantity: 18,
      purchasedQuantity: 24,
      unit: 'Bottles',
      purchaseDate: addDays(-12),
      manufacturingDate: addDays(-40),
      expiryDate: addDays(210),
      expirySource: 'manufacturer',
      unitPrice: 145,
      price: 2610,
      sellingPrice: 165,
      storageLocation: 'Warehouse / Dry Storage',
      lowStockThreshold: 6,
      excessStockThreshold: 36,
      status: 'active',
      notes: 'Safe shelf stock for retail & kitchen prep'
    }
  ];
}

async function buildHouseholdStatePayload(user: ServerUserRecord, household: HouseholdInfo) {
  const hid = household.householdId;
  const [
    usersInHousehold,
    storedMembers,
    masterItems,
    freshnessRules,
    foodItems,
    purchaseLogs,
    consumptionLogs,
    wasteRecords,
    shoppingItems,
    notifications,
    allEmailLogs,
    allSmsLogs,
    customRecipes
  ] = await Promise.all([
    ServerDB.getUsersByHousehold(hid),
    ServerDB.getHouseholdMembers(hid),
    ServerDB.getMasterItems(hid),
    ServerDB.getFreshnessRules(hid),
    ServerDB.getInventory(hid),
    ServerDB.getPurchaseLogs(hid),
    ServerDB.getConsumptionLogs(hid),
    ServerDB.getWasteRecords(hid),
    ServerDB.getShoppingItems(hid),
    ServerDB.getNotifications(hid),
    ServerDB.getEmailLogsForHousehold(hid),
    ServerDB.getSmsLogsForHousehold(hid),
    ServerDB.getCustomRecipes(hid)
  ]);

  // Merge live registered user records with staff directory without exposing passwordHash
  const membersMap = new Map<string, HouseholdMember>();
  for (const m of storedMembers) {
    membersMap.set(m.email.trim().toLowerCase(), {
      ...m,
      householdId: hid,
      memberRole: normalizeBusinessRole(m.memberRole),
      notificationEmail: m.notificationEmail || m.email,
      hasAccount: false
    });
  }
  for (const u of usersInHousehold) {
    const emailKey = u.email.trim().toLowerCase();
    const existing = membersMap.get(emailKey);
    const normalizedRole = normalizeBusinessRole(u.memberRole);
    membersMap.set(emailKey, {
      memberId: existing?.memberId || `hm_user_${u.userId}`,
      userId: u.userId,
      householdId: hid,
      name: u.name,
      email: u.email,
      notificationEmail: u.notificationEmail || u.email,
      relation: u.relation || existing?.relation || getRoleDisplayLabel(normalizedRole),
      memberRole: normalizedRole,
      receiveExpiryAlerts: u.emailNotificationsEnabled !== false,
      receiveSmsAlerts: u.smsNotificationsEnabled === true,
      expiryWarningDays: u.expiryWarningDays,
      notifyOnDayOfExpiry: u.notifyOnDayOfExpiry,
      notifyOnExpired: u.notifyOnExpired,
      hasAccount: true,
      addedDate: existing?.addedDate || u.createdAt.split('T')[0]
    });
  }

  const members = Array.from(membersMap.values()).sort((a, b) =>
    a.addedDate.localeCompare(b.addedDate)
  );

  // Owners & Managers can view workspace-wide dispatch status; Staff see their own notification logs
  const visibleEmailLogs = isOwnerOrManager(user.memberRole)
    ? allEmailLogs
    : allEmailLogs.filter(
        l =>
          l.userId === user.userId ||
          l.recipientEmail.toLowerCase() === (user.notificationEmail || user.email).toLowerCase()
      );
  const visibleSmsLogs = isOwnerOrManager(user.memberRole)
    ? allSmsLogs
    : allSmsLogs.filter(log => log.userId === user.userId);

  return {
    user: toPublicAppUser(user, household),
    household,
    members,
    masterItems,
    freshnessRules,
    foodItems,
    purchaseLogs,
    consumptionLogs,
    wasteRecords,
    shoppingItems,
    notifications,
    emailLogs: visibleEmailLogs,
    smsLogs: visibleSmsLogs,
    customRecipes,
    emailSystemStatus: getEmailSystemStatus(),
    smsSystemStatus: getSmsSystemStatus(),
    referenceDate: household.referenceDate || todayIsoDate()
  };
}

async function startServer(): Promise<void> {
  await initDatabase();
  startBackendEmailScheduler();

  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  // Origin-aware CORS (never wildcard '*' with credentials)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const allowed = getAllowedOrigins(req);
      if (allowed.has(origin.replace(/\/$/, ''))) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Requested-With'
        );
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // CSRF check for mutating requests on /api/*
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const origin = req.headers.origin;
    const hasCustomHeader = req.headers['x-requested-with'] === 'FreshTrack';
    if (origin) {
      const allowed = getAllowedOrigins(req);
      if (!allowed.has(origin.replace(/\/$/, '')) && !hasCustomHeader) {
        res.status(403).json({ error: 'Cross-origin request blocked.' });
        return;
      }
    } else if (!hasCustomHeader && !req.headers.authorization) {
      // Allow same-origin curl/server checks when Authorization or X-Requested-With is provided,
      // and allow auth login/register/logout form posts
      const openPaths = [
        '/auth/login',
        '/auth/register',
        '/auth/logout',
        '/auth/check-email-registered',
        '/auth/recover-password'
      ];
      if (!openPaths.includes(req.path)) {
        res.status(403).json({ error: 'Missing X-Requested-With or Authorization header.' });
        return;
      }
    }
    next();
  });

  // --- Health ---
  app.get('/api/health', async (_req, res) => {
    try {
      await pingDatabase();
      res.json({
        ok: true,
        storageMode: getStorageMode(),
        emailSystemStatus: getEmailSystemStatus(),
        smsSystemStatus: getSmsSystemStatus()
      });
    } catch (err) {
      console.error('Health check database ping failed:', err);
      res.status(503).json({
        ok: false,
        storageMode: getStorageMode(),
        emailSystemStatus: getEmailSystemStatus(),
        smsSystemStatus: getSmsSystemStatus()
      });
    }
  });

  // --- Authentication & Business Registration ---
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      const mode = req.body?.mode === 'join' ? 'join' : 'create';
      const name = asCleanString(req.body?.name, 100);
      const email = asCleanString(req.body?.email, 150).toLowerCase();
      const notificationEmailInput = asCleanString(req.body?.notificationEmail, 150).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const relation = asCleanString(req.body?.relation, 50) || (mode === 'create' ? 'Business Owner' : 'Staff Member');
      const expiryWarningDays = Math.min(30, Math.max(1, Number(req.body?.expiryWarningDays) || 7));

      if (!name) {
        res.status(400).json({ error: 'Please enter your full name.' });
        return;
      }
      if (!email || !EMAIL_REGEX.test(email)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (password.length < 8 || password.length > 200) {
        res.status(400).json({ error: 'Password must be between 8 and 200 characters.' });
        return;
      }
      const notificationEmail =
        notificationEmailInput && EMAIL_REGEX.test(notificationEmailInput)
          ? notificationEmailInput
          : email;

      const existingUser = await ServerDB.findUserByEmail(email);
      if (existingUser) {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in with your password.'
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const today = todayIsoDate();
      const userId = genId('usr');

      if (mode === 'join') {
        const inviteCode = asCleanString(req.body?.inviteCode, 32).toUpperCase();
        if (!inviteCode) {
          res.status(400).json({ error: 'Please enter your business staff invitation code.' });
          return;
        }
        const household = await ServerDB.findHouseholdByInviteCode(inviteCode);
        if (!household) {
          res.status(404).json({
            error: 'Invalid invitation code. Ask your Business Owner for the active FreshKeep Business Code.'
          });
          return;
        }

        const existingUsers = await ServerDB.getUsersByHousehold(household.householdId);
        const existingDirectory = await ServerDB.getHouseholdMembers(household.householdId);
        const preInvited = existingDirectory.find(m => m.email.toLowerCase() === email);
        const combinedUniqueEmails = new Set([
          ...existingUsers.map(u => u.email.toLowerCase()),
          ...existingDirectory.map(m => m.email.toLowerCase())
        ]);
        if (!combinedUniqueEmails.has(email) && combinedUniqueEmails.size >= household.maxMembers) {
          res.status(400).json({
            error: `This business workspace has reached its ${household.maxMembers}-staff limit. Ask the Business Owner to increase the staff limit.`
          });
          return;
        }

        const assignedRole = preInvited ? normalizeBusinessRole(preInvited.memberRole) : 'staff';
        const effectiveRole = assignedRole === 'business_owner' ? 'staff' : assignedRole;
        const effectiveTitle = asCleanString(req.body?.relation, 50) || preInvited?.relation || getRoleDisplayLabel(effectiveRole);

        const newUser: ServerUserRecord = {
          userId,
          householdId: household.householdId,
          name,
          email,
          notificationEmail,
          passwordHash: hashPassword(password),
          relation: effectiveTitle,
          memberRole: effectiveRole,
          emailNotificationsEnabled: true,
          smsNotificationsEnabled: false,
          expiryWarningDays,
          lowStockThreshold: 5,
          notifyOnDayOfExpiry: true,
          notifyOnExpired: true,
          browserNotificationsEnabled: false,
          avatar: DEFAULT_AVATAR,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        await ServerDB.insertUser(newUser);
        await ServerDB.upsertHouseholdMember({
          memberId: preInvited?.memberId || genId('hm'),
          userId,
          householdId: household.householdId,
          name,
          email,
          notificationEmail,
          relation: effectiveTitle,
          memberRole: effectiveRole,
          receiveExpiryAlerts: true,
          expiryWarningDays,
          notifyOnDayOfExpiry: true,
          notifyOnExpired: true,
          hasAccount: true,
          addedDate: preInvited?.addedDate || today
        });

        broadcastHouseholdUpdate(household.householdId, 'members', name);
        const token = signAuthToken({
          userId,
          householdId: household.householdId,
          email
        });
        setSessionCookie(res, token, req);

        res.status(201).json({
          success: true,
          token,
          user: toPublicAppUser(newUser, household),
          household,
          message: `Joined "${household.name}" successfully!`
        });
        return;
      }

      // Create new business workspace
      const householdName =
        asCleanString(req.body?.householdName || req.body?.businessName, 100) ||
        `${name.split(' ')[0]}'s Store`;
      const rawBizType = asCleanString(req.body?.businessType, 40) as BusinessType;
      const businessType: BusinessType = BUSINESS_TYPES.includes(rawBizType) ? rawBizType : 'Shop';
      const maxMembers = Math.max(1, Math.min(50, Number(req.body?.householdSize) || 6));
      const currency = asCleanString(req.body?.currency, 8) || '₹';

      let inviteCode = generateInviteCode();
      while (await ServerDB.findHouseholdByInviteCode(inviteCode)) {
        inviteCode = generateInviteCode();
      }

      const rawExtras: unknown[] = Array.isArray(req.body?.additionalMemberEmails)
        ? req.body.additionalMemberEmails
        : [];
      const seenEmails = new Set<string>([email]);
      const extraEmails: string[] = [];

      for (const raw of rawExtras) {
        const cleanExtra = asCleanString(raw, 150).toLowerCase();
        if (!cleanExtra) continue;
        if (!EMAIL_REGEX.test(cleanExtra)) {
          res.status(400).json({ error: `Invalid staff member email format: "${cleanExtra}".` });
          return;
        }
        if (seenEmails.has(cleanExtra)) {
          res.status(400).json({
            error: `Duplicate email "${cleanExtra}". Each employee must have a unique email.`
          });
          return;
        }
        seenEmails.add(cleanExtra);
        extraEmails.push(cleanExtra);
      }

      if (1 + extraEmails.length > maxMembers) {
        res.status(400).json({
          error: `You selected ${maxMembers} staff seat(s), so at most ${maxMembers} employee emails can be connected.`
        });
        return;
      }

      const householdId = genId('hh');
      const household: HouseholdInfo = {
        householdId,
        name: householdName,
        businessType,
        inviteCode,
        adminUserId: userId,
        maxMembers,
        currency,
        referenceDate: today,
        createdAt: nowIso
      };

      const ownerUser: ServerUserRecord = {
        userId,
        householdId,
        name,
        email,
        notificationEmail,
        passwordHash: hashPassword(password),
        relation,
        memberRole: 'business_owner',
        emailNotificationsEnabled: true,
        smsNotificationsEnabled: false,
        expiryWarningDays,
        lowStockThreshold: 5,
        notifyOnDayOfExpiry: true,
        notifyOnExpired: true,
        browserNotificationsEnabled: false,
        avatar: DEFAULT_AVATAR,
        createdAt: nowIso,
        updatedAt: nowIso
      };

      await ServerDB.insertHousehold(household);
      await ServerDB.insertUser(ownerUser);

      await ServerDB.upsertHouseholdMember({
        memberId: genId('hm'),
        userId,
        householdId,
        name,
        email,
        notificationEmail,
        relation,
        memberRole: 'business_owner',
        receiveExpiryAlerts: true,
        expiryWarningDays,
        notifyOnDayOfExpiry: true,
        notifyOnExpired: true,
        hasAccount: true,
        addedDate: today
      });

      for (const extra of extraEmails) {
        const derived = extra.split('@')[0].replace(/[._-]/g, ' ');
        const display = derived.charAt(0).toUpperCase() + derived.slice(1);
        await ServerDB.upsertHouseholdMember({
          memberId: genId('hm'),
          userId: '',
          householdId,
          name: display,
          email: extra,
          notificationEmail: extra,
          relation: 'Staff Member',
          memberRole: 'staff',
          receiveExpiryAlerts: true,
          expiryWarningDays,
          notifyOnDayOfExpiry: true,
          notifyOnExpired: true,
          hasAccount: false,
          addedDate: today
        });
      }

      // Seed packaged product catalog & freshness rules scoped to this business
      const seedMasters = buildSeedMasterItems(userId).map(m => ({ ...m, householdId }));
      const seedRules = buildSeedFreshnessRules(userId).map(r => ({ ...r, householdId }));
      await ServerDB.saveMasterItemsBulk(householdId, seedMasters);
      await ServerDB.saveFreshnessRulesBulk(householdId, seedRules);
      const token = signAuthToken({ userId, householdId, email });
      setSessionCookie(res, token, req);

      res.status(201).json({
        success: true,
        token,
        user: toPublicAppUser(ownerUser, household),
        household,
        inviteCode,
        message: `${businessType} "${householdName}" registered! Share invite code ${inviteCode} with managers and staff.`
      });
    } catch (err: any) {
      console.error('Register error:', err);
      res.status(500).json({ error: err?.message || 'Registration failed.' });
    }
  });

  app.post(
    '/api/auth/recovery-codes',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      if (!currentPassword || !verifyPassword(currentPassword, req.authUser!.passwordHash)) {
        res.status(403).json({ error: 'Enter your current password to generate recovery codes.' });
        return;
      }

      try {
        const codes = Array.from(
          { length: PASSWORD_RECOVERY_CODE_COUNT },
          createPasswordRecoveryCode
        );
        const codeHashes = codes.map(code => {
          const hash = hashPasswordRecoveryCode(code);
          if (!hash) throw new Error('Generated recovery code has an invalid format.');
          return hash;
        });
        const saved = await ServerDB.replacePasswordRecoveryCodeHashes(
          req.authUser!.userId,
          codeHashes,
          new Date().toISOString()
        );
        if (!saved) {
          res.status(404).json({ error: 'Account not found. Please sign in again.' });
          return;
        }
        res.json({
          codes,
          message: 'Save these recovery codes now. They will not be shown again.'
        });
      } catch {
        console.error('Recovery code enrollment failed.');
        res.status(500).json({ error: 'Could not generate recovery codes right now.' });
      }
    }
  );

  app.post('/api/auth/recover-password', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const email = asCleanString(req.body?.email, 150).toLowerCase();
    const codeHash = hashPasswordRecoveryCode(req.body?.recoveryCode);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (!email || !EMAIL_REGEX.test(email) || !codeHash) {
      res.status(400).json({ error: 'Registered email or recovery code is invalid.' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'The passwords do not match.' });
      return;
    }
    if (!isStrongPassword(password)) {
      res.status(400).json({
        error: 'Use at least 12 characters and include at least 3 of: lowercase, uppercase, number, and symbol.'
      });
      return;
    }

    try {
      const user = await ServerDB.findUserByEmail(email);
      if (!user || !user.passwordRecoveryCodeHashes?.includes(codeHash)) {
        res.status(400).json({ error: 'Registered email or recovery code is invalid.' });
        return;
      }

      const updated = await ServerDB.consumePasswordRecoveryCode(
        user.userId,
        user.email,
        codeHash,
        hashPassword(password),
        new Date().toISOString()
      );
      if (!updated) {
        res.status(400).json({ error: 'Registered email or recovery code is invalid.' });
        return;
      }
      clearSessionCookie(res, req);
      res.json({
        message: 'Password reset successfully. Please log in with your new password.'
      });
    } catch {
      console.error('Password recovery could not be completed.');
      res.status(500).json({ error: 'Unable to change your password right now.' });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const email = asCleanString(req.body?.email, 150).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Please enter both your email and password.' });
        return;
      }

      let user = await ServerDB.findUserByEmail(email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        res.status(401).json({
          error: 'Invalid email or password.'
        });
        return;
      }

      let household = user.householdId
        ? await ServerDB.findHouseholdById(user.householdId)
        : null;
      const inviteCode = asCleanString(req.body?.inviteCode, 32).toUpperCase();
      if (!household && inviteCode) {
        const target = await ServerDB.findHouseholdByInviteCode(inviteCode);
        if (target) {
          const [members, users] = await Promise.all([
            ServerDB.getHouseholdMembers(target.householdId),
            ServerDB.getUsersByHousehold(target.householdId)
          ]);
          const currentEmails = new Set([
            ...members.map(member => member.email.toLowerCase()),
            ...users.map(member => member.email.toLowerCase())
          ]);
          const userEmailLower = user.email.toLowerCase();
          if (!currentEmails.has(userEmailLower) && currentEmails.size >= target.maxMembers) {
            res.status(400).json({ error: `This business has reached its ${target.maxMembers}-staff limit.` });
            return;
          }
          const existingMember = members.find(member => member.email.toLowerCase() === userEmailLower);
          const preRole = existingMember ? normalizeBusinessRole(existingMember.memberRole) : 'staff';
          const effectiveRole = preRole === 'business_owner' ? 'staff' : preRole;
          const updated = await ServerDB.updateUser(user.userId, {
            householdId: target.householdId,
            memberRole: effectiveRole,
            updatedAt: new Date().toISOString()
          });
          if (!updated) {
            res.status(500).json({ error: 'Could not attach the account to the invited business workspace.' });
            return;
          }
          user = updated;
          await ServerDB.upsertHouseholdMember({
            memberId: existingMember?.memberId || genId('hm'),
            userId: user.userId,
            householdId: target.householdId,
            name: user.name,
            email: user.email,
            notificationEmail: user.notificationEmail || user.email,
            relation: user.relation || existingMember?.relation || getRoleDisplayLabel(effectiveRole),
            memberRole: effectiveRole,
            receiveExpiryAlerts: user.emailNotificationsEnabled,
            expiryWarningDays: user.expiryWarningDays,
            notifyOnDayOfExpiry: user.notifyOnDayOfExpiry,
            notifyOnExpired: user.notifyOnExpired,
            hasAccount: true,
            addedDate: existingMember?.addedDate || todayIsoDate()
          });
          household = target;
          broadcastHouseholdUpdate(target.householdId, 'members', user.name);
        }
      }
      if (!household) {
        res.status(403).json({ error: 'No active business workspace is linked to this account. Sign in with a valid business staff invitation code.' });
        return;
      }

      const token = signAuthToken({
        userId: user.userId,
        householdId: household.householdId,
        email: user.email
      });
      setSessionCookie(res, token, req);

      res.json({
        token,
        user: toPublicAppUser(user, household),
        household
      });
    } catch (err: any) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  app.post('/api/auth/sync-registered-email', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        res.status(401).json({ error: 'Missing Firebase ID token.' });
        return;
      }
      const verifiedAccount = await verifyFirebaseIdTokenAccount(token);
      if (!verifiedAccount) {
        res.status(401).json({ error: 'Invalid Firebase ID token.' });
        return;
      }
      if (req.body?.action === 'remove') {
        removeRegisteredEmailHash(verifiedAccount.email);
      } else {
        recordRegisteredEmailHash(verifiedAccount.email, verifiedAccount.providers);
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Could not sync registration status.' });
    }
  });

  app.post('/api/auth/check-email-registered', async (req: Request, res: Response) => {
    try {
      const email = asCleanString(req.body?.email, 150).toLowerCase();
      if (!email || !EMAIL_REGEX.test(email)) {
        res.json({ registered: false, providers: [] });
        return;
      }
      const hashes = loadRegisteredEmailHashes();
      const hashed = hashRegisteredEmail(email);
      const inHashIndex = hashes.has(hashed);
      const cachedProviders = hashes.get(hashed) || [];
      const inServerDb = Boolean(await ServerDB.findUserByEmail(email).catch(() => null));
      const fbCheck = await lookupFirebaseEmailAuthStatus(email);

      const providers = Array.from(new Set([...cachedProviders, ...fbCheck.providers]));
      res.json({
        registered: inHashIndex || inServerDb || fbCheck.registered,
        providers
      });
    } catch {
      res.json({ registered: false, providers: [] });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({
      user: toPublicAppUser(req.authUser!, req.household!),
      household: req.household
    });
  });

  // --- Shared Household State & Live SSE Stream ---
  app.get('/api/household/state', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const payload = await buildHouseholdStatePayload(req.authUser!, req.household!);
      res.json(payload);
    } catch (err: any) {
      console.error('Household state error:', err);
      res.status(500).json({ error: 'Failed to load shared household state.' });
    }
  });

  app.get('/api/events', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const removeClient = addSseClient(req.household!.householdId, res);
    res.write(
      `event: connected\ndata: ${JSON.stringify({ householdId: req.household!.householdId })}\n\n`
    );

    req.on('close', () => {
      removeClient();
    });
  });

  // --- Join Another Household via Invite Code (for logged-in users) ---
  app.post('/api/household/join', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const inviteCode = asCleanString(req.body?.inviteCode, 32).toUpperCase();
      if (!inviteCode) {
        res.status(400).json({ error: 'Invitation code is required.' });
        return;
      }

      const targetHousehold = await ServerDB.findHouseholdByInviteCode(inviteCode);
      if (!targetHousehold) {
        res.status(404).json({ error: 'Invalid household invitation code.' });
        return;
      }

      const authUser = req.authUser!;
      if (targetHousehold.householdId === authUser.householdId) {
        res.json({
          user: toPublicAppUser(authUser, targetHousehold),
          household: targetHousehold
        });
        return;
      }

      const targetUsers = await ServerDB.getUsersByHousehold(targetHousehold.householdId);
      const targetMembers = await ServerDB.getHouseholdMembers(targetHousehold.householdId);
      const targetEmails = new Set([
        ...targetUsers.map(member => member.email.toLowerCase()),
        ...targetMembers.map(member => member.email.toLowerCase())
      ]);
      if (
        !targetEmails.has(authUser.email.toLowerCase()) &&
        targetEmails.size >= targetHousehold.maxMembers
      ) {
        res.status(400).json({
          error: `This business workspace has reached its ${targetHousehold.maxMembers}-staff limit.`
        });
        return;
      }

      const previousMembers = await ServerDB.getHouseholdMembers(authUser.householdId);
      const previousMember = previousMembers.find(member => member.userId === authUser.userId);
      if (previousMember) {
        await ServerDB.deleteHouseholdMember(authUser.householdId, previousMember.memberId);
      }

      const existingTargetMember = targetMembers.find(
        m => m.email.toLowerCase() === authUser.email.toLowerCase()
      );
      const preRole = existingTargetMember ? normalizeBusinessRole(existingTargetMember.memberRole) : 'staff';
      const effectiveRole = preRole === 'business_owner' ? 'staff' : preRole;

      const updatedUser = await ServerDB.updateUser(authUser.userId, {
        householdId: targetHousehold.householdId,
        memberRole: effectiveRole,
        updatedAt: new Date().toISOString()
      });

      await ServerDB.upsertHouseholdMember({
        memberId: existingTargetMember?.memberId || genId('hm'),
        userId: authUser.userId,
        householdId: targetHousehold.householdId,
        name: authUser.name,
        email: authUser.email,
        notificationEmail: authUser.notificationEmail,
        relation: authUser.relation || existingTargetMember?.relation || getRoleDisplayLabel(effectiveRole),
        memberRole: effectiveRole,
        receiveExpiryAlerts: authUser.emailNotificationsEnabled,
        expiryWarningDays: authUser.expiryWarningDays,
        notifyOnDayOfExpiry: authUser.notifyOnDayOfExpiry,
        notifyOnExpired: authUser.notifyOnExpired,
        hasAccount: true,
        addedDate: existingTargetMember?.addedDate || todayIsoDate()
      });

      const token = signAuthToken({
        userId: authUser.userId,
        householdId: targetHousehold.householdId,
        email: authUser.email
      });
      setSessionCookie(res, token, req);

      broadcastHouseholdUpdate(targetHousehold.householdId, 'members', authUser.name);

      res.json({
        token,
        user: toPublicAppUser(updatedUser!, targetHousehold),
        household: targetHousehold
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to join business workspace.' });
    }
  });

  app.post(
    '/api/household/invite-code/regenerate',
    requireAuth,
    requireBusinessOwner,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        let nextCode = generateInviteCode();
        while (await ServerDB.findHouseholdByInviteCode(nextCode)) {
          nextCode = generateInviteCode();
        }
        const updated = await ServerDB.updateHousehold(req.household!.householdId, {
          inviteCode: nextCode
        });
        broadcastHouseholdUpdate(req.household!.householdId, 'household', req.authUser!.name);
        res.json({ household: updated });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Could not regenerate staff invitation code.' });
      }
    }
  );

  app.patch('/api/household/settings', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const household = req.household!;
      const user = req.authUser!;
      const patch: Partial<HouseholdInfo> = {};

      if (typeof req.body?.referenceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.referenceDate)) {
        patch.referenceDate = req.body.referenceDate;
      }

      if (isBusinessOwner(user.memberRole)) {
        if (typeof req.body?.name === 'string' && req.body.name.trim()) {
          patch.name = asCleanString(req.body.name, 100);
        }
        if (typeof req.body?.businessType === 'string') {
          const bt = asCleanString(req.body.businessType, 40) as BusinessType;
          if (BUSINESS_TYPES.includes(bt)) {
            patch.businessType = bt;
          }
        }
        if (req.body?.maxMembers !== undefined) {
          patch.maxMembers = Math.max(1, Math.min(50, Number(req.body.maxMembers) || household.maxMembers));
        }
        if (typeof req.body?.currency === 'string' && req.body.currency.trim()) {
          patch.currency = asCleanString(req.body.currency, 8);
        }
      }

      const dateChanged = Boolean(
        patch.referenceDate && patch.referenceDate !== household.referenceDate
      );
      const updated = await ServerDB.updateHousehold(household.householdId, patch);
      let emailResult = null;
      if (patch.referenceDate) {
        emailResult = await runHouseholdNotificationsAndEmails(
          household.householdId,
          patch.referenceDate,
          {
            actorUserId: user.userId,
            forceOnDateChange: dateChanged
          }
        );
      }
      broadcastHouseholdUpdate(household.householdId, 'household', user.name);
      res.json({ household: updated, emailResult });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to update household settings.' });
    }
  });

  // --- Member Personal Profile & Email Notification Settings ---
  app.put('/api/profile/preferences', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const household = req.household!;
      const name = asCleanString(req.body?.name, 100) || user.name;
      const notifEmail = asCleanString(req.body?.notificationEmail, 150).toLowerCase();
      const rawPhoneNumber =
        req.body?.phoneNumber !== undefined
          ? asCleanString(req.body.phoneNumber, 40)
          : user.phoneNumber || '';
      const phoneNumber = rawPhoneNumber.replace(/[()\s.-]/g, '');
      if (
        req.body?.smsNotificationsEnabled !== undefined &&
        typeof req.body.smsNotificationsEnabled !== 'boolean'
      ) {
        res.status(400).json({ error: 'SMS alert preference must be true or false.' });
        return;
      }
      const smsNotificationsEnabled =
        req.body?.smsNotificationsEnabled !== undefined
          ? Boolean(req.body.smsNotificationsEnabled)
          : user.smsNotificationsEnabled === true;

      if (notifEmail && !EMAIL_REGEX.test(notifEmail)) {
        res.status(400).json({ error: 'Please enter a valid notification email address.' });
        return;
      }
      if (phoneNumber && !PHONE_E164_REGEX.test(phoneNumber)) {
        res.status(400).json({
          error: 'Enter the mobile number in international format, for example +14155552671.'
        });
        return;
      }
      if (smsNotificationsEnabled && !phoneNumber) {
        res.status(400).json({ error: 'Enter a valid mobile number to enable SMS alerts.' });
        return;
      }

      const patch: Partial<ServerUserRecord> = {
        name,
        notificationEmail: notifEmail || user.notificationEmail || user.email,
        phoneNumber,
        smsNotificationsEnabled,
        emailNotificationsEnabled:
          req.body?.emailNotificationsEnabled !== undefined
            ? Boolean(req.body.emailNotificationsEnabled)
            : user.emailNotificationsEnabled,
        expiryWarningDays:
          req.body?.expiryWarningDays !== undefined
            ? Math.min(30, Math.max(1, Number(req.body.expiryWarningDays) || 1))
            : user.expiryWarningDays,
        lowStockThreshold:
          req.body?.lowStockThreshold !== undefined
            ? Math.max(0, Number(req.body.lowStockThreshold) || 0)
            : user.lowStockThreshold,
        notifyOnDayOfExpiry:
          req.body?.notifyOnDayOfExpiry !== undefined
            ? Boolean(req.body.notifyOnDayOfExpiry)
            : user.notifyOnDayOfExpiry,
        notifyOnExpired:
          req.body?.notifyOnExpired !== undefined
            ? Boolean(req.body.notifyOnExpired)
            : user.notifyOnExpired,
        browserNotificationsEnabled:
          req.body?.browserNotificationsEnabled !== undefined
            ? Boolean(req.body.browserNotificationsEnabled)
            : user.browserNotificationsEnabled,
        updatedAt: new Date().toISOString()
      };

      const updatedUser = await ServerDB.updateUser(user.userId, patch);

      // Business Owner can optionally update business-wide name, type, staff limit, and currency
      let updatedHousehold = household;
      if (isBusinessOwner(user.memberRole)) {
        const hhPatch: Partial<HouseholdInfo> = {};
        if (typeof req.body?.householdName === 'string' && req.body.householdName.trim()) {
          hhPatch.name = asCleanString(req.body.householdName, 100);
        }
        if (typeof req.body?.businessType === 'string') {
          const bt = asCleanString(req.body.businessType, 40) as BusinessType;
          if (BUSINESS_TYPES.includes(bt)) {
            hhPatch.businessType = bt;
          }
        }
        if (req.body?.householdSize !== undefined) {
          hhPatch.maxMembers = Math.max(1, Math.min(50, Number(req.body.householdSize) || household.maxMembers));
        }
        if (typeof req.body?.currency === 'string' && req.body.currency.trim()) {
          hhPatch.currency = asCleanString(req.body.currency, 8);
        }
        if (Object.keys(hhPatch).length > 0) {
          updatedHousehold = (await ServerDB.updateHousehold(household.householdId, hhPatch)) || household;
        }
      }

      const members = await ServerDB.getHouseholdMembers(household.householdId);
      const existingMember = members.find(m => m.email.toLowerCase() === user.email.toLowerCase());
      await ServerDB.upsertHouseholdMember({
        memberId: existingMember?.memberId || `hm_user_${user.userId}`,
        userId: user.userId,
        householdId: household.householdId,
        name: updatedUser!.name,
        email: updatedUser!.email,
        notificationEmail: updatedUser!.notificationEmail,
        relation: existingMember?.relation || updatedUser!.relation,
        memberRole: normalizeBusinessRole(updatedUser!.memberRole),
        receiveExpiryAlerts: updatedUser!.emailNotificationsEnabled,
        expiryWarningDays: updatedUser!.expiryWarningDays,
        notifyOnDayOfExpiry: updatedUser!.notifyOnDayOfExpiry,
        notifyOnExpired: updatedUser!.notifyOnExpired,
        hasAccount: true,
        addedDate: existingMember?.addedDate || todayIsoDate()
      });

      const emailResult = await runHouseholdNotificationsAndEmails(
        household.householdId,
        updatedHousehold.referenceDate || todayIsoDate(),
        {
          actorUserId: user.userId
        }
      );
      broadcastHouseholdUpdate(household.householdId, 'profile', updatedUser!.name);

      res.json({
        user: toPublicAppUser(updatedUser!, updatedHousehold),
        household: updatedHousehold,
        emailResult
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Could not update preferences.' });
    }
  });

  // --- Staff Directory & RBAC Role Management ---
  app.post('/api/household/members', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const household = req.household!;
      const email = asCleanString(req.body?.email, 150).toLowerCase();
      const notificationEmail = asCleanString(req.body?.notificationEmail, 150).toLowerCase() || email;
      const name = asCleanString(req.body?.name, 100);
      const receiveExpiryAlerts = req.body?.receiveExpiryAlerts !== false;
      const memberIdInput = asCleanString(req.body?.memberId, 128);

      if (!name || !EMAIL_REGEX.test(email) || !EMAIL_REGEX.test(notificationEmail)) {
        res.status(400).json({ error: 'Valid employee name and email are required.' });
        return;
      }

      const existingMembers = await ServerDB.getHouseholdMembers(household.householdId);
      const existingById = memberIdInput
        ? existingMembers.find(m => m.memberId === memberIdInput)
        : undefined;
      const existingByEmail = existingMembers.find(m => m.email.toLowerCase() === email);
      const target = existingById || existingByEmail;

      const isSelf =
        target &&
        (target.userId === user.userId || target.email.toLowerCase() === user.email.toLowerCase());
      if (!isBusinessOwner(user.memberRole) && !isSelf) {
        res.status(403).json({
          error: 'Only the Business Owner can add or modify staff accounts and roles.'
        });
        return;
      }

      if (!target && existingMembers.length >= household.maxMembers) {
        res.status(400).json({
          error: `Staff seat limit reached (${household.maxMembers} staff). Increase staff capacity in Business Settings or remove an inactive employee first.`
        });
        return;
      }

      const currentTargetRole = target ? normalizeBusinessRole(target.memberRole) : 'staff';
      let nextRole = currentTargetRole;
      if (isBusinessOwner(user.memberRole) && req.body?.memberRole !== undefined) {
        const requested = normalizeBusinessRole(String(req.body.memberRole));
        if (currentTargetRole === 'business_owner') {
          nextRole = 'business_owner'; // Protect Business Owner from accidental self-demotion
        } else {
          nextRole = requested === 'manager' ? 'manager' : 'staff';
        }
      }

      const relation =
        asCleanString(req.body?.relation, 50) ||
        target?.relation ||
        getRoleDisplayLabel(nextRole);

      const member: HouseholdMember = {
        memberId: target?.memberId || genId('hm'),
        userId: target?.userId || '',
        householdId: household.householdId,
        name,
        email: target ? target.email : email,
        notificationEmail,
        relation,
        memberRole: nextRole,
        receiveExpiryAlerts,
        expiryWarningDays: Number(req.body?.expiryWarningDays) || target?.expiryWarningDays || 7,
        notifyOnDayOfExpiry:
          req.body?.notifyOnDayOfExpiry !== undefined
            ? Boolean(req.body.notifyOnDayOfExpiry)
            : target?.notifyOnDayOfExpiry ?? true,
        notifyOnExpired:
          req.body?.notifyOnExpired !== undefined
            ? Boolean(req.body.notifyOnExpired)
            : target?.notifyOnExpired ?? true,
        hasAccount: target?.hasAccount ?? false,
        addedDate: target?.addedDate || todayIsoDate()
      };

      await ServerDB.upsertHouseholdMember(member);

      // Sync to registered user account if this employee has an account
      const linkedUser = await ServerDB.findUserByEmail(member.email);
      if (linkedUser && linkedUser.householdId === household.householdId) {
        await ServerDB.updateUser(linkedUser.userId, {
          name: member.name,
          relation: member.relation,
          memberRole: nextRole,
          notificationEmail: member.notificationEmail || member.email,
          emailNotificationsEnabled: member.receiveExpiryAlerts,
          expiryWarningDays: member.expiryWarningDays || 7,
          notifyOnDayOfExpiry: member.notifyOnDayOfExpiry ?? true,
          notifyOnExpired: member.notifyOnExpired ?? true,
          updatedAt: new Date().toISOString()
        });
      }

      broadcastHouseholdUpdate(household.householdId, 'members', user.name);
      res.json({ member });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Could not save staff member.' });
    }
  });

  app.delete(
    '/api/household/members/:memberId',
    requireAuth,
    requireBusinessOwner,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const householdId = req.household!.householdId;
        const memberId = asCleanString(req.params.memberId, 128);
        const members = await ServerDB.getHouseholdMembers(householdId);
        const target = members.find(m => m.memberId === memberId);
        if (!target) {
          res.status(404).json({ error: 'Employee not found in this business.' });
          return;
        }
        if (target.userId === req.authUser!.userId || isBusinessOwner(target.memberRole)) {
          res.status(400).json({ error: 'Business Owner cannot remove themselves.' });
          return;
        }
        if (target.userId) {
          await ServerDB.updateUser(target.userId, {
            householdId: '',
            updatedAt: new Date().toISOString()
          });
        }
        await ServerDB.deleteHouseholdMember(householdId, memberId);
        broadcastHouseholdUpdate(householdId, 'members', req.authUser!.name);
        res.json({ ok: true });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Failed to remove staff member.' });
      }
    }
  );

  // --- Packaged Product Catalog & Freshness Rules (Owner & Manager) ---
  app.post('/api/master', requireAuth, requireOwnerOrManager, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const uid = req.authUser!.userId;
      const groceryName = asCleanString(req.body?.groceryName, 120);
      if (!groceryName) {
        res.status(400).json({ error: 'Product name is required.' });
        return;
      }
      const normalizedName = groceryName.toLowerCase();
      const existingList = await ServerDB.getMasterItems(hid);
      const groceryIdInput = asCleanString(req.body?.groceryId, 128);
      const duplicate = existingList.find(
        m => m.normalizedName === normalizedName && (!groceryIdInput || m.groceryId !== groceryIdInput)
      );
      if (duplicate && !groceryIdInput) {
        res.json({ masterItem: duplicate });
        return;
      }

      const masterItem: GroceryMasterItem = {
        groceryId: groceryIdInput || genId('gm'),
        userId: uid,
        householdId: hid,
        groceryName,
        normalizedName,
        category: (asCleanString(req.body?.category, 60) || 'Other Packaged') as FoodCategory,
        brand: asCleanString(req.body?.brand, 80) || undefined,
        barcode: asCleanString(req.body?.barcode, 64) || undefined,
        defaultSupplier: asCleanString(req.body?.defaultSupplier, 100) || undefined,
        unit: asCleanString(req.body?.unit, 30) || 'Packets',
        defaultStorageType: (asCleanString(req.body?.defaultStorageType, 40) ||
          'Warehouse / Dry Storage') as StorageLocation,
        defaultShelfLifeDays: Math.max(1, Number(req.body?.defaultShelfLifeDays) || 90),
        lowStockThreshold: Math.max(0, Number(req.body?.lowStockThreshold ?? 5)),
        excessStockThreshold:
          req.body?.excessStockThreshold !== undefined
            ? Math.max(1, Number(req.body.excessStockThreshold))
            : undefined,
        defaultPrice: Math.max(0, Number(req.body?.defaultPrice) || 0),
        sellingPrice:
          req.body?.sellingPrice !== undefined ? Math.max(0, Number(req.body.sellingPrice)) : undefined,
        createdAt: new Date().toISOString()
      };

      await ServerDB.upsertMasterItem(masterItem);
      broadcastHouseholdUpdate(hid, 'master', req.authUser!.name);
      res.json({ masterItem });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Could not save product catalog item.' });
    }
  });

  app.delete('/api/master/:groceryId', requireAuth, requireOwnerOrManager, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const groceryId = asCleanString(req.params.groceryId, 128);
      await ServerDB.deleteMasterItem(hid, groceryId);
      broadcastHouseholdUpdate(hid, 'master', req.authUser!.name);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to delete product catalog item.' });
    }
  });

  app.put('/api/freshness-rules', requireAuth, requireOwnerOrManager, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const uid = req.authUser!.userId;
      const groceryId = asCleanString(req.body?.groceryId, 128);
      const groceryName = asCleanString(req.body?.groceryName, 120);
      const storageType = (asCleanString(req.body?.storageType, 40) || 'Warehouse / Dry Storage') as StorageLocation;
      const ruleId =
        asCleanString(req.body?.ruleId, 128) ||
        `rule_${groceryId}_${storageType.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

      const rule: FreshnessRule = {
        ruleId,
        userId: uid,
        householdId: hid,
        groceryId,
        groceryName,
        storageType,
        estimatedShelfLife: Math.max(1, Number(req.body?.estimatedShelfLife) || 90),
        unit: req.body?.unit === 'weeks' || req.body?.unit === 'months' ? req.body.unit : 'days'
      };
      await ServerDB.upsertFreshnessRule(rule);
      broadcastHouseholdUpdate(hid, 'master', req.authUser!.name);
      res.json({ rule });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save shelf-life rule.' });
    }
  });

  // --- Shared Purchases & Inventory ---
  app.post('/api/purchases', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const user = req.authUser!;
      const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
      if (entries.length === 0) {
        res.status(400).json({ error: 'Provide at least one grocery purchase entry.' });
        return;
      }

      let masterItems = await ServerDB.getMasterItems(hid);
      let inventory = await ServerDB.getInventory(hid);
      const createdBatches: FoodItem[] = [];
      const purchaseLogs: PurchaseLog[] = [];

      for (const raw of entries) {
        const groceryName = asCleanString(raw?.groceryName, 120);
        const quantity = Number(raw?.quantity);
        if (!groceryName || !Number.isFinite(quantity) || quantity <= 0) continue;

        const norm = groceryName.toLowerCase();
        const category = (asCleanString(raw?.category, 60) || 'Other Packaged') as FoodCategory;
        const unit = asCleanString(raw?.unit, 30) || 'Packets';
        const storageLocation = (asCleanString(raw?.storageLocation, 40) ||
          'Warehouse / Dry Storage') as StorageLocation;
        const purchaseDate = asCleanString(raw?.purchaseDate, 20) || todayIsoDate();
        const manufacturingDate = asCleanString(raw?.manufacturingDate, 20) || undefined;
        const expiryDate = asCleanString(raw?.expiryDate, 20) || todayIsoDate();
        const expirySource = raw?.expirySource === 'estimated' ? 'estimated' : 'manufacturer';
        const brand = asCleanString(raw?.brand, 80) || undefined;
        const barcode = asCleanString(raw?.barcode, 64) || undefined;
        const batchNumber = asCleanString(raw?.batchNumber, 64) || undefined;
        const supplierName = asCleanString(raw?.supplierName, 100) || undefined;
        const purchasedQuantity = Math.max(
          quantity,
          Number(raw?.purchasedQuantity) || quantity
        );
        const explicitPrice = Number(raw?.price);
        const explicitUnitPrice = Number(raw?.unitPrice);
        const price = Math.max(
          0,
          Number.isFinite(explicitPrice) && explicitPrice > 0
            ? explicitPrice
            : Number.isFinite(explicitUnitPrice) && explicitUnitPrice > 0
            ? Number((explicitUnitPrice * quantity).toFixed(2))
            : 0
        );
        const unitPrice =
          Number.isFinite(explicitUnitPrice) && explicitUnitPrice > 0
            ? Number(explicitUnitPrice.toFixed(2))
            : quantity > 0 && price > 0
            ? Number((price / quantity).toFixed(2))
            : 0;
        const sellingPrice =
          raw?.sellingPrice !== undefined && Number(raw.sellingPrice) >= 0
            ? Number(Number(raw.sellingPrice).toFixed(2))
            : undefined;
        const lowStockThreshold = Math.max(0, Number(raw?.lowStockThreshold ?? 5));
        const excessStockThreshold =
          raw?.excessStockThreshold !== undefined && Number(raw.excessStockThreshold) > 0
            ? Number(raw.excessStockThreshold)
            : undefined;
        const groceryIdInput = asCleanString(raw?.groceryId, 128);

        let master = masterItems.find(
          m => (groceryIdInput && m.groceryId === groceryIdInput) || m.normalizedName === norm
        );
        if (!master) {
          master = {
            groceryId: groceryIdInput || genId('gm'),
            userId: user.userId,
            householdId: hid,
            groceryName,
            normalizedName: norm,
            category,
            brand,
            barcode,
            defaultSupplier: supplierName,
            unit,
            defaultStorageType: storageLocation,
            defaultShelfLifeDays: Math.max(1, calculateDaysRemaining(expiryDate, purchaseDate) || 90),
            lowStockThreshold,
            excessStockThreshold,
            defaultPrice: unitPrice || price,
            sellingPrice,
            createdAt: new Date().toISOString()
          };
          await ServerDB.upsertMasterItem(master);
          masterItems = [master, ...masterItems];
        }

        const matchingBatch = inventory.find(
          inv =>
            inv.status === 'active' &&
            inv.name.trim().toLowerCase() === norm &&
            inv.expiryDate === expiryDate &&
            inv.storageLocation === storageLocation &&
            (inv.batchNumber || '').toLowerCase() === (batchNumber || '').toLowerCase()
        );

        let targetId: string;
        if (matchingBatch) {
          targetId = matchingBatch.id;
          const updatedQty = Number((matchingBatch.quantity + quantity).toFixed(2));
          const updatedPurchasedQty = Number(
            ((matchingBatch.purchasedQuantity ?? matchingBatch.quantity) + purchasedQuantity).toFixed(2)
          );
          const updated: FoodItem = {
            ...matchingBatch,
            householdId: hid,
            brand: brand || matchingBatch.brand,
            barcode: barcode || matchingBatch.barcode,
            batchNumber: batchNumber || matchingBatch.batchNumber,
            supplierName: supplierName || matchingBatch.supplierName,
            manufacturingDate: manufacturingDate || matchingBatch.manufacturingDate,
            purchasedQuantity: updatedPurchasedQty,
            quantity: updatedQty,
            unitPrice: unitPrice || matchingBatch.unitPrice,
            price: Number(((matchingBatch.price || 0) + price).toFixed(2)),
            sellingPrice: sellingPrice ?? matchingBatch.sellingPrice,
            excessStockThreshold: excessStockThreshold ?? matchingBatch.excessStockThreshold,
            expirySource
          };
          await ServerDB.upsertInventoryItem(updated);
          inventory = inventory.map(i => (i.id === targetId ? updated : i));
          createdBatches.push(updated);
        } else {
          targetId = genId('inv');
          const batch: FoodItem = {
            id: targetId,
            userId: user.userId,
            householdId: hid,
            addedByName: user.name,
            groceryId: master.groceryId,
            name: groceryName,
            category,
            brand,
            barcode,
            batchNumber,
            supplierName,
            quantity,
            purchasedQuantity,
            unit,
            purchaseDate,
            manufacturingDate,
            expiryDate,
            expirySource,
            unitPrice,
            price,
            sellingPrice,
            storageLocation,
            lowStockThreshold,
            excessStockThreshold,
            status: 'active',
            notes: asCleanString(raw?.notes, 300) || undefined
          };
          await ServerDB.upsertInventoryItem(batch);
          inventory = [batch, ...inventory];
          createdBatches.push(batch);
        }

        const purLog: PurchaseLog = {
          purchaseId: genId('pur'),
          userId: user.userId,
          householdId: hid,
          addedByName: user.name,
          groceryId: master.groceryId,
          inventoryId: targetId,
          groceryName,
          brand,
          batchNumber,
          supplierName,
          category,
          purchasedQuantity,
          unit,
          purchaseDate,
          manufacturingDate,
          expiryDate,
          storageType: storageLocation,
          unitPrice,
          price,
          sellingPrice
        };
        await ServerDB.insertPurchaseLog(purLog);
        purchaseLogs.push(purLog);
      }

      if (createdBatches.length === 0) {
        res.status(400).json({ error: 'No valid packaged product entries were provided.' });
        return;
      }

      const emailResult = await runHouseholdNotificationsAndEmails(
        hid,
        req.household!.referenceDate || todayIsoDate(),
        {
          actorUserId: user.userId
        }
      );
      broadcastHouseholdUpdate(hid, 'inventory', user.name);
      res.status(201).json({ createdBatches, purchaseLogs, emailResult });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to add product purchases.' });
    }
  });

  app.put('/api/inventory/:id', requireAuth, requireOwnerOrManager, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const id = asCleanString(req.params.id, 128);
      const inventory = await ServerDB.getInventory(hid);
      const existing = inventory.find(i => i.id === id);
      if (!existing) {
        res.status(404).json({ error: 'Product batch not found in your business inventory.' });
        return;
      }

      const nextQty = Math.max(0, Number(req.body?.quantity ?? existing.quantity));
      const nextPrice = Math.max(0, Number(req.body?.price ?? existing.price));
      const nextUnitPrice =
        req.body?.unitPrice !== undefined
          ? Math.max(0, Number(req.body.unitPrice))
          : existing.unitPrice;

      const updated: FoodItem = {
        ...existing,
        householdId: hid,
        name: asCleanString(req.body?.name, 120) || existing.name,
        category: (asCleanString(req.body?.category, 60) || existing.category) as FoodCategory,
        brand: req.body?.brand !== undefined ? asCleanString(req.body.brand, 80) || undefined : existing.brand,
        barcode: req.body?.barcode !== undefined ? asCleanString(req.body.barcode, 64) || undefined : existing.barcode,
        batchNumber:
          req.body?.batchNumber !== undefined
            ? asCleanString(req.body.batchNumber, 64) || undefined
            : existing.batchNumber,
        supplierName:
          req.body?.supplierName !== undefined
            ? asCleanString(req.body.supplierName, 100) || undefined
            : existing.supplierName,
        quantity: nextQty,
        purchasedQuantity:
          req.body?.purchasedQuantity !== undefined
            ? Math.max(0, Number(req.body.purchasedQuantity))
            : existing.purchasedQuantity,
        unit: asCleanString(req.body?.unit, 30) || existing.unit,
        purchaseDate: asCleanString(req.body?.purchaseDate, 20) || existing.purchaseDate,
        manufacturingDate:
          req.body?.manufacturingDate !== undefined
            ? asCleanString(req.body.manufacturingDate, 20) || undefined
            : existing.manufacturingDate,
        expiryDate: asCleanString(req.body?.expiryDate, 20) || existing.expiryDate,
        expirySource: req.body?.expirySource || existing.expirySource || 'manufacturer',
        unitPrice: nextUnitPrice,
        price: nextPrice,
        sellingPrice:
          req.body?.sellingPrice !== undefined
            ? Math.max(0, Number(req.body.sellingPrice))
            : existing.sellingPrice,
        storageLocation: (asCleanString(req.body?.storageLocation, 40) ||
          existing.storageLocation) as StorageLocation,
        lowStockThreshold: Math.max(0, Number(req.body?.lowStockThreshold ?? existing.lowStockThreshold ?? 5)),
        excessStockThreshold:
          req.body?.excessStockThreshold !== undefined
            ? Math.max(1, Number(req.body.excessStockThreshold))
            : existing.excessStockThreshold,
        status:
          req.body?.status === 'consumed' || req.body?.status === 'wasted'
            ? req.body.status
            : 'active',
        notes: req.body?.notes !== undefined ? asCleanString(req.body.notes, 300) : existing.notes
      };

      await ServerDB.upsertInventoryItem(updated);
      const emailResult = await runHouseholdNotificationsAndEmails(
        hid,
        req.household!.referenceDate || todayIsoDate(),
        {
          actorUserId: req.authUser!.userId
        }
      );
      broadcastHouseholdUpdate(hid, 'inventory', req.authUser!.name);
      res.json({ item: updated, emailResult });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to update product batch.' });
    }
  });

  app.delete('/api/inventory/:id', requireAuth, requireOwnerOrManager, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const id = asCleanString(req.params.id, 128);
      await ServerDB.deleteInventoryItem(hid, id);
      broadcastHouseholdUpdate(hid, 'inventory', req.authUser!.name);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to delete product batch.' });
    }
  });

  app.post('/api/inventory/clear', requireAuth, requireOwnerOrManager, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      await ServerDB.clearInventory(hid);
      broadcastHouseholdUpdate(hid, 'inventory', req.authUser!.name);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to clear inventory.' });
    }
  });

  app.post('/api/inventory/load-sample', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const refDate = req.household!.referenceDate || todayIsoDate();
      const samples = buildHouseholdSampleBatches(hid, req.authUser!.userId, req.authUser!.name, refDate);
      for (const batch of samples) {
        await ServerDB.upsertInventoryItem(batch);
      }
      const emailResult = await runHouseholdNotificationsAndEmails(hid, refDate, {
        actorUserId: req.authUser!.userId
      });
      broadcastHouseholdUpdate(hid, 'inventory', req.authUser!.name);
      res.json({ createdBatches: samples, emailResult });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load sample packaged inventory.' });
    }
  });

  app.post('/api/inventory/:id/adjust', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const user = req.authUser!;
      const id = asCleanString(req.params.id, 128);
      const rawOp = asCleanString(req.body?.operationType, 40) as StockOperationType;
      const validOps: StockOperationType[] = [
        'purchase',
        'restock',
        'sale_usage',
        'audit_correction',
        'damaged',
        'expired_writeoff'
      ];
      let operationType: StockOperationType | undefined = validOps.includes(rawOp) ? rawOp : undefined;

      let consumed = Math.max(0, Number(req.body?.consumedQuantity) || 0);
      let newlyPurchased = Math.max(0, Number(req.body?.newlyPurchasedQuantity) || 0);
      const targetQuantityRaw =
        req.body?.targetQuantity !== undefined ? Number(req.body.targetQuantity) : undefined;
      const date = asCleanString(req.body?.date, 20) || req.household!.referenceDate || todayIsoDate();
      const notes = asCleanString(req.body?.notes, 300) || undefined;

      const inventory = await ServerDB.getInventory(hid);
      const target = inventory.find(i => i.id === id);
      if (!target) {
        res.status(404).json({ error: 'Product batch not found in this business inventory.' });
        return;
      }

      const prevQty = Number(target.quantity);
      let remaining: number;

      if (operationType === 'audit_correction' && targetQuantityRaw !== undefined) {
        if (!Number.isFinite(targetQuantityRaw) || targetQuantityRaw < 0) {
          res.status(400).json({ error: 'Negative stock prevented: corrected stock quantity must be 0 or higher.' });
          return;
        }
        remaining = Number(targetQuantityRaw.toFixed(2));
        if (remaining === prevQty) {
          res.status(400).json({ error: 'Corrected stock quantity is identical to current stock.' });
          return;
        }
        if (remaining > prevQty) {
          newlyPurchased = Number((remaining - prevQty).toFixed(2));
          consumed = 0;
        } else {
          consumed = Number((prevQty - remaining).toFixed(2));
          newlyPurchased = 0;
        }
      } else {
        if (consumed === 0 && newlyPurchased === 0) {
          res.status(400).json({ error: 'Enter a quantity greater than 0.' });
          return;
        }
        remaining = Number((prevQty - consumed + newlyPurchased).toFixed(2));
        if (remaining < 0) {
          res.status(400).json({
            error: `Negative stock prevented: available (${prevQty}) + added (${newlyPurchased}) cannot fulfill deduction (${consumed}).`
          });
          return;
        }
        if (!operationType) {
          operationType = newlyPurchased > 0 && consumed === 0 ? 'restock' : 'sale_usage';
        }
      }

      const isWriteOff = operationType === 'damaged' || operationType === 'expired_writeoff';
      const updated: FoodItem = {
        ...target,
        quantity: remaining,
        status: remaining === 0 ? (isWriteOff ? 'wasted' : 'consumed') : 'active',
        consumedDate: remaining === 0 ? date : target.consumedDate
      };
      await ServerDB.upsertInventoryItem(updated);

      const log: ConsumptionLog = {
        logId: genId('clg'),
        userId: user.userId,
        householdId: hid,
        actorName: user.name,
        inventoryId: target.id,
        groceryName: target.name,
        batchNumber: target.batchNumber,
        operationType,
        previousQuantity: prevQty,
        consumedQuantity: consumed,
        newlyPurchasedQuantity: newlyPurchased,
        remainingQuantity: remaining,
        unit: target.unit,
        consumedDate: date,
        notes
      };
      await ServerDB.insertConsumptionLog(log);

      if (newlyPurchased > 0 && operationType !== 'audit_correction') {
        const unitCost = target.unitPrice ?? (target.quantity > 0 ? (target.price || 0) / target.quantity : 0);
        const purLog: PurchaseLog = {
          purchaseId: genId('pur'),
          userId: user.userId,
          householdId: hid,
          addedByName: user.name,
          groceryId: target.groceryId,
          inventoryId: target.id,
          groceryName: target.name,
          brand: target.brand,
          batchNumber: target.batchNumber,
          supplierName: target.supplierName,
          category: target.category,
          purchasedQuantity: newlyPurchased,
          unit: target.unit,
          purchaseDate: date,
          manufacturingDate: target.manufacturingDate,
          expiryDate: target.expiryDate,
          storageType: target.storageLocation,
          unitPrice: Number(unitCost.toFixed(2)),
          price: Number((unitCost * newlyPurchased).toFixed(2)),
          sellingPrice: target.sellingPrice
        };
        await ServerDB.insertPurchaseLog(purLog);
      }

      if (isWriteOff && consumed > 0) {
        const unitCost = target.unitPrice ?? (prevQty > 0 ? (target.price || 0) / prevQty : 0);
        const reason: WasteReason =
          operationType === 'expired_writeoff' ? 'Past Expiry Date' : 'Damaged Packaging';
        const wasteRecord: WasteRecord = {
          id: genId('wst'),
          userId: user.userId,
          householdId: hid,
          actorName: user.name,
          itemId: target.id,
          itemName: target.name,
          brand: target.brand,
          batchNumber: target.batchNumber,
          category: target.category,
          quantity: consumed,
          unit: target.unit,
          reason,
          estimatedValue: Math.max(0, Math.round(unitCost * consumed)),
          wastedDate: date,
          notes: notes || `Recorded via stock adjustment (${operationType})`
        };
        await ServerDB.insertWasteRecord(wasteRecord);
        broadcastHouseholdUpdate(hid, 'waste', user.name);
      }

      const emailResult = await runHouseholdNotificationsAndEmails(
        hid,
        req.household!.referenceDate || date,
        {
          actorUserId: user.userId
        }
      );
      broadcastHouseholdUpdate(hid, 'inventory', user.name);
      res.json({ remainingQuantity: remaining, log, item: updated, emailResult });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Could not adjust stock quantity.' });
    }
  });

  app.post('/api/inventory/:id/waste', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const user = req.authUser!;
      const id = asCleanString(req.params.id, 128);
      const inventory = await ServerDB.getInventory(hid);
      const target = inventory.find(i => i.id === id);
      if (!target) {
        res.status(404).json({ error: 'Product batch not found in this business inventory.' });
        return;
      }

      const qty = Math.max(0.01, Number(req.body?.quantityWasted) || Number(target.quantity) || 1);
      if (qty > Number(target.quantity)) {
        res.status(400).json({
          error: `Negative stock prevented: write-off quantity (${qty}) exceeds available stock (${target.quantity}).`
        });
        return;
      }

      const reason = (asCleanString(req.body?.reason, 60) || 'Damaged Packaging') as WasteReason;
      const currentDate =
        asCleanString(req.body?.currentDate, 20) || req.household!.referenceDate || todayIsoDate();
      const notes = asCleanString(req.body?.notes, 300) || `Written off (${reason})`;

      const costRatio = Math.min(1, qty / (target.quantity || 1));
      const estimatedValue = Math.max(0, Math.round((target.price || 0) * costRatio));

      const remaining = Math.max(0, Number((target.quantity - qty).toFixed(2)));
      await ServerDB.upsertInventoryItem({
        ...target,
        quantity: remaining,
        status: remaining === 0 ? 'wasted' : 'active',
        notes
      });

      const wasteRecord: WasteRecord = {
        id: genId('wst'),
        userId: user.userId,
        householdId: hid,
        actorName: user.name,
        itemId: target.id,
        itemName: target.name,
        brand: target.brand,
        batchNumber: target.batchNumber,
        category: target.category,
        quantity: qty,
        unit: target.unit,
        reason,
        estimatedValue,
        wastedDate: currentDate,
        notes
      };
      await ServerDB.insertWasteRecord(wasteRecord);

      const opType: StockOperationType =
        reason === 'Past Expiry Date' || reason === 'Expired Stock'
          ? 'expired_writeoff'
          : 'damaged';
      const moveLog: ConsumptionLog = {
        logId: genId('clg'),
        userId: user.userId,
        householdId: hid,
        actorName: user.name,
        inventoryId: target.id,
        groceryName: target.name,
        batchNumber: target.batchNumber,
        operationType: opType,
        previousQuantity: Number(target.quantity),
        consumedQuantity: qty,
        newlyPurchasedQuantity: 0,
        remainingQuantity: remaining,
        unit: target.unit,
        consumedDate: currentDate,
        notes
      };
      await ServerDB.insertConsumptionLog(moveLog);

      broadcastHouseholdUpdate(hid, 'waste', user.name);
      broadcastHouseholdUpdate(hid, 'inventory', user.name);
      res.status(201).json({ wasteRecord });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to record write-off.' });
    }
  });

  // --- Shared Procurement / Reorder List ---
  app.post('/api/shopping', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const user = req.authUser!;
      const itemName = asCleanString(req.body?.itemName, 120);
      if (!itemName) {
        res.status(400).json({ error: 'Product name is required.' });
        return;
      }
      const item: ShoppingItem = {
        id: genId('shop'),
        userId: user.userId,
        householdId: hid,
        addedByName: user.name,
        itemName,
        brand: asCleanString(req.body?.brand, 80) || undefined,
        supplierName: asCleanString(req.body?.supplierName, 100) || undefined,
        category: (asCleanString(req.body?.category, 60) || 'Other Packaged') as FoodCategory,
        quantity: Math.max(0.1, Number(req.body?.quantity) || 1),
        unit: asCleanString(req.body?.unit, 30) || 'Packets',
        estimatedPrice:
          req.body?.estimatedPrice !== undefined ? Math.max(0, Number(req.body.estimatedPrice)) : undefined,
        priority:
          req.body?.priority === 'High' || req.body?.priority === 'Low' ? req.body.priority : 'Medium',
        status: 'pending',
        notes: asCleanString(req.body?.notes, 300) || undefined,
        addedDate: req.household!.referenceDate || todayIsoDate()
      };
      await ServerDB.upsertShoppingItem(item);
      broadcastHouseholdUpdate(hid, 'shopping', user.name);
      res.status(201).json({ item });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to add reorder item.' });
    }
  });

  app.patch('/api/shopping/:id/toggle', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const id = asCleanString(req.params.id, 128);
      const items = await ServerDB.getShoppingItems(hid);
      const target = items.find(i => i.id === id);
      if (!target) {
        res.status(404).json({ error: 'Shopping item not found.' });
        return;
      }
      const updated: ShoppingItem = {
        ...target,
        status: target.status === 'purchased' ? 'pending' : 'purchased'
      };
      await ServerDB.upsertShoppingItem(updated);
      broadcastHouseholdUpdate(hid, 'shopping', req.authUser!.name);
      res.json({ item: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to toggle shopping item.' });
    }
  });

  app.delete('/api/shopping/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const id = asCleanString(req.params.id, 128);
      await ServerDB.deleteShoppingItem(hid, id);
      broadcastHouseholdUpdate(hid, 'shopping', req.authUser!.name);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to delete shopping item.' });
    }
  });

  // --- Custom Recipes ---
  app.post('/api/recipes', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const recipe: Recipe = {
        id: genId('rec'),
        householdId: hid,
        name: asCleanString(req.body?.name, 140) || 'Household Recipe',
        category: asCleanString(req.body?.category, 60) || 'Dinner',
        prepTime: asCleanString(req.body?.prepTime, 30) || '10 mins',
        cookTime: asCleanString(req.body?.cookTime, 30) || '15 mins',
        servings: Math.max(1, Number(req.body?.servings) || 2),
        difficulty:
          req.body?.difficulty === 'Medium' || req.body?.difficulty === 'Hard'
            ? req.body.difficulty
            : 'Easy',
        description: asCleanString(req.body?.description, 500),
        ingredients: Array.isArray(req.body?.ingredients) ? req.body.ingredients.slice(0, 30) : [],
        instructions: Array.isArray(req.body?.instructions) ? req.body.instructions.slice(0, 30) : [],
        tips: asCleanString(req.body?.tips, 400),
        targetExpiringItems: Array.isArray(req.body?.targetExpiringItems)
          ? req.body.targetExpiringItems.slice(0, 15)
          : [],
        imageEmoji: asCleanString(req.body?.imageEmoji, 8) || '🍽️',
        isAiGenerated: Boolean(req.body?.isAiGenerated)
      };
      await ServerDB.insertCustomRecipe(recipe);
      broadcastHouseholdUpdate(hid, 'recipes', req.authUser!.name);
      res.status(201).json({ recipe });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save custom recipe.' });
    }
  });

  // --- Notifications & Multi-Member Backend Emails ---
  app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const id = asCleanString(req.params.id, 128);
      await ServerDB.markNotificationsRead(hid, [id]);
      broadcastHouseholdUpdate(hid, 'notifications', req.authUser!.name);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to mark notification read.' });
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const ids = Array.isArray(req.body?.ids)
        ? req.body.ids.filter((x: unknown): x is string => typeof x === 'string')
        : [];
      await ServerDB.markNotificationsRead(hid, ids);
      broadcastHouseholdUpdate(hid, 'notifications', req.authUser!.name);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to mark notifications read.' });
    }
  });

  app.post('/api/notifications/check', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const refDate =
        asCleanString(req.body?.referenceDate, 20) || req.household!.referenceDate || todayIsoDate();
      const result = await runHouseholdNotificationsAndEmails(hid, refDate, {
        actorUserId: req.authUser!.userId
      });
      if (
        result.createdNotifications.length > 0 ||
        result.dispatchedEmails.length > 0 ||
        result.dispatchedSms.length > 0
      ) {
        broadcastHouseholdUpdate(hid, 'notifications', req.authUser!.name);
      }
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Notification check failed.' });
    }
  });

  app.post('/api/notifications/send-email', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const refDate =
        asCleanString(req.body?.referenceDate, 20) || req.household!.referenceDate || todayIsoDate();
      const confirmed = req.body?.confirmed === true;
      if (!confirmed) {
        res.status(400).json({ error: 'Explicit user confirmation is required before sending household expiry emails.' });
        return;
      }

      const minWarningDays =
        req.body?.minWarningDays !== undefined
          ? Math.max(1, Math.min(30, Number(req.body.minWarningDays) || 1))
          : req.authUser!.expiryWarningDays;

      const result = await runHouseholdNotificationsAndEmails(hid, refDate, {
        forceManual: true,
        actorUserId: req.authUser!.userId,
        minWarningDays
      });
      broadcastHouseholdUpdate(hid, 'notifications', req.authUser!.name);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to trigger household expiry emails.' });
    }
  });

  app.post('/api/notifications/send-test-email', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (req.body?.confirmed !== true) {
        res.status(400).json({ error: 'Explicit user confirmation is required before sending test emails.' });
        return;
      }
      const hid = req.household!.householdId;
      const refDate =
        asCleanString(req.body?.referenceDate, 20) || req.household!.referenceDate || todayIsoDate();
      const result = await sendTestEmailToHouseholdMembers(hid, {
        actorUserId: req.authUser!.userId,
        referenceDate: refDate
      });
      broadcastHouseholdUpdate(hid, 'notifications', req.authUser!.name);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to send test alert email.' });
    }
  });

  // --- Reset & Export ---
  app.post('/api/household/reset', requireAuth, requireBusinessOwner, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const hid = req.household!.householdId;
      const uid = req.authUser!.userId;
      const seedMasters = buildSeedMasterItems(uid).map(m => ({ ...m, householdId: hid }));
      const seedRules = buildSeedFreshnessRules(uid).map(r => ({ ...r, householdId: hid }));
      await ServerDB.resetHouseholdWorkspace(hid, seedMasters, seedRules);
      broadcastHouseholdUpdate(hid, 'all', req.authUser!.name);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to reset business workspace.' });
    }
  });

  app.get('/api/household/export', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const state = await buildHouseholdStatePayload(req.authUser!, req.household!);
      res.json({
        ...state,
        exportedAt: new Date().toISOString()
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Export failed.' });
    }
  });

  // --- Frontend Serving (Vite Dev Middleware OR Built Static Assets) ---
  const distDir = path.resolve(process.cwd(), 'dist');
  const isDevMode = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (!isDevMode && process.env.NODE_ENV !== 'development' && fs.existsSync(path.join(distDir, 'index.html')));
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api')) {
        next();
        return;
      }
      try {
        const htmlPath = path.resolve(process.cwd(), 'index.html');
        const template = fs.readFileSync(htmlPath, 'utf8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.originalUrl.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[FreshKeep Server] Listening on http://0.0.0.0:${PORT} (storage: ${getStorageMode()})`);
  });
}

startServer().catch(err => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
