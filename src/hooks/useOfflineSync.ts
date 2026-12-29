import React from 'react';
import type { User } from 'firebase/auth';
import {
  TICKET_CATEGORIES,
  type EventRecord,
  type MasterQrState,
  type OfflineQueuedScan,
  type ScanLogRecord,
  type ScanSource,
  type ScannerPermissions,
  type TicketRecord,
} from '../types/event';
import {
  incrementMasterQrScanCountDoc,
  recordScanLogDoc,
  updateTicketCheckInDoc,
} from '../services/firestoreService';
import {
  applyUpdatedTicket,
  evaluateTicketScan,
  mergeScanLogs,
} from '../utils/checkInEngine';
import { getEffectiveMasterQr } from '../utils/ticketingMethods';
import {
  enqueueOfflineScan,
  loadOfflineQueue,
  removeSyncedFromQueue,
  saveOfflineMasterQrState,
  saveOfflineQueue,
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
  activeMasterQr: MasterQrState | null;
  onMasterQrScanApplied: (eventId: string, updated: MasterQrState) => void;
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
    activeMasterQr,
    onMasterQrScanApplied,
    showToast,
  } = params;

  const [pendingOfflineQueue, setPendingOfflineQueue] = React.useState<OfflineQueuedScan[]>([]);
  const [syncingOffline, setSyncingOffline] = React.useState(false);
  const flushingRef = React.useRef(false);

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
    if (!ownerUser || !activeEvent || isOffline || flushingRef.current) return;
    const queued = loadOfflineQueue(activeEvent.id);
    if (queued.length === 0) return;

    flushingRef.current = true;
    setSyncingOffline(true);
    let syncedCount = 0;

    try {
      const currentMaster = getEffectiveMasterQr(activeEvent);

      for (const item of queued) {
        await recordScanLogDoc(item.scan);

        if (item.isMasterQr === true) {
          const matchesActiveMaster =
            currentMaster !== null &&
            item.scan.result === 'approved' &&
            item.masterQrCode === currentMaster.code &&
            (!item.masterQrUpdatedAt ||
              item.masterQrUpdatedAt === currentMaster.updatedAtIso);

          if (matchesActiveMaster) {
            await incrementMasterQrScanCountDoc(activeEvent.id, {
              scannedAtIso: item.scan.scannedAtIso,
              scannerName: item.scan.scannerName,
            });
          }
        } else if (
          item.ticketId &&
          (item.scan.result === 'approved' || item.scan.result === 'reentry')
        ) {
          await updateTicketCheckInDoc(activeEvent.id, item.ticketId, {
            status: 'checked_in',
            checkInCount: item.newCheckInCount,
            lastCheckedInAt: item.scan.scannedAtIso,
            lastScannerName: item.scan.scannerName,
          });
        }

        const remaining = removeSyncedFromQueue(activeEvent.id, [item.scan.id]);
        setPendingOfflineQueue(remaining);
        syncedCount += 1;
      }

      setLocalOverlayScans([]);
      if (syncedCount > 0) {
        showToast(`${syncedCount} çevrimdışı QR okuması buluta senkronize edildi.`);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Çevrimdışı senkronizasyon başarısız.'
      );
    } finally {
      flushingRef.current = false;
      setSyncingOffline(false);
    }
  }, [ownerUser, activeEvent, isOffline, setLocalOverlayScans, showToast]);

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
        masterQr: activeMasterQr,
      });

      const nextTickets = applyUpdatedTicket(tickets, outcome.updatedTicket);
      setTickets(nextTickets);
      saveOfflineTicketManifest(activeEvent.id, nextTickets);
      setLocalOverlayScans((prev) => mergeScanLogs(prev, [outcome.scanLog]));

      if (outcome.isMasterQr && outcome.updatedMasterQr) {
        onMasterQrScanApplied(activeEvent.id, outcome.updatedMasterQr);
        saveOfflineMasterQrState(activeEvent.id, outcome.updatedMasterQr);
      }

      const queueBase: OfflineQueuedScan = {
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

      if (isOffline) {
        const queued = enqueueOfflineScan(activeEvent.id, queueBase);
        setPendingOfflineQueue(queued);
      } else {
        void (async () => {
          let logSaved = false;
          try {
            await recordScanLogDoc(outcome.scanLog);
            logSaved = true;

            if (outcome.isMasterQr && outcome.updatedMasterQr) {
              await incrementMasterQrScanCountDoc(activeEvent.id, {
                scannedAtIso: outcome.scanLog.scannedAtIso,
                scannerName: outcome.scanLog.scannerName,
              });
            } else if (outcome.updatedTicket) {
              await updateTicketCheckInDoc(activeEvent.id, outcome.updatedTicket.id, {
                status: outcome.updatedTicket.status,
                checkInCount: outcome.updatedTicket.checkInCount,
                lastCheckedInAt: outcome.updatedTicket.lastCheckedInAt,
                lastScannerName: outcome.updatedTicket.lastScannerName,
              });
            }
          } catch {
            // If logSaved is true and increment/ticket update failed, enqueueing still preserves recovery;
            // recordScanLogDoc is idempotent by scan.id.
            const queued = enqueueOfflineScan(activeEvent.id, {
              ...queueBase,
              scan: { ...outcome.scanLog, offlineSynced: !logSaved },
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
    [
      activeEvent,
      ownerUser,
      tickets,
      setTickets,
      setLocalOverlayScans,
      ownerScannerProfile,
      isOffline,
      activeMasterQr,
      onMasterQrScanApplied,
    ]
  );

  const clearPendingQueue = React.useCallback((eventId: string) => {
    saveOfflineQueue(eventId, []);
    setPendingOfflineQueue([]);
  }, []);

  return {
    pendingOfflineQueue,
    syncingOffline,
    ownerScannerProfile,
    flushOwnerOfflineQueue,
    handleOwnerQrDetect,
    clearPendingQueue,
  };
}
