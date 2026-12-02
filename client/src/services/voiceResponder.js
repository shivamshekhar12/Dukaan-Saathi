import { formatPaiseToRupees } from './commandService.js';

const HINGLISH_HINT_RE =
  /\b(?:ka|ki|ke|ko|ne|mein|se|hai|hain|tha|thi|the|udhaar|udhar|baaki|baki|khata|khate|hisaab|hisab|aaj|karo|batao|batayein|kholo|rupay|rupaye|rupaya|paise|paisa|kitna|kitne|kitni|dikhao|wapas|jama|bikri|kharcha|kharida|diya|diye|liya|liye|grahak|naya|jodo|badlo|band|chalu|pichli)\b|(?:khata|khate)\s+me\b/i;

/**
 * Detects the exact speech/response locale from the spoken text itself,
 * falling back to the user's selected speech locale when script is shared or ambiguous.
 */
export function detectResponseLocale(text, selectedSpeechLocale = 'hi-IN') {
  const s = String(text || '');
  if (/[\u0A80-\u0AFF]/.test(s)) return 'gu-IN';
  if (/[\u0980-\u09FF]/.test(s)) return 'bn-IN';
  if (/[\u0B80-\u0BFF]/.test(s)) return 'ta-IN';
  if (/[\u0C00-\u0C7F]/.test(s)) return 'te-IN';
  if (/[\u0C80-\u0CFF]/.test(s)) return 'kn-IN';
  if (/[\u0D00-\u0D7F]/.test(s)) return 'ml-IN';
  if (/[\u0A00-\u0A7F]/.test(s)) return 'pa-IN';
  if (/[\u0B00-\u0B7F]/.test(s)) return 'or-IN';
  if (/[\u0600-\u06FF]/.test(s)) return selectedSpeechLocale === 'ur-IN' ? 'ur-IN' : 'ar-SA';
  if (/[\u3040-\u30FF]/.test(s)) return 'ja-JP';
  if (/[\u4E00-\u9FFF]/.test(s)) return 'zh-CN';
  if (/[\u0900-\u097F]/.test(s)) return selectedSpeechLocale === 'mr-IN' ? 'mr-IN' : 'hi-IN';

  // Roman script: Hinglish vs English / International (es-ES, fr-FR, de-DE)
  if (HINGLISH_HINT_RE.test(s)) {
    return selectedSpeechLocale === 'mr-IN' ? 'mr-IN' : 'hi-IN';
  }
  if (selectedSpeechLocale && /^(?:en-|es-|fr-|de-)/.test(selectedSpeechLocale)) {
    return selectedSpeechLocale;
  }
  return 'en-IN';
}

function langCode(locale) {
  return String(locale || 'en-IN').split('-')[0].toLowerCase();
}

function rupeesText(paise) {
  return formatPaiseToRupees(paise || 0);
}

/**
 * Generates a natural spoken reply in the matched language/locale.
 */
export function formatVoiceReply(type, data = {}, locale = 'hi-IN') {
  if (data.spokenReply && typeof data.spokenReply === 'string') {
    return data.spokenReply;
  }

  const lang = langCode(locale);
  const name = data.customerName || data.name || '';
  const amt = rupeesText(data.amountPaise ?? data.balancePaise ?? 0);

  if (type === 'customer_balance') {
    const bal = Number(data.balancePaise || 0);
    if (lang === 'en') {
      return bal > 0
        ? `${name} has an outstanding balance of ${amt}.`
        : bal < 0
          ? `${name} has an advance credit of ${rupeesText(Math.abs(bal))}.`
          : `${name} has zero balance due.`;
    }
    if (lang === 'mr') {
      return bal > 0
        ? `${name} यांच्या खात्यात ${amt} उधार बाकी आहे.`
        : `${name} यांचा हिशोब पूर्ण आहे, काही बाकी नाही.`;
    }
    if (lang === 'gu') {
      return bal > 0
        ? `${name} ના ખાતામાં ${amt} ઉધાર બાકી છે.`
        : `${name} નો હિસાબ ક્લિયર છે.`;
    }
    if (lang === 'ta') {
      return bal > 0 ? `${name} கணக்கில் ${amt} பாக்கி உள்ளது.` : `${name} கணக்கு பூஜ்யம்.`;
    }
    if (lang === 'te') {
      return bal > 0 ? `${name} ఖాతాలో ${amt} బాకీ ఉంది.` : `${name} ఖాతా బ్యాలెన్స్ సున్నా.`;
    }
    if (lang === 'bn') {
      return bal > 0 ? `${name}-এর খাতায় ${amt} বাকি আছে।` : `${name}-এর হিসাব পরিষ্কার।`;
    }
    if (lang === 'es') {
      return bal > 0 ? `${name} debe ${amt}.` : `${name} no tiene saldo pendiente.`;
    }
    if (lang === 'fr') {
      return bal > 0 ? `${name} doit ${amt}.` : `${name} n'a aucun solde impayé.`;
    }
    if (lang === 'ar') {
      return bal > 0 ? `الرصيد المستحق على ${name} هو ${amt}.` : `حساب ${name} خالص.`;
    }
    return bal > 0
      ? `${name} के खाते में ${amt} उधार बाकी है.`
      : bal < 0
        ? `${name} के ${rupeesText(Math.abs(bal))} एडवांस जमा हैं.`
        : `${name} का हिसाब साफ है, कोई बाकी नहीं है.`;
  }

  if (type === 'daily_summary') {
    const s = rupeesText(data.salesPaise);
    const c = rupeesText(data.creditPaise);
    const r = rupeesText(data.repaymentsPaise);
    const e = rupeesText(data.expensesPaise);
    if (lang === 'en') {
      return `Today's summary: total sales ${s}, credit given ${c}, repayments ${r}, and expenses ${e}.`;
    }
    if (lang === 'mr') {
      return `आजचा हिशोब: एकूण विक्री ${s}, उधार ${c}, जमा ${r}, आणि खर्च ${e} आहे.`;
    }
    if (lang === 'gu') {
      return `આજનો હિસાબ: કુલ વેચાણ ${s}, ઉધાર ${c}, જમા ${r}, અને ખર્ચ ${e} છે.`;
    }
    if (lang === 'es') {
      return `Resumen de hoy: ventas ${s}, crédito ${c}, pagos ${r} y gastos ${e}.`;
    }
    if (lang === 'ar') {
      return `ملخص اليوم: المبيعات ${s}، الآجل ${c}، السداد ${r}، والمصروفات ${e}.`;
    }
    return `आज की कुल बिक्री ${s}, उधार ${c}, वापसी ${r}, और खर्च ${e} रुपये है.`;
  }

  if (type === 'outstanding_list') {
    const count = Number(data.count || 0);
    const total = rupeesText(data.totalPaise);
    if (lang === 'en') {
      return count > 0
        ? `${count} customers owe a total of ${total}. Highest is ${data.topName} with ${rupeesText(data.topBalancePaise)}.`
        : 'All customer accounts are settled with zero balance due.';
    }
    return count > 0
      ? `कुल ${count} ग्राहकों पर ${total} बाकी है. सबसे ज्यादा ${data.topName} के ${rupeesText(data.topBalancePaise)} बाकी हैं.`
      : 'अभी किसी ग्राहक पर कोई उधार बाकी नहीं है.';
  }

  if (type === 'recent_transactions') {
    const count = Number(data.count || 0);
    if (lang === 'en') {
      return count > 0 ? `Showing your latest ${count} transactions.` : 'No transactions recorded yet.';
    }
    return count > 0 ? `आपकी पिछली ${count} एंट्रीज़ स्क्रीन पर दिख रही हैं.` : 'अभी तक कोई लेनदेन दर्ज नहीं है.';
  }

  if (type === 'help') {
    if (lang === 'en') {
      return 'You can add customers, record credit, sales or expenses, check customer balances, undo entries, or export CSV.';
    }
    return 'आप नया ग्राहक जोड़ सकते हैं, उधार या बिक्री लिख सकते हैं, किसी का भी बाकी पूछ सकते हैं, या पिछली एंट्री अनडू कर सकते हैं.';
  }

  if (type === 'transaction_preview') {
    if (lang === 'en') {
      return name
        ? `Ready to save ${data.txType} of ${amt} for ${name}. Say confirm or click Confirm and Save.`
        : `Ready to save ${data.txType} of ${amt}. Please review and confirm.`;
    }
    return name
      ? `समझ गया! ${name} के लिए ${amt} की ${data.txType} एंट्री तैयार है. कृपया कन्फर्म करें.`
      : `समझ गया! ${amt} की ${data.txType} एंट्री तैयार है. कृपया कन्फर्म करें.`;
  }

  if (type === 'transaction_saved') {
    if (lang === 'en') {
      return name
        ? `Done! Saved ${data.txType} of ${amt} for ${name}. Updated balance is ${rupeesText(data.updatedBalancePaise)}.`
        : `Done! Saved ${data.txType} of ${amt}.`;
    }
    return name
      ? `हो गया! ${name} के लिए ${amt} सेव हो गया है. नया बैलेंस ${rupeesText(data.updatedBalancePaise)} है.`
      : `हो गया! ${amt} की एंट्री सफलतापूर्वक सेव हो गई है.`;
  }

  if (type === 'transaction_undone') {
    if (lang === 'en') return 'Done! The transaction has been reversed.';
    return 'हो गया! पिछली एंट्री सफलतापूर्वक अनडू कर दी गई है.';
  }

  if (type === 'clarification') {
    return data.question || (lang === 'en' ? 'Please provide the missing details.' : 'कृपया बाकी जानकारी बताएं.');
  }

  if (type === 'action_confirm') {
    if (data.actionType === 'add_customer') {
      return lang === 'en'
        ? `Ready to add new customer ${name}. Please confirm to save.`
        : `नया ग्राहक ${name} जोड़ने के लिए तैयार है. कृपया कन्फर्म करें.`;
    }
    if (data.actionType === 'update_customer') {
      return lang === 'en'
        ? `Ready to update ${name}. Please confirm.`
        : `${name} की जानकारी अपडेट करने के लिए तैयार है. कृपया कन्फर्म करें.`;
    }
    if (data.actionType === 'archive_customer') {
      return lang === 'en' ? `Confirm archiving ${name}?` : `क्या ${name} को आर्काइव करना है?`;
    }
    if (data.actionType === 'restore_customer') {
      return lang === 'en' ? `Confirm restoring ${name}?` : `क्या ${name} को वापस एक्टिव करना है?`;
    }
    if (data.actionType === 'undo_last_transaction') {
      return data.hasTx
        ? lang === 'en'
          ? `Ready to undo your last ${data.txType} transaction of ${amt}. Please confirm.`
          : `पिछली ${amt} की एंट्री अनडू करने के लिए तैयार है. कृपया कन्फर्म करें.`
        : lang === 'en'
          ? 'No recent transaction found to undo.'
          : 'कोई पिछली एंट्री अनडू करने के लिए नहीं मिली.';
    }
  }

  if (type === 'action_done') {
    if (data.message) return data.message;
    return lang === 'en' ? 'Done!' : 'हो गया!';
  }

  if (type === 'navigate') {
    return lang === 'en' ? `Opening ${data.label}.` : `${data.label} खोल रहे हैं.`;
  }

  if (type === 'export_csv') {
    return lang === 'en' ? 'Downloading your transactions CSV report.' : 'आपकी हिसाब रिपोर्ट डाउनलोड हो रही है.';
  }

  if (type === 'settings_updated') {
    return lang === 'en' ? 'Your settings have been updated.' : 'आपकी सेटिंग्स अपडेट हो गई हैं.';
  }

  return data.fallback || '';
}

export function stopVoiceReply() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Speaks the assistant's response using Web Speech Synthesis in the matched language.
 */
export function speakVoiceReply(text, locale = 'hi-IN', { onStart, onEnd } = {}) {
  const clean = String(text || '').trim();
  if (!clean || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return;
  }

  const synth = window.speechSynthesis;
  synth.cancel();

  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = locale || 'hi-IN';

  const voices = synth.getVoices ? synth.getVoices() : [];
  if (voices.length > 0) {
    const exact = voices.find((v) => v.lang.toLowerCase() === utter.lang.toLowerCase());
    const prefix = langCode(utter.lang);
    const byLang = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (exact) utter.voice = exact;
    else if (byLang) utter.voice = byLang;
  }

  utter.onstart = () => onStart?.();
  utter.onend = () => onEnd?.();
  utter.onerror = () => onEnd?.();

  synth.speak(utter);
}
