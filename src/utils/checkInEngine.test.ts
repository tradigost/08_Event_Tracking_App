import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyUpdatedTicket,
  buildDashboardAnalytics,
  evaluateTicketScan,
  mergeScanLogs,
  normalizeQrPayload,
  validateEventInput,
  validateScannerInput,
  validateTicketInput,
} from './checkInEngine';
import type { ScanLogRecord, ScannerPermissions, TicketRecord } from '../types/event';

const baseScanner: ScannerPermissions = {
  id: 'scn_vip',
  label: 'Elif Kaya',
  gateName: 'VIP Kapısı',
  accessCode: 'VIP-01',
  canScan: true,
  canManualCheckIn: true,
  canAllowReEntry: false,
  canViewLiveStats: true,
  allowedCategories: ['VIP', 'Sahne Önü'],
  active: true,
};

const sampleTickets: TicketRecord[] = [
  {
    id: 't1',
    eventId: 'evt_1',
    ownerId: 'owner_1',
    code: 'KAPI-VIP-101',
    holderName: 'Deniz Arslan',
    category: 'VIP',
    gate: 'VIP Kapısı',
    status: 'valid',
    checkInCount: 0,
    lastCheckedInAt: '',
    lastScannerName: '',
  },
  {
    id: 't2',
    eventId: 'evt_1',
    ownerId: 'owner_1',
    code: 'KAPI-GEN-202',
    holderName: 'Mert Yılmaz',
    category: 'Genel Giriş',
    gate: 'Ana Giriş',
    status: 'valid',
    checkInCount: 0,
    lastCheckedInAt: '',
    lastScannerName: '',
  },
  {
    id: 't3',
    eventId: 'evt_1',
    ownerId: 'owner_1',
    code: 'KAPI-REV-303',
    holderName: 'İptal Bilet',
    category: 'VIP',
    gate: 'VIP Kapısı',
    status: 'revoked',
    checkInCount: 0,
    lastCheckedInAt: '',
    lastScannerName: '',
  },
];

test('normalizeQrPayload extracts plain, prefixed, and JSON QR payloads', () => {
  assert.equal(normalizeQrPayload('  kapi-vip-101  '), 'KAPI-VIP-101');
  assert.equal(normalizeQrPayload('KAPIQR:evt_1:kapi-vip-101'), 'KAPI-VIP-101');
  assert.equal(normalizeQrPayload('{"code":"kapi-gen-202"}'), 'KAPI-GEN-202');
  assert.equal(normalizeQrPayload(''), '');
});

test('evaluateTicketScan approves valid ticket and rejects duplicate when re-entry disabled', () => {
  const first = evaluateTicketScan({
    rawPayload: 'KAPIQR:evt_1:KAPI-VIP-101',
    tickets: sampleTickets,
    scanner: baseScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-21T18:10:00.000Z',
    scanId: 'scan_1',
  });

  assert.equal(first.result, 'approved');
  assert.equal(first.updatedTicket?.status, 'checked_in');
  assert.equal(first.updatedTicket?.checkInCount, 1);

  const nextTickets = applyUpdatedTicket(sampleTickets, first.updatedTicket);

  const second = evaluateTicketScan({
    rawPayload: 'KAPI-VIP-101',
    tickets: nextTickets,
    scanner: baseScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: true,
    nowIso: '2026-12-21T18:12:00.000Z',
    scanId: 'scan_2',
  });

  assert.equal(second.result, 'duplicate');
  assert.equal(second.updatedTicket, null);
  assert.equal(second.scanLog.offlineSynced, true);
});

test('evaluateTicketScan permits re-entry only when scanner has canAllowReEntry', () => {
  const checkedTickets = sampleTickets.map((t) =>
    t.id === 't1' ? { ...t, status: 'checked_in' as const, checkInCount: 1 } : t
  );
  const reentryScanner: ScannerPermissions = { ...baseScanner, canAllowReEntry: true };

  const outcome = evaluateTicketScan({
    rawPayload: 'KAPI-VIP-101',
    tickets: checkedTickets,
    scanner: reentryScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-21T18:30:00.000Z',
  });

  assert.equal(outcome.result, 'reentry');
  assert.equal(outcome.updatedTicket?.checkInCount, 2);
});

test('evaluateTicketScan enforces category gate restrictions, manual permission, and revoked status', () => {
  const wrongGate = evaluateTicketScan({
    rawPayload: 'KAPI-GEN-202',
    tickets: sampleTickets,
    scanner: baseScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
  });
  assert.equal(wrongGate.result, 'unauthorized_gate');

  const noManualScanner: ScannerPermissions = { ...baseScanner, canManualCheckIn: false };
  const blockedManual = evaluateTicketScan({
    rawPayload: 'KAPI-VIP-101',
    tickets: sampleTickets,
    scanner: noManualScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'manual',
    isOffline: false,
  });
  assert.equal(blockedManual.result, 'unauthorized_gate');

  const revokedAttempt = evaluateTicketScan({
    rawPayload: 'KAPI-REV-303',
    tickets: sampleTickets,
    scanner: baseScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
  });
  assert.equal(revokedAttempt.result, 'invalid');
});

test('mergeScanLogs deduplicates by id and sorts newest first', () => {
  const logA: ScanLogRecord = {
    id: 's1',
    eventId: 'evt_1',
    ownerId: 'o1',
    ticketCode: 'A1',
    holderName: 'Ali',
    category: 'VIP',
    result: 'approved',
    reason: 'OK',
    scannerId: 'sc1',
    scannerName: 'Kapı 1',
    gateName: 'Ana',
    source: 'camera',
    offlineSynced: false,
    scannedAtIso: '2026-12-21T17:00:00.000Z',
  };
  const logB: ScanLogRecord = {
    ...logA,
    id: 's2',
    ticketCode: 'B2',
    scannedAtIso: '2026-12-21T17:15:00.000Z',
  };
  const merged = mergeScanLogs([logA], [logA, logB]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 's2');
  assert.equal(merged[1].id, 's1');
});

test('buildDashboardAnalytics computes occupancy, hourly curve, and scanner counts', () => {
  const tickets: TicketRecord[] = [
    { ...sampleTickets[0], status: 'checked_in', checkInCount: 1 },
    sampleTickets[1],
    sampleTickets[2], // revoked, excluded from active capacity denominator
  ];
  const scans: ScanLogRecord[] = [
    {
      id: 's1',
      eventId: 'evt_1',
      ownerId: 'o1',
      ticketCode: 'KAPI-VIP-101',
      holderName: 'Deniz Arslan',
      category: 'VIP',
      result: 'approved',
      reason: 'OK',
      scannerId: 'sc1',
      scannerName: 'Elif Kaya',
      gateName: 'VIP Kapısı',
      source: 'camera',
      offlineSynced: true,
      scannedAtIso: '2026-12-21T18:10:00.000Z',
    },
    {
      id: 's2',
      eventId: 'evt_1',
      ownerId: 'o1',
      ticketCode: 'KAPI-VIP-101',
      holderName: 'Deniz Arslan',
      category: 'VIP',
      result: 'duplicate',
      reason: 'Mükerrer',
      scannerId: 'sc1',
      scannerName: 'Elif Kaya',
      gateName: 'VIP Kapısı',
      source: 'camera',
      offlineSynced: false,
      scannedAtIso: '2026-12-21T18:12:00.000Z',
    },
  ];

  const analytics = buildDashboardAnalytics(
    tickets,
    scans,
    Date.parse('2026-12-21T18:30:00.000Z')
  );

  assert.equal(analytics.totalTickets, 2);
  assert.equal(analytics.checkedInTickets, 1);
  assert.equal(analytics.occupancyPercent, 50);
  assert.equal(analytics.approvedScans, 1);
  assert.equal(analytics.duplicateScans, 1);
  assert.equal(analytics.lastHourScans, 1);
  assert.equal(analytics.offlineSyncedCount, 1);
  assert.equal(analytics.scannerPerformance[0].total, 2);
});

test('form validators reject invalid inputs and accept clean blueprint inputs', () => {
  assert.ok(validateEventInput({ title: 'A', venue: 'Mekan', eventDate: '2026-12-21', capacity: 100 }));
  assert.equal(validateEventInput({ title: 'İstanbul Festivali', venue: 'Zorlu PSM', eventDate: '2026-12-21', capacity: 1200 }), null);

  assert.ok(validateTicketInput({ holderName: 'Ali', code: 'ab', gate: 'Ana', category: 'VIP' }));
  assert.equal(validateTicketInput({ holderName: 'Ali Veli', code: 'KAPI-001', gate: 'Ana Giriş', category: 'VIP' }), null);

  assert.ok(validateScannerInput({ label: 'A', gateName: 'Ana', accessCode: 'KAPI-1', passcode: '1234', allowedCategories: ['VIP'] }));
  assert.ok(validateScannerInput({ label: 'Ahmet', gateName: 'Ana', accessCode: 'KAPI-1', passcode: '12', allowedCategories: ['VIP'] }));
  assert.equal(validateScannerInput({ label: 'Ahmet', gateName: 'Ana', accessCode: 'KAPI-1', passcode: '4829', allowedCategories: ['VIP'] }), null);
});
