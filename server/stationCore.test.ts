import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApiApp } from './stationCore.js';
import { hashPasscode, verifyPasscode, signScannerToken, verifyScannerToken } from './auth.js';
import { checkRateLimit } from './auth.js';
import { generateUniqueGuestCode } from './store.js';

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
