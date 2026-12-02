import { dashboardService } from './dashboardService.js';
import {
  isBrowserGeminiConfigured,
  parseCommandWithBrowserGemini,
} from './geminiBrowserClient.js';
import { getPreferredSpeechLocale, normalizeUnicodeDigits } from './languageCatalog.js';
import {
  matchCustomerSmart,
  parseCommandLocally,
} from './localCommandParser.js';
import { transactionService } from './transactionService.js';

function extractPhone(text) {
  const normalized = normalizeUnicodeDigits(text);
  const match = normalized.match(/(?:\+91[\s-]?)?([6-9]\d{9}|\d{10})\b/);
  return match ? match[1] : null;
}

function stripPhoneAndFillers(raw) {
  return raw
    .replace(/(?:\+91[\s-]?)?\d{10}\b/g, ' ')
    .replace(
      /\b(?:phone|mobile|number|num|no|ka|ki|ke|ko|se|ne|naam|name|named|called|hai|hain|karo|kardo|jodo|add|create|new|naya|nayi|save|banao|customer|grahak|party|mein|me|to|for|from|maine|main|meine|humne|hamne|hum|mera|mere|meri|aaj|abhi|please|kripya|ek|do|din|dino|day|days|due|liye)\b/gi,
      ' '
    )
    .replace(/[:\-_,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleCaseName(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function normalizedForStock(raw) {
  const clean = normalizeUnicodeDigits(String(raw || '')).trim();
  if (!/\b(?:stock|packet|packets|pkt|kg|kilo|ltr|litre|box)\b/i.test(clean)) return null;
  if (!/\b(?:add|jodo|daalo|aaye|aaya|stock mein)\b/i.test(clean)) return null;
  if (/\b(?:udhaar|udhar|credit|repayment|wapas|diya|liya)\b/i.test(clean)) return null;
  const qtyMatch = clean.match(/\b(\d+(?:\.\d+)?)\s*(packet|packets|pkt|kg|kilo|g|ltr|litre|box|pcs|piece|pieces)?\b/i);
  if (!qtyMatch) return null;
  const qty = Number(qtyMatch[1]);
  const unit = (qtyMatch[2] || 'pcs').toLowerCase().replace(/^packets?$/, 'pkt').replace(/^pieces?$/, 'pcs').replace(/^kilo$/, 'kg');
  const productName = clean
    .replace(qtyMatch[0], ' ')
    .replace(/\b(?:stock|mein|me|add|karo|kardo|jodo|daalo|aaye|hain|hai|ka|ke|ki)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!productName) return null;
  return { qty, unit, productName: titleCaseName(productName) };
}

function parseAddCustomerCommand(text) {
  const normalized = normalizeUnicodeDigits(text).trim();
  const isAddVerb =
    /\b(?:add|create|new|naya|nayi|jodo|banao|save)\b/i.test(normalized) ||
    /(?:नया|जोड़ो|जोड़|बनाओ)/u.test(normalized);
  const mentionsCustomer =
    /\b(?:customer|grahak|party|khata)\b/i.test(normalized) ||
    /(?:ग्राहक|खाता)/u.test(normalized);

  if (!isAddVerb || !mentionsCustomer) return null;
  // Exclude financial transactions like "Ramesh ko 500 udhaar add karo"
  if (/\b(?:udhaar|udhar|credit|repayment|sale|bikri|expense|kharcha|purchase|rupaye|rs)\b|₹/i.test(normalized)) {
    return null;
  }

  const phone = extractPhone(normalized);
  let candidateName = stripPhoneAndFillers(normalized)
    .replace(/(?:नया|नयी|ग्राहक|खाता|में|को|का|जोड़ो|जोड़|बनाओ)/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!candidateName) {
    return {
      intent: 'agent_action',
      status: 'needs_confirmation',
      action: {
        type: 'add_customer',
        name: '',
        phone: phone || '',
        needsNameInput: true,
      },
      summary: 'Naye grahak ka naam aur phone number enter karke confirm karein.',
    };
  }

  return {
    intent: 'agent_action',
    status: 'needs_confirmation',
    action: {
      type: 'add_customer',
      name: titleCaseName(candidateName),
      phone: phone || '',
      needsNameInput: false,
    },
    summary: `Naya customer "${titleCaseName(candidateName)}"${phone ? ` (${phone})` : ''} add karne ke liye ready hai.`,
  };
}

function parseUndoLastCommand(text) {
  const t = text.toLowerCase();
  if (
    /\b(?:undo|reverse|revert|pichli|aakhiri|last)\b.*\b(?:transaction|entry|bill|udhaar|sale|karo|it)?\b/.test(
      t
    ) &&
    /\b(?:undo|reverse|revert|cancel|hatao|wapas)\b/.test(t)
  ) {
    return true;
  }
  return false;
}

function parseNavigationCommand(text) {
  const t = text.toLowerCase().trim();
  if (/\b(?:add transaction|manual transaction|new bill|bill form)\b.*\b(?:open|kholo|show|dikhao)\b|\b(?:open|kholo)\b.*\b(?:add transaction|manual form|bill form)\b/.test(t)) {
    return { target: 'manual_modal', label: 'Manual Transaction Form' };
  }
  if (/\b(?:open|go to|show|kholo|dikhao|jao)\b.*\b(?:dashboard|summary|home|cashbook|galla|inventory|stock|suppliers?|collections?|reports?|staff|tools|help|sales|purchases|billing|settings|khata|speak)\b|\b(?:dashboard|settings|khata|speak|cashbook|galla|inventory|stock|suppliers?|collections?|reports?|staff|tools|sales|purchases)\s+(?:kholo|dikhao|open)\b/.test(t)) {
    if (/\b(?:cashbook|galla)\b/.test(t)) return { target: 'cashbook', label: 'Cashbook' };
    if (/\b(?:inventory|stock)\b/.test(t)) return { target: 'inventory', label: 'Inventory' };
    if (/\bsuppliers?\b/.test(t)) return { target: 'suppliers', label: 'Suppliers' };
    if (/\bcollections?\b/.test(t)) return { target: 'collections', label: 'Collections' };
    if (/\breports?\b/.test(t)) return { target: 'reports', label: 'Reports' };
    if (/\bstaff\b/.test(t)) return { target: 'staff', label: 'Staff' };
    if (/\b(?:tools|help|calculator)\b/.test(t)) return { target: 'tools', label: 'Tools & Help' };
    if (/\b(?:sales|purchases|billing)\b/.test(t)) return { target: 'billing', label: 'Sales & Bills' };
    if (/\bdashboard\b/.test(t)) return { target: 'dashboard', label: 'Dashboard' };
    if (/\bsettings?\b/.test(t)) return { target: 'settings', label: 'Settings' };
    if (/\b(?:speak|home|mic)\b/.test(t)) return { target: 'commands', label: 'Speak (Home)' };
    if (/\b(?:khata|customers?)\b/.test(t)) return { target: 'customers', label: 'Khata' };
  }
  return null;
}

function parseSettingsCommand(text) {
  const t = text.toLowerCase();
  let language;
  if (/\b(?:hinglish)\b.*\b(?:karo|set|language|change|switch|use)\b|\b(?:set|switch|change|use)\b.*\b(?:hinglish)\b/.test(t)) {
    language = 'hinglish';
  } else if (/\b(?:hindi)\b.*\b(?:karo|set|language|change|switch|use|bolo)\b|\b(?:set|switch|change|use)\b.*\b(?:hindi)\b/.test(t)) {
    language = 'hi';
  } else if (/\b(?:english)\b.*\b(?:karo|set|language|change|switch|use)\b|\b(?:set|switch|change|use)\b.*\b(?:english)\b/.test(t)) {
    language = 'en';
  }

  let voiceEnabled;
  if (/\b(?:voice|awaaz|awaz|speech|readback|bolna)\b.*\b(?:off|band|mute|disable|stop|rok)\b|\b(?:mute voice|disable voice|awaaz band)\b/.test(t)) {
    voiceEnabled = false;
  } else if (/\b(?:voice|awaaz|awaz|speech|readback|bolna)\b.*\b(?:on|chalu|enable|start|unmute)\b|\b(?:enable voice|unmute voice|awaaz chalu)\b/.test(t)) {
    voiceEnabled = true;
  }

  if (language === undefined && voiceEnabled === undefined) return null;
  return { language, voiceEnabled };
}

export async function parseIntelligentCommand(
  rawText,
  {
    listCustomers = (opts) => transactionService.listCustomers(opts),
    getRecentTransactions = (opts) => dashboardService.getRecentTransactions(opts),
    fallbackParse = (t) => parseCommandLocally(t),
    parseWithGemini = isBrowserGeminiConfigured() ? parseCommandWithBrowserGemini : null,
  } = {}
) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();

  if (parseWithGemini) {
    try {
      const [{ customers: allCustomers = [] }, recentRes] = await Promise.all([
        listCustomers({ includeArchived: true, limit: 100 }),
        getRecentTransactions({ page: 1, limit: 10 }).catch(() => ({ transactions: [] })),
      ]);
      return await parseWithGemini({
        text,
        allCustomers,
        recentTransactions: recentRes.transactions || [],
        speechLocale: getPreferredSpeechLocale(),
      });
    } catch {
      // Fall back cleanly to deterministic offline multilingual parser
    }
  }

  // 1. Help / What can you do?
  if (
    /^(?:help|commands|madad|\?)$/i.test(text) ||
    /\b(?:what can you do|kya kya kar sakte ho|tum kya kar sakte ho|all commands|voice help)\b/i.test(
      lower
    )
  ) {
    return {
      intent: 'insight',
      status: 'ready',
      insight: {
        type: 'help',
        title: 'Dukaan Saathi Smart Assistant — Commands',
      },
    };
  }

  // 2. Undo last transaction
  if (parseUndoLastCommand(text)) {
    const recent = await getRecentTransactions({ page: 1, limit: 10 });
    const latestActive = (recent.transactions || []).find(
      (tx) => !tx.isReversal && !tx.isReversed
    );
    return {
      intent: 'agent_action',
      status: 'needs_confirmation',
      action: {
        type: 'undo_last_transaction',
        transaction: latestActive || null,
      },
      summary: latestActive
        ? `Pichli entry (${latestActive.type} ₹${(latestActive.amountPaise / 100).toFixed(2)}) reverse karne ke liye ready hai.`
        : 'Koi recent reversible transaction nahi mila.',
    };
  }

  // 3. Settings change (language / voice)
  const settingsPatch = parseSettingsCommand(text);
  if (settingsPatch) {
    return {
      intent: 'agent_action',
      status: 'ready',
      action: {
        type: 'update_settings',
        ...settingsPatch,
      },
    };
  }

  // 4. Export CSV
  if (
    /\b(?:export|download)\b.*\b(?:csv|report|hisaab|hisab|ledger|transactions)\b|\b(?:csv export|hisaab download)\b/i.test(
      lower
    )
  ) {
    return {
      intent: 'agent_action',
      status: 'ready',
      action: { type: 'export_csv' },
    };
  }

  // 5. Recent transactions list
  if (
    /\b(?:recent|latest|last|aaj ke|pichle)\s+(?:transactions|entries|bills|hisab)\b/i.test(lower)
  ) {
    const recent = await getRecentTransactions({ page: 1, limit: 10 });
    return {
      intent: 'insight',
      status: 'ready',
      insight: {
        type: 'recent_transactions',
        transactions: recent.transactions || [],
      },
    };
  }

  // 6. Outstanding udhaar / Who owes me money? / Collection filters ("1000 se zyada udhaar wale" / "payment due")
  const overThresholdMatch = lower.match(/(\d+)\s*(?:rupaye|rs|₹)?\s*se\s*(?:zyada|jyada|upar|above|more)/i);
  if (
    overThresholdMatch ||
    /\b(?:who owes|kis kis ka|kiska kiska|sabse zyada|top debtors|pending udhaar|total udhaar|total baaki|udhaar list|baaki list|owe me|payment due|kin customers ka payment due)\b/i.test(
      lower
    ) ||
    /(?:किस किस का|सबसे ज्यादा उधार|कितना उधार बाकी)/u.test(text)
  ) {
    const minPaise = overThresholdMatch ? Number(overThresholdMatch[1]) * 100 : 0;
    const res = await listCustomers({ includeArchived: false, limit: 100 });
    const owing = (res.customers || [])
      .filter((c) => Number(c.balancePaise || 0) > minPaise)
      .sort((a, b) => Number(b.balancePaise) - Number(a.balancePaise));
    const totalPaise = owing.reduce((acc, c) => acc + Number(c.balancePaise || 0), 0);
    return {
      intent: 'insight',
      status: 'ready',
      insight: {
        type: 'outstanding_list',
        customers: owing,
        totalPaise,
      },
    };
  }

  // 6b. Cash in hand voice query ("cash in hand kitna hai?")
  if (/\b(?:cash in hand|galla|galle mein|galle me)\b.*\b(?:kitna|balance|total|batao|check)\b|\b(?:kitna cash)\b/i.test(lower)) {
    return {
      intent: 'agent_action',
      status: 'ready',
      action: { type: 'navigate', target: 'cashbook', label: 'Cashbook (Cash in Hand)' },
    };
  }

  // 6c. Stock / Inventory voice command ("10 packet Maggi stock mein add karo" / "kaun se products kam bache hain?")
  const stockAddMatch = normalizedForStock(text);
  if (stockAddMatch) {
    return {
      intent: 'agent_action',
      status: 'needs_confirmation',
      action: {
        type: 'add_stock',
        ...stockAddMatch,
      },
      summary: `${stockAddMatch.qty} ${stockAddMatch.unit} "${stockAddMatch.productName}" stock mein add karne ke liye ready hai.`,
    };
  }
  if (/\b(?:kam bache|low stock|out of stock|stock kitna|inventory check)\b/i.test(lower)) {
    return {
      intent: 'agent_action',
      status: 'ready',
      action: { type: 'navigate', target: 'inventory', label: 'Inventory & Low Stock Alerts' },
    };
  }

  // 7. Add customer
  const addCust = parseAddCustomerCommand(text);
  if (addCust) return addCust;

  // 8. Customer-specific lifecycle actions (open khata / update phone / archive / restore)
  const { customers: allCustomers = [] } = await listCustomers({
    includeArchived: true,
    limit: 100,
  });

  if (/\b(?:archive|restore|unarchive)\b/i.test(lower)) {
    const isRestore = /\b(?:restore|unarchive)\b/i.test(lower);
    const pool = isRestore
      ? allCustomers.filter((c) => Boolean(c.archivedAt))
      : allCustomers.filter((c) => !c.archivedAt);
    const match = matchCustomerSmart(text, pool.map((c) => ({ ...c, archivedAt: null })));
    if (match.matched) {
      return {
        intent: 'agent_action',
        status: 'needs_confirmation',
        action: {
          type: isRestore ? 'restore_customer' : 'archive_customer',
          customer: match.matched,
        },
      };
    }
  }

  if (
    /\b(?:update|change|badlo|edit)\b.*\b(?:phone|mobile|number)\b|\b(?:phone|mobile|number)\b.*\b(?:update|change|badlo|karo)\b/i.test(
      lower
    )
  ) {
    const newPhone = extractPhone(text);
    const match = matchCustomerSmart(text, allCustomers);
    if (match.matched || newPhone) {
      return {
        intent: 'agent_action',
        status: 'needs_confirmation',
        action: {
          type: 'update_customer',
          customer: match.matched || null,
          phone: newPhone || '',
          candidates: match.candidates || [],
        },
      };
    }
  }

  if (
    /\b(?:kholo|open|show|dikhao)\b.*\b(?:khata|profile|ledger|history)\b|\b(?:ka khata)\b/i.test(
      lower
    )
  ) {
    const match = matchCustomerSmart(text, allCustomers);
    if (match.matched) {
      return {
        intent: 'agent_action',
        status: 'ready',
        action: {
          type: 'open_customer',
          customer: match.matched,
        },
      };
    }
  }

  // 9. App navigation (Dashboard / Khata / Settings / Speak / Add Transaction modal)
  const nav = parseNavigationCommand(text);
  if (nav) {
    return {
      intent: 'agent_action',
      status: 'ready',
      action: {
        type: 'navigate',
        ...nav,
      },
    };
  }

  // 10. Standard transaction / balance / summary parsing
  return fallbackParse(text);
}
