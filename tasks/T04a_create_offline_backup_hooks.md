# Task T04a: Create `src/hooks/useOfflineSync.ts` (with `useNetworkStatus`) and `src/hooks/useWorkspaceBackup.ts`

## Goal
Create two focused React hooks for network/offline QR scan syncing and Google Drive/Sheets backup. Do NOT touch `src/App.tsx` in this task.

## Target Files
- `src/hooks/useOfflineSync.ts`
- `src/hooks/useWorkspaceBackup.ts`

## Exact Specifications

### 1. `src/hooks/useOfflineSync.ts`
Imports:
- `type React` from `'react'`
- `{ useCallback, useEffect, useMemo, useState }` from `'react'`
- `type { User }` from `'firebase/auth'`
- `{ TICKET_CATEGORIES, type EventRecord, type OfflineQueuedScan, type ScanLogRecord, type ScanSource, type ScannerPermissions, type TicketRecord }` from `'../types/event'`
- `{ recordScanLogDoc, updateTicketCheckInDoc }` from `'../services/firestoreService'`
- `{ applyUpdatedTicket, evaluateTicketScan, mergeScanLogs }` from `'../utils/checkInEngine'`
- `{ enqueueOfflineScan, loadOfflineQueue, removeSyncedFromQueue, saveOfflineTicketManifest }` from `'../utils/offlineQueue'`

Export **TWO** functions (to avoid circular dependency with `useEventWorkspace`):

1. `export function useNetworkStatus()`:
   - State:
     - `networkOnline`: `typeof navigator !== 'undefined' ? navigator.onLine : true`
     - `simulatedOffline`: `false`
   - Browser `online` / `offline` event listeners `useEffect`.
   - `const isOffline = !networkOnline || simulatedOffline;`
   - Return `{ networkOnline, simulatedOffline, setSimulatedOffline, isOffline }`.

2. `export function useOfflineSync(params: { ownerUser: User | null; activeEvent: EventRecord | null; selectedEventId: string; isOffline: boolean; tickets: TicketRecord[]; setTickets: (next: TicketRecord[]) => void; setLocalOverlayScans: React.Dispatch<React.SetStateAction<ScanLogRecord[]>>; showToast: (msg: string) => void })`:
   - State:
     - `pendingOfflineQueue`: `OfflineQueuedScan[]` (`[]`)
     - `syncingOffline`: `false`
   - Effect: when `params.selectedEventId` changes, `setPendingOfflineQueue(params.selectedEventId ? loadOfflineQueue(params.selectedEventId) : [])`.
   - `ownerScannerProfile: ScannerPermissions` memo (`id`, `label`, `gateName: 'Yönetici İstasyonu'`, `accessCode: 'SAHIP'`, `canScan: true`, `canManualCheckIn: true`, `canAllowReEntry: true`, `canViewLiveStats: true`, `allowedCategories: [...TICKET_CATEGORIES]`, `active: true`).
   - `flushOwnerOfflineQueue = useCallback(async () => ...)`: flushes `loadOfflineQueue(activeEvent.id)` to Firestore (`recordScanLogDoc`, `updateTicketCheckInDoc`), removes synced ids, clears `localOverlayScans`, shows Turkish toast `` `${syncedIds.length} çevrimdışı QR okuması buluta senkronize edildi.` ``. Catch error with toast fallback `'Çevrimdışı senkronizasyon başarısız.'`.
   - Auto-flush effect: when `!params.isOffline && pendingOfflineQueue.length > 0`, call `void flushOwnerOfflineQueue()`.
   - `handleOwnerQrDetect = useCallback((rawPayload: string, source: ScanSource) => ...)`: if `!activeEvent || !ownerUser`, return invalid object (`'Aktif etkinlik seçili değil.'`). Otherwise evaluate via `evaluateTicketScan`, apply via `applyUpdatedTicket`, call `setTickets` and `saveOfflineTicketManifest`, merge into `setLocalOverlayScans`, enqueue offline if `isOffline` or write to Firestore (enqueueing on catch). Return `{ result, reason, holderName, ticketCode, category }`.
   - Return `{ pendingOfflineQueue, syncingOffline, ownerScannerProfile, flushOwnerOfflineQueue, handleOwnerQrDetect }`.

### 2. `src/hooks/useWorkspaceBackup.ts`
Imports:
- `{ useCallback, useEffect, useRef, useState }` from `'react'`
- `type { DashboardAnalytics, DriveBackupFile, EventRecord, ScanLogRecord, ScannerCredential, TicketRecord }` from `'../types/event'`
- `{ updateEventDriveSettings, updateEventSheetsSettings }` from `'../services/firestoreService'`
- `{ DriveAuthExpiredError, listDriveBackupFiles, uploadEventBackupToDrive }` from `'../services/driveBackupService'`
- `{ syncEventToSpreadsheet }` from `'../services/sheetsSyncService'`
- `{ refreshDriveAccessToken }` from `'../services/firebase'`

Export `export function useWorkspaceBackup(params: { activeEvent: EventRecord | null; activeTab: string; driveToken: string | null; setDriveToken: (token: string | null) => void; isOffline: boolean; tickets: TicketRecord[]; scanners: ScannerCredential[]; combinedScans: ScanLogRecord[]; analytics: DashboardAnalytics; showToast: (msg: string) => void })`:
- State:
  - `driveFiles` (`DriveBackupFile[]`, `[]`)
  - `driveLoading` (boolean, `false`)
  - `driveBackingUp` (boolean, `false`)
  - `driveError` (`string | null`, `null`)
  - `sheetsSyncing` (boolean, `false`)
  - `sheetsError` (`string | null`, `null`)
- `loadDriveFiles`, `performDriveBackup(silent = false)`, `performSheetsSync(silent = false, overrideSpreadsheet?: { id: string; url: string; enabled: boolean })`, `handleReconnectDrive`.
- Effects:
  - Load Drive files when `params.activeTab === 'reports' && params.driveToken && params.activeEvent`.
  - Auto Drive backup (15000ms debounce, `lastBackedScanCountRef`).
  - Auto Sheets sync (12000ms debounce, `lastSheetFingerprintRef`).
- Return `{ driveFiles, setDriveFiles, driveLoading, driveBackingUp, driveError, setDriveError, sheetsSyncing, sheetsError, setSheetsError, loadDriveFiles, performDriveBackup, performSheetsSync, handleReconnectDrive }`.
