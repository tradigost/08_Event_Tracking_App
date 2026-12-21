# Task T03a: Create `src/hooks/useOwnerAuth.ts` and `src/hooks/useEventWorkspace.ts`

## Goal
Create two focused React hooks that we will wire into `src/App.tsx` in T03b. Do NOT touch `src/App.tsx` in this task.

## Target Files
- `src/hooks/useOwnerAuth.ts`
- `src/hooks/useEventWorkspace.ts`

## Exact Specifications

### 1. `src/hooks/useOwnerAuth.ts`
Imports:
- `useCallback`, `useEffect`, `useState` from `'react'`
- `type { User }` from `'firebase/auth'`
- `{ googleSignIn, initAuth, logoutOwner }` from `'../services/firebase'`
- `{ cameraManager }` from `'../services/cameraManager'`

Export `export function useOwnerAuth(onSignedOut?: () => void)`:
- State:
  - `isCheckingAuth` (boolean, default `true`)
  - `ownerUser` (`User | null`, default `null`)
  - `driveToken` (`string | null`, default `null`)
  - `isOwnerLoggingIn` (boolean, default `false`)
  - `ownerAuthError` (`string | null`, default `null`)
- Store `onSignedOut` in a ref (`onSignedOutRef`) so the `initAuth` `useEffect` runs only once on mount.
- Inside `initAuth` callbacks:
  - onSignIn `(user, token)`: `setOwnerUser(user); setDriveToken(token); setIsCheckingAuth(false);`
  - onSignedOut `()`: `setOwnerUser(null); setDriveToken(null); onSignedOutRef.current?.(); setIsCheckingAuth(false);`
- `handleOwnerSignIn = useCallback(async () => ...)`: sets `isOwnerLoggingIn`, clears `ownerAuthError`, calls `googleSignIn()`, sets `ownerUser` and `driveToken`, catches error with fallback `'Google girişi iptal edildi veya tarayıcı açılır pencereyi engelledi.'`.
- `handleOwnerLogout = useCallback(async () => ...)`: calls `cameraManager.release()`, `await logoutOwner()`, clears `driveToken` and `ownerUser`.
- Return `{ isCheckingAuth, ownerUser, driveToken, setDriveToken, isOwnerLoggingIn, ownerAuthError, handleOwnerSignIn, handleOwnerLogout }`.

### 2. `src/hooks/useEventWorkspace.ts`
Imports:
- `useCallback`, `useEffect`, `useMemo`, `useState` from `'react'`
- `type { User }` from `'firebase/auth'`
- `type { EventRecord, ScanLogRecord, ScannerCredential, TicketRecord }` from `'../types/event'`
- `{ recordScanLogDoc, subscribeEventScanners, subscribeEventScans, subscribeEventTickets, subscribeOwnerEvents, updateTicketCheckInDoc, upsertGuestTicketDoc }` from `'../services/firestoreService'`
- `{ acknowledgeRemoteUpdates, fetchPendingRemoteUpdates, syncEventStationToServer }` from `'../services/stationApi'`
- `{ buildDashboardAnalytics, mergeScanLogs }` from `'../utils/checkInEngine'`
- `{ saveOfflineTicketManifest }` from `'../utils/offlineQueue'`

Export `export function useEventWorkspace(params: { ownerUser: User | null; isOffline: boolean; showToast: (msg: string) => void })`:
- State:
  - `events` (`EventRecord[]`, `[]`)
  - `eventsLoaded` (boolean, `false`)
  - `selectedEventId` (string, `''`)
  - `tickets` (`TicketRecord[]`, `[]`)
  - `scanners` (`ScannerCredential[]`, `[]`)
  - `scans` (`ScanLogRecord[]`, `[]`)
  - `localOverlayScans` (`ScanLogRecord[]`, `[]`)
- `resetWorkspace = useCallback(() => { setEvents([]); setEventsLoaded(false); setSelectedEventId(''); setTickets([]); setScanners([]); setScans([]); setLocalOverlayScans([]); }, [])`
- `ownerUid = ownerUser?.uid`
- Effect 1: when `ownerUid` changes, call `subscribeOwnerEvents(ownerUid, (list) => { setEvents(list); setEventsLoaded(true); setSelectedEventId((prev) => (prev && list.some((e) => e.id === prev) ? prev : list[0]?.id ?? '')); }, (err) => showToast(\`Etkinlikler yüklenemedi: \${err.message.slice(0, 80)}\`))`.
- `activeEvent = useMemo(() => events.find((e) => e.id === selectedEventId) ?? null, [events, selectedEventId])`
- Effect 2: when `!ownerUid || !selectedEventId`, clear `tickets`, `scanners`, `scans`. Otherwise subscribe to `subscribeEventTickets(ownerUid, selectedEventId, (list) => { setTickets(list); saveOfflineTicketManifest(selectedEventId, list); })`, `subscribeEventScanners`, `subscribeEventScans`, and return cleanup calling all 3 unsubs.
- `combinedScans = useMemo(() => mergeScanLogs(scans, localOverlayScans), [scans, localOverlayScans])`
- `analytics = useMemo(() => buildDashboardAnalytics(tickets, combinedScans), [tickets, combinedScans])`
- `ingestRemoteUpdates = useCallback(async (eventId, uid, pendingRemoteScans, pendingGuestTickets, notify) => ...)`: upsert each guest ticket, record each remote scan log (and if `result === 'approved' || result === 'reentry'` and matched in `tickets`, call `updateTicketCheckInDoc`), call `acknowledgeRemoteUpdates(eventId, ackScanIds, ackGuestIds)`, and if `notify`, show Turkish toast messages:
  - both: `` `${ackGuestIds.length} yeni misafir kaydı ve ${ackScanIds.length} görevli okuması eklendi.` ``
  - guests only: `` `${ackGuestIds.length} yeni misafir kendi QR biletini oluşturdu.` ``
  - scans only: `` `${ackScanIds.length} görevli QR okuması canlı panele aktarıldı.` ``
- Effect 3 (1200ms debounce): when `ownerUser && activeEvent && !isOffline`, call `syncEventStationToServer({ event: activeEvent, tickets, scanners, scans: combinedScans })` then `ingestRemoteUpdates(..., false)`. Catch silently.
- Effect 4 (8000ms interval): when `ownerUser && activeEvent && !isOffline`, call `fetchPendingRemoteUpdates(activeEvent.id)`; if non-empty, call `ingestRemoteUpdates(..., true)`. Catch silently.
- Return `{ events, eventsLoaded, selectedEventId, setSelectedEventId, activeEvent, tickets, setTickets, scanners, scans, localOverlayScans, setLocalOverlayScans, combinedScans, analytics, resetWorkspace }`.
