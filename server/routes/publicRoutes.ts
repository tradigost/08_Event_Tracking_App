import { type Express, type Request, type Response } from 'express';
import crypto from 'node:crypto';

import {
  DEFAULT_GATE_MAP,
  VALID_CATEGORIES,
  type StoredTicketRecord,
} from '../types.js';
import {
  MS_FORMS_NONCE_BUFFER_MAX,
  generateUniqueGuestCode,
  generateUniqueMsFormsCode,
  getStation,
  saveStation,
  withStationLock,
} from '../store.js';
import { checkRateLimit } from '../auth.js';

export function registerPublicRoutes(app: Express): void {
  // Public: Fetch non-sensitive event info for guest self-registration & MS Forms QR page (zero PII)
  app.get('/api/public/event/:eventId', async (req: Request, res: Response) => {
    try {
      const eventId = String(req.params.eventId ?? '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(eventId)) {
        res.status(400).json({ error: 'Geçersiz etkinlik bağlantısı.' });
        return;
      }

      const station = await getStation(eventId);
      if (!station) {
        res.status(404).json({
          error: 'Etkinlik bulunamadı veya etkinlik sahibi henüz kayıt sayfasını aktifleştirmedi.',
        });
        return;
      }

      const registeredCount = station.tickets.filter((t) => t.status !== 'revoked').length;
      const remainingCapacity = Math.max(0, station.capacity - registeredCount);
      const msFormsRemainingCount = Math.max(
        0,
        station.msFormsQrLimit - station.msFormsQrGeneratedCount
      );

      res.json({
        eventId: station.eventId,
        eventTitle: station.eventTitle,
        eventVenue: station.eventVenue,
        eventDate: station.eventDate,
        eventCoverKey: station.eventCoverKey,
        capacity: station.capacity,
        registeredCount,
        remainingCapacity,
        selfRegistrationEnabled: station.selfRegistrationEnabled,
        allowedRegistrationCategories: station.allowedRegistrationCategories,
        msFormsQrEnabled: station.msFormsQrEnabled,
        msFormsUrl: station.msFormsQrEnabled ? station.msFormsUrl : '',
        msFormsQrLimit: station.msFormsQrLimit,
        msFormsQrGeneratedCount: station.msFormsQrGeneratedCount,
        msFormsRemainingCount,
        masterQrEnabled: station.masterQrEnabled,
        bulkImportEnabled: station.bulkImportEnabled,
      });
    } catch (err) {
      console.error('public event error:', err);
      res.status(500).json({ error: 'Etkinlik bilgileri alınamadı.' });
    }
  });

  // Public: Self-register a guest and mint an instant QR ticket
  app.post('/api/public/register/:eventId', async (req: Request, res: Response) => {
    try {
      const ip = req.ip || 'unknown';
      if (!checkRateLimit(`guest:${ip}`, 15, 10 * 60 * 1000)) {
        res.status(429).json({
          error: 'Çok fazla kayıt denemesi yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.',
        });
        return;
      }

      const eventId = String(req.params.eventId ?? '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(eventId)) {
        res.status(400).json({ error: 'Geçersiz etkinlik kimliği.' });
        return;
      }

      const rawName = typeof req.body?.holderName === 'string' ? req.body.holderName.trim() : '';
      const cleanName = rawName.replace(/[\r\n\t<>]/g, ' ').replace(/\s+/g, ' ').trim();
      const requestedCategory =
        typeof req.body?.category === 'string' ? req.body.category.trim() : '';

      const outcome = await withStationLock(eventId, async () => {
        const station = await getStation(eventId);
        if (!station) {
          return { status: 404 as const, error: 'Etkinlik bulunamadı.' };
        }

        if (!station.selfRegistrationEnabled) {
          return { status: 403 as const, error: 'Bu etkinlik için çevrimiçi misafir kaydı kapalı.' };
        }

        const activeCount = station.tickets.filter((t) => t.status !== 'revoked').length;
        if (activeCount >= station.capacity) {
          return { status: 409 as const, error: 'Üzgünüz, etkinlik kapasitesi dolmuştur.' };
        }

        if (cleanName.length < 2 || cleanName.length > 100) {
          return {
            status: 400 as const,
            error: 'Ad Soyad en az 2, en fazla 100 karakter olmalıdır.',
          };
        }

        if (
          !(VALID_CATEGORIES as readonly string[]).includes(requestedCategory) ||
          !station.allowedRegistrationCategories.includes(requestedCategory)
        ) {
          return {
            status: 400 as const,
            error: 'Seçilen bilet kategorisi bu etkinlikte kayıt için açık değil.',
          };
        }

        const ticketId = `tkt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
        const code = generateUniqueGuestCode(requestedCategory, station.tickets);
        const newTicket: StoredTicketRecord = {
          id: ticketId,
          eventId: station.eventId,
          ownerId: station.ownerId,
          code,
          holderName: cleanName,
          category: requestedCategory,
          gate: DEFAULT_GATE_MAP[requestedCategory] || 'Ana Giriş',
          status: 'valid',
          checkInCount: 0,
          lastCheckedInAt: '',
          lastScannerName: '',
          syncedToOwner: false,
          issuanceMethod: 'self_register',
        };

        station.tickets.push(newTicket);
        station.pendingGuestTickets.push(newTicket);
        station.updatedAtIso = new Date().toISOString();
        await saveStation(station);

        return {
          status: 201 as const,
          payload: {
            ticket: {
              id: newTicket.id,
              eventId: newTicket.eventId,
              code: newTicket.code,
              holderName: newTicket.holderName,
              category: newTicket.category,
              gate: newTicket.gate,
              status: newTicket.status,
            },
            event: {
              eventId: station.eventId,
              eventTitle: station.eventTitle,
              eventVenue: station.eventVenue,
              eventDate: station.eventDate,
              eventCoverKey: station.eventCoverKey,
            },
          },
        };
      });

      if (outcome.status !== 201) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome.payload);
    } catch (err) {
      console.error('public register error:', err);
      res.status(500).json({ error: 'Kayıt işlemi tamamlanamadı. Lütfen tekrar deneyin.' });
    }
  });

  // Public: One-click MS Forms participant QR generation (no extra fields required)
  app.post('/api/public/ms-forms-qr/:eventId', async (req: Request, res: Response) => {
    try {
      const ip = req.ip || 'unknown';
      if (!checkRateLimit(`msforms:${ip}`, 30, 10 * 60 * 1000)) {
        res.status(429).json({
          error: 'Çok fazla QR üretim denemesi yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.',
        });
        return;
      }

      const eventId = String(req.params.eventId ?? '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(eventId)) {
        res.status(400).json({ error: 'Geçersiz etkinlik kimliği.' });
        return;
      }

      const rawNonce = typeof req.body?.clientNonce === 'string' ? req.body.clientNonce.trim() : '';
      const clientNonce = rawNonce.length >= 1 && rawNonce.length <= 64 ? rawNonce : '';

      const outcome = await withStationLock(eventId, async () => {
        const station = await getStation(eventId);
        if (!station) {
          return { status: 404 as const, error: 'Etkinlik bulunamadı.' };
        }

        if (!station.msFormsQrEnabled) {
          return {
            status: 403 as const,
            error: 'Bu etkinlik için MS Forms ile QR üretimi kapalıdır.',
          };
        }

        // Idempotent retry check BEFORE limit check so retrying the last slot succeeds
        if (clientNonce) {
          const nonces = station.recentMsFormsNonces ?? [];
          const matchedNonce = nonces.find((entry) => entry.nonce === clientNonce);
          if (matchedNonce) {
            const existingTicket = station.tickets.find((t) => t.id === matchedNonce.ticketId);
            if (existingTicket) {
              return {
                status: 200 as const,
                payload: {
                  ticket: {
                    id: existingTicket.id,
                    eventId: existingTicket.eventId,
                    code: existingTicket.code,
                    holderName: existingTicket.holderName,
                    category: existingTicket.category,
                    gate: existingTicket.gate,
                    status: existingTicket.status,
                  },
                  event: {
                    eventId: station.eventId,
                    eventTitle: station.eventTitle,
                    eventVenue: station.eventVenue,
                    eventDate: station.eventDate,
                    eventCoverKey: station.eventCoverKey,
                  },
                  msFormsStats: {
                    generatedCount: station.msFormsQrGeneratedCount,
                    limit: station.msFormsQrLimit,
                    remaining: Math.max(
                      0,
                      station.msFormsQrLimit - station.msFormsQrGeneratedCount
                    ),
                  },
                },
              };
            }
          }
        }

        if (station.msFormsQrGeneratedCount >= station.msFormsQrLimit) {
          return {
            status: 409 as const,
            error: 'Maksimum QR üretim limitine ulaşıldı. Yeni QR üretimi durduruldu.',
          };
        }

        const nextCount = station.msFormsQrGeneratedCount + 1;
        const ticketId = `tkt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
        const code = generateUniqueMsFormsCode(station.tickets);
        const newTicket: StoredTicketRecord = {
          id: ticketId,
          eventId: station.eventId,
          ownerId: station.ownerId,
          code,
          holderName: `MS Forms Katılımcısı #${nextCount}`,
          category: 'Genel Giriş',
          gate: DEFAULT_GATE_MAP['Genel Giriş'] || 'Ana Giriş',
          status: 'valid',
          checkInCount: 0,
          lastCheckedInAt: '',
          lastScannerName: '',
          syncedToOwner: false,
          issuanceMethod: 'ms_forms',
        };

        station.msFormsQrGeneratedCount = nextCount;
        if (clientNonce) {
          const nonces = Array.isArray(station.recentMsFormsNonces)
            ? [...station.recentMsFormsNonces]
            : [];
          nonces.push({ nonce: clientNonce, ticketId });
          station.recentMsFormsNonces = nonces.slice(-MS_FORMS_NONCE_BUFFER_MAX);
        }
        station.tickets.push(newTicket);
        station.pendingGuestTickets.push(newTicket);
        station.updatedAtIso = new Date().toISOString();
        await saveStation(station);

        return {
          status: 201 as const,
          payload: {
            ticket: {
              id: newTicket.id,
              eventId: newTicket.eventId,
              code: newTicket.code,
              holderName: newTicket.holderName,
              category: newTicket.category,
              gate: newTicket.gate,
              status: newTicket.status,
            },
            event: {
              eventId: station.eventId,
              eventTitle: station.eventTitle,
              eventVenue: station.eventVenue,
              eventDate: station.eventDate,
              eventCoverKey: station.eventCoverKey,
            },
            msFormsStats: {
              generatedCount: station.msFormsQrGeneratedCount,
              limit: station.msFormsQrLimit,
              remaining: Math.max(0, station.msFormsQrLimit - station.msFormsQrGeneratedCount),
            },
          },
        };
      });

      if (outcome.status !== 200 && outcome.status !== 201) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(outcome.status).json(outcome.payload);
    } catch (err) {
      console.error('public ms-forms-qr error:', err);
      res.status(500).json({ error: 'QR kodu üretilemedi. Lütfen tekrar deneyin.' });
    }
  });
}
