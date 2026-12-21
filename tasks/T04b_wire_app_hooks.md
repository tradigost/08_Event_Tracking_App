# Task T04b: Wire all 4 extracted hooks into `src/App.tsx`

## Goal
Replace the inline auth, workspace, offline sync, and Drive/Sheets backup state/effects/handlers in `src/App.tsx` with the 4 hooks already created in `src/hooks/`. Keep 100% identical runtime behavior and Turkish UI strings.

## Target File
- `src/App.tsx`

## Exact Acyclic Hook Call Order (inside `KapıQRApp`)
Right after `showToast` is defined, replace lines 140–735 (the extracted state, effects, handlers, `ownerScannerProfile`, `handleOwnerQrDetect`) with:

```ts
  const { networkOnline, simulatedOffline, setSimulatedOffline, isOffline } = useNetworkStatus();

  const resetWorkspaceRef = useRef<() => void>(() => {});
  const {
    isCheckingAuth,
    ownerUser,
    driveToken,
    setDriveToken,
    isOwnerLoggingIn,
    ownerAuthError,
    handleOwnerSignIn,
    handleOwnerLogout,
  } = useOwnerAuth(() => resetWorkspaceRef.current());

  const {
    events,
    eventsLoaded,
    selectedEventId,
    setSelectedEventId,
    activeEvent,
    tickets,
    setTickets,
    scanners,
    scans,
    localOverlayScans,
    setLocalOverlayScans,
    combinedScans,
    analytics,
    resetWorkspace,
  } = useEventWorkspace({ ownerUser, isOffline, showToast });
  resetWorkspaceRef.current = resetWorkspace;

  const {
    pendingOfflineQueue,
    syncingOffline,
    ownerScannerProfile,
    flushOwnerOfflineQueue,
    handleOwnerQrDetect,
  } = useOfflineSync({
    ownerUser,
    activeEvent,
    selectedEventId,
    isOffline,
    tickets,
    setTickets,
    setLocalOverlayScans,
    showToast,
  });

  const {
    driveFiles,
    setDriveFiles,
    driveLoading,
    driveBackingUp,
    driveError,
    setDriveError,
    sheetsSyncing,
    sheetsError,
    setSheetsError,
    loadDriveFiles,
    performDriveBackup,
    performSheetsSync,
    handleReconnectDrive,
  } = useWorkspaceBackup({
    activeEvent,
    activeTab,
    driveToken,
    setDriveToken,
    isOffline,
    tickets,
    scanners,
    combinedScans,
    analytics,
    showToast,
  });
```

## Important Rules
- Keep `registerEventId` state & effect, `scannerSession` state, `activeTab`, `mobileMenuOpen`, `createEventOpen`, `toast`, `showToast`, `confirmModal`, `confirmBusy`, `handleScannerSignIn`, `runConfirmedAction`, and ALL JSX completely intact.
- Move `showToast` definition BEFORE the hook calls above (and keep `activeTab` state before `useWorkspaceBackup`).
- Remove now-unused imports from `src/App.tsx` (such as `initAuth`, `googleSignIn`, `logoutOwner`, `refreshDriveAccessToken`, `subscribeOwnerEvents`, `subscribeEventTickets`, `subscribeEventScanners`, `subscribeEventScans`, `recordScanLogDoc`, `updateTicketCheckInDoc`, `upsertGuestTicketDoc`, `listDriveBackupFiles`, `uploadEventBackupToDrive`, `DriveAuthExpiredError`, `syncEventToSpreadsheet`, `acknowledgeRemoteUpdates`, `fetchPendingRemoteUpdates`, `syncEventStationToServer`, `applyUpdatedTicket`, `buildDashboardAnalytics`, `evaluateTicketScan`, `enqueueOfflineScan`, `loadOfflineQueue`, `removeSyncedFromQueue`, `saveOfflineTicketManifest`, `cameraManager`, etc. — keep any import still referenced in JSX!).
- Keep `useOwnerAuth`, `useEventWorkspace`, `useNetworkStatus`, `useOfflineSync`, `useWorkspaceBackup` imported from `./hooks/...`.
- Do NOT touch any file other than `src/App.tsx`.
- `npm run verify` MUST pass cleanly.
