# Task T02b: Extract `publicRoutes.ts` and `scannerRoutes.ts` and slim `server/stationCore.ts`

## Context
`server/routes/ownerRoutes.ts` already exists and exports `registerOwnerRoutes(app: Express): void`.
Now extract the remaining two route groups and slim `server/stationCore.ts` to < 60 lines.

## Target Files
- `server/routes/publicRoutes.ts`
- `server/routes/scannerRoutes.ts`
- `server/stationCore.ts`

## Requirements
1. **`server/routes/publicRoutes.ts`**:
   - Export `registerPublicRoutes(app: Express): void`.
   - Move verbatim from `server/stationCore.ts`:
     - `GET /api/public/event/:eventId`
     - `POST /api/public/register/:eventId`
   - Import `crypto` from `node:crypto` if needed, plus helpers/types from `../auth`, `../store`, `../types`.

2. **`server/routes/scannerRoutes.ts`**:
   - Export `registerScannerRoutes(app: Express): void`.
   - Move verbatim from `server/stationCore.ts`:
     - `POST /api/scanner/login`
     - `GET /api/scanner/manifest`
     - `POST /api/scanner/sync-scans`
   - Import needed helpers/types from `../auth`, `../store`, `../types`.

3. **`server/stationCore.ts`**:
   - Keep `GET /api/health` inside `attachApiRoutes(app: Express): void`.
   - Call `registerOwnerRoutes(app)`, `registerPublicRoutes(app)`, and `registerScannerRoutes(app)`.
   - Keep `export function createApiApp(): Express`.
   - Keep re-exports:
     - `export type { StoredScannerRecord, StoredTicketRecord, StoredScanRecord, StoredEventStation } from './types';`
     - `export { hashPasscode, verifyPasscode } from './auth';`
   - Keep ALL original route paths and ALL Turkish error messages verbatim.
