import { authRequest } from './authService.js';
import { IS_FIREBASE_MODE } from './firebaseClient.js';

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitWords(n) {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]}-${ONES[o]}` : TENS[t];
}

function integerToIndianWords(num) {
  if (num === 0) return 'Zero';

  const parts = [];
  const crore = Math.floor(num / 10_000_000);
  const lakh = Math.floor((num % 10_000_000) / 100_000);
  const thousand = Math.floor((num % 100_000) / 1000);
  const hundred = Math.floor((num % 1000) / 100);
  const rest = num % 100;

  if (crore > 0) parts.push(`${integerToIndianWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitWords(thousand)} Thousand`);
  if (hundred > 0) parts.push(`${ONES[hundred]} Hundred`);
  if (rest > 0) parts.push(twoDigitWords(rest));

  return parts.join(' ');
}

export function formatPaiseToRupees(paise) {
  const safe = Number.isFinite(paise) ? Math.trunc(paise) : 0;
  const isNegative = safe < 0;
  const absPaise = Math.abs(safe);
  const wholeRupees = Math.floor(absPaise / 100);
  const rem = absPaise % 100;

  const str = String(wholeRupees);
  let grouped = str;
  if (str.length > 3) {
    const lastThree = str.slice(-3);
    const rest = str.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${rest},${lastThree}`;
  }

  const prefix = isNegative ? '-₹' : '₹';
  if (rem === 0) return `${prefix}${grouped}`;
  return `${prefix}${grouped}.${String(rem).padStart(2, '0')}`;
}

export function amountPaiseToWords(paise) {
  const safe = Number.isFinite(paise) ? Math.trunc(paise) : 0;
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;

  const rupeeUnit = rupees === 1 ? 'Rupee' : 'Rupees';
  const base = `${integerToIndianWords(rupees)} ${rupeeUnit}`;

  if (remPaise === 0) {
    return safe < 0 ? `Minus ${base}` : base;
  }

  const paiseUnit = remPaise === 1 ? 'Paisa' : 'Paise';
  const full = `${base} and ${twoDigitWords(remPaise)} ${paiseUnit}`;
  return safe < 0 ? `Minus ${full}` : full;
}

export function parseRupeesInputToPaise(input) {
  const cleaned = String(input ?? '').trim().replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  const [whole, frac = ''] = cleaned.split('.');
  const total = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

export const commandService = {
  parseCommand: async (text, options = {}) => {
    const [{ parseIntelligentCommand }, { parseCommandLocally }] = await Promise.all([
      import('./intelligentAgent.js'),
      import('./localCommandParser.js'),
    ]);
    return parseIntelligentCommand(text, {
      currentView: options.currentView || 'commands',
      fallbackParse: (t) =>
        IS_FIREBASE_MODE
          ? parseCommandLocally(t)
          : authRequest('/api/commands/parse', {
              method: 'POST',
              body: JSON.stringify({ text: t }),
            }),
    });
  },
};
