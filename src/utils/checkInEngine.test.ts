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
import type {
  MasterQrState,
  ScanLogRecord,
  ScannerPermissions,
  TicketRecord,
} from '../types/event';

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

const baseMasterQr: MasterQrState = {
  code: 'https://kapiqr.app/master/VipAllAccess',
  sourceType: 'image',
  imageName: 'master.png',
  scanCount: 0,
  updatedAtIso: '2026-12-27T10:00:00.000Z',
  lastScannedAtIso: '',
  lastScannerName: '',
};

test('AC3: evaluateTicketScan allows unlimited consecutive Master QR scans even with re-entry disabled and restricted categories', () => {
  const restrictedScanner: ScannerPermissions = {
    ...baseScanner,
    canAllowReEntry: false,
    allowedCategories: ['VIP'], // Should not block Master QR
  };

  let currentMaster: MasterQrState | null = baseMasterQr;
  const ticketsSnapshot = structuredClone(sampleTickets);

  for (let i = 1; i <= 5; i += 1) {
    const outcome = evaluateTicketScan({
      rawPayload: baseMasterQr.code,
      tickets: ticketsSnapshot,
      scanner: restrictedScanner,
      eventId: 'evt_1',
      ownerId: 'owner_1',
      source: 'camera',
      isOffline: false,
      nowIso: `2026-12-27T18:0${i}:00.000Z`,
      scanId: `master_scan_${i}`,
      masterQr: currentMaster,
    });

    assert.equal(outcome.result, 'approved');
    assert.equal(outcome.isMasterQr, true);
    assert.equal(outcome.matchedTicket, null);
    assert.equal(outcome.updatedTicket, null);
    assert.equal(outcome.scanLog.result, 'approved');
    assert.equal(outcome.scanLog.category, 'Master QR');
    assert.ok(outcome.updatedMasterQr);
    assert.equal(outcome.updatedMasterQr.scanCount, i);

    currentMaster = outcome.updatedMasterQr;
  }

  assert.equal(currentMaster?.scanCount, 5);
  assert.deepEqual(ticketsSnapshot, sampleTickets);
});

test('AC4: Master QR increments separate counter by +1 per scan and reflects in buildDashboardAnalytics without altering ticket occupancy', () => {
  let currentMaster: MasterQrState = { ...baseMasterQr, scanCount: 0 };
  const scans: ScanLogRecord[] = [];
  const counts: number[] = [];
  const ticketsSnapshot = structuredClone(sampleTickets);

  for (let i = 1; i <= 3; i += 1) {
    const outcome = evaluateTicketScan({
      rawPayload: `KAPIQR:evt_1:${baseMasterQr.code}`,
      tickets: ticketsSnapshot,
      scanner: baseScanner,
      eventId: 'evt_1',
      ownerId: 'owner_1',
      source: 'manual',
      isOffline: false,
      nowIso: `2026-12-27T18:1${i}:00.000Z`,
      scanId: `m_count_${i}`,
      masterQr: currentMaster,
    });

    assert.equal(outcome.result, 'approved');
    assert.ok(outcome.updatedMasterQr);
    counts.push(outcome.updatedMasterQr.scanCount);
    currentMaster = outcome.updatedMasterQr;
    scans.push(outcome.scanLog);
  }

  assert.deepEqual(counts, [1, 2, 3]);
  assert.deepEqual(ticketsSnapshot, sampleTickets);
  for (const ticket of ticketsSnapshot) {
    assert.equal(ticket.checkInCount, 0);
  }

  const analytics = buildDashboardAnalytics(
    ticketsSnapshot,
    scans,
    Date.parse('2026-12-27T18:30:00.000Z'),
    currentMaster
  );

  assert.equal(analytics.checkedInTickets, 0);
  assert.equal(analytics.totalTickets, 2); // t3 is revoked
  assert.equal(analytics.masterQrScanCount, 3);
  assert.equal(analytics.approvedScans, 3);
});

test('Master QR negative/auth guards block unauthorized scanners and invalid payloads without incrementing counter, and regular tickets keep normal rules', () => {
  const initialMaster: MasterQrState = { ...baseMasterQr, scanCount: 4 };

  const inactiveScanner: ScannerPermissions = { ...baseScanner, active: false };
  const inactiveOutcome = evaluateTicketScan({
    rawPayload: initialMaster.code,
    tickets: sampleTickets,
    scanner: inactiveScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    masterQr: initialMaster,
  });
  assert.equal(inactiveOutcome.result, 'unauthorized_gate');
  assert.equal(inactiveOutcome.updatedMasterQr, null);

  const noScanScanner: ScannerPermissions = { ...baseScanner, canScan: false };
  const noScanOutcome = evaluateTicketScan({
    rawPayload: initialMaster.code,
    tickets: sampleTickets,
    scanner: noScanScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    masterQr: initialMaster,
  });
  assert.equal(noScanOutcome.result, 'unauthorized_gate');
  assert.equal(noScanOutcome.updatedMasterQr, null);

  const noManualScanner: ScannerPermissions = { ...baseScanner, canManualCheckIn: false };
  const noManualOutcome = evaluateTicketScan({
    rawPayload: initialMaster.code,
    tickets: sampleTickets,
    scanner: noManualScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'manual',
    isOffline: false,
    masterQr: initialMaster,
  });
  assert.equal(noManualOutcome.result, 'unauthorized_gate');
  assert.equal(noManualOutcome.updatedMasterQr, null);

  const emptyOutcome = evaluateTicketScan({
    rawPayload: '   ',
    tickets: sampleTickets,
    scanner: baseScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    masterQr: initialMaster,
  });
  assert.equal(emptyOutcome.result, 'invalid');
  assert.equal(emptyOutcome.updatedMasterQr, null);
  assert.equal(initialMaster.scanCount, 4);

  // Regular ticket with Master QR configured still follows approved -> duplicate
  const regularFirst = evaluateTicketScan({
    rawPayload: 'KAPI-VIP-101',
    tickets: sampleTickets,
    scanner: baseScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-27T18:40:00.000Z',
    masterQr: initialMaster,
  });
  assert.equal(regularFirst.result, 'approved');
  assert.equal(regularFirst.isMasterQr, false);
  assert.equal(regularFirst.updatedMasterQr, null);

  const updatedTickets = applyUpdatedTicket(sampleTickets, regularFirst.updatedTicket);
  const regularSecond = evaluateTicketScan({
    rawPayload: 'KAPI-VIP-101',
    tickets: updatedTickets,
    scanner: baseScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-27T18:41:00.000Z',
    masterQr: initialMaster,
  });
  assert.equal(regularSecond.result, 'duplicate');
  assert.equal(regularSecond.isMasterQr, false);
  assert.equal(regularSecond.updatedMasterQr, null);
});

test('evaluateTicketScan validates external imported codes (>64 char raw token & sanitized codes) and MS Forms KAPI-FRM codes', () => {
  const generalScanner: ScannerPermissions = {
    ...baseScanner,
    id: 'scn_gen',
    gateName: 'Ana Giriş',
    allowedCategories: ['Genel Giriş', 'VIP'],
  };

  const longExternalRaw =
    'https://external.example.org/checkin/TOKEN_ABC_1234567890_VERYLONGPAYLOAD_XYZ_9999';
  const longExternalStoredCode =
    'HTTPSEXTERNALEXAMPLEORGCHECKINTOKENABC1234567890VERYLONGPAYLOADX';
  assert.equal(longExternalStoredCode.length, 64);

  let tickets: TicketRecord[] = [
    {
      id: 'ext_1',
      eventId: 'evt_1',
      ownerId: 'owner_1',
      code: 'EXT202601',
      holderName: 'Harici QR #1',
      category: 'Genel Giriş',
      gate: 'Ana Giriş',
      status: 'valid',
      checkInCount: 0,
      lastCheckedInAt: '',
      lastScannerName: '',
    },
    {
      id: 'ext_2',
      eventId: 'evt_1',
      ownerId: 'owner_1',
      code: longExternalStoredCode,
      holderName: 'Harici QR #2',
      category: 'Genel Giriş',
      gate: 'Ana Giriş',
      status: 'valid',
      checkInCount: 0,
      lastCheckedInAt: '',
      lastScannerName: '',
    },
    {
      id: 'frm_1',
      eventId: 'evt_1',
      ownerId: 'owner_1',
      code: 'KAPI-FRM-4821A9',
      holderName: 'MS Forms Katılımcısı #1',
      category: 'Genel Giriş',
      gate: 'Ana Giriş',
      status: 'valid',
      checkInCount: 0,
      lastCheckedInAt: '',
      lastScannerName: '',
    },
  ];

  // 1. Plain / sanitized external code (scanned as EXT_2026_01, matched to EXT202601)
  const ext1First = evaluateTicketScan({
    rawPayload: 'EXT_2026_01',
    tickets,
    scanner: generalScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-27T19:00:00.000Z',
  });
  assert.equal(ext1First.result, 'approved');
  assert.equal(ext1First.matchedTicket?.id, 'ext_1');
  tickets = applyUpdatedTicket(tickets, ext1First.updatedTicket);

  const ext1Second = evaluateTicketScan({
    rawPayload: 'EXT202601',
    tickets,
    scanner: generalScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-27T19:01:00.000Z',
  });
  assert.equal(ext1Second.result, 'duplicate');

  // 2. >64 char raw external QR payload matched via sanitizeTicketCode(extractRawQrCandidate(...)).slice(0, 64)
  const extLongFirst = evaluateTicketScan({
    rawPayload: longExternalRaw,
    tickets,
    scanner: generalScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-27T19:02:00.000Z',
  });
  assert.equal(extLongFirst.result, 'approved');
  assert.equal(extLongFirst.matchedTicket?.id, 'ext_2');
  tickets = applyUpdatedTicket(tickets, extLongFirst.updatedTicket);

  const extLongSecond = evaluateTicketScan({
    rawPayload: `KAPIQR:evt_1:${longExternalRaw}`,
    tickets,
    scanner: generalScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-27T19:03:00.000Z',
  });
  assert.equal(extLongSecond.result, 'duplicate');

  // 3. MS Forms generated ticket (KAPI-FRM-...)
  const frmFirst = evaluateTicketScan({
    rawPayload: 'KAPIQR:evt_1:KAPI-FRM-4821A9',
    tickets,
    scanner: generalScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-27T19:04:00.000Z',
  });
  assert.equal(frmFirst.result, 'approved');
  assert.equal(frmFirst.matchedTicket?.id, 'frm_1');
  tickets = applyUpdatedTicket(tickets, frmFirst.updatedTicket);

  const frmSecond = evaluateTicketScan({
    rawPayload: 'KAPI-FRM-4821A9',
    tickets,
    scanner: generalScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-27T19:05:00.000Z',
  });
  assert.equal(frmSecond.result, 'duplicate');
});

test('evaluateTicketScan rejects legacy Master QR code when masterQrEnabled is false (masterQr: null)', () => {
  const outcome = evaluateTicketScan({
    rawPayload: baseMasterQr.code,
    tickets: sampleTickets,
    scanner: baseScanner,
    eventId: 'evt_1',
    ownerId: 'owner_1',
    source: 'camera',
    isOffline: false,
    nowIso: '2026-12-27T19:10:00.000Z',
    masterQr: null,
  });

  assert.equal(outcome.result, 'invalid');
  assert.equal(outcome.isMasterQr, false);
  assert.equal(outcome.updatedMasterQr, null);
});
