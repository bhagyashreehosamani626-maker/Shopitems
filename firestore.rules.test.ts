import { readFileSync } from 'node:fs';

// Phase 0 Security Specification Payload Matrix for Shared Household FreshKeep Rules
export const DIRTY_DOZEN_PAYLOADS = [
  {
    name: '1. Unauthenticated read on household inventory',
    auth: null,
    path: '/households/hh_1/inventory/inv_1',
    operation: 'get',
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '2. Cross-household read attempt by non-member userC',
    auth: { uid: 'userC', email: 'userc@gmail.com', email_verified: true },
    path: '/households/hh_1/inventory/inv_1',
    operation: 'get',
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '3. Invite code and invited email list scraping attempt',
    auth: { uid: 'userC', email: 'userc@gmail.com', email_verified: true },
    path: '/invited_emails',
    operation: 'list',
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '4. Uninvited email joining household even with active inviteCode match',
    auth: { uid: 'userC', email: 'intruder@gmail.com', email_verified: true },
    path: '/households/hh_1/members/userC',
    payload: {
      memberId: 'userC',
      userId: 'userC',
      householdId: 'hh_1',
      name: 'Intruder',
      email: 'intruder@gmail.com',
      memberRole: 'member',
      receiveExpiryAlerts: true,
      inviteCode: 'FRESH-ACTIVE1',
      addedDate: '2026-12-03'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '5. Self-assigned household_admin escalation on join',
    auth: { uid: 'userC', email: 'esc@gmail.com', email_verified: true },
    path: '/households/hh_1/members/userC',
    payload: {
      memberId: 'userC',
      userId: 'userC',
      householdId: 'hh_1',
      name: 'Escalator',
      email: 'esc@gmail.com',
      memberRole: 'household_admin',
      receiveExpiryAlerts: true,
      addedDate: '2026-12-03'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '6. Unverified OAuth email write attempt',
    auth: { uid: 'userA', email: 'usera@gmail.com', email_verified: false },
    path: '/households/hh_1/inventory/inv_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '7. Shadow ghost field injection on user profile',
    auth: { uid: 'userA', email: 'usera@gmail.com', email_verified: true },
    path: '/users/userA',
    payload: {
      userId: 'userA',
      householdId: 'hh_1',
      name: 'Divya',
      email: 'divya@gmail.com',
      role: 'Household',
      householdSize: 4,
      currency: '₹',
      expiryWarningDays: 1,
      isSuperAdmin: true
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '8. Negative quantity injection',
    auth: { uid: 'userA', email: 'usera@gmail.com', email_verified: true },
    path: '/households/hh_1/inventory/inv_1',
    payload: { quantity: -5 },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '9. Document ID poisoning',
    auth: { uid: 'userA', email: 'usera@gmail.com', email_verified: true },
    path: '/households/hh_1/inventory/bad$id with spaces',
    operation: 'create',
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '10. Oversized string exhaustion (>120 chars)',
    auth: { uid: 'userA', email: 'usera@gmail.com', email_verified: true },
    path: '/households/hh_1/inventory/inv_1',
    payload: { name: 'A'.repeat(500) },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '11. Attempt to mutate immutable purchase_log',
    auth: { uid: 'userA', email: 'usera@gmail.com', email_verified: true },
    path: '/households/hh_1/purchase_log/pur_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '12. Non-admin attempt to authorize an email or hijack adminUserId',
    auth: { uid: 'userB', email: 'userb@gmail.com', email_verified: true },
    path: '/households/hh_1/authorized_emails/unauthorized@gmail.com',
    payload: {
      email: 'unauthorized@gmail.com',
      householdId: 'hh_1',
      inviteCode: 'FRESH-7K4M2P',
      memberRole: 'member',
      addedBy: 'userB',
      addedDate: '2026-12-03'
    },
    expected: 'PERMISSION_DENIED'
  }
];

export function verifyRulesContainEightPillars(): boolean {
  const rules = readFileSync('firestore.rules', 'utf8');
  return (
    rules.includes('allow read, write: if false;') &&
    rules.includes('isValidId(') &&
    rules.includes('isValidEmailKey(') &&
    rules.includes('isValidInviteCode(') &&
    rules.includes('isHouseholdMember(') &&
    rules.includes('authorized_emails') &&
    rules.includes('invited_emails') &&
    rules.includes('email_verified == true') &&
    rules.includes('affectedKeys().hasOnly(') &&
    rules.includes('keys().hasAll(') &&
    rules.includes('keys().hasOnly(')
  );
}
