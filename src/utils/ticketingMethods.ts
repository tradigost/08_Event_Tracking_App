import {
  BLUEPRINT_LIMITS,
  type EventRecord,
  type EventTicketingConfig,
  type MasterQrState,
} from '../types/event';
import { getEventMasterQr } from './masterQr';

type TicketingConfigSource = Partial<
  Pick<
    EventRecord,
    | 'capacity'
    | 'msFormsQrEnabled'
    | 'masterQrEnabled'
    | 'bulkImportEnabled'
    | 'msFormsUrl'
    | 'msFormsQrLimit'
    | 'msFormsQrGeneratedCount'
  >
>;

type MasterQrCapableEvent = Parameters<typeof getEventMasterQr>[0] & {
  masterQrEnabled?: boolean;
};

function clampMsFormsLimit(value: number): number {
  return Math.min(
    BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MAX,
    Math.max(BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MIN, Math.floor(value))
  );
}

/**
 * Resolves event-level ticketing method settings with backward-compatible defaults.
 */
export function getEventTicketingConfig(
  event: TicketingConfigSource | null | undefined
): EventTicketingConfig {
  const fallbackCapacity =
    typeof event?.capacity === 'number' &&
    Number.isFinite(event.capacity) &&
    event.capacity > 0
      ? event.capacity
      : 100;

  const rawLimit = event?.msFormsQrLimit;
  const hasValidPositiveIntLimit =
    typeof rawLimit === 'number' &&
    Number.isFinite(rawLimit) &&
    Number.isInteger(rawLimit) &&
    rawLimit > 0;

  const msFormsQrLimit = clampMsFormsLimit(
    hasValidPositiveIntLimit ? rawLimit : fallbackCapacity
  );

  const rawCount = event?.msFormsQrGeneratedCount;
  const msFormsQrGeneratedCount =
    typeof rawCount === 'number' && Number.isFinite(rawCount)
      ? Math.max(0, Math.floor(rawCount))
      : 0;

  const msFormsUrl =
    typeof event?.msFormsUrl === 'string'
      ? event.msFormsUrl.trim().slice(0, BLUEPRINT_LIMITS.MS_FORMS_URL_MAX)
      : '';

  return {
    msFormsQrEnabled: Boolean(event?.msFormsQrEnabled),
    masterQrEnabled: event?.masterQrEnabled ?? true,
    bulkImportEnabled: event?.bulkImportEnabled ?? true,
    msFormsUrl,
    msFormsQrLimit,
    msFormsQrGeneratedCount,
  };
}

/**
 * Returns the active Master QR state only when Master QR method is enabled for the event.
 */
export function getEffectiveMasterQr(
  event: MasterQrCapableEvent | null | undefined
): MasterQrState | null {
  if (event?.masterQrEnabled === false) {
    return null;
  }
  return getEventMasterQr(event);
}

/**
 * Validates an optional MS Forms survey URL. Empty strings are permitted.
 */
export function validateMsFormsUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > BLUEPRINT_LIMITS.MS_FORMS_URL_MAX) {
    return `MS Forms bağlantısı en fazla ${BLUEPRINT_LIMITS.MS_FORMS_URL_MAX} karakter olabilir.`;
  }
  try {
    const parsed = new URL(trimmed);
    const validProtocol =
      parsed.protocol === 'http:' || parsed.protocol === 'https:';
    if (!validProtocol || !parsed.hostname) {
      return 'MS Forms bağlantısı geçerli bir http:// veya https:// adresi olmalıdır.';
    }
  } catch {
    return 'MS Forms bağlantısı geçerli bir http:// veya https:// adresi olmalıdır.';
  }
  return null;
}

/**
 * Validates the maximum MS Forms QR generation quota.
 */
export function validateMsFormsLimit(limit: number): string | null {
  if (
    typeof limit !== 'number' ||
    !Number.isFinite(limit) ||
    !Number.isInteger(limit) ||
    limit < BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MIN ||
    limit > BLUEPRINT_LIMITS.MS_FORMS_LIMIT_MAX
  ) {
    return 'Maksimum QR üretim limiti 1 ile 500.000 arasında bir tam sayı olmalıdır.';
  }
  return null;
}

/**
 * Builds a direct participant QR generation link (or 2-step form-first link) for MS Forms.
 */
export function buildMsFormsQrLink(
  origin: string,
  eventId: string,
  step?: 'form'
): string {
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  const encodedId = encodeURIComponent(eventId.trim());
  const stepQuery = step === 'form' ? '&step=form' : '';
  return `${cleanOrigin}/?forms-qr=${encodedId}${stepQuery}`;
}
