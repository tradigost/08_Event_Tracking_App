# Task T02c: Write comprehensive backend unit and HTTP integration tests in `server/stationCore.test.ts`

## Goal
Populate `server/stationCore.test.ts` (currently empty) with comprehensive unit and HTTP integration tests using Node's built-in `node:test` and `node:assert/strict`.

## Target File
- `server/stationCore.test.ts`

## Read-only Reference Files
- `server/stationCore.ts`
- `server/auth.ts`
- `server/store.ts`

## Requirements
Write clean TypeScript tests covering:
1. **`hashPasscode` & `verifyPasscode`** (from `./auth`):
   - Valid passcode returns `true`
   - Wrong passcode returns `false`
   - Malformed hash string returns `false`
2. **`signScannerToken` & `verifyScannerToken`** (from `./auth`):
   - Valid payload round-trips and returns matching `scannerId`, `eventId`, `ownerId`, `accessCode`
   - Tampered signature returns `null`
   - Expired `exp` (in the past) returns `null`
3. **`checkRateLimit`** (from `./auth`):
   - Allows requests up to `limit` and returns `false` on `limit + 1`
   - Use a unique `bucketKey` (e.g., `test-rl-${Date.now()}`) so tests are deterministic and isolated
4. **`generateUniqueGuestCode`** (from `./store`):
   - Returns a code matching `/^[A-Z]+-[A-Z0-9]+$/`
   - Does not collide with codes present in `existingTickets`
5. **HTTP integration tests using `createApiApp()`** (from `./stationCore`):
   - Listen on ephemeral port `0` (`server.listen(0, '127.0.0.1')`), always `server.close()` in a `finally` block
   - `GET /api/health` → HTTP `200`, JSON body has `ok: true`
   - `POST /api/owner/hash-passcode` without `Authorization` header → HTTP `401`
   - `GET /api/scanner/manifest` without `Authorization` header → HTTP `401`

Do NOT modify any production file.
