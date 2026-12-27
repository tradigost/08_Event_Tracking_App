import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BLUEPRINT_LIMITS,
  type EventRecord,
  type EventTicketingConfig,
  type MasterQrSourceType,
  type MasterQrState,
  type ScanLogRecord,
  type ScannerCredential,
  type TicketRecord,
} from '../types/event';
import {
  clearEventMasterQrDoc,
  incrementMasterQrScanCountDoc,
  recordScanLogDoc,
  subscribeEventScanners,
  subscribeEventScans,
  subscribeEventTickets,
  subscribeOwnerEvents,
  updateEventMasterQrDoc,
  updateEventMsFormsStatsDoc,
  updateEventTicketingSettingsDoc,
  updateTicketCheckInDoc,
  upsertGuestTicketDoc,
} from '../services/firestoreService';
import {
  acknowledgeRemoteUpdates,
  fetchPendingRemoteUpdates,
  syncEventStationToServer,
} from '../services/stationApi';
import { buildDashboardAnalytics, mergeScanLogs } from '../utils/checkInEngine';
import {
  matchesMasterQr,
  normalizeMasterQrCode,
} from '../utils/masterQr';
import {
  loadOfflineMasterQrState,
  loadOfflineQueue,
  saveOfflineMasterQrState,
  saveOfflineTicketManifest,
} from '../utils/offlineQueue';
import {
  DEFAULT_TICKET_FETCH_LIMIT,
  TICKET_FETCH_STEP,
  clampTicketFetchLimit,
  hasMoreTicketsToLoad,
} from '../utils/ticketPagination';
import {
  getEffectiveMasterQr,
} from '../utils/ticketingMethods';

const MAX_PROCESSED_REMOTE_IDS = 2000;
const TICKETING_CFG_STORAGE_PREFIX = 'kapiqr_ticketing_cfg_v1_';

function loadLocalTicketingConfig(eventId: string): Partial<EventTicketingConfig> | null {
  if (typeof window === 'undefined' || !eventId) return null;
  try {
    const raw = window.localStorage.getItem(`${TICKETING_CFG_STORAGE_PREFIX}${eventId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EventTicketingConfig>;
    if (!parsed || typeof parsed !== 'object') return null;
    const result: Partial<EventTicketingConfig> = {};
    if (typeof parsed.msFormsQrEnabled === 'boolean') {
      result.msFormsQrEnabled = parsed.msFormsQrEnabled;
    }
    if (typeof parsed.masterQrEnabled === 'boolean') {
      result.masterQrEnabled = parsed.masterQrEnabled;
    }
    if (typeof parsed.bulkImportEnabled === 'boolean') {
      result.bulkImportEnabled = parsed.bulkImportEnabled;
    }
    if (typeof parsed.msFormsUrl === 'string') {
      result.msFormsUrl = parsed.msFormsUrl.slice(0, BLUEPRINT_LIMITS.MS_FORMS_URL_MAX);
    }
    if (
      typeof parsed.msFormsQrLimit === 'number' &&
      Number.isFinite(parsed.msFormsQrLimit) &&
      parsed.msFormsQrLimit >= BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MIN
    ) {
      result.msFormsQrLimit = Math.min(
        BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MAX,
        Math.floor(parsed.msFormsQrLimit)
      );
    }
    if (
      typeof parsed.msFormsQrGeneratedCount === 'number' &&
      Number.isFinite(parsed.msFormsQrGeneratedCount)
    ) {
      result.msFormsQrGeneratedCount = Math.max(0, Math.floor(parsed.msFormsQrGeneratedCount));
    }
    return result;
  } catch {
    return null;
  }
}

function saveLocalTicketingConfig(
  eventId: string,
  cfg: Partial<EventTicketingConfig>
): void {
  if (typeof window === 'undefined' || !eventId) return;
  try {
    window.localStorage.setItem(
      `${TICKETING_CFG_STORAGE_PREFIX}${eventId}`,
      JSON.stringify(cfg)
    );
  } catch {
    // Ignore localStorage quota errors
  }
}

function mergeTicketingCfg(
  prev: Partial<EventTicketingConfig> | undefined,
  next: Partial<EventTicketingConfig>
): Partial<EventTicketingConfig> {
  const prevCount =
    typeof prev?.msFormsQrGeneratedCount === 'number' &&
    Number.isFinite(prev.msFormsQrGeneratedCount)
      ? Math.max(0, Math.floor(prev.msFormsQrGeneratedCount))
      : undefined;
  const nextCount =
    typeof next.msFormsQrGeneratedCount === 'number' &&
    Number.isFinite(next.msFormsQrGeneratedCount)
      ? Math.max(0, Math.floor(next.msFormsQrGeneratedCount))
      : undefined;

  const mergedCount =
    prevCount !== undefined && nextCount !== undefined
      ? Math.max(prevCount, nextCount)
      : nextCount ?? prevCount;

  return {
    ...(prev ?? {}),
    ...next,
    ...(mergedCount !== undefined ? { msFormsQrGeneratedCount: mergedCount } : {}),
  };
}

function areTicketingConfigsEqual(
  a: Partial<EventTicketingConfig> | undefined,
  b: Partial<EventTicketingConfig> | undefined
): boolean {
  return (
    a?.msFormsQrEnabled === b?.msFormsQrEnabled &&
    a?.masterQrEnabled === b?.masterQrEnabled &&
    a?.bulkImportEnabled === b?.bulkImportEnabled &&
    a?.msFormsUrl === b?.msFormsUrl &&
    a?.msFormsQrLimit === b?.msFormsQrLimit &&
    a?.msFormsQrGeneratedCount === b?.msFormsQrGeneratedCount
  );
}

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
  const [optimisticMasterQrByEvent, setOptimisticMasterQrByEvent] = useState<
    Record<string, MasterQrState | null>
  >({});
  const [localTicketingByEvent, setLocalTicketingByEvent] = useState<
    Record<string, Partial<EventTicketingConfig>>
  >({});

  const ingestingRef = useRef(false);
  const processedRemoteScanIdsRef = useRef<Set<string>>(new Set());

  const resetWorkspace = useCallback(() => {
    setEvents([]);
    setEventsLoaded(false);
    setSelectedEventId('');
    setTicketFetchLimit(DEFAULT_TICKET_FETCH_LIMIT);
    setTickets([]);
    setScanners([]);
    setScans([]);
    setLocalOverlayScans([]);
    setOptimisticMasterQrByEvent({});
    setLocalTicketingByEvent({});
    processedRemoteScanIdsRef.current.clear();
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

  const rawActiveEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  // Hydrate localStorage ticketing cache when switching events
  useEffect(() => {
    if (!selectedEventId) return;
    setLocalTicketingByEvent((prev) => {
      if (prev[selectedEventId]) return prev;
      const loaded = loadLocalTicketingConfig(selectedEventId);
      if (!loaded) return prev;
      return {
        ...prev,
        [selectedEventId]: loaded,
      };
    });
  }, [selectedEventId]);

  const activeEvent = useMemo<EventRecord | null>(() => {
    if (!rawActiveEvent) return null;
    const localCfg =
      localTicketingByEvent[rawActiveEvent.id] ??
      loadLocalTicketingConfig(rawActiveEvent.id) ??
      undefined;

    if (!localCfg) {
      return rawActiveEvent;
    }

    const fsCount =
      typeof rawActiveEvent.msFormsQrGeneratedCount === 'number' &&
      Number.isFinite(rawActiveEvent.msFormsQrGeneratedCount)
        ? Math.max(0, Math.floor(rawActiveEvent.msFormsQrGeneratedCount))
        : undefined;
    const locCount =
      typeof localCfg.msFormsQrGeneratedCount === 'number' &&
      Number.isFinite(localCfg.msFormsQrGeneratedCount)
        ? Math.max(0, Math.floor(localCfg.msFormsQrGeneratedCount))
        : undefined;

    const mergedCount =
      fsCount !== undefined || locCount !== undefined
        ? Math.max(fsCount ?? 0, locCount ?? 0)
        : undefined;

    return {
      ...rawActiveEvent,
      ...(localCfg.msFormsQrEnabled !== undefined
        ? { msFormsQrEnabled: localCfg.msFormsQrEnabled }
        : {}),
      ...(localCfg.masterQrEnabled !== undefined
        ? { masterQrEnabled: localCfg.masterQrEnabled }
        : {}),
      ...(localCfg.bulkImportEnabled !== undefined
        ? { bulkImportEnabled: localCfg.bulkImportEnabled }
        : {}),
      ...(localCfg.msFormsUrl !== undefined ? { msFormsUrl: localCfg.msFormsUrl } : {}),
      ...(localCfg.msFormsQrLimit !== undefined
        ? { msFormsQrLimit: localCfg.msFormsQrLimit }
        : {}),
      ...(mergedCount !== undefined ? { msFormsQrGeneratedCount: mergedCount } : {}),
    };
  }, [rawActiveEvent, localTicketingByEvent]);

  const activeEventRef = useRef<EventRecord | null>(activeEvent);
  activeEventRef.current = activeEvent;

  const applyServerTicketingConfig = useCallback(
    (eventId: string, incoming: Partial<EventTicketingConfig>) => {
      setLocalTicketingByEvent((prev) => {
        const current = prev[eventId] ?? loadLocalTicketingConfig(eventId) ?? undefined;
        const merged = mergeTicketingCfg(current, incoming);
        if (areTicketingConfigsEqual(current, merged)) {
          return prev;
        }
        saveLocalTicketingConfig(eventId, merged);
        return {
          ...prev,
          [eventId]: merged,
        };
      });
    },
    []
  );

  const firestoreMasterQr = useMemo(() => getEffectiveMasterQr(activeEvent), [activeEvent]);

  // Reconcile stale local/optimistic Master QR cache when Firestore updates or clears it
  useEffect(() => {
    if (!activeEvent) return;
    const eventId = activeEvent.id;
    const cached = loadOfflineMasterQrState(eventId);

    if (!firestoreMasterQr) {
      if (cached !== null) {
        saveOfflineMasterQrState(eventId, null);
      }
      setOptimisticMasterQrByEvent((prev) => {
        if (prev[eventId] === undefined || prev[eventId] === null) return prev;
        const next = { ...prev };
        delete next[eventId];
        return next;
      });
      return;
    }

    const matchesCached =
      cached !== null &&
      cached.code === firestoreMasterQr.code &&
      cached.updatedAtIso === firestoreMasterQr.updatedAtIso;

    if (!matchesCached && cached !== null) {
      saveOfflineMasterQrState(eventId, firestoreMasterQr);
    }

    setOptimisticMasterQrByEvent((prev) => {
      const opt = prev[eventId];
      if (opt === undefined) return prev;
      if (
        opt === null ||
        opt.code !== firestoreMasterQr.code ||
        opt.updatedAtIso !== firestoreMasterQr.updatedAtIso
      ) {
        const next = { ...prev };
        delete next[eventId];
        return next;
      }
      return prev;
    });
  }, [activeEvent, firestoreMasterQr]);

  const activeMasterQr = useMemo<MasterQrState | null>(() => {
    if (!activeEvent) return null;
    const eventId = activeEvent.id;
    const optimistic = optimisticMasterQrByEvent[eventId];
    const cached = loadOfflineMasterQrState(eventId);

    if (!firestoreMasterQr) {
      return null;
    }

    const pendingMatchingScans = loadOfflineQueue(eventId).filter(
      (item) =>
        item.isMasterQr === true &&
        item.scan.result === 'approved' &&
        item.masterQrCode === firestoreMasterQr.code &&
        (!item.masterQrUpdatedAt || item.masterQrUpdatedAt === firestoreMasterQr.updatedAtIso)
    );

    const localCandidate =
      optimistic !== undefined ? optimistic : cached;

    const sameIdentity =
      localCandidate !== null &&
      localCandidate.code === firestoreMasterQr.code &&
      localCandidate.updatedAtIso === firestoreMasterQr.updatedAtIso;

    const optimisticCount = sameIdentity ? localCandidate.scanCount : 0;
    const scanCount = Math.max(
      firestoreMasterQr.scanCount + pendingMatchingScans.length,
      optimisticCount
    );

    let lastScannedAtIso = firestoreMasterQr.lastScannedAtIso;
    let lastScannerName = firestoreMasterQr.lastScannerName;

    if (
      sameIdentity &&
      localCandidate.lastScannedAtIso &&
      localCandidate.lastScannedAtIso > lastScannedAtIso
    ) {
      lastScannedAtIso = localCandidate.lastScannedAtIso;
      lastScannerName = localCandidate.lastScannerName;
    }

    for (const pending of pendingMatchingScans) {
      if (pending.scan.scannedAtIso > lastScannedAtIso) {
        lastScannedAtIso = pending.scan.scannedAtIso;
        lastScannerName = pending.scan.scannerName;
      }
    }

    return {
      ...firestoreMasterQr,
      scanCount,
      lastScannedAtIso,
      lastScannerName,
    };
  }, [activeEvent, firestoreMasterQr, optimisticMasterQrByEvent]);

  const setOptimisticMasterQr = useCallback(
    (eventId: string, state: MasterQrState | null) => {
      saveOfflineMasterQrState(eventId, state);
      setOptimisticMasterQrByEvent((prev) => ({
        ...prev,
        [eventId]: state,
      }));
    },
    []
  );

  const activeMasterQrRef = useRef<MasterQrState | null>(activeMasterQr);
  activeMasterQrRef.current = activeMasterQr;

  const ticketsRef = useRef<TicketRecord[]>(tickets);
  ticketsRef.current = tickets;

  useEffect(() => {
    if (!ownerUid || !selectedEventId) {
      setTickets([]);
      setScanners([]);
      setScans([]);
      return;
    }

    const unsubTickets = subscribeEventTickets(
      ownerUid,
      selectedEventId,
      (list) => {
        setTickets(list);
        saveOfflineTicketManifest(selectedEventId, list);
      },
      undefined,
      ticketFetchLimit
    );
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
    () => buildDashboardAnalytics(tickets, combinedScans, undefined, activeMasterQr),
    [tickets, combinedScans, activeMasterQr]
  );

  const hasMoreTickets = hasMoreTicketsToLoad(tickets.length, ticketFetchLimit);

  const loadMoreTickets = useCallback(() => {
    setTicketFetchLimit((prev) => clampTicketFetchLimit(prev + TICKET_FETCH_STEP));
  }, []);

  const saveMasterQr = useCallback(
    async (input: { code: string; sourceType: MasterQrSourceType; imageName: string }) => {
      if (!activeEvent) return;
      const normalizedCode = normalizeMasterQrCode(input.code);
      const current = activeMasterQrRef.current;
      const preserveCount = Boolean(current && current.code === normalizedCode);

      const updatedAtIso = await updateEventMasterQrDoc(activeEvent.id, {
        code: normalizedCode,
        sourceType: input.sourceType,
        imageName: input.imageName,
        preserveCount,
        ...(preserveCount && current
          ? {
              currentScanCount: current.scanCount,
              currentLastScannedAt: current.lastScannedAtIso,
              currentLastScannerName: current.lastScannerName,
            }
          : {}),
      });

      const nextState: MasterQrState = {
        code: normalizedCode,
        sourceType: input.sourceType,
        imageName: input.imageName
          .trim()
          .slice(0, BLUEPRINT_LIMITS.MASTER_QR_IMAGE_NAME_MAX),
        scanCount: preserveCount && current ? current.scanCount : 0,
        updatedAtIso,
        lastScannedAtIso: preserveCount && current ? current.lastScannedAtIso : '',
        lastScannerName: preserveCount && current ? current.lastScannerName : '',
      };

      setOptimisticMasterQr(activeEvent.id, nextState);

      if (!params.isOffline) {
        try {
          const updatedEventSnapshot: EventRecord = {
            ...activeEvent,
            masterQrCode: nextState.code,
            masterQrSourceType: nextState.sourceType,
            masterQrImageName: nextState.imageName,
            masterQrScanCount: nextState.scanCount,
            masterQrUpdatedAt: nextState.updatedAtIso,
            masterQrLastScannedAt: nextState.lastScannedAtIso,
            masterQrLastScannerName: nextState.lastScannerName,
          };
          await syncEventStationToServer({
            event: updatedEventSnapshot,
            tickets: ticketsRef.current,
            scanners,
            scans: combinedScans,
          });
        } catch {
          // Periodic sync will retry if station is momentarily unreachable
        }
      }

      params.showToast(
        preserveCount
          ? 'Master QR güncellendi (mevcut okutma sayacı korundu).'
          : 'Etkinlik Master QR kaydedildi.'
      );
    },
    [activeEvent, scanners, combinedScans, params.isOffline, params.showToast, setOptimisticMasterQr]
  );

  const clearMasterQr = useCallback(async () => {
    if (!activeEvent) return;
    await clearEventMasterQrDoc(activeEvent.id);
    setOptimisticMasterQr(activeEvent.id, null);

    if (!params.isOffline) {
      try {
        const clearedEventSnapshot: EventRecord = {
          ...activeEvent,
          masterQrCode: '',
          masterQrImageName: '',
          masterQrScanCount: 0,
          masterQrUpdatedAt: new Date().toISOString().slice(0, 40),
          masterQrLastScannedAt: '',
          masterQrLastScannerName: '',
        };
        await syncEventStationToServer({
          event: clearedEventSnapshot,
          tickets: ticketsRef.current,
          scanners,
          scans: combinedScans,
        });
      } catch {
        // Periodic sync will retry if station is momentarily unreachable
      }
    }

    params.showToast('Etkinlik Master QR kaldırıldı.');
  }, [activeEvent, scanners, combinedScans, params.isOffline, params.showToast, setOptimisticMasterQr]);

  const ingestRemoteUpdates = useCallback(
    async (
      eventId: string,
      uid: string,
      pendingRemoteScans: ScanLogRecord[],
      pendingGuestTickets: TicketRecord[],
      notify: boolean
    ) => {
      if (ingestingRef.current) return;
      ingestingRef.current = true;

      try {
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

        const currentMasterQr = activeMasterQrRef.current;

        for (const rs of pendingRemoteScans) {
          if (processedRemoteScanIdsRef.current.has(rs.id)) {
            ackScanIds.push(rs.id);
            continue;
          }

          await recordScanLogDoc({ ...rs, ownerId: uid });
          processedRemoteScanIdsRef.current.add(rs.id);
          if (processedRemoteScanIdsRef.current.size > MAX_PROCESSED_REMOTE_IDS) {
            const oldest = processedRemoteScanIdsRef.current.values().next().value;
            if (oldest !== undefined) {
              processedRemoteScanIdsRef.current.delete(oldest);
            }
          }

          const isMasterQrScan =
            rs.category === 'Master QR' ||
            (currentMasterQr !== null && matchesMasterQr(rs.ticketCode, currentMasterQr));

          if (rs.result === 'approved' && isMasterQrScan) {
            const matchesActiveMaster =
              currentMasterQr !== null &&
              (!currentMasterQr.updatedAtIso ||
                rs.scannedAtIso >= currentMasterQr.updatedAtIso) &&
              (matchesMasterQr(rs.ticketCode, currentMasterQr) ||
                rs.ticketCode ===
                  currentMasterQr.code.slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX));

            if (matchesActiveMaster) {
              await incrementMasterQrScanCountDoc(eventId, {
                scannedAtIso: rs.scannedAtIso,
                scannerName: rs.scannerName,
              });
            }
          } else if (rs.result === 'approved' || rs.result === 'reentry') {
            const matched = ticketsRef.current.find(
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
      } finally {
        ingestingRef.current = false;
      }
    },
    [params.showToast]
  );

  const saveTicketingSettings = useCallback(
    async (
      settings: Partial<
        Pick<
          EventTicketingConfig,
          | 'msFormsQrEnabled'
          | 'masterQrEnabled'
          | 'bulkImportEnabled'
          | 'msFormsUrl'
          | 'msFormsQrLimit'
        >
      >
    ) => {
      if (!activeEvent) return;

      const cleanPatch: Partial<EventTicketingConfig> = {};
      if (settings.msFormsQrEnabled !== undefined) {
        cleanPatch.msFormsQrEnabled = Boolean(settings.msFormsQrEnabled);
      }
      if (settings.masterQrEnabled !== undefined) {
        cleanPatch.masterQrEnabled = Boolean(settings.masterQrEnabled);
      }
      if (settings.bulkImportEnabled !== undefined) {
        cleanPatch.bulkImportEnabled = Boolean(settings.bulkImportEnabled);
      }
      if (settings.msFormsUrl !== undefined) {
        cleanPatch.msFormsUrl = settings.msFormsUrl
          .trim()
          .slice(0, BLUEPRINT_LIMITS.MS_FORMS_URL_MAX);
      }
      if (
        settings.msFormsQrLimit !== undefined &&
        Number.isFinite(settings.msFormsQrLimit)
      ) {
        cleanPatch.msFormsQrLimit = Math.min(
          BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MAX,
          Math.max(BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MIN, Math.floor(settings.msFormsQrLimit))
        );
      }

      applyServerTicketingConfig(activeEvent.id, cleanPatch);
      await updateEventTicketingSettingsDoc(activeEvent.id, cleanPatch);

      if (!params.isOffline) {
        const updatedSnapshot: EventRecord = {
          ...activeEvent,
          ...cleanPatch,
        };
        const result = await syncEventStationToServer({
          event: updatedSnapshot,
          tickets: ticketsRef.current,
          scanners,
          scans: combinedScans,
        });
        applyServerTicketingConfig(activeEvent.id, result.ticketingConfig);
        if (
          params.ownerUser &&
          (result.pendingRemoteScans.length > 0 || result.pendingGuestTickets.length > 0)
        ) {
          await ingestRemoteUpdates(
            activeEvent.id,
            params.ownerUser.uid,
            result.pendingRemoteScans,
            result.pendingGuestTickets,
            false
          );
        }
      }

      params.showToast('Biletlendirme ayarları kaydedildi.');
    },
    [
      activeEvent,
      applyServerTicketingConfig,
      combinedScans,
      ingestRemoteUpdates,
      params.isOffline,
      params.ownerUser,
      params.showToast,
      scanners,
    ]
  );

  useEffect(() => {
    if (!params.ownerUser || !activeEvent || params.isOffline) return;
    const uid = params.ownerUser.uid;

    const timer = window.setTimeout(async () => {
      try {
        const {
          pendingRemoteScans,
          pendingGuestTickets,
          ticketingConfig,
        } = await syncEventStationToServer({
          event: activeEvent,
          tickets,
          scanners,
          scans: combinedScans,
        });
        applyServerTicketingConfig(activeEvent.id, ticketingConfig);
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
    params.ownerUser,
    applyServerTicketingConfig,
    ingestRemoteUpdates,
  ]);

  useEffect(() => {
    if (!params.ownerUser || !activeEvent || params.isOffline) return;
    const uid = params.ownerUser.uid;

    const interval = window.setInterval(async () => {
      try {
        const {
          pendingRemoteScans,
          pendingGuestTickets,
          msFormsQrGeneratedCount,
        } = await fetchPendingRemoteUpdates(activeEvent.id);

        if (typeof msFormsQrGeneratedCount === 'number') {
          const prevCount = activeEventRef.current?.msFormsQrGeneratedCount ?? 0;
          applyServerTicketingConfig(activeEvent.id, { msFormsQrGeneratedCount });
          if (msFormsQrGeneratedCount > prevCount) {
            void updateEventMsFormsStatsDoc(activeEvent.id, msFormsQrGeneratedCount);
          }
        }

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
    params.ownerUser,
    applyServerTicketingConfig,
    ingestRemoteUpdates,
  ]);

  return {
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
