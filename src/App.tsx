import React, { useCallback, useEffect, useMemo, useRef, useState, Suspense, lazy } from 'react';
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
  batchCreateImportedTickets,
  batchCreateStarterTickets,
  createEventDoc,
  createScannerDoc,
  createTicketDoc,
  deleteScannerDoc,
  deleteTicketDoc,
  resetEventCheckInCountersDoc,
  updateEventDriveSettings,
  updateEventRegistrationSettings,
  updateEventSheetsSettings,
  updateScannerPermissionsDoc,
  updateTicketStatusDoc,
} from './services/firestoreService';
import {
  DriveAuthExpiredError,
  deleteDriveBackupFile,
} from './services/driveBackupService';
import { createEventSpreadsheet } from './services/sheetsSyncService';
import {
  hashScannerPasscodeOnServer,
  loginWithScannerCode,
  resetEventScansOnServer,
} from './services/stationApi';
import { saveOfflineMasterQrState } from './utils/offlineQueue';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmDialog } from './components/ConfirmDialog';
import { SignedOutPortal } from './components/SignedOutPortal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ThemeToggle } from './components/ThemeToggle';
import { useOwnerAuth } from './hooks/useOwnerAuth';
import { useEventWorkspace } from './hooks/useEventWorkspace';
import { useNetworkStatus, useOfflineSync } from './hooks/useOfflineSync';
import { useWorkspaceBackup } from './hooks/useWorkspaceBackup';

// Lazy load heavy components
const OwnerDashboardView = lazy(() => import('./components/OwnerDashboardView').then((m) => ({ default: m.OwnerDashboardView })));
const ContinuousQrScanner = lazy(() => import('./components/ContinuousQrScanner').then((m) => ({ default: m.ContinuousQrScanner })));
const TicketsManagerView = lazy(() => import('./components/TicketsManagerView').then((m) => ({ default: m.TicketsManagerView })));
const ScannersPermissionsView = lazy(() => import('./components/ScannersPermissionsView').then((m) => ({ default: m.ScannersPermissionsView })));
const ReportsAndDriveView = lazy(() => import('./components/ReportsAndDriveView').then((m) => ({ default: m.ReportsAndDriveView })));
const ScannerTerminalWorkspace = lazy(() => import('./components/ScannerTerminalWorkspace').then((m) => ({ default: m.ScannerTerminalWorkspace })));
const CreateEventModal = lazy(() => import('./components/CreateEventModal').then((m) => ({ default: m.CreateEventModal })));
const GuestRegistrationView = lazy(() => import('./components/GuestRegistrationView').then((m) => ({ default: m.GuestRegistrationView })));
const MsFormsQrView = lazy(() => import('./components/MsFormsQrView').then((m) => ({ default: m.MsFormsQrView })));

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

function getMsFormsRouteFromUrl(): {
  eventId: string | null;
  step: 'form' | 'generate';
} {
  if (typeof window === 'undefined') {
    return { eventId: null, step: 'generate' };
  }
  const params = new URLSearchParams(window.location.search);
  const rawEventId = params.get('forms-qr')?.trim() ?? '';
  const rawStep = params.get('step')?.trim().toLowerCase() ?? '';
  return {
    eventId: rawEventId.length > 0 ? rawEventId : null,
    step: rawStep === 'form' ? 'form' : 'generate',
  };
}

function KapıQRApp() {
  // Public Guest Self-Registration Route (?register=<eventId>)
  const [registerEventId, setRegisterEventId] = useState<string | null>(() =>
    getRegisterEventIdFromUrl()
  );

  // Public MS Forms 1-Click QR Route (?forms-qr=<eventId>[&step=form])
  const [msFormsRoute, setMsFormsRoute] = useState<{
    eventId: string | null;
    step: 'form' | 'generate';
  }>(() => getMsFormsRouteFromUrl());

  useEffect(() => {
    const onPopState = () => {
      setRegisterEventId(getRegisterEventIdFromUrl());
      setMsFormsRoute(getMsFormsRouteFromUrl());
    };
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

  const exitMsFormsQr = () => {
    setMsFormsRoute({ eventId: null, step: 'generate' });
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('forms-qr');
      url.searchParams.delete('step');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  };

  // Code-Only Scanner Session (no email required)
  const [scannerSession, setScannerSession] = useState<{
    session: ScannerSession;
    tickets: TicketRecord[];
    scans: ScanLogRecord[];
  } | null>(null);

  // Owner Workspace UI State
  const [activeTab, setActiveTab] = useState<OwnerTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [createEventOpen, setCreateEventOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Confirmation modal for destructive / Workspace write actions
  const [confirmModal, setConfirmModal] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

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
    activeMasterQr,
    setOptimisticMasterQr,
    saveMasterQr,
    clearMasterQr,
    saveTicketingSettings,
    tickets,
    setTickets,
    scanners,
    setLocalOverlayScans,
    combinedScans,
    analytics,
    resetWorkspace,
    hasMoreTickets,
    loadMoreTickets,
  } = useEventWorkspace({ ownerUser, isOffline, showToast });
  resetWorkspaceRef.current = resetWorkspace;

  const {
    pendingOfflineQueue,
    syncingOffline,
    ownerScannerProfile,
    flushOwnerOfflineQueue,
    handleOwnerQrDetect,
    clearPendingQueue,
  } = useOfflineSync({
    ownerUser,
    activeEvent,
    selectedEventId,
    isOffline,
    tickets,
    setTickets,
    setLocalOverlayScans,
    activeMasterQr,
    onMasterQrScanApplied: setOptimisticMasterQr,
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
    setSheetsSyncing,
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

  const handleScannerSignIn = async (accessCode: string, passcode: string) => {
    const result = await loginWithScannerCode({ accessCode, passcode });
    setScannerSession(result);
  };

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

  // Public MS Forms 1-Click QR Route (?forms-qr=<eventId>) — no login required!
  if (msFormsRoute.eventId) {
    return (
      <Suspense fallback={<div className="py-16 text-center text-sm font-medium text-slate-500">Yükleniyor...</div>}>
        <MsFormsQrView
          eventId={msFormsRoute.eventId}
          initialStep={msFormsRoute.step}
          onExitToHome={exitMsFormsQr}
        />
      </Suspense>
    );
  }

  // Public Guest Self-Registration Route (?register=<eventId>) — no login required!
  if (registerEventId) {
    return (
      <Suspense fallback={<div className="py-16 text-center text-sm font-medium text-slate-500">Yükleniyor...</div>}>
        <GuestRegistrationView
          eventId={registerEventId}
          onExitToHome={exitGuestRegistration}
        />
      </Suspense>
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
            <ThemeToggle variant="light" compact />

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
                <Suspense fallback={<div className="py-16 text-center text-sm font-medium text-slate-500">Yükleniyor...</div>}>
                  <OwnerDashboardView
                    event={activeEvent}
                    analytics={analytics}
                    masterQr={activeMasterQr}
                    scans={combinedScans}
                    scanners={scanners}
                    pendingOfflineCount={pendingOfflineQueue.length}
                    onOpenScanner={() => setActiveTab('scanner')}
                    onOpenReports={() => setActiveTab('reports')}
                    onOpenTickets={() => setActiveTab('tickets')}
                    onRequestResetScans={() => {
                      setConfirmModal({
                        title: 'Tüm Okuma Sayaçlarını Sıfırla',
                        description:
                          'Deneme okumaları ve tüm giriş geçmişi silinecek; iptal edilmemiş biletler yeniden "Bekliyor" durumuna alınacak ve Master QR ile görevli sayaçları 0 olarak sıfırlanacaktır. Bilet kodları ve Master QR tanımı korunur.',
                        confirmLabel: 'Sayaçları Sıfırla',
                        variant: 'danger',
                        action: async () => {
                          const targetEventId = activeEvent.id;
                          const hadMasterQr = Boolean(activeMasterQr);

                          clearPendingQueue(targetEventId);
                          setLocalOverlayScans([]);

                          if (activeMasterQr) {
                            const resetMaster = {
                              ...activeMasterQr,
                              scanCount: 0,
                              lastScannedAtIso: '',
                              lastScannerName: '',
                            };
                            setOptimisticMasterQr(targetEventId, resetMaster);
                            saveOfflineMasterQrState(targetEventId, resetMaster);
                          }

                          if (!isOffline) {
                            try {
                              await resetEventScansOnServer(targetEventId);
                            } catch (err) {
                              console.warn('reset-scans server sync skipped:', err);
                            }
                          }

                          await resetEventCheckInCountersDoc(targetEventId, {
                            hasMasterQr: hadMasterQr,
                          });
                          showToast('Tüm deneme okumaları ve giriş sayaçları sıfırlandı.');
                        },
                      });
                    }}
                  />
                </Suspense>
              )}

              {activeTab === 'tickets' && (
                <Suspense fallback={<div className="py-16 text-center text-sm font-medium text-slate-500">Yükleniyor...</div>}>
                  <TicketsManagerView
                    event={activeEvent}
                    tickets={tickets}
                    masterQr={activeMasterQr}
                    onSaveMasterQr={saveMasterQr}
                    onClearMasterQr={clearMasterQr}
                    onUpdateTicketingSettings={saveTicketingSettings}
                    onRequestConfirm={(req) => setConfirmModal(req)}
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
                    hasMoreTickets={hasMoreTickets}
                    onLoadMoreTickets={loadMoreTickets}
                  />
                </Suspense>
              )}

              {activeTab === 'scanners' && (
                <Suspense fallback={<div className="py-16 text-center text-sm font-medium text-slate-500">Yükleniyor...</div>}>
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
                </Suspense>
              )}

              {activeTab === 'reports' && (
                <Suspense fallback={<div className="py-16 text-center text-sm font-medium text-slate-500">Yükleniyor...</div>}>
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
                </Suspense>
              )}
            </>
          )}
        </main>
      </div>

      <Suspense fallback={<div className="py-16 text-center text-sm font-medium text-slate-500">Yükleniyor...</div>}>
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
      </Suspense>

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
