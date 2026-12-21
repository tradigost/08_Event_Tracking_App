import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface FirebaseAppletConfig {
  projectId: string;
}

export interface StoredScannerRecord {
  id: string;
  eventId: string;
  ownerId: string;
  label: string;
  gateName: string;
  accessCode: string;
  passcodeHash: string;
  canScan: boolean;
  canManualCheckIn: boolean;
  canAllowReEntry: boolean;
  canViewLiveStats: boolean;
  allowedCategories: string[];
  active: boolean;
  scanCount: number;
}

export interface StoredTicketRecord {
  id: string;
  eventId: string;
  ownerId: string;
  code: string;
  holderName: string;
  category: string;
  gate: string;
  status: 'valid' | 'checked_in' | 'revoked';
  checkInCount: number;
  lastCheckedInAt: string;
  lastScannerName: string;
  syncedToOwner?: boolean;
}

export interface StoredScanRecord {
  id: string;
  eventId: string;
  ownerId: string;
  ticketCode: string;
  holderName: string;
  category: string;
  result: 'approved' | 'reentry' | 'duplicate' | 'invalid' | 'unauthorized_gate';
  reason: string;
  scannerId: string;
  scannerName: string;
  gateName: string;
  source: 'camera' | 'manual';
  offlineSynced: boolean;
  scannedAtIso: string;
  syncedToOwner?: boolean;
}

export interface StoredEventStation {
  eventId: string;
  ownerId: string;
  eventTitle: string;
  eventVenue: string;
  eventDate: string;
  eventCoverKey: 'stage' | 'summit' | 'gala';
  capacity: number;
  selfRegistrationEnabled: boolean;
  allowedRegistrationCategories: string[];
  tickets: StoredTicketRecord[];
  scanners: StoredScannerRecord[];
  scans: StoredScanRecord[];
  pendingGuestTickets: StoredTicketRecord[];
  updatedAtIso: string;
}

interface ScannerTokenPayload {
  scannerId: string;
  eventId: string;
  ownerId: string;
  accessCode: string;
  exp: number;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

const VALID_CATEGORIES = ['VIP', 'Genel Giriş', 'Sahne Önü', 'Basın / Ekip'] as const;
const DEFAULT_GATE_MAP: Record<string, string> = {
  VIP: 'VIP Kapısı',
  'Genel Giriş': 'Ana Giriş',
  'Sahne Önü': 'Kuzey Kapısı',
  'Basın / Ekip': 'Basın Kapısı',
};
const CATEGORY_PREFIX_MAP: Record<string, string> = {
  VIP: 'VIP',
  'Genel Giriş': 'GEN',
  'Sahne Önü': 'SHN',
  'Basın / Ekip': 'BSN',
};

const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'station-sync.json');

if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

const SESSION_SECRET =
  process.env.SCANNER_SESSION_SECRET && process.env.SCANNER_SESSION_SECRET.length >= 16
    ? process.env.SCANNER_SESSION_SECRET
    : crypto
        .createHash('sha256')
        .update(process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.APP_URL || 'kapiqr-local-dev-key')
        .digest('hex');

const firebaseConfig: FirebaseAppletConfig = {
  projectId: process.env.VITE_FIREBASE_PROJECT_ID || '',
};

const KV_URL = process.env.KV_REST_API_URL?.replace(/\/+$/, '') || '';
const KV_TOKEN = process.env.KV_REST_API_TOKEN || '';
const USE_REMOTE_KV = Boolean(KV_URL && KV_TOKEN);
const KV_HASH_KEY = 'kapiqr:stations:v2';

// Local disk fallback cache (used in dev & Cloud Run when KV env vars are not set)
let localStationsCache: Record<string, StoredEventStation> | null = null;

function loadLocalStore(): Record<string, StoredEventStation> {
  if (localStationsCache) return localStationsCache;
  let loaded: Record<string, StoredEventStation> = {};
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        loaded = parsed as Record<string, StoredEventStation>;
      }
    }
  } catch (err) {
    console.warn('Station store load skipped:', err instanceof Error ? err.message : String(err));
  }
  localStationsCache = loaded;
  return loaded;
}

function persistLocalStore(store: Record<string, StoredEventStation>): void {
  localStationsCache = store;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Station store persist warning:', err instanceof Error ? err.message : String(err));
  }
}

async function kvCommand<T = unknown>(command: string[]): Promise<T | null> {
  const resp = await fetch(KV_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KV_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  if (!resp.ok) {
    throw new Error(`KV store error (${resp.status})`);
  }
  const data = (await resp.json()) as { result?: T; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }
  return data.result ?? null;
}

function normalizeStation(station: StoredEventStation): StoredEventStation {
  return {
    ...station,
    capacity: typeof station.capacity === 'number' && station.capacity > 0 ? station.capacity : 500,
    selfRegistrationEnabled: Boolean(station.selfRegistrationEnabled),
    allowedRegistrationCategories:
      Array.isArray(station.allowedRegistrationCategories) &&
      station.allowedRegistrationCategories.length > 0
        ? station.allowedRegistrationCategories
        : ['Genel Giriş'],
    tickets: Array.isArray(station.tickets) ? station.tickets : [],
    scanners: Array.isArray(station.scanners) ? station.scanners : [],
    scans: Array.isArray(station.scans) ? station.scans : [],
    pendingGuestTickets: Array.isArray(station.pendingGuestTickets)
      ? station.pendingGuestTickets
      : [],
  };
}

async function getStation(eventId: string): Promise<StoredEventStation | null> {
  if (USE_REMOTE_KV) {
    const raw = await kvCommand<string>(['HGET', KV_HASH_KEY, eventId]);
    if (!raw) return null;
    return normalizeStation(JSON.parse(raw) as StoredEventStation);
  }
  const store = loadLocalStore();
  return store[eventId] ? normalizeStation(store[eventId]) : null;
}

async function getAllStations(): Promise<StoredEventStation[]> {
  if (USE_REMOTE_KV) {
    const rawList = await kvCommand<string[]>(['HVALS', KV_HASH_KEY]);
    if (!Array.isArray(rawList)) return [];
    const results: StoredEventStation[] = [];
    for (const raw of rawList) {
      try {
        results.push(normalizeStation(JSON.parse(raw) as StoredEventStation));
      } catch {
        // skip corrupted entry
      }
    }
    return results;
  }
  const store = loadLocalStore();
  return Object.values(store).map(normalizeStation);
}

async function saveStation(station: StoredEventStation): Promise<void> {
  const normalized = normalizeStation(station);
  if (USE_REMOTE_KV) {
    await kvCommand(['HSET', KV_HASH_KEY, normalized.eventId, JSON.stringify(normalized)]);
    return;
  }
  const store = loadLocalStore();
  store[normalized.eventId] = normalized;
  persistLocalStore(store);
}

// Password hashing via scrypt
export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasscode(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(passcode, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// HMAC-signed scanner Bearer token
function signScannerToken(payload: ScannerTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyScannerToken(token: string): ScannerTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as ScannerTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// Google Firebase ID token verification using Google public x509 certs
let certCache: { certs: Record<string, string>; expiresAt: number } = {
  certs: {},
  expiresAt: 0,
};

async function fetchFirebaseCerts(): Promise<Record<string, string>> {
  if (Date.now() < certCache.expiresAt && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase public certificates');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') ?? '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  certCache = {
    certs,
    expiresAt: Date.now() + maxAgeSec * 1000,
  };
  return certs;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf-8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    if (!firebaseConfig.projectId || payload.aud !== firebaseConfig.projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}`) return null;
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) {
      return null;
    }

    const certs = await fetchFirebaseCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const isValid = verifier.verify(cert, Buffer.from(sigB64, 'base64url'));
    if (!isValid) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

// Per-IP rate limiters (scanner login + public guest registration)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(bucketKey: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(bucketKey);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count += 1;
  return true;
}

interface AuthedOwnerRequest extends Request {
  owner?: VerifiedFirebaseUser;
}

interface AuthedScannerRequest extends Request {
  scannerAuth?: ScannerTokenPayload;
}

async function requireOwnerAuth(
  req: AuthedOwnerRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Yetkilendirme başlığı eksik.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const verified = await verifyFirebaseIdToken(token);
  if (!verified || !verified.emailVerified) {
    res.status(401).json({ error: 'Geçersiz veya doğrulanmamış Google oturumu.' });
    return;
  }
  req.owner = verified;
  next();
}

function requireScannerAuth(
  req: AuthedScannerRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Görevli oturumu bulunamadı.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyScannerToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Görevli oturumu süresi dolmuş veya geçersiz.' });
    return;
  }
  req.scannerAuth = payload;
  next();
}

function generateUniqueGuestCode(category: string, existingTickets: StoredTicketRecord[]): string {
  const used = new Set(existingTickets.map((t) => t.code.toUpperCase()));
  const prefix = CATEGORY_PREFIX_MAP[category] || 'GEN';
  for (let i = 0; i < 60; i++) {
    const randNum = crypto.randomInt(1000, 9999);
    const randHex = crypto.randomBytes(1).toString('hex').toUpperCase();
    const candidate = `KAPI-${prefix}-${randNum}${randHex}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return `KAPI-${prefix}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

export function attachApiRoutes(app: Express): void {
  // Health & storage capability check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storage: USE_REMOTE_KV ? 'kv' : 'local',
    });
  });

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
  app.get(
    '/api/owner/pending-scans/:eventId',
    requireOwnerAuth,
    async (req: AuthedOwnerRequest, res: Response) => {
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
    }
  );

  // Owner: Acknowledge synced remote scans & guest tickets after writing to Firestore
  app.post(
    '/api/owner/ack-scans/:eventId',
    requireOwnerAuth,
    async (req: AuthedOwnerRequest, res: Response) => {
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
    }
  );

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
      };

      station.tickets.push(newTicket);
      station.pendingGuestTickets.push(newTicket);
      station.updatedAtIso = new Date().toISOString();
      await saveStation(station);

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
        },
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
        const station = await getStation(auth.eventId);
        if (!station) {
          res.status(404).json({ error: 'Etkinlik bulunamadı.' });
          return;
        }
        const scanner = station.scanners.find((s) => s.id === auth.scannerId);
        if (!scanner || !scanner.active || !scanner.canScan) {
          res.status(403).json({ error: 'Bu görevli kodu aktif okuma yetkisine sahip değil.' });
          return;
        }

        const incomingItems = Array.isArray(req.body?.items) ? req.body.items : [];
        const syncedIds: string[] = [];

        for (const item of incomingItems) {
          const scan = item?.scan as StoredScanRecord | undefined;
          if (!scan || typeof scan.id !== 'string' || typeof scan.ticketCode !== 'string') {
            continue;
          }
          if (scan.source === 'manual' && !scanner.canManualCheckIn) {
            continue;
          }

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
          syncedIds.push(scan.id);
        }

        station.updatedAtIso = new Date().toISOString();
        await saveStation(station);

        res.json({
          syncedIds,
          tickets: station.tickets,
          scans: scanner.canViewLiveStats
            ? station.scans.slice(0, 100)
            : station.scans.filter((s) => s.scannerId === scanner.id).slice(0, 50),
        });
      } catch (err) {
        console.error('scanner sync-scans error:', err);
        res.status(500).json({ error: 'Okumalar senkronize edilemedi.' });
      }
    }
  );
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));
  attachApiRoutes(app);
  return app;
}
