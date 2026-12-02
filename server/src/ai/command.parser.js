import { listCustomers } from '../customers/customerService.js';
import { CommandParseResponseSchema } from './command.schema.js';
import { matchStoreCustomer } from './normalizers/customerNames.js';
import { detectAmbiguousDate } from './normalizers/dates.js';
import { extractHindiNumberPaise, normalizeNumberText } from './normalizers/hindiNumbers.js';

function buildClarification({ intent = 'transaction', field, question, candidates }) {
  const clarification = { field, question };
  if (candidates && candidates.length > 0) {
    clarification.candidates = candidates.map((c) => ({ id: c.id, name: c.name }));
  }

  return CommandParseResponseSchema.parse({
    intent,
    status: 'needs_clarification',
    transaction: null,
    clarification,
  });
}

/**
 * Read-only AI command parser scoped strictly to storeId.
 * Never writes to customers or transactions tables.
 */
export async function parseStoreCommand({ db, storeId, text, geminiClient }) {
  const { customers: activeCustomers } = await listCustomers(db, storeId, {
    includeArchived: false,
    limit: 100,
    offset: 0,
  });
  const activeCustomerNames = activeCustomers.map((c) => c.name);

  const normalizedText = normalizeNumberText(text);
  const dateCheck = detectAmbiguousDate(text);
  const deterministicPaise = extractHindiNumberPaise(text);

  const raw = await geminiClient.parse({
    text,
    normalizedText,
    activeCustomerNames,
  });

  // Ambiguous relative date check (kal / parso)
  if (
    dateCheck.isAmbiguous ||
    (raw.date_reference && /^(?:kal|parso|parson|कल|परसों|परसो)$/iu.test(raw.date_reference))
  ) {
    return buildClarification({
      intent: raw.intent === 'query' ? 'query' : 'transaction',
      field: 'occurred_at',
      question:
        dateCheck.question ||
        'The date reference is ambiguous. Did you mean yesterday/earlier or tomorrow/later?',
    });
  }

  // Unclear input must never draft a transaction
  if (raw.intent === 'unclear') {
    return buildClarification({
      intent: 'transaction',
      field: raw.clarification_field || 'intent',
      question:
        raw.clarification_question ||
        'Could you clarify whether this is a credit, repayment, sale, expense, purchase, or balance question?',
    });
  }

  // Read-only query intent
  if (raw.intent === 'query') {
    if (raw.query_type === 'customer_balance') {
      if (!raw.customer_name) {
        return buildClarification({
          intent: 'query',
          field: 'customer_id',
          question: 'Which customer balance would you like to check?',
          candidates: activeCustomers.slice(0, 8),
        });
      }

      const match = matchStoreCustomer(activeCustomers, raw.customer_name);
      if (match.status === 'ambiguous') {
        return buildClarification({
          intent: 'query',
          field: 'customer_id',
          question: `Multiple customers matched "${raw.customer_name}". Which customer did you mean?`,
          candidates: match.candidates,
        });
      }

      if (match.status === 'unknown') {
        return buildClarification({
          intent: 'query',
          field: 'customer_id',
          question: `No active customer named "${raw.customer_name}" was found in this store. Which customer did you mean?`,
          candidates: activeCustomers.slice(0, 8),
        });
      }

      return CommandParseResponseSchema.parse({
        intent: 'query',
        status: 'ready',
        query: {
          type: 'customer_balance',
          customer_id: match.customer.id,
        },
      });
    }

    if (raw.query_type === 'daily_summary') {
      return CommandParseResponseSchema.parse({
        intent: 'query',
        status: 'ready',
        query: {
          type: 'daily_summary',
          date: raw.occurred_at ? raw.occurred_at.slice(0, 10) : null,
        },
      });
    }

    return buildClarification({
      intent: 'query',
      field: 'intent',
      question: 'Would you like to check a customer balance or a daily summary?',
    });
  }

  // Transaction intent (draft only — never written to DB)
  if (!raw.transaction_type) {
    return buildClarification({
      intent: 'transaction',
      field: 'type',
      question:
        raw.clarification_question ||
        'Is this a credit (udhaar), repayment, sale, expense, or purchase?',
    });
  }

  // Deterministic Hindi/Devanagari/English amount takes priority if extracted; otherwise validated AI amount
  const resolvedAmountPaise = deterministicPaise ?? raw.amount_paise;
  if (!Number.isSafeInteger(resolvedAmountPaise) || resolvedAmountPaise <= 0) {
    return buildClarification({
      intent: 'transaction',
      field: 'amount_paise',
      question:
        raw.clarification_question || 'What is the exact rupee amount for this transaction?',
    });
  }

  const requiresCustomer =
    raw.transaction_type === 'credit' || raw.transaction_type === 'repayment';

  let resolvedCustomerId = null;

  if (requiresCustomer) {
    if (!raw.customer_name) {
      return buildClarification({
        intent: 'transaction',
        field: 'customer_id',
        question: 'Which customer did you mean?',
        candidates: activeCustomers.slice(0, 8),
      });
    }

    const match = matchStoreCustomer(activeCustomers, raw.customer_name);
    if (match.status === 'ambiguous') {
      return buildClarification({
        intent: 'transaction',
        field: 'customer_id',
        question: `Multiple customers matched "${raw.customer_name}". Which customer did you mean?`,
        candidates: match.candidates,
      });
    }

    if (match.status === 'unknown') {
      return buildClarification({
        intent: 'transaction',
        field: 'customer_id',
        question: `Customer "${raw.customer_name}" was not found in this store. Please pick an existing customer or create them first.`,
        candidates: activeCustomers.slice(0, 8),
      });
    }

    resolvedCustomerId = match.customer.id;
  }

  return CommandParseResponseSchema.parse({
    intent: 'transaction',
    status: 'ready_for_confirmation',
    transaction: {
      type: raw.transaction_type,
      customer_id: resolvedCustomerId,
      amount_paise: resolvedAmountPaise,
      description: raw.description ?? null,
      occurred_at: raw.occurred_at ?? null,
    },
    clarification: null,
  });
}
