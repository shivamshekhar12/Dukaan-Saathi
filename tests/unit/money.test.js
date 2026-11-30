import assert from 'node:assert/strict';
import test from 'node:test';
import { formatPaiseToINR, rupeesToPaise } from '../../server/src/ledger/money.js';

test('rupeesToPaise parses integer and decimal rupee values into positive integer paise', () => {
  assert.equal(rupeesToPaise('1'), 100);
  assert.equal(rupeesToPaise('250'), 25000);
  assert.equal(rupeesToPaise('12.5'), 1250);
  assert.equal(rupeesToPaise('12.50'), 1250);
  assert.equal(rupeesToPaise('₹1,48,650.75'), 14865075);
  assert.equal(rupeesToPaise(19.99), 1999);
});

test('rupeesToPaise rejects zero, negative, non-numeric, and >2 decimal inputs', () => {
  assert.throws(() => rupeesToPaise('0'));
  assert.throws(() => rupeesToPaise('0.00'));
  assert.throws(() => rupeesToPaise('-10'));
  assert.throws(() => rupeesToPaise(-5));
  assert.throws(() => rupeesToPaise('12.345'));
  assert.throws(() => rupeesToPaise('abc'));
  assert.throws(() => rupeesToPaise(NaN));
});

test('formatPaiseToINR formats integer paise using Indian numbering system', () => {
  assert.equal(formatPaiseToINR(0), '₹0');
  assert.equal(formatPaiseToINR(50000), '₹500');
  assert.equal(formatPaiseToINR(12550), '₹125.50');
  assert.equal(formatPaiseToINR(100000), '₹1,000');
  assert.equal(formatPaiseToINR(14865000), '₹1,48,650');
  assert.equal(formatPaiseToINR(14865050), '₹1,48,650.50');
  assert.equal(formatPaiseToINR(1000000000), '₹1,00,00,000');
  assert.equal(formatPaiseToINR(-10000000), '-₹1,00,000');
});
