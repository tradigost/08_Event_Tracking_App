import React from 'react';
import type { User } from 'firebase/auth';
import {
  TICKET_CATEGORIES,
  type EventRecord,
  type OfflineQueuedScan,
  type ScanLogRecord,
  type ScanSource,
  type ScannerPermissions,
  type TicketRecord,
} from '../types/event';
import {
  recordScanLogDoc,
  updateTicketCheckInDoc,
} from '../services/firestoreService';
import {
  applyUpdatedTicket,
  evaluateTicketScan,
  mergeScanLogs,
} from '../utils/checkInEngine';
import {
  enqueueOfflineScan,
  loadOfflineQueue,
  removeSyncedFromQueue,
  saveOfflineTicketManifest,
} from '../utils/offlineQueue';

export function useNetworkStatus() {
  const [networkOnline, setNetworkOnline] = React.useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulatedOffline, setSimulatedOffline] = React.useState(false);

  React.useEffect(() => {
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const isOffline = !networkOnline || simulatedOffline;

  return { networkOnline, simulatedOffline, setSimulatedOffline, isOffline };
}

export function useOfflineSync(params: {
  ownerUser: User | null;
  activeEvent: EventRecord | null;
  selectedEventId: string;
  isOffline: boolean;
  tickets: TicketRecord[];
  setTickets: (next: TicketRecord[]) => void;
  setLocalOverlayScans: React.Dispatch<React.SetStateAction<ScanLogRecord[]>>;
  showToast: (msg: string) => void;
}) {
  const {
    ownerUser,
    activeEvent,
    selectedEventId,
    isOffline,
    tickets,
    setTickets,
    setLocalOverlayScans,
    showToast,
  } = params;

  const [pendingOfflineQueue, setPendingOfflineQueue] = React.useState<OfflineQueuedScan[]>([]);
  const [syncingOffline, setSyncingOffline] = React.useState(false);

  // Load offline queue when event changes
  React.useEffect(() => {
    if (selectedEventId) {
      setPendingOfflineQueue(loadOfflineQueue(selectedEventId));
    } else {
      setPendingOfflineQueue([]);
    }
  }, [selectedEventId]);

  const ownerScannerProfile: ScannerPermissions = React.useMemo(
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

  const flushOwnerOfflineQueue = React.useCallback(async () => {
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

  // Auto-flush when online
  React.useEffect(() => {
    if (!isOffline && pendingOfflineQueue.length > 0) {
      void flushOwnerOfflineQueue();
    }
  }, [isOffline, pendingOfflineQueue.length, flushOwnerOfflineQueue]);

  const handleOwnerQrDetect = React.useCallback(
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

  return {
    pendingOfflineQueue,
    syncingOffline,
    ownerScannerProfile,
    flushOwnerOfflineQueue,
    handleOwnerQrDetect,
  };
}
