import {
  ACCESS_CODE_REGEX,
  BLUEPRINT_LIMITS,
  CATEGORY_COLORS,
  DashboardAnalytics,
  MasterQrState,
  ScanLogRecord,
  ScanResultType,
  ScanSource,
  ScannerPermissions,
  TICKET_CATEGORIES,
  TICKET_CODE_REGEX,
  TicketCategory,
  TicketRecord,
} from '../types/event';
import { applyMasterQrScan, matchesMasterQr } from './masterQr';
import { extractRawQrCandidate, sanitizeTicketCode } from './externalQrImport';

export interface ScanEvaluationInput {
  rawPayload: string;
  tickets: TicketRecord[];
  scanner: ScannerPermissions;
  eventId: string;
  ownerId: string;
  source: ScanSource;
  isOffline: boolean;
  nowIso?: string;
  scanId?: string;
  masterQr?: MasterQrState | null;
}

export interface ScanEvaluationOutcome {
  result: ScanResultType;
  reason: string;
  matchedTicket: TicketRecord | null;
  scanLog: ScanLogRecord;
  updatedTicket: TicketRecord | null;
  isMasterQr?: boolean;
  updatedMasterQr?: MasterQrState | null;
}

/**
 * Extracts a clean uppercase ticket code from raw QR text, structured `KAPIQR:<eventId>:<code>`,
 * or JSON `{"code": "..."}`.
 */
export function normalizeQrPayload(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // JSON payload support
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { code?: unknown; ticketCode?: unknown };
      const extracted =
        typeof parsed.code === 'string'
          ? parsed.code
          : typeof parsed.ticketCode === 'string'
            ? parsed.ticketCode
            : '';
      if (extracted) {
        return extracted.trim().toUpperCase().slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX);
      }
    } catch {
      // Fallback to string parsing
    }
  }

  // Prefixed format: KAPIQR:EVENT_ID:TICKET_CODE
  if (trimmed.toUpperCase().startsWith('KAPIQR:')) {
    const parts = trimmed.split(':');
    const codePart = parts[parts.length - 1] ?? '';
    return codePart.trim().toUpperCase().slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX);
  }

  return trimmed.toUpperCase().slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX);
}

export function formatShortTimeTr(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function generateDeterministicId(prefix: string): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Core pure check-in decision engine. Enforces scanner active state, scan permission,
 * manual entry permission, gate category allowlist, revoked status, and re-entry rules.
 */
export function evaluateTicketScan(input: ScanEvaluationInput): ScanEvaluationOutcome {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const scanId = input.scanId ?? generateDeterministicId('scn');
  const normalizedCode = normalizeQrPayload(input.rawPayload);

  const baseLog = {
    id: scanId,
    eventId: input.eventId,
    ownerId: input.ownerId,
    ticketCode: normalizedCode || 'BOS-KOD',
    holderName: '',
    category: 'Bilinmiyor',
    scannerId: input.scanner.id,
    scannerName: input.scanner.label.slice(0, BLUEPRINT_LIMITS.SCANNER_LABEL_MAX),
    gateName: input.scanner.gateName.slice(0, BLUEPRINT_LIMITS.GATE_MAX),
    source: input.source,
    offlineSynced: input.isOffline,
    scannedAtIso: nowIso,
  };

  if (!input.scanner.active) {
    const reason = 'Bu görevli yetki kodu devre dışı bırakılmış.';
    return {
      result: 'unauthorized_gate',
      reason,
      matchedTicket: null,
      updatedTicket: null,
      isMasterQr: false,
      updatedMasterQr: null,
      scanLog: { ...baseLog, result: 'unauthorized_gate', reason },
    };
  }

  if (!input.scanner.canScan) {
    const reason = 'Bu görevlinin QR bilet okuma yetkisi bulunmuyor.';
    return {
      result: 'unauthorized_gate',
      reason,
      matchedTicket: null,
      updatedTicket: null,
      isMasterQr: false,
      updatedMasterQr: null,
      scanLog: { ...baseLog, result: 'unauthorized_gate', reason },
    };
  }

  if (input.source === 'manual' && !input.scanner.canManualCheckIn) {
    const reason = 'Bu görevli yalnızca kamera ile QR okuyabilir; manuel giriş yetkisi yok.';
    return {
      result: 'unauthorized_gate',
      reason,
      matchedTicket: null,
      updatedTicket: null,
      isMasterQr: false,
      updatedMasterQr: null,
      scanLog: { ...baseLog, result: 'unauthorized_gate', reason },
    };
  }

  if (!input.rawPayload.trim()) {
    const reason = 'Geçersiz veya okunamayan QR kodu.';
    return {
      result: 'invalid',
      reason,
      matchedTicket: null,
      updatedTicket: null,
      isMasterQr: false,
      updatedMasterQr: null,
      scanLog: { ...baseLog, result: 'invalid', reason },
    };
  }

  if (input.masterQr && matchesMasterQr(input.rawPayload, input.masterQr)) {
    const updatedMasterQr = applyMasterQrScan(input.masterQr, {
      nowIso,
      scannerName: input.scanner.label,
    });
    const reason = `Master QR girişi onaylandı (${updatedMasterQr.scanCount}. okutma · ${input.scanner.gateName})`.slice(
      0,
      BLUEPRINT_LIMITS.REASON_MAX
    );
    const masterTicketCode = input.masterQr.code.slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX);
    return {
      result: 'approved',
      reason,
      matchedTicket: null,
      updatedTicket: null,
      isMasterQr: true,
      updatedMasterQr,
      scanLog: {
        ...baseLog,
        ticketCode: masterTicketCode,
        holderName: 'Master QR (Sınırsız Geçiş)',
        category: 'Master QR',
        result: 'approved',
        reason,
      },
    };
  }

  if (!normalizedCode) {
    const reason = 'Geçersiz veya okunamayan QR kodu.';
    return {
      result: 'invalid',
      reason,
      matchedTicket: null,
      updatedTicket: null,
      isMasterQr: false,
      updatedMasterQr: null,
      scanLog: { ...baseLog, result: 'invalid', reason },
    };
  }

  let matched =
    input.tickets.find((t) => t.code.toUpperCase() === normalizedCode) ?? null;

  if (!matched) {
    const sanitizedFallback = sanitizeTicketCode(
      extractRawQrCandidate(input.rawPayload)
    ).slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX);
    if (sanitizedFallback.length >= BLUEPRINT_LIMITS.TICKET_CODE_MIN) {
      matched =
        input.tickets.find((t) => t.code.toUpperCase() === sanitizedFallback) ??
        null;
    }
  }

  if (!matched) {
    const reason = 'Bilet bulunamadı. Kod bu etkinliğe ait değil.';
    return {
      result: 'invalid',
      reason,
      matchedTicket: null,
      updatedTicket: null,
      isMasterQr: false,
      updatedMasterQr: null,
      scanLog: { ...baseLog, result: 'invalid', reason },
    };
  }

  const enrichedBase = {
    ...baseLog,
    ticketCode: matched.code,
    holderName: matched.holderName.slice(0, BLUEPRINT_LIMITS.HOLDER_NAME_MAX),
    category: matched.category,
  };

  if (matched.status === 'revoked') {
    const reason = 'Bu bilet etkinlik sahibi tarafından iptal edilmiş.';
    return {
      result: 'invalid',
      reason,
      matchedTicket: matched,
      updatedTicket: null,
      isMasterQr: false,
      updatedMasterQr: null,
      scanLog: { ...enrichedBase, result: 'invalid', reason },
    };
  }

  if (!input.scanner.allowedCategories.includes(matched.category)) {
    const allowedText = input.scanner.allowedCategories.join(', ');
    const reason = `Yetkisiz kapı: ${matched.category} bileti bu kapıdan giremez (Yetkili: ${allowedText}).`.slice(
      0,
      BLUEPRINT_LIMITS.REASON_MAX
    );
    return {
      result: 'unauthorized_gate',
      reason,
      matchedTicket: matched,
      updatedTicket: null,
      isMasterQr: false,
      updatedMasterQr: null,
      scanLog: { ...enrichedBase, result: 'unauthorized_gate', reason },
    };
  }

  if (matched.status === 'checked_in') {
    if (input.scanner.canAllowReEntry) {
      const nextCount = matched.checkInCount + 1;
      const reason = `Tekrar giriş onaylandı (${nextCount}. geçiş · ${input.scanner.gateName}).`.slice(
        0,
        BLUEPRINT_LIMITS.REASON_MAX
      );
      const updatedTicket: TicketRecord = {
        ...matched,
        status: 'checked_in',
        checkInCount: nextCount,
        lastCheckedInAt: nowIso,
        lastScannerName: input.scanner.label.slice(0, BLUEPRINT_LIMITS.SCANNER_LABEL_MAX),
      };
      return {
        result: 'reentry',
        reason,
        matchedTicket: matched,
        updatedTicket,
        isMasterQr: false,
        updatedMasterQr: null,
        scanLog: { ...enrichedBase, result: 'reentry', reason },
      };
    }

    const prevTime = formatShortTimeTr(matched.lastCheckedInAt);
    const prevScanner = matched.lastScannerName || 'Önceki kapı';
    const reason = `Mükerrer okutma: Bu bilet ${prevTime} saatinde (${prevScanner}) kullanılmış.`.slice(
      0,
      BLUEPRINT_LIMITS.REASON_MAX
    );
    return {
      result: 'duplicate',
      reason,
      matchedTicket: matched,
      updatedTicket: null,
      isMasterQr: false,
      updatedMasterQr: null,
      scanLog: { ...enrichedBase, result: 'duplicate', reason },
    };
  }

  const nextCount = matched.checkInCount + 1;
  const reason = `Giriş onaylandı · ${matched.category} · ${input.scanner.gateName}`.slice(
    0,
    BLUEPRINT_LIMITS.REASON_MAX
  );
  const updatedTicket: TicketRecord = {
    ...matched,
    status: 'checked_in',
    checkInCount: nextCount,
    lastCheckedInAt: nowIso,
    lastScannerName: input.scanner.label.slice(0, BLUEPRINT_LIMITS.SCANNER_LABEL_MAX),
  };

  return {
    result: 'approved',
    reason,
    matchedTicket: matched,
    updatedTicket,
    isMasterQr: false,
    updatedMasterQr: null,
    scanLog: { ...enrichedBase, result: 'approved', reason },
  };
}

/**
 * Applies a scan outcome locally to a tickets array (used immediately in offline or online mode).
 */
export function applyUpdatedTicket(
  tickets: TicketRecord[],
  updatedTicket: TicketRecord | null
): TicketRecord[] {
  if (!updatedTicket) return tickets;
  return tickets.map((t) => (t.id === updatedTicket.id ? updatedTicket : t));
}

/**
 * Idempotently merges scan log lists by scan ID and returns them sorted newest-first.
 */
export function mergeScanLogs(
  existing: ScanLogRecord[],
  incoming: ScanLogRecord[]
): ScanLogRecord[] {
  const byId = new Map<string, ScanLogRecord>();
  for (const item of existing) {
    byId.set(item.id, item);
  }
  for (const item of incoming) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.scannedAtIso.localeCompare(a.scannedAtIso)
  );
}

/**
 * Computes real dashboard KPIs, category fill rates, hourly arrival curve, and scanner breakdown.
 */
export function buildDashboardAnalytics(
  tickets: TicketRecord[],
  scans: ScanLogRecord[],
  nowMs: number = Date.now(),
  masterQr?: MasterQrState | null
): DashboardAnalytics {
  const activeTickets = tickets.filter((t) => t.status !== 'revoked');
  const totalTickets = activeTickets.length;
  const checkedInTickets = activeTickets.filter((t) => t.status === 'checked_in').length;
  const occupancyPercent =
    totalTickets > 0 ? Math.round((checkedInTickets / totalTickets) * 100) : 0;

  let approvedScans = 0;
  let reentryScans = 0;
  let duplicateScans = 0;
  let rejectedScans = 0;
  let lastHourScans = 0;
  let offlineSyncedCount = 0;

  const oneHourAgo = nowMs - 60 * 60 * 1000;
  const hourlyMap = new Map<string, { approved: number; rejected: number }>();
  const scannerMap = new Map<
    string,
    { scannerName: string; gateName: string; approved: number; rejected: number; total: number }
  >();

  for (const scan of scans) {
    const isPositive = scan.result === 'approved' || scan.result === 'reentry';
    if (scan.result === 'approved') approvedScans += 1;
    else if (scan.result === 'reentry') reentryScans += 1;
    else if (scan.result === 'duplicate') {
      duplicateScans += 1;
      rejectedScans += 1;
    } else {
      rejectedScans += 1;
    }

    if (scan.offlineSynced) {
      offlineSyncedCount += 1;
    }

    const parsedMs = Date.parse(scan.scannedAtIso);
    if (!Number.isNaN(parsedMs)) {
      if (parsedMs >= oneHourAgo && isPositive) {
        lastHourScans += 1;
      }
      const d = new Date(parsedMs);
      const hourBucket = `${String(d.getHours()).padStart(2, '0')}:00`;
      const prevBucket = hourlyMap.get(hourBucket) ?? { approved: 0, rejected: 0 };
      if (isPositive) prevBucket.approved += 1;
      else prevBucket.rejected += 1;
      hourlyMap.set(hourBucket, prevBucket);
    }

    const sKey = `${scan.scannerName}::${scan.gateName}`;
    const prevScanner = scannerMap.get(sKey) ?? {
      scannerName: scan.scannerName,
      gateName: scan.gateName,
      approved: 0,
      rejected: 0,
      total: 0,
    };
    prevScanner.total += 1;
    if (isPositive) prevScanner.approved += 1;
    else prevScanner.rejected += 1;
    scannerMap.set(sKey, prevScanner);
  }

  const categoryBreakdown = TICKET_CATEGORIES.map((category) => {
    const catTickets = activeTickets.filter((t) => t.category === category);
    const catChecked = catTickets.filter((t) => t.status === 'checked_in').length;
    return {
      category,
      total: catTickets.length,
      checkedIn: catChecked,
      percent: catTickets.length > 0 ? Math.round((catChecked / catTickets.length) * 100) : 0,
      color: CATEGORY_COLORS[category],
    };
  });

  const hourlyFlow = Array.from(hourlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hour, counts]) => ({
      hour,
      approved: counts.approved,
      rejected: counts.rejected,
    }));

  const scannerPerformance = Array.from(scannerMap.values()).sort(
    (a, b) => b.total - a.total
  );

  return {
    totalTickets,
    checkedInTickets,
    occupancyPercent,
    totalScans: scans.length,
    approvedScans,
    reentryScans,
    duplicateScans,
    rejectedScans,
    lastHourScans,
    offlineSyncedCount,
    masterQrScanCount: masterQr?.scanCount ?? 0,
    categoryBreakdown,
    hourlyFlow,
    scannerPerformance,
  };
}

export function validateEventInput(input: {
  title: string;
  venue: string;
  eventDate: string;
  capacity: number;
}): string | null {
  const title = input.title.trim();
  const venue = input.venue.trim();
  if (title.length < BLUEPRINT_LIMITS.TITLE_MIN || title.length > BLUEPRINT_LIMITS.TITLE_MAX) {
    return 'Etkinlik adı 2 ile 120 karakter arasında olmalıdır.';
  }
  if (venue.length < BLUEPRINT_LIMITS.VENUE_MIN || venue.length > BLUEPRINT_LIMITS.VENUE_MAX) {
    return 'Mekan bilgisi 2 ile 120 karakter arasında olmalıdır.';
  }
  if (!input.eventDate.trim()) {
    return 'Etkinlik tarihi seçilmelidir.';
  }
  if (
    !Number.isInteger(input.capacity) ||
    input.capacity < BLUEPRINT_LIMITS.CAPACITY_MIN ||
    input.capacity > BLUEPRINT_LIMITS.CAPACITY_MAX
  ) {
    return 'Kapasite 1 ile 500.000 arasında bir tam sayı olmalıdır.';
  }
  return null;
}

export function validateTicketInput(input: {
  holderName: string;
  code: string;
  gate: string;
  category: TicketCategory;
}): string | null {
  const name = input.holderName.trim();
  const code = input.code.trim().toUpperCase();
  const gate = input.gate.trim();
  if (
    name.length < BLUEPRINT_LIMITS.HOLDER_NAME_MIN ||
    name.length > BLUEPRINT_LIMITS.HOLDER_NAME_MAX
  ) {
    return 'Katılımcı adı 2 ile 100 karakter arasında olmalıdır.';
  }
  if (
    code.length < BLUEPRINT_LIMITS.TICKET_CODE_MIN ||
    code.length > BLUEPRINT_LIMITS.TICKET_CODE_MAX ||
    !TICKET_CODE_REGEX.test(code)
  ) {
    return 'Bilet kodu en az 4 karakter olmalı ve yalnızca büyük harf, rakam ve tire (-) içermelidir.';
  }
  if (gate.length < 1 || gate.length > BLUEPRINT_LIMITS.GATE_MAX) {
    return 'Kapı adı boş bırakılamaz.';
  }
  if (!TICKET_CATEGORIES.includes(input.category)) {
    return 'Geçersiz bilet kategorisi.';
  }
  return null;
}

export function validateScannerInput(input: {
  label: string;
  gateName: string;
  accessCode: string;
  passcode: string;
  allowedCategories: TicketCategory[];
  requirePasscode?: boolean;
}): string | null {
  const label = input.label.trim();
  const gate = input.gateName.trim();
  const code = input.accessCode.trim().toUpperCase();

  if (
    label.length < BLUEPRINT_LIMITS.SCANNER_LABEL_MIN ||
    label.length > BLUEPRINT_LIMITS.SCANNER_LABEL_MAX
  ) {
    return 'Görevli adı 2 ile 80 karakter arasında olmalıdır.';
  }
  if (gate.length < 1 || gate.length > BLUEPRINT_LIMITS.GATE_MAX) {
    return 'Kapı adı belirtilmelidir.';
  }
  if (
    code.length < BLUEPRINT_LIMITS.ACCESS_CODE_MIN ||
    code.length > BLUEPRINT_LIMITS.ACCESS_CODE_MAX ||
    !ACCESS_CODE_REGEX.test(code)
  ) {
    return 'Yetki kodu en az 4 karakter olmalı ve yalnızca büyük harf, rakam ve tire (-) içermelidir.';
  }
  if (input.requirePasscode !== false && input.passcode.trim().length < 4) {
    return 'Görevli şifresi en az 4 karakter olmalıdır.';
  }
  if (input.allowedCategories.length < 1) {
    return 'En az bir bilet kategorisi seçilmelidir.';
  }
  return null;
}
