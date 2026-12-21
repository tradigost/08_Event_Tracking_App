import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import type {
  EventRecord,
  ScanLogRecord,
  ScannerCredential,
  TicketRecord,
} from '../types/event';
import {
  recordScanLogDoc,
  subscribeEventScanners,
  subscribeEventScans,
  subscribeEventTickets,
  subscribeOwnerEvents,
  updateTicketCheckInDoc,
  upsertGuestTicketDoc,
} from '../services/firestoreService';
import {
  acknowledgeRemoteUpdates,
  fetchPendingRemoteUpdates,
  syncEventStationToServer,
} from '../services/stationApi';
import { buildDashboardAnalytics, mergeScanLogs } from '../utils/checkInEngine';
import { saveOfflineTicketManifest } from '../utils/offlineQueue';
import {
  DEFAULT_TICKET_FETCH_LIMIT,
  TICKET_FETCH_STEP,
  clampTicketFetchLimit,
  hasMoreTicketsToLoad,
} from '../utils/ticketPagination';

export function useEventWorkspace(params: {
  ownerUser: User | null;
  isOffline: boolean;
  showToast: (msg: string) => void;
}) {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [ticketFetchLimit, setTicketFetchLimit] = useState(DEFAULT_TICKET_FETCH_LIMIT);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [scanners, setScanners] = useState<ScannerCredential[]>([]);
  const [scans, setScans] = useState<ScanLogRecord[]>([]);
  const [localOverlayScans, setLocalOverlayScans] = useState<ScanLogRecord[]>([]);

  const resetWorkspace = useCallback(() => {
    setEvents([]);
    setEventsLoaded(false);
    setSelectedEventId('');
    setTicketFetchLimit(DEFAULT_TICKET_FETCH_LIMIT);
    setTickets([]);
    setScanners([]);
    setScans([]);
    setLocalOverlayScans([]);
  }, []);

  const ownerUid = params.ownerUser?.uid;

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
      (err) => params.showToast(`Etkinlikler yüklenemedi: ${err.message.slice(0, 80)}`)
    );
    return unsub;
  }, [ownerUid, params.showToast]);

  const activeEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  useEffect(() => {
    if (!ownerUid || !selectedEventId) {
      setTickets([]);
      setScanners([]);
      setScans([]);
      return;
    }

    const unsubTickets = subscribeEventTickets(ownerUid, selectedEventId, (list) => {
      setTickets(list);
      saveOfflineTicketManifest(selectedEventId, list);
    }, undefined, ticketFetchLimit);
    const unsubScanners = subscribeEventScanners(ownerUid, selectedEventId, setScanners);
    const unsubScans = subscribeEventScans(ownerUid, selectedEventId, setScans);

    return () => {
      unsubTickets();
      unsubScanners();
      unsubScans();
    };
  }, [ownerUid, selectedEventId, ticketFetchLimit]);

  const combinedScans = useMemo(
    () => mergeScanLogs(scans, localOverlayScans),
    [scans, localOverlayScans]
  );

  const analytics = useMemo(
    () => buildDashboardAnalytics(tickets, combinedScans),
    [tickets, combinedScans]
  );

  const hasMoreTickets = hasMoreTicketsToLoad(tickets.length, ticketFetchLimit);

  const loadMoreTickets = useCallback(() => {
    setTicketFetchLimit((prev) => clampTicketFetchLimit(prev + TICKET_FETCH_STEP));
  }, []);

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
            params.showToast(
              `${ackGuestIds.length} yeni misafir kaydı ve ${ackScanIds.length} görevli okuması eklendi.`
            );
          } else if (ackGuestIds.length > 0) {
            params.showToast(`${ackGuestIds.length} yeni misafir kendi QR biletini oluşturdu.`);
          } else {
            params.showToast(`${ackScanIds.length} görevli QR okuması canlı panele aktarıldı.`);
          }
        }
      }
    },
    [tickets, params.showToast]
  );

  useEffect(() => {
    if (!params.ownerUser || !activeEvent || params.isOffline) return;
    const uid = params.ownerUser.uid;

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
          uid,
          pendingRemoteScans,
          pendingGuestTickets,
          false
        );
      } catch {
        // Silent retry on next state update
      }
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [
    activeEvent,
    tickets,
    scanners,
    combinedScans,
    params.isOffline,
    ingestRemoteUpdates,
  ]);

  useEffect(() => {
    if (!params.ownerUser || !activeEvent || params.isOffline) return;
    const uid = params.ownerUser.uid;

    const interval = window.setInterval(async () => {
      try {
        const { pendingRemoteScans, pendingGuestTickets } = await fetchPendingRemoteUpdates(
          activeEvent.id
        );
        if (pendingRemoteScans.length === 0 && pendingGuestTickets.length === 0) return;
        await ingestRemoteUpdates(
          activeEvent.id,
          uid,
          pendingRemoteScans,
          pendingGuestTickets,
          true
        );
      } catch {
        // Ignore transient network hiccups
      }
    }, 8000);

    return () => window.clearInterval(interval);
  }, [
    activeEvent,
    params.isOffline,
    ingestRemoteUpdates,
  ]);

  return {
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
    ticketFetchLimit,
    hasMoreTickets,
    loadMoreTickets,
  };
}
