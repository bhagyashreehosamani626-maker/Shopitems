import type { BusinessType, HouseholdMemberRole } from '../types.ts';

export type NormalizedBusinessRole = 'business_owner' | 'manager' | 'staff';

export const BUSINESS_TYPES: BusinessType[] = [
  'Shop',
  'Supermarket',
  'Hotel',
  'Restaurant'
];

export const BUSINESS_ROLE_OPTIONS: Array<{
  value: NormalizedBusinessRole;
  label: string;
  description: string;
}> = [
  {
    value: 'business_owner',
    label: 'Business Owner',
    description: 'Full access to business inventory, staff roles, settings, and reports.'
  },
  {
    value: 'manager',
    label: 'Manager',
    description: 'Manage products, stock quantities, purchases, expiry records, and reports.'
  },
  {
    value: 'staff',
    label: 'Staff Member',
    description: 'View inventory, check expiry status, and record stock or sales updates.'
  }
];

export function normalizeBusinessRole(role?: HouseholdMemberRole | string | null): NormalizedBusinessRole {
  if (role === 'business_owner' || role === 'household_admin') return 'business_owner';
  if (role === 'manager') return 'manager';
  return 'staff';
}

export function getRoleDisplayLabel(role?: HouseholdMemberRole | string | null): string {
  const normalized = normalizeBusinessRole(role);
  if (normalized === 'business_owner') return 'Business Owner';
  if (normalized === 'manager') return 'Manager';
  return 'Staff Member';
}

export function isBusinessOwner(role?: HouseholdMemberRole | string | null): boolean {
  return normalizeBusinessRole(role) === 'business_owner';
}

export function isOwnerOrManager(role?: HouseholdMemberRole | string | null): boolean {
  const normalized = normalizeBusinessRole(role);
  return normalized === 'business_owner' || normalized === 'manager';
}
