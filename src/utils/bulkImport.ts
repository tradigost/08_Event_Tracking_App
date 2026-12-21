import {
  BLUEPRINT_LIMITS,
  TICKET_CATEGORIES,
  TICKET_CODE_REGEX,
  type BulkImportRow,
  type BulkImportSummary,
  type TicketCategory,
} from '../types/event';

export const DEFAULT_GATE_BY_CATEGORY: Record<TicketCategory, string> = {
  VIP: 'VIP Kapısı',
  'Genel Giriş': 'Ana Giriş',
  'Sahne Önü': 'Kuzey Kapısı',
  'Basın / Ekip': 'Basın Kapısı',
};

const CATEGORY_PREFIX: Record<TicketCategory, string> = {
  VIP: 'VIP',
  'Genel Giriş': 'GEN',
  'Sahne Önü': 'SHN',
  'Basın / Ekip': 'BSN',
};

function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]/g, '');
}

const NAME_HEADER_KEYS = new Set([
  'adsoyad',
  'adisoyadi',
  'katilimci',
  'katilimciadi',
  'misafir',
  'misafiradi',
  'isim',
  'ad',
  'name',
  'fullname',
  'holdername',
  'attendee',
  'guest',
]);

const CATEGORY_HEADER_KEYS = new Set([
  'kategori',
  'biletkategorisi',
  'bilettipi',
  'biletturu',
  'tip',
  'category',
  'tickettype',
  'tier',
]);

const GATE_HEADER_KEYS = new Set([
  'kapi',
  'giris',
  'giriskapisi',
  'kapisi',
  'gate',
  'entrance',
  'door',
]);

const CODE_HEADER_KEYS = new Set([
  'biletkodu',
  'kod',
  'qrkod',
  'qrkodu',
  'code',
  'ticketcode',
  'qr',
  'barcode',
  'barkod',
]);

export function normalizeCategoryInput(raw: unknown): TicketCategory {
  if (typeof raw !== 'string') return 'Genel Giriş';
  const cleaned = normalizeHeaderKey(raw);
  if (!cleaned) return 'Genel Giriş';

  if (cleaned === 'vip' || cleaned.includes('vip') || cleaned.includes('protokol')) {
    return 'VIP';
  }
  if (
    cleaned.includes('sahne') ||
    cleaned.includes('front') ||
    cleaned.includes('pit') ||
    cleaned.includes('golden')
  ) {
    return 'Sahne Önü';
  }
  if (
    cleaned.includes('basin') ||
    cleaned.includes('ekip') ||
    cleaned.includes('press') ||
    cleaned.includes('staff') ||
    cleaned.includes('crew') ||
    cleaned.includes('gorevli')
  ) {
    return 'Basın / Ekip';
  }
  const exact = TICKET_CATEGORIES.find((cat) => normalizeHeaderKey(cat) === cleaned);
  return exact ?? 'Genel Giriş';
}

export function sanitizeTicketCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/İ/g, 'I')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ş/g, 'S')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9-]/g, '');
}

function generateCollisionFreeCode(
  category: TicketCategory,
  usedCodes: Set<string>,
  seedIndex: number
): string {
  const prefix = CATEGORY_PREFIX[category];
  let attempt = 0;
  while (attempt < 500) {
    const suffix = String((1000 + seedIndex * 7 + attempt * 13) % 9000 + 1000);
    const rand = Math.random().toString(36).slice(2, 4).toUpperCase();
    const candidate = `KAPI-${prefix}-${suffix}${attempt > 0 ? rand : ''}`;
    if (!usedCodes.has(candidate)) {
      return candidate;
    }
    attempt += 1;
  }
  return `KAPI-${prefix}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

function pickColumnValue(
  row: Record<string, unknown>,
  normalizedKeys: Map<string, string>,
  candidates: Set<string>
): string {
  for (const [normKey, originalKey] of normalizedKeys.entries()) {
    if (candidates.has(normKey)) {
      const value = row[originalKey];
      if (value !== undefined && value !== null) {
        return String(value).trim();
      }
    }
  }
  return '';
}

export function parseTicketRows(
  rawRows: Record<string, unknown>[],
  existingCodes: Iterable<string> = []
): BulkImportSummary {
  const existingSet = new Set<string>();
  for (const code of existingCodes) {
    const normalized = code.trim().toUpperCase();
    if (normalized) existingSet.add(normalized);
  }

  const seenInImport = new Set<string>();
  const detectedSet = new Set<string>();
  const parsedRows: BulkImportRow[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const rawRow = rawRows[i];
    if (!rawRow || typeof rawRow !== 'object') continue;

    const normalizedKeyMap = new Map<string, string>();
    for (const key of Object.keys(rawRow)) {
      if (!key || key.startsWith('__EMPTY')) continue;
      detectedSet.add(key);
      normalizedKeyMap.set(normalizeHeaderKey(key), key);
    }

    const holderNameRaw = pickColumnValue(rawRow, normalizedKeyMap, NAME_HEADER_KEYS);
    const categoryRaw = pickColumnValue(rawRow, normalizedKeyMap, CATEGORY_HEADER_KEYS);
    const gateRaw = pickColumnValue(rawRow, normalizedKeyMap, GATE_HEADER_KEYS);
    const codeRaw = pickColumnValue(rawRow, normalizedKeyMap, CODE_HEADER_KEYS);

    // Skip completely empty rows
    if (!holderNameRaw && !categoryRaw && !gateRaw && !codeRaw) {
      continue;
    }

    const rowNumber = i + 2; // 1-based Excel row assuming header on row 1
    const holderName = holderNameRaw.slice(0, BLUEPRINT_LIMITS.HOLDER_NAME_MAX);
    const category = normalizeCategoryInput(categoryRaw);
    const gate = (gateRaw || DEFAULT_GATE_BY_CATEGORY[category]).slice(
      0,
      BLUEPRINT_LIMITS.GATE_MAX
    );

    let code = '';
    let autoGeneratedCode = false;

    if (codeRaw) {
      code = sanitizeTicketCode(codeRaw).slice(0, BLUEPRINT_LIMITS.TICKET_CODE_MAX);
    } else {
      const allUsed = new Set<string>([...existingSet, ...seenInImport]);
      code = generateCollisionFreeCode(category, allUsed, i + 1);
      autoGeneratedCode = true;
    }

    if (holderName.length < BLUEPRINT_LIMITS.HOLDER_NAME_MIN) {
      parsedRows.push({
        rowNumber,
        holderName: holderName || '—',
        category,
        gate,
        code: code || '—',
        status: 'invalid',
        message: 'Katılımcı adı en az 2 karakter olmalıdır.',
        autoGeneratedCode,
      });
      continue;
    }

    if (
      code.length < BLUEPRINT_LIMITS.TICKET_CODE_MIN ||
      !TICKET_CODE_REGEX.test(code)
    ) {
      parsedRows.push({
        rowNumber,
        holderName,
        category,
        gate,
        code: code || codeRaw,
        status: 'invalid',
        message: 'Bilet kodu en az 4 karakter (A-Z, 0-9, tire) olmalıdır.',
        autoGeneratedCode,
      });
      continue;
    }

    if (existingSet.has(code)) {
      parsedRows.push({
        rowNumber,
        holderName,
        category,
        gate,
        code,
        status: 'duplicate',
        message: 'Bu bilet kodu etkinlikte zaten kayıtlı.',
        autoGeneratedCode,
      });
      continue;
    }

    if (seenInImport.has(code)) {
      parsedRows.push({
        rowNumber,
        holderName,
        category,
        gate,
        code,
        status: 'duplicate',
        message: 'Bu bilet kodu dosya içinde tekrar ediyor.',
        autoGeneratedCode,
      });
      continue;
    }

    seenInImport.add(code);
    parsedRows.push({
      rowNumber,
      holderName,
      category,
      gate,
      code,
      status: 'valid',
      message: autoGeneratedCode ? 'Otomatik QR kodu üretildi' : 'İçe aktarılmaya hazır',
      autoGeneratedCode,
    });
  }

  let validCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;
  for (const row of parsedRows) {
    if (row.status === 'valid') validCount += 1;
    else if (row.status === 'duplicate') duplicateCount += 1;
    else invalidCount += 1;
  }

  return {
    rows: parsedRows,
    validCount,
    duplicateCount,
    invalidCount,
    detectedColumns: Array.from(detectedSet),
  };
}

export async function parseSpreadsheetFile(
  file: File,
  existingCodes: Iterable<string>
): Promise<BulkImportSummary> {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return {
      rows: [],
      validCount: 0,
      duplicateCount: 0,
      invalidCount: 0,
      detectedColumns: [],
    };
  }
  const worksheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
    raw: false,
  });
  return parseTicketRows(rows, existingCodes);
}

export async function downloadTicketImportTemplate(): Promise<void> {
  const sampleRows = [
    {
      'Ad Soyad': 'Elif Korkmaz',
      Kategori: 'VIP',
      Kapı: 'VIP Kapısı',
      'Bilet Kodu': 'KAPI-VIP-5001',
    },
    {
      'Ad Soyad': 'Mert Yılmaz',
      Kategori: 'Genel Giriş',
      Kapı: 'Ana Giriş',
      'Bilet Kodu': '',
    },
    {
      'Ad Soyad': 'Seda Arslan',
      Kategori: 'Sahne Önü',
      Kapı: 'Kuzey Kapısı',
      'Bilet Kodu': 'KAPI-SHN-5002',
    },
    {
      'Ad Soyad': 'Hakan Çelik',
      Kategori: 'Basın / Ekip',
      Kapı: 'Basın Kapısı',
      'Bilet Kodu': '',
    },
  ];

  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [{ wch: 24 }, { wch: 16 }, { wch: 18 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Katılımcılar');
  XLSX.writeFile(wb, 'KapiQR_Bilet_Sablonu.xlsx');
}
