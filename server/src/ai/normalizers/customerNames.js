const DEVANAGARI_CONSONANTS = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
};

const DEVANAGARI_VOWELS = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  'ा': 'a',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ं': 'n',
  'ँ': 'n',
  '्': '',
};

/**
 * Transliterates basic Devanagari characters to Roman text and normalizes whitespace/case
 * for deterministic customer matching.
 */
export function normalizeNameForMatching(name) {
  const input = String(name || '').trim();
  if (!input) return '';

  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (DEVANAGARI_CONSONANTS[ch]) {
      const next = input[i + 1];
      out += DEVANAGARI_CONSONANTS[ch];
      const nextIsDevanagari = next && /[\u0900-\u097F]/.test(next) && next !== ' ';
      if (nextIsDevanagari && !DEVANAGARI_VOWELS[next] && next !== '्') {
        out += 'a';
      }
    } else if (DEVANAGARI_VOWELS[ch] !== undefined) {
      out += DEVANAGARI_VOWELS[ch];
    } else {
      out += ch;
    }
  }

  return out
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches a candidate customer name strictly against the store's active customers.
 */
export function matchStoreCustomer(activeCustomers, rawName) {
  const query = normalizeNameForMatching(rawName);
  if (!query) {
    return { status: 'unknown', candidates: [] };
  }

  const normalizedList = activeCustomers.map((c) => ({
    customer: c,
    norm: normalizeNameForMatching(c.normalizedName || c.name),
  }));

  const exact = normalizedList.filter((item) => item.norm === query);
  if (exact.length === 1) {
    return { status: 'matched', customer: exact[0].customer };
  }
  if (exact.length > 1) {
    return { status: 'ambiguous', candidates: exact.map((e) => e.customer) };
  }

  const partial = normalizedList.filter(
    (item) => item.norm.includes(query) || query.includes(item.norm)
  );
  if (partial.length === 1) {
    return { status: 'matched', customer: partial[0].customer };
  }
  if (partial.length > 1) {
    return { status: 'ambiguous', candidates: partial.map((p) => p.customer) };
  }

  return { status: 'unknown', candidates: [] };
}
