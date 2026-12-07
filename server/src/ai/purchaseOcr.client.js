import { GoogleGenAI } from '@google/genai';
import { AppError } from '../middleware/errorHandler.js';

const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_OCR_TIMEOUT_MS = 25000;

export const PURCHASE_OCR_JSON_SCHEMA = {
  type: 'object',
  properties: {
    billType: {
      type: 'string',
      enum: ['printed', 'handwritten', 'mandi_slip', 'unknown'],
    },
    supplierName: { type: ['string', 'null'] },
    supplierPhone: { type: ['string', 'null'] },
    supplierGstin: { type: ['string', 'null'] },
    billNumber: { type: ['string', 'null'] },
    billDate: { type: ['string', 'null'] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: ['string', 'null'] },
          qty: { type: ['number', 'null'] },
          unit: { type: ['string', 'null'] },
          rateRupees: { type: ['number', 'null'] },
          discountPercent: { type: ['number', 'null'] },
          gstPercent: { type: ['number', 'null'] },
          lineTotalRupees: { type: ['number', 'null'] },
          confidence: { type: 'number' },
          needsCorrection: { type: 'boolean' },
        },
        required: ['name', 'confidence', 'needsCorrection'],
      },
    },
    extractedSubtotalRupees: { type: ['number', 'null'] },
    extractedDiscountRupees: { type: ['number', 'null'] },
    extractedTaxRupees: { type: ['number', 'null'] },
    extractedGrandTotalRupees: { type: ['number', 'null'] },
    overallConfidence: { type: 'number' },
    confidence: {
      type: 'object',
      properties: {
        supplierName: { type: 'number' },
        billNumber: { type: 'number' },
        billDate: { type: 'number' },
        grandTotal: { type: 'number' },
      },
      required: ['supplierName', 'billNumber', 'billDate', 'grandTotal'],
    },
  },
  required: ['billType', 'items', 'overallConfidence', 'confidence'],
};

const OCR_SYSTEM_PROMPT = [
  'You are an expert Indian wholesale/kirana/Mandi purchase bill OCR extractor for Dukaan Saathi.',
  'Analyze the attached purchase bill (printed GST bill, handwritten kachha bill, or Mandi slip in English, Hindi, or regional languages).',
  'CRITICAL ANTI-HALLUCINATION RULES:',
  '1. Extract ONLY what is visibly legible in the document.',
  '2. NEVER guess, invent, or hallucinate unclear numbers, digits, dates, GSTINs, or item names.',
  '3. For any blurred, cut-off, overwritten, or unreadable value, set that field to null, set needsCorrection=true, and set its confidence below 0.65.',
  '4. Normalize clear dates to YYYY-MM-DD when readable; otherwise null.',
  '5. Return amounts in numeric Rupees (e.g. 450.50), NOT paise. Return confidence scores between 0.0 and 1.0.',
].join('\n');

function toPaiseOrNull(rupees) {
  if (rupees === null || rupees === undefined || rupees === '') return null;
  const num = Number(rupees);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

export function normalizeExtractedOcrPayload(raw = {}) {
  const safeOverall = Math.min(1, Math.max(0, Number(raw.overallConfidence ?? 0.5) || 0));
  const conf = raw.confidence || {};
  const normalizedConfidence = {
    supplierName: Math.min(1, Math.max(0, Number(conf.supplierName ?? (raw.supplierName ? 0.85 : 0.2)))),
    billNumber: Math.min(1, Math.max(0, Number(conf.billNumber ?? (raw.billNumber ? 0.85 : 0.4)))),
    billDate: Math.min(1, Math.max(0, Number(conf.billDate ?? (raw.billDate ? 0.85 : 0.4)))),
    grandTotal: Math.min(1, Math.max(0, Number(conf.grandTotal ?? (raw.extractedGrandTotalRupees != null ? 0.85 : 0.3)))),
  };

  const items = Array.isArray(raw.items)
    ? raw.items.map((it) => {
        const ratePaise = toPaiseOrNull(it.rateRupees);
        const qty = it.qty != null && Number.isFinite(Number(it.qty)) && Number(it.qty) > 0
          ? Number(it.qty)
          : null;
        const itemConf = Math.min(1, Math.max(0, Number(it.confidence ?? 0.6)));
        const needsCorrection =
          Boolean(it.needsCorrection) ||
          !it.name ||
          qty === null ||
          ratePaise === null ||
          itemConf < 0.75;

        return {
          name: it.name ? String(it.name).trim() : '',
          qty,
          unit: it.unit ? String(it.unit).trim() : 'pcs',
          ratePaise,
          discountPercent:
            it.discountPercent != null && Number.isFinite(Number(it.discountPercent))
              ? Math.min(100, Math.max(0, Number(it.discountPercent)))
              : 0,
          gstPercent:
            it.gstPercent != null && Number.isFinite(Number(it.gstPercent))
              ? Math.min(100, Math.max(0, Number(it.gstPercent)))
              : 0,
          lineTotalPaise: toPaiseOrNull(it.lineTotalRupees),
          confidence: itemConf,
          needsCorrection,
        };
      })
    : [];

  return {
    billType: raw.billType || 'unknown',
    supplierName: raw.supplierName ? String(raw.supplierName).trim() : null,
    supplierPhone: raw.supplierPhone ? String(raw.supplierPhone).trim() : null,
    supplierGstin: raw.supplierGstin ? String(raw.supplierGstin).trim().toUpperCase() : null,
    billNumber: raw.billNumber ? String(raw.billNumber).trim() : null,
    billDate: raw.billDate ? String(raw.billDate).trim() : null,
    items,
    extractedSubtotalPaise: toPaiseOrNull(raw.extractedSubtotalRupees),
    extractedDiscountPaise: toPaiseOrNull(raw.extractedDiscountRupees),
    extractedTaxPaise: toPaiseOrNull(raw.extractedTaxRupees),
    extractedGrandTotalPaise: toPaiseOrNull(raw.extractedGrandTotalRupees),
    overallConfidence: safeOverall,
    confidence: normalizedConfidence,
  };
}

export function createPurchaseOcrClient(config = {}) {
  const client = config.geminiApiKey
    ? new GoogleGenAI({ apiKey: config.geminiApiKey })
    : null;
  const timeoutMs = config.geminiTimeoutMs || DEFAULT_OCR_TIMEOUT_MS;

  return {
    isConfigured() {
      return Boolean(config.geminiApiKey && client);
    },

    async extractReceipt({ buffer, mimeType }) {
      if (!this.isConfigured()) {
        throw new AppError(
          503,
          'not_configured',
          'Gemini Vision OCR is not configured on this server. You can continue using Manual Entry.'
        );
      }

      const modelsToTry = [config.geminiModel || DEFAULT_FALLBACK_MODEL];
      if (!modelsToTry.includes(DEFAULT_FALLBACK_MODEL)) {
        modelsToTry.push(DEFAULT_FALLBACK_MODEL);
      }

      const base64Data = Buffer.from(buffer).toString('base64');
      let lastErr;

      for (let i = 0; i < modelsToTry.length; i += 1) {
        const model = modelsToTry[i];
        let timer;
        try {
          const response = await Promise.race([
            client.models.generateContent({
              model,
              contents: [
                OCR_SYSTEM_PROMPT,
                {
                  inlineData: {
                    data: base64Data,
                    mimeType,
                  },
                },
              ],
              config: {
                responseMimeType: 'application/json',
                responseJsonSchema: PURCHASE_OCR_JSON_SCHEMA,
              },
            }),
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                const err = new Error(`Gemini OCR timed out after ${timeoutMs}ms`);
                err.status = 504;
                reject(err);
              }, timeoutMs);
            }),
          ]);
          clearTimeout(timer);

          const rawText = response?.text;
          if (!rawText) {
            throw new AppError(502, 'ai_empty_response', 'Gemini Vision returned an empty response');
          }
          const parsed = JSON.parse(rawText);
          return normalizeExtractedOcrPayload(parsed);
        } catch (err) {
          clearTimeout(timer);
          lastErr = err;
          const retryable = err?.status === 503 || err?.status === 429 || err?.status === 504;
          if (!retryable || i === modelsToTry.length - 1) {
            if (err instanceof AppError) throw err;
            console.error('Purchase OCR provider error:', err?.message || err);
            throw new AppError(
              err?.status === 504 ? 504 : 502,
              'ocr_provider_error',
              err?.status === 504
                ? 'Purchase bill scan timed out. Please retry or use Manual Entry.'
                : 'Purchase bill scan failed. Please retry or use Manual Entry.'
            );
          }
        }
      }

      throw lastErr;
    },
  };
}
