const SPEECH_LOCALE_KEY = 'ds_speech_locale';

export const SPEECH_LANGUAGES = [
  // Indian Regional & English-IN (12)
  { code: 'hi-IN', label: 'Hindi / Hinglish (हिन्दी)', group: 'indian' },
  { code: 'en-IN', label: 'English (India)', group: 'indian' },
  { code: 'mr-IN', label: 'Marathi (मराठी)', group: 'indian' },
  { code: 'gu-IN', label: 'Gujarati (ગુજરાતી)', group: 'indian' },
  { code: 'ta-IN', label: 'Tamil (தமிழ்)', group: 'indian' },
  { code: 'te-IN', label: 'Telugu (తెలుగు)', group: 'indian' },
  { code: 'bn-IN', label: 'Bengali (বাংলা)', group: 'indian' },
  { code: 'kn-IN', label: 'Kannada (ಕನ್ನಡ)', group: 'indian' },
  { code: 'ml-IN', label: 'Malayalam (മലയാളം)', group: 'indian' },
  { code: 'pa-IN', label: 'Punjabi (ਪੰਜਾਬੀ)', group: 'indian' },
  { code: 'ur-IN', label: 'Urdu (اردو)', group: 'indian' },
  { code: 'or-IN', label: 'Odia (ଓଡ଼ିଆ)', group: 'indian' },
  // International (6)
  { code: 'es-ES', label: 'Spanish (Español)', group: 'international' },
  { code: 'fr-FR', label: 'French (Français)', group: 'international' },
  { code: 'de-DE', label: 'German (Deutsch)', group: 'international' },
  { code: 'ar-SA', label: 'Arabic (العربية)', group: 'international' },
  { code: 'ja-JP', label: 'Japanese (日本語)', group: 'international' },
  { code: 'zh-CN', label: 'Chinese (中文)', group: 'international' },
];

const ZERO_CODE_POINTS = [
  0x0966, // Devanagari ०-९
  0x0ae6, // Gujarati ૦-૯
  0x09e6, // Bengali ০-৯
  0x0a66, // Gurmukhi (Punjabi) ੦-੯
  0x0c66, // Telugu ౦-౯
  0x0ce6, // Kannada ೦-೯
  0x0d66, // Malayalam ൦-൯
  0x0b66, // Odia ୦-୯
  0x0660, // Arabic-Indic ٠-٩
];

/**
 * Normalizes digits from major Indian scripts and Arabic-Indic scripts to ASCII 0-9.
 */
export function normalizeUnicodeDigits(text) {
  let out = '';
  const src = String(text || '');
  for (let i = 0; i < src.length; i += 1) {
    const code = src.charCodeAt(i);
    let replaced = null;
    for (let z = 0; z < ZERO_CODE_POINTS.length; z += 1) {
      const zero = ZERO_CODE_POINTS[z];
      if (code >= zero && code <= zero + 9) {
        replaced = String(code - zero);
        break;
      }
    }
    out += replaced !== null ? replaced : src[i];
  }
  return out;
}

const HINGLISH_WORD_MAP = {
  रुपये: 'rupaye',
  रुपए: 'rupaye',
  रुपया: 'rupaya',
  पैसा: 'paisa',
  पैसे: 'paise',
  उधार: 'udhaar',
  उधर: 'udhar',
  बाकी: 'baaki',
  खाता: 'khata',
  खाते: 'khate',
  हिसाब: 'hisaab',
  बिक्री: 'bikri',
  खर्च: 'kharch',
  खर्चा: 'kharcha',
  खरीदा: 'kharida',
  माल: 'maal',
  सामान: 'samaan',
  वापस: 'wapas',
  जमा: 'jama',
  ग्राहक: 'grahak',
  कस्टमर: 'customer',
  नया: 'naya',
  नई: 'nayi',
  फोन: 'phone',
  फ़ोन: 'phone',
  नंबर: 'number',
  नम्बर: 'number',
  मोबाइल: 'mobile',
  कितना: 'kitna',
  कितने: 'kitne',
  कितनी: 'kitni',
  किस: 'kis',
  किसका: 'kiska',
  आज: 'aaj',
  कल: 'kal',
  परसों: 'parso',
  करो: 'karo',
  करें: 'karein',
  बताओ: 'batao',
  बताएं: 'batayein',
  बताइए: 'bataiye',
  खोलो: 'kholo',
  जोड़ो: 'jodo',
  जोड़ें: 'jodein',
  दिखाओ: 'dikhao',
  हटाओ: 'hatao',
  बदलो: 'badlo',
  अनडू: 'undo',
  पिछली: 'pichli',
  पिछला: 'pichla',
  एंट्री: 'entry',
  लेनदेन: 'transaction',
  कैश: 'cash',
  यूपीआई: 'upi',
  बंद: 'band',
  चालू: 'chalu',
  आवाज़: 'awaaz',
  आवाज: 'awaz',
  में: 'mein',
  मे: 'me',
  ने: 'ne',
  को: 'ko',
  का: 'ka',
  की: 'ki',
  के: 'ke',
  से: 'se',
  पर: 'par',
  और: 'aur',
  या: 'ya',
  है: 'hai',
  हैं: 'hain',
  था: 'tha',
  थी: 'thi',
  थे: 'the',
  दिया: 'diya',
  दिये: 'diye',
  दिए: 'diye',
  दी: 'di',
  लिया: 'liya',
  लिये: 'liye',
  लिए: 'liye',
  ली: 'li',
  हुआ: 'hua',
  हुई: 'hui',
  हुए: 'hue',
  मैने: 'maine',
  मैंने: 'maine',
  हमने: 'humne',
  क्या: 'kya',
  कौन: 'kaun',
  एक: 'ek',
  दो: 'do',
  तीन: 'teen',
  चार: 'char',
  पांच: 'paanch',
  पाँच: 'paanch',
  छह: 'chhe',
  सात: 'saat',
  आठ: 'aath',
  नौ: 'nau',
  दस: 'das',
  बीस: 'bees',
  तीस: 'tees',
  चालीस: 'chalis',
  पचास: 'pachas',
  सौ: 'sau',
  हजार: 'hazaar',
  हज़ार: 'hazaar',
  लाख: 'lakh',
  डेढ़: 'dedh',
  ढाई: 'dhai',
  सवा: 'sava',
  साढ़े: 'sadhe',
  आटा: 'aata',
  चावल: 'chawal',
  चीनी: 'chini',
  दूध: 'doodh',
  तेल: 'tel',
  दाल: 'daal',
  बिजली: 'bijli',
  किराया: 'kiraya',
  बिल: 'bill',
  भरा: 'bhara',
  मिला: 'mila',
  गये: 'gaye',
  गए: 'gaye',
  नाम: 'naam',
  अपडेट: 'update',
  आर्काइव: 'archive',
  रिस्टोर: 'restore',
  डाउनलोड: 'download',
  एक्सपोर्ट: 'export',
  रिपोर्ट: 'report',
  डैशबोर्ड: 'dashboard',
  सेटिंग्स: 'settings',
};

const INDEP_VOWELS = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
};

const MATRAS = {
  '\u093e': 'a',
  '\u093f': 'i',
  '\u0940': 'i',
  '\u0941': 'u',
  '\u0942': 'u',
  '\u0943': 'ri',
  '\u0947': 'e',
  '\u0948': 'ai',
  '\u094b': 'o',
  '\u094c': 'au',
  '\u0949': 'o',
  '\u0945': 'e',
};

const CONSONANTS = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'n',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'n',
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
  ळ: 'l',
  क्ष: 'ksh',
  त्र: 'tr',
  ज्ञ: 'gy',
};

const NUKTA_CONSONANTS = {
  क: 'q',
  ख: 'kh',
  ग: 'gh',
  ज: 'z',
  ड: 'r',
  ढ: 'rh',
  फ: 'f',
};

function transliterateDevanagariWord(word) {
  let result = '';
  let lastConsonantEndedWithSchwa = false;

  for (let i = 0; i < word.length; i += 1) {
    const ch = word[i];
    const next = word[i + 1];

    if (INDEP_VOWELS[ch]) {
      result += INDEP_VOWELS[ch];
      lastConsonantEndedWithSchwa = false;
      continue;
    }

    if (CONSONANTS[ch]) {
      let base = CONSONANTS[ch];
      if (next === '\u093c') {
        base = NUKTA_CONSONANTS[ch] || base;
        i += 1;
      }

      const afterBase = word[i + 1];
      if (afterBase === '\u094d') {
        // Virama / halant kills inherent vowel
        result += base;
        lastConsonantEndedWithSchwa = false;
        i += 1;
      } else if (afterBase && MATRAS[afterBase]) {
        result += base + MATRAS[afterBase];
        lastConsonantEndedWithSchwa = false;
        i += 1;
      } else {
        result += `${base}a`;
        lastConsonantEndedWithSchwa = true;
      }
      continue;
    }

    if (ch === '\u0902' || ch === '\u0901') {
      const nasal = next && /[पफबभम]/.test(next) ? 'm' : 'n';
      result += nasal;
      lastConsonantEndedWithSchwa = false;
    } else if (ch === '\u0903') {
      result += 'h';
      lastConsonantEndedWithSchwa = false;
    } else if (ch === '\u0964' || ch === '\u0965') {
      result += '.';
      lastConsonantEndedWithSchwa = false;
    } else {
      result += ch;
      lastConsonantEndedWithSchwa = false;
    }
  }

  // Word-final schwa deletion in Hindi (रमेश -> ramesh, अमित -> amit)
  if (lastConsonantEndedWithSchwa && result.length > 2 && result.endsWith('a')) {
    result = result.slice(0, -1);
  }
  return result;
}

const DURATION_NUMBER_WORDS = {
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
  'छः': 6,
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
  gyarah: 11,
  eleven: 11,
  ग्यारह: 11,
  barah: 12,
  twelve: 12,
  बारह: 12,
  terah: 13,
  thirteen: 13,
  तेरह: 13,
  chaudah: 14,
  fourteen: 14,
  चौदह: 14,
  pandrah: 15,
  fifteen: 15,
  पंद्रह: 15,
  solah: 16,
  sixteen: 16,
  सोलह: 16,
  satrah: 17,
  seventeen: 17,
  सत्रह: 17,
  atharah: 18,
  eighteen: 18,
  अठारह: 18,
  unnis: 19,
  nineteen: 19,
  उन्नीस: 19,
  bees: 20,
  twenty: 20,
  बीस: 20,
  pachis: 25,
  पच्चीस: 25,
  tees: 30,
  thirty: 30,
  तीस: 30,
};

const DURATION_WORD_ALT = Object.keys(DURATION_NUMBER_WORDS)
  .sort((a, b) => b.length - a.length)
  .join('|');

const DURATION_PHRASE_RE = new RegExp(
  `(?<=^|[\\s,.:;!?()\\-–/"'])(\\d+|${DURATION_WORD_ALT})\\s+(din|dino|dinon|दिन|दिनों|days?|hafta|hafte|hafton|हफ्ता|हफ्ते|weeks?|mahina|mahine|mahinon|महीना|महीने|months?)(?=$|[\\s,.:;!?()\\-–/"'])`,
  'giu'
);

/**
 * Normalizes spoken Hindi/Hinglish/English due-day and duration phrases
 * (e.g., "do din", "दो दिन", "5 din" -> "2 days", "5 days") without altering rupee amounts.
 */
export function normalizeDurationPhrases(text) {
  const withDigits = normalizeUnicodeDigits(text);
  return withDigits.replace(DURATION_PHRASE_RE, (full, qtyRaw, unitRaw) => {
    const qtyLower = qtyRaw.toLowerCase();
    const n = /^\d+$/.test(qtyLower) ? Number(qtyLower) : DURATION_NUMBER_WORDS[qtyLower];
    if (!Number.isFinite(n) || n <= 0) return full;

    const unitLower = unitRaw.toLowerCase();
    if (/^(?:din|dino|dinon|दिन|दिनों|days?)$/iu.test(unitLower)) {
      return `${n} ${n === 1 ? 'day' : 'days'}`;
    }
    if (/^(?:hafta|hafte|hafton|हफ्ता|हफ्ते|weeks?)$/iu.test(unitLower)) {
      return `${n} ${n === 1 ? 'week' : 'weeks'}`;
    }
    if (/^(?:mahina|mahine|mahinon|महीना|महीने|months?)$/iu.test(unitLower)) {
      return `${n} ${n === 1 ? 'month' : 'months'}`;
    }
    return full;
  });
}

/**
 * Converts Hindi Devanagari text and numerals into natural Hinglish (Roman script),
 * preserving English words, ASCII digits, and punctuation unchanged.
 */
export function devanagariToHinglish(text) {
  const withDigits = normalizeUnicodeDigits(text);
  if (!/[\u0900-\u097F]/.test(withDigits)) {
    return normalizeDurationPhrases(withDigits);
  }

  const transliterated = withDigits.replace(/[\u0900-\u097F]+/g, (word) => {
    if (HINGLISH_WORD_MAP[word]) {
      return HINGLISH_WORD_MAP[word];
    }
    return transliterateDevanagariWord(word);
  });

  return normalizeDurationPhrases(transliterated);
}

export function getPreferredSpeechLocale(fallbackLang = 'hi') {
  if (typeof sessionStorage !== 'undefined') {
    const stored = sessionStorage.getItem(SPEECH_LOCALE_KEY);
    if (stored && SPEECH_LANGUAGES.some((l) => l.code === stored)) {
      return stored;
    }
  }
  return fallbackLang === 'en' ? 'en-IN' : 'hi-IN';
}

export function setPreferredSpeechLocale(locale) {
  if (typeof sessionStorage !== 'undefined') {
    if (locale && SPEECH_LANGUAGES.some((l) => l.code === locale)) {
      sessionStorage.setItem(SPEECH_LOCALE_KEY, locale);
    } else {
      sessionStorage.removeItem(SPEECH_LOCALE_KEY);
    }
  }
}
