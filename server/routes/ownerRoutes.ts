import { type Express, type Response } from 'express';

import { hashPasscode, requireOwnerAuth } from '../auth.js';
import { getStation, saveStation } from '../store.js';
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

        const existing = await getStation(body.eventId);
        if (existing && existing.ownerId !== owner.uid) {
          res.status(403).json({ error: 'Bu etkinlik başka bir kullanıcıya ait.' });
          return;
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

        const updatedStation: StoredEventStation = {
          eventId: body.eventId,
          ownerId: owner.uid,
          eventTitle: body.eventTitle.slice(0, 120),
          eventVenue: typeof body.eventVenue === 'string' ? body.eventVenue.slice(0, 120) : '',
          eventDate: typeof body.eventDate === 'string' ? body.eventDate.slice(0, 40) : '',
          eventCoverKey:
            body.eventCoverKey === 'summit' || body.eventCoverKey === 'gala'
              ? body.eventCoverKey
              : 'stage',
          capacity:
            typeof body.capacity === 'number' && body.capacity >= 1
              ? Math.min(500000, Math.round(body.capacity))
              : existing?.capacity ?? 500,
          selfRegistrationEnabled:
            typeof body.selfRegistrationEnabled === 'boolean'
              ? body.selfRegistrationEnabled
              : existing?.selfRegistrationEnabled ?? false,
          allowedRegistrationCategories:
            allowedRegCats.length > 0 ? allowedRegCats : ['Genel Giriş'],
          tickets: mergedTickets,
          scanners: incomingScanners,
          scans: Array.from(scanById.values()).sort((a, b) =>
            b.scannedAtIso.localeCompare(a.scannedAtIso)
          ),
          pendingGuestTickets: unsyncedGuestTickets,
          updatedAtIso: new Date().toISOString(),
        };

        await saveStation(updatedStation);
        res.json({
          ok: true,
          pendingRemoteScans: unsyncedRemoteScans,
          pendingGuestTickets: unsyncedGuestTickets,
        });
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
        res.json({ pendingRemoteScans: [], pendingGuestTickets: [] });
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
      const station = await getStation(eventId);
      if (!station || station.ownerId !== owner.uid) {
        res.status(404).json({ error: 'Etkinlik bulunamadı.' });
        return;
      }

      const scanIds = Array.isArray(req.body?.scanIds)
        ? new Set<string>(req.body.scanIds)
        : new Set<string>();
      const guestIds = Array.isArray(req.body?.guestTicketIds)
        ? new Set<string>(req.body.guestTicketIds)
        : new Set<string>();

      for (const s of station.scans) {
        if (scanIds.has(s.id)) {
          s.syncedToOwner = true;
        }
      }
      station.pendingGuestTickets = station.pendingGuestTickets.filter(
        (gt) => !guestIds.has(gt.id)
      );

      await saveStation(station);
      res.json({ ok: true });
    } catch (err) {
      console.error('ack-scans error:', err);
      res.status(500).json({ error: 'Onay işlemi tamamlanamadı.' });
    }
  };
  app.post('/api/owner/ack-scans/:eventId', requireOwnerAuth, ackUpdatesHandler);
  app.post('/api/owner/ack-updates/:eventId', requireOwnerAuth, ackUpdatesHandler);
}
