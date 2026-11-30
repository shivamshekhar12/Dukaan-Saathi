import assert from 'node:assert/strict';
import test from 'node:test';
import { getIstDateString, getIstDayUtcBounds } from '../../server/src/summaries/time.js';

test('getIstDateString converts UTC timestamps accurately to Asia/Kolkata dates', () => {
  // 18:29:59 UTC is 23:59:59 IST on the same day
  assert.equal(getIstDateString('2026-11-30T18:29:59.000Z'), '2026-11-30');
  // 18:30:00 UTC is 00:00:00 IST on the next day
  assert.equal(getIstDateString('2026-11-30T18:30:00.000Z'), '2026-12-01');
  // 19:00:00 UTC on Nov 30 is 00:30:00 IST on Dec 1
  assert.equal(getIstDateString('2026-11-30T19:00:00.000Z'), '2026-12-01');
});

test('getIstDayUtcBounds returns exact half-open UTC bounds for an IST day', () => {
  const bounds = getIstDayUtcBounds('2026-12-01');
  assert.equal(bounds.startUtcIso, '2026-11-30T18:30:00.000Z');
  assert.equal(bounds.endUtcIso, '2026-12-01T18:30:00.000Z');
});

test('getIstDayUtcBounds rejects invalid or non-existent calendar dates', () => {
  assert.throws(() => getIstDayUtcBounds('2026-13-01'));
  assert.throws(() => getIstDayUtcBounds('2026-02-31'));
  assert.throws(() => getIstDayUtcBounds('not-a-date'));
});
