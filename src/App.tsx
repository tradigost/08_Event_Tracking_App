import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  Camera,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Ticket,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  TICKET_CATEGORIES,
  type DriveBackupFile,
  type EventCoverKey,
  type EventRecord,
  type OfflineQueuedScan,
  type ScanLogRecord,
  type ScanSource,
  type ScannerCredential,
  type ScannerPermissions,
  type ScannerSession,
  type TicketCategory,
  type TicketRecord,
} from './types/event';
import {
  googleSignIn,
  initAuth,
  logoutOwner,
  refreshDriveAccessToken,
} from './services/firebase';
import {
  batchCreateImportedTickets,
  batchCreateStarterTickets,
  createEventDoc,
  createScannerDoc,
  createTicketDoc,
  deleteScannerDoc,
  deleteTicketDoc,
  recordScanLogDoc,
  subscribeEventScanners,
  subscribeEventScans,
  subscribeEventTickets,
  subscribeOwnerEvents,
  updateEventDriveSettings,
  updateEventRegistrationSettings,
  updateEventSheetsSettings,
  updateScannerPermissionsDoc,
  updateTicketCheckInDoc,
  updateTicketStatusDoc,
  upsertGuestTicketDoc,
} from './services/firestoreService';
import {
  DriveAuthExpiredError,
  deleteDriveBackupFile,
  listDriveBackupFiles,
  uploadEventBackupToDrive,
} from './services/driveBackupService';
import {
  createEventSpreadsheet,
  syncEventToSpreadsheet,
} from './services/sheetsSyncService';
import {
  acknowledgeRemoteUpdates,
  fetchPendingRemoteUpdates,
  hashScannerPasscodeOnServer,
  loginWithScannerCode,
  syncEventStationToServer,
} from './services/stationApi';
import { cameraManager } from './services/cameraManager';
import {
  applyUpdatedTicket,
  buildDashboardAnalytics,
  evaluateTicketScan,
  mergeScanLogs,
} from './utils/checkInEngine';
import {
  enqueueOfflineScan,
  loadOfflineQueue,
  removeSyncedFromQueue,
  saveOfflineTicketManifest,
} from './utils/offlineQueue';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmDialog } from './components/ConfirmDialog';
import { SignedOutPortal } from './components/SignedOutPortal';
import { OwnerDashboardView } from './components/OwnerDashboardView';
import { ContinuousQrScanner } from './components/ContinuousQrScanner';
import { TicketsManagerView } from './components/TicketsManagerView';
import { ScannersPermissionsView } from './components/ScannersPermissionsView';
import { ReportsAndDriveView } from './components/ReportsAndDriveView';
import { ScannerTerminalWorkspace } from './components/ScannerTerminalWorkspace';
import { CreateEventModal } from './components/CreateEventModal';
import { GuestRegistrationView } from './components/GuestRegistrationView';
import { PWAInstallButton } from './components/PWAInstallButton';

type OwnerTab = 'dashboard' | 'scanner' | 'tickets' | 'scanners' | 'reports';

interface ConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  variant: 'primary' | 'danger';
  action: () => Promise<void>;
}

function getRegisterEventIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('register')?.trim() ?? '';
  return raw.length > 0 ? raw : null;
}

function KapıQRApp() {
  // Public Guest Self-Registration Route (?register=<eventId>)
  const [registerEventId, setRegisterEventId] = useState<string | null>(() =>
    getRegisterEventIdFromUrl()
  );

  useEffect(() => {
    const onPopState = () => setRegisterEventId(getRegisterEventIdFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const exitGuestRegistration = () => {
    setRegisterEventId(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('register');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  };

  // Owner Google Auth State
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [ownerUser, setOwnerUser] = useState<User | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [isOwnerLoggingIn, setIsOwnerLoggingIn] = useState(false);
  const [ownerAuthError, setOwnerAuthError] = useState<string | null>(null);

  // Code-Only Scanner Session (no email required)
  const [scannerSession, setScannerSession] = useState<{
    session: ScannerSession;
    tickets: TicketRecord[];
    scans: ScanLogRecord[];
  } | null>(null);

  // Owner Workspace State
  const [activeTab, setActiveTab] = useState<OwnerTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [createEventOpen, setCreateEventOpen] = useState(false);

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string>('');

  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [scanners, setScanners] = useState<ScannerCredential[]>([]);
  const [scans, setScans] = useState<ScanLogRecord[]>([]);
  const [localOverlayScans, setLocalOverlayScans] = useState<ScanLogRecord[]>([]);

  // Network & Offline Sync State
  const [networkOnline, setNetworkOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [pendingOfflineQueue, setPendingOfflineQueue] = useState<OfflineQueuedScan[]>([]);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Google Drive State
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveBackingUp, setDriveBackingUp] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Google Sheets Live Sync State
  const [sheetsSyncing, setSheetsSyncing] = useState(false);
  const [sheetsError, setSheetsError] = useState<string | null>(null);

  // Confirmation modal for destructive / Workspace write actions
  const [confirmModal, setConfirmModal] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const isOffline = !networkOnline || simulatedOffline;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  // Auth readiness listener
  useEffect(() => {
    const unsub = initAuth(
      (user, token) => {
        setOwnerUser(user);
        setDriveToken(token);
        setIsCheckingAuth(false);
      },
      () => {
        setOwnerUser(null);
        setDriveToken(null);
        setEvents([]);
        setEventsLoaded(false);
        setSelectedEventId('');
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, []);

  // Network online/offline listener
  useEffect(() => {
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Subscribe to owner's events in Firestore
  const ownerUid = ownerUser?.uid;
  useEffect(() => {
    if (!ownerUid) return;
    const unsub = subscribeOwnerEvents(
      ownerUid,
      (list) => {
        setEvents(list);
        setEventsLoaded(true);
        setSelectedEventId((prev) =>
          prev && list.some((e) => e.id === prev) ? prev : list[0]?.id ?? ''
        );
      },
      (err) => showToast(`Etkinlikler yüklenemedi: ${err.message.slice(0, 80)}`)
    );
    return unsub;
  }, [ownerUid, showToast]);

  const activeEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  // Subscribe to active event's tickets, scanners, and scans
  useEffect(() => {
    if (!ownerUid || !selectedEventId) {
      setTickets([]);
      setScanners([]);
      setScans([]);
      setPendingOfflineQueue([]);
      return;
    }

    setPendingOfflineQueue(loadOfflineQueue(selectedEventId));

    const unsubTickets = subscribeEventTickets(ownerUid, selectedEventId, (list) => {
      setTickets(list);
      saveOfflineTicketManifest(selectedEventId, list);
    });
    const unsubScanners = subscribeEventScanners(ownerUid, selectedEventId, setScanners);
    const unsubScans = subscribeEventScans(ownerUid, selectedEventId, setScans);

    return () => {
      unsubTickets();
      unsubScanners();
      unsubScans();
    };
  }, [ownerUid, selectedEventId]);

  const combinedScans = useMemo(
    () => mergeScanLogs(scans, localOverlayScans),
    [scans, localOverlayScans]
  );

  const analytics = useMemo(
    () => buildDashboardAnalytics(tickets, combinedScans),
    [tickets, combinedScans]
  );

  // Helper to ingest remote scanner check-ins & self-registered guest tickets into Firestore
  const ingestRemoteUpdates = useCallback(
    async (
      eventId: string,
      uid: string,
      pendingRemoteScans: ScanLogRecord[],
      pendingGuestTickets: TicketRecord[],
      notify: boolean
    ) => {
      const ackScanIds: string[] = [];
      const ackGuestIds: string[] = [];

      for (const gt of pendingGuestTickets) {
        await upsertGuestTicketDoc({
          id: gt.id,
          eventId,
          ownerId: uid,
          code: gt.code,
          holderName: gt.holderName,
          category: gt.category,
          gate: gt.gate,
        });
        ackGuestIds.push(gt.id);
      }

      for (const rs of pendingRemoteScans) {
        await recordScanLogDoc({ ...rs, ownerId: uid });
        if (rs.result === 'approved' || rs.result === 'reentry') {
          const matched = tickets.find(
            (t) => t.code.toUpperCase() === rs.ticketCode.toUpperCase()
          );
          if (matched) {
            await updateTicketCheckInDoc(eventId, matched.id, {
              status: 'checked_in',
              checkInCount: matched.checkInCount + 1,
              lastCheckedInAt: rs.scannedAtIso,
              lastScannerName: rs.scannerName,
            });
          }
        }
        ackScanIds.push(rs.id);
      }

      if (ackScanIds.length > 0 || ackGuestIds.length > 0) {
        await acknowledgeRemoteUpdates(eventId, ackScanIds, ackGuestIds);
        if (notify) {
          if (ackGuestIds.length > 0 && ackScanIds.length > 0) {
            showToast(
              `${ackGuestIds.length} yeni misafir kaydı ve ${ackScanIds.length} görevli okuması eklendi.`
            );
          } else if (ackGuestIds.length > 0) {
            showToast(`${ackGuestIds.length} yeni misafir kendi QR biletini oluşturdu.`);
          } else {
            showToast(`${ackScanIds.length} görevli QR okuması canlı panele aktarıldı.`);
          }
        }
      }
    },
    [tickets, showToast]
  );

  // Sync event manifest, registration settings & scanner credentials to station API
  useEffect(() => {
    if (!ownerUser || !activeEvent || isOffline) return;

    const timer = window.setTimeout(async () => {
      try {
        const { pendingRemoteScans, pendingGuestTickets } = await syncEventStationToServer({
          event: activeEvent,
          tickets,
          scanners,
          scans: combinedScans,
        });
        await ingestRemoteUpdates(
          activeEvent.id,
          ownerUser.uid,
          pendingRemoteScans,
          pendingGuestTickets,
          false
        );
      } catch {
        // Silent retry on next state update
      }
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [ownerUser, activeEvent, tickets, scanners, combinedScans, isOffline, ingestRemoteUpdates]);

  // Poll station API for new remote scanner check-ins & self-registered guests
  useEffect(() => {
    if (!ownerUser || !activeEvent || isOffline) return;

    const interval = window.setInterval(async () => {
      try {
        const { pendingRemoteScans, pendingGuestTickets } = await fetchPendingRemoteUpdates(
          activeEvent.id
        );
        if (pendingRemoteScans.length === 0 && pendingGuestTickets.length === 0) return;
        await ingestRemoteUpdates(
          activeEvent.id,
          ownerUser.uid,
          pendingRemoteScans,
          pendingGuestTickets,
          true
        );
      } catch {
        // Ignore transient network hiccups
      }
    }, 8000);

    return () => window.clearInterval(interval);
  }, [ownerUser, activeEvent, isOffline, ingestRemoteUpdates]);

  // Flush owner's offline scan queue to Firestore when internet returns
  const flushOwnerOfflineQueue = useCallback(async () => {
    if (!ownerUser || !activeEvent || isOffline) return;
    const queued = loadOfflineQueue(activeEvent.id);
    if (queued.length === 0) return;

    setSyncingOffline(true);
    try {
      const syncedIds: string[] = [];
      for (const item of queued) {
        await recordScanLogDoc(item.scan);
        if (item.ticketId && (item.scan.result === 'approved' || item.scan.result === 'reentry')) {
          await updateTicketCheckInDoc(activeEvent.id, item.ticketId, {
            status: 'checked_in',
            checkInCount: item.newCheckInCount,
            lastCheckedInAt: item.scan.scannedAtIso,
            lastScannerName: item.scan.scannerName,
          });
        }
        syncedIds.push(item.scan.id);
      }
      const remaining = removeSyncedFromQueue(activeEvent.id, syncedIds);
      setPendingOfflineQueue(remaining);
      setLocalOverlayScans([]);
      showToast(`${syncedIds.length} çevrimdışı QR okuması buluta senkronize edildi.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Çevrimdışı senkronizasyon başarısız.'
      );
    } finally {
      setSyncingOffline(false);
    }
  }, [ownerUser, activeEvent, isOffline, showToast]);

  useEffect(() => {
    if (!isOffline && pendingOfflineQueue.length > 0) {
      void flushOwnerOfflineQueue();
    }
  }, [isOffline, pendingOfflineQueue.length, flushOwnerOfflineQueue]);

  // Load Google Drive backup files for active event
  const loadDriveFiles = useCallback(async () => {
    if (!driveToken || !activeEvent) {
      setDriveFiles([]);
      return;
    }
    setDriveLoading(true);
    setDriveError(null);
    try {
      const files = await listDriveBackupFiles(activeEvent.id);
      setDriveFiles(files);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveToken(null);
        setDriveError(err.message);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Google Drive dosyaları okunamadı.'
        );
      }
    } finally {
      setDriveLoading(false);
    }
  }, [driveToken, activeEvent]);

  useEffect(() => {
    if (activeTab === 'reports' && driveToken && activeEvent) {
      void loadDriveFiles();
    }
  }, [activeTab, driveToken, activeEvent, loadDriveFiles]);

  // Execute Drive backup upload
  const performDriveBackup = useCallback(
    async (silent = false) => {
      if (!activeEvent || !driveToken) return;
      setDriveBackingUp(true);
      setDriveError(null);
      try {
        const existingBackup = driveFiles[0];
        const { file, folderId } = await uploadEventBackupToDrive({
          event: activeEvent,
          tickets,
          scanners,
          scans: combinedScans,
          existingFileId: existingBackup?.id,
        });
        await updateEventDriveSettings(activeEvent.id, {
          driveBackupEnabled: activeEvent.driveBackupEnabled,
          driveFolderId: folderId,
          lastDriveBackupAt: new Date().toISOString(),
        });
        setDriveFiles((prev) => [file, ...prev.filter((f) => f.id !== file.id)]);
        if (!silent) {
          showToast(`Google Drive yedeği güncellendi: ${file.name}`);
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setDriveToken(null);
          setDriveError(err.message);
        } else {
          setDriveError(
            err instanceof Error ? err.message : 'Google Drive yedeklemesi başarısız oldu.'
          );
        }
      } finally {
        setDriveBackingUp(false);
      }
    },
    [activeEvent, driveToken, driveFiles, tickets, scanners, combinedScans, showToast]
  );

  // Execute Google Sheets live sync
  const performSheetsSync = useCallback(
    async (silent = false, overrideSpreadsheet?: { id: string; url: string; enabled: boolean }) => {
      if (!activeEvent || !driveToken) return;
      const targetId = overrideSpreadsheet?.id ?? activeEvent.spreadsheetId ?? '';
      const targetUrl = overrideSpreadsheet?.url ?? activeEvent.spreadsheetUrl ?? '';
      const targetEnabled =
        overrideSpreadsheet?.enabled ?? Boolean(activeEvent.sheetsSyncEnabled);
      if (!targetId) return;

      setSheetsSyncing(true);
      setSheetsError(null);
      try {
        const { syncedAtIso } = await syncEventToSpreadsheet({
          spreadsheetId: targetId,
          event: activeEvent,
          analytics,
          tickets,
          scans: combinedScans,
        });
        await updateEventSheetsSettings(activeEvent.id, {
          sheetsSyncEnabled: targetEnabled,
          spreadsheetId: targetId,
          spreadsheetUrl: targetUrl,
          lastSheetsSyncAt: syncedAtIso,
        });
        if (!silent) {
          showToast('Google Sheets canlı tablosu güncellendi.');
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setDriveToken(null);
          setSheetsError(err.message);
        } else {
          setSheetsError(
            err instanceof Error ? err.message : 'Google Sheets senkronizasyonu başarısız oldu.'
          );
        }
      } finally {
        setSheetsSyncing(false);
      }
    },
    [activeEvent, driveToken, analytics, tickets, combinedScans, showToast]
  );

  // Automatic Drive Backup (debounced when owner enabled auto-backup)
  const lastBackedScanCountRef = useRef<number>(0);
  useEffect(() => {
    if (
      !activeEvent ||
      !activeEvent.driveBackupEnabled ||
      !driveToken ||
      isOffline ||
      combinedScans.length === 0 ||
      combinedScans.length === lastBackedScanCountRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      lastBackedScanCountRef.current = combinedScans.length;
      void performDriveBackup(true);
    }, 15000);

    return () => window.clearTimeout(timer);
  }, [activeEvent, driveToken, isOffline, combinedScans.length, performDriveBackup]);

  // Automatic Google Sheets Live Sync (debounced when owner enabled live sync)
  const lastSheetFingerprintRef = useRef<string>('');
  useEffect(() => {
    const fingerprint = `${activeEvent?.id ?? ''}:${tickets.length}:${combinedScans.length}`;
    if (
      !activeEvent ||
      !activeEvent.sheetsSyncEnabled ||
      !activeEvent.spreadsheetId ||
      !driveToken ||
      isOffline ||
      (tickets.length === 0 && combinedScans.length === 0) ||
      fingerprint === lastSheetFingerprintRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      lastSheetFingerprintRef.current = fingerprint;
      void performSheetsSync(true);
    }, 12000);

    return () => window.clearTimeout(timer);
  }, [activeEvent, driveToken, isOffline, tickets.length, combinedScans.length, performSheetsSync]);

  // Auth Handlers
  const handleOwnerSignIn = async () => {
    setIsOwnerLoggingIn(true);
    setOwnerAuthError(null);
    try {
      const { user, accessToken } = await googleSignIn();
      setOwnerUser(user);
      setDriveToken(accessToken);
    } catch (err) {
      setOwnerAuthError(
        err instanceof Error
          ? err.message
          : 'Google girişi iptal edildi veya tarayıcı açılır pencereyi engelledi.'
      );
    } finally {
      setIsOwnerLoggingIn(false);
    }
  };

  const handleScannerSignIn = async (accessCode: string, passcode: string) => {
    const result = await loginWithScannerCode({ accessCode, passcode });
    setScannerSession(result);
  };

  const handleReconnectDrive = async () => {
    try {
      const token = await refreshDriveAccessToken();
      setDriveToken(token);
      setDriveError(null);
      setSheetsError(null);
      showToast('Google Drive ve Sheets bağlantısı yenilendi.');
    } catch {
      setDriveError('Google Workspace bağlantısı yenilenemedi.');
    }
  };

  const handleOwnerLogout = async () => {
    cameraManager.release();
    await logoutOwner();
    setDriveToken(null);
    setOwnerUser(null);
  };

  // Owner Scanner Profile
  const ownerScannerProfile: ScannerPermissions = useMemo(
    () => ({
      id: ownerUser ? `owner_${ownerUser.uid.slice(0, 12)}` : 'owner',
      label: ownerUser?.displayName || 'Etkinlik Sahibi',
      gateName: 'Yönetici İstasyonu',
      accessCode: 'SAHIP',
      canScan: true,
      canManualCheckIn: true,
      canAllowReEntry: true,
      canViewLiveStats: true,
      allowedCategories: [...TICKET_CATEGORIES],
      active: true,
    }),
    [ownerUser]
  );

  // Owner QR scan detection handler (works identically online & offline!)
  const handleOwnerQrDetect = useCallback(
    (rawPayload: string, source: ScanSource) => {
      if (!activeEvent || !ownerUser) {
        return {
          result: 'invalid' as const,
          reason: 'Aktif etkinlik seçili değil.',
          holderName: '',
          ticketCode: rawPayload,
          category: '—',
        };
      }

      const outcome = evaluateTicketScan({
        rawPayload,
        tickets,
        scanner: ownerScannerProfile,
        eventId: activeEvent.id,
        ownerId: ownerUser.uid,
        source,
        isOffline,
      });

      const nextTickets = applyUpdatedTicket(tickets, outcome.updatedTicket);
      setTickets(nextTickets);
      saveOfflineTicketManifest(activeEvent.id, nextTickets);
      setLocalOverlayScans((prev) => mergeScanLogs(prev, [outcome.scanLog]));

      if (isOffline) {
        const queued = enqueueOfflineScan(activeEvent.id, {
          scan: outcome.scanLog,
          ticketId: outcome.updatedTicket?.id ?? null,
          newCheckInCount: outcome.updatedTicket?.checkInCount ?? 0,
          queuedAtIso: new Date().toISOString(),
        });
        setPendingOfflineQueue(queued);
      } else {
        void (async () => {
          try {
            await recordScanLogDoc(outcome.scanLog);
            if (outcome.updatedTicket) {
              await updateTicketCheckInDoc(activeEvent.id, outcome.updatedTicket.id, {
                status: outcome.updatedTicket.status,
                checkInCount: outcome.updatedTicket.checkInCount,
                lastCheckedInAt: outcome.updatedTicket.lastCheckedInAt,
                lastScannerName: outcome.updatedTicket.lastScannerName,
              });
            }
          } catch {
            const queued = enqueueOfflineScan(activeEvent.id, {
              scan: { ...outcome.scanLog, offlineSynced: true },
              ticketId: outcome.updatedTicket?.id ?? null,
              newCheckInCount: outcome.updatedTicket?.checkInCount ?? 0,
              queuedAtIso: new Date().toISOString(),
            });
            setPendingOfflineQueue(queued);
          }
        })();
      }

      return {
        result: outcome.result,
        reason: outcome.reason,
        holderName: outcome.scanLog.holderName,
        ticketCode: outcome.scanLog.ticketCode,
        category: outcome.scanLog.category,
      };
    },
    [activeEvent, ownerUser, tickets, ownerScannerProfile, isOffline]
  );

  // Confirm Dialog runner
  const runConfirmedAction = async () => {
    if (!confirmModal) return;
    setConfirmBusy(true);
    try {
      await confirmModal.action();
    } finally {
      setConfirmBusy(false);
      setConfirmModal(null);
    }
  };

  // Public Guest Self-Registration Route (?register=<eventId>) — no login required!
  if (registerEventId) {
    return (
      <GuestRegistrationView
        eventId={registerEventId}
        onExitToHome={exitGuestRegistration}
      />
    );
  }

  // Loading state while checking auth
  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 rounded-full border-3 border-blue-600 border-t-transparent animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">KapıQR hazırlanıyor...</p>
        </div>
      </div>
    );
  }

  // Code-Only Scanner Terminal Mode (NO email needed!)
  if (scannerSession) {
    return (
      <ScannerTerminalWorkspace
        session={scannerSession.session}
        initialTickets={scannerSession.tickets}
        initialScans={scannerSession.scans}
        onSignOut={() => setScannerSession(null)}
      />
    );
  }

  // Signed-Out Gate (Official Google Sign-In + Code-Only Scanner Login)
  if (!ownerUser) {
    return (
      <SignedOutPortal
        onOwnerSignIn={handleOwnerSignIn}
        onScannerSignIn={handleScannerSignIn}
        isOwnerLoading={isOwnerLoggingIn}
        ownerError={ownerAuthError}
      />
    );
  }

  const navItems: Array<{ key: OwnerTab; label: string; icon: React.ReactNode }> = [
    { key: 'dashboard', label: 'Genel Bakış', icon: <BarChart3 className="w-4 h-4" /> },
    { key: 'scanner', label: 'QR Tarayıcı', icon: <Camera className="w-4 h-4" /> },
    { key: 'tickets', label: 'Biletler', icon: <Ticket className="w-4 h-4" /> },
    { key: 'scanners', label: 'Görevli Yetkileri', icon: <KeyRound className="w-4 h-4" /> },
    { key: 'reports', label: 'Rapor & Drive', icon: <FileSpreadsheet className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Deep-Ink Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-slate-950 text-slate-200 shrink-0 border-r border-slate-900">
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-800/80">
          <span className="text-lg font-extrabold tracking-tight text-white">
            KapıQR
          </span>
        </div>

        <div className="p-4 border-b border-slate-800/80 space-y-2.5">
          <label htmlFor="sidebar-event-select" className="block text-xs text-slate-400">
            Aktif Etkinlik
          </label>
          {events.length > 0 ? (
            <select
              id="sidebar-event-select"
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-slate-400">Henüz etkinlik yok</p>
          )}
          <button
            type="button"
            onClick={() => setCreateEventOpen(true)}
            className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Yeni Etkinlik
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Ana menü">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-slate-950'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-white truncate">
              {ownerUser.displayName || 'Etkinlik Sahibi'}
            </p>
            <p className="text-slate-400 truncate mt-0.5">{ownerUser.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleOwnerLogout()}
            className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            Oturumu Kapat
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Contextual Workspace Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-5 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Menüyü aç"
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-bold text-slate-950 whitespace-nowrap">
                {navItems.find((n) => n.key === activeTab)?.label}
              </span>
              {activeEvent && (
                <>
                  <span className="text-slate-300" aria-hidden="true">
                    /
                  </span>
                  <span className="text-slate-600 truncate">{activeEvent.title}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="light" compact />

            <button
              type="button"
              onClick={() => setSimulatedOffline((prev) => !prev)}
              title="İnternet kopmasını test etmek için çevrimdışı modu açıp kapatabilirsiniz"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                isOffline
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 text-emerald-600" />}
              {isOffline ? 'Çevrimdışı' : 'Çevrimiçi'}
            </button>

            {pendingOfflineQueue.length > 0 && !isOffline && (
              <button
                type="button"
                onClick={() => void flushOwnerOfflineQueue()}
                disabled={syncingOffline}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingOffline ? 'animate-spin' : ''}`} />
                Eşitle ({pendingOfflineQueue.length})
              </button>
            )}
          </div>
        </header>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-slate-950 text-white px-5 py-4 space-y-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              {events.length > 0 && (
                <select
                  aria-label="Aktif etkinlik seç"
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-white"
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setCreateEventOpen(true);
                }}
                className="px-3 py-2 rounded-xl bg-blue-600 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                + Yeni
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    activeTab === item.key
                      ? 'bg-white text-slate-950'
                      : 'bg-slate-900 text-slate-300'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void handleOwnerLogout()}
              className="w-full py-2 rounded-lg bg-slate-900 text-xs font-semibold text-slate-300 cursor-pointer"
            >
              Oturumu Kapat ({ownerUser.email})
            </button>
          </div>
        )}

        {/* Toast Feedback */}
        {toast && (
          <div className="px-5 lg:px-8 pt-4">
            <div
              role="status"
              className="rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-semibold flex items-center justify-between"
            >
              <span>{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Bildirimi kapat"
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Workspace Viewport */}
        <main className="flex-1 p-5 lg:p-8 max-w-7xl w-full mx-auto">
          {!eventsLoaded ? (
            <div className="space-y-4">
              <div className="h-48 rounded-2xl bg-slate-200/70 animate-pulse" />
              <div className="grid grid-cols-4 gap-4">
                <div className="h-24 rounded-2xl bg-slate-200/70 animate-pulse" />
                <div className="h-24 rounded-2xl bg-slate-200/70 animate-pulse" />
                <div className="h-24 rounded-2xl bg-slate-200/70 animate-pulse" />
                <div className="h-24 rounded-2xl bg-slate-200/70 animate-pulse" />
              </div>
            </div>
          ) : !activeEvent ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center max-w-xl mx-auto mt-10">
              <h1 className="text-2xl font-extrabold text-slate-950">
                İlk Etkinliğinizi Oluşturun
              </h1>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Etkinliğinizi oluşturduktan sonra Excel/CSV ile toplu bilet yükleyebilir, misafirlerin kendi QR biletini alacağı kayıt sayfasını açabilir ve canlı Google Sheets senkronizasyonunu başlatabilirsiniz.
              </p>
              <button
                type="button"
                onClick={() => setCreateEventOpen(true)}
                className="mt-6 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Yeni Etkinlik Oluştur
              </button>
            </div>
          ) : (
            <>
              {/* Continuous QR Scanner stays mounted while switching tabs so camera stream stays warm! */}
              <ContinuousQrScanner
                isVisible={activeTab === 'scanner'}
                scanner={ownerScannerProfile}
                recentScans={combinedScans}
                isOffline={isOffline}
                pendingOfflineCount={pendingOfflineQueue.length}
                onDetectPayload={handleOwnerQrDetect}
              />

              {activeTab === 'dashboard' && (
                <OwnerDashboardView
                  event={activeEvent}
                  analytics={analytics}
                  scans={combinedScans}
                  scanners={scanners}
                  pendingOfflineCount={pendingOfflineQueue.length}
                  onOpenScanner={() => setActiveTab('scanner')}
                  onOpenReports={() => setActiveTab('reports')}
                  onOpenTickets={() => setActiveTab('tickets')}
                />
              )}

              {activeTab === 'tickets' && (
                <TicketsManagerView
                  event={activeEvent}
                  tickets={tickets}
                  onCreateTicket={async (data) => {
                    await createTicketDoc({
                      eventId: activeEvent.id,
                      ownerId: ownerUser.uid,
                      ...data,
                    });
                    showToast(`Bilet oluşturuldu: ${data.code}`);
                  }}
                  onBulkImportTickets={async (rows) => {
                    const count = await batchCreateImportedTickets(
                      activeEvent.id,
                      ownerUser.uid,
                      rows
                    );
                    showToast(`${count} bilet toplu olarak içe aktarıldı.`);
                  }}
                  onUpdateRegistrationSettings={async (settings) => {
                    await updateEventRegistrationSettings(activeEvent.id, settings);
                    showToast(
                      settings.selfRegistrationEnabled
                        ? 'Misafir kendi kayıt sayfası açıldı.'
                        : 'Misafir kendi kayıt sayfası kapatıldı.'
                    );
                  }}
                  onSeedStarterTickets={async () => {
                    await batchCreateStarterTickets(activeEvent.id, ownerUser.uid);
                    showToast('8 örnek QR bilet oluşturuldu.');
                  }}
                  onToggleRevoke={async (ticket) => {
                    await updateTicketStatusDoc(activeEvent.id, ticket.id, 'revoked');
                    showToast(`${ticket.code} bileti iptal edildi.`);
                  }}
                  onDeleteTicket={(ticket) => {
                    setConfirmModal({
                      title: 'Bileti Sil',
                      description: `${ticket.holderName} (${ticket.code}) biletini kalıcı olarak silmek istediğinize emin misiniz?`,
                      confirmLabel: 'Bileti Sil',
                      variant: 'danger',
                      action: async () => {
                        await deleteTicketDoc(activeEvent.id, ticket.id);
                        showToast('Bilet silindi.');
                      },
                    });
                  }}
                />
              )}

              {activeTab === 'scanners' && (
                <ScannersPermissionsView
                  scanners={scanners}
                  onCreateScanner={async (data) => {
                    const passcodeHash = await hashScannerPasscodeOnServer(data.passcode);
                    await createScannerDoc({
                      eventId: activeEvent.id,
                      ownerId: ownerUser.uid,
                      label: data.label,
                      gateName: data.gateName,
                      accessCode: data.accessCode,
                      passcodeHash,
                      canScan: data.canScan,
                      canManualCheckIn: data.canManualCheckIn,
                      canAllowReEntry: data.canAllowReEntry,
                      canViewLiveStats: data.canViewLiveStats,
                      allowedCategories: data.allowedCategories,
                    });
                    showToast(`Görevli yetki kodu oluşturuldu: ${data.accessCode}`);
                  }}
                  onToggleActive={async (sc) => {
                    await updateScannerPermissionsDoc(activeEvent.id, sc.id, {
                      active: !sc.active,
                    });
                    showToast(
                      `${sc.label} ${!sc.active ? 'aktifleştirildi' : 'devre dışı bırakıldı'}.`
                    );
                  }}
                  onUpdatePermissions={async (sc, patch) => {
                    await updateScannerPermissionsDoc(activeEvent.id, sc.id, patch);
                    showToast(`${sc.label} yetkileri güncellendi.`);
                  }}
                  onDeleteScanner={(sc) => {
                    setConfirmModal({
                      title: 'Görevli Kodunu Sil',
                      description: `${sc.label} (${sc.accessCode}) görevli erişimini kalıcı olarak silmek istediğinize emin misiniz?`,
                      confirmLabel: 'Görevliyi Sil',
                      variant: 'danger',
                      action: async () => {
                        await deleteScannerDoc(activeEvent.id, sc.id);
                        showToast('Görevli yetki kodu silindi.');
                      },
                    });
                  }}
                />
              )}

              {activeTab === 'reports' && (
                <ReportsAndDriveView
                  event={activeEvent}
                  analytics={analytics}
                  tickets={tickets}
                  scans={combinedScans}
                  hasDriveToken={Boolean(driveToken)}
                  driveFiles={driveFiles}
                  driveLoading={driveLoading}
                  driveBackingUp={driveBackingUp}
                  driveError={driveError}
                  sheetsSyncing={sheetsSyncing}
                  sheetsError={sheetsError}
                  onReconnectDrive={handleReconnectDrive}
                  onRefreshDriveFiles={loadDriveFiles}
                  onRequestCreateSpreadsheet={() => {
                    setConfirmModal({
                      title: 'Canlı Google Sheets Tablosu Oluştur',
                      description: `Google hesabınızda "${activeEvent.title}" için Özet, QR Okumaları ve Katılımcılar sekmelerini içeren yeni bir Google E-Tablo oluşturulup güncel verilerle doldurulacaktır.`,
                      confirmLabel: 'Tablo Oluştur ve Eşitle',
                      variant: 'primary',
                      action: async () => {
                        setSheetsSyncing(true);
                        setSheetsError(null);
                        try {
                          const { spreadsheetId, spreadsheetUrl } = await createEventSpreadsheet(
                            activeEvent.title
                          );
                          await performSheetsSync(false, {
                            id: spreadsheetId,
                            url: spreadsheetUrl,
                            enabled: true,
                          });
                        } catch (err) {
                          if (err instanceof DriveAuthExpiredError) {
                            setDriveToken(null);
                            setSheetsError(err.message);
                          } else {
                            setSheetsError(
                              err instanceof Error
                                ? err.message
                                : 'Google Sheets tablosu oluşturulamadı.'
                            );
                          }
                        } finally {
                          setSheetsSyncing(false);
                        }
                      },
                    });
                  }}
                  onToggleAutoSheetsSync={(nextEnabled) => {
                    if (!activeEvent.spreadsheetId) return;
                    void updateEventSheetsSettings(activeEvent.id, {
                      sheetsSyncEnabled: nextEnabled,
                      spreadsheetId: activeEvent.spreadsheetId,
                      spreadsheetUrl: activeEvent.spreadsheetUrl ?? '',
                      lastSheetsSyncAt: activeEvent.lastSheetsSyncAt ?? '',
                    });
                    showToast(
                      nextEnabled
                        ? 'Google Sheets canlı otomatik senkronizasyon açıldı.'
                        : 'Google Sheets otomatik senkronizasyon duraklatıldı.'
                    );
                  }}
                  onRequestManualSheetsSync={() => {
                    setConfirmModal({
                      title: 'Google Sheets Tablosunu Güncelle',
                      description: `Bağlı Google Sheets dosyasındaki Özet, QR Okumaları (${combinedScans.length} kayıt) ve Katılımcılar (${tickets.length} bilet) sekmeleri güncel verilerle yenilenecektir.`,
                      confirmLabel: 'Şimdi Eşitle',
                      variant: 'primary',
                      action: async () => {
                        await performSheetsSync(false);
                      },
                    });
                  }}
                  onToggleAutoBackup={(nextEnabled) => {
                    if (nextEnabled) {
                      setConfirmModal({
                        title: 'Google Drive Otomatik Yedeklemeyi Aç',
                        description:
                          'Onayladığınızda etkinlik biletleri ve yeni QR okuma kayıtları Google Drive hesabınızdaki "KapıQR Yedekleri" klasörüne otomatik olarak yedeklenip güncellenecektir.',
                        confirmLabel: 'Otomatik Yedeklemeyi Aç',
                        variant: 'primary',
                        action: async () => {
                          await updateEventDriveSettings(activeEvent.id, {
                            driveBackupEnabled: true,
                            driveFolderId: activeEvent.driveFolderId,
                            lastDriveBackupAt: activeEvent.lastDriveBackupAt,
                          });
                          await performDriveBackup(false);
                        },
                      });
                    } else {
                      void updateEventDriveSettings(activeEvent.id, {
                        driveBackupEnabled: false,
                        driveFolderId: activeEvent.driveFolderId,
                        lastDriveBackupAt: activeEvent.lastDriveBackupAt,
                      });
                      showToast('Otomatik Drive yedekleme duraklatıldı.');
                    }
                  }}
                  onRequestManualBackup={() => {
                    const hasExisting = driveFiles.length > 0;
                    setConfirmModal({
                      title: hasExisting
                        ? 'Google Drive Yedeğini Güncelle'
                        : "Google Drive'a Yedek Oluştur",
                      description: hasExisting
                        ? `"${driveFiles[0].name}" dosyası güncel ${tickets.length} bilet ve ${combinedScans.length} QR okuma kaydıyla güncellenecektir. Devam etmek istiyor musunuz?`
                        : `Google Drive hesabınızda "KapıQR Yedekleri" klasörüne güncel etkinlik yedeği (${tickets.length} bilet, ${combinedScans.length} okuma) yüklenecektir.`,
                      confirmLabel: hasExisting ? 'Yedeği Güncelle' : 'Yedekle',
                      variant: 'primary',
                      action: async () => {
                        await performDriveBackup(false);
                      },
                    });
                  }}
                  onRequestDeleteDriveFile={(file) => {
                    setConfirmModal({
                      title: 'Google Drive Yedeğini Sil',
                      description: `"${file.name}" dosyasını Google Drive hesabınızdan kalıcı olarak silmek istediğinize emin misiniz? Bu işlem geri alınamaz.`,
                      confirmLabel: "Drive'dan Sil",
                      variant: 'danger',
                      action: async () => {
                        await deleteDriveBackupFile(file.id);
                        setDriveFiles((prev) => prev.filter((f) => f.id !== file.id));
                        showToast(`Drive yedeği silindi: ${file.name}`);
                      },
                    });
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>

      <CreateEventModal
        open={createEventOpen}
        onClose={() => setCreateEventOpen(false)}
        onCreate={async (data: {
          title: string;
          venue: string;
          eventDate: string;
          capacity: number;
          coverKey: EventCoverKey;
        }) => {
          const created = await createEventDoc({
            ownerId: ownerUser.uid,
            ownerEmail: ownerUser.email || '',
            ...data,
          });
          setSelectedEventId(created.id);
          setActiveTab('dashboard');
          showToast(`Etkinlik oluşturuldu: ${created.title}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmModal)}
        title={confirmModal?.title ?? ''}
        description={confirmModal?.description ?? ''}
        confirmLabel={confirmModal?.confirmLabel ?? 'Onayla'}
        variant={confirmModal?.variant ?? 'primary'}
        busy={confirmBusy}
        onConfirm={() => void runConfirmedAction()}
        onCancel={() => {
          if (!confirmBusy) setConfirmModal(null);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <KapıQRApp />
    </ErrorBoundary>
  );
}
