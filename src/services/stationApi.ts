import type {
  EventCoverKey,
  EventRecord,
  OfflineQueuedScan,
  PublicEventInfo,
  ScanLogRecord,
  ScannerCredential,
  ScannerPermissions,
  ScannerSession,
  TicketCategory,
  TicketRecord,
} from '../types/event';
import { auth } from './firebase';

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
}> {
  const idToken = await getOwnerIdToken();
  const res = await fetch('/api/owner/sync-station', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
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
      tickets: params.tickets,
      scanners: params.scanners,
      scans: params.scans,
    }),
  });
  const data = (await res.json()) as {
    pendingRemoteScans?: ScanLogRecord[];
    pendingGuestTickets?: TicketRecord[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'İstasyon senkronizasyonu başarısız oldu.');
  }
  return {
    pendingRemoteScans: data.pendingRemoteScans ?? [],
    pendingGuestTickets: data.pendingGuestTickets ?? [],
  };
}

export async function fetchPendingRemoteUpdates(eventId: string): Promise<{
  pendingRemoteScans: ScanLogRecord[];
  pendingGuestTickets: TicketRecord[];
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
  };
  return {
    pendingRemoteScans: data.pendingRemoteScans ?? [],
    pendingGuestTickets: data.pendingGuestTickets ?? [],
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
  return data as PublicEventInfo;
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
    error?: string;
  };
  if (!res.ok || !data.session) {
    throw new Error(data.error || 'Görevli girişi başarısız oldu.');
  }
  return {
    session: data.session,
    tickets: data.tickets ?? [],
    scans: data.scans ?? [],
  };
}

export async function refreshScannerManifest(token: string): Promise<{
  scanner: ScannerPermissions;
  tickets: TicketRecord[];
  scans: ScanLogRecord[];
}> {
  const res = await fetch('/api/scanner/manifest', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    scanner?: ScannerPermissions;
    tickets?: TicketRecord[];
    scans?: ScanLogRecord[];
    error?: string;
  };
  if (!res.ok || !data.scanner) {
    throw new Error(data.error || 'Etkinlik listesi güncellenemedi.');
  }
  return {
    scanner: data.scanner,
    tickets: data.tickets ?? [],
    scans: data.scans ?? [],
  };
}

export async function syncScannerOfflineScans(
  token: string,
  items: OfflineQueuedScan[]
): Promise<{
  syncedIds: string[];
  tickets: TicketRecord[];
  scans: ScanLogRecord[];
}> {
  const res = await fetch('/api/scanner/sync-scans', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ items }),
  });
  const data = (await res.json()) as {
    syncedIds?: string[];
    tickets?: TicketRecord[];
    scans?: ScanLogRecord[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Çevrimdışı okumalar senkronize edilemedi.');
  }
  return {
    syncedIds: data.syncedIds ?? [],
    tickets: data.tickets ?? [],
    scans: data.scans ?? [],
  };
}
