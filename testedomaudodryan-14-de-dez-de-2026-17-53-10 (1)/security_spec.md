# Security Specification & Threat Model (`security_spec.md`)

## 1. Data Invariants
1. **Verified Identity Gate**: Every authenticated read/write against private workspace collections requires `request.auth != null && request.auth.token.email_verified == true`.
2. **PII & Credential Isolation**: Password hashes and recovery hashes live exclusively in `/workspaces/{workspaceId}/private/{vaultId}` (`credentials`) and are readable/writable ONLY by verified Admins (`isBootstrappedAdmin()` or `isAdminDoc()`). Non-admin team members and unauthenticated callers are strictly denied.
3. **Public Form Isolation**: `/publicConfig/form` contains ONLY non-PII form configuration (branding, SLAs, departments, channels, form banner, non-PII approver display names) with `allow get: if true;` and `allow list, write: if false;` (writes require Admin).
4. **Master Gate & Bounded Lists**: Every subcollection under `/workspaces/{workspaceId}` verifies parent workspace membership via `get()` on `get`/`create`/`update`/`delete`, while `allow list` rules evaluate ONLY `resource.data` (`workspaceOwnerEmail` / `allowedEmails`) with zero `get()`/`exists()` lookups. Every list field has an explicit `.size() <= MAX` bound.
5. **Temporal Integrity & Path Hardening**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars). `cloudCreatedAt == request.time` on `create` (immutable on `update`) and `cloudUpdatedAt == request.time` on `create` and `update`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read/list on `/workspaces/default` -> `PERMISSION_DENIED`.
2. Unauthenticated read/list on `/workspaces/default/private/credentials` -> `PERMISSION_DENIED`.
3. Non-admin verified user reading `/workspaces/default/private/credentials` -> `PERMISSION_DENIED`.
4. Unverified email user (`email_verified: false`) spoofing `mauriciopdas@gmail.com` -> `PERMISSION_DENIED`.
5. Shadow field injection (`isSuperAdmin: true` or `extraField: 1`) on `/workspaces/default` or `pieces` -> `PERMISSION_DENIED` (`hasOnly` check).
6. Oversized document ID (`> 128` chars or invalid `/` / `.` characters) -> `PERMISSION_DENIED` (`isValidId`).
7. Non-member signed-in user attempting to list `/workspaces/default/pieces` -> `PERMISSION_DENIED` (`resource.data.allowedEmails` / `workspaceOwnerEmail` gate).
8. Client-spoofed `cloudCreatedAt` or `cloudUpdatedAt` timestamp not equal to `request.time` -> `PERMISSION_DENIED`.
9. Update attempting to mutate immutable `ownerEmail` / `workspaceOwnerEmail` / `cloudCreatedAt` -> `PERMISSION_DENIED`.
10. Unbounded array injection (`clientDepartments.size() > 60` or `members.size() > 50`) -> `PERMISSION_DENIED`.
11. Unauthenticated or non-admin write to `/publicConfig/form` -> `PERMISSION_DENIED`.
12. Privilege escalation attempt writing to `/admins/{uid}` as a non-bootstrapped user -> `PERMISSION_DENIED`.
