import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import {
  applyMasterQrScan,
  decodeQrFromRgbaBuffer,
  getEventMasterQr,
  matchesMasterQr,
  normalizeMasterQrCode,
  validateMasterQrCode,
} from './masterQr';
import {
  loadOfflineMasterQrState,
  saveOfflineMasterQrState,
} from './offlineQueue';
import type { EventRecord, MasterQrState } from '../types/event';

function renderQrToRgba(payload: string, scale = 4, quietZoneModules = 4): {
  data: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const totalModules = modules.size + quietZoneModules * 2;
  const width = totalModules * scale;
  const height = totalModules * scale;
  const data = new Uint8ClampedArray(width * height * 4);

  // Fill white background
  data.fill(255);

  for (let row = 0; row < modules.size; row += 1) {
    for (let col = 0; col < modules.size; col += 1) {
      if (!modules.get(row, col)) continue;
      const startY = (row + quietZoneModules) * scale;
      const startX = (col + quietZoneModules) * scale;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const idx = ((startY + dy) * width + (startX + dx)) * 4;
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 255;
        }
      }
    }
  }

  return { data, width, height };
}

function makeMasterQr(overrides: Partial<MasterQrState> = {}): MasterQrState {
  return {
    code: 'MASTER-VIP-2026',
    sourceType: 'code',
    imageName: '',
    scanCount: 0,
    updatedAtIso: '2026-12-27T10:00:00.000Z',
    lastScannedAtIso: '',
    lastScannerName: '',
    ...overrides,
  };
}

test('normalizeMasterQrCode and validateMasterQrCode enforce bounds and preserve casing', () => {
  assert.equal(normalizeMasterQrCode('  https://example.com/AbC?t=XyZ  '), 'https://example.com/AbC?t=XyZ');
  assert.equal(normalizeMasterQrCode('  dGVzdFRva2Vu+/=  '), 'dGVzdFRva2Vu+/=');
  assert.equal(normalizeMasterQrCode('A'.repeat(600)).length, 512);

  assert.ok(validateMasterQrCode(''));
  assert.ok(validateMasterQrCode('   \t\n  '));
  assert.ok(validateMasterQrCode('X'.repeat(513)));

  assert.equal(validateMasterQrCode('X'.repeat(512)), null);
  assert.equal(validateMasterQrCode('https://kapiqr.app/pass/AbC123'), null);
});

test('getEventMasterQr handles unset, active state, and single active replacement', () => {
  const emptyEvent: Pick<
    EventRecord,
    | 'masterQrCode'
    | 'masterQrSourceType'
    | 'masterQrImageName'
    | 'masterQrScanCount'
    | 'masterQrUpdatedAt'
    | 'masterQrLastScannedAt'
    | 'masterQrLastScannerName'
  > = {};

  assert.equal(getEventMasterQr(null), null);
  assert.equal(getEventMasterQr(undefined), null);
  assert.equal(getEventMasterQr(emptyEvent), null);
  assert.equal(getEventMasterQr({ masterQrCode: '   ' }), null);

  const eventWithCodeA: EventRecord = {
    id: 'evt_1',
    ownerId: 'owner_1',
    ownerEmail: 'owner@example.com',
    title: 'Konser',
    venue: 'Sahne',
    eventDate: '2026-12-27',
    capacity: 500,
    coverKey: 'stage',
    status: 'active',
    driveBackupEnabled: false,
    driveFolderId: '',
    lastDriveBackupAt: '',
    masterQrCode: '  CODE_A  ',
    masterQrSourceType: 'image',
    masterQrImageName: 'master-a.png',
    masterQrScanCount: 4,
    masterQrUpdatedAt: '2026-12-27T11:00:00.000Z',
    masterQrLastScannedAt: '2026-12-27T11:30:00.000Z',
    masterQrLastScannerName: 'Kapı 1',
  };

  const stateA = getEventMasterQr(eventWithCodeA);
  assert.deepEqual(stateA, {
    code: 'CODE_A',
    sourceType: 'image',
    imageName: 'master-a.png',
    scanCount: 4,
    updatedAtIso: '2026-12-27T11:00:00.000Z',
    lastScannedAtIso: '2026-12-27T11:30:00.000Z',
    lastScannerName: 'Kapı 1',
  });

  // Replacing CODE_A with CODE_B keeps only CODE_B active and invalidates CODE_A
  const eventWithCodeB: EventRecord = {
    ...eventWithCodeA,
    masterQrCode: 'CODE_B',
    masterQrSourceType: 'code',
    masterQrImageName: '',
    masterQrScanCount: 0,
    masterQrUpdatedAt: '2026-12-27T12:00:00.000Z',
    masterQrLastScannedAt: '',
    masterQrLastScannerName: '',
  };

  const nextMaster = getEventMasterQr(eventWithCodeB);
  assert.ok(nextMaster);
  assert.equal(nextMaster.code, 'CODE_B');
  assert.equal(matchesMasterQr('CODE_B', nextMaster), true);
  assert.equal(matchesMasterQr('CODE_A', nextMaster), false);
});

test('decodeQrFromRgbaBuffer decodes real QR matrices and rejects blank/noise/invalid buffers', () => {
  const payloads = [
    'MASTER-PASS-2026',
    'https://example.com/vip/AbCdEf?token=XyZ_123',
    'KAPIQR:evt_42:https://example.com/vip:42',
  ];

  for (const payload of payloads) {
    const { data, width, height } = renderQrToRgba(payload, 4, 4);
    assert.equal(decodeQrFromRgbaBuffer(data, width, height), payload);
  }

  // Blank white image
  const blank = new Uint8ClampedArray(120 * 120 * 4).fill(255);
  assert.equal(decodeQrFromRgbaBuffer(blank, 120, 120), null);

  // Deterministic pseudo-noise buffer
  const noise = new Uint8ClampedArray(120 * 120 * 4);
  for (let i = 0; i < noise.length; i += 4) {
    const val = ((i * 73) % 256);
    noise[i] = val;
    noise[i + 1] = val;
    noise[i + 2] = val;
    noise[i + 3] = 255;
  }
  assert.equal(decodeQrFromRgbaBuffer(noise, 120, 120), null);

  // Invalid dimensions / truncated buffer
  assert.equal(decodeQrFromRgbaBuffer(new Uint8ClampedArray(0), 0, 0), null);
  assert.equal(decodeQrFromRgbaBuffer(new Uint8ClampedArray(16), 10, 10), null);
});

test('matchesMasterQr handles exact, case-sensitive URLs/Base64, case-insensitive plain codes, KAPIQR, and JSON', () => {
  // Plain alphanumeric/dash/underscore codes match case-insensitively
  const plainMaster = makeMasterQr({ code: 'vip-master-01' });
  assert.equal(matchesMasterQr('VIP-MASTER-01', plainMaster), true);
  assert.equal(matchesMasterQr('  vip-master-01  ', plainMaster), true);
  assert.equal(matchesMasterQr('KAPIQR:evt_1:VIP-MASTER-01', plainMaster), true);
  assert.equal(matchesMasterQr('{"code":"VIP-MASTER-01"}', plainMaster), true);
  assert.equal(matchesMasterQr('{"ticketCode":"vip-master-01"}', plainMaster), true);
  assert.equal(matchesMasterQr('VIP-MASTER-02', plainMaster), false);

  // Case-sensitive URLs
  const urlMaster = makeMasterQr({ code: 'https://example.com/AbC' });
  assert.equal(matchesMasterQr('https://example.com/AbC', urlMaster), true);
  assert.equal(matchesMasterQr('https://example.com/abc', urlMaster), false);
  assert.equal(
    matchesMasterQr('KAPIQR:evt_99:https://example.com/AbC', urlMaster),
    true
  );

  // KAPIQR with additional colons after 2nd colon preserves full URL/port
  const colonUrlMaster = makeMasterQr({ code: 'https://example.com/vip:42' });
  assert.equal(
    matchesMasterQr('KAPIQR:evt_99:https://example.com/vip:42', colonUrlMaster),
    true
  );
  assert.equal(
    matchesMasterQr('KAPIQR:evt_99:https://example.com/VIP:42', colonUrlMaster),
    false
  );

  // Base64 mixed-case token
  const b64Master = makeMasterQr({ code: 'AbCdEf+123/==' });
  assert.equal(matchesMasterQr('AbCdEf+123/==', b64Master), true);
  assert.equal(matchesMasterQr('abcdef+123/==', b64Master), false);

  // JSON stored master matched against plain scan and vice versa
  const jsonMaster = makeMasterQr({ code: '{"code":"https://example.com/Token9"}' });
  assert.equal(matchesMasterQr('https://example.com/Token9', jsonMaster), true);
  assert.equal(matchesMasterQr('https://example.com/token9', jsonMaster), false);

  // Empty / null checks
  assert.equal(matchesMasterQr('', plainMaster), false);
  assert.equal(matchesMasterQr('VIP-MASTER-01', null), false);
});

test('applyMasterQrScan is immutable and increments scanCount with metadata', () => {
  const initial = makeMasterQr({ scanCount: 2 });
  const next = applyMasterQrScan(initial, {
    nowIso: '2026-12-27T15:00:00.000Z',
    scannerName: 'Ana Giriş Görevlisi',
  });

  assert.equal(initial.scanCount, 2);
  assert.equal(initial.lastScannedAtIso, '');
  assert.equal(next.scanCount, 3);
  assert.equal(next.lastScannedAtIso, '2026-12-27T15:00:00.000Z');
  assert.equal(next.lastScannerName, 'Ana Giriş Görevlisi');
});

test('offlineQueue saveOfflineMasterQrState and loadOfflineMasterQrState round-trip and recover from malformed JSON', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      localStorage: {
        getItem(key: string) {
          return store.has(key) ? (store.get(key) ?? null) : null;
        },
        setItem(key: string, value: string) {
          store.set(key, String(value));
        },
      },
    },
  });

  try {
    const state = makeMasterQr({
      code: 'https://kapiqr.test/Master-Pass',
      sourceType: 'image',
      imageName: 'vip-qr.png',
      scanCount: 7,
      lastScannedAtIso: '2026-12-27T14:22:00.000Z',
      lastScannerName: 'Elif Kaya',
    });

    saveOfflineMasterQrState('evt_offline', state);
    assert.deepEqual(loadOfflineMasterQrState('evt_offline'), state);

    // Clearing to null removes active state
    saveOfflineMasterQrState('evt_offline', null);
    assert.equal(loadOfflineMasterQrState('evt_offline'), null);

    // Malformed JSON recovery
    store.set('kapiqr_offline_master_qr_v1_evt_corrupt', '{not-valid-json');
    assert.equal(loadOfflineMasterQrState('evt_corrupt'), null);

    // Empty code object recovery
    store.set(
      'kapiqr_offline_master_qr_v1_evt_empty_code',
      JSON.stringify({ code: '   ', scanCount: 5 })
    );
    assert.equal(loadOfflineMasterQrState('evt_empty_code'), null);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: prevWindow,
      });
    }
  }
});
