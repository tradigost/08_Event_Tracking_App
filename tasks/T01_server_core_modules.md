# Task T01: Extract `server/types.ts`, `server/store.ts`, and `server/auth.ts` from `server/stationCore.ts`

## Goal
Decompose `server/stationCore.ts` (currently 910 lines) by extracting its types/constants, storage/KV helpers, and authentication/security helpers into 3 focused modules while keeping 100% identical runtime behavior and backwards-compatible exports from `server/stationCore.ts`.

## Target Files
- `server/types.ts` (new file)
- `server/store.ts` (new file)
- `server/auth.ts` (new file)
- `server/stationCore.ts` (updated to import from `./types`, `./store`, `./auth`)

## Requirements
1. **`server/types.ts`**:
   - Move and export all interfaces/types: `FirebaseAppletConfig`, `StoredScannerRecord`, `StoredTicketRecord`, `StoredScanRecord`, `StoredEventStation`, `ScannerTokenPayload`, `VerifiedFirebaseUser`, `AuthedOwnerRequest`, `AuthedScannerRequest`.
   - Move and export constants: `VALID_CATEGORIES`, `DEFAULT_GATE_MAP`, `CATEGORY_PREFIX_MAP`.
   - Import `Request` from `express` for the request interfaces.

2. **`server/store.ts`**:
   - Import needed types and `CATEGORY_PREFIX_MAP` from `./types`.
   - Move and export: `ROOT_DIR`, `DATA_DIR`, `STORE_PATH`, `KV_URL`, `KV_TOKEN`, `USE_REMOTE_KV`, `KV_HASH_KEY`, `loadLocalStore`, `persistLocalStore`, `kvCommand`, `normalizeStation`, `getStation`, `getAllStations`, `saveStation`, `generateUniqueGuestCode`.
   - Preserve the path-traversal guard (`if (!STORE_PATH.startsWith(DATA_DIR + path.sep))`).

3. **`server/auth.ts`**:
   - Import needed types from `./types`.
   - Move and export: `SESSION_SECRET`, `firebaseConfig`, `hashPasscode`, `verifyPasscode`, `signScannerToken`, `verifyScannerToken`, `fetchFirebaseCerts`, `verifyFirebaseIdToken`, `checkRateLimit`, `requireOwnerAuth`, `requireScannerAuth`.
   - Preserve exact crypto, cert caching, token verification, and rate limiting logic.

4. **`server/stationCore.ts`**:
   - Import all needed types, constants, and functions from `./types`, `./store`, and `./auth`.
   - Re-export `StoredScannerRecord`, `StoredTicketRecord`, `StoredScanRecord`, `StoredEventStation`, `hashPasscode`, `verifyPasscode` so external callers keep working unchanged.
   - Do NOT modify any route handlers in this task (that is T02).
   - Keep all Turkish error messages verbatim.
   - Keep all existing imports from `node:crypto`, `node:fs`, `node:path` only where still used in each file.

5. **Verification**: `npm run verify` MUST pass (`tsc --noEmit`, `npm test`, `vite build`).
