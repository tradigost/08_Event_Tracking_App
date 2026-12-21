# Task T02: Split `server/stationCore.ts` routes into modules & add `server/stationCore.test.ts`

## Goal
Move all route handlers out of `server/stationCore.ts` (currently 546 lines) into three focused route modules under `server/routes/`, slim `server/stationCore.ts` to < 80 lines, and add thorough backend unit + HTTP integration tests in `server/stationCore.test.ts`.

## Target Files
- `server/routes/ownerRoutes.ts` (new file)
- `server/routes/publicRoutes.ts` (new file)
- `server/routes/scannerRoutes.ts` (new file)
- `server/stationCore.ts` (updated)
- `server/stationCore.test.ts` (new file)

## Requirements
1. **`server/routes/ownerRoutes.ts`**:
   - Export `registerOwnerRoutes(app: Express): void`.
   - Move handlers verbatim for:
     - `POST /api/owner/hash-passcode`
     - `POST /api/owner/sync-station`
     - `GET /api/owner/pending-updates/:eventId`
     - `POST /api/owner/ack-updates/:eventId`
   - Import needed helpers/types from `../auth`, `../store`, `../types`.

2. **`server/routes/publicRoutes.ts`**:
   - Export `registerPublicRoutes(app: Express): void`.
   - Move handlers verbatim for:
     - `GET /api/public/event/:eventId`
     - `POST /api/public/register/:eventId`
   - Import `crypto` from `node:crypto` if used, and needed helpers/types from `../auth`, `../store`, `../types`.

3. **`server/routes/scannerRoutes.ts`**:
   - Export `registerScannerRoutes(app: Express): void`.
   - Move handlers verbatim for:
     - `POST /api/scanner/login`
     - `GET /api/scanner/bootstrap`
     - `POST /api/scanner/sync`
   - Import needed helpers/types from `../auth`, `../store`, `../types`.

4. **`server/stationCore.ts`**:
   - Keep `/api/health` route inside `attachApiRoutes(app: Express)`.
   - Call `registerOwnerRoutes(app)`, `registerPublicRoutes(app)`, `registerScannerRoutes(app)`.
   - Keep `export function createApiApp(): Express`.
   - Keep backwards-compatible re-exports:
     - `export type { StoredScannerRecord, StoredTicketRecord, StoredScanRecord, StoredEventStation } from './types';`
     - `export { hashPasscode, verifyPasscode } from './auth';`
   - Keep all Turkish error messages verbatim.
   - Do NOT create/modify any forbidden files (`firestore.rules`, `.env*`, `security_spec.md`).

5. **`server/stationCore.test.ts`**:
   - Use `node:test` (`test`) and `node:assert/strict` (`assert`).
   - Test:
     - `hashPasscode` & `verifyPasscode`: valid passcode matches, wrong passcode returns false, malformed hash returns false.
     - `signScannerToken` & `verifyScannerToken`: valid round-trip returns payload, tampered signature returns null, expired `exp` returns null.
     - `checkRateLimit`: allows up to `limit`, returns false on `limit + 1`. Use unique bucket keys per test.
     - `generateUniqueGuestCode`: matches expected format `^[A-Z]+-[A-Z0-9]+$` and avoids existing ticket codes.
     - HTTP integration using `createApiApp()` listening on port `0` (always close server in `finally`):
       - `GET /api/health` -> HTTP 200 and `{ ok: true }`
       - `POST /api/owner/hash-passcode` without Authorization header -> HTTP 401
       - `GET /api/scanner/bootstrap` without Authorization header -> HTTP 401

6. **Verification**: `npm run verify` MUST pass (`tsc --noEmit`, `npm test` including `server/stationCore.test.ts`, and `vite build`).
