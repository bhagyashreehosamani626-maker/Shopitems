import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { AppUser, HouseholdInfo } from '../src/types.ts';
import { isBusinessOwner, isOwnerOrManager } from '../src/utils/roles.ts';
import { ServerDB, type ServerUserRecord } from './db.ts';

const SESSION_COOKIE_NAME = 'freshtrack_token';
const JWT_EXPIRES_IN = '7d';

const configuredJwtSecret = process.env.JWT_SECRET?.trim();
if (process.env.NODE_ENV === 'production' && (!configuredJwtSecret || configuredJwtSecret.length < 32)) {
  console.warn('[FreshTrack Auth] JWT_SECRET is missing or under 32 chars — using ephemeral runtime secret.');
}
const RUNTIME_JWT_SECRET =
  configuredJwtSecret && configuredJwtSecret.length >= 32
    ? configuredJwtSecret
    : configuredJwtSecret || crypto.randomBytes(32).toString('hex');

export interface AuthTokenPayload {
  userId: string;
  householdId: string;
  email: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: ServerUserRecord;
  household?: HouseholdInfo;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

export function isStrongPassword(password: string): boolean {
  const characterClasses = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password)
  ].filter(Boolean).length;
  return password.length >= 12 && password.length <= 200 && characterClasses >= 3;
}

export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, RUNTIME_JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  try {
    const decoded = jwt.verify(token, RUNTIME_JWT_SECRET) as AuthTokenPayload;
    if (!decoded || typeof decoded.userId !== 'string' || typeof decoded.householdId !== 'string') {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function isHttpsRequest(req?: Request): boolean {
  if (!req) return true;
  if (req.secure) return true;
  const proto = req.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim() === 'https';
  const host = req.get('x-forwarded-host') || req.get('host') || '';
  return !host.startsWith('localhost') && !host.startsWith('127.0.0.1') && !/^(\d+\.){3}\d+(:\d+)?$/.test(host);
}

export function setSessionCookie(res: Response, token: string, req?: Request): void {
  const https = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'none' : 'lax',
    ...(https ? { partitioned: true } : {}),
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

export function clearSessionCookie(res: Response, req?: Request): void {
  const https = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'none' : 'lax',
    ...(https ? { partitioned: true } : {}),
    path: '/'
  });
}

export function toPublicAppUser(user: ServerUserRecord, household: HouseholdInfo): AppUser {
  const businessType = household.businessType || 'Shop';
  return {
    id: user.userId,
    householdId: household.householdId,
    householdName: household.name,
    businessType,
    inviteCode: household.inviteCode,
    memberRole: user.memberRole,
    name: user.name,
    email: user.email,
    notificationEmail: user.notificationEmail || user.email,
    emailNotificationsEnabled: user.emailNotificationsEnabled,
    phoneNumber: user.phoneNumber || '',
    smsNotificationsEnabled: user.smsNotificationsEnabled === true,
    role: businessType,
    householdSize: household.maxMembers,
    currency: household.currency,
    expiryWarningDays: user.expiryWarningDays,
    lowStockThreshold: user.lowStockThreshold,
    notifyOnDayOfExpiry: user.notifyOnDayOfExpiry,
    notifyOnExpired: user.notifyOnExpired,
    browserNotificationsEnabled: user.browserNotificationsEnabled,
    avatar: user.avatar || '/assets/aistudio/WhatsApp_Image_2026-12-03_at_9.44.13_PM_8e880a32.jpeg',
    authProvider: 'local'
  };
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }
  return null;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const decoded = verifyAuthToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const user = await ServerDB.findUserById(decoded.userId);
  if (!user) {
    res.status(401).json({ error: 'Account not found. Please sign in again.' });
    return;
  }

  const household = await ServerDB.findHouseholdById(user.householdId);
  if (!household) {
    res.status(403).json({ error: 'No business workspace is associated with this account.' });
    return;
  }

  const members = await ServerDB.getHouseholdMembers(household.householdId);
  if (!members.some(member => member.userId === user.userId)) {
    res.status(403).json({ error: 'This staff account is no longer active in this business.' });
    return;
  }

  req.authUser = user;
  req.household = household;
  next();
}

export function requireBusinessOwner(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser || !isBusinessOwner(req.authUser.memberRole)) {
    res.status(403).json({ error: 'Only the Business Owner can perform this action.' });
    return;
  }
  next();
}

export const requireHouseholdAdmin = requireBusinessOwner;

export function requireOwnerOrManager(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser || !isOwnerOrManager(req.authUser.memberRole)) {
    res.status(403).json({
      error: 'Only a Business Owner or Manager can perform this action.'
    });
    return;
  }
  next();
}

export function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    part += chars[bytes[i] % chars.length];
  }
  return `FRESH-${part}`;
}

export function asCleanString(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}
