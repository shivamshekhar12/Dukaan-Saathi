import { z } from 'zod';
import { MAX_AMOUNT_PAISE, TRANSACTION_TYPES } from '../validators/transaction.schema.js';

export const ParseCommandRequestSchema = z.object({
  text: z.string().trim().min(1, 'Command text is required').max(1000),
});

export const QUERY_TYPES = ['customer_balance', 'daily_summary'];
export const CLARIFICATION_FIELDS = [
  'intent',
  'type',
  'customer_id',
  'amount_paise',
  'occurred_at',
];

export const GeminiRawOutputSchema = z
  .object({
    intent: z.enum(['transaction', 'query', 'unclear']),
    transaction_type: z.enum(TRANSACTION_TYPES).nullable(),
    query_type: z.enum(QUERY_TYPES).nullable(),
    customer_name: z.string().trim().min(1).max(120).nullable(),
    amount_paise: z.number().int().positive().max(MAX_AMOUNT_PAISE).nullable(),
    description: z.string().trim().max(300).nullable(),
    occurred_at: z.string().datetime({ offset: true }).nullable(),
    date_reference: z.string().trim().max(40).nullable(),
    clarification_field: z.enum(CLARIFICATION_FIELDS).nullable(),
    clarification_question: z.string().trim().min(1).max(300).nullable(),
  })
  .strict();

export const GEMINI_COMMAND_JSON_SCHEMA = {
  type: 'object',
  properties: {
    intent: {
      type: 'string',
      enum: ['transaction', 'query', 'unclear'],
    },
    transaction_type: {
      type: ['string', 'null'],
      enum: [...TRANSACTION_TYPES, null],
    },
    query_type: {
      type: ['string', 'null'],
      enum: [...QUERY_TYPES, null],
    },
    customer_name: {
      type: ['string', 'null'],
    },
    amount_paise: {
      type: ['integer', 'null'],
      minimum: 1,
      maximum: MAX_AMOUNT_PAISE,
    },
    description: {
      type: ['string', 'null'],
    },
    occurred_at: {
      type: ['string', 'null'],
    },
    date_reference: {
      type: ['string', 'null'],
    },
    clarification_field: {
      type: ['string', 'null'],
      enum: [...CLARIFICATION_FIELDS, null],
    },
    clarification_question: {
      type: ['string', 'null'],
    },
  },
  required: [
    'intent',
    'transaction_type',
    'query_type',
    'customer_name',
    'amount_paise',
    'description',
    'occurred_at',
    'date_reference',
    'clarification_field',
    'clarification_question',
  ],
  additionalProperties: false,
};

const ClarificationObjectSchema = z
  .object({
    field: z.enum(CLARIFICATION_FIELDS),
    question: z.string().trim().min(1).max(300),
    candidates: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
        })
      )
      .optional(),
  })
  .strict();

export const CommandParseResponseSchema = z.discriminatedUnion('status', [
  z
    .object({
      intent: z.literal('transaction'),
      status: z.literal('ready_for_confirmation'),
      transaction: z
        .object({
          type: z.enum(TRANSACTION_TYPES),
          customer_id: z.string().nullable(),
          amount_paise: z.number().int().positive().max(MAX_AMOUNT_PAISE),
          description: z.string().nullable(),
          occurred_at: z.string().datetime({ offset: true }).nullable(),
        })
        .strict(),
      clarification: z.null(),
    })
    .strict(),
  z
    .object({
      intent: z.enum(['transaction', 'query']),
      status: z.literal('needs_clarification'),
      transaction: z.null(),
      query: z.null().optional(),
      clarification: ClarificationObjectSchema,
    })
    .strict(),
  z
    .object({
      intent: z.literal('query'),
      status: z.literal('ready'),
      query: z
        .object({
          type: z.enum(QUERY_TYPES),
          customer_id: z.string().nullable().optional(),
          date: z.string().nullable().optional(),
        })
        .strict(),
      clarification: z.null().optional(),
    })
    .strict(),
]);
