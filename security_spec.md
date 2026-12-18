# FreshKeep Shared Household Security Specification (Phase 0 TDD)

## 1. Data Invariants & Relationship Model
1. **Master Source of Truth**: `/households/{householdId}` is the root workspace. `/households/{householdId}/members/{memberId}` is the Master Gate for all household access, where account holders have document ID `== request.auth.uid`.
2. **Owner-Controlled Email Allowlist**: `/households/{householdId}/authorized_emails/{emailKey}` stores email addresses explicitly authorized by the household owner (`adminUserId`). Only users whose authenticated Firebase email matches an entry in `/households/{householdId}/authorized_emails/{emailKey}` (or the household owner) can join `/households/{householdId}/members/{uid}`.
3. **Private Invited Email Lookup**: `/invited_emails/{emailKey}` maps an invited lowercase email to `{ householdId, householdName, inviteCode, adminUserId }`. `list` is forbidden (`allow list: if false`) and `get` is strictly restricted to `request.auth.token.email.lower() == emailKey`.
4. **Zero-Trust Invite Verification**: `/household_invites/{inviteCode}` stores only `{ inviteCode, householdId, householdName, adminUserId, active, createdAt }` (zero PII). `list` is disabled (`allow list: if false`).
5. **Verified Identity**: Every authenticated read/write requires `request.auth != null && (request.auth.token.email_verified == true || request.auth.token.firebase.sign_in_provider == 'password')`.
6. **PII Isolation**: Personal profiles at `/users/{userId}` are strictly restricted (`get`, `create`, `update`) to `request.auth.uid == userId`; `list` is forbidden.
7. **No Ghost Fields & Strict Action Updates**: All entity validators enforce `keys().hasAll(...)` and `keys().hasOnly(...)` on create, and every `update` rule uses `isValid[Entity](incoming())` plus `affectedKeys().hasOnly([...])` with immutable IDs (`householdId`, `userId`, `adminUserId`).
8. **Non-Negative Stock & Temporal Integrity**: Inventory `quantity >= 0`, Consumption `remainingQuantity >= 0`, Purchase `purchasedQuantity > 0`, and `createdAt`/`updatedAt` timestamps on households and user profiles are enforced against `request.time`.
9. **Append-Only Audit Logs**: `purchase_log`, `consumption_log`, `waste_records`, and `email_logs` forbid client `update` (`allow update: if false`).

## 2. Adversarial "Dirty Dozen" Test Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Household Read**: Unauthenticated client reads `/households/hh_1/inventory/inv_1` -> `PERMISSION_DENIED`.
2. **Cross-Household Read**: Authenticated `userC` (not a member of `hh_1`) reads or lists `/households/hh_1/inventory` -> `PERMISSION_DENIED`.
3. **Invite Code Scraping**: Authenticated `userC` runs `list` on `/household_invites` or `/invited_emails` -> `PERMISSION_DENIED`.
4. **Uninvited Email Join Bypass (Even With Valid Invite Code)**: `intruder@gmail.com` creates `/households/hh_1/members/userC` with valid `inviteCode` when not present in `/households/hh_1/authorized_emails/intruder@gmail.com` -> `PERMISSION_DENIED`.
5. **Self-Assigned Admin Escalation**: Joining `userC` attempts to create `/households/hh_1/members/userC` with `memberRole: "household_admin"` -> `PERMISSION_DENIED`.
6. **Unverified OAuth Email Write**: Authenticated OAuth user with `email_verified: false` attempts to write to `/households/hh_1/inventory/inv_1` -> `PERMISSION_DENIED`.
7. **Shadow Ghost Field Injection**: `userA` creates `/users/userA` or `/households/hh_1/inventory/inv_1` with extra `isSuperAdmin: true` field -> `PERMISSION_DENIED`.
8. **Negative Quantity Injection**: Household member updates `/households/hh_1/inventory/inv_1` with `quantity: -5` -> `PERMISSION_DENIED`.
9. **ID Poisoning**: Household member creates `/households/hh_1/inventory/bad$id with spaces` -> `PERMISSION_DENIED`.
10. **Oversized String Exhaustion**: Household member creates inventory item with `name` > 120 chars -> `PERMISSION_DENIED`.
11. **Immutable Audit Log Mutation**: Household member updates `/households/hh_1/purchase_log/pur_1` -> `PERMISSION_DENIED`.
12. **Non-Admin Member Invitation Escalation**: Non-admin member attempts to write `/households/hh_1/authorized_emails/other@gmail.com` or hijack `adminUserId` -> `PERMISSION_DENIED`.
