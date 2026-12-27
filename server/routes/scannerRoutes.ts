import { type Express, type Request, type Response } from 'express';

import {
  type AuthedScannerRequest,
  type StoredEventStation,
  type StoredScanRecord,
  type StoredScannerRecord,
} from '../types.js';
import { getAllStations, getStation, saveStation, withStationLock } from '../store.js';
import {
  checkRateLimit,
  requireScannerAuth,
  signScannerToken,
  verifyPasscode,
} from '../auth.js';

export function registerScannerRoutes(app: Express): void {
  // Scanner: Code + Passcode login (NO email required!)
  app.post('/api/scanner/login', async (req: Request, res: Response) => {
    try {
      const ip = req.ip || 'unknown';
      if (!checkRateLimit(`login:${ip}`, 25, 5 * 60 * 1000)) {
        res.status(429).json({
          error: 'Çok fazla başarısız deneme. Lütfen birkaç dakika sonra tekrar deneyin.',
        });
        return;
      }

      const accessCode =
        typeof req.body?.accessCode === 'string' ? req.body.accessCode.trim().toUpperCase() : '';
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';

      if (accessCode.length < 4 || passcode.length < 4) {
        res.status(400).json({ error: 'Lütfen geçerli bir yetki kodu ve şifre girin.' });
        return;
      }

      const allStations = await getAllStations();
      let matchedStation: StoredEventStation | null = null;
      let matchedScanner: StoredScannerRecord | null = null;

      for (const station of allStations) {
        const candidate = station.scanners.find(
          (s) => s.accessCode.toUpperCase() === accessCode
        );
        if (candidate && verifyPasscode(passcode, candidate.passcodeHash)) {
          matchedStation = station;
          matchedScanner = candidate;
          break;
        }
      }

      if (!matchedStation || !matchedScanner) {
        res.status(401).json({
          error: 'Yetki kodu veya şifre hatalı. Etkinlik sahibinden güncel kodunuzu kontrol edin.',
        });
        return;
      }

      if (!matchedScanner.active) {
        res.status(403).json({
          error: 'Bu görevli kodu etkinlik sahibi tarafından devre dışı bırakılmış.',
        });
        return;
      }

      const token = signScannerToken({
        scannerId: matchedScanner.id,
        eventId: matchedStation.eventId,
        ownerId: matchedStation.ownerId,
        accessCode: matchedScanner.accessCode,
        exp: Date.now() + 24 * 60 * 60 * 1000,
      });

      const effectiveMasterQr = matchedStation.masterQrEnabled ? matchedStation.masterQr : null;

      res.json({
        session: {
          token,
          eventId: matchedStation.eventId,
          eventTitle: matchedStation.eventTitle,
          eventVenue: matchedStation.eventVenue,
          eventDate: matchedStation.eventDate,
          eventCoverKey: matchedStation.eventCoverKey,
          ownerId: matchedStation.ownerId,
          scanner: {
            id: matchedScanner.id,
            label: matchedScanner.label,
            gateName: matchedScanner.gateName,
            accessCode: matchedScanner.accessCode,
            canScan: matchedScanner.canScan,
            canManualCheckIn: matchedScanner.canManualCheckIn,
            canAllowReEntry: matchedScanner.canAllowReEntry,
            canViewLiveStats: matchedScanner.canViewLiveStats,
            allowedCategories: matchedScanner.allowedCategories,
            active: matchedScanner.active,
          },
          masterQr: effectiveMasterQr,
        },
        masterQr: effectiveMasterQr,
        tickets: matchedStation.tickets,
        scans: matchedScanner.canViewLiveStats
          ? matchedStation.scans.slice(0, 100)
          : matchedStation.scans.filter((s) => s.scannerId === matchedScanner!.id).slice(0, 50),
      });
    } catch (err) {
      console.error('scanner login error:', err);
      res.status(500).json({ error: 'Görevli girişi sırasında sunucu hatası oluştu.' });
    }
  });

  // Scanner: Refresh manifest & verify live active permissions
  app.get(
    '/api/scanner/manifest',
    requireScannerAuth,
    async (req: AuthedScannerRequest, res: Response) => {
      try {
        const auth = req.scannerAuth!;
        const station = await getStation(auth.eventId);
        if (!station) {
          res.status(404).json({ error: 'Etkinlik artık aktif değil.' });
          return;
        }
        const scanner = station.scanners.find((s) => s.id === auth.scannerId);
        if (!scanner || !scanner.active) {
          res.status(403).json({ error: 'Görevli yetkiniz devre dışı bırakılmış.' });
          return;
        }

        const effectiveMasterQr = station.masterQrEnabled ? station.masterQr : null;

        res.json({
          scanner: {
            id: scanner.id,
            label: scanner.label,
            gateName: scanner.gateName,
            accessCode: scanner.accessCode,
            canScan: scanner.canScan,
            canManualCheckIn: scanner.canManualCheckIn,
            canAllowReEntry: scanner.canAllowReEntry,
            canViewLiveStats: scanner.canViewLiveStats,
            allowedCategories: scanner.allowedCategories,
            active: scanner.active,
          },
          masterQr: effectiveMasterQr,
          tickets: station.tickets,
          scans: scanner.canViewLiveStats
            ? station.scans.slice(0, 100)
            : station.scans.filter((s) => s.scannerId === scanner.id).slice(0, 50),
        });
      } catch (err) {
        console.error('scanner manifest error:', err);
        res.status(500).json({ error: 'Etkinlik listesi yenilenemedi.' });
      }
    }
  );

  // Scanner: Flush online or offline-queued scans idempotently
  app.post(
    '/api/scanner/sync-scans',
    requireScannerAuth,
    async (req: AuthedScannerRequest, res: Response) => {
      try {
        const auth = req.scannerAuth!;

        interface IncomingScanItem {
          scan?: StoredScanRecord;
          isMasterQr?: boolean;
          masterQrCode?: string;
          masterQrUpdatedAt?: string;
          newCheckInCount?: number;
        }

        const incomingItems: IncomingScanItem[] = Array.isArray(req.body?.items)
          ? (req.body.items as IncomingScanItem[])
          : [];

        const outcome = await withStationLock(auth.eventId, async () => {
          const station = await getStation(auth.eventId);
          if (!station) {
            return { status: 404 as const, error: 'Etkinlik bulunamadı.' };
          }
          const scanner = station.scanners.find((s) => s.id === auth.scannerId);
          if (!scanner || !scanner.active || !scanner.canScan) {
            return {
              status: 403 as const,
              error: 'Bu görevli kodu aktif okuma yetkisine sahip değil.',
            };
          }

          const syncedIds: string[] = [];

          for (const item of incomingItems) {
            const scan = item?.scan;
            if (!scan || typeof scan.id !== 'string' || typeof scan.ticketCode !== 'string') {
              continue;
            }
            if (scan.source === 'manual' && !scanner.canManualCheckIn) {
              continue;
            }

            const isMasterQrScan = item?.isMasterQr === true || scan.category === 'Master QR';
            const alreadyRecorded = station.scans.some((s) => s.id === scan.id);
            if (!alreadyRecorded) {
              station.scans.unshift({
                ...scan,
                eventId: station.eventId,
                ownerId: station.ownerId,
                scannerId: scanner.id,
                scannerName: scanner.label,
                gateName: scanner.gateName,
                syncedToOwner: false,
              });

              if (isMasterQrScan) {
                const activeMaster = station.masterQrEnabled ? station.masterQr : null;
                const matchesActiveMaster =
                  activeMaster !== null &&
                  scan.result === 'approved' &&
                  (typeof item?.masterQrCode === 'string'
                    ? item.masterQrCode === activeMaster.code &&
                      (typeof item?.masterQrUpdatedAt === 'string'
                        ? item.masterQrUpdatedAt === activeMaster.updatedAtIso
                        : true)
                    : scan.ticketCode === activeMaster.code.slice(0, 64));

                if (matchesActiveMaster && activeMaster) {
                  activeMaster.scanCount += 1;
                  activeMaster.lastScannedAtIso = scan.scannedAtIso;
                  activeMaster.lastScannerName = scanner.label;
                  scanner.scanCount += 1;
                }
              } else {
                if (scan.result === 'approved' || scan.result === 'reentry') {
                  const targetTicket = station.tickets.find(
                    (t) => t.code.toUpperCase() === scan.ticketCode.toUpperCase()
                  );
                  if (targetTicket && targetTicket.status !== 'revoked') {
                    targetTicket.status = 'checked_in';
                    targetTicket.checkInCount = Math.max(
                      targetTicket.checkInCount + 1,
                      typeof item.newCheckInCount === 'number' ? item.newCheckInCount : 1
                    );
                    targetTicket.lastCheckedInAt = scan.scannedAtIso;
                    targetTicket.lastScannerName = scanner.label;
                  }
                }
                scanner.scanCount += 1;
              }
            }
            syncedIds.push(scan.id);
          }

          station.updatedAtIso = new Date().toISOString();
          await saveStation(station);

          return {
            status: 200 as const,
            payload: {
              syncedIds,
              masterQr: station.masterQrEnabled ? station.masterQr : null,
              tickets: station.tickets,
              scans: scanner.canViewLiveStats
                ? station.scans.slice(0, 100)
                : station.scans.filter((s) => s.scannerId === scanner.id).slice(0, 50),
            },
          };
        });

        if (outcome.status !== 200) {
          res.status(outcome.status).json({ error: outcome.error });
          return;
        }
        res.json(outcome.payload);
      } catch (err) {
        console.error('scanner sync-scans error:', err);
        res.status(500).json({ error: 'Okumalar senkronize edilemedi.' });
      }
    }
  );
}
