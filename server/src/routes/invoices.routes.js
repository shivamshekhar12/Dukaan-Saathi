import { Router } from 'express';
import { z } from 'zod';
import { createInvoice, getInvoiceById, listInvoices } from '../billing/invoiceService.js';
import { requireCsrf } from '../middleware/csrf.js';
import { validateBody, validateQuery } from '../middleware/validate.js';

const InvoiceItemSchema = z.object({
  name: z.string().trim().min(1).max(160),
  qty: z.coerce.number().positive().max(100000).optional(),
  quantity: z.coerce.number().positive().max(100000).optional(),
  ratePaise: z.coerce.number().int().min(0).max(1000000000).optional(),
  rate: z.coerce.number().min(0).max(10000000).optional(),
  discountPercent: z.coerce.number().min(0).max(100).optional().default(0),
  gstPercent: z.coerce.number().min(0).max(100).optional().default(0),
});

const CreateInvoiceSchema = z.object({
  customerId: z.string().trim().min(1).nullable().optional(),
  customerName: z.string().trim().max(120).optional(),
  customerPhone: z.string().trim().max(30).nullable().optional(),
  invoiceType: z
    .enum(['gst_invoice', 'bill_of_supply', 'simple_receipt'])
    .optional()
    .default('gst_invoice'),
  shopName: z.string().trim().max(120).optional(),
  shopGstin: z.string().trim().max(25).nullable().optional(),
  items: z.array(InvoiceItemSchema).min(1).max(100),
  paymentMode: z
    .enum(['cash', 'upi', 'card', 'udhaar', 'credit', 'partial'])
    .optional()
    .default('cash'),
  paidPaise: z.coerce.number().int().min(0).max(1000000000).nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(128).nullable().optional(),
});

const ListInvoicesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  customerId: z.string().trim().min(1).max(128).optional(),
});

export function createInvoicesRoutes({ db } = {}) {
  const router = Router();

  router.get('/', validateQuery(ListInvoicesQuerySchema), (req, res, next) => {
    try {
      const { limit, customerId } = req.validatedQuery;
      const invoices = listInvoices(db, req.storeId, { limit, customerId: customerId || null });
      return res.json({ invoices });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', (req, res, next) => {
    try {
      const invoice = getInvoiceById(db, req.storeId, req.params.id);
      return res.json({ invoice });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', requireCsrf, validateBody(CreateInvoiceSchema), (req, res, next) => {
    try {
      const idempotencyKey = req.validatedBody.idempotencyKey || req.get('idempotency-key') || null;
      const invoice = createInvoice(db, req.storeId, req.user?.id, {
        ...req.validatedBody,
        idempotencyKey,
      });
      return res.status(201).json({ invoice });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
