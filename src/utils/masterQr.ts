import jsQR from 'jsqr';
import {
  BLUEPRINT_LIMITS,
  EventRecord,
  MasterQrSourceType,
  MasterQrState,
} from '../types/event';

const PLAIN_CODE_REGEX = /^[A-Za-z0-9_-]+$/;
const KAPIQR_PREFIX_REGEX = /^KAPIQR:[^:]+:(.+)$/i;

/**
 * Normalizes a Master QR payload by trimming surrounding whitespace and capping length,
 * while preserving original character casing for URLs, Base64, and case-sensitive tokens.
 */
export function normalizeMasterQrCode(raw: string): string {
  return raw.trim().slice(0, BLUEPRINT_LIMITS.MASTER_QR_CODE_MAX);
}

/**
 * Validates raw Master QR input and returns a Turkish error message or null when valid.
 */
export function validateMasterQrCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < BLUEPRINT_LIMITS.MASTER_QR_CODE_MIN) {
    return 'Lütfen geçerli bir QR kodu girin veya QR görseli yükleyin.';
  }
  if (trimmed.length > BLUEPRINT_LIMITS.MASTER_QR_CODE_MAX) {
    return 'Master QR içeriği en fazla 512 karakter olabilir.';
  }
  return null;
}

/**
 * Extracts the single active Master QR configuration from an EventRecord, or null if unset.
 */
export function getEventMasterQr(
  event:
    | Pick<
        EventRecord,
        | 'masterQrCode'
        | 'masterQrSourceType'
        | 'masterQrImageName'
        | 'masterQrScanCount'
        | 'masterQrUpdatedAt'
        | 'masterQrLastScannedAt'
        | 'masterQrLastScannerName'
      >
    | null
    | undefined
): MasterQrState | null {
  const rawCode = event?.masterQrCode;
  if (typeof rawCode !== 'string' || !rawCode.trim()) {
    return null;
  }

  const code = normalizeMasterQrCode(rawCode);
  const sourceType: MasterQrSourceType =
    event?.masterQrSourceType === 'image' ? 'image' : 'code';
  const imageName =
    typeof event?.masterQrImageName === 'string'
      ? event.masterQrImageName.trim().slice(0, BLUEPRINT_LIMITS.MASTER_QR_IMAGE_NAME_MAX)
      : '';
  const rawCount = event?.masterQrScanCount;
  const scanCount =
    typeof rawCount === 'number' && Number.isFinite(rawCount)
      ? Math.max(0, Math.floor(rawCount))
      : 0;

  return {
    code,
    sourceType,
    imageName,
    scanCount,
    updatedAtIso:
      typeof event?.masterQrUpdatedAt === 'string' ? event.masterQrUpdatedAt.trim() : '',
    lastScannedAtIso:
      typeof event?.masterQrLastScannedAt === 'string'
        ? event.masterQrLastScannedAt.trim()
        : '',
    lastScannerName:
      typeof event?.masterQrLastScannerName === 'string'
        ? event.masterQrLastScannerName.trim().slice(0, BLUEPRINT_LIMITS.SCANNER_LABEL_MAX)
        : '',
  };
}

function extractStructuredPayload(text: string): string | null {
  const kapiMatch = KAPIQR_PREFIX_REGEX.exec(text);
  if (kapiMatch && kapiMatch[1]) {
    const extracted = kapiMatch[1].trim();
    if (extracted) return extracted;
  }

  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text) as { code?: unknown; ticketCode?: unknown };
      const extracted =
        typeof parsed.code === 'string'
          ? parsed.code.trim()
          : typeof parsed.ticketCode === 'string'
            ? parsed.ticketCode.trim()
            : '';
      if (extracted) return extracted;
    } catch {
      // Not valid JSON; treat as raw string
    }
  }

  return null;
}

/**
 * Checks whether a scanned payload matches the event's active Master QR.
 * Preserves case-sensitivity for URLs/tokens/Base64 while supporting case-insensitive
 * matching for plain alphanumeric/dash/underscore manual codes.
 */
export function matchesMasterQr(
  rawPayload: string,
  masterQr: MasterQrState | null | undefined
): boolean {
  const rawTrimmed = rawPayload.trim();
  const masterTrimmed = masterQr?.code.trim() ?? '';
  if (!rawTrimmed || !masterTrimmed) {
    return false;
  }

  if (rawTrimmed === masterTrimmed) {
    return true;
  }

  const rawCandidate = extractStructuredPayload(rawTrimmed) ?? rawTrimmed;
  const masterCandidate = extractStructuredPayload(masterTrimmed) ?? masterTrimmed;

  if (rawCandidate === masterCandidate) {
    return true;
  }

  if (PLAIN_CODE_REGEX.test(rawCandidate) && PLAIN_CODE_REGEX.test(masterCandidate)) {
    return rawCandidate.toUpperCase() === masterCandidate.toUpperCase();
  }

  return false;
}

/**
 * Returns an updated MasterQrState with scanCount incremented by 1 (immutable).
 */
export function applyMasterQrScan(
  masterQr: MasterQrState,
  params: { nowIso: string; scannerName: string }
): MasterQrState {
  return {
    ...masterQr,
    scanCount: Math.max(0, Math.floor(masterQr.scanCount)) + 1,
    lastScannedAtIso: params.nowIso,
    lastScannerName: params.scannerName.slice(0, BLUEPRINT_LIMITS.SCANNER_LABEL_MAX),
  };
}

/**
 * Decodes a QR payload from a raw RGBA pixel buffer using jsQR.
 */
export function decodeQrFromRgbaBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number
): string | null {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return null;
  }
  const qr = jsQR(data, width, height, {
    inversionAttempts: 'attemptBoth',
  });
  const decoded = qr?.data?.trim();
  return decoded ? decoded : null;
}
