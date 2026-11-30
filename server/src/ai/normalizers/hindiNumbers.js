const DEVANAGARI_DIGITS = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

const WORD_UNITS = {
  ek: 1,
  one: 1,
  एक: 1,
  do: 2,
  two: 2,
  दो: 2,
  teen: 3,
  three: 3,
  तीन: 3,
  char: 4,
  chaar: 4,
  four: 4,
  चार: 4,
  paanch: 5,
  panch: 5,
  five: 5,
  पांच: 5,
  पाँच: 5,
  chhah: 6,
  cheh: 6,
  chhe: 6,
  six: 6,
  छह: 6,
  saat: 7,
  seven: 7,
  सात: 7,
  aath: 8,
  eight: 8,
  आठ: 8,
  nau: 9,
  nine: 9,
  नौ: 9,
  das: 10,
  ten: 10,
  दस: 10,
  bees: 20,
  twenty: 20,
  बीस: 20,
  pachas: 50,
  pachaas: 50,
  fifty: 50,
  पचास: 50,
};

/**
 * Replaces Devanagari digits (०-९) with ASCII digits (0-9).
 */
export function normalizeDevanagariDigits(text) {
  return String(text || '').replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] ?? ch);
}

function parseLeadingMultiplier(token) {
  if (!token) return null;
  const lower = token.toLowerCase();
  if (/^\d+(\.\d+)?$/.test(lower)) {
    return Number(lower);
  }
  return WORD_UNITS[lower] ?? null;
}

function rupeesToPaiseSafe(rupees) {
  if (!Number.isFinite(rupees) || rupees <= 0) return null;
  const paise = Math.round(rupees * 100);
  if (!Number.isSafeInteger(paise) || paise <= 0) return null;
  return paise;
}

/**
 * Deterministically extracts a rupee amount in integer paise from Hindi, Hinglish,
 * Devanagari, or English number expressions. Returns null when absent or ambiguous.
 */
export function extractHindiNumberPaise(input) {
  const normalized = normalizeDevanagariDigits(input)
    .replace(/डेढ़/g, 'डेढ़')
    .replace(/हज़ार/g, 'हजार')
    .trim();
  const lower = normalized.toLowerCase();

  // Reject explicit ambiguity markers like "100 ya 200", "200 or 300", "100-200", "around/lagbhag"
  if (
    /\b\d+\s*(?:ya|or|to|-)\s*\d+\b/i.test(lower) ||
    /\b(?:kuch|thoda|around|approx|lagbhag|लगभग|कुछ|थोड़ा)\b/i.test(lower)
  ) {
    return null;
  }

  // Special Hindi fractional compound words with sau / hazaar / lakh
  const specialPatterns = [
    { re: /(?:^|\s)(?:sava|सवा)\s+(?:sau|सौ)(?=\s|$|[.,!?])/iu, rupees: 125 },
    { re: /(?:^|\s)(?:dedh|डेढ़)\s+(?:sau|सौ)(?=\s|$|[.,!?])/iu, rupees: 150 },
    { re: /(?:^|\s)(?:dhai|ढाई)\s+(?:sau|सौ)(?=\s|$|[.,!?])/iu, rupees: 250 },
    { re: /(?:^|\s)(?:sava|सवा)\s+(?:hazaar|hazar|हजार)(?=\s|$|[.,!?])/iu, rupees: 1250 },
    { re: /(?:^|\s)(?:dedh|डेढ़)\s+(?:hazaar|hazar|हजार)(?=\s|$|[.,!?])/iu, rupees: 1500 },
    { re: /(?:^|\s)(?:dhai|ढाई)\s+(?:hazaar|hazar|हजार)(?=\s|$|[.,!?])/iu, rupees: 2500 },
    { re: /(?:^|\s)(?:sava|सवा)\s+(?:lakh|laakh|लाख)(?=\s|$|[.,!?])/iu, rupees: 125000 },
    { re: /(?:^|\s)(?:dedh|डेढ़)\s+(?:lakh|laakh|लाख)(?=\s|$|[.,!?])/iu, rupees: 150000 },
    { re: /(?:^|\s)(?:dhai|ढाई)\s+(?:lakh|laakh|लाख)(?=\s|$|[.,!?])/iu, rupees: 250000 },
  ];

  for (const { re, rupees } of specialPatterns) {
    if (re.test(normalized)) {
      return rupeesToPaiseSafe(rupees);
    }
  }

  // "<multiplier> lakh" or standalone "lakh"
  const lakhMatch = /(?:^|\s)(?:([^\s]+)\s+)?(?:lakh|laakh|लाख)(?=\s|$|[.,!?])/iu.exec(
    normalized
  );
  if (lakhMatch) {
    const mult = lakhMatch[1] ? parseLeadingMultiplier(lakhMatch[1]) : 1;
    if (mult !== null) {
      return rupeesToPaiseSafe(mult * 100000);
    }
    return rupeesToPaiseSafe(100000);
  }

  // "<multiplier> hazaar/thousand" or standalone "hazaar"
  const hazaarMatch =
    /(?:^|\s)(?:([^\s]+)\s+)?(?:hazaar|hazar|thousand|हजार)(?=\s|$|[.,!?])/iu.exec(normalized);
  if (hazaarMatch) {
    const mult = hazaarMatch[1] ? parseLeadingMultiplier(hazaarMatch[1]) : 1;
    return rupeesToPaiseSafe((mult ?? 1) * 1000);
  }

  // "<multiplier> sau/hundred"
  const sauMatch = /(?:^|\s)([^\s]+)\s+(?:sau|hundred|सौ)(?=\s|$|[.,!?])/iu.exec(normalized);
  if (sauMatch) {
    const mult = parseLeadingMultiplier(sauMatch[1]);
    if (mult !== null) {
      return rupeesToPaiseSafe(mult * 100);
    }
  }

  // Plain numeric amount like 500, ₹500, 12.50
  const numericMatches = [...normalized.matchAll(/(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)/gi)];
  if (numericMatches.length === 1) {
    return rupeesToPaiseSafe(Number(numericMatches[0][1]));
  }

  // Standalone single number word (e.g. "pachaas")
  const tokens = lower.split(/\s+/);
  const wordValues = tokens.map((t) => WORD_UNITS[t]).filter((v) => v !== undefined);
  if (wordValues.length === 1) {
    return rupeesToPaiseSafe(wordValues[0]);
  }

  return null;
}

/**
 * Produces a helper string with Devanagari digits and recognized Hindi number
 * expressions annotated as numeric rupees for Gemini context.
 */
export function normalizeNumberText(text) {
  const digitsNormalized = normalizeDevanagariDigits(text);
  const paise = extractHindiNumberPaise(digitsNormalized);
  if (paise === null) {
    return digitsNormalized;
  }
  const rupees = paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
  return `${digitsNormalized} [parsed_amount_rupees=${rupees}, amount_paise=${paise}]`;
}
