import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..');

import {
  buildOccurredAtFromDateInput,
  computeDashboardAnalytics,
  formatIsoToIstDate,
  getTodayIstDate,
} from '../../client/src/services/dashboardService.js';
import { extractBillFieldsFromSpeech } from '../../client/src/services/billAssistant.js';
import {
  formatIstDateTime,
  fromIstDateTimeLocalInput,
  toIstDateTimeLocalInput,
} from '../../client/src/services/dateTimeUtils.js';
import {
  clearMemoryCacheForTesting,
  enqueueSyncOp,
  getCachedStoreBundle,
  getPendingSyncOps,
  getStoredProfileMeta,
  isCacheFresh,
  markSyncOpStatus,
  mutateCachedStoreBundle,
  saveStoredProfileMeta,
  setCachedStoreBundle,
} from '../../client/src/services/localFirstStore.js';
import { getTransactionPresentation } from '../../client/src/services/transactionPresentation.js';
import { parseCommandWithBrowserGemini } from '../../client/src/services/geminiBrowserClient.js';
import { parseIntelligentCommand } from '../../client/src/services/intelligentAgent.js';
import {
  SPEECH_LANGUAGES,
  devanagariToHinglish,
  normalizeUnicodeDigits,
} from '../../client/src/services/languageCatalog.js';
import {
  extractAmountPaise,
  parseCommandLocally,
} from '../../client/src/services/localCommandParser.js';
import {
  detectResponseLocale,
  formatVoiceReply,
} from '../../client/src/services/voiceResponder.js';
import { startLiveSpeechPreview } from '../../client/src/services/voiceService.js';

const MOCK_CUSTOMERS = [
  { id: 'c1', name: 'Ramesh Verma', phone: '9876543210', balancePaise: 75000, archivedAt: null },
  { id: 'c2', name: 'Suresh Gupta', phone: '9123456789', balancePaise: 25000, archivedAt: null },
  { id: 'c3', name: 'Mohan Lal', phone: null, balancePaise: 0, archivedAt: '2026-11-01T00:00:00Z' },
];

const MOCK_TRANSACTIONS = [
  {
    id: 'tx1',
    type: 'credit',
    customerId: 'c1',
    customerName: 'Ramesh Verma',
    amountPaise: 50000,
    description: 'Rice 10kg',
    isReversal: false,
    isReversed: false,
  },
];

const deps = {
  listCustomers: async ({ includeArchived } = {}) => ({
    customers: includeArchived ? MOCK_CUSTOMERS : MOCK_CUSTOMERS.filter((c) => !c.archivedAt),
  }),
  getRecentTransactions: async () => ({ transactions: MOCK_TRANSACTIONS }),
  fallbackParse: (t) =>
    parseCommandLocally(t, {
      listCustomers: async () => ({ customers: MOCK_CUSTOMERS.filter((c) => !c.archivedAt) }),
    }),
};

test('intelligentAgent parses add_customer commands in English, Hinglish, and Hindi with phone', async () => {
  const res1 = await parseIntelligentCommand('Add customer Vikram Joshi 9811122233', deps);
  assert.equal(res1.intent, 'agent_action');
  assert.equal(res1.action.type, 'add_customer');
  assert.equal(res1.action.name, 'Vikram Joshi');
  assert.equal(res1.action.phone, '9811122233');

  const res2 = await parseIntelligentCommand('naya customer add karo Priya ९८७६५०१२३४', deps);
  assert.equal(res2.intent, 'agent_action');
  assert.equal(res2.action.type, 'add_customer');
  assert.equal(res2.action.name, 'Priya');
  assert.equal(res2.action.phone, '9876501234');
});

test('intelligentAgent handles update_customer, open_customer, archive_customer, restore_customer', async () => {
  const upd = await parseIntelligentCommand('Ramesh ka phone 9988776655 update karo', deps);
  assert.equal(upd.intent, 'agent_action');
  assert.equal(upd.action.type, 'update_customer');
  assert.equal(upd.action.customer.id, 'c1');
  assert.equal(upd.action.phone, '9988776655');

  const open = await parseIntelligentCommand('Suresh ka khata kholo', deps);
  assert.equal(open.intent, 'agent_action');
  assert.equal(open.action.type, 'open_customer');
  assert.equal(open.action.customer.id, 'c2');

  const arch = await parseIntelligentCommand('Ramesh ko archive karo', deps);
  assert.equal(arch.intent, 'agent_action');
  assert.equal(arch.action.type, 'archive_customer');
  assert.equal(arch.action.customer.id, 'c1');

  const rest = await parseIntelligentCommand('Mohan ko restore karo', deps);
  assert.equal(rest.intent, 'agent_action');
  assert.equal(rest.action.type, 'restore_customer');
  assert.equal(rest.action.customer.id, 'c3');
});

test('intelligentAgent supports undo_last_transaction, navigation, settings, export_csv, insights, and help', async () => {
  const undo = await parseIntelligentCommand('Last transaction undo karo', deps);
  assert.equal(undo.intent, 'agent_action');
  assert.equal(undo.action.type, 'undo_last_transaction');
  assert.equal(undo.action.transaction.id, 'tx1');

  const nav = await parseIntelligentCommand('Dashboard kholo', deps);
  assert.equal(nav.intent, 'agent_action');
  assert.equal(nav.action.type, 'navigate');
  assert.equal(nav.action.target, 'dashboard');

  const lang = await parseIntelligentCommand('Hinglish language set karo', deps);
  assert.equal(lang.intent, 'agent_action');
  assert.equal(lang.action.type, 'update_settings');
  assert.equal(lang.action.language, 'hinglish');

  const mute = await parseIntelligentCommand('Awaaz band karo', deps);
  assert.equal(mute.intent, 'agent_action');
  assert.equal(mute.action.type, 'update_settings');
  assert.equal(mute.action.voiceEnabled, false);

  const csv = await parseIntelligentCommand('Export CSV report', deps);
  assert.equal(csv.intent, 'agent_action');
  assert.equal(csv.action.type, 'export_csv');

  const owe = await parseIntelligentCommand('Kis kis ka udhaar baaki hai?', deps);
  assert.equal(owe.intent, 'insight');
  assert.equal(owe.insight.type, 'outstanding_list');
  assert.equal(owe.insight.customers.length, 2);
  assert.equal(owe.insight.totalPaise, 100000);

  const help = await parseIntelligentCommand('What can you do?', deps);
  assert.equal(help.intent, 'insight');
  assert.equal(help.insight.type, 'help');
});

test('localCommandParser handles fuzzy customer match, new customer staging, sadhe/2k amounts, and ready_for_confirmation', async () => {
  assert.equal(extractAmountPaise('sadhe teen sau rupaye'), 35000);
  assert.equal(extractAmountPaise('2.5k ki sale hui'), 250000);

  // Fuzzy match typo: "Rames" -> Ramesh Verma
  const fuzzyTx = await parseIntelligentCommand('Rames ne 500 ka udhaar liya', deps);
  assert.equal(fuzzyTx.intent, 'transaction');
  assert.equal(fuzzyTx.status, 'ready_for_confirmation');
  assert.equal(fuzzyTx.transaction.customer_id, 'c1');
  assert.equal(fuzzyTx.transaction.amount_paise, 50000);

  // Unknown customer does NOT mutate DB during parse; stages new_customer_name for confirm step
  const newCustTx = await parseIntelligentCommand('Karan ne 2k ka udhaar liya', deps);
  assert.equal(newCustTx.intent, 'transaction');
  assert.equal(newCustTx.status, 'ready_for_confirmation');
  assert.equal(newCustTx.transaction.customer_id, null);
  assert.equal(newCustTx.transaction.new_customer_name, 'Karan');
  assert.equal(newCustTx.transaction.amount_paise, 200000);
});

test('localCommandParser resolves Hindi/Hinglish directional intent (ko diya -> credit, ne diye -> repayment, bill bhara -> expense)', async () => {
  const creditDir = await parseIntelligentCommand('Ramesh ko 500 rs maine diye hain', deps);
  assert.equal(creditDir.intent, 'transaction');
  assert.equal(creditDir.transaction.type, 'credit');
  assert.equal(creditDir.transaction.customer_id, 'c1');
  assert.equal(creditDir.transaction.amount_paise, 50000);

  const repayDir = await parseIntelligentCommand('Ramesh ne 500 rs diye', deps);
  assert.equal(repayDir.intent, 'transaction');
  assert.equal(repayDir.transaction.type, 'repayment');
  assert.equal(repayDir.transaction.customer_id, 'c1');
  assert.equal(repayDir.transaction.amount_paise, 50000);

  const expDir = await parseIntelligentCommand('500 rupaye ka bijli bill bhara', deps);
  assert.equal(expDir.intent, 'transaction');
  assert.equal(expDir.transaction.type, 'expense');
  assert.equal(expDir.transaction.amount_paise, 50000);
});

test('UI & service regression checks: payment_method forwarding, staged new_customer_name preview, CSS classes, and Firestore guards', () => {
  const txSvc = fs.readFileSync(path.join(projectRoot, 'client/src/services/transactionService.js'), 'utf8');
  assert.match(txSvc, /payment_method:\s*payload\.payment_method/);

  const fsStore = fs.readFileSync(path.join(projectRoot, 'client/src/services/firebaseStore.js'), 'utf8');
  assert.match(fsStore, /formatDescriptionWithPaymentMethod/);
  assert.match(fsStore, /Cannot restore: another active customer/);
  assert.match(fsStore, /Amount must be a positive integer/);

  const preview = fs.readFileSync(path.join(projectRoot, 'client/src/features/confirmation/TransactionPreview.jsx'), 'utf8');
  assert.match(preview, /draft\.new_customer_name/);

  const agentCard = fs.readFileSync(path.join(projectRoot, 'client/src/features/commands/AgentActionCard.jsx'), 'utf8');
  assert.match(agentCard, /ds-list-item/);
  assert.match(agentCard, /ds-dl/);
  assert.doesNotMatch(agentCard, /ds-list-row/);
  assert.doesNotMatch(agentCard, /ds-kv-list/);
});

test('languageCatalog normalizes digits across Indian & Arabic scripts and lists 18 locales', () => {
  assert.equal(SPEECH_LANGUAGES.length, 18);
  assert.equal(normalizeUnicodeDigits('૫૦૦'), '500'); // Gujarati
  assert.equal(normalizeUnicodeDigits('৫০০'), '500'); // Bengali
  assert.equal(normalizeUnicodeDigits('౫౦౦'), '500'); // Telugu
  assert.equal(normalizeUnicodeDigits('೫೦೦'), '500'); // Kannada
  assert.equal(normalizeUnicodeDigits('٥٠٠'), '500'); // Arabic-Indic
  assert.equal(normalizeUnicodeDigits('५००'), '500'); // Devanagari
});

test('offline NLU handles regional Indian (Gujarati/Marathi) and international (Spanish) fallback keywords', async () => {
  const guj = await parseIntelligentCommand('Ramesh ને ૫૦૦ ઉધાર', deps);
  assert.equal(guj.intent, 'transaction');
  assert.equal(guj.transaction.type, 'credit');
  assert.equal(guj.transaction.amount_paise, 50000);
  assert.equal(guj.transaction.customer_id, 'c1');

  const es = await parseIntelligentCommand('Ramesh fiado 350', deps);
  assert.equal(es.intent, 'transaction');
  assert.equal(es.transaction.type, 'credit');
  assert.equal(es.transaction.amount_paise, 35000);
});

test('parseCommandWithBrowserGemini handles multilingual intents and falls back gracefully on failure', async () => {
  function mockFetchWithJson(jsonObj) {
    return async () => ({
      ok: true,
      async json() {
        return {
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify(jsonObj) }],
              },
            },
          ],
        };
      },
    });
  }

  // 1. Marathi transaction for existing customer
  const mrResult = await parseCommandWithBrowserGemini({
    text: 'सुरेशला ५०० रुपये उधारी दिली',
    allCustomers: MOCK_CUSTOMERS,
    recentTransactions: MOCK_TRANSACTIONS,
    speechLocale: 'mr-IN',
    apiKey: 'test-session-key',
    fetchImpl: mockFetchWithJson({
      category: 'transaction',
      transaction_type: 'credit',
      customer_name: 'Suresh Gupta',
      amount_paise: 50000,
      description: 'Groceries',
      detected_language: 'mr',
    }),
  });
  assert.equal(mrResult.intent, 'transaction');
  assert.equal(mrResult.status, 'ready_for_confirmation');
  assert.equal(mrResult.transaction.customer_id, 'c2');
  assert.equal(mrResult.transaction.amount_paise, 50000);

  // 2. Tamil new customer add action
  const taAdd = await parseCommandWithBrowserGemini({
    text: 'புதிய வாடிக்கையாளர் கார்த்திக் 9876543210 சேர்',
    allCustomers: MOCK_CUSTOMERS,
    apiKey: 'test-session-key',
    fetchImpl: mockFetchWithJson({
      category: 'agent_action',
      action_type: 'add_customer',
      customer_name: 'Karthik',
      phone: '9876543210',
      detected_language: 'ta',
    }),
  });
  assert.equal(taAdd.intent, 'agent_action');
  assert.equal(taAdd.action.type, 'add_customer');
  assert.equal(taAdd.action.name, 'Karthik');
  assert.equal(taAdd.action.phone, '9876543210');

  // 3. Arabic outstanding list insight
  const arList = await parseCommandWithBrowserGemini({
    text: 'من يدين لي بالمال؟',
    allCustomers: MOCK_CUSTOMERS,
    apiKey: 'test-session-key',
    fetchImpl: mockFetchWithJson({
      category: 'insight',
      insight_type: 'outstanding_list',
      detected_language: 'ar',
    }),
  });
  assert.equal(arList.intent, 'insight');
  assert.equal(arList.insight.type, 'outstanding_list');
  assert.equal(arList.insight.totalPaise, 100000);

  // 4. Graceful fallback in parseIntelligentCommand when Gemini errors out
  const fallbackRes = await parseIntelligentCommand('Aaj ka hisaab batao', {
    ...deps,
    parseWithGemini: async () => {
      throw new Error('Network error');
    },
  });
  assert.equal(fallbackRes.intent, 'query');
  assert.equal(fallbackRes.query.type, 'daily_summary');
});

test('localCommandParser handles natural Hinglish customer balance & store summary queries without falling back to transaction entry', async () => {
  const sureshBal = await parseIntelligentCommand('suresh ke khata me kitne rupay hai', deps);
  assert.equal(sureshBal.intent, 'query');
  assert.equal(sureshBal.status, 'ready');
  assert.equal(sureshBal.query.type, 'customer_balance');
  assert.equal(sureshBal.query.customer_id, 'c2');

  const rameshBal = await parseIntelligentCommand('ramesh ka kitna udhar hai', deps);
  assert.equal(rameshBal.intent, 'query');
  assert.equal(rameshBal.status, 'ready');
  assert.equal(rameshBal.query.type, 'customer_balance');
  assert.equal(rameshBal.query.customer_id, 'c1');

  const rameshHisaab = await parseIntelligentCommand('ramesh ka hisaab batao', deps);
  assert.equal(rameshHisaab.intent, 'query');
  assert.equal(rameshHisaab.status, 'ready');
  assert.equal(rameshHisaab.query.type, 'customer_balance');
  assert.equal(rameshHisaab.query.customer_id, 'c1');

  const unknownBal = await parseIntelligentCommand('vikram ke khate me kitne paise hai', deps);
  assert.equal(unknownBal.intent, 'query');
  assert.equal(unknownBal.status, 'needs_clarification');
  assert.equal(unknownBal.clarification.field, 'customer_id');
  assert.match(unknownBal.clarification.question, /vikram/i);

  const todaySales = await parseIntelligentCommand('aaj kitni bikri hui', deps);
  assert.equal(todaySales.intent, 'query');
  assert.equal(todaySales.status, 'ready');
  assert.equal(todaySales.query.type, 'daily_summary');
});

test('voiceResponder matches spoken language locale and formats natural same-language replies', () => {
  assert.equal(detectResponseLocale('suresh ke khata me kitne rupay hai', 'en-IN'), 'hi-IN');
  assert.equal(detectResponseLocale('How much does Suresh owe me?', 'hi-IN'), 'en-IN');
  assert.equal(detectResponseLocale('रमेश को ५०० उधार दिया', 'hi-IN'), 'hi-IN');
  assert.equal(detectResponseLocale('सुरेशला ५०० रुपये उधारी दिली', 'mr-IN'), 'mr-IN');
  assert.equal(detectResponseLocale('Ramesh ને ૫૦૦ ઉધાર', 'hi-IN'), 'gu-IN');
  assert.equal(detectResponseLocale('கார்த்திக் கணக்கு பாக்கி', 'hi-IN'), 'ta-IN');
  assert.equal(detectResponseLocale('¿Cuánto debe Ramesh?', 'es-ES'), 'es-ES');
  assert.equal(detectResponseLocale('من يدين لي بالمال؟', 'hi-IN'), 'ar-SA');

  const enReply = formatVoiceReply(
    'customer_balance',
    { customerName: 'Ramesh', balancePaise: 50000 },
    'en-IN'
  );
  assert.match(enReply, /Ramesh has an outstanding balance of ₹500/);

  const hiReply = formatVoiceReply(
    'customer_balance',
    { customerName: 'Ramesh', balancePaise: 50000 },
    'hi-IN'
  );
  assert.match(hiReply, /Ramesh के खाते में ₹500 उधार बाकी है/);

  const mrReply = formatVoiceReply(
    'customer_balance',
    { customerName: 'Ramesh', balancePaise: 50000 },
    'mr-IN'
  );
  assert.match(mrReply, /उधार बाकी आहे/);

  const esReply = formatVoiceReply(
    'customer_balance',
    { customerName: 'Ramesh', balancePaise: 50000 },
    'es-ES'
  );
  assert.match(esReply, /Ramesh debe ₹500/);

  // Verify auto-speak strictly gates on voiceReplyMeta?.source === 'voice'
  for (const rel of [
    'client/src/features/queries/QueryResultCard.jsx',
    'client/src/features/commands/TransactionModal.jsx',
    'client/src/features/commands/AgentActionCard.jsx',
  ]) {
    const src = fs.readFileSync(path.join(projectRoot, rel), 'utf8');
    assert.match(src, /voiceReplyMeta\?\.source/);
  }
});

test('deep audit fixes: Firebase browserSpeech stop lifecycle, non-sale payment tags, playback cancel, Khata page reset, and UI copy', () => {
  const speechSvc = fs.readFileSync(path.join(projectRoot, 'client/src/services/speechService.js'), 'utf8');
  assert.match(speechSvc, /browserSpeech:\s*true/);
  assert.match(speechSvc, /blob\.browserSpeech/);
  assert.match(speechSvc, /synth\.cancel\(\)/);

  const fsStore = fs.readFileSync(path.join(projectRoot, 'client/src/services/firebaseStore.js'), 'utf8');
  assert.match(fsStore, /type === 'sale' \? effectiveMethod \|\| 'cash' : effectiveMethod/);

  const appSrc = fs.readFileSync(path.join(projectRoot, 'client/src/App.jsx'), 'utf8');
  assert.match(appSrc, /stopVoiceReply\(\)/);

  const custProfile = fs.readFileSync(path.join(projectRoot, 'client/src/pages/CustomerProfilePage.jsx'), 'utf8');
  assert.match(custProfile, /setPage\(1\)/);

  const dashView = fs.readFileSync(path.join(projectRoot, 'client/src/features/dashboard/DashboardView.jsx'), 'utf8');
  assert.match(dashView, /Add a customer in Khata/);
});

test('startLiveSpeechPreview works on mobile without duplicate chunks or dropped final transcript, and reports errors', async () => {
  let activeInstance = null;
  class MockSpeechRecognition {
    constructor() {
      activeInstance = this;
      this.continuous = true;
      this.interimResults = false;
      this.lang = '';
    }
    start() {}
    stop() {
      // Simulate mobile browser emitting final result right before onend AFTER stop() was called
      this.onresult?.({
        results: [
          { isFinal: true, 0: { transcript: 'Ramesh ko' } },
          { isFinal: true, 0: { transcript: '500 udhaar' } },
        ],
      });
      this.onend?.();
    }
    abort() {
      this.onend?.();
    }
  }

  const updates = [];
  const errors = [];
  const ctrl = startLiveSpeechPreview({
    lang: 'hi-IN',
    mobile: true,
    SpeechRecognitionCtor: MockSpeechRecognition,
    onUpdate: (u) => updates.push(u),
    onError: (e) => errors.push(e),
  });

  // Mobile uses non-continuous single-utterance mode to avoid Android Chrome hang
  assert.equal(activeInstance.continuous, false);
  assert.equal(activeInstance.interimResults, true);

  // Android Chrome re-fires cumulative results array — should NOT duplicate "Ramesh"
  activeInstance.onresult({
    results: [{ isFinal: false, 0: { transcript: 'Ramesh' } }],
  });
  activeInstance.onresult({
    results: [{ isFinal: false, 0: { transcript: 'Ramesh ko' } }],
  });
  assert.equal(updates.at(-1).combined, 'Ramesh ko');

  const stoppedText = await ctrl.stop();
  assert.equal(stoppedText, 'Ramesh ko 500 udhaar');

  // Verify errors map clearly
  activeInstance.onerror({ error: 'not-allowed' });
  assert.match(errors[0].message, /Microphone permission denied/i);
});

test('transaction date helpers preserve real current time for today IST and never hardcode T12:00:00.000Z', () => {
  const todayIst = getTodayIstDate();
  const resolvedToday = buildOccurredAtFromDateInput(todayIst);
  const diffMs = Math.abs(Date.now() - new Date(resolvedToday).getTime());
  assert.ok(diffMs < 5000, `Expected real current timestamp for today IST, diff was ${diffMs}ms`);

  const pastOccurred = buildOccurredAtFromDateInput('2026-11-28');
  assert.equal(formatIsoToIstDate(pastOccurred), '2026-11-28');

  for (const rel of [
    'client/src/features/commands/ManualTransactionModal.jsx',
    'client/src/features/confirmation/TransactionPreview.jsx',
  ]) {
    const src = fs.readFileSync(path.join(projectRoot, rel), 'utf8');
    assert.doesNotMatch(src, /T12:00:00\.000Z/);
    assert.match(src, /buildOccurredAtFromDateInput|fromIstDateTimeLocalInput/);
  }
});

test('devanagariToHinglish converts Hindi voice transcripts to Hinglish while keeping other scripts intact', async () => {
  assert.equal(
    devanagariToHinglish('रमेश को ५०० रुपये का उधार दिया'),
    'ramesh ko 500 rupaye ka udhaar diya'
  );
  assert.equal(
    devanagariToHinglish('सुरेश के खाते में कितने रुपये हैं'),
    'suresh ke khate mein kitne rupaye hain'
  );
  assert.equal(
    devanagariToHinglish('प्रिया का फ़ोन नंबर 9876543210'),
    'priya ka phone number 9876543210'
  );

  let mockHi = null;
  class MockSpeech {
    constructor() {
      mockHi = this;
    }
    start() {}
    stop() {
      this.onend?.();
    }
    abort() {}
  }

  const hiUpdates = [];
  const hiCtrl = startLiveSpeechPreview({
    lang: 'hi-IN',
    mobile: false,
    SpeechRecognitionCtor: MockSpeech,
    onUpdate: (u) => hiUpdates.push(u),
  });
  mockHi.onresult({
    results: [{ isFinal: true, 0: { transcript: 'रमेश को ५०० रुपये उधार' } }],
  });
  assert.equal(hiUpdates.at(-1).combined, 'ramesh ko 500 rupaye udhaar');
  await hiCtrl.stop();

  let mockMr = null;
  class MockSpeechMr {
    constructor() {
      mockMr = this;
    }
    start() {}
    stop() {
      this.onend?.();
    }
    abort() {}
  }
  const mrUpdates = [];
  const mrCtrl = startLiveSpeechPreview({
    lang: 'mr-IN',
    mobile: false,
    SpeechRecognitionCtor: MockSpeechMr,
    onUpdate: (u) => mrUpdates.push(u),
  });
  mockMr.onresult({
    results: [{ isFinal: true, 0: { transcript: 'सुरेशला ५०० उधारी' } }],
  });
  assert.equal(mrUpdates.at(-1).combined, 'सुरेशला ५०० उधारी');
  await mrCtrl.stop();
});

test('localCommandParser rejects reversed udhaar direction, missing types, multiple amounts, and invalid commands with clear explanation', async () => {
  // 1. Shopkeeper borrowing FROM a customer must NOT be added as customer credit
  const reversed = await parseIntelligentCommand('maine Ramesh se 200 rupaye udhaar liye', deps);
  assert.equal(reversed.intent, 'transaction');
  assert.equal(reversed.status, 'needs_clarification');
  assert.equal(reversed.transaction, null);
  assert.equal(reversed.clarification.field, 'type');
  assert.match(reversed.clarification.question, /^Mujhe samajh nahi aaya, phir se bataiye\./);
  assert.match(reversed.clarification.question, /Ramesh Verma se ₹200 udhaar liya/i);

  // English equivalent borrowing from customer
  const reversedEn = await parseIntelligentCommand('I borrowed 200 from Ramesh', deps);
  assert.equal(reversedEn.status, 'needs_clarification');
  assert.equal(reversedEn.transaction, null);
  assert.equal(reversedEn.clarification.field, 'type');
  assert.match(reversedEn.clarification.question, /^Mujhe samajh nahi aaya, phir se bataiye\./);

  // Follow-up chip after reversed-direction prompt resolves cleanly
  const resolvedFollowUp = await parseIntelligentCommand(
    'maine Ramesh se 200 rupaye udhaar liye (wapas jama kiye)',
    deps
  );
  assert.equal(resolvedFollowUp.status, 'ready_for_confirmation');
  assert.equal(resolvedFollowUp.transaction.type, 'repayment');
  assert.equal(resolvedFollowUp.transaction.customer_id, 'c1');
  assert.equal(resolvedFollowUp.transaction.amount_paise, 20000);

  // 2. Amount present without transaction type must ask what type it is (never silently become sale)
  const missingType = await parseIntelligentCommand('Ramesh 500', deps);
  assert.equal(missingType.status, 'needs_clarification');
  assert.equal(missingType.transaction, null);
  assert.equal(missingType.clarification.field, 'type');
  assert.match(missingType.clarification.question, /^Mujhe samajh nahi aaya, phir se bataiye\./);
  assert.match(missingType.clarification.question, /transaction type clear nahi hai/i);

  // 3. Multiple conflicting amounts
  const multiAmt = await parseIntelligentCommand('Ramesh ko 100 ya 200 ka udhaar', deps);
  assert.equal(multiAmt.status, 'needs_clarification');
  assert.equal(multiAmt.transaction, null);
  assert.equal(multiAmt.clarification.field, 'amount_paise');
  assert.match(multiAmt.clarification.question, /^Mujhe samajh nahi aaya, phir se bataiye\./);
  assert.match(multiAmt.clarification.question, /ek se zyada amounts/i);

  // Follow-up clarifying single amount resolves cleanly
  const resolvedAmtFollowUp = await parseIntelligentCommand(
    'Ramesh ko 100 ya 200 ka udhaar (150)',
    deps
  );
  assert.equal(resolvedAmtFollowUp.status, 'ready_for_confirmation');
  assert.equal(resolvedAmtFollowUp.transaction.type, 'credit');
  assert.equal(resolvedAmtFollowUp.transaction.amount_paise, 15000);

  // 4. Conflicting transaction types
  const conflictType = await parseIntelligentCommand('Ramesh ko 500 udhaar diya aur wapas liya', deps);
  assert.equal(conflictType.status, 'needs_clarification');
  assert.equal(conflictType.transaction, null);
  assert.equal(conflictType.clarification.field, 'type');
  assert.match(conflictType.clarification.question, /^Mujhe samajh nahi aaya, phir se bataiye\./);

  // 5. Completely unrecognized / invalid command
  const nonsense = await parseIntelligentCommand('hello aaj mausam kaisa hai', deps);
  assert.equal(nonsense.status, 'needs_clarification');
  assert.equal(nonsense.transaction, null);
  assert.equal(nonsense.clarification.field, 'intent');
  assert.match(nonsense.clarification.question, /^Mujhe samajh nahi aaya, phir se bataiye\./);

  // 6. Regression checks: valid customer credit & customer repayment still work!
  const validCredit = await parseIntelligentCommand('Ramesh ne 500 rupaye ka samaan udhaar liya', deps);
  assert.equal(validCredit.status, 'ready_for_confirmation');
  assert.equal(validCredit.transaction.type, 'credit');
  assert.equal(validCredit.transaction.customer_id, 'c1');
  assert.equal(validCredit.transaction.amount_paise, 50000);

  const validRepay = await parseIntelligentCommand('Ramesh ne 300 udhaar wapas kiye', deps);
  assert.equal(validRepay.status, 'ready_for_confirmation');
  assert.equal(validRepay.transaction.type, 'repayment');
  assert.equal(validRepay.transaction.customer_id, 'c1');
  assert.equal(validRepay.transaction.amount_paise, 30000);
});

test('customer name hygiene strips pronouns/fillers and normalizes due/repayment days like do din -> 2 days', async () => {
  // 1. "Maine Karan ko 500 rupaye udhaar diya" must stage "Karan", NOT "Maine Karan"
  const creditNew = await parseIntelligentCommand('Maine Karan ko 500 rupaye udhaar diya', deps);
  assert.equal(creditNew.status, 'ready_for_confirmation');
  assert.equal(creditNew.transaction.type, 'credit');
  assert.equal(creditNew.transaction.new_customer_name, 'Karan');
  assert.equal(creditNew.transaction.customer_name, 'Karan');
  assert.equal(creditNew.transaction.amount_paise, 50000);

  // 2. "Maine naya customer Vikram add karo 9811122233" must NOT include "Maine"
  const addCust = await parseIntelligentCommand(
    'Maine naya customer Vikram add karo 9811122233',
    deps
  );
  assert.equal(addCust.intent, 'agent_action');
  assert.equal(addCust.action.type, 'add_customer');
  assert.equal(addCust.action.name, 'Vikram');
  assert.equal(addCust.action.phone, '9811122233');

  // 3. "Maine Karan ko 500 rupaye udhaar diya do din ke liye" -> "Karan", ₹500 (not confused by 2 days), "2 days"
  const creditWithDue = await parseIntelligentCommand(
    'Maine Karan ko 500 rupaye udhaar diya do din ke liye',
    deps
  );
  assert.equal(creditWithDue.status, 'ready_for_confirmation');
  assert.equal(creditWithDue.transaction.new_customer_name, 'Karan');
  assert.equal(creditWithDue.transaction.amount_paise, 50000);
  assert.match(creditWithDue.transaction.description, /\b2 days\b/);
  assert.doesNotMatch(creditWithDue.transaction.description, /\bdo din\b/i);

  // 4. "Do din ke baad 500 udhaar" must NOT invent a customer named "Do Din"
  const noFakeCust = await parseIntelligentCommand('Do din ke baad 500 udhaar', deps);
  assert.equal(noFakeCust.status, 'needs_clarification');
  assert.equal(noFakeCust.clarification.field, 'customer_id');

  // 5. Devanagari Hindi voice transcript with due days converts "दो दिन" -> "2 days"
  assert.equal(
    devanagariToHinglish('रमेश को ५०० रुपये उधार दो दिन के लिए'),
    'ramesh ko 500 rupaye udhaar 2 days ke liye'
  );

  // 6. Numeric duration "5 din" converts to "5 days" and does NOT conflict with rupee amount
  const fiveDays = await parseIntelligentCommand('Ramesh ko 500 udhaar 5 din ke liye', deps);
  assert.equal(fiveDays.status, 'ready_for_confirmation');
  assert.equal(fiveDays.transaction.customer_id, 'c1');
  assert.equal(fiveDays.transaction.amount_paise, 50000);
  assert.match(fiveDays.transaction.description, /\b5 days\b/);
});

test('Phase 6 & 8: IST dateTimeUtils handle midnight boundaries, edit timestamp preservation, and unified colour coding', () => {
  // Midnight boundary: 2026-12-01T18:45:00.000Z is 2026-12-02 00:15 AM IST
  const lateUtc = '2026-12-01T18:45:00.000Z';
  assert.equal(formatIsoToIstDate(lateUtc), '2026-12-02');
  assert.match(formatIstDateTime(lateUtc), /12:15\s*am/i);

  const localInput = toIstDateTimeLocalInput(lateUtc);
  assert.equal(localInput, '2026-12-02T00:15');
  assert.equal(fromIstDateTimeLocalInput(localInput), lateUtc);

  // Preserving original transaction timestamp when editing other fields on same IST date
  const origIso = '2026-11-28T05:10:00.000Z';
  assert.equal(buildOccurredAtFromDateInput('2026-11-28', origIso), origIso);

  // Colour coding system (green, red, blue, orange, purple, grey)
  assert.equal(getTransactionPresentation({ type: 'repayment' }).tone, 'green');
  assert.equal(
    getTransactionPresentation({ type: 'repayment', description: '[Transfer In] Bank' }).tone,
    'green'
  );
  assert.equal(getTransactionPresentation({ type: 'expense' }).tone, 'red');
  assert.equal(
    getTransactionPresentation({ type: 'expense', description: '[Transfer Out] Vendor' }).tone,
    'red'
  );
  assert.equal(getTransactionPresentation({ type: 'sale', paymentMethod: 'upi' }).tone, 'blue');
  assert.equal(getTransactionPresentation({ type: 'credit' }).tone, 'orange');
  assert.equal(getTransactionPresentation({ type: 'purchase' }).tone, 'purple');
  assert.equal(getTransactionPresentation({ type: 'sale', isReversed: true }).tone, 'grey');
  assert.equal(getTransactionPresentation({ type: 'credit', isReversal: true }).tone, 'grey');
});

test('Phase 4 & 10 & 11: AI Smart Bill extraction, real analytics aggregation, localFirstStore sync queue, and UI upgrade structure', async () => {
  // 1. AI Smart Bill filling
  const fill1 = extractBillFieldsFromSpeech(
    'Ramesh ne 500 rupaye ka samaan udhaar liya.',
    MOCK_CUSTOMERS
  );
  assert.equal(fill1.fields.optionId, 'credit_sale');
  assert.equal(fill1.fields.customerId, 'c1');
  assert.equal(fill1.fields.amountInput, '500');
  assert.equal(fill1.fields.purchaseStatus, 'purchased');
  assert.equal(fill1.missingQuestion, null);

  const fill2 = extractBillFieldsFromSpeech(
    'Ramesh ne 1000 rupaye wapas kar diye.',
    MOCK_CUSTOMERS
  );
  assert.equal(fill2.fields.optionId, 'repayment');
  assert.equal(fill2.fields.customerId, 'c1');
  assert.equal(fill2.fields.amountInput, '1000');
  assert.equal(fill2.missingQuestion, null);

  const missingType = extractBillFieldsFromSpeech('Ramesh ko 500 rupaye', MOCK_CUSTOMERS);
  assert.equal(missingType.missingField, 'optionId');
  assert.equal(missingType.missingQuestion, 'Yeh payment udhaar ki hai ya cash sale ki?');

  const missingAmt = extractBillFieldsFromSpeech('Ramesh ne udhaar liya', MOCK_CUSTOMERS);
  assert.equal(missingAmt.missingField, 'amount');
  assert.equal(missingAmt.missingQuestion, 'Kitne rupaye ka transaction hai?');

  // 2. Real analytics computed strictly from stored transactions (including reversal netting)
  const todayIso = new Date().toISOString();
  const sampleTxs = [
    { id: 't1', type: 'sale', amountPaise: 40000, description: '[UPI] Sugar', occurredAt: todayIso },
    { id: 't2', type: 'sale', amountPaise: 20000, description: '[Cash] Rice', occurredAt: todayIso },
    { id: 't3', type: 'credit', amountPaise: 50000, description: 'Atta', occurredAt: todayIso },
    { id: 't4', type: 'repayment', amountPaise: 15000, description: 'Wapsi', occurredAt: todayIso },
    { id: 't5', type: 'expense', amountPaise: 5000, description: 'Tea', occurredAt: todayIso },
    { id: 't6', type: 'sale', amountPaise: 20000, reversesId: 't2', isReversal: true, occurredAt: todayIso },
  ];
  const analytics = computeDashboardAnalytics(sampleTxs, 7);
  assert.equal(analytics.series.length, 7);
  assert.equal(analytics.totals.salesPaise, 40000);
  assert.equal(analytics.totals.upiSalesPaise, 40000);
  assert.equal(analytics.totals.cashSalesPaise, 0);
  assert.equal(analytics.totals.creditPaise, 50000);
  assert.equal(analytics.totals.repaymentPaise, 15000);
  assert.equal(analytics.totals.expensePaise, 5000);

  // 3. Local-first IndexedDB / memory cache & sync queue lifecycle
  clearMemoryCacheForTesting();
  await setCachedStoreBundle('u1', 's1', {
    customers: [{ id: 'c1', name: 'Ramesh' }],
    transactions: [{ id: 'tx1', amount_paise: 1000 }],
  });
  const cached = await getCachedStoreBundle('u1', 's1');
  assert.equal(cached.customers.length, 1);
  assert.equal(isCacheFresh(cached), true);

  await mutateCachedStoreBundle('u1', 's1', (b) => ({
    ...b,
    customers: [...b.customers, { id: 'c2', name: 'Suresh' }],
  }));
  const afterMut = await getCachedStoreBundle('u1', 's1');
  assert.equal(afterMut.customers.length, 2);

  await enqueueSyncOp({
    id: 'op-1',
    uid: 'u1',
    storeId: 's1',
    opType: 'set',
    docCollection: 'customers',
    docId: 'c2',
    payload: { id: 'c2', name: 'Suresh' },
  });
  assert.equal((await getPendingSyncOps('u1')).length, 1);
  await markSyncOpStatus('op-1', 'synced', '', 'u1');
  assert.equal((await getPendingSyncOps('u1')).length, 0);

  await saveStoredProfileMeta('u1', { name: 'Ramesh Bhai', shopName: 'Verma Mart', phone: '9876543210' });
  const prof = await getStoredProfileMeta('u1');
  assert.equal(prof.phone, '9876543210');

  // 4. UI Upgrade structural regression checks (Phases 2, 3, 5, 9)
  const shellSrc = fs.readFileSync(path.join(projectRoot, 'client/src/layouts/AppShell.jsx'), 'utf8');
  assert.doesNotMatch(shellSrc, />Sign out</i);
  assert.match(shellSrc, /ds-nav-mic-fab/);
  assert.match(shellSrc, /ds-sidebar-mic-btn/);

  const settingsSrc = fs.readFileSync(
    path.join(projectRoot, 'client/src/features/settings/SettingsView.jsx'),
    'utf8'
  );
  assert.match(settingsSrc, /Edit Profile/);
  assert.match(settingsSrc, /Confirm Sign Out/);
  assert.match(settingsSrc, /variant="danger"/);

  const custListSrc = fs.readFileSync(
    path.join(projectRoot, 'client/src/features/customers/CustomerList.jsx'),
    'utf8'
  );
  assert.doesNotMatch(custListSrc, /Open Khata<\/span>/);
  assert.match(custListSrc, /ds-customer-card/);

  const khataSrc = fs.readFileSync(
    path.join(projectRoot, 'client/src/features/ledger/KhataConversation.jsx'),
    'utf8'
  );
  const recentSrc = fs.readFileSync(
    path.join(projectRoot, 'client/src/features/dashboard/RecentTransactionsList.jsx'),
    'utf8'
  );
  assert.match(khataSrc, /EditTransactionModal/);
  assert.match(recentSrc, /EditTransactionModal/);
});
