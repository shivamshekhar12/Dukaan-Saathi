import { z } from 'zod';

export const TRANSACTION_TYPES = ['credit', 'repayment', 'sale', 'expense', 'purchase'];
export const MAX_AMOUNT_PAISE = 10_000_000_000;

function normalizeCreatePayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return raw;
  }
  const occurred = raw.occurredAt ?? raw.occurred_at;
  return {
    type: raw.type,
    customerId: raw.customerId !== undefined ? raw.customerId : raw.customer_id,
    amountPaise: raw.amountPaise !== undefined ? raw.amountPaise : raw.amount_paise,
    description: raw.description,
    paymentMethod:
      raw.paymentMethod !== undefined ? raw.paymentMethod : raw.payment_method,
    occurredAt: occurred === null ? undefined : occurred,
    idempotencyKey:
      raw.idempotencyKey !== undefined ? raw.idempotencyKey : raw.idempotency_key,
  };
}

export const CreateTransactionSchema = z.preprocess(
  normalizeCreatePayload,
  z
    .object({
      type: z.enum(TRANSACTION_TYPES),
      customerId: z.string().trim().min(1).max(128).optional().nullable(),
      amountPaise: z
        .number()
        .int('amountPaise must be an integer')
        .positive('amountPaise must be greater than 0')
        .max(MAX_AMOUNT_PAISE, `amountPaise cannot exceed ${MAX_AMOUNT_PAISE}`),
      description: z.string().trim().max(300).optional().nullable(),
      paymentMethod: z.enum(['cash', 'upi']).optional().nullable(),
      occurredAt: z.string().datetime({ offset: true }).optional(),
      idempotencyKey: z.string().trim().min(1).max(128).optional().nullable(),
    })
    .superRefine((val, ctx) => {
      const needsCustomer = val.type === 'credit' || val.type === 'repayment';
      if (needsCustomer && !val.customerId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['customerId'],
          message: `customerId is required for ${val.type} transactions`,
        });
      }
      if (!needsCustomer && val.customerId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['customerId'],
          message: `customerId is not allowed for ${val.type} transactions`,
        });
      }
    })
);

export const ReverseTransactionSchema = z.object({
  description: z.string().trim().max(300).optional().nullable(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional().nullable(),
});

export const ListTransactionsQuerySchema = z.object({
  customerId: z.string().trim().min(1).max(128).optional(),
  type: z.enum(TRANSACTION_TYPES).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
