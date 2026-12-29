import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BLUEPRINT_LIMITS,
  type EventCoverKey,
  type EventRecord,
  type EventStatus,
  type MasterQrSourceType,
  type ScanLogRecord,
  type ScannerCredential,
  type TicketCategory,
  type TicketRecord,
  type TicketStatus,
} from '../types/event';
import { generateDeterministicId } from '../utils/checkInEngine';
import { db, handleFirestoreError, OperationType } from './firebase';
import { DEFAULT_TICKET_FETCH_LIMIT, clampTicketFetchLimit } from '../utils/ticketPagination';

export function subscribeOwnerEvents(
  ownerId: string,
  onData: (events: EventRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'events';
  const q = query(
    collection(db, path),
    where('ownerId', '==', ownerId),
    limit(25)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as EventRecord);
      items.sort((a, b) => b.eventDate.localeCompare(a.eventDate));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeEventTickets(
  ownerId: string,
  eventId: string,
  onData: (tickets: TicketRecord[]) => void,
  onError?: (err: Error) => void,
  maxLimit = DEFAULT_TICKET_FETCH_LIMIT
): Unsubscribe {
  const path = `events/${eventId}/tickets`;
  const clampedLimit = clampTicketFetchLimit(maxLimit);
  const q = query(
    collection(db, 'events', eventId, 'tickets'),
    where('ownerId', '==', ownerId),
    limit(clampedLimit)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as TicketRecord);
      items.sort((a, b) => a.code.localeCompare(b.code));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeEventScanners(
  ownerId: string,
  eventId: string,
  onData: (scanners: ScannerCredential[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `events/${eventId}/scanners`;
  const q = query(
    collection(db, 'events', eventId, 'scanners'),
    where('ownerId', '==', ownerId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as ScannerCredential);
      items.sort((a, b) => a.label.localeCompare(b.label, 'tr'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeEventScans(
  ownerId: string,
  eventId: string,
  onData: (scans: ScanLogRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `events/${eventId}/scans`;
  const q = query(
    collection(db, 'events', eventId, 'scans'),
    where('ownerId', '==', ownerId),
    orderBy('scannedAtIso', 'desc'),
    limit(300)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as ScanLogRecord);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function createEventDoc(params: {
  ownerId: string;
  ownerEmail: string;
  title: string;
  venue: string;
  eventDate: string;
  capacity: number;
  coverKey: EventCoverKey;
}): Promise<EventRecord> {
  const id = generateDeterministicId('evt');
  const path = `events/${id}`;
  const payload = {
    id,
    ownerId: params.ownerId,
    ownerEmail: params.ownerEmail.slice(0, 160),
    title: params.title.trim().slice(0, BLUEPRINT_LIMITS.TITLE_MAX),
    venue: params.venue.trim().slice(0, BLUEPRINT_LIMITS.VENUE_MAX),
    eventDate: params.eventDate.trim().slice(0, 40),
    capacity: Math.max(1, Math.min(BLUEPRINT_LIMITS.CAPACITY_MAX, Math.round(params.capacity))),
    coverKey: params.coverKey,
    status: 'active' as EventStatus,
    driveBackupEnabled: false,
    driveFolderId: '',
    lastDriveBackupAt: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'events', id), payload);
    return payload as unknown as EventRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEventDriveSettings(
  eventId: string,
  settings: {
    driveBackupEnabled: boolean;
    driveFolderId: string;
    lastDriveBackupAt: string;
  }
): Promise<void> {
  const path = `events/${eventId}`;
  try {
    await updateDoc(doc(db, 'events', eventId), {
      driveBackupEnabled: settings.driveBackupEnabled,
      driveFolderId: settings.driveFolderId.slice(0, 128),
      lastDriveBackupAt: settings.lastDriveBackupAt.slice(0, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateEventRegistrationSettings(
  eventId: string,
  settings: {
    selfRegistrationEnabled: boolean;
    allowedRegistrationCategories: TicketCategory[];
  }
): Promise<void> {
  const path = `events/${eventId}`;
  const validCategories: TicketCategory[] =
    settings.allowedRegistrationCategories.length > 0
      ? settings.allowedRegistrationCategories
      : ['Genel Giriş'];
  try {
    await updateDoc(doc(db, 'events', eventId), {
      selfRegistrationEnabled: settings.selfRegistrationEnabled,
      allowedRegistrationCategories: validCategories,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateEventSheetsSettings(
  eventId: string,
  settings: {
    sheetsSyncEnabled: boolean;
    spreadsheetId: string;
    spreadsheetUrl: string;
    lastSheetsSyncAt: string;
  }
): Promise<void> {
  const path = `events/${eventId}`;
  try {
    await updateDoc(doc(db, 'events', eventId), {
      sheetsSyncEnabled: settings.sheetsSyncEnabled,
      spreadsheetId: settings.spreadsheetId.slice(0, 128),
      spreadsheetUrl: settings.spreadsheetUrl.slice(0, 300),
      lastSheetsSyncAt: settings.lastSheetsSyncAt.slice(0, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function isPermissionDeniedFirestoreError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const maybeCode = (error as { code?: unknown }).code;
  if (typeof maybeCode === 'string' && maybeCode.toLowerCase().includes('permission-denied')) {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();
  return (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions')
  );
}

/**
 * Best-effort, non-fatal Firestore write for event ticketing methods & MS Forms settings.
 * Station Backend + localStorage remain the primary durable layer if firestore.rules
 * has not yet whitelisted the new fields.
 */
export async function updateEventTicketingSettingsDoc(
  eventId: string,
  settings: {
    msFormsQrEnabled?: boolean;
    masterQrEnabled?: boolean;
    bulkImportEnabled?: boolean;
    msFormsUrl?: string;
    msFormsQrLimit?: number;
    msFormsQrGeneratedCount?: number;
  }
): Promise<boolean> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (settings.msFormsQrEnabled !== undefined) {
    payload.msFormsQrEnabled = settings.msFormsQrEnabled;
  }
  if (settings.masterQrEnabled !== undefined) {
    payload.masterQrEnabled = settings.masterQrEnabled;
  }
  if (settings.bulkImportEnabled !== undefined) {
    payload.bulkImportEnabled = settings.bulkImportEnabled;
  }
  if (settings.msFormsUrl !== undefined) {
    payload.msFormsUrl = settings.msFormsUrl.trim().slice(0, BLUEPRINT_LIMITS.MS_FORMS_URL_MAX);
  }
  if (
    settings.msFormsQrLimit !== undefined &&
    Number.isFinite(settings.msFormsQrLimit)
  ) {
    payload.msFormsQrLimit = Math.min(
      BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MAX,
      Math.max(BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MIN, Math.floor(settings.msFormsQrLimit))
    );
  }
  if (
    settings.msFormsQrGeneratedCount !== undefined &&
    Number.isFinite(settings.msFormsQrGeneratedCount)
  ) {
    payload.msFormsQrGeneratedCount = Math.max(0, Math.floor(settings.msFormsQrGeneratedCount));
  }

  try {
    await updateDoc(doc(db, 'events', eventId), payload);
    return true;
  } catch (error) {
    if (isPermissionDeniedFirestoreError(error)) {
      console.warn(
        `Firestore ticketing settings write skipped (permission-denied) for events/${eventId}:`,
        error instanceof Error ? error.message : String(error)
      );
    } else {
      console.warn(
        `Firestore ticketing settings write skipped for events/${eventId}:`,
        error instanceof Error ? error.message : String(error)
      );
    }
    return false;
  }
}

/**
 * Best-effort, non-fatal Firestore write for the MS Forms QR generated counter.
 */
export async function updateEventMsFormsStatsDoc(
  eventId: string,
  msFormsQrGeneratedCount: number
): Promise<boolean> {
  try {
    await updateDoc(doc(db, 'events', eventId), {
      msFormsQrGeneratedCount: Math.max(0, Math.floor(msFormsQrGeneratedCount)),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    if (isPermissionDeniedFirestoreError(error)) {
      console.warn(
        `Firestore MS Forms stats write skipped (permission-denied) for events/${eventId}:`,
        error instanceof Error ? error.message : String(error)
      );
    } else {
      console.warn(
        `Firestore MS Forms stats write skipped for events/${eventId}:`,
        error instanceof Error ? error.message : String(error)
      );
    }
    return false;
  }
}

export async function updateEventMasterQrDoc(
  eventId: string,
  params: {
    code: string;
    sourceType: MasterQrSourceType;
    imageName: string;
    preserveCount?: boolean;
    currentScanCount?: number;
    currentLastScannedAt?: string;
    currentLastScannerName?: string;
  }
): Promise<string> {
  const path = `events/${eventId}`;
  const nowIso = new Date().toISOString().slice(0, 40);
  const normalizedCode = params.code.trim().slice(0, BLUEPRINT_LIMITS.MASTER_QR_CODE_MAX);
  const normalizedImageName = params.imageName
    .trim()
    .slice(0, BLUEPRINT_LIMITS.MASTER_QR_IMAGE_NAME_MAX);

  const payload: Record<string, unknown> = {
    masterQrCode: normalizedCode,
    masterQrSourceType: params.sourceType,
    masterQrImageName: normalizedImageName,
    masterQrUpdatedAt: nowIso,
    updatedAt: serverTimestamp(),
  };

  if (params.preserveCount === true) {
    if (typeof params.currentScanCount === 'number' && Number.isFinite(params.currentScanCount)) {
      payload.masterQrScanCount = Math.max(0, Math.floor(params.currentScanCount));
    }
    if (typeof params.currentLastScannedAt === 'string') {
      payload.masterQrLastScannedAt = params.currentLastScannedAt.slice(0, 40);
    }
    if (typeof params.currentLastScannerName === 'string') {
      payload.masterQrLastScannerName = params.currentLastScannerName.slice(
        0,
        BLUEPRINT_LIMITS.SCANNER_LABEL_MAX
      );
    }
  } else {
    payload.masterQrScanCount = 0;
    payload.masterQrLastScannedAt = '';
    payload.masterQrLastScannerName = '';
  }

  try {
    await updateDoc(doc(db, 'events', eventId), payload);
    return nowIso;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function clearEventMasterQrDoc(eventId: string): Promise<void> {
  const path = `events/${eventId}`;
  const nowIso = new Date().toISOString().slice(0, 40);
  try {
    await updateDoc(doc(db, 'events', eventId), {
      masterQrCode: '',
      masterQrImageName: '',
      masterQrScanCount: 0,
      masterQrUpdatedAt: nowIso,
      masterQrLastScannedAt: '',
      masterQrLastScannerName: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function incrementMasterQrScanCountDoc(
  eventId: string,
  params: {
    scannedAtIso: string;
    scannerName: string;
  }
): Promise<void> {
  const path = `events/${eventId}`;
  try {
    await updateDoc(doc(db, 'events', eventId), {
      masterQrScanCount: increment(1),
      masterQrLastScannedAt: params.scannedAtIso.slice(0, 40),
      masterQrLastScannerName: params.scannerName.slice(0, BLUEPRINT_LIMITS.SCANNER_LABEL_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchCreateImportedTickets(
  eventId: string,
  ownerId: string,
  rows: Array<{
    code: string;
    holderName: string;
    category: TicketCategory;
    gate: string;
  }>
): Promise<number> {
  if (rows.length === 0) return 0;
  const CHUNK_SIZE = 400;
  let written = 0;

  try {
    for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
      const slice = rows.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of slice) {
        const id = generateDeterministicId('tkt');
        batch.set(doc(db, 'events', eventId, 'tickets', id), {
          id,
          eventId,
          ownerId,
          code: item.code.trim().toUpperCase().slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX),
          holderName: item.holderName.trim().slice(0, BLUEPRINT_LIMITS.HOLDER_NAME_MAX),
          category: item.category,
          gate: item.gate.trim().slice(0, BLUEPRINT_LIMITS.GATE_MAX),
          status: 'valid' as TicketStatus,
          checkInCount: 0,
          lastCheckedInAt: '',
          lastScannerName: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      written += slice.length;
    }
    return written;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `events/${eventId}/tickets`);
  }
}

export async function upsertGuestTicketDoc(params: {
  id: string;
  eventId: string;
  ownerId: string;
  code: string;
  holderName: string;
  category: TicketCategory;
  gate: string;
}): Promise<void> {
  const path = `events/${params.eventId}/tickets/${params.id}`;
  try {
    await setDoc(doc(db, 'events', params.eventId, 'tickets', params.id), {
      id: params.id,
      eventId: params.eventId,
      ownerId: params.ownerId,
      code: params.code.trim().toUpperCase().slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX),
      holderName: params.holderName.trim().slice(0, BLUEPRINT_LIMITS.HOLDER_NAME_MAX),
      category: params.category,
      gate: params.gate.trim().slice(0, BLUEPRINT_LIMITS.GATE_MAX),
      status: 'valid' as TicketStatus,
      checkInCount: 0,
      lastCheckedInAt: '',
      lastScannerName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createTicketDoc(params: {
  eventId: string;
  ownerId: string;
  code: string;
  holderName: string;
  category: TicketCategory;
  gate: string;
}): Promise<TicketRecord> {
  const id = generateDeterministicId('tkt');
  const path = `events/${params.eventId}/tickets/${id}`;
  const payload = {
    id,
    eventId: params.eventId,
    ownerId: params.ownerId,
    code: params.code.trim().toUpperCase().slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX),
    holderName: params.holderName.trim().slice(0, BLUEPRINT_LIMITS.HOLDER_NAME_MAX),
    category: params.category,
    gate: params.gate.trim().slice(0, BLUEPRINT_LIMITS.GATE_MAX),
    status: 'valid' as TicketStatus,
    checkInCount: 0,
    lastCheckedInAt: '',
    lastScannerName: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'events', params.eventId, 'tickets', id), payload);
    return payload as unknown as TicketRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function batchCreateStarterTickets(
  eventId: string,
  ownerId: string
): Promise<void> {
  const starters: Array<{
    code: string;
    holderName: string;
    category: TicketCategory;
    gate: string;
  }> = [
    { code: 'KAPI-VIP-1001', holderName: 'Selin Demirtaş', category: 'VIP', gate: 'VIP Kapısı' },
    { code: 'KAPI-VIP-1002', holderName: 'Kerem Aydın', category: 'VIP', gate: 'VIP Kapısı' },
    { code: 'KAPI-SHN-2001', holderName: 'Defne Koçak', category: 'Sahne Önü', gate: 'Kuzey Kapısı' },
    { code: 'KAPI-SHN-2002', holderName: 'Emre Karaca', category: 'Sahne Önü', gate: 'Kuzey Kapısı' },
    { code: 'KAPI-GEN-3001', holderName: 'Zeynep Aksoy', category: 'Genel Giriş', gate: 'Ana Giriş' },
    { code: 'KAPI-GEN-3002', holderName: 'Burak Özkan', category: 'Genel Giriş', gate: 'Ana Giriş' },
    { code: 'KAPI-GEN-3003', holderName: 'Merve Şahin', category: 'Genel Giriş', gate: 'Ana Giriş' },
    { code: 'KAPI-BSN-4001', holderName: 'Caner Yıldız', category: 'Basın / Ekip', gate: 'Basın Kapısı' },
  ];

  const batch = writeBatch(db);
  for (const item of starters) {
    const id = generateDeterministicId('tkt');
    batch.set(doc(db, 'events', eventId, 'tickets', id), {
      id,
      eventId,
      ownerId,
      code: item.code,
      holderName: item.holderName,
      category: item.category,
      gate: item.gate,
      status: 'valid',
      checkInCount: 0,
      lastCheckedInAt: '',
      lastScannerName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `events/${eventId}/tickets`);
  }
}

export async function updateTicketCheckInDoc(
  eventId: string,
  ticketId: string,
  updates: {
    status: TicketStatus;
    checkInCount: number;
    lastCheckedInAt: string;
    lastScannerName: string;
  }
): Promise<void> {
  const path = `events/${eventId}/tickets/${ticketId}`;
  try {
    await updateDoc(doc(db, 'events', eventId, 'tickets', ticketId), {
      status: updates.status,
      checkInCount: updates.checkInCount,
      lastCheckedInAt: updates.lastCheckedInAt.slice(0, 40),
      lastScannerName: updates.lastScannerName.slice(0, BLUEPRINT_LIMITS.SCANNER_LABEL_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTicketStatusDoc(
  eventId: string,
  ticketId: string,
  status: TicketStatus
): Promise<void> {
  const path = `events/${eventId}/tickets/${ticketId}`;
  try {
    await updateDoc(doc(db, 'events', eventId, 'tickets', ticketId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTicketDoc(eventId: string, ticketId: string): Promise<void> {
  const path = `events/${eventId}/tickets/${ticketId}`;
  try {
    await deleteDoc(doc(db, 'events', eventId, 'tickets', ticketId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createScannerDoc(params: {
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
  allowedCategories: TicketCategory[];
}): Promise<ScannerCredential> {
  const id = generateDeterministicId('scn');
  const path = `events/${params.eventId}/scanners/${id}`;
  const payload = {
    id,
    eventId: params.eventId,
    ownerId: params.ownerId,
    label: params.label.trim().slice(0, BLUEPRINT_LIMITS.SCANNER_LABEL_MAX),
    gateName: params.gateName.trim().slice(0, BLUEPRINT_LIMITS.GATE_MAX),
    accessCode: params.accessCode.trim().toUpperCase().slice(0, BLUEPRINT_LIMITS.ACCESS_CODE_MAX),
    passcodeHash: params.passcodeHash.slice(0, 200),
    canScan: params.canScan,
    canManualCheckIn: params.canManualCheckIn,
    canAllowReEntry: params.canAllowReEntry,
    canViewLiveStats: params.canViewLiveStats,
    allowedCategories: params.allowedCategories,
    active: true,
    scanCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'events', params.eventId, 'scanners', id), payload);
    return payload as unknown as ScannerCredential;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateScannerPermissionsDoc(
  eventId: string,
  scannerId: string,
  updates: Partial<{
    label: string;
    gateName: string;
    passcodeHash: string;
    canScan: boolean;
    canManualCheckIn: boolean;
    canAllowReEntry: boolean;
    canViewLiveStats: boolean;
    allowedCategories: TicketCategory[];
    active: boolean;
  }>
): Promise<void> {
  const path = `events/${eventId}/scanners/${scannerId}`;
  try {
    await updateDoc(doc(db, 'events', eventId, 'scanners', scannerId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteScannerDoc(eventId: string, scannerId: string): Promise<void> {
  const path = `events/${eventId}/scanners/${scannerId}`;
  try {
    await deleteDoc(doc(db, 'events', eventId, 'scanners', scannerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordScanLogDoc(scan: ScanLogRecord): Promise<void> {
  const path = `events/${scan.eventId}/scans/${scan.id}`;
  try {
    await setDoc(doc(db, 'events', scan.eventId, 'scans', scan.id), {
      id: scan.id,
      eventId: scan.eventId,
      ownerId: scan.ownerId,
      ticketCode: scan.ticketCode.slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX),
      holderName: scan.holderName.slice(0, BLUEPRINT_LIMITS.HOLDER_NAME_MAX),
      category: scan.category.slice(0, 40),
      result: scan.result,
      reason: scan.reason.slice(0, BLUEPRINT_LIMITS.REASON_MAX),
      scannerId: scan.scannerId.slice(0, 64),
      scannerName: scan.scannerName.slice(0, BLUEPRINT_LIMITS.SCANNER_LABEL_MAX),
      gateName: scan.gateName.slice(0, BLUEPRINT_LIMITS.GATE_MAX),
      source: scan.source,
      offlineSynced: scan.offlineSynced,
      scannedAtIso: scan.scannedAtIso.slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resetEventCheckInCountersDoc(
  eventId: string,
  options?: { hasMasterQr?: boolean }
): Promise<{ resetTickets: number; deletedScans: number; resetScanners: number }> {
  const BATCH_LIMIT = 400;
  let batch = writeBatch(db);
  let opCount = 0;
  const commitIfNeeded = async (force = false) => {
    if (opCount === 0) return;
    if (force || opCount >= BATCH_LIMIT) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
    }
  };

  let resetTickets = 0;
  let deletedScans = 0;
  let resetScanners = 0;

  try {
    const ticketsSnap = await getDocs(collection(db, 'events', eventId, 'tickets'));
    for (const ticketDoc of ticketsSnap.docs) {
      const data = ticketDoc.data() as Partial<TicketRecord>;
      if (data.status === 'revoked') continue;
      if (
        data.status !== 'valid' ||
        (data.checkInCount ?? 0) > 0 ||
        Boolean(data.lastCheckedInAt) ||
        Boolean(data.lastScannerName)
      ) {
        batch.update(ticketDoc.ref, {
          status: 'valid',
          checkInCount: 0,
          lastCheckedInAt: '',
          lastScannerName: '',
          updatedAt: serverTimestamp(),
        });
        resetTickets += 1;
        opCount += 1;
        await commitIfNeeded();
      }
    }

    const scansSnap = await getDocs(collection(db, 'events', eventId, 'scans'));
    for (const scanDoc of scansSnap.docs) {
      batch.delete(scanDoc.ref);
      deletedScans += 1;
      opCount += 1;
      await commitIfNeeded();
    }

    const scannersSnap = await getDocs(collection(db, 'events', eventId, 'scanners'));
    for (const scannerDoc of scannersSnap.docs) {
      const data = scannerDoc.data() as Partial<ScannerCredential>;
      if ((data.scanCount ?? 0) > 0) {
        batch.update(scannerDoc.ref, {
          scanCount: 0,
          updatedAt: serverTimestamp(),
        });
        resetScanners += 1;
        opCount += 1;
        await commitIfNeeded();
      }
    }

    await commitIfNeeded(true);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `events/${eventId}`);
  }

  if (options?.hasMasterQr) {
    try {
      await updateDoc(doc(db, 'events', eventId), {
        masterQrScanCount: 0,
        masterQrLastScannedAt: '',
        masterQrLastScannerName: '',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.warn(
        `Firestore Master QR counter reset skipped for events/${eventId}:`,
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  return { resetTickets, deletedScans, resetScanners };
}
