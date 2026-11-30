import assert from 'node:assert/strict';
import test from 'node:test';
import {
  matchStoreCustomer,
  normalizeNameForMatching,
} from '../../server/src/ai/normalizers/customerNames.js';
import { detectAmbiguousDate } from '../../server/src/ai/normalizers/dates.js';
import {
  extractHindiNumberPaise,
  normalizeDevanagariDigits,
} from '../../server/src/ai/normalizers/hindiNumbers.js';

const NUMBER_CASES = [
  { input: 'Ramesh ko paanch sau rupaye ka udhaar diya', expectedPaise: 50000 },
  { input: 'रमेश को पांच सौ रुपये का उधार दिया', expectedPaise: 50000 },
  { input: 'Ramesh ko dedh sau rupaye ka udhaar', expectedPaise: 15000 },
  { input: 'डेढ़ सौ रुपये जमा किए', expectedPaise: 15000 },
  { input: 'dhai sau ka samaan diya', expectedPaise: 25000 },
  { input: 'ढाई सौ रुपये का उधार', expectedPaise: 25000 },
  { input: 'sava sau ka udhaar likho', expectedPaise: 12500 },
  { input: 'सवा सौ का उधार', expectedPaise: 12500 },
  { input: 'Ramesh ko hazaar rupaye diye', expectedPaise: 100000 },
  { input: 'दो हजार रुपये का माल खरीदा', expectedPaise: 200000 },
  { input: 'ek lakh ki bikri hui', expectedPaise: 10000000 },
  { input: '1 lakh ka maal kharida', expectedPaise: 10000000 },
  { input: 'Ramesh ko five hundred ka credit diya', expectedPaise: 50000 },
  { input: 'रमेश को ५०० रुपये का उधार दिया', expectedPaise: 50000 },
  { input: 'Ramesh ko 100 ya 200 ka udhaar', expectedPaise: null },
  { input: 'Ramesh ko kuch rupaye diye', expectedPaise: null },
];

for (const tc of NUMBER_CASES) {
  test(`hindiNumbers: "${tc.input}" -> ${tc.expectedPaise}`, () => {
    assert.equal(extractHindiNumberPaise(tc.input), tc.expectedPaise);
  });
}

test('normalizeDevanagariDigits converts ०-९ to 0-9', () => {
  assert.equal(normalizeDevanagariDigits('१२३४५६७८९०'), '1234567890');
});

test('customerNames normalizes Devanagari and matches store customers deterministically', () => {
  const customers = [
    { id: 'c1', name: 'Ramesh Sharma', normalizedName: 'ramesh sharma' },
    { id: 'c2', name: 'Sita Devi', normalizedName: 'sita devi' },
    { id: 'c3', name: 'Ramesh Gupta', normalizedName: 'ramesh gupta' },
  ];

  assert.equal(normalizeNameForMatching('रमेश'), 'ramesh');
  const ambig = matchStoreCustomer(customers, 'Ramesh');
  assert.equal(ambig.status, 'ambiguous');
  assert.equal(ambig.candidates.length, 2);

  const exact = matchStoreCustomer(customers, 'Ramesh Sharma');
  assert.equal(exact.status, 'matched');
  assert.equal(exact.customer.id, 'c1');

  const unknown = matchStoreCustomer(customers, 'Mahesh');
  assert.equal(unknown.status, 'unknown');
});

test('dates detects ambiguous kal and parso in Roman and Devanagari Hindi', () => {
  assert.equal(detectAmbiguousDate('kal Ramesh ko 500 diya').isAmbiguous, true);
  assert.equal(detectAmbiguousDate('कल रमेश को ५०० दिया').term, 'kal');
  assert.equal(detectAmbiguousDate('parso ka hisaab').term, 'parso');
  assert.equal(detectAmbiguousDate('परसों का हिसाब').term, 'parso');
  assert.equal(detectAmbiguousDate('aaj 500 ki bikri hui').isAmbiguous, false);
});
