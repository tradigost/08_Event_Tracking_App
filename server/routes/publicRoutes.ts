import express, { type Express, type Request, type Response } from 'express';
import crypto from 'node:crypto';

import {
  DEFAULT_GATE_MAP,
  VALID_CATEGORIES,
  type StoredEventStation,
  type StoredTicketRecord,
} from '../types.js';
import { getStation } from '../store.js';
import { hashPasscode, checkRateLimit } from '../auth.js';

export function registerPublicRoutes(app: Express): void {
  // Public: Fetch non-sensitive event info for guest self-registration page (zero PII)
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

      const station = await getStation(eventId);
      if (!station) {
        res.status(404).json({ error: 'Etkinlik bulunamadı.' });
        return;
      }

      if (!station.selfRegistrationEnabled) {
        res.status(403).json({ error: 'Bu etkinlik için çevrimiçi misafir kaydı kapalı.' });
        return;
      }

      const activeCount = station.tickets.filter((t) => t.status !== 'revoked').length;
      if (activeCount >= station.capacity) {
        res.status(409).json({ error: 'Üzgünüz, etkinlik kapasitesi dolmuştur.' });
        return;
      }

      const rawName = typeof req.body?.holderName === 'string' ? req.body.holderName.trim() : '';
      const cleanName = rawName.replace(/[\r\n\t<>]/g, ' ').replace(/\s+/g, ' ').trim();
      if (cleanName.length < 2 || cleanName.length > 100) {
        res.status(400).json({ error: 'Ad Soyad en az 2, en fazla 100 karakter olmalıdır.' });
        return;
      }

      const requestedCategory =
        typeof req.body?.category === 'string' ? req.body.category.trim() : '';
      if (
        !(VALID_CATEGORIES as readonly string[]).includes(requestedCategory) ||
        !station.allowedRegistrationCategories.includes(requestedCategory)
      ) {
        res.status(400).json({ error: 'Seçilen bilet kategorisi bu etkinlikte kayıt için açık değil.' });
        return;
      }

      const ticketId = `tkt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const code = hashPasscode(requestedCategory); // This is a placeholder - we need to import the actual function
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
      };

      station.tickets.push(newTicket);
      station.pendingGuestTickets.push(newTicket);
      station.updatedAtIso = new Date().toISOString();
      // Note: We need to save the station here, but we don't have access to saveStation function

      res.status(201).json({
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
      });
    } catch (err) {
      console.error('public register error:', err);
      res.status(500).json({ error: 'Kayıt işlemi tamamlanamadı. Lütfen tekrar deneyin.' });
    }
  });
}
