# Security Specification — Sheru Esports (IP Guard, App Download & Staff RBAC)

## 1. Data Invariants
1. **Staff Management & Role-Based Access (`/staff/{staffId}`)**:
   - Only the Primary Admin (`isAdmin()`) may list, assign, update, pause, or delete documents in `/staff/{staffId}`, and may never modify/delegate Primary Admin UID privileges.
   - An authenticated user may read (`get`) only their own `/staff/{uid}` record to hydrate allowed Staff Panel sections.
   - Staff permissions (`viewDashboard`, `manageMatches`, `manageUsers`, `manageWithdrawals`, `manageNotifications`, `manageContent`) are strictly enforced in both UI and Firestore rules via `hasStaffPerm(perm)`.
   - Staff members are strictly denied access to `/staff` writes, `/admins`, `/paymentSettings` writes, `/appSettings` writes, `/ipLimits`, `/ipAccessRequests`, and permanent deletion of `/users`.
2. **IP Multi-Account Protection (`ipLimits/{ipDocId}`, `ipAccessRequests/{requestId}`)**:
   - Regular users and Staff MUST NOT directly read, list, create, update, or delete `/ipLimits` or `/ipAccessRequests` from the Firestore client SDK.
   - All user IP limit checks, account registration increments, and extra-slot requests run strictly server-side through `/api/auth/ip-guard` using verified `Authorization: Bearer <idToken>`.
   - Only the Primary Admin (`isAdmin()`) may read, list, approve, reject, reset, or block records in `/ipLimits` and `/ipAccessRequests`.
3. **User IP & Role Integrity (`/users/{userId}`)**:
   - Client-side self-updates strictly disallow modifying `registrationIp`, `lastIp`, `ipDocId`, `isAdmin`, or `isBanned`.
   - Staff with `manageUsers` permission can only update approved moderation/IGN/wallet fields on non-admin user profiles.
4. **Public App Download Metadata (`appSettings/webapp_config`)**:
   - Unauthenticated `/download` and `/invite/:refCode` visitors can `get` ONLY `appSettings/webapp_config` (app version, hosted APK download path, public build metadata).
   - All other `appSettings` documents (`security_ip`, `referral_support`, `login_popup`, `maintenance`) require `isSignedIn()` to read and `isAdmin()` to write.
5. **Auto Next-Date Match Schedules (`/autoMatchSchedules/{scheduleId}`)**:
   - Strictly restricted (`get`, `list`, `create`, `update`, `delete`) to Primary Admin (`isAdmin()`) or active Staff holding `manageMatches` permission (`hasStaffPerm('manageMatches')`).
   - All writes must pass `isValidId(scheduleId)` and `isValidAutoSchedule(request.resource.data)` validating bounds (`title <= 160`, `gameId <= 64`, `totalSlots` 2..1000, `intervalDays` 1..365, `isActive` boolean).

## 2. Adversarial Payloads Blocked
- Staff or regular user creating/updating `/staff/{uid}` to grant themselves extra permissions or impersonate Admin -> DENIED (`isAdmin()` required).
- Staff querying `/ipLimits`, `/ipAccessRequests`, or deleting a `/users/{userId}` document -> DENIED (`isAdmin()` required).
- Unauthenticated `get` on `appSettings/security_ip` or `paymentSettings` -> DENIED (`settingId == 'webapp_config'` only when unauthenticated).
- User updating own `users/{uid}` document to clear `ipDocId` or forge `isAdmin` -> DENIED (absent from `affectedKeys().hasOnly(...)`).
- Admin spoofing without verified email (`email_verified == false`) -> DENIED (`isAdmin()` requires UID match or `email_verified == true`).
- Regular user or non-match Staff reading, pausing, creating, or deleting `/autoMatchSchedules/{scheduleId}` -> DENIED (`isAdmin() || hasStaffPerm('manageMatches')` required).
