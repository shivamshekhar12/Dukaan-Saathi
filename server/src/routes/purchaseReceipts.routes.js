import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  ALLOWED_PURCHASE_MIMES,
  VALID_FILE_TOKEN_RE,
  confirmAndSavePurchaseReceipt,
  detectArithmeticMismatches,
  detectVerifiedMimeFromBuffer,
  getPurchaseReceiptById,
  getPurchaseReceiptFileRecord,
  getPurchaseSpendingAnalytics,
  listPurchaseCatalogue,
  listPurchaseReceipts,
  listPurchaseSuppliers,
  mimeFromSafeExtension,
  resolveSafeUploadPath,
  sanitizeOriginalFilename,
  storeUploadedPurchaseFile,
  upsertPurchaseSupplier,
} from '../billing/purchaseReceiptService.js';
import { requireCsrf } from '../middleware/csrf.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { validateBody, validateQuery } from '../middleware/validate.js';

const MAX_PURCHASE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const PurchaseItemSchema = z.object({
  name: z.string().trim().min(1).max(160),
  category: z.string().trim().max(80).optional().default('General Purchase'),
  hsn: z.string().trim().max(24).optional().default(''),
  qty: z.coerce.number().positive().max(100000),
  unit: z.string().trim().min(1).max(20).optional().default('pcs'),
  ratePaise: z.coerce.number().int().min(0).max(1000000000).optional(),
  rate: z.coerce.number().min(0).max(10000000).optional(),
  discountPercent: z.coerce.number().min(0).max(100).optional().default(0),
  gstPercent: z.coerce.number().min(0).max(100).optional().default(0),
  confidence: z.coerce.number().min(0).max(1).optional().default(1),
});

const ConfirmPurchaseReceiptSchema = z.object({
  supplierName: z.string().trim().min(1, 'Supplier name is required').max(140),
  supplierPhone: z.string().trim().max(30).nullable().optional(),
  supplierGstin: z.string().trim().max(25).nullable().optional(),
  supplierAddress: z.string().trim().max(250).nullable().optional(),
  billNumber: z.string().trim().max(80).nullable().optional(),
  billDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bill date must be YYYY-MM-DD'),
  items: z.array(PurchaseItemSchema).min(1).max(200),
  paymentStatus: z.enum(['paid', 'partial', 'unpaid']).optional().default('paid'),
  paymentMethod: z.enum(['cash', 'upi', 'bank', 'card']).optional().default('cash'),
  paidPaise: z.coerce.number().int().min(0).max(1000000000).nullable().optional(),
  verificationStatus: z.enum(['verified', 'needs_review']).optional().default('verified'),
  confidence: z.record(z.string(), z.any()).nullable().optional(),
  filePath: z.string().trim().max(250).nullable().optional(),
  fileMime: z.string().trim().max(60).nullable().optional(),
  fileOriginalName: z.string().trim().max(180).nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(128).nullable().optional(),
});

const UpsertSupplierSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required').max(140),
  phone: z.string().trim().max(30).nullable().optional(),
  gstin: z.string().trim().max(25).nullable().optional(),
  address: z.string().trim().max(250).nullable().optional(),
});

const ListReceiptsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  supplierId: z.string().trim().max(128).optional(),
  paymentStatus: z.enum(['paid', 'partial', 'unpaid', '']).optional(),
  verificationStatus: z.enum(['verified', 'needs_review', '']).optional(),
  startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const CatalogueQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
});

const AnalyticsQuerySchema = z.object({
  startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  lang: z.enum(['en', 'hi']).optional().default('en'),
});

export function createPurchaseReceiptsRoutes({ db, config, purchaseOcrClient } = {}) {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PURCHASE_FILE_BYTES, files: 1 },
  });
  const scanRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: config?.purchaseScanRateLimitMax || 20,
    keyGenerator: (req) => `${req.storeId}:${req.user?.id || req.ip}`,
  });

  router.get('/status', (_req, res) => {
    const configured = Boolean(purchaseOcrClient?.isConfigured?.());
    return res.json({
      ocrConfigured: configured,
      provider: 'gemini',
      maxFileBytes: MAX_PURCHASE_FILE_BYTES,
    });
  });

  router.post(
    '/scan',
    scanRateLimiter,
    requireCsrf,
    (req, res, next) => {
      upload.single('file')(req, res, (err) => {
        if (!err) return next();
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: 'file_too_large',
            message: 'Purchase bill exceeds 10 MB maximum file size.',
          });
        }
        return res.status(400).json({ error: 'upload_error', message: err.message });
      });
    },
    async (req, res, next) => {
      try {
        if (!req.file || !req.file.buffer) {
          return res.status(400).json({
            error: 'file_required',
            message: 'Upload a JPG, PNG, WebP image or PDF purchase bill.',
          });
        }

        const verifiedMime = detectVerifiedMimeFromBuffer(req.file.buffer, req.file.mimetype);
        if (!verifiedMime) {
          return res.status(400).json({
            error: 'invalid_file_type',
            message: 'Only valid JPG, PNG, WebP images and PDF files are supported.',
          });
        }

        const storedFile = storeUploadedPurchaseFile(config, req.storeId, {
          buffer: req.file.buffer,
          mime: verifiedMime,
          originalName: req.file.originalname,
        });

        const safeStorePrefix = `${String(req.storeId || '').replace(/[^a-zA-Z0-9_-]/g, '')}/`;
        const fileToken = storedFile.relativePath.startsWith(safeStorePrefix)
          ? storedFile.relativePath.slice(safeStorePrefix.length)
          : storedFile.relativePath;

        if (!purchaseOcrClient?.isConfigured?.()) {
          return res.status(503).json({
            error: 'ocr_not_configured',
            message:
              'Gemini Vision OCR is not configured on this server. Your scan is saved — fill details manually in Review.',
            storedFile: {
              ...storedFile,
              previewUrl: `/api/purchase-receipts/temp-files/${encodeURIComponent(fileToken)}`,
            },
          });
        }

        const extracted = await purchaseOcrClient.extractReceipt({
          buffer: req.file.buffer,
          mimeType: verifiedMime,
        });
        const arithmeticWarnings = detectArithmeticMismatches(extracted);

        const lowConfidenceFields = [];
        if (!extracted.supplierName || extracted.confidence.supplierName < 0.75) {
          lowConfidenceFields.push('supplierName');
        }
        if (!extracted.billDate || extracted.confidence.billDate < 0.75) {
          lowConfidenceFields.push('billDate');
        }
        if (extracted.confidence.grandTotal < 0.75) {
          lowConfidenceFields.push('grandTotal');
        }

        return res.json({
          extracted,
          arithmeticWarnings,
          lowConfidenceFields,
          storedFile: {
            ...storedFile,
            previewUrl: `/api/purchase-receipts/temp-files/${encodeURIComponent(fileToken)}`,
          },
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get('/temp-files/:token', (req, res, next) => {
    try {
      const safeStore = String(req.storeId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const rawToken = String(req.params.token || '');
      if (!safeStore || !VALID_FILE_TOKEN_RE.test(rawToken)) {
        return res.status(400).json({ error: 'invalid_token', message: 'Invalid file token' });
      }
      const absPath = resolveSafeUploadPath(config, `${safeStore}/${rawToken}`);
      if (!absPath) {
        return res.status(404).json({ error: 'file_not_found', message: 'Scan file not found' });
      }
      const mime = mimeFromSafeExtension(absPath);
      if (!mime) {
        return res.status(400).json({ error: 'invalid_file_type', message: 'Unsupported file type' });
      }
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Security-Policy', "default-src 'none'; sandbox");
      res.set('Cache-Control', 'private, no-store');
      res.set('Content-Disposition', `inline; filename="${sanitizeOriginalFilename(rawToken, 'scan')}"`);
      res.type(mime);
      return res.sendFile(absPath);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/files/:id', (req, res, next) => {
    try {
      const rec = getPurchaseReceiptFileRecord(db, req.storeId, req.params.id);
      const absPath = resolveSafeUploadPath(config, rec.file_path);
      if (!absPath) {
        return res.status(404).json({ error: 'file_not_found', message: 'Stored file missing on disk' });
      }
      const mime = ALLOWED_PURCHASE_MIMES.has(rec.file_mime)
        ? rec.file_mime
        : mimeFromSafeExtension(absPath);
      if (!mime) {
        return res.status(415).json({ error: 'unsupported_media_type', message: 'Unsupported stored file type' });
      }
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Security-Policy', "default-src 'none'; sandbox");
      res.set('Cache-Control', 'private, no-store');
      res.set(
        'Content-Disposition',
        `inline; filename="${sanitizeOriginalFilename(rec.file_original_name, 'receipt')}"`
      );
      res.type(mime);
      return res.sendFile(absPath);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/suppliers', (req, res, next) => {
    try {
      const suppliers = listPurchaseSuppliers(db, req.storeId);
      return res.json({ suppliers });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/suppliers',
    requireCsrf,
    validateBody(UpsertSupplierSchema),
    (req, res, next) => {
      try {
        const supplier = upsertPurchaseSupplier(db, req.storeId, req.validatedBody);
        return res.status(201).json({ supplier });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get('/catalogue', validateQuery(CatalogueQuerySchema), (req, res, next) => {
    try {
      const search = req.validatedQuery.search || '';
      const catalogue = listPurchaseCatalogue(db, req.storeId, { search });
      return res.json({ catalogue });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/analytics', validateQuery(AnalyticsQuerySchema), (req, res, next) => {
    try {
      const analytics = getPurchaseSpendingAnalytics(db, req.storeId, {
        startDate: req.validatedQuery.startDate || '',
        endDate: req.validatedQuery.endDate || '',
        language: req.validatedQuery.lang,
      });
      return res.json(analytics);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/', validateQuery(ListReceiptsQuerySchema), (req, res, next) => {
    try {
      const q = req.validatedQuery;
      const receipts = listPurchaseReceipts(db, req.storeId, {
        search: q.search || '',
        supplierId: q.supplierId || '',
        paymentStatus: q.paymentStatus || '',
        verificationStatus: q.verificationStatus || '',
        startDate: q.startDate || '',
        endDate: q.endDate || '',
        limit: q.limit,
      });
      return res.json({ receipts });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', (req, res, next) => {
    try {
      const receipt = getPurchaseReceiptById(db, req.storeId, req.params.id);
      return res.json({ receipt });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/',
    requireCsrf,
    validateBody(ConfirmPurchaseReceiptSchema),
    (req, res, next) => {
      try {
        const idempotencyKey = req.validatedBody.idempotencyKey || req.get('idempotency-key') || null;
        const safeStoreSeg = String(req.storeId || '').replace(/[^a-zA-Z0-9_-]/g, '');
        let safeFilePath = null;
        if (req.validatedBody.filePath && safeStoreSeg) {
          const candidate = String(req.validatedBody.filePath).replace(/\\/g, '/');
          const prefix = `${safeStoreSeg}/`;
          const tokenPart = candidate.startsWith(prefix) ? candidate.slice(prefix.length) : '';
          if (
            candidate.startsWith(prefix) &&
            VALID_FILE_TOKEN_RE.test(tokenPart) &&
            resolveSafeUploadPath(config, candidate)
          ) {
            safeFilePath = candidate;
          }
        }
        const safeFileMime = safeFilePath ? mimeFromSafeExtension(safeFilePath) : null;
        const { receipt, created } = confirmAndSavePurchaseReceipt(db, req.storeId, req.user?.id, {
          ...req.validatedBody,
          filePath: safeFilePath,
          fileMime: safeFileMime,
          idempotencyKey,
        });
        return res.status(created ? 201 : 200).json({ receipt, idempotentReplay: !created });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
