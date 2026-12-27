import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMsFormsQrLink,
  getEffectiveMasterQr,
  getEventTicketingConfig,
  validateMsFormsLimit,
  validateMsFormsUrl,
} from './ticketingMethods.ts';
import type { EventRecord } from '../types/event.ts';

test('getEventTicketingConfig provides backward-compatible defaults for legacy events', () => {
  const fromUndefined = getEventTicketingConfig(undefined);
  assert.deepEqual(fromUndefined, {
    msFormsQrEnabled: false,
    masterQrEnabled: true,
    bulkImportEnabled: true,
    msFormsUrl: '',
    msFormsQrLimit: 100,
    msFormsQrGeneratedCount: 0,
  });

  const legacyEvent: Partial<EventRecord> = {
    id: 'evt_legacy',
    capacity: 350,
  };
  assert.deepEqual(getEventTicketingConfig(legacyEvent), {
    msFormsQrEnabled: false,
    masterQrEnabled: true,
    bulkImportEnabled: true,
    msFormsUrl: '',
    msFormsQrLimit: 350,
    msFormsQrGeneratedCount: 0,
  });

  // Clamps fallback capacity and explicit limits/counts safely
  const clamped = getEventTicketingConfig({
    capacity: 900000,
    msFormsQrEnabled: true,
    masterQrEnabled: false,
    bulkImportEnabled: false,
    msFormsUrl: '  https://forms.office.com/r/abc123  ',
    msFormsQrGeneratedCount: -4,
  });
  assert.deepEqual(clamped, {
    msFormsQrEnabled: true,
    masterQrEnabled: false,
    bulkImportEnabled: false,
    msFormsUrl: 'https://forms.office.com/r/abc123',
    msFormsQrLimit: 500000,
    msFormsQrGeneratedCount: 0,
  });

  const explicit = getEventTicketingConfig({
    capacity: 300,
    msFormsQrLimit: 45,
    msFormsQrGeneratedCount: 12.9,
  });
  assert.equal(explicit.msFormsQrLimit, 45);
  assert.equal(explicit.msFormsQrGeneratedCount, 12);
});

test('getEffectiveMasterQr returns null when masterQrEnabled is false and MasterQrState when enabled', () => {
  const baseMaster = {
    masterQrCode: 'https://kapiqr.app/master/VipAllAccess',
    masterQrSourceType: 'code' as const,
    masterQrImageName: '',
    masterQrScanCount: 3,
    masterQrUpdatedAt: '2026-12-27T10:00:00.000Z',
    masterQrLastScannedAt: '',
    masterQrLastScannerName: '',
  };

  assert.equal(
    getEffectiveMasterQr({ ...baseMaster, masterQrEnabled: false }),
    null
  );

  const enabledDefault = getEffectiveMasterQr(baseMaster);
  assert.ok(enabledDefault);
  assert.equal(enabledDefault.code, baseMaster.masterQrCode);
  assert.equal(enabledDefault.scanCount, 3);

  const enabledExplicit = getEffectiveMasterQr({
    ...baseMaster,
    masterQrEnabled: true,
  });
  assert.ok(enabledExplicit);
  assert.equal(enabledExplicit.code, baseMaster.masterQrCode);
});

test('validateMsFormsUrl accepts empty or http/https URLs and rejects invalid or oversized URLs in Turkish', () => {
  assert.equal(validateMsFormsUrl(''), null);
  assert.equal(validateMsFormsUrl('   '), null);
  assert.equal(validateMsFormsUrl('https://forms.office.com/r/testForm123'), null);
  assert.equal(validateMsFormsUrl('http://localhost:5173/form'), null);

  const jsError = validateMsFormsUrl('javascript:alert(1)');
  assert.ok(jsError);
  assert.match(jsError, /http:\/\/ veya https:\/\//);

  const ftpError = validateMsFormsUrl('ftp://example.com/form');
  assert.ok(ftpError);
  assert.match(ftpError, /http:\/\/ veya https:\/\//);

  const malformedError = validateMsFormsUrl('not-a-valid-url');
  assert.ok(malformedError);
  assert.match(malformedError, /geçerli/);

  const tooLongUrl = `https://forms.office.com/r/${'a'.repeat(480)}`;
  const lengthError = validateMsFormsUrl(tooLongUrl);
  assert.ok(lengthError);
  assert.match(lengthError, /500 karakter/);
});

test('validateMsFormsLimit enforces integer range 1..500000 with Turkish error messages', () => {
  assert.equal(validateMsFormsLimit(1), null);
  assert.equal(validateMsFormsLimit(250), null);
  assert.equal(validateMsFormsLimit(500000), null);

  for (const invalid of [0, -1, -100, 12.5, Number.NaN, 500001]) {
    const err = validateMsFormsLimit(invalid);
    assert.ok(err, `Expected error for limit=${String(invalid)}`);
    assert.match(err, /1 ile 500\.000 arasında bir tam sayı/);
  }
});

test('buildMsFormsQrLink constructs direct and two-step MS Forms QR links', () => {
  assert.equal(
    buildMsFormsQrLink('https://kapiqr.vercel.app/', 'evt 2026/1'),
    'https://kapiqr.vercel.app/?forms-qr=evt%202026%2F1'
  );
  assert.equal(
    buildMsFormsQrLink('https://kapiqr.vercel.app', 'evt_123', 'form'),
    'https://kapiqr.vercel.app/?forms-qr=evt_123&step=form'
  );
});
