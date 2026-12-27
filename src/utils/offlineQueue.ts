import type { MasterQrState, OfflineQueuedScan, TicketRecord } from '../types/event';

const QUEUE_KEY_PREFIX = 'kapiqr_offline_queue_v1_';
const MANIFEST_KEY_PREFIX = 'kapiqr_offline_manifest_v1_';
const MASTER_QR_KEY_PREFIX = 'kapiqr_offline_master_qr_v1_';

function safeGetItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadOfflineQueue(eventId: string): OfflineQueuedScan[] {
  const raw = safeGetItem(`${QUEUE_KEY_PREFIX}${eventId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueuedScan[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(eventId: string, items: OfflineQueuedScan[]): void {
  safeSetItem(`${QUEUE_KEY_PREFIX}${eventId}`, JSON.stringify(items));
}

export function enqueueOfflineScan(
  eventId: string,
  item: OfflineQueuedScan
): OfflineQueuedScan[] {
  const existing = loadOfflineQueue(eventId);
  if (existing.some((entry) => entry.scan.id === item.scan.id)) {
    return existing;
  }
  const updated = [...existing, item];
  saveOfflineQueue(eventId, updated);
  return updated;
}

export function removeSyncedFromQueue(
  eventId: string,
  syncedScanIds: string[]
): OfflineQueuedScan[] {
  const idSet = new Set(syncedScanIds);
  const remaining = loadOfflineQueue(eventId).filter((entry) => !idSet.has(entry.scan.id));
  saveOfflineQueue(eventId, remaining);
  return remaining;
}

export function saveOfflineTicketManifest(eventId: string, tickets: TicketRecord[]): void {
  safeSetItem(`${MANIFEST_KEY_PREFIX}${eventId}`, JSON.stringify(tickets));
}

export function loadOfflineTicketManifest(eventId: string): TicketRecord[] {
  const raw = safeGetItem(`${MANIFEST_KEY_PREFIX}${eventId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TicketRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineMasterQrState(
  eventId: string,
  state: MasterQrState | null
): void {
  safeSetItem(`${MASTER_QR_KEY_PREFIX}${eventId}`, JSON.stringify(state));
}

export function loadOfflineMasterQrState(eventId: string): MasterQrState | null {
  const raw = safeGetItem(`${MASTER_QR_KEY_PREFIX}${eventId}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<MasterQrState> | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.code !== 'string' || !parsed.code.trim()) {
      return null;
    }
    return {
      code: parsed.code.trim(),
      sourceType: parsed.sourceType === 'image' ? 'image' : 'code',
      imageName: typeof parsed.imageName === 'string' ? parsed.imageName : '',
      scanCount:
        typeof parsed.scanCount === 'number' && Number.isFinite(parsed.scanCount)
          ? Math.max(0, Math.floor(parsed.scanCount))
          : 0,
      updatedAtIso: typeof parsed.updatedAtIso === 'string' ? parsed.updatedAtIso : '',
      lastScannedAtIso:
        typeof parsed.lastScannedAtIso === 'string' ? parsed.lastScannedAtIso : '',
      lastScannerName:
        typeof parsed.lastScannerName === 'string' ? parsed.lastScannerName : '',
    };
  } catch {
    return null;
  }
}
