import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  CATEGORY_PREFIX_MAP,
  type StoredEventStation,
  type StoredTicketRecord,
} from './types.js';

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

export function normalizeStation(station: StoredEventStation): StoredEventStation {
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
