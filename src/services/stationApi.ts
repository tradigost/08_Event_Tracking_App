import type {
  EventCoverKey,
  EventRecord,
  EventTicketingConfig,
  MasterQrState,
  OfflineQueuedScan,
  PublicEventInfo,
  ScanLogRecord,
  ScannerCredential,
  ScannerPermissions,
  ScannerSession,
  TicketCategory,
  TicketRecord,
} from '../types/event';
import { getEventMasterQr } from '../utils/masterQr';
import { getEventTicketingConfig } from '../utils/ticketingMethods';
import { auth } from './firebase';

export class StationApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'StationApiError';
    this.status = status;
  }
}

async function getOwnerIdToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Google oturumu açık değil.');
  }
  return user.getIdToken();
}

export async function hashScannerPasscodeOnServer(passcode: string): Promise<string> {
  const idToken = await getOwnerIdToken();
  const res = await fetch('/api/owner/hash-passcode', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ passcode }),
  });
  const data = (await res.json()) as { passcodeHash?: string; error?: string };
  if (!res.ok || !data.passcodeHash) {
    throw new Error(data.error || 'Şifre güvenle oluşturulamadı.');
  }
  return data.passcodeHash;
}

export async function syncEventStationToServer(params: {
  event: EventRecord;
  tickets: TicketRecord[];
  scanners: ScannerCredential[];
  scans: ScanLogRecord[];
}): Promise<{
  pendingRemoteScans: ScanLogRecord[];
  pendingGuestTickets: TicketRecord[];
  masterQr: MasterQrState | null;
  msFormsQrGeneratedCount: number;
  ticketingConfig: EventTicketingConfig;
}> {
  const idToken = await getOwnerIdToken();
  const bodyPayload: Record<string, unknown> = {
    eventId: params.event.id,
    eventTitle: params.event.title,
    eventVenue: params.event.venue,
    eventDate: params.event.eventDate,
    eventCoverKey: params.event.coverKey,
    capacity: params.event.capacity,
    selfRegistrationEnabled: Boolean(params.event.selfRegistrationEnabled),
    allowedRegistrationCategories:
      params.event.allowedRegistrationCategories &&
      params.event.allowedRegistrationCategories.length > 0
        ? params.event.allowedRegistrationCategories
        : ['Genel Giriş'],
    masterQr: getEventMasterQr(params.event),
    tickets: params.tickets,
    scanners: params.scanners,
    scans: params.scans,
  };

  // Only include ticketing config fields when explicitly defined so server state is never overwritten with defaults
  if (params.event.msFormsQrEnabled !== undefined) {
    bodyPayload.msFormsQrEnabled = params.event.msFormsQrEnabled;
  }
  if (params.event.masterQrEnabled !== undefined) {
    bodyPayload.masterQrEnabled = params.event.masterQrEnabled;
  }
  if (params.event.bulkImportEnabled !== undefined) {
    bodyPayload.bulkImportEnabled = params.event.bulkImportEnabled;
  }
  if (params.event.msFormsUrl !== undefined) {
    bodyPayload.msFormsUrl = params.event.msFormsUrl;
  }
  if (params.event.msFormsQrLimit !== undefined) {
    bodyPayload.msFormsQrLimit = params.event.msFormsQrLimit;
  }
  if (params.event.msFormsQrGeneratedCount !== undefined) {
    bodyPayload.msFormsQrGeneratedCount = params.event.msFormsQrGeneratedCount;
  }

  const res = await fetch('/api/owner/sync-station', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(bodyPayload),
  });
  const data = (await res.json()) as {
    pendingRemoteScans?: ScanLogRecord[];
    pendingGuestTickets?: TicketRecord[];
    masterQr?: MasterQrState | null;
    msFormsQrGeneratedCount?: number;
    ticketingConfig?: Partial<EventTicketingConfig>;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'İstasyon senkronizasyonu başarısız oldu.');
  }

  const fallbackConfig = getEventTicketingConfig(params.event);
  const rawTicketing = data.ticketingConfig;
  const parsedCount =
    typeof data.msFormsQrGeneratedCount === 'number' &&
    Number.isFinite(data.msFormsQrGeneratedCount)
      ? Math.max(0, Math.floor(data.msFormsQrGeneratedCount))
      : typeof rawTicketing?.msFormsQrGeneratedCount === 'number' &&
          Number.isFinite(rawTicketing.msFormsQrGeneratedCount)
        ? Math.max(0, Math.floor(rawTicketing.msFormsQrGeneratedCount))
        : fallbackConfig.msFormsQrGeneratedCount;

  const ticketingConfig: EventTicketingConfig = {
    msFormsQrEnabled:
      typeof rawTicketing?.msFormsQrEnabled === 'boolean'
        ? rawTicketing.msFormsQrEnabled
        : fallbackConfig.msFormsQrEnabled,
    masterQrEnabled:
      typeof rawTicketing?.masterQrEnabled === 'boolean'
        ? rawTicketing.masterQrEnabled
        : fallbackConfig.masterQrEnabled,
    bulkImportEnabled:
      typeof rawTicketing?.bulkImportEnabled === 'boolean'
        ? rawTicketing.bulkImportEnabled
        : fallbackConfig.bulkImportEnabled,
    msFormsUrl:
      typeof rawTicketing?.msFormsUrl === 'string'
        ? rawTicketing.msFormsUrl
        : fallbackConfig.msFormsUrl,
    msFormsQrLimit:
      typeof rawTicketing?.msFormsQrLimit === 'number' &&
      Number.isFinite(rawTicketing.msFormsQrLimit)
        ? rawTicketing.msFormsQrLimit
        : fallbackConfig.msFormsQrLimit,
    msFormsQrGeneratedCount: Math.max(parsedCount, fallbackConfig.msFormsQrGeneratedCount),
  };

  return {
    pendingRemoteScans: data.pendingRemoteScans ?? [],
    pendingGuestTickets: data.pendingGuestTickets ?? [],
    masterQr: data.masterQr ?? null,
    msFormsQrGeneratedCount: ticketingConfig.msFormsQrGeneratedCount,
    ticketingConfig,
  };
}

export async function fetchPendingRemoteUpdates(eventId: string): Promise<{
  pendingRemoteScans: ScanLogRecord[];
  pendingGuestTickets: TicketRecord[];
  msFormsQrGeneratedCount?: number;
}> {
  const idToken = await getOwnerIdToken();
  const res = await fetch(`/api/owner/pending-scans/${encodeURIComponent(eventId)}`, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!res.ok) {
    return { pendingRemoteScans: [], pendingGuestTickets: [] };
  }
  const data = (await res.json()) as {
    pendingRemoteScans?: ScanLogRecord[];
    pendingGuestTickets?: TicketRecord[];
    msFormsQrGeneratedCount?: number;
  };
  return {
    pendingRemoteScans: data.pendingRemoteScans ?? [],
    pendingGuestTickets: data.pendingGuestTickets ?? [],
    ...(typeof data.msFormsQrGeneratedCount === 'number' &&
    Number.isFinite(data.msFormsQrGeneratedCount)
      ? { msFormsQrGeneratedCount: Math.max(0, Math.floor(data.msFormsQrGeneratedCount)) }
      : {}),
  };
}

export async function acknowledgeRemoteUpdates(
  eventId: string,
  scanIds: string[],
  guestTicketIds: string[] = []
): Promise<void> {
  if (scanIds.length === 0 && guestTicketIds.length === 0) return;
  const idToken = await getOwnerIdToken();
  await fetch(`/api/owner/ack-scans/${encodeURIComponent(eventId)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ scanIds, guestTicketIds }),
  });
}

export async function fetchPublicEventInfo(eventId: string): Promise<PublicEventInfo> {
  const res = await fetch(`/api/public/event/${encodeURIComponent(eventId)}`);
  const data = (await res.json()) as Partial<PublicEventInfo> & { error?: string };
  if (!res.ok || !data.eventId) {
    throw new Error(data.error || 'Etkinlik bilgileri bulunamadı.');
  }

  const msFormsQrLimit =
    typeof data.msFormsQrLimit === 'number' && Number.isFinite(data.msFormsQrLimit)
      ? Math.max(1, Math.floor(data.msFormsQrLimit))
      : typeof data.capacity === 'number' && Number.isFinite(data.capacity) && data.capacity > 0
        ? Math.floor(data.capacity)
        : 100;
  const msFormsQrGeneratedCount =
    typeof data.msFormsQrGeneratedCount === 'number' &&
    Number.isFinite(data.msFormsQrGeneratedCount)
      ? Math.max(0, Math.floor(data.msFormsQrGeneratedCount))
      : 0;
  const msFormsRemainingCount =
    typeof data.msFormsRemainingCount === 'number' && Number.isFinite(data.msFormsRemainingCount)
      ? Math.max(0, Math.floor(data.msFormsRemainingCount))
      : Math.max(0, msFormsQrLimit - msFormsQrGeneratedCount);

  return {
    eventId: data.eventId,
    eventTitle: data.eventTitle ?? '',
    eventVenue: data.eventVenue ?? '',
    eventDate: data.eventDate ?? '',
    eventCoverKey: data.eventCoverKey ?? 'stage',
    capacity: data.capacity ?? 100,
    registeredCount: data.registeredCount ?? 0,
    remainingCapacity: data.remainingCapacity ?? 0,
    selfRegistrationEnabled: Boolean(data.selfRegistrationEnabled),
    allowedRegistrationCategories:
      Array.isArray(data.allowedRegistrationCategories) &&
      data.allowedRegistrationCategories.length > 0
        ? data.allowedRegistrationCategories
        : ['Genel Giriş'],
    msFormsQrEnabled: Boolean(data.msFormsQrEnabled),
    msFormsUrl:
      Boolean(data.msFormsQrEnabled) && typeof data.msFormsUrl === 'string'
        ? data.msFormsUrl
        : '',
    msFormsQrLimit,
    msFormsQrGeneratedCount,
    msFormsRemainingCount,
    masterQrEnabled: data.masterQrEnabled ?? true,
    bulkImportEnabled: data.bulkImportEnabled ?? true,
  };
}

export interface GuestRegisteredTicketResponse {
  ticket: {
    id: string;
    eventId: string;
    code: string;
    holderName: string;
    category: TicketCategory;
    gate: string;
    status: 'valid';
  };
  event: {
    eventId: string;
    eventTitle: string;
    eventVenue: string;
    eventDate: string;
    eventCoverKey: EventCoverKey;
  };
}

export interface MsFormsQrPassResponse extends GuestRegisteredTicketResponse {
  msFormsStats: {
    generatedCount: number;
    limit: number;
    remaining: number;
  };
}

function getMsFormsHttpErrorFallback(status: number): string {
  switch (status) {
    case 403:
      return 'Bu etkinlik için MS Forms ile QR üretimi kapalıdır.';
    case 404:
      return 'Etkinlik bulunamadı.';
    case 409:
      return 'Maksimum QR üretim limitine ulaşıldı. Yeni QR üretimi durduruldu.';
    case 429:
      return 'Çok fazla QR üretim denemesi yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.';
    default:
      return 'QR kodu üretilemedi. Lütfen tekrar deneyin.';
  }
}

export async function generateMsFormsQrPass(
  eventId: string,
  clientNonce?: string
): Promise<MsFormsQrPassResponse> {
  const res = await fetch(`/api/public/ms-forms-qr/${encodeURIComponent(eventId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      clientNonce && clientNonce.trim().length > 0
        ? { clientNonce: clientNonce.trim() }
        : {}
    ),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<MsFormsQrPassResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ticket || !data.event || !data.msFormsStats) {
    const message = data.error || getMsFormsHttpErrorFallback(res.status);
    throw new StationApiError(message, res.status);
  }
  return data as MsFormsQrPassResponse;
}

export async function registerGuestForEvent(params: {
  eventId: string;
  holderName: string;
  category: TicketCategory;
}): Promise<GuestRegisteredTicketResponse> {
  const res = await fetch(`/api/public/register/${encodeURIComponent(params.eventId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      holderName: params.holderName.trim(),
      category: params.category,
    }),
  });
  const data = (await res.json()) as Partial<GuestRegisteredTicketResponse> & { error?: string };
  if (!res.ok || !data.ticket || !data.event) {
    throw new Error(data.error || 'Kayıt işlemi tamamlanamadı.');
  }
  return data as GuestRegisteredTicketResponse;
}

export async function loginWithScannerCode(params: {
  accessCode: string;
  passcode: string;
}): Promise<{
  session: ScannerSession;
  tickets: TicketRecord[];
  scans: ScanLogRecord[];
  masterQr: MasterQrState | null;
}> {
  const res = await fetch('/api/scanner/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accessCode: params.accessCode.trim().toUpperCase(),
      passcode: params.passcode.trim(),
    }),
  });
  const data = (await res.json()) as {
    session?: ScannerSession;
    tickets?: TicketRecord[];
    scans?: ScanLogRecord[];
    masterQr?: MasterQrState | null;
    error?: string;
  };
  if (!res.ok || !data.session) {
    throw new Error(data.error || 'Görevli girişi başarısız oldu.');
  }
  const masterQr = data.masterQr ?? data.session.masterQr ?? null;
  return {
    session: {
      ...data.session,
      masterQr,
    },
    tickets: data.tickets ?? [],
    scans: data.scans ?? [],
    masterQr,
  };
}

export async function refreshScannerManifest(token: string): Promise<{
  scanner: ScannerPermissions;
  tickets: TicketRecord[];
  scans: ScanLogRecord[];
  masterQr: MasterQrState | null;
}> {
  const res = await fetch('/api/scanner/manifest', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    scanner?: ScannerPermissions;
    tickets?: TicketRecord[];
    scans?: ScanLogRecord[];
    masterQr?: MasterQrState | null;
    error?: string;
  };
  if (!res.ok || !data.scanner) {
    throw new Error(data.error || 'Etkinlik listesi güncellenemedi.');
  }
  return {
    scanner: data.scanner,
    tickets: data.tickets ?? [],
    scans: data.scans ?? [],
    masterQr: data.masterQr ?? null,
  };
}

export async function syncScannerOfflineScans(
  token: string,
  items: OfflineQueuedScan[]
): Promise<{
  syncedIds: string[];
  tickets: TicketRecord[];
  scans: ScanLogRecord[];
  masterQr: MasterQrState | null;
}> {
  const payloadItems = items.map((item) => ({
    scan: item.scan,
    ticketId: item.ticketId,
    newCheckInCount: item.newCheckInCount,
    queuedAtIso: item.queuedAtIso,
    ...(item.isMasterQr !== undefined ? { isMasterQr: item.isMasterQr } : {}),
    ...(item.masterQrCode !== undefined ? { masterQrCode: item.masterQrCode } : {}),
    ...(item.masterQrUpdatedAt !== undefined
      ? { masterQrUpdatedAt: item.masterQrUpdatedAt }
      : {}),
  }));
  const res = await fetch('/api/scanner/sync-scans', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ items: payloadItems }),
  });
  const data = (await res.json()) as {
    syncedIds?: string[];
    tickets?: TicketRecord[];
    scans?: ScanLogRecord[];
    masterQr?: MasterQrState | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Çevrimdışı okumalar senkronize edilemedi.');
  }
  return {
    syncedIds: data.syncedIds ?? [],
    tickets: data.tickets ?? [],
    scans: data.scans ?? [],
    masterQr: data.masterQr ?? null,
  };
}

export async function resetEventScansOnServer(eventId: string): Promise<{
  ok: boolean;
  resetTicketCount: number;
  clearedScanCount: number;
  masterQr: MasterQrState | null;
}> {
  const idToken = await getOwnerIdToken();
  const res = await fetch(`/api/owner/reset-scans/${encodeURIComponent(eventId)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    resetTicketCount?: number;
    clearedScanCount?: number;
    masterQr?: MasterQrState | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Sunucudaki okuma sayaçları sıfırlanamadı.');
  }
  return {
    ok: Boolean(data.ok),
    resetTicketCount: data.resetTicketCount ?? 0,
    clearedScanCount: data.clearedScanCount ?? 0,
    masterQr: data.masterQr ?? null,
  };
}
