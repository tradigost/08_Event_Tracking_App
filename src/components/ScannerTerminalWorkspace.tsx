import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Gauge,
  LogOut,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { buildOperationalAlerts, type OperationalAlertSeverity } from '../utils/operationalAlerts';

const TERMINAL_ALERT_STYLES: Record<OperationalAlertSeverity, string> = {
  critical: 'bg-rose-50 border-rose-200 text-rose-700',
  warning: 'bg-amber-50 border-amber-200 text-amber-800',
  info: 'bg-blue-50 border-blue-200 text-blue-900',
};
import {
  type MasterQrState,
  type OfflineQueuedScan,
  type ScanLogRecord,
  type ScanSource,
  type ScannerSession,
  type TicketRecord,
} from '../types/event';
import {
  applyUpdatedTicket,
  buildDashboardAnalytics,
  evaluateTicketScan,
  mergeScanLogs,
} from '../utils/checkInEngine';
import {
  enqueueOfflineScan,
  loadOfflineMasterQrState,
  loadOfflineQueue,
  loadOfflineTicketManifest,
  removeSyncedFromQueue,
  saveOfflineMasterQrState,
  saveOfflineTicketManifest,
} from '../utils/offlineQueue';
import {
  refreshScannerManifest,
  syncScannerOfflineScans,
} from '../services/stationApi';
import { cameraManager } from '../services/cameraManager';
import { ContinuousQrScanner } from './ContinuousQrScanner';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeToggle } from './ThemeToggle';

interface ScannerTerminalWorkspaceProps {
  session: ScannerSession;
  initialTickets: TicketRecord[];
  initialScans: ScanLogRecord[];
  onSignOut: () => void;
}

export const ScannerTerminalWorkspace: React.FC<ScannerTerminalWorkspaceProps> = ({
  session,
  initialTickets,
  initialScans,
  onSignOut,
}) => {
  const [scanner, setScanner] = useState(session.scanner);
  const [tickets, setTickets] = useState<TicketRecord[]>(() => {
    if (initialTickets.length > 0) {
      saveOfflineTicketManifest(session.eventId, initialTickets);
      return initialTickets;
    }
    return loadOfflineTicketManifest(session.eventId);
  });
  const [masterQr, setMasterQr] = useState<MasterQrState | null>(() => {
    const initial =
      session.masterQr !== undefined
        ? session.masterQr
        : loadOfflineMasterQrState(session.eventId);
    if (session.masterQr !== undefined) {
      saveOfflineMasterQrState(session.eventId, initial);
    }
    return initial;
  });
  const [scans, setScans] = useState<ScanLogRecord[]>(initialScans);
  const [pendingQueue, setPendingQueue] = useState<OfflineQueuedScan[]>(() =>
    loadOfflineQueue(session.eventId)
  );
  const [networkOnline, setNetworkOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const flushingRef = useRef(false);

  const isOffline = !networkOnline || simulatedOffline;

  useEffect(() => {
    const handleOnline = () => setNetworkOnline(true);
    const handleOffline = () => setNetworkOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const flushQueueNow = useCallback(async () => {
    const queued = loadOfflineQueue(session.eventId);
    if (queued.length === 0 || isOffline || flushingRef.current) return;

    flushingRef.current = true;
    setSyncing(true);
    try {
      const res = await syncScannerOfflineScans(session.token, queued);
      const remaining = removeSyncedFromQueue(session.eventId, res.syncedIds);
      setPendingQueue(remaining);
      if (res.tickets.length > 0) {
        setTickets(res.tickets);
        saveOfflineTicketManifest(session.eventId, res.tickets);
      }
      if (remaining.length === 0) {
        setMasterQr(res.masterQr);
        saveOfflineMasterQrState(session.eventId, res.masterQr);
      }
      setScans((prev) => mergeScanLogs(prev, res.scans));
      setSyncMessage(`${res.syncedIds.length} okuma sunucu ile eşitlendi.`);
      setTimeout(() => setSyncMessage(null), 3500);
    } catch (err) {
      setSyncMessage(
        err instanceof Error ? err.message : 'Senkronizasyon beklemede.'
      );
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }
  }, [session.eventId, session.token, isOffline]);

  // Auto-flush offline queue whenever internet returns
  useEffect(() => {
    if (!isOffline && pendingQueue.length > 0) {
      void flushQueueNow();
    }
  }, [isOffline, pendingQueue.length, flushQueueNow]);

  // Periodically refresh manifest when online to pick up revoked permissions or new tickets
  useEffect(() => {
    if (isOffline) return;
    const timer = window.setInterval(async () => {
      try {
        const refreshed = await refreshScannerManifest(session.token);
        setScanner(refreshed.scanner);
        if (loadOfflineQueue(session.eventId).length === 0) {
          setTickets(refreshed.tickets);
          saveOfflineTicketManifest(session.eventId, refreshed.tickets);
          setMasterQr(refreshed.masterQr);
          saveOfflineMasterQrState(session.eventId, refreshed.masterQr);
        }
        setScans((prev) => mergeScanLogs(prev, refreshed.scans));
      } catch (err) {
        if (err instanceof Error && err.message.includes('devre dışı')) {
          setSyncMessage(err.message);
        }
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [isOffline, session.eventId, session.token]);

  const handleDetectPayload = useCallback(
    (rawPayload: string, source: ScanSource) => {
      const outcome = evaluateTicketScan({
        rawPayload,
        tickets,
        scanner,
        eventId: session.eventId,
        ownerId: session.ownerId,
        source,
        isOffline,
        masterQr,
      });

      const nextTickets = applyUpdatedTicket(tickets, outcome.updatedTicket);
      setTickets(nextTickets);
      saveOfflineTicketManifest(session.eventId, nextTickets);
      setScans((prev) => mergeScanLogs(prev, [outcome.scanLog]));

      if (outcome.isMasterQr && outcome.updatedMasterQr) {
        setMasterQr(outcome.updatedMasterQr);
        saveOfflineMasterQrState(session.eventId, outcome.updatedMasterQr);
      }

      const queueItem: OfflineQueuedScan = {
        scan: outcome.scanLog,
        ticketId: outcome.updatedTicket?.id ?? null,
        newCheckInCount: outcome.updatedTicket?.checkInCount ?? 0,
        queuedAtIso: new Date().toISOString(),
        ...(outcome.isMasterQr && outcome.updatedMasterQr
          ? {
              isMasterQr: true,
              masterQrCode: outcome.updatedMasterQr.code,
              masterQrUpdatedAt: outcome.updatedMasterQr.updatedAtIso,
            }
          : {}),
      };
      const updatedQueue = enqueueOfflineScan(session.eventId, queueItem);
      setPendingQueue(updatedQueue);

      if (!isOffline) {
        void flushQueueNow();
      }

      return {
        result: outcome.result,
        reason: outcome.reason,
        holderName: outcome.scanLog.holderName,
        ticketCode: outcome.scanLog.ticketCode,
        category: outcome.scanLog.category,
      };
    },
    [tickets, scanner, session.eventId, session.ownerId, isOffline, masterQr, flushQueueNow]
  );

  const analytics = useMemo(
    () => buildDashboardAnalytics(tickets, scans, undefined, masterQr),
    [tickets, scans, masterQr]
  );

  const operationalAlerts = useMemo(
    () =>
      buildOperationalAlerts({
        occupancyPercent: analytics.occupancyPercent,
        checkedInTickets: analytics.checkedInTickets,
        totalTickets: analytics.totalTickets,
        pendingOfflineCount: pendingQueue.length,
        isOffline,
        lastHourScans: analytics.lastHourScans,
        includeCapacityAlerts: scanner.canViewLiveStats,
      }),
    [analytics, pendingQueue.length, isOffline, scanner.canViewLiveStats]
  );

  const handleLogout = () => {
    cameraManager.release();
    onSignOut();
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Compact Single-Row Scanner Top Bar */}
      <header className="bg-slate-950 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-5 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span className="text-base font-extrabold tracking-tight whitespace-nowrap">
                KapıQR
              </span>
              <span className="text-slate-600" aria-hidden="true">
                /
              </span>
              <span className="text-sm font-semibold text-slate-200 truncate">
                {session.eventTitle}
              </span>
            </div>
            <p className="text-xs text-slate-400 truncate">
              {scanner.label} · {scanner.gateName} · Kod: {scanner.accessCode}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="dark" compact />
            <ThemeToggle variant="dark" compact />
            <button
              type="button"
              onClick={() => setSimulatedOffline((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                isOffline
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              {isOffline ? 'Çevrimdışı Mod' : 'Çevrimiçi'}
            </button>

            {pendingQueue.length > 0 && !isOffline && (
              <button
                type="button"
                onClick={() => void flushQueueNow()}
                disabled={syncing}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Eşitle ({pendingQueue.length})
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Çıkış
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-5 py-6 space-y-6 flex-1">
        {syncMessage && (
          <div
            role="status"
            className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-2.5 text-xs font-semibold text-blue-900"
          >
            {syncMessage}
          </div>
        )}

        {operationalAlerts.length > 0 && (
          <section className="space-y-2" aria-label="Canlı saha uyarıları">
            {operationalAlerts.map((alert) => (
              <div
                key={alert.id}
                role="status"
                className={`rounded-xl border px-4 py-2.5 flex items-start gap-2.5 text-xs ${TERMINAL_ALERT_STYLES[alert.severity]}`}
              >
                {alert.severity === 'info' ? (
                  <Gauge className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-bold leading-snug">{alert.title}</p>
                  <p className="opacity-90 mt-0.5">{alert.detail}</p>
                </div>
              </div>
            ))}
          </section>
        )}

        {scanner.canViewLiveStats && (
          <section
            className={`grid grid-cols-2 gap-3 ${
              masterQr ? 'sm:grid-cols-5' : 'sm:grid-cols-4'
            }`}
          >
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
              <p className="text-xs text-slate-500">Toplam Giriş</p>
              <p className="text-xl font-extrabold font-mono tabular-nums text-slate-950 mt-0.5">
                {analytics.checkedInTickets}/{analytics.totalTickets}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
              <p className="text-xs text-slate-500">Doluluk</p>
              <p className="text-xl font-extrabold font-mono tabular-nums text-blue-600 mt-0.5">
                %{analytics.occupancyPercent}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
              <p className="text-xs text-slate-500">Reddedilen</p>
              <p className="text-xl font-extrabold font-mono tabular-nums text-rose-600 mt-0.5">
                {analytics.rejectedScans}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
              <p className="text-xs text-slate-500">Bekleyen Senkron</p>
              <p className="text-xl font-extrabold font-mono tabular-nums text-amber-600 mt-0.5">
                {pendingQueue.length}
              </p>
            </div>
            {masterQr && (
              <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 col-span-2 sm:col-span-1">
                <p className="text-xs text-slate-500">Master QR Okutma</p>
                <p className="text-xl font-extrabold font-mono tabular-nums text-blue-600 mt-0.5">
                  {analytics.masterQrScanCount}
                </p>
              </div>
            )}
          </section>
        )}

        <ContinuousQrScanner
          isVisible={true}
          scanner={scanner}
          recentScans={scans}
          isOffline={isOffline}
          pendingOfflineCount={pendingQueue.length}
          onDetectPayload={handleDetectPayload}
        />
      </main>
    </div>
  );
};
