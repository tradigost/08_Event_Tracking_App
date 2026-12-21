import type {
  DashboardAnalytics,
  EventRecord,
  ScanLogRecord,
  TicketRecord,
} from '../types/event';
import { clearDriveAccessToken, getDriveAccessToken } from './firebase';
import { DriveAuthExpiredError } from './driveBackupService';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

const TAB_SUMMARY = 'Özet';
const TAB_SCANS = 'QR Okumaları';
const TAB_TICKETS = 'Katılımcılar';

function getRequiredWorkspaceToken(): string {
  const token = getDriveAccessToken();
  if (!token) {
    throw new DriveAuthExpiredError(
      'Google Sheets oturum süresi doldu. Lütfen Google hesabınızı tekrar bağlayın.'
    );
  }
  return token;
}

async function sheetsFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = getRequiredWorkspaceToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    clearDriveAccessToken();
    throw new DriveAuthExpiredError(
      'Google Sheets erişim izni yenilenmeli. Lütfen tekrar bağlanın.'
    );
  }
  return response;
}

function quoteSheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

export async function createEventSpreadsheet(eventTitle: string): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
}> {
  const resp = await sheetsFetch(SHEETS_API_BASE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: {
        title: `KapıQR — ${eventTitle} (Canlı Rapor)`,
        locale: 'tr_TR',
      },
      sheets: [
        { properties: { title: TAB_SUMMARY } },
        { properties: { title: TAB_SCANS } },
        { properties: { title: TAB_TICKETS } },
      ],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(
      `Google Sheets tablosu oluşturulamadı (${resp.status}): ${errText.slice(0, 120)}`
    );
  }

  const created = (await resp.json()) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
  };
  if (!created.spreadsheetId) {
    throw new Error('Google Sheets kimliği alınamadı.');
  }

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
  };
}

async function fetchActualSheetTitles(spreadsheetId: string): Promise<string[]> {
  const resp = await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`
  );
  if (!resp.ok) {
    throw new Error(
      `Google Sheets sekme bilgileri okunamadı (${resp.status}). Tablo silinmiş olabilir.`
    );
  }
  const data = (await resp.json()) as {
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  return (data.sheets ?? [])
    .map((s) => s.properties?.title)
    .filter((title): title is string => Boolean(title));
}

const RESULT_TR: Record<ScanLogRecord['result'], string> = {
  approved: 'Onaylandı',
  reentry: 'Tekrar Giriş',
  duplicate: 'Mükerrer',
  unauthorized_gate: 'Yetkisiz Kapı',
  invalid: 'Geçersiz',
};

const TICKET_STATUS_TR: Record<TicketRecord['status'], string> = {
  valid: 'Bekliyor',
  checked_in: 'Giriş Yaptı',
  revoked: 'İptal',
};

export async function syncEventToSpreadsheet(params: {
  spreadsheetId: string;
  event: EventRecord;
  analytics: DashboardAnalytics;
  tickets: TicketRecord[];
  scans: ScanLogRecord[];
}): Promise<{ syncedAtIso: string; tabCount: number }> {
  // Always discover real sheet tab names from API metadata (never hardcode "Sheet1")
  const existingTitles = await fetchActualSheetTitles(params.spreadsheetId);
  if (existingTitles.length === 0) {
    throw new Error('Google Sheets dosyasında kullanılabilir sekme bulunamadı.');
  }

  const summaryTab =
    existingTitles.find((t) => t === TAB_SUMMARY) ?? existingTitles[0];
  const scansTab =
    existingTitles.find((t) => t === TAB_SCANS) ?? existingTitles[1];
  const ticketsTab =
    existingTitles.find((t) => t === TAB_TICKETS) ?? existingTitles[2];

  const syncedAtIso = new Date().toISOString();
  const syncedAtTr = new Date(syncedAtIso).toLocaleString('tr-TR');

  const summaryRows: (string | number)[][] = [
    ['KapıQR Canlı Etkinlik Özeti', 'Değer'],
    ['Etkinlik Adı', params.event.title],
    ['Mekan', params.event.venue],
    ['Etkinlik Tarihi', params.event.eventDate],
    ['Son Senkronizasyon', syncedAtTr],
    ['Toplam Kapasite', params.event.capacity],
    ['Tanımlı Bilet', params.analytics.totalTickets],
    ['Giriş Yapan Katılımcı', params.analytics.checkedInTickets],
    ['Doluluk Oranı (%)', `%${params.analytics.occupancyPercent}`],
    ['Toplam QR Okuma', params.analytics.totalScans],
    ['Onaylanan Giriş', params.analytics.approvedScans],
    ['Tekrar Giriş', params.analytics.reentryScans],
    ['Mükerrer / Reddedilen', params.analytics.rejectedScans],
    ['Çevrimdışı Eşitlenen', params.analytics.offlineSyncedCount],
    [],
    ['Kategori Dağılımı', 'Giriş Yapan', 'Toplam Bilet', 'Oran'],
    ...params.analytics.categoryBreakdown.map((c) => [
      c.category,
      c.checkedIn,
      c.total,
      `%${c.percent}`,
    ]),
  ];

  const scanRows: (string | number)[][] = [
    [
      'Tarih / Saat',
      'Bilet Kodu',
      'Katılımcı',
      'Kategori',
      'Sonuç',
      'Açıklama',
      'Görevli',
      'Kapı',
      'Kaynak',
      'Çevrimdışı Senkron',
    ],
    ...params.scans.map((s) => [
      new Date(s.scannedAtIso).toLocaleString('tr-TR'),
      s.ticketCode,
      s.holderName || '—',
      s.category,
      RESULT_TR[s.result] ?? s.result,
      s.reason,
      s.scannerName,
      s.gateName,
      s.source === 'camera' ? 'Kamera' : 'Manuel',
      s.offlineSynced ? 'Evet' : 'Hayır',
    ]),
  ];

  const ticketRows: (string | number)[][] = [
    [
      'Bilet Kodu',
      'Katılımcı',
      'Kategori',
      'Kapı',
      'Durum',
      'Giriş Sayısı',
      'Son Giriş',
      'Son Okuyan Görevli',
    ],
    ...params.tickets.map((t) => [
      t.code,
      t.holderName,
      t.category,
      t.gate,
      TICKET_STATUS_TR[t.status] ?? t.status,
      t.checkInCount,
      t.lastCheckedInAt ? new Date(t.lastCheckedInAt).toLocaleString('tr-TR') : '—',
      t.lastScannerName || '—',
    ]),
  ];

  const clearRanges: string[] = [`${quoteSheetName(summaryTab)}!A1:F50`];
  const valueUpdates: Array<{ range: string; values: (string | number)[][] }> = [
    { range: `${quoteSheetName(summaryTab)}!A1`, values: summaryRows },
  ];

  if (scansTab && scansTab !== summaryTab) {
    clearRanges.push(`${quoteSheetName(scansTab)}!A1:J2000`);
    valueUpdates.push({ range: `${quoteSheetName(scansTab)}!A1`, values: scanRows });
  }
  if (ticketsTab && ticketsTab !== summaryTab && ticketsTab !== scansTab) {
    clearRanges.push(`${quoteSheetName(ticketsTab)}!A1:H2000`);
    valueUpdates.push({ range: `${quoteSheetName(ticketsTab)}!A1`, values: ticketRows });
  }

  // Clear previous stale rows first
  const clearResp = await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(params.spreadsheetId)}/values:batchClear`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ranges: clearRanges }),
    }
  );
  if (!clearResp.ok) {
    throw new Error(`Google Sheets temizleme hatası (${clearResp.status}).`);
  }

  // Batch write updated values
  const updateResp = await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(params.spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: valueUpdates,
      }),
    }
  );

  if (!updateResp.ok) {
    const errText = await updateResp.text();
    throw new Error(
      `Google Sheets güncelleme hatası (${updateResp.status}): ${errText.slice(0, 120)}`
    );
  }

  return { syncedAtIso, tabCount: valueUpdates.length };
}
