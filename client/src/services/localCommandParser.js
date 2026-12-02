import { firebaseLedgerApi } from './firebaseStore.js';
import { normalizeDurationPhrases, normalizeUnicodeDigits } from './languageCatalog.js';

export { normalizeDurationPhrases, normalizeUnicodeDigits };

const WORD_NUMBERS = {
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
  chhe: 6,
  cheh: 6,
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
  tees: 30,
  thirty: 30,
  तीस: 30,
  chalis: 40,
  forty: 40,
  चालीस: 40,
  pachas: 50,
  fifty: 50,
  पचास: 50,
  saath: 60,
  sixty: 60,
  साठ: 60,
  sattar: 70,
  seventy: 70,
  सत्तर: 70,
  assi: 80,
  eighty: 80,
  अस्सी: 80,
  nabbe: 90,
  ninety: 90,
  नब्बे: 90,
  hundred: 100,
};

export function normalizeDevanagariDigits(text) {
  return normalizeUnicodeDigits(text);
}

export function levenshteinDistance(a, b) {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  const curr = new Array(t.length + 1);
  for (let i = 1; i <= s.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j += 1) prev[j] = curr[j];
  }
  return prev[t.length];
}

const CUSTOMER_NAME_STOP_WORDS = new Set([
  // Pronouns & conversational fillers
  'maine', 'main', 'meine', 'humne', 'hamne', 'hum', 'mera', 'mere', 'meri', 'apne', 'apna',
  'aapne', 'unhone', 'usne', 'inhone', 'isne', 'yeh', 'ye', 'woh', 'wo', 'kisi', 'koi', 'sab',
  'please', 'kripya', 'bhai', 'bhaiya', 'ji', 'sir', 'madam', 'ok', 'okay', 'hey', 'hello', 'hi',
  'suno', 'dekho', 'likho', 'likh', 'note', 'entry', 'add', 'save', 'record', 'give', 'gave',
  'given', 'paid', 'pay', 'received', 'took', 'borrowed', 'from', 'to', 'for', 'of', 'in', 'on',
  'at', 'the', 'and', 'with', 'my', 'we', 'he', 'she', 'they',
  'मैंने', 'मैने', 'मैं', 'हमने', 'हम', 'मेरा', 'मेरे', 'आपने', 'कृपया', 'लिखो', 'जोड़ो',
  // Time, duration & number words
  'aaj', 'kal', 'parso', 'parson', 'abhi', 'subah', 'shaam', 'raat', 'din', 'dino', 'dinon',
  'day', 'days', 'hafta', 'hafte', 'hafton', 'week', 'weeks', 'mahina', 'mahine', 'mahinon',
  'month', 'months', 'saal', 'year', 'years', 'baad', 'pehle', 'mein', 'me', 'tak', 'liye',
  'due', 'wapsi', 'wapas', 'vaapas',
  'ek', 'do', 'teen', 'char', 'chaar', 'paanch', 'panch', 'chhe', 'cheh', 'saat', 'aath', 'nau',
  'das', 'gyarah', 'barah', 'pandrah', 'bees', 'pachis', 'tees', 'chalis', 'pachas', 'saath',
  'sattar', 'assi', 'nabbe', 'sau', 'hazaar', 'hazar', 'lakh', 'dedh', 'dhai', 'sava', 'sadhe',
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'fifteen', 'twenty', 'thirty',
  'आज', 'कल', 'परसों', 'अभी', 'दिन', 'दिनों', 'हफ्ता', 'हफ्ते', 'महीना', 'महीने', 'बाद', 'पहले', 'लिए',
  'एक', 'दो', 'तीन', 'चार', 'पांच', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस', 'सौ', 'हजार', 'लाख',
  // Ledger & transaction keywords
  'cash', 'upi', 'gpay', 'phonepe', 'paytm', 'online', 'bikri', 'becha', 'sale', 'kharcha',
  'kharch', 'expense', 'kharida', 'khareeda', 'purchase', 'udhaar', 'udhar', 'credit', 'baaki',
  'baki', 'jama', 'khata', 'khate', 'hisaab', 'hisab', 'rupaye', 'rupay', 'rupaya', 'rupees',
  'rs', 'paise', 'paisa', 'samaan', 'maal', 'bill', 'bijli', 'kiraya', 'rent', 'petrol',
  'salary', 'customer', 'grahak', 'party', 'naya', 'nayi', 'new', 'amount', 'balance', 'total',
  'diya', 'diye', 'liya', 'liye', 'aur', 'hai', 'hain', 'tha', 'thi', 'the', 'hu', 'hun', 'hua',
  'hui', 'hue', 'karo', 'kardo',
  'रुपये', 'पैसे', 'उधार', 'बाकी', 'जमा', 'खाता', 'हिसाब', 'बिक्री', 'खर्च', 'खर्चा', 'खरीदा', 'माल',
  'नया', 'ग्राहक', 'दिया', 'लिया', 'लिए', 'है', 'हैं',
]);

function titleCaseCustomerName(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function sanitizeCustomerNameCandidate(rawCandidate) {
  const tokens = String(rawCandidate || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  while (
    tokens.length > 0 &&
    (CUSTOMER_NAME_STOP_WORDS.has(tokens[0].toLowerCase()) || /\d/.test(tokens[0]))
  ) {
    tokens.shift();
  }
  while (
    tokens.length > 0 &&
    (CUSTOMER_NAME_STOP_WORDS.has(tokens[tokens.length - 1].toLowerCase()) ||
      /\d/.test(tokens[tokens.length - 1]))
  ) {
    tokens.pop();
  }

  if (tokens.length === 0) return null;
  if (tokens.some((tok) => CUSTOMER_NAME_STOP_WORDS.has(tok.toLowerCase()) || /\d/.test(tok))) {
    return null;
  }

  const trimmedTokens = tokens.slice(-2);
  if (trimmedTokens.join('').length < 2) return null;
  return titleCaseCustomerName(trimmedTokens.join(' '));
}

export function matchCustomerSmart(text, customers = []) {
  const active = customers.filter((c) => !c.archivedAt);
  const normalizedText = normalizeDurationPhrases(text);
  const lower = normalizedText.toLowerCase();

  // 1. Exact / substring name match
  const exactMatches = active.filter((c) => lower.includes(c.name.toLowerCase()));
  if (exactMatches.length === 1) {
    return { matched: exactMatches[0], candidates: [], extractedName: exactMatches[0].name };
  }
  if (exactMatches.length > 1) {
    // Prefer longest exact match if one contains the other, else return candidates
    const sorted = [...exactMatches].sort((a, b) => b.name.length - a.name.length);
    if (sorted[0].name.toLowerCase().includes(sorted[1].name.toLowerCase())) {
      return { matched: sorted[0], candidates: [], extractedName: sorted[0].name };
    }
    return { matched: null, candidates: exactMatches.slice(0, 5), extractedName: null };
  }

  // 2. Fuzzy word match against active customer names
  const words = lower.match(/[a-z\u0900-\u097f]{3,}/gi) || [];
  const fuzzyHits = [];
  for (const c of active) {
    const cTokens = c.name.toLowerCase().split(/\s+/);
    let bestDist = Infinity;
    for (const w of words) {
      if (CUSTOMER_NAME_STOP_WORDS.has(w)) continue;
      for (const ct of cTokens) {
        if (ct.length < 4 && w !== ct) continue;
        const dist = levenshteinDistance(w, ct);
        const maxAllowed = ct.length >= 6 ? 2 : 1;
        if (dist <= maxAllowed && dist < bestDist) {
          bestDist = dist;
        }
      }
    }
    if (bestDist < Infinity) {
      fuzzyHits.push({ customer: c, dist: bestDist });
    }
  }
  if (fuzzyHits.length === 1) {
    return {
      matched: fuzzyHits[0].customer,
      candidates: [],
      extractedName: fuzzyHits[0].customer.name,
    };
  }
  if (fuzzyHits.length > 1) {
    fuzzyHits.sort((a, b) => a.dist - b.dist);
    return {
      matched: null,
      candidates: fuzzyHits.slice(0, 5).map((h) => h.customer),
      extractedName: null,
    };
  }

  // 3. Extract sanitized name from customer tag, Hindi/Gujarati postpositions, or English prepositions
  const candidateStrings = [];
  const explicitTag = normalizedText.match(
    /customer\s*:\s*([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,2})/i
  );
  if (explicitTag) candidateStrings.push(explicitTag[1]);

  const postpositionRe =
    /([A-Za-z\u0900-\u097F\u0A80-\u0AFF]+(?:\s+[A-Za-z\u0900-\u097F\u0A80-\u0AFF]+){0,2})\s+(?:ne|ko|ka|ki|ke|se|ने|को|का|की|के|से|ને)(?=\s|$|[.,?!])/giu;
  for (const m of normalizedText.matchAll(postpositionRe)) {
    candidateStrings.push(m[1]);
  }

  const engPrepRe = /\b(?:to|from|for)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)(?=\s|$|[.,?!])/gi;
  for (const m of normalizedText.matchAll(engPrepRe)) {
    candidateStrings.push(m[1]);
  }

  for (const rawCand of candidateStrings) {
    const cleanName = sanitizeCustomerNameCandidate(rawCand);
    if (!cleanName) continue;

    const partialMatches = active.filter((c) =>
      c.name.toLowerCase().includes(cleanName.toLowerCase())
    );
    if (partialMatches.length === 1) {
      return { matched: partialMatches[0], candidates: [], extractedName: partialMatches[0].name };
    }
    if (partialMatches.length > 1) {
      return { matched: null, candidates: partialMatches.slice(0, 5), extractedName: cleanName };
    }
    return { matched: null, candidates: [], extractedName: cleanName };
  }

  return { matched: null, candidates: [], extractedName: null };
}

function extractRawNumericMatches(rawText) {
  const withoutDurations = normalizeDurationPhrases(rawText)
    .toLowerCase()
    .replace(/\b\d+\s*(?:day|days|week|weeks|month|months|year|years|saal)\b/giu, ' ');
  const numMatches = [
    ...withoutDurations.matchAll(
      /(?:₹|rs\.?|rupaye|rupees)?\s*(\d[\d,]*(?:\.\d{1,2})?)(\s*(?:k|lakh|लाख|hazaar|hazar|हजार|sau|सौ)(?![a-z\u0900-\u097f]))?/giu
    ),
  ];
  return numMatches
    .map((m) => ({
      num: Number(m[1].replace(/,/g, '')),
      unit: (m[2] || '').trim().toLowerCase(),
    }))
    .filter((item) => Number.isFinite(item.num) && item.num > 0);
}

function extractNumericMatches(rawText) {
  const parenMatch = String(rawText || '').match(/\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const followUpNums = extractRawNumericMatches(parenMatch[1]);
    if (followUpNums.length > 0) return followUpNums;
  }
  return extractRawNumericMatches(rawText);
}

function hasMultipleAmounts(rawText) {
  return extractNumericMatches(rawText).length > 1;
}

export function extractAmountPaise(rawText) {
  const text = normalizeDevanagariDigits(rawText).toLowerCase();

  if (/\b(?:dedh|डेढ़)\s*(?:sau|सौ)\b/u.test(text)) return 15000;
  if (/\b(?:dhai|ढाई)\s*(?:sau|सौ)\b/u.test(text)) return 25000;
  if (/\b(?:sava|सवा)\s*(?:sau|सौ)\b/u.test(text)) return 12500;
  if (/\b(?:dedh|डेढ़)\s*(?:hazaar|hazar|हजार)\b/u.test(text)) return 150000;
  if (/\b(?:dhai|ढाई)\s*(?:hazaar|hazar|हजार)\b/u.test(text)) return 250000;

  // Sadhe X sau / hazaar (e.g., "sadhe teen sau" = 350, "sadhe paanch hazaar" = 5500)
  const sadheMatch = text.match(/(?:sadhe|saadhe|साढ़े)\s+(\S+)\s+(sau|hazaar|hazar|सौ|हजार)/u);
  if (sadheMatch && WORD_NUMBERS[sadheMatch[1]]) {
    const base = WORD_NUMBERS[sadheMatch[1]] + 0.5;
    const mult = /hazaar|hazar|हजार/.test(sadheMatch[2]) ? 1000 : 100;
    return Math.round(base * mult * 100);
  }

  // Numeric match like 500, 1,250.50, ₹500, 2k, 1.5k
  const validNums = extractNumericMatches(rawText);

  if (validNums.length === 1) {
    let val = validNums[0].num;
    const u = validNums[0].unit;
    if (/^(?:lakh|लाख)$/.test(u)) val *= 100000;
    else if (/^(?:k|hazaar|hazar|हजार)$/.test(u)) val *= 1000;
    else if (/^(?:sau|सौ)$/.test(u)) val *= 100;
    return Math.round(val * 100);
  }
  if (validNums.length > 1) return null; // Ambiguous multiple numbers

  // Spoken words like "paanch sau", "do hazaar", "ek lakh"
  const tokens = text.split(/\s+/);
  for (let i = 0; i < tokens.length; i += 1) {
    const w = WORD_NUMBERS[tokens[i]];
    const next = tokens[i + 1] || '';
    if (w) {
      if (/^(?:lakh|लाख)$/.test(next)) return w * 100000 * 100;
      if (/^(?:hazaar|hazar|thousand|हजार)$/.test(next)) return w * 1000 * 100;
      if (/^(?:sau|hundred|सौ)$/.test(next)) return w * 100 * 100;
    }
  }
  if (/\b(?:hazaar|hazar|हजार)\b/.test(text)) return 100000;
  if (/\b(?:sau|सौ)\b/.test(text)) return 10000;

  return null;
}

function detectExplicitFollowUpType(rawText) {
  const parenMatch = String(rawText || '').match(/\(([^()]+)\)\s*$/);
  if (!parenMatch) return null;
  const note = parenMatch[1].toLowerCase().trim();
  if (/\b(?:wapas|vaapas|jama|repayment|repay)\b/iu.test(note)) return 'repayment';
  if (/\b(?:udhaar|udhar|credit)\b/iu.test(note)) return 'credit';
  if (/\b(?:sale|bikri|cash|upi)\b/iu.test(note)) return 'sale';
  if (/\b(?:kharcha|kharch|expense)\b/iu.test(note)) return 'expense';
  if (/\b(?:kharida|khareeda|purchase)\b/iu.test(note)) return 'purchase';
  return null;
}

function detectReversedUdhaarDirection(rawText) {
  const hasRepayWord =
    /\b(?:wapas|vaapas|wapsi|jama|chuka|repay|repayment|returned|back)\b|वापस|जमा|परत/iu.test(
      rawText
    );
  if (hasRepayWord) return false;

  const hasFirstPersonBorrowedFromCustomer =
    /\b(?:maine|main|humne|hamne|hum|meine|i)\b[\s\S]*\b(?:se|from)\b[\s\S]*(?:\b(?:udhaar|udhar|credit|loan|borrow|borrowed)\b|उधार|उधर|कर्ज)|\b(?:मैंने|मैने|हमने)[\s\S]*से[\s\S]*(?:उधार|उधर|कर्ज)[\s\S]*(?:लिया|लिए|ली)/iu.test(
      rawText
    );
  const hasEnglishBorrowFrom =
    /\b(?:borrow|borrowed|took\s+(?:a\s+)?(?:loan|credit|money)|take\s+(?:a\s+)?loan)\b[\s\S]*\bfrom\b/iu.test(
      rawText
    );
  const hasCustomerSeUdhaarLiya =
    /(?:[a-z]+\s+se\b|[\u0900-\u097f]+\s+से)[\s\S]*(?:\b(?:udhaar|udhar|credit)\b|उधार|उधर)[\s\S]*(?:\b(?:liya|liye|li|lia)\b|लिया|लिए|ली)/iu.test(
      rawText
    );

  return (
    hasFirstPersonBorrowedFromCustomer || hasEnglishBorrowFrom || hasCustomerSeUdhaarLiya
  );
}

function detectConflictingTransactionReason(rawText) {
  const hasCreditGive =
    /\b(?:udhaar|udhar)\s+(?:diya|diye|di)\b|\bcredit given\b/iu.test(rawText);
  const hasRepaySignal =
    /\b(?:wapas|vaapas|jama|chuka|repay|repayment|returned)\b|(?:वापस|जमा|परत|ચૂકવ્યા|જમા)/iu.test(
      rawText
    );
  const hasExpenseSignal =
    /\b(?:kharch|kharcha|expense|bijli|kiraya|rent|salary|bill bhara|gasto|dépense|depense)\b|(?:खर्च|खर्चा)/iu.test(
      rawText
    );
  const hasSaleSignal = /\b(?:bikri|becha|sale)\b|(?:बिक्री|बेचा)/iu.test(rawText);
  const hasPurchaseSignal =
    /\b(?:kharida|khareeda|purchase|wholesale)\b|(?:खरीदा|खरेदी)/iu.test(rawText);

  if (hasCreditGive && hasRepaySignal) {
    return 'Command mein credit (udhaar diya) aur repayment (wapas) dono saath mein likhe hain.';
  }
  if (hasExpenseSignal && hasSaleSignal) {
    return 'Command mein kharcha (expense) aur bikri (sale) dono ek saath likhe hain.';
  }
  if (hasPurchaseSignal && hasSaleSignal) {
    return 'Command mein kharida (purchase) aur becha/bikri (sale) dono ek saath likhe hain.';
  }
  if (hasExpenseSignal && hasCreditGive) {
    return 'Command mein kharcha (expense) aur customer udhaar dono ek saath likhe hain.';
  }
  return null;
}

function detectIntentAndType(rawText, customerInfo = {}) {
  const explicitFollowUpType = detectExplicitFollowUpType(rawText);
  if (explicitFollowUpType) {
    return { intent: 'transaction', txType: explicitFollowUpType };
  }

  const t = rawText.toLowerCase();
  const hasCustomer = Boolean(customerInfo.matched || customerInfo.extractedName);

  const hasQuestionSignal =
    /\b(?:kitna|kitne|kitni|how much|batao|bata|batayein|check|dikhao|tell me|show|balance|saldo|debe|kya hai|hai kya)\b|\?|कितना|कितने|कितनी|बताओ|दिखाओ/iu.test(
      rawText
    );
  const hasBalanceDomain =
    /\b(?:udhar|udhaar|baaki|baki|khata|khate|rupay|rupaye|rupaya|paise|paisa|hisaab|hisab|balance|owe|owes|credit|amount)\b|उधार|बाकी|खाते|खाता|रुपये|पैसे|हिसाब/iu.test(
      rawText
    );
  const hasStoreSummarySignal =
    /\b(?:aaj ki bikri|today sales|daily summary|resumen|ventas|ventes|aaj ka hisaab|aaj ka hisab|today summary|today hisaab|kitni bikri)\b|(?:आज की बिक्री|आज का हिसाब|ملخص|مبيعات)/iu.test(
      rawText
    );
  const hasExplicitToday = /\b(?:aaj|today|daily)\b|आज/iu.test(rawText);

  if (
    hasStoreSummarySignal ||
    (/\b(?:summary|hisaab|hisab|bikri)\b|हिसाब|हिशोब|વિક્રી/iu.test(rawText) &&
      (hasExplicitToday || !hasCustomer))
  ) {
    return { intent: 'query', queryType: 'daily_summary' };
  }

  if (
    (hasQuestionSignal && (hasBalanceDomain || hasCustomer)) ||
    /\b(?:kitna baaki|kitna baki|balance|udhaar kitna|udhar kitna|kitne paise|kitne rupay|kitne rupaye|saldo|debe)\b/iu.test(
      t
    ) ||
    /(?:कितना बाकी|बैलेंस|बाकी किती|કેટલા બાકી|कितने रुपये|कितना उधार)/u.test(rawText)
  ) {
    return { intent: 'query', queryType: 'customer_balance' };
  }

  if (detectReversedUdhaarDirection(rawText)) {
    return { intent: 'invalid_direction', reason: 'shopkeeper_borrowed_from_customer' };
  }

  const conflictReason = detectConflictingTransactionReason(rawText);
  if (conflictReason) {
    return { intent: 'conflicting_type', reason: conflictReason };
  }

  if (
    /\b(?:wapas|vaapas|jama|chuka|repay|repayment|returned|mil gaye|mila|pago|pagó|devolvió|payé|remboursé)\b/iu.test(
      t
    ) ||
    /(?:वापस|जमा|परत|ચૂકવ્યા|જમા|سداد|دفع)/u.test(rawText)
  ) {
    return { intent: 'transaction', txType: 'repayment' };
  }
  if (
    /\b(?:udhaar|udhar|credit|baaki|baki|samaan liya|le gaya|fiado|credito|crédito|deuda|crédit|dette)\b/iu.test(
      t
    ) ||
    /(?:उधार|उधर|बाकी|उधारी|ઉધાર|બાકી|கடன்|అప్పు|ধার|বাকি|دين|آجل)/u.test(rawText)
  ) {
    return { intent: 'transaction', txType: 'credit' };
  }
  if (
    /\b(?:kharch|kharcha|expense|bijli|kiraya|rent|petrol|salary|bill bhara|dawai|chai|transport|gasto|dépense|depense)\b/iu.test(
      t
    ) ||
    /(?:खर्च|खर्चा|ખર્ચ|ખર્ચો|مصروف)/u.test(rawText)
  ) {
    return { intent: 'transaction', txType: 'expense' };
  }
  if (
    /\b(?:kharida|khareeda|purchase|stock|maal aaya|maal liya|wholesale|compra|mercancía|achat)\b/iu.test(
      t
    ) ||
    /(?:खरीदा|माल|खरेदी|ખરીદી|شراء)/u.test(rawText)
  ) {
    return { intent: 'transaction', txType: 'purchase' };
  }
  // Directional Hindi/Hinglish:
  // "Ramesh ko 500 rs maine diye" -> credit (we gave customer)
  // "Ramesh ne 500 rs diye" -> repayment (customer paid us back)
  if (/\b(?:ko)\b.*\b(?:diya|diye|di|diya hai|diye hain)\b|को.*(?:दिया|दिये|दिए)/iu.test(rawText)) {
    return { intent: 'transaction', txType: 'credit' };
  }
  if (/\b(?:ne)\b.*\b(?:diya|diye|di|diya hai|diye hain)\b|ने.*(?:दिया|दिये|दिए)/iu.test(rawText)) {
    return { intent: 'transaction', txType: 'repayment' };
  }
  if (/\b(?:bikri|becha|sale|cash|upi|gpay|phonepe|paytm)\b/.test(t) || /(?:बिक्री|बेचा)/.test(rawText)) {
    return { intent: 'transaction', txType: 'sale' };
  }

  return { intent: 'unclear', txType: null };
}

export async function parseCommandLocally(
  text,
  { listCustomers = (opts) => firebaseLedgerApi.listCustomers(opts) } = {}
) {
  const cleanText = normalizeDurationPhrases(String(text || '').trim());
  const { customers: activeCustomers } = await listCustomers({
    includeArchived: false,
    limit: 100,
  });

  if (/\b(?:kal|parso|parson)\b|कल|परसों/iu.test(cleanText)) {
    return {
      intent: 'transaction',
      status: 'needs_clarification',
      transaction: null,
      clarification: {
        field: 'occurred_at',
        question: 'Kripya exact tareekh (date) batayein — aaj ki ya kisi aur din ki?',
      },
    };
  }

  const customerInfo = matchCustomerSmart(cleanText, activeCustomers);
  const { intent, queryType, txType, reason } = detectIntentAndType(cleanText, customerInfo);

  if (intent === 'invalid_direction') {
    const amountPaise = extractAmountPaise(cleanText);
    const amountRupees = amountPaise ? Math.round(amountPaise / 100) : null;
    const customerLabel = customerInfo.matched?.name || customerInfo.extractedName || 'customer';
    const amountPhrase = amountRupees ? `₹${amountRupees} ` : '';
    return {
      intent: 'transaction',
      status: 'needs_clarification',
      transaction: null,
      clarification: {
        field: 'type',
        question: `Mujhe samajh nahi aaya, phir se bataiye. Aapne kaha ki aapne ${customerLabel} se ${amountPhrase}udhaar liya — Dukaan Saathi mein customer khata par sirf customer ko diya gaya udhaar ya customer se mili repayment (wapsi) record hoti hai. Kripya batayein: kya aapko ${customerLabel} ko udhaar likhna hai, ya ${customerLabel} se repayment (wapsi) receive hui hai?`,
      },
    };
  }

  if (intent === 'conflicting_type') {
    return {
      intent: 'transaction',
      status: 'needs_clarification',
      transaction: null,
      clarification: {
        field: 'type',
        question: `Mujhe samajh nahi aaya, phir se bataiye. ${reason || 'Command mein do alag transaction types ek saath aa rahe hain.'} Kripya sirf ek sahi transaction type batayein (jaise udhaar, repayment/wapsi, cash/UPI sale, kharcha, ya purchase).`,
      },
    };
  }

  if (intent === 'unclear') {
    if (hasMultipleAmounts(cleanText)) {
      return {
        intent: 'transaction',
        status: 'needs_clarification',
        transaction: null,
        clarification: {
          field: 'amount_paise',
          question:
            'Mujhe samajh nahi aaya, phir se bataiye. Command mein ek se zyada amounts samajh aa rahe hain aur transaction type bhi clear nahi hai — kripya ek exact amount aur sahi transaction type batayein.',
        },
      };
    }
    const maybeAmountPaise = extractAmountPaise(cleanText);
    if (maybeAmountPaise) {
      const rupees = Math.round(maybeAmountPaise / 100);
      return {
        intent: 'transaction',
        status: 'needs_clarification',
        transaction: null,
        clarification: {
          field: 'type',
          question: `Mujhe samajh nahi aaya, phir se bataiye. Amount (₹${rupees}) samajh aaya, lekin transaction type clear nahi hai — kya yeh udhaar, repayment (wapsi), cash/UPI sale, kharcha, ya purchase hai?`,
        },
      };
    }
    return {
      intent: 'transaction',
      status: 'needs_clarification',
      transaction: null,
      clarification: {
        field: 'intent',
        question:
          'Mujhe samajh nahi aaya, phir se bataiye. Is command mein koi valid action, transaction type (udhaar, wapsi, bikri, kharcha), ya amount samajh nahi aaya.',
      },
    };
  }

  if (intent === 'query') {
    if (queryType === 'customer_balance') {
      if (!customerInfo.matched) {
        const missingName = customerInfo.extractedName;
        return {
          intent: 'query',
          status: 'needs_clarification',
          transaction: null,
          clarification: {
            field: 'customer_id',
            question: missingName
              ? `"${missingName}" naam ka koi customer Khata mein nahi mila. Neeche se customer chunein ya 'Add customer ${missingName}' bolein.`
              : 'Kis grahak ka baaki balance dekhna hai?',
            candidates: (customerInfo.candidates.length > 0
              ? customerInfo.candidates
              : activeCustomers.slice(0, 5)
            ).map((c) => ({ id: c.id, name: c.name })),
          },
        };
      }
      return {
        intent: 'query',
        status: 'ready',
        transaction: null,
        query: {
          type: 'customer_balance',
          customer_id: customerInfo.matched.id,
          customer_name: customerInfo.matched.name,
        },
      };
    }

    return {
      intent: 'query',
      status: 'ready',
      transaction: null,
      query: { type: 'daily_summary' },
    };
  }

  const amountPaise = extractAmountPaise(cleanText);
  if (!amountPaise) {
    if (hasMultipleAmounts(cleanText)) {
      return {
        intent: 'transaction',
        status: 'needs_clarification',
        transaction: null,
        clarification: {
          field: 'amount_paise',
          question:
            'Mujhe samajh nahi aaya, phir se bataiye. Command mein ek se zyada amounts samajh aa rahe hain — kripya koi ek exact amount batayein.',
        },
      };
    }
    return {
      intent: 'transaction',
      status: 'needs_clarification',
      transaction: null,
      clarification: {
        field: 'amount_paise',
        question: 'Kitne rupaye ki entry karni hai?',
      },
    };
  }

  let matchedCustomer = customerInfo.matched;
  let newCustomerName = null;

  if ((txType === 'credit' || txType === 'repayment') && !matchedCustomer) {
    if (customerInfo.candidates.length > 1) {
      return {
        intent: 'transaction',
        status: 'needs_clarification',
        transaction: null,
        clarification: {
          field: 'customer_id',
          question: 'Kaunse grahak ka naam likhna hai?',
          candidates: customerInfo.candidates.map((c) => ({ id: c.id, name: c.name })),
        },
      };
    }

    if (customerInfo.extractedName) {
      // Do NOT write to DB during parse — attach new_customer_name so customer
      // is created only when shopkeeper explicitly confirms!
      newCustomerName = customerInfo.extractedName;
    } else {
      return {
        intent: 'transaction',
        status: 'needs_clarification',
        transaction: null,
        clarification: {
          field: 'customer_id',
          question: 'Kis grahak ke naam par yeh entry likhni hai?',
          candidates: activeCustomers.slice(0, 5).map((c) => ({ id: c.id, name: c.name })),
        },
      };
    }
  }

  const isUpi = /\b(?:upi|gpay|phonepe|paytm|online)\b/i.test(cleanText);
  const tag = txType === 'sale' ? (isUpi ? '[UPI]' : '[Cash]') : '';
  const description = tag ? `${tag} ${cleanText}`.trim() : cleanText;

  return {
    intent: 'transaction',
    status: 'ready_for_confirmation',
    transaction: {
      type: txType,
      customer_id: matchedCustomer?.id || null,
      customer_name: matchedCustomer?.name || newCustomerName || null,
      new_customer_name: newCustomerName,
      amount_paise: amountPaise,
      description,
      payment_method: txType === 'sale' ? (isUpi ? 'upi' : 'cash') : null,
      occurred_at: new Date().toISOString(),
    },
    clarification: null,
  };
}
