# Task T03: Extract `useOwnerAuth` and `useEventWorkspace` hooks from `src/App.tsx`

## Goal
Extract owner authentication and Firestore event-workspace state/subscriptions from `src/App.tsx` into two focused hooks (`src/hooks/useOwnerAuth.ts` and `src/hooks/useEventWorkspace.ts`) with zero behavior change and identical Turkish UI strings.

## Target Files
- `src/hooks/useOwnerAuth.ts` (new file)
- `src/hooks/useEventWorkspace.ts` (new file)
- `src/App.tsx` (updated to consume both hooks)

## Requirements
1. **`src/hooks/useOwnerAuth.ts`** (< 130 lines):
   - Export `useOwnerAuth(onSignedOut?: () => void)` returning:
     - `isCheckingAuth`, `ownerUser`, `driveToken`, `setDriveToken`, `isOwnerLoggingIn`, `ownerAuthError`, `handleOwnerSignIn`, `handleOwnerLogout`.
   - Encapsulate `initAuth` `useEffect` (calling `onSignedOut?.()` when signed out).
   - Encapsulate `handleOwnerSignIn` (using `googleSignIn()`) and `handleOwnerLogout` (calling `cameraManager.release()`, `logoutOwner()`, clearing `driveToken` and `ownerUser`).
   - Keep all Turkish error messages verbatim.

2. **`src/hooks/useEventWorkspace.ts`** (< 220 lines):
   - Export `useEventWorkspace(params: { ownerUser: User | null; isOffline: boolean; showToast: (msg: string) => void })` returning:
     - `events`, `eventsLoaded`, `selectedEventId`, `setSelectedEventId`, `activeEvent`,
     - `tickets`, `setTickets`, `scanners`, `scans`, `localOverlayScans`, `setLocalOverlayScans`,
     - `combinedScans`, `analytics`, `resetWorkspace`.
   - Encapsulate:
     - `subscribeOwnerEvents` effect
     - `activeEvent` memo
     - `subscribeEventTickets` (+ `saveOfflineTicketManifest`), `subscribeEventScanners`, `subscribeEventScans` effect (Note: keep `pendingOfflineQueue` loading in `src/App.tsx` for now — T04 moves offline queue into `useOfflineSync.ts`)
     - `combinedScans` and `analytics` memos
     - `ingestRemoteUpdates` callback
     - station manifest sync effect (1200ms debounce)
     - remote polling effect (8000ms interval)
   - Keep all Turkish toast messages verbatim.

3. **`src/App.tsx`**:
   - Use `useOwnerAuth` and `useEventWorkspace` in place of the extracted state/effects/handlers.
   - Keep all JSX, `handleReconnectDrive`, `handleOwnerQrDetect`, `flushOwnerOfflineQueue`, Drive/Sheets backup, and modals working identically.
   - Remove now-unused imports in `src/App.tsx` (`initAuth`, `googleSignIn`, `logoutOwner`, `subscribeOwnerEvents`, etc.).
   - `npm run verify` MUST pass cleanly.
