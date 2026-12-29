import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { resolveInitialTheme, getNextTheme } from '../hooks/useTheme.ts';

test('resolveInitialTheme with dark stored value', () => {
  assert.equal(resolveInitialTheme('dark', false), 'dark');
});

test('resolveInitialTheme with light stored value', () => {
  assert.equal(resolveInitialTheme('light', true), 'light');
});

test('resolveInitialTheme with null and prefers dark', () => {
  assert.equal(resolveInitialTheme(null, true), 'dark');
});

test('resolveInitialTheme with null and prefers light', () => {
  assert.equal(resolveInitialTheme(null, false), 'light');
});

test('resolveInitialTheme with invalid stored value', () => {
  assert.equal(resolveInitialTheme('invalid', true), 'dark');
});

test('getNextTheme for light', () => {
  assert.equal(getNextTheme('light'), 'dark');
});

test('getNextTheme for dark', () => {
  assert.equal(getNextTheme('dark'), 'light');
});
