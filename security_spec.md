# KapıQR Security Specification & Threat Model

## 1. Data Invariants
- Every `/events/{eventId}` document MUST belong to an authenticated, email-verified user (`ownerId == request.auth.uid`), with `createdAt == request.time` on creation and immutable `ownerId` and `createdAt`.
- Every `/events/{eventId}/tickets/{ticketId}`, `/events/{eventId}/scanners/{scannerId}`, and `/events/{eventId}/scans/{scanId}` document MUST verify via `get()` that the parent `/events/{eventId}` document exists and its `ownerId == request.auth.uid` (Master Gate).
- `archived` events are terminally locked for standard owners (no further edits except by verified admin).
- `revoked` tickets are terminally locked for standard owners (only verified admin can override).
- `ScanLog` records are append-only audit trails (no client updates or deletes by standard users).
- Plaintext scanner passwords are NEVER stored in Firestore; only salted hashes (`passcodeHash`) are persisted, and `scanners` are only readable by the event owner or admin.
- All list queries evaluate `resource.data.ownerId == request.auth.uid` (or parent ownership + `resource.data.ownerId`), preventing scraping.

## 2. The "Dirty Dozen" Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Event Read**: `get /events/evt_1` with `auth = null`.
2. **Unverified Email Create**: `create /events/evt_1` with `auth.token.email_verified = false`.
3. **Owner Spoofing**: `create /events/evt_1` with `ownerId: "victim_uid"` while signed in as `"attacker_uid"`.
4. **Shadow / Ghost Field Injection**: `create /events/evt_1` with extra field `isAdminOverride: true`.
5. **ID Poisoning**: `create /events/../../../evil` or 200-char ID string.
6. **Timestamp Forgery**: `create /events/evt_1` with client-supplied `createdAt` != `request.time`.
7. **Immutable Owner Tampering**: `update /events/evt_1` changing `ownerId` or `createdAt`.
8. **Terminal State Bypass**: `update /events/evt_archived` (status == `archived`) modifying `title` as non-admin.
9. **Orphaned Ticket Creation**: `create /events/nonexistent/tickets/t1` referencing missing parent event.
10. **Cross-Tenant Ticket Read**: `get /events/evt_victim/tickets/t1` while signed in as `"attacker_uid"`.
11. **Unbounded Array Injection**: `create /events/evt_1/scanners/s1` with `allowedCategories` containing 20 strings or non-allowlisted category.
12. **Audit Log Tampering**: `update /events/evt_1/scans/scan_1` trying to alter `result` from `duplicate` to `approved`.
