import test from 'node:test';
import assert from 'node:assert/strict';
import { getVibrationPattern } from './haptics.ts';
import { buildOperationalAlerts } from './operationalAlerts.ts';

test('getVibrationPattern returns short pulse for approved/reentry and double long pulse for rejections', () => {
  assert.equal(getVibrationPattern('approved'), 45);
  assert.equal(getVibrationPattern('reentry'), 45);
  assert.deepEqual(getVibrationPattern('duplicate'), [120, 70, 180]);
  assert.deepEqual(getVibrationPattern('unauthorized_gate'), [120, 70, 180]);
  assert.deepEqual(getVibrationPattern('invalid'), [120, 70, 180]);
});

test('buildOperationalAlerts returns empty list when metrics are below thresholds', () => {
  const alerts = buildOperationalAlerts({
    occupancyPercent: 45,
    checkedInTickets: 45,
    totalTickets: 100,
    pendingOfflineCount: 0,
    isOffline: false,
    lastHourScans: 30,
  });
  assert.equal(alerts.length, 0);
});

test('buildOperationalAlerts emits capacity warnings at 80%, 95%, and 100%', () => {
  const a80 = buildOperationalAlerts({
    occupancyPercent: 80,
    checkedInTickets: 80,
    totalTickets: 100,
    pendingOfflineCount: 0,
    isOffline: false,
    lastHourScans: 0,
  });
  assert.equal(a80.length, 1);
  assert.equal(a80[0].id, 'capacity_80');
  assert.equal(a80[0].severity, 'warning');

  const a95 = buildOperationalAlerts({
    occupancyPercent: 96,
    checkedInTickets: 96,
    totalTickets: 100,
    pendingOfflineCount: 0,
    isOffline: false,
    lastHourScans: 0,
  });
  assert.equal(a95.length, 1);
  assert.equal(a95[0].id, 'capacity_95');
  assert.equal(a95[0].severity, 'critical');

  const a100 = buildOperationalAlerts({
    occupancyPercent: 100,
    checkedInTickets: 100,
    totalTickets: 100,
    pendingOfflineCount: 0,
    isOffline: false,
    lastHourScans: 0,
  });
  assert.equal(a100.length, 1);
  assert.equal(a100[0].id, 'capacity_full');
  assert.equal(a100[0].severity, 'critical');
});

test('buildOperationalAlerts emits offline queue alerts at 10 and 50 and throughput info at 120', () => {
  const a10 = buildOperationalAlerts({
    occupancyPercent: 10,
    checkedInTickets: 10,
    totalTickets: 100,
    pendingOfflineCount: 10,
    isOffline: true,
    lastHourScans: 0,
  });
  assert.equal(a10[0].id, 'offline_queue_warning');
  assert.equal(a10[0].severity, 'warning');

  const a50 = buildOperationalAlerts({
    occupancyPercent: 10,
    checkedInTickets: 10,
    totalTickets: 100,
    pendingOfflineCount: 52,
    isOffline: false,
    lastHourScans: 125,
  });
  assert.equal(a50.length, 2);
  assert.equal(a50[0].id, 'offline_queue_critical');
  assert.equal(a50[0].severity, 'critical');
  assert.equal(a50[1].id, 'high_throughput');
  assert.equal(a50[1].severity, 'info');
});

test('buildOperationalAlerts hides capacity alerts when includeCapacityAlerts is false', () => {
  const alerts = buildOperationalAlerts({
    occupancyPercent: 100,
    checkedInTickets: 100,
    totalTickets: 100,
    pendingOfflineCount: 12,
    isOffline: true,
    lastHourScans: 130,
    includeCapacityAlerts: false,
  });
  assert.deepEqual(
    alerts.map((a) => a.id),
    ['offline_queue_warning', 'high_throughput']
  );
});
