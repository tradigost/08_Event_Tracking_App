import { type Express, type Response } from 'express';

import { hashPasscode, requireOwnerAuth } from '../auth.js';
import {
  getStation,
  mergeMasterQrOnSync,
  mergeTicketingOnSync,
  saveStation,
  withStationLock,
} from '../store.js';
import {
  VALID_CATEGORIES,
  type AuthedOwnerRequest,
  type StoredEventStation,
  type StoredScanRecord,
  type StoredTicketRecord,
} from '../types.js';

export function registerOwnerRoutes(app: Express): void {
  // Owner: Hash a new scanner passcode using server-side scrypt
  app.post('/api/owner/hash-passcode', requireOwnerAuth, (req: AuthedOwnerRequest, res: Response) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 64) {
      res.status(400).json({ error: 'Şifre 4 ile 64 karakter arasında olmalıdır.' });
      return;
    }
    const passcodeHash = hashPasscode(passcode);
    res.json({ passcodeHash });
  });

  // Owner: Sync event manifest + scanner credentials + registration settings to station relay
  app.post(
    '/api/owner/sync-station',
    requireOwnerAuth,
    async (req: AuthedOwnerRequest, res: Response) => {
      try {
        const owner = req.owner!;
        const body = req.body as Partial<StoredEventStation>;

        if (
          typeof body.eventId !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,64}$/.test(body.eventId) ||
          typeof body.eventTitle !== 'string'
        ) {
          res.status(400).json({ error: 'Geçersiz etkinlik senkronizasyon verisi.' });
          return;
        }

        const eventId = body.eventId;
        const eventTitle = body.eventTitle;

        const outcome = await withStationLock(eventId, async () => {
          const existing = await getStation(eventId);
          if (existing && existing.ownerId !== owner.uid) {
            return { status: 403 as const, error: 'Bu etkinlik başka bir kullanıcıya ait.' };
          }

          const incomingTickets = Array.isArray(body.tickets) ? body.tickets : [];
          const incomingScanners = Array.isArray(body.scanners) ? body.scanners : [];
          const incomingScans = Array.isArray(body.scans) ? body.scans : [];

          // Preserve any scans captured by remote scanners that the owner hasn't ingested yet
          const existingScans = existing?.scans ?? [];
          const unsyncedRemoteScans = existingScans.filter((s) => !s.syncedToOwner);

          // Preserve any self-registered guest tickets not yet confirmed in owner's Firestore
          const incomingTicketIds = new Set(incomingTickets.map((t) => t.id));
          const unsyncedGuestTickets = (existing?.pendingGuestTickets ?? []).filter(
            (gt) => !gt.syncedToOwner && !incomingTicketIds.has(gt.id)
          );

          // Merge ticket check-in states so remote scanner check-ins aren't overwritten backwards
          const existingTicketMap = new Map<string, StoredTicketRecord>(
            (existing?.tickets ?? []).map((t) => [t.id, t])
          );
          const mergedTickets: StoredTicketRecord[] = incomingTickets.map((t) => {
            const prev = existingTicketMap.get(t.id);
            if (prev && prev.checkInCount > t.checkInCount && t.status !== 'revoked') {
              return {
                ...t,
                status: prev.status,
                checkInCount: prev.checkInCount,
                lastCheckedInAt: prev.lastCheckedInAt,
                lastScannerName: prev.lastScannerName,
              };
            }
            return t;
          });

          // Keep unsynced guest tickets available for immediate QR scanning at gates
          for (const gt of unsyncedGuestTickets) {
            const existingState = existingTicketMap.get(gt.id) ?? gt;
            mergedTickets.push(existingState);
          }

          const scanById = new Map<string, StoredScanRecord>();
          for (const s of incomingScans) {
            scanById.set(s.id, { ...s, syncedToOwner: true });
          }
          for (const s of existingScans) {
            if (!scanById.has(s.id)) {
              scanById.set(s.id, { ...s });
            }
          }

          const allowedRegCats = Array.isArray(body.allowedRegistrationCategories)
            ? body.allowedRegistrationCategories.filter((c) =>
                (VALID_CATEGORIES as readonly string[]).includes(c)
              )
            : existing?.allowedRegistrationCategories ?? ['Genel Giriş'];

          const resolvedCapacity =
            typeof body.capacity === 'number' && Number.isFinite(body.capacity) && body.capacity >= 1
              ? Math.min(500000, Math.round(body.capacity))
              : existing?.capacity ?? 500;

          const ticketingConfig = mergeTicketingOnSync(existing, body, resolvedCapacity);

          const updatedStation: StoredEventStation = {
            eventId,
            ownerId: owner.uid,
            eventTitle: eventTitle.slice(0, 120),
            eventVenue: typeof body.eventVenue === 'string' ? body.eventVenue.slice(0, 120) : '',
            eventDate: typeof body.eventDate === 'string' ? body.eventDate.slice(0, 40) : '',
            eventCoverKey:
              body.eventCoverKey === 'summit' || body.eventCoverKey === 'gala'
                ? body.eventCoverKey
                : 'stage',
            capacity: resolvedCapacity,
            selfRegistrationEnabled:
              typeof body.selfRegistrationEnabled === 'boolean'
                ? body.selfRegistrationEnabled
                : existing?.selfRegistrationEnabled ?? false,
            allowedRegistrationCategories:
              allowedRegCats.length > 0 ? allowedRegCats : ['Genel Giriş'],
            masterQr: mergeMasterQrOnSync(existing?.masterQr ?? null, body.masterQr),
            ...ticketingConfig,
            recentMsFormsNonces: existing?.recentMsFormsNonces ?? [],
            tickets: mergedTickets,
            scanners: incomingScanners,
            scans: Array.from(scanById.values()).sort((a, b) =>
              b.scannedAtIso.localeCompare(a.scannedAtIso)
            ),
            pendingGuestTickets: unsyncedGuestTickets,
            updatedAtIso: new Date().toISOString(),
          };

          await saveStation(updatedStation);
          return {
            status: 200 as const,
            payload: {
              ok: true,
              masterQr: updatedStation.masterQrEnabled ? updatedStation.masterQr : null,
              pendingRemoteScans: unsyncedRemoteScans,
              pendingGuestTickets: unsyncedGuestTickets,
              msFormsQrGeneratedCount: ticketingConfig.msFormsQrGeneratedCount,
              ticketingConfig,
            },
          };
        });

        if (outcome.status !== 200) {
          res.status(outcome.status).json({ error: outcome.error });
          return;
        }
        res.json(outcome.payload);
      } catch (err) {
        console.error('sync-station error:', err);
        res.status(500).json({ error: 'İstasyon senkronizasyonu sırasında sunucu hatası oluştu.' });
      }
    }
  );

  // Owner: Pull new scans & new self-registered guest tickets
  const pendingUpdatesHandler = async (req: AuthedOwnerRequest, res: Response) => {
    try {
      const owner = req.owner!;
      const eventId = String(req.params.eventId ?? '');
      const station = await getStation(eventId);
      if (!station) {
        res.json({
          pendingRemoteScans: [],
          pendingGuestTickets: [],
          msFormsQrGeneratedCount: 0,
        });
        return;
      }
      if (station.ownerId !== owner.uid) {
        res.status(403).json({ error: 'Bu etkinliğe erişim yetkiniz yok.' });
        return;
      }

      const pendingScans = station.scans.filter((s) => !s.syncedToOwner);
      const pendingGuests = station.pendingGuestTickets.filter((t) => !t.syncedToOwner);
      res.json({
        pendingRemoteScans: pendingScans,
        pendingGuestTickets: pendingGuests,
        msFormsQrGeneratedCount: station.msFormsQrGeneratedCount,
      });
    } catch (err) {
      console.error('pending-scans error:', err);
      res.status(500).json({ error: 'Bekleyen veriler okunamadı.' });
    }
  };
  app.get('/api/owner/pending-scans/:eventId', requireOwnerAuth, pendingUpdatesHandler);
  app.get('/api/owner/pending-updates/:eventId', requireOwnerAuth, pendingUpdatesHandler);

  // Owner: Acknowledge synced remote scans & guest tickets after writing to Firestore
  const ackUpdatesHandler = async (req: AuthedOwnerRequest, res: Response) => {
    try {
      const owner = req.owner!;
      const eventId = String(req.params.eventId ?? '');
      if (!eventId) {
        res.status(404).json({ error: 'Etkinlik bulunamadı.' });
        return;
      }

      const scanIds = Array.isArray(req.body?.scanIds)
        ? new Set<string>(req.body.scanIds)
        : new Set<string>();
      const guestIds = Array.isArray(req.body?.guestTicketIds)
        ? new Set<string>(req.body.guestTicketIds)
        : new Set<string>();

      const outcome = await withStationLock(eventId, async () => {
        const station = await getStation(eventId);
        if (!station || station.ownerId !== owner.uid) {
          return { status: 404 as const, error: 'Etkinlik bulunamadı.' };
        }

        for (const s of station.scans) {
          if (scanIds.has(s.id)) {
            s.syncedToOwner = true;
          }
        }
        station.pendingGuestTickets = station.pendingGuestTickets.filter(
          (gt) => !guestIds.has(gt.id)
        );

        await saveStation(station);
        return { status: 200 as const };
      });

      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('ack-scans error:', err);
      res.status(500).json({ error: 'Onay işlemi tamamlanamadı.' });
    }
  };
  app.post('/api/owner/ack-scans/:eventId', requireOwnerAuth, ackUpdatesHandler);
  app.post('/api/owner/ack-updates/:eventId', requireOwnerAuth, ackUpdatesHandler);

  // Owner: Reset all trial/test check-in counters and scan logs for an event
  app.post(
    '/api/owner/reset-scans/:eventId',
    requireOwnerAuth,
    async (req: AuthedOwnerRequest, res: Response) => {
      try {
        const owner = req.owner!;
        const eventId = String(req.params.eventId ?? '').trim();
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(eventId)) {
          res.status(400).json({ error: 'Geçersiz etkinlik kimliği.' });
          return;
        }

        const outcome = await withStationLock(eventId, async () => {
          const existing = await getStation(eventId);
          if (!existing) {
            return {
              status: 200 as const,
              payload: {
                ok: true,
                resetTicketCount: 0,
                clearedScanCount: 0,
                masterQr: null,
              },
            };
          }
          if (existing.ownerId !== owner.uid) {
            return { status: 403 as const, error: 'Bu etkinliğe erişim yetkiniz yok.' };
          }

          let resetTicketCount = 0;
          const nextTickets = existing.tickets.map((t) => {
            if (t.status === 'revoked') {
              return t;
            }
            if (t.status !== 'valid' || t.checkInCount > 0 || t.lastCheckedInAt || t.lastScannerName) {
              resetTicketCount += 1;
              return {
                ...t,
                status: 'valid' as const,
                checkInCount: 0,
                lastCheckedInAt: '',
                lastScannerName: '',
              };
            }
            return t;
          });

          const clearedScanCount = existing.scans.length;
          const nextScanners = existing.scanners.map((s) => ({
            ...s,
            scanCount: 0,
          }));
          const nextMasterQr = existing.masterQr
            ? {
                ...existing.masterQr,
                scanCount: 0,
                lastScannedAtIso: '',
                lastScannerName: '',
              }
            : null;

          const updatedStation: StoredEventStation = {
            ...existing,
            tickets: nextTickets,
            scanners: nextScanners,
            scans: [],
            masterQr: nextMasterQr,
            updatedAtIso: new Date().toISOString(),
          };

          await saveStation(updatedStation);
          return {
            status: 200 as const,
            payload: {
              ok: true,
              resetTicketCount,
              clearedScanCount,
              masterQr: updatedStation.masterQrEnabled ? updatedStation.masterQr : null,
            },
          };
        });

        if (outcome.status !== 200) {
          res.status(outcome.status).json({ error: outcome.error });
          return;
        }
        res.json(outcome.payload);
      } catch (err) {
        console.error('reset-scans error:', err);
        res.status(500).json({ error: 'Sayaçlar sıfırlanırken sunucu hatası oluştu.' });
      }
    }
  );
}
