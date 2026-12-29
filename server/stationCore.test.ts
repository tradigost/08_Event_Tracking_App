import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createApiApp } from './stationCore.js';
import {
  checkRateLimit,
  firebaseConfig,
  hashPasscode,
  signScannerToken,
  verifyPasscode,
  verifyScannerToken,
} from './auth.js';
import {
  DATA_DIR,
  STORE_PATH,
  generateUniqueGuestCode,
  getStation,
  loadLocalStore,
  mergeMasterQrOnSync,
  normalizeStation,
  saveStation,
} from './store.js';
import type { StoredEventStation, StoredMasterQrRecord } from './types.js';

test('hashPasscode and verifyPasscode', async () => {
  const passcode = 'mySecretPasscode123';
  
  // Test valid passcode
  const hash = hashPasscode(passcode);
  assert.ok(typeof hash === 'string');
  assert.ok(hash.length > 0);
  
  // Verify correct passcode returns true
  assert.ok(verifyPasscode(passcode, hash));
  
  // Verify incorrect passcode returns false
  assert.ok(!verifyPasscode('wrongPasscode', hash));
  
  // Test malformed hash string returns false
  assert.ok(!verifyPasscode(passcode, 'not-a-valid-hash'));
  assert.ok(!verifyPasscode(passcode, 'scrypt$'));
  assert.ok(!verifyPasscode(passcode, 'scrypt$invalid$salt'));
});

test('signScannerToken and verifyScannerToken', () => {
  const payload = {
    scannerId: 'scanner123',
    eventId: 'event456',
    ownerId: 'owner789',
    accessCode: 'access000',
    exp: Date.now() + 3600000, // 1 hour from now
  };
  
  // Test valid token round-trip
  const token = signScannerToken(payload);
  assert.ok(typeof token === 'string');
  assert.ok(token.length > 0);
  
  const verified = verifyScannerToken(token);
  assert.ok(verified !== null);
  if (verified) {
    assert.equal(verified.scannerId, payload.scannerId);
    assert.equal(verified.eventId, payload.eventId);
    assert.equal(verified.ownerId, payload.ownerId);
    assert.equal(verified.accessCode, payload.accessCode);
  }
  
  // Test tampered signature returns null
  const tamperedToken = token.slice(0, -1) + (token.slice(-1) === 'a' ? 'b' : 'a');
  assert.ok(verifyScannerToken(tamperedToken) === null);
  
  // Test expired token returns null
  const expiredPayload = {
    ...payload,
    exp: Date.now() - 3600000, // 1 hour in the past
  };
  const expiredToken = signScannerToken(expiredPayload);
  assert.ok(verifyScannerToken(expiredToken) === null);
});

test('checkRateLimit', () => {
  const bucketKey = `test-rl-${Date.now()}`;
  const limit = 3;
  const windowMs = 10000; // 10 seconds
  
  // Should allow requests up to the limit
  assert.ok(checkRateLimit(bucketKey, limit, windowMs));
  assert.ok(checkRateLimit(bucketKey, limit, windowMs));
  assert.ok(checkRateLimit(bucketKey, limit, windowMs));
  
  // Should return false on limit + 1
  assert.ok(!checkRateLimit(bucketKey, limit, windowMs));
  
  // Test with different bucket key (should work again)
  const bucketKey2 = `test-rl-${Date.now() + 1}`;
  assert.ok(checkRateLimit(bucketKey2, limit, windowMs));
});

test('generateUniqueGuestCode', () => {
  const existingTickets = [
    { 
      id: 'ticket1', 
      eventId: 'event1', 
      ownerId: 'owner1', 
      code: 'KAPI-GEN-1234A',
      holderName: 'John Doe',
      category: 'Genel Giriş',
      gate: 'Ana Giriş',
      status: 'valid' as const,
      checkInCount: 0,
      lastCheckedInAt: '',
      lastScannerName: '',
    },
    { 
      id: 'ticket2', 
      eventId: 'event1', 
      ownerId: 'owner1', 
      code: 'KAPI-VIP-5678B',
      holderName: 'Jane Smith',
      category: 'VIP',
      gate: 'VIP Kapısı',
      status: 'valid' as const,
      checkInCount: 0,
      lastCheckedInAt: '',
      lastScannerName: '',
    },
    { 
      id: 'ticket3', 
      eventId: 'event1', 
      ownerId: 'owner1', 
      code: 'KAPI-SHN-9012C',
      holderName: 'Bob Johnson',
      category: 'Sahne Önü',
      gate: 'Kuzey Kapısı',
      status: 'valid' as const,
      checkInCount: 0,
      lastCheckedInAt: '',
      lastScannerName: '',
    },
  ];
  
  // Generate a few codes to test uniqueness
  const codes = [];
  for (let i = 0; i < 5; i++) {
    const code = generateUniqueGuestCode('Genel Giriş', existingTickets);
    codes.push(code);
    
    // Verify format matches expected pattern
    assert.ok(/^KAPI-[A-Z]+-\d{4}[A-F0-9]{2}$/.test(code));
    
    // Verify it doesn't collide with existing codes
    assert.ok(!existingTickets.some(t => t.code === code));
  }
  
  // Verify all generated codes are unique
  const uniqueCodes = new Set(codes);
  assert.equal(uniqueCodes.size, codes.length);
});

test('HTTP API integration tests', async () => {
  const app = createApiApp();
  let server: http.Server | null = null;
  
  try {
    // Start server on ephemeral port
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => {
      server!.once('listening', resolve);
    });
    
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    
    // Test GET /api/health
    const healthResponse = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthResponse.status, 200);
    const healthData = await healthResponse.json();
    assert.ok(healthData.ok === true);
    
    // Test POST /api/owner/hash-passcode without authorization header
    const hashPasscodeResponse = await fetch(`${baseUrl}/api/owner/hash-passcode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'test123' }),
    });
    assert.equal(hashPasscodeResponse.status, 401);
    
    // Test GET /api/scanner/manifest without authorization header
    const manifestResponse = await fetch(`${baseUrl}/api/scanner/manifest`);
    assert.equal(manifestResponse.status, 401);
    
  } finally {
    if (server) {
      server.close();
    }
  }
});

function createOwnerAuthTestHarness(projectId = 'kapiqr-test-project') {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const kid = 'test-kid-1';

  const signOwnerToken = (uid = 'owner_test_1', email = 'owner@kapiqr.test') => {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        aud: projectId,
        iss: `https://securetoken.google.com/${projectId}`,
        sub: uid,
        email,
        email_verified: true,
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString('base64url');
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    signer.end();
    const signature = signer.sign(privateKey).toString('base64url');
    return `${header}.${payload}.${signature}`;
  };

  const prevProjectId = firebaseConfig.projectId;
  const originalFetch = globalThis.fetch;
  firebaseConfig.projectId = projectId;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://www.googleapis.com/robot/v1/metadata/x509/')) {
      return new Response(JSON.stringify({ [kid]: publicKey }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'cache-control': 'max-age=0',
        },
      });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const restore = () => {
    firebaseConfig.projectId = prevProjectId;
    globalThis.fetch = originalFetch;
  };

  return { signOwnerToken, restore };
}

function captureStoreSnapshot() {
  const hadDataDir = fs.existsSync(DATA_DIR);
  const hadStoreFile = fs.existsSync(STORE_PATH);
  const prevRawStore = hadStoreFile ? fs.readFileSync(STORE_PATH, 'utf-8') : null;
  return () => {
    const memStore = loadLocalStore();
    for (const key of Object.keys(memStore)) {
      if (key.startsWith('evt_m2_')) {
        delete memStore[key];
      }
    }
    if (hadStoreFile && prevRawStore !== null) {
      fs.writeFileSync(STORE_PATH, prevRawStore, 'utf-8');
    } else if (fs.existsSync(STORE_PATH)) {
      fs.rmSync(STORE_PATH, { force: true });
      if (!hadDataDir && fs.existsSync(DATA_DIR)) {
        try {
          fs.rmdirSync(DATA_DIR);
        } catch {
          // Leave directory if non-empty
        }
      }
    }
  };
}

test('Master QR persistence: normalizeStation, saveStation -> getStation, and mergeMasterQrOnSync', async () => {
  const restoreStore = captureStoreSnapshot();
  const eventId = `evt_m2_persist_${Date.now()}`;

  try {
    // Legacy station missing masterQr normalizes cleanly to null
    const legacyNormalized = normalizeStation({
      eventId,
      ownerId: 'owner_1',
      eventTitle: 'Eski Etkinlik',
      eventVenue: 'Mekan',
      eventDate: '2026-12-27',
      eventCoverKey: 'stage',
      capacity: 100,
      selfRegistrationEnabled: false,
      allowedRegistrationCategories: ['Genel Giriş'],
      tickets: [],
      scanners: [],
      scans: [],
      pendingGuestTickets: [],
      updatedAtIso: '2026-12-27T10:00:00.000Z',
    } as unknown as StoredEventStation);
    assert.equal(legacyNormalized.masterQr, null);

    // Round-trip saveStation -> getStation + disk JSON verification
    const masterQr: StoredMasterQrRecord = {
      code: 'https://kapiqr.app/master/VipToken1',
      sourceType: 'image',
      imageName: 'vip-master.png',
      scanCount: 7,
      updatedAtIso: '2026-12-27T11:00:00.000Z',
      lastScannedAtIso: '2026-12-27T11:15:00.000Z',
      lastScannerName: 'Elif Kaya',
    };
    await saveStation({ ...legacyNormalized, masterQr });

    const reloaded = await getStation(eventId);
    assert.ok(reloaded);
    assert.deepEqual(reloaded.masterQr, masterQr);

    const diskParsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as Record<string, StoredEventStation>;
    assert.deepEqual(diskParsed[eventId]?.masterQr, masterQr);

    // mergeMasterQrOnSync cases
    assert.deepEqual(mergeMasterQrOnSync(masterQr, undefined), masterQr);
    assert.equal(mergeMasterQrOnSync(masterQr, null), null);
    assert.equal(mergeMasterQrOnSync(masterQr, { ...masterQr, code: '   ' }), null);

    // Same (code, updatedAtIso): preserves max scanCount and latest timestamp/scanner
    const mergedSame = mergeMasterQrOnSync(masterQr, {
      ...masterQr,
      scanCount: 3,
      lastScannedAtIso: '2026-12-27T11:05:00.000Z',
      lastScannerName: 'Eski Kapı',
    });
    assert.deepEqual(mergedSame, masterQr);

    const mergedNewer = mergeMasterQrOnSync(masterQr, {
      ...masterQr,
      scanCount: 9,
      lastScannedAtIso: '2026-12-27T11:25:00.000Z',
      lastScannerName: 'Yeni Kapı',
    });
    assert.equal(mergedNewer?.scanCount, 9);
    assert.equal(mergedNewer?.lastScannedAtIso, '2026-12-27T11:25:00.000Z');
    assert.equal(mergedNewer?.lastScannerName, 'Yeni Kapı');

    // Different code or updatedAtIso replaces cleanly
    const replacedCode: StoredMasterQrRecord = {
      ...masterQr,
      code: 'CODE_B',
      scanCount: 0,
      updatedAtIso: '2026-12-27T12:00:00.000Z',
      lastScannedAtIso: '',
      lastScannerName: '',
    };
    assert.deepEqual(mergeMasterQrOnSync(masterQr, replacedCode), replacedCode);
  } finally {
    restoreStore();
  }
});

test('Master QR HTTP E2E & boundary guards (/api/owner/sync-station -> /api/scanner/login -> /api/scanner/sync-scans -> /api/scanner/manifest)', async () => {
  const restoreStore = captureStoreSnapshot();
  const authHarness = createOwnerAuthTestHarness();
  const app = createApiApp();
  let server: http.Server | null = null;

  const eventId = `evt_m2_e2e_${Date.now()}`;
  const ownerUid = 'owner_m2_1';
  const ownerToken = authHarness.signOwnerToken(ownerUid);
  const scannerPasscode = '4829';
  const scannerAccessCode = `GATE-${String(Date.now()).slice(-4)}`;
  const prefixSharedMasterCode =
    'KAPI-VIP-101-MASTER-TOKEN-THAT-EXCEEDS-64-CHARACTERS-FOR-PREFIX-NON-COLLISION-TEST';

  const baseTickets = [
    {
      id: 't_reg_1',
      eventId,
      ownerId: ownerUid,
      code: prefixSharedMasterCode.slice(0, 64), // shares exact 64-char prefix with master code
      holderName: 'Deniz Arslan',
      category: 'VIP',
      gate: 'VIP Kapısı',
      status: 'valid' as const,
      checkInCount: 0,
      lastCheckedInAt: '',
      lastScannerName: '',
    },
  ];

  const baseScanners = [
    {
      id: 'scn_1',
      eventId,
      ownerId: ownerUid,
      label: 'Elif Kaya',
      gateName: 'VIP Kapısı',
      accessCode: scannerAccessCode,
      passcodeHash: hashPasscode(scannerPasscode),
      canScan: true,
      canManualCheckIn: true,
      canAllowReEntry: false,
      canViewLiveStats: true,
      allowedCategories: ['VIP'],
      active: true,
      scanCount: 0,
    },
  ];

  const masterA: StoredMasterQrRecord = {
    code: prefixSharedMasterCode,
    sourceType: 'code',
    imageName: '',
    scanCount: 0,
    updatedAtIso: '2026-12-27T10:00:00.000Z',
    lastScannedAtIso: '',
    lastScannerName: '',
  };

  try {
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => {
      server!.once('listening', resolve);
    });
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Owner syncs station with active Master QR (scanCount: 0)
    const syncOwnerRes = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId,
        eventTitle: 'M2 Master QR E2E',
        eventVenue: 'Zorlu PSM',
        eventDate: '2026-12-27',
        eventCoverKey: 'stage',
        capacity: 300,
        selfRegistrationEnabled: false,
        allowedRegistrationCategories: ['VIP'],
        masterQr: masterA,
        tickets: baseTickets,
        scanners: baseScanners,
        scans: [],
      }),
    });
    assert.equal(syncOwnerRes.status, 200);
    const syncOwnerBody = await syncOwnerRes.json();
    assert.equal(syncOwnerBody.ok, true);
    assert.equal(syncOwnerBody.masterQr.code, masterA.code);
    assert.equal(syncOwnerBody.masterQr.scanCount, 0);

    // 2. Scanner logs in and receives masterQr in login response + session.masterQr
    const loginRes = await fetch(`${baseUrl}/api/scanner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessCode: scannerAccessCode, passcode: scannerPasscode }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.masterQr.code, masterA.code);
    assert.equal(loginBody.session.masterQr.code, masterA.code);
    const scannerToken = loginBody.session.token as string;

    // Manifest also returns masterQr
    const manifestBefore = await fetch(`${baseUrl}/api/scanner/manifest`, {
      headers: { Authorization: `Bearer ${scannerToken}` },
    });
    assert.equal(manifestBefore.status, 200);
    const manifestBeforeBody = await manifestBefore.json();
    assert.equal(manifestBeforeBody.masterQr.code, masterA.code);
    assert.equal(manifestBeforeBody.masterQr.scanCount, 0);

    // 3. Scanner syncs 3 consecutive approved Master QR scans
    const makeMasterScanItem = (scanId: string, scannedAtIso: string, code = masterA.code, updatedAt = masterA.updatedAtIso) => ({
      scan: {
        id: scanId,
        eventId,
        ownerId: ownerUid,
        ticketCode: code.slice(0, 64),
        holderName: 'Master QR (Sınırsız Geçiş)',
        category: 'Master QR',
        result: 'approved',
        reason: 'Master QR girişi onaylandı',
        scannerId: 'scn_1',
        scannerName: 'Elif Kaya',
        gateName: 'VIP Kapısı',
        source: 'camera',
        offlineSynced: false,
        scannedAtIso,
      },
      ticketId: null,
      newCheckInCount: 0,
      queuedAtIso: scannedAtIso,
      isMasterQr: true,
      masterQrCode: code,
      masterQrUpdatedAt: updatedAt,
    });

    const syncScansRes = await fetch(`${baseUrl}/api/scanner/sync-scans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${scannerToken}`,
      },
      body: JSON.stringify({
        items: [
          makeMasterScanItem('m_scan_1', '2026-12-27T18:01:00.000Z'),
          makeMasterScanItem('m_scan_2', '2026-12-27T18:02:00.000Z'),
          makeMasterScanItem('m_scan_3', '2026-12-27T18:03:00.000Z'),
        ],
      }),
    });
    assert.equal(syncScansRes.status, 200);
    const syncScansBody = await syncScansRes.json();
    assert.deepEqual(syncScansBody.syncedIds, ['m_scan_1', 'm_scan_2', 'm_scan_3']);
    assert.equal(syncScansBody.masterQr.scanCount, 3);
    assert.equal(syncScansBody.tickets[0].checkInCount, 0);
    assert.equal(syncScansBody.tickets[0].status, 'valid');

    // Manifest & getStation reload both confirm persisted scanCount === 3
    const manifestAfter = await fetch(`${baseUrl}/api/scanner/manifest`, {
      headers: { Authorization: `Bearer ${scannerToken}` },
    });
    assert.equal(manifestAfter.status, 200);
    const manifestAfterBody = await manifestAfter.json();
    assert.equal(manifestAfterBody.masterQr.scanCount, 3);

    const storedAfterScans = await getStation(eventId);
    assert.equal(storedAfterScans?.masterQr?.scanCount, 3);

    // 4. Idempotency: re-sending an already-recorded scan ID does not double-increment
    const duplicateSyncRes = await fetch(`${baseUrl}/api/scanner/sync-scans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${scannerToken}`,
      },
      body: JSON.stringify({
        items: [makeMasterScanItem('m_scan_2', '2026-12-27T18:02:00.000Z')],
      }),
    });
    assert.equal(duplicateSyncRes.status, 200);
    const duplicateSyncBody = await duplicateSyncRes.json();
    assert.deepEqual(duplicateSyncBody.syncedIds, ['m_scan_2']);
    assert.equal(duplicateSyncBody.masterQr.scanCount, 3);

    // 5. Regular ticket sharing 64-char prefix does NOT increment masterQr.scanCount
    const regularScanRes = await fetch(`${baseUrl}/api/scanner/sync-scans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${scannerToken}`,
      },
      body: JSON.stringify({
        items: [
          {
            scan: {
              id: 'reg_scan_1',
              eventId,
              ownerId: ownerUid,
              ticketCode: prefixSharedMasterCode.slice(0, 64),
              holderName: 'Deniz Arslan',
              category: 'VIP',
              result: 'approved',
              reason: 'Giriş onaylandı',
              scannerId: 'scn_1',
              scannerName: 'Elif Kaya',
              gateName: 'VIP Kapısı',
              source: 'camera',
              offlineSynced: false,
              scannedAtIso: '2026-12-27T18:04:00.000Z',
            },
            ticketId: 't_reg_1',
            newCheckInCount: 1,
            queuedAtIso: '2026-12-27T18:04:00.000Z',
          },
        ],
      }),
    });
    assert.equal(regularScanRes.status, 200);
    const regularScanBody = await regularScanRes.json();
    assert.deepEqual(regularScanBody.syncedIds, ['reg_scan_1']);
    assert.equal(regularScanBody.tickets[0].checkInCount, 1);
    assert.equal(regularScanBody.tickets[0].status, 'checked_in');
    assert.equal(regularScanBody.masterQr.scanCount, 3);

    // 6. Replaced Master QR stale-attribution guard (masterA -> CODE_B)
    const masterB: StoredMasterQrRecord = {
      code: 'CODE_B',
      sourceType: 'code',
      imageName: '',
      scanCount: 0,
      updatedAtIso: '2026-12-27T18:05:00.000Z',
      lastScannedAtIso: '',
      lastScannerName: '',
    };
    const replaceRes = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId,
        eventTitle: 'M2 Master QR E2E',
        eventVenue: 'Zorlu PSM',
        eventDate: '2026-12-27',
        eventCoverKey: 'stage',
        capacity: 300,
        selfRegistrationEnabled: false,
        allowedRegistrationCategories: ['VIP'],
        masterQr: masterB,
        tickets: regularScanBody.tickets,
        scanners: baseScanners,
        scans: [],
      }),
    });
    assert.equal(replaceRes.status, 200);

    const staleMasterSyncRes = await fetch(`${baseUrl}/api/scanner/sync-scans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${scannerToken}`,
      },
      body: JSON.stringify({
        items: [
          makeMasterScanItem('m_scan_stale_a', '2026-12-27T18:06:00.000Z', masterA.code, masterA.updatedAtIso),
        ],
      }),
    });
    assert.equal(staleMasterSyncRes.status, 200);
    const staleMasterSyncBody = await staleMasterSyncRes.json();
    assert.deepEqual(staleMasterSyncBody.syncedIds, ['m_scan_stale_a']);
    assert.equal(staleMasterSyncBody.masterQr.code, 'CODE_B');
    assert.equal(staleMasterSyncBody.masterQr.scanCount, 0);
    assert.ok(
      staleMasterSyncBody.scans.some((s: { id: string }) => s.id === 'm_scan_stale_a')
    );

    // 7. Null-dereference guard: owner clears Master QR (null), queued isMasterQr scan still returns 200 & syncedIds
    const clearRes = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId,
        eventTitle: 'M2 Master QR E2E',
        eventVenue: 'Zorlu PSM',
        eventDate: '2026-12-27',
        eventCoverKey: 'stage',
        capacity: 300,
        selfRegistrationEnabled: false,
        allowedRegistrationCategories: ['VIP'],
        masterQr: null,
        tickets: regularScanBody.tickets,
        scanners: baseScanners,
        scans: [],
      }),
    });
    assert.equal(clearRes.status, 200);

    const clearedMasterSyncRes = await fetch(`${baseUrl}/api/scanner/sync-scans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${scannerToken}`,
      },
      body: JSON.stringify({
        items: [
          makeMasterScanItem('m_scan_after_clear', '2026-12-27T18:07:00.000Z', 'CODE_B', masterB.updatedAtIso),
        ],
      }),
    });
    assert.equal(clearedMasterSyncRes.status, 200);
    const clearedMasterSyncBody = await clearedMasterSyncRes.json();
    assert.deepEqual(clearedMasterSyncBody.syncedIds, ['m_scan_after_clear']);
    assert.equal(clearedMasterSyncBody.masterQr, null);
    assert.ok(
      clearedMasterSyncBody.scans.some((s: { id: string }) => s.id === 'm_scan_after_clear')
    );
  } finally {
    if (server) {
      server.close();
    }
    authHarness.restore();
    restoreStore();
  }
});

test('M4 E2E: MS Forms QR flow, sync-station undefined preservation, pending-scans, and scanner check-in verification', async () => {
  const restoreStore = captureStoreSnapshot();
  const authHarness = createOwnerAuthTestHarness();
  const app = createApiApp();
  let server: http.Server | null = null;

  const eventId = `evt_m2_m4_e2e_${Date.now()}`;
  const ownerUid = 'owner_m4_1';
  const ownerToken = authHarness.signOwnerToken(ownerUid);
  const scannerPasscode = '5931';
  const scannerAccessCode = `FRM-${String(Date.now()).slice(-4)}`;
  const msFormsUrl = 'https://forms.office.com/r/KapiQrSurvey2026';

  const baseScanners = [
    {
      id: 'scn_frm_1',
      eventId,
      ownerId: ownerUid,
      label: 'Mert Demir',
      gateName: 'Ana Giriş',
      accessCode: scannerAccessCode,
      passcodeHash: hashPasscode(scannerPasscode),
      canScan: true,
      canManualCheckIn: true,
      canAllowReEntry: false,
      canViewLiveStats: true,
      allowedCategories: ['Genel Giriş', 'VIP'],
      active: true,
      scanCount: 0,
    },
  ];

  try {
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => {
      server!.once('listening', resolve);
    });
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Owner configures MS Forms ticketing via sync-station
    const syncRes = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId,
        eventTitle: 'M4 MS Forms E2E',
        eventVenue: 'Volkswagen Arena',
        eventDate: '2026-12-28',
        eventCoverKey: 'summit',
        capacity: 250,
        selfRegistrationEnabled: false,
        allowedRegistrationCategories: ['Genel Giriş'],
        msFormsQrEnabled: true,
        masterQrEnabled: true,
        bulkImportEnabled: false,
        msFormsUrl,
        msFormsQrLimit: 50,
        msFormsQrGeneratedCount: 0,
        tickets: [],
        scanners: baseScanners,
        scans: [],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncBody = await syncRes.json();
    assert.equal(syncBody.ok, true);
    assert.equal(syncBody.msFormsQrGeneratedCount, 0);
    assert.deepEqual(syncBody.ticketingConfig, {
      msFormsQrEnabled: true,
      masterQrEnabled: true,
      bulkImportEnabled: false,
      msFormsUrl,
      msFormsQrLimit: 50,
      msFormsQrGeneratedCount: 0,
    });

    // 2. Subsequent sync-station with undefined ticketing fields preserves existing server settings
    const reloadSyncRes = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId,
        eventTitle: 'M4 MS Forms E2E',
        eventVenue: 'Volkswagen Arena',
        eventDate: '2026-12-28',
        eventCoverKey: 'summit',
        capacity: 250,
        tickets: [],
        scanners: baseScanners,
        scans: [],
      }),
    });
    assert.equal(reloadSyncRes.status, 200);
    const reloadSyncBody = await reloadSyncRes.json();
    assert.deepEqual(reloadSyncBody.ticketingConfig, {
      msFormsQrEnabled: true,
      masterQrEnabled: true,
      bulkImportEnabled: false,
      msFormsUrl,
      msFormsQrLimit: 50,
      msFormsQrGeneratedCount: 0,
    });

    // 3. Public event endpoint reflects MS Forms settings
    const pubRes = await fetch(`${baseUrl}/api/public/event/${eventId}`);
    assert.equal(pubRes.status, 200);
    const pubBody = await pubRes.json();
    assert.equal(pubBody.msFormsQrEnabled, true);
    assert.equal(pubBody.msFormsUrl, msFormsUrl);
    assert.equal(pubBody.msFormsQrLimit, 50);
    assert.equal(pubBody.msFormsQrGeneratedCount, 0);
    assert.equal(pubBody.msFormsRemainingCount, 50);
    assert.equal(pubBody.masterQrEnabled, true);
    assert.equal(pubBody.bulkImportEnabled, false);

    // 4. Participant generates one-click unique MS Forms QR without extra form fields
    const genRes = await fetch(`${baseUrl}/api/public/ms-forms-qr/${eventId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientNonce: 'nonce_e2e_1' }),
    });
    assert.equal(genRes.status, 201);
    const genBody = await genRes.json();
    assert.match(genBody.ticket.code, /^KAPI-FRM-\d{4}[A-F0-9]{2}$/);
    assert.equal(genBody.ticket.holderName, 'MS Forms Katılımcısı #1');
    assert.equal(genBody.ticket.category, 'Genel Giriş');
    assert.equal(genBody.ticket.gate, 'Ana Giriş');
    assert.equal(genBody.ticket.status, 'valid');
    assert.deepEqual(genBody.msFormsStats, {
      generatedCount: 1,
      limit: 50,
      remaining: 49,
    });

    // 5. Owner pending-scans returns updated msFormsQrGeneratedCount and pendingGuestTickets
    const pendingRes = await fetch(`${baseUrl}/api/owner/pending-scans/${eventId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(pendingRes.status, 200);
    const pendingBody = await pendingRes.json();
    assert.equal(pendingBody.msFormsQrGeneratedCount, 1);
    assert.equal(pendingBody.pendingGuestTickets.length, 1);
    assert.equal(pendingBody.pendingGuestTickets[0].code, genBody.ticket.code);

    // 6. Scanner logs in, sees the MS Forms ticket, and verifies check-in end-to-end via sync-scans
    const loginRes = await fetch(`${baseUrl}/api/scanner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessCode: scannerAccessCode, passcode: scannerPasscode }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    const scannerToken = loginBody.session.token as string;
    const manifestTicket = loginBody.tickets.find(
      (t: { id: string; code: string }) => t.id === genBody.ticket.id
    );
    assert.ok(manifestTicket);
    assert.equal(manifestTicket.code, genBody.ticket.code);
    assert.equal(manifestTicket.status, 'valid');

    const syncScanRes = await fetch(`${baseUrl}/api/scanner/sync-scans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${scannerToken}`,
      },
      body: JSON.stringify({
        items: [
          {
            scan: {
              id: 'frm_scan_e2e_1',
              eventId,
              ownerId: ownerUid,
              ticketCode: genBody.ticket.code,
              holderName: genBody.ticket.holderName,
              category: 'Genel Giriş',
              result: 'approved',
              reason: 'Giriş onaylandı · Genel Giriş · Ana Giriş',
              scannerId: 'scn_frm_1',
              scannerName: 'Mert Demir',
              gateName: 'Ana Giriş',
              source: 'camera',
              offlineSynced: false,
              scannedAtIso: '2026-12-28T18:10:00.000Z',
            },
            ticketId: genBody.ticket.id,
            newCheckInCount: 1,
            queuedAtIso: '2026-12-28T18:10:00.000Z',
          },
        ],
      }),
    });
    assert.equal(syncScanRes.status, 200);
    const syncScanBody = await syncScanRes.json();
    assert.deepEqual(syncScanBody.syncedIds, ['frm_scan_e2e_1']);
    const checkedTicket = syncScanBody.tickets.find(
      (t: { id: string }) => t.id === genBody.ticket.id
    );
    assert.equal(checkedTicket.status, 'checked_in');
    assert.equal(checkedTicket.checkInCount, 1);
  } finally {
    if (server) {
      server.close();
    }
    authHarness.restore();
    restoreStore();
  }
});

test('M4 Limit & Concurrency: msFormsQrLimit enforcement, clientNonce idempotency at limit, Promise.all burst, and limit increase', async () => {
  const restoreStore = captureStoreSnapshot();
  const authHarness = createOwnerAuthTestHarness();
  const app = createApiApp();
  let server: http.Server | null = null;

  const eventIdSeq = `evt_m2_m4_limit_${Date.now()}`;
  const eventIdBurst = `evt_m2_m4_burst_${Date.now()}`;
  const ownerUid = 'owner_m4_limit';
  const ownerToken = authHarness.signOwnerToken(ownerUid);

  try {
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => {
      server!.once('listening', resolve);
    });
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Setup sequential limit=2 station
    const setupSeq = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId: eventIdSeq,
        eventTitle: 'M4 Limit Test',
        eventVenue: 'Salon A',
        eventDate: '2026-12-28',
        capacity: 100,
        msFormsQrEnabled: true,
        msFormsQrLimit: 2,
        msFormsQrGeneratedCount: 0,
        tickets: [],
        scanners: [],
        scans: [],
      }),
    });
    assert.equal(setupSeq.status, 200);

    // 1st generation -> 201
    const first = await fetch(`${baseUrl}/api/public/ms-forms-qr/${eventIdSeq}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientNonce: 'seq_nonce_1' }),
    });
    assert.equal(first.status, 201);
    const firstBody = await first.json();
    assert.equal(firstBody.msFormsStats.generatedCount, 1);
    assert.equal(firstBody.msFormsStats.remaining, 1);

    // 2nd generation (reaches limit 2) -> 201
    const second = await fetch(`${baseUrl}/api/public/ms-forms-qr/${eventIdSeq}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientNonce: 'seq_nonce_2' }),
    });
    assert.equal(second.status, 201);
    const secondBody = await second.json();
    assert.equal(secondBody.msFormsStats.generatedCount, 2);
    assert.equal(secondBody.msFormsStats.remaining, 0);
    assert.notEqual(secondBody.ticket.code, firstBody.ticket.code);

    // Repeating 2nd request's clientNonce at full limit -> 200 idempotent replay without incrementing count
    const replaySecond = await fetch(`${baseUrl}/api/public/ms-forms-qr/${eventIdSeq}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientNonce: 'seq_nonce_2' }),
    });
    assert.equal(replaySecond.status, 200);
    const replayBody = await replaySecond.json();
    assert.equal(replayBody.ticket.id, secondBody.ticket.id);
    assert.equal(replayBody.ticket.code, secondBody.ticket.code);
    assert.equal(replayBody.msFormsStats.generatedCount, 2);

    // New request at limit -> 409 Turkish limit error
    const blocked = await fetch(`${baseUrl}/api/public/ms-forms-qr/${eventIdSeq}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientNonce: 'seq_nonce_3_blocked' }),
    });
    assert.equal(blocked.status, 409);
    const blockedBody = await blocked.json();
    assert.match(blockedBody.error, /Maksimum QR üretim limitine ulaşıldı/);

    // Owner updates limit to 3 -> 3rd generation succeeds
    const raiseLimit = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId: eventIdSeq,
        eventTitle: 'M4 Limit Test',
        msFormsQrLimit: 3,
        tickets: [],
        scanners: [],
        scans: [],
      }),
    });
    assert.equal(raiseLimit.status, 200);
    const raiseBody = await raiseLimit.json();
    assert.equal(raiseBody.msFormsQrGeneratedCount, 2);
    assert.equal(raiseBody.ticketingConfig.msFormsQrLimit, 3);

    const third = await fetch(`${baseUrl}/api/public/ms-forms-qr/${eventIdSeq}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientNonce: 'seq_nonce_3_allowed' }),
    });
    assert.equal(third.status, 201);
    const thirdBody = await third.json();
    assert.equal(thirdBody.msFormsStats.generatedCount, 3);
    assert.equal(thirdBody.msFormsStats.remaining, 0);

    // Concurrent Promise.all burst (5 parallel requests against limit 2) never exceeds limit
    const setupBurst = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId: eventIdBurst,
        eventTitle: 'M4 Burst Test',
        eventVenue: 'Salon B',
        eventDate: '2026-12-28',
        capacity: 100,
        msFormsQrEnabled: true,
        msFormsQrLimit: 2,
        msFormsQrGeneratedCount: 0,
        tickets: [],
        scanners: [],
        scans: [],
      }),
    });
    assert.equal(setupBurst.status, 200);

    const burstResponses = await Promise.all(
      [1, 2, 3, 4, 5].map((idx) =>
        fetch(`${baseUrl}/api/public/ms-forms-qr/${eventIdBurst}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientNonce: `burst_nonce_${idx}` }),
        })
      )
    );

    const created = burstResponses.filter((r) => r.status === 201);
    const rejected = burstResponses.filter((r) => r.status === 409);
    assert.equal(created.length, 2);
    assert.equal(rejected.length, 3);

    const createdCodes = new Set<string>();
    for (const r of created) {
      const data = await r.json();
      createdCodes.add(data.ticket.code);
    }
    assert.equal(createdCodes.size, 2);

    for (const r of rejected) {
      const data = await r.json();
      assert.match(data.error, /Maksimum QR üretim limitine ulaşıldı/);
    }

    const burstStation = await getStation(eventIdBurst);
    assert.equal(burstStation?.msFormsQrGeneratedCount, 2);
    assert.equal(burstStation?.tickets.length, 2);
  } finally {
    if (server) {
      server.close();
    }
    authHarness.restore();
    restoreStore();
  }
});

test('M4 Method Restrictions & Register Fix: disabled MS Forms hides URL / returns 403, disabled Master QR returns null & blocks count, and /api/public/register persists unique code', async () => {
  const restoreStore = captureStoreSnapshot();
  const authHarness = createOwnerAuthTestHarness();
  const app = createApiApp();
  let server: http.Server | null = null;

  const eventId = `evt_m2_m4_restrict_${Date.now()}`;
  const ownerUid = 'owner_m4_restrict';
  const ownerToken = authHarness.signOwnerToken(ownerUid);
  const scannerPasscode = '7744';
  const scannerAccessCode = `RST-${String(Date.now()).slice(-4)}`;

  const savedMaster: StoredMasterQrRecord = {
    code: 'MASTER-SECRET-2026',
    sourceType: 'code',
    imageName: '',
    scanCount: 2,
    updatedAtIso: '2026-12-28T10:00:00.000Z',
    lastScannedAtIso: '',
    lastScannerName: '',
  };

  const baseScanners = [
    {
      id: 'scn_rst_1',
      eventId,
      ownerId: ownerUid,
      label: 'Ayşe Yılmaz',
      gateName: 'VIP Kapısı',
      accessCode: scannerAccessCode,
      passcodeHash: hashPasscode(scannerPasscode),
      canScan: true,
      canManualCheckIn: true,
      canAllowReEntry: false,
      canViewLiveStats: true,
      allowedCategories: ['VIP', 'Genel Giriş'],
      active: true,
      scanCount: 0,
    },
  ];

  try {
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => {
      server!.once('listening', resolve);
    });
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Sync event with msFormsQrEnabled: false (with hidden URL stored), masterQrEnabled: false (with savedMaster stored), selfRegistrationEnabled: true
    const syncRes = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId,
        eventTitle: 'M4 Restrictions Test',
        eventVenue: 'Salon C',
        eventDate: '2026-12-28',
        capacity: 150,
        selfRegistrationEnabled: true,
        allowedRegistrationCategories: ['VIP', 'Genel Giriş'],
        msFormsQrEnabled: false,
        msFormsUrl: 'https://forms.office.com/r/SecretFormUrl',
        msFormsQrLimit: 25,
        masterQrEnabled: false,
        masterQr: savedMaster,
        bulkImportEnabled: true,
        tickets: [],
        scanners: baseScanners,
        scans: [],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncBody = await syncRes.json();
    assert.equal(syncBody.masterQr, null);

    // 1. Public event hides msFormsUrl when msFormsQrEnabled === false
    const pubRes = await fetch(`${baseUrl}/api/public/event/${eventId}`);
    assert.equal(pubRes.status, 200);
    const pubBody = await pubRes.json();
    assert.equal(pubBody.msFormsQrEnabled, false);
    assert.equal(pubBody.msFormsUrl, '');
    assert.equal(pubBody.masterQrEnabled, false);

    // 2. POST /api/public/ms-forms-qr/:id returns 403 when disabled
    const blockedGenRes = await fetch(`${baseUrl}/api/public/ms-forms-qr/${eventId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientNonce: 'disabled_nonce' }),
    });
    assert.equal(blockedGenRes.status, 403);
    const blockedGenBody = await blockedGenRes.json();
    assert.match(blockedGenBody.error, /kapalıdır/);

    // 3. Scanner login, manifest, and sync-scans return masterQr: null and do NOT increment Master QR scanCount
    const loginRes = await fetch(`${baseUrl}/api/scanner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessCode: scannerAccessCode, passcode: scannerPasscode }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.masterQr, null);
    assert.equal(loginBody.session.masterQr, null);
    const scannerToken = loginBody.session.token as string;

    const manifestRes = await fetch(`${baseUrl}/api/scanner/manifest`, {
      headers: { Authorization: `Bearer ${scannerToken}` },
    });
    assert.equal(manifestRes.status, 200);
    const manifestBody = await manifestRes.json();
    assert.equal(manifestBody.masterQr, null);

    const masterSyncAttempt = await fetch(`${baseUrl}/api/scanner/sync-scans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${scannerToken}`,
      },
      body: JSON.stringify({
        items: [
          {
            scan: {
              id: 'm_disabled_scan_1',
              eventId,
              ownerId: ownerUid,
              ticketCode: savedMaster.code,
              holderName: 'Master QR (Sınırsız Geçiş)',
              category: 'Master QR',
              result: 'approved',
              reason: 'Master QR',
              scannerId: 'scn_rst_1',
              scannerName: 'Ayşe Yılmaz',
              gateName: 'VIP Kapısı',
              source: 'camera',
              offlineSynced: false,
              scannedAtIso: '2026-12-28T18:20:00.000Z',
            },
            ticketId: null,
            newCheckInCount: 0,
            queuedAtIso: '2026-12-28T18:20:00.000Z',
            isMasterQr: true,
            masterQrCode: savedMaster.code,
            masterQrUpdatedAt: savedMaster.updatedAtIso,
          },
        ],
      }),
    });
    assert.equal(masterSyncAttempt.status, 200);
    const masterSyncBody = await masterSyncAttempt.json();
    assert.equal(masterSyncBody.masterQr, null);

    const stationAfterAttempt = await getStation(eventId);
    assert.equal(stationAfterAttempt?.masterQr?.scanCount, 2);

    // 4. Fixed POST /api/public/register/:id generates unique KAPI-VIP-... code and persists via saveStation
    const reg1Res = await fetch(`${baseUrl}/api/public/register/${eventId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ holderName: 'Selin Demir', category: 'VIP' }),
    });
    assert.equal(reg1Res.status, 201);
    const reg1Body = await reg1Res.json();
    assert.match(reg1Body.ticket.code, /^KAPI-VIP-\d{4}[A-F0-9]{2}$/);

    const reg2Res = await fetch(`${baseUrl}/api/public/register/${eventId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ holderName: 'Can Kaya', category: 'VIP' }),
    });
    assert.equal(reg2Res.status, 201);
    const reg2Body = await reg2Res.json();
    assert.match(reg2Body.ticket.code, /^KAPI-VIP-\d{4}[A-F0-9]{2}$/);
    assert.notEqual(reg2Body.ticket.code, reg1Body.ticket.code);

    const reloadedStation = await getStation(eventId);
    assert.ok(reloadedStation?.tickets.some((t) => t.code === reg1Body.ticket.code));
    assert.ok(reloadedStation?.tickets.some((t) => t.code === reg2Body.ticket.code));

    const manifestAfterReg = await fetch(`${baseUrl}/api/scanner/manifest`, {
      headers: { Authorization: `Bearer ${scannerToken}` },
    });
    assert.equal(manifestAfterReg.status, 200);
    const manifestAfterRegBody = await manifestAfterReg.json();
    assert.ok(
      manifestAfterRegBody.tickets.some((t: { code: string }) => t.code === reg1Body.ticket.code)
    );
    assert.ok(
      manifestAfterRegBody.tickets.some((t: { code: string }) => t.code === reg2Body.ticket.code)
    );
  } finally {
    if (server) {
      server.close();
    }
    authHarness.restore();
    restoreStore();
  }
});

test('POST /api/owner/reset-scans/:eventId resets check-in counters, clears scans, preserves revoked tickets and Master QR code', async () => {
  const restoreStore = captureStoreSnapshot();
  const authHarness = createOwnerAuthTestHarness();
  const app = createApiApp();
  const ownerUid = 'owner_reset_test_1';
  const ownerToken = authHarness.signOwnerToken(ownerUid);

  let server: http.Server | null = null;
  try {
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected TCP address');
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const eventId = `evt_reset_e2e_${Date.now()}`;

    const syncRes = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId,
        eventTitle: 'Deneme Sıfırlama Etkinliği',
        eventVenue: 'Test Alanı',
        eventDate: '2026-12-29',
        capacity: 100,
        masterQrEnabled: true,
        masterQr: {
          code: 'MASTER-RESET-999',
          sourceType: 'code',
          imageName: '',
          scanCount: 7,
          updatedAtIso: '2026-12-29T10:00:00.000Z',
          lastScannedAtIso: '2026-12-29T10:05:00.000Z',
          lastScannerName: 'Kapı 1',
        },
        tickets: [
          {
            id: 't_checked_1',
            eventId,
            ownerId: ownerUid,
            code: 'KAPI-VIP-1001',
            holderName: 'Deneme Katılımcı',
            category: 'VIP',
            gate: 'Ana Giriş',
            status: 'checked_in',
            checkInCount: 2,
            lastCheckedInAt: '2026-12-29T10:04:00.000Z',
            lastScannerName: 'Kapı 1',
          },
          {
            id: 't_revoked_1',
            eventId,
            ownerId: ownerUid,
            code: 'KAPI-GEN-1002',
            holderName: 'İptal Bilet',
            category: 'Genel Giriş',
            gate: 'Ana Giriş',
            status: 'revoked',
            checkInCount: 0,
            lastCheckedInAt: '',
            lastScannerName: '',
          },
        ],
        scanners: [
          {
            id: 'scn_reset_1',
            eventId,
            ownerId: ownerUid,
            label: 'Kapı 1',
            gateName: 'Ana Giriş',
            accessCode: 'KAPI-R1',
            passcodeHash: hashPasscode('1234'),
            canScan: true,
            canManualCheckIn: true,
            canAllowReEntry: false,
            canViewLiveStats: true,
            allowedCategories: ['VIP', 'Genel Giriş'],
            active: true,
            scanCount: 9,
          },
        ],
        scans: [
          {
            id: 'scan_r_1',
            eventId,
            ownerId: ownerUid,
            ticketCode: 'KAPI-VIP-1001',
            holderName: 'Deneme Katılımcı',
            category: 'VIP',
            result: 'approved',
            reason: 'Onaylandı',
            scannerId: 'scn_reset_1',
            scannerName: 'Kapı 1',
            gateName: 'Ana Giriş',
            source: 'camera',
            offlineSynced: false,
            scannedAtIso: '2026-12-29T10:04:00.000Z',
          },
        ],
      }),
    });
    assert.equal(syncRes.status, 200);

    const resetRes = await fetch(`${baseUrl}/api/owner/reset-scans/${eventId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(resetRes.status, 200);
    const resetBody = await resetRes.json();
    assert.equal(resetBody.ok, true);
    assert.equal(resetBody.resetTicketCount, 1);
    assert.equal(resetBody.clearedScanCount, 1);
    assert.equal(resetBody.masterQr.code, 'MASTER-RESET-999');
    assert.equal(resetBody.masterQr.scanCount, 0);

    const afterReset = await getStation(eventId);
    assert.equal(afterReset?.scans.length, 0);
    assert.equal(afterReset?.scanners[0].scanCount, 0);
    assert.equal(afterReset?.masterQr?.scanCount, 0);
    assert.equal(afterReset?.masterQr?.code, 'MASTER-RESET-999');
    const checkedTicket = afterReset?.tickets.find((t) => t.id === 't_checked_1');
    const revokedTicket = afterReset?.tickets.find((t) => t.id === 't_revoked_1');
    assert.equal(checkedTicket?.status, 'valid');
    assert.equal(checkedTicket?.checkInCount, 0);
    assert.equal(revokedTicket?.status, 'revoked');

    // Subsequent sync with reset tickets must not resurrect old scan logs or counts
    const resyncRes = await fetch(`${baseUrl}/api/owner/sync-station`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        eventId,
        eventTitle: 'Deneme Sıfırlama Etkinliği',
        capacity: 100,
        masterQrEnabled: true,
        masterQr: afterReset?.masterQr,
        tickets: afterReset?.tickets ?? [],
        scanners: afterReset?.scanners ?? [],
        scans: [],
      }),
    });
    assert.equal(resyncRes.status, 200);
    const afterResync = await getStation(eventId);
    assert.equal(afterResync?.scans.length, 0);
    assert.equal(afterResync?.tickets.find((t) => t.id === 't_checked_1')?.checkInCount, 0);
  } finally {
    if (server) {
      server.close();
    }
    authHarness.restore();
    restoreStore();
  }
});
