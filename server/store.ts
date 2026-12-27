import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  CATEGORY_PREFIX_MAP,
  type StoredEventStation,
  type StoredMasterQrRecord,
  type StoredMsFormsNonce,
  type StoredTicketRecord,
  type StoredTicketingConfig,
} from './types.js';

export const MS_FORMS_URL_MAX = 500;
export const MS_FORMS_LIMIT_MIN = 1;
export const MS_FORMS_LIMIT_MAX = 500000;
export const MS_FORMS_NONCE_BUFFER_MAX = 500;

const stationLocks = new Map<string, Promise<unknown>>();

export function withStationLock<T>(eventId: string, task: () => Promise<T>): Promise<T> {
  const prev = stationLocks.get(eventId) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(task);
  const tail = run.then(
    () => undefined,
    () => undefined
  );
  stationLocks.set(eventId, tail);
  tail.finally(() => {
    if (stationLocks.get(eventId) === tail) {
      stationLocks.delete(eventId);
    }
  });
  return run;
}

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const STORE_PATH = path.resolve(DATA_DIR, 'station-sync.json');

if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

export const KV_URL = process.env.KV_REST_API_URL?.replace(/\/+$/, '') || '';
export const KV_TOKEN = process.env.KV_REST_API_TOKEN || '';
export const USE_REMOTE_KV = Boolean(KV_URL && KV_TOKEN);
export const KV_HASH_KEY = 'kapiqr:stations:v2';

// Local disk fallback cache (used in dev & Cloud Run when KV env vars are not set)
let localStationsCache: Record<string, StoredEventStation> | null = null;

export function loadLocalStore(): Record<string, StoredEventStation> {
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

export function persistLocalStore(store: Record<string, StoredEventStation>): void {
  localStationsCache = store;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Station store persist warning:', err instanceof Error ? err.message : String(err));
  }
}

export async function kvCommand<T = unknown>(command: string[]): Promise<T | null> {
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

export function normalizeMasterQr(raw: unknown): StoredMasterQrRecord | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const candidate = raw as Partial<StoredMasterQrRecord>;
  const code = typeof candidate.code === 'string' ? candidate.code.trim().slice(0, 512) : '';
  if (!code) {
    return null;
  }
  const sourceType = candidate.sourceType === 'image' ? 'image' : 'code';
  const imageName =
    typeof candidate.imageName === 'string' ? candidate.imageName.trim().slice(0, 120) : '';
  const scanCount =
    typeof candidate.scanCount === 'number' && Number.isFinite(candidate.scanCount)
      ? Math.max(0, Math.floor(candidate.scanCount))
      : 0;
  const updatedAtIso =
    typeof candidate.updatedAtIso === 'string' ? candidate.updatedAtIso.trim().slice(0, 40) : '';
  const lastScannedAtIso =
    typeof candidate.lastScannedAtIso === 'string'
      ? candidate.lastScannedAtIso.trim().slice(0, 40)
      : '';
  const lastScannerName =
    typeof candidate.lastScannerName === 'string'
      ? candidate.lastScannerName.trim().slice(0, 80)
      : '';

  return {
    code,
    sourceType,
    imageName,
    scanCount,
    updatedAtIso,
    lastScannedAtIso,
    lastScannerName,
  };
}

function compareIsoTimestamps(a: string, b: string): number {
  if (a === b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const timeA = Date.parse(a);
  const timeB = Date.parse(b);
  if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
    return timeA > timeB ? 1 : -1;
  }
  return a > b ? 1 : -1;
}

export function mergeMasterQrOnSync(
  existing: StoredMasterQrRecord | null,
  incoming: StoredMasterQrRecord | null | undefined
): StoredMasterQrRecord | null {
  const normalizedExisting = normalizeMasterQr(existing);
  if (incoming === undefined) {
    return normalizedExisting;
  }
  if (incoming === null) {
    return null;
  }
  const normalizedIncoming = normalizeMasterQr(incoming);
  if (!normalizedIncoming) {
    return null;
  }

  if (
    normalizedExisting &&
    normalizedExisting.code === normalizedIncoming.code &&
    normalizedExisting.updatedAtIso === normalizedIncoming.updatedAtIso
  ) {
    const cmp = compareIsoTimestamps(
      normalizedIncoming.lastScannedAtIso,
      normalizedExisting.lastScannedAtIso
    );
    const useExistingLastScan = cmp < 0;
    return {
      ...normalizedIncoming,
      scanCount: Math.max(normalizedIncoming.scanCount, normalizedExisting.scanCount),
      lastScannedAtIso: useExistingLastScan
        ? normalizedExisting.lastScannedAtIso
        : normalizedIncoming.lastScannedAtIso,
      lastScannerName: useExistingLastScan
        ? normalizedExisting.lastScannerName
        : normalizedIncoming.lastScannerName || normalizedExisting.lastScannerName,
    };
  }

  return normalizedIncoming;
}

function clampMsFormsLimit(rawLimit: unknown, fallbackCapacity: number): number {
  if (typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit >= MS_FORMS_LIMIT_MIN) {
    return Math.min(MS_FORMS_LIMIT_MAX, Math.max(MS_FORMS_LIMIT_MIN, Math.floor(rawLimit)));
  }
  const base = Number.isFinite(fallbackCapacity) && fallbackCapacity >= 1 ? fallbackCapacity : 100;
  return Math.min(MS_FORMS_LIMIT_MAX, Math.max(MS_FORMS_LIMIT_MIN, Math.floor(base)));
}

function normalizeRecentMsFormsNonces(raw: unknown): StoredMsFormsNonce[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const valid: StoredMsFormsNonce[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as Partial<StoredMsFormsNonce>).nonce === 'string' &&
      typeof (item as Partial<StoredMsFormsNonce>).ticketId === 'string'
    ) {
      const nonce = (item as StoredMsFormsNonce).nonce.trim();
      const ticketId = (item as StoredMsFormsNonce).ticketId.trim();
      if (nonce.length >= 1 && nonce.length <= 64 && ticketId.length > 0) {
        valid.push({ nonce, ticketId });
      }
    }
  }
  return valid.slice(-MS_FORMS_NONCE_BUFFER_MAX);
}

export function mergeTicketingOnSync(
  existing: StoredEventStation | null,
  incoming: Partial<StoredEventStation>,
  resolvedCapacity: number
): StoredTicketingConfig {
  const msFormsQrEnabled =
    typeof incoming.msFormsQrEnabled === 'boolean'
      ? incoming.msFormsQrEnabled
      : Boolean(existing?.msFormsQrEnabled);

  const masterQrEnabled =
    typeof incoming.masterQrEnabled === 'boolean'
      ? incoming.masterQrEnabled
      : existing?.masterQrEnabled ?? true;

  const bulkImportEnabled =
    typeof incoming.bulkImportEnabled === 'boolean'
      ? incoming.bulkImportEnabled
      : existing?.bulkImportEnabled ?? true;

  const msFormsUrl =
    typeof incoming.msFormsUrl === 'string'
      ? incoming.msFormsUrl.trim().slice(0, MS_FORMS_URL_MAX)
      : existing?.msFormsUrl ?? '';

  const fallbackLimit = clampMsFormsLimit(existing?.msFormsQrLimit, resolvedCapacity || 100);
  const msFormsQrLimit =
    typeof incoming.msFormsQrLimit === 'number' &&
    Number.isFinite(incoming.msFormsQrLimit) &&
    incoming.msFormsQrLimit >= MS_FORMS_LIMIT_MIN
      ? clampMsFormsLimit(incoming.msFormsQrLimit, resolvedCapacity || 100)
      : fallbackLimit;

  const existingCount =
    typeof existing?.msFormsQrGeneratedCount === 'number' &&
    Number.isFinite(existing.msFormsQrGeneratedCount)
      ? Math.max(0, Math.floor(existing.msFormsQrGeneratedCount))
      : 0;
  const incomingCount =
    typeof incoming.msFormsQrGeneratedCount === 'number' &&
    Number.isFinite(incoming.msFormsQrGeneratedCount)
      ? Math.max(0, Math.floor(incoming.msFormsQrGeneratedCount))
      : 0;

  return {
    msFormsQrEnabled,
    masterQrEnabled,
    bulkImportEnabled,
    msFormsUrl,
    msFormsQrLimit,
    msFormsQrGeneratedCount: Math.max(existingCount, incomingCount),
  };
}

export function normalizeStation(station: StoredEventStation): StoredEventStation {
  const capacity =
    typeof station.capacity === 'number' && Number.isFinite(station.capacity) && station.capacity > 0
      ? Math.min(MS_FORMS_LIMIT_MAX, Math.floor(station.capacity))
      : 500;
  const msFormsQrGeneratedCount =
    typeof station.msFormsQrGeneratedCount === 'number' &&
    Number.isFinite(station.msFormsQrGeneratedCount)
      ? Math.max(0, Math.floor(station.msFormsQrGeneratedCount))
      : 0;

  return {
    ...station,
    capacity,
    selfRegistrationEnabled: Boolean(station.selfRegistrationEnabled),
    allowedRegistrationCategories:
      Array.isArray(station.allowedRegistrationCategories) &&
      station.allowedRegistrationCategories.length > 0
        ? station.allowedRegistrationCategories
        : ['Genel Giriş'],
    masterQr: normalizeMasterQr(station.masterQr),
    msFormsQrEnabled: Boolean(station.msFormsQrEnabled),
    masterQrEnabled: typeof station.masterQrEnabled === 'boolean' ? station.masterQrEnabled : true,
    bulkImportEnabled:
      typeof station.bulkImportEnabled === 'boolean' ? station.bulkImportEnabled : true,
    msFormsUrl:
      typeof station.msFormsUrl === 'string'
        ? station.msFormsUrl.trim().slice(0, MS_FORMS_URL_MAX)
        : '',
    msFormsQrLimit: clampMsFormsLimit(station.msFormsQrLimit, capacity || 100),
    msFormsQrGeneratedCount,
    recentMsFormsNonces: normalizeRecentMsFormsNonces(station.recentMsFormsNonces),
    tickets: Array.isArray(station.tickets) ? station.tickets : [],
    scanners: Array.isArray(station.scanners) ? station.scanners : [],
    scans: Array.isArray(station.scans) ? station.scans : [],
    pendingGuestTickets: Array.isArray(station.pendingGuestTickets)
      ? station.pendingGuestTickets
      : [],
  };
}

export async function getStation(eventId: string): Promise<StoredEventStation | null> {
  if (USE_REMOTE_KV) {
    const raw = await kvCommand<string>(['HGET', KV_HASH_KEY, eventId]);
    if (!raw) return null;
    return normalizeStation(JSON.parse(raw) as StoredEventStation);
  }
  const store = loadLocalStore();
  return store[eventId] ? normalizeStation(store[eventId]) : null;
}

export async function getAllStations(): Promise<StoredEventStation[]> {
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

export async function saveStation(station: StoredEventStation): Promise<void> {
  const normalized = normalizeStation(station);
  if (USE_REMOTE_KV) {
    await kvCommand(['HSET', KV_HASH_KEY, normalized.eventId, JSON.stringify(normalized)]);
    return;
  }
  const store = loadLocalStore();
  store[normalized.eventId] = normalized;
  persistLocalStore(store);
}

export function generateUniqueGuestCode(category: string, existingTickets: StoredTicketRecord[]): string {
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

export function generateUniqueMsFormsCode(existingTickets: StoredTicketRecord[]): string {
  const used = new Set(existingTickets.map((t) => t.code.toUpperCase()));
  for (let i = 0; i < 60; i++) {
    const randNum = crypto.randomInt(1000, 9999);
    const randHex = crypto.randomBytes(1).toString('hex').toUpperCase();
    const candidate = `KAPI-FRM-${randNum}${randHex}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return `KAPI-FRM-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}
