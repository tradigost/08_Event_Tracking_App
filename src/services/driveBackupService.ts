import type {
  DriveBackupFile,
  EventRecord,
  ScanLogRecord,
  ScannerCredential,
  TicketRecord,
} from '../types/event';
import { clearDriveAccessToken, getDriveAccessToken } from './firebase';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const BACKUP_FOLDER_NAME = 'KapıQR Yedekleri';

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Google Drive oturum süresi doldu. Lütfen tekrar bağlanın.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

function getRequiredToken(): string {
  const token = getDriveAccessToken();
  if (!token) {
    throw new DriveAuthExpiredError();
  }
  return token;
}

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = getRequiredToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    clearDriveAccessToken();
    throw new DriveAuthExpiredError();
  }
  return response;
}

function slugifyFileName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'Etkinlik';
}

export async function ensureBackupFolder(): Promise<string> {
  const query = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and name='${BACKUP_FOLDER_NAME}' and trashed=false`
  );
  const listResp = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name)&pageSize=5`
  );
  if (!listResp.ok) {
    throw new Error('Google Drive klasörleri kontrol edilemedi.');
  }
  const listData = (await listResp.json()) as { files?: { id: string; name: string }[] };
  if (listData.files && listData.files.length > 0) {
    return listData.files[0].id;
  }

  const createResp = await driveFetch(`${DRIVE_API_BASE}/files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createResp.ok) {
    throw new Error('Google Drive yedekleme klasörü oluşturulamadı.');
  }
  const created = (await createResp.json()) as { id: string };
  return created.id;
}

export async function listDriveBackupFiles(eventId?: string): Promise<DriveBackupFile[]> {
  const appPropFilter = eventId
    ? ` and appProperties has { key='kapiqrEventId' and value='${eventId.replace(/'/g, '')}' }`
    : ` and appProperties has { key='kapiqrApp' and value='true' }`;
  const q = encodeURIComponent(`trashed=false${appPropFilter}`);
  const resp = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&orderBy=modifiedTime desc&fields=files(id,name,mimeType,modifiedTime,size,webViewLink)&pageSize=25`
  );
  if (!resp.ok) {
    throw new Error('Google Drive yedek listesi alınamadı.');
  }
  const data = (await resp.json()) as { files?: DriveBackupFile[] };
  return data.files ?? [];
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  content: string,
  mimeType: string,
  boundary: string
): string {
  return [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${mimeType}`,
    '',
    content,
    `--${boundary}--`,
  ].join('\r\n');
}

export async function uploadEventBackupToDrive(params: {
  event: EventRecord;
  tickets: TicketRecord[];
  scanners: ScannerCredential[];
  scans: ScanLogRecord[];
  existingFileId?: string;
}): Promise<{ file: DriveBackupFile; folderId: string }> {
  const folderId = params.event.driveFolderId || (await ensureBackupFolder());
  const slug = slugifyFileName(params.event.title);
  const fileName = `KapiQR_${slug}_Yedek.json`;

  // Never include passcode hashes in exported backups
  const sanitizedScanners = params.scanners.map((s) => ({
    id: s.id,
    label: s.label,
    gateName: s.gateName,
    accessCode: s.accessCode,
    allowedCategories: s.allowedCategories,
    canScan: s.canScan,
    canManualCheckIn: s.canManualCheckIn,
    canAllowReEntry: s.canAllowReEntry,
    canViewLiveStats: s.canViewLiveStats,
    active: s.active,
    scanCount: s.scanCount,
  }));

  const backupPayload = {
    app: 'KapıQR',
    exportedAt: new Date().toISOString(),
    event: {
      id: params.event.id,
      title: params.event.title,
      venue: params.event.venue,
      eventDate: params.event.eventDate,
      capacity: params.event.capacity,
      status: params.event.status,
    },
    summary: {
      totalTickets: params.tickets.length,
      checkedInTickets: params.tickets.filter((t) => t.status === 'checked_in').length,
      totalScans: params.scans.length,
    },
    tickets: params.tickets,
    scanners: sanitizedScanners,
    scans: params.scans,
  };

  const boundary = `kapiqr_boundary_${Date.now()}`;
  const content = JSON.stringify(backupPayload, null, 2);

  const metadata: Record<string, unknown> = params.existingFileId
    ? {
        name: fileName,
        mimeType: 'application/json',
        appProperties: {
          kapiqrApp: 'true',
          kapiqrEventId: params.event.id,
        },
      }
    : {
        name: fileName,
        mimeType: 'application/json',
        parents: [folderId],
        appProperties: {
          kapiqrApp: 'true',
          kapiqrEventId: params.event.id,
        },
      };

  const url = params.existingFileId
    ? `${DRIVE_UPLOAD_BASE}/files/${params.existingFileId}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`;

  const resp = await driveFetch(url, {
    method: params.existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: buildMultipartBody(metadata, content, 'application/json; charset=UTF-8', boundary),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Google Drive yedeklemesi başarısız oldu (${resp.status}): ${errText.slice(0, 120)}`);
  }

  const file = (await resp.json()) as DriveBackupFile;
  return { file, folderId };
}

export async function deleteDriveBackupFile(fileId: string): Promise<void> {
  const resp = await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
  if (!resp.ok && resp.status !== 204) {
    throw new Error('Google Drive yedek dosyası silinemedi.');
  }
}
