/**
 * Parses a positive rupee amount (string or finite number, max 2 decimal places)
 * into positive integer paise without floating-point arithmetic.
 */
export function rupeesToPaise(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) {
      throw new Error('Amount must be a positive finite number');
    }
    input = String(input);
  }

  if (typeof input !== 'string') {
    throw new Error('Amount must be a string or number');
  }

  const cleaned = input.trim().replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error('Amount must be a positive rupee value with at most 2 decimal places');
  }

  const [wholePart, fracPart = ''] = cleaned.split('.');
  const wholePaise = Number(wholePart) * 100;
  const fracPaise = Number(fracPart.padEnd(2, '0'));
  const totalPaise = wholePaise + fracPaise;

  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
    throw new Error('Amount must be greater than zero paise');
  }

  return totalPaise;
}

/**
 * Formats integer paise into Indian numbering system string (e.g., ₹1,48,650).
 * Supports negative values for net balances or cashflow (e.g., -₹250).
 */
export function formatPaiseToINR(paise) {
  if (!Number.isSafeInteger(paise)) {
    throw new Error('paise must be a safe integer');
  }

  const isNegative = paise < 0;
  const absPaise = Math.abs(paise);
  const wholeRupees = Math.floor(absPaise / 100);
  const remainderPaise = absPaise % 100;

  const formattedWhole = formatIndianInteger(wholeRupees);
  const prefix = isNegative ? '-₹' : '₹';

  if (remainderPaise === 0) {
    return `${prefix}${formattedWhole}`;
  }

  const paddedPaise = String(remainderPaise).padStart(2, '0');
  return `${prefix}${formattedWhole}.${paddedPaise}`;
}

function formatIndianInteger(num) {
  const str = String(num);
  if (str.length <= 3) {
    return str;
  }

  const lastThree = str.slice(-3);
  const rest = str.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${lastThree}`;
}
