import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  DEFAULT_TICKET_FETCH_LIMIT,
  TICKET_FETCH_STEP,
  MAX_TICKET_FETCH_LIMIT,
  DEFAULT_TICKET_UI_PAGE_SIZE,
  clampTicketFetchLimit,
  hasMoreTicketsToLoad,
  paginateItems,
} from './ticketPagination';

test('constants are correctly defined', () => {
  assert.strictEqual(DEFAULT_TICKET_FETCH_LIMIT, 500);
  assert.strictEqual(TICKET_FETCH_STEP, 500);
  assert.strictEqual(MAX_TICKET_FETCH_LIMIT, 50000);
  assert.strictEqual(DEFAULT_TICKET_UI_PAGE_SIZE, 50);
});

test('clampTicketFetchLimit handles edge cases', () => {
  assert.strictEqual(clampTicketFetchLimit(NaN), DEFAULT_TICKET_FETCH_LIMIT);
  assert.strictEqual(clampTicketFetchLimit(0), 1);
  assert.strictEqual(clampTicketFetchLimit(1200), 1200);
  assert.strictEqual(clampTicketFetchLimit(999999), MAX_TICKET_FETCH_LIMIT);
});

test('paginateItems handles empty list', () => {
  const result = paginateItems([], 1);
  assert.strictEqual(result.items.length, 0);
  assert.strictEqual(result.page, 1);
  assert.strictEqual(result.totalPages, 1);
  assert.strictEqual(result.totalItems, 0);
  assert.strictEqual(result.startIndex, 0);
  assert.strictEqual(result.endIndex, 0);
});

test('paginateItems handles exact page boundary', () => {
  const items = Array.from({ length: 100 }, (_, i) => `item${i}`);
  const result = paginateItems(items, 1, 50);
  assert.strictEqual(result.items.length, 50);
  assert.strictEqual(result.page, 1);
  assert.strictEqual(result.totalPages, 2);
  assert.strictEqual(result.totalItems, 100);
  assert.strictEqual(result.startIndex, 1);
  assert.strictEqual(result.endIndex, 50);
  
  const result2 = paginateItems(items, 2, 50);
  assert.strictEqual(result2.items.length, 50);
  assert.strictEqual(result2.page, 2);
  assert.strictEqual(result2.totalPages, 2);
  assert.strictEqual(result2.totalItems, 100);
  assert.strictEqual(result2.startIndex, 51);
  assert.strictEqual(result2.endIndex, 100);
});

test('paginateItems handles partial last page', () => {
  const items = Array.from({ length: 75 }, (_, i) => `item${i}`);
  const result = paginateItems(items, 2, 50);
  assert.strictEqual(result.items.length, 25);
  assert.strictEqual(result.page, 2);
  assert.strictEqual(result.totalPages, 2);
  assert.strictEqual(result.totalItems, 75);
  assert.strictEqual(result.startIndex, 51);
  assert.strictEqual(result.endIndex, 75);
});

test('paginateItems handles out-of-range page clamping', () => {
  const items = Array.from({ length: 100 }, (_, i) => `item${i}`);
  
  // Page 0 should clamp to 1
  let result = paginateItems(items, 0, 50);
  assert.strictEqual(result.page, 1);
  
  // Page -5 should clamp to 1
  result = paginateItems(items, -5, 50);
  assert.strictEqual(result.page, 1);
  
  // Page 999 should clamp to 2 (totalPages)
  result = paginateItems(items, 999, 50);
  assert.strictEqual(result.page, 2);
});

test('hasMoreTicketsToLoad works correctly', () => {
  assert.strictEqual(hasMoreTicketsToLoad(499, 500), false);
  assert.strictEqual(hasMoreTicketsToLoad(500, 500), true);
  assert.strictEqual(hasMoreTicketsToLoad(50000, 50000), false);
});
