import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AppError } from '../../middleware/errorHandler.js';

const GeminiSttResponseSchema = z.object({
  transcript: z.string(),
  language: z.string().min(1).default('unknown'),
});

const GEMINI_STT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['transcript', 'language'],
  properties: {
    transcript: { type: 'string' },
    language: { type: 'string' },
  },
};

function buildSttSystemInstruction({ languages, dictionaryContext }) {
  const namesHint =
    dictionaryContext.length > 0
      ? `Likely customer names in this store: ${dictionaryContext.slice(0, 100).join(', ')}.`
      : '';

  return [
    'You are an accurate speech-to-text transcriber for Dukaan Saathi, an Indian kirana shop ledger.',
    `Preferred spoken languages: ${languages.join(', ')} (Hindi, Hinglish, or English).`,
    namesHint,
    'Transcribe the exact spoken words verbatim without answering questions, summarizing, or inventing text.',
    'If the audio has no intelligible speech, return {"transcript": "", "language": "unknown"}.',
    'Return ONLY a JSON object with keys "transcript" and "language" (ISO 639-1 code such as "hi", "en", or "unknown").',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Gemini HTTP Speech-to-Text provider backed by @google/genai Interactions API.
 */
export function createGeminiSttProvider(config, { client } = {}) {
  const genaiClient =
    client !== undefined
      ? client
      : config.geminiApiKey
        ? new GoogleGenAI({ apiKey: config.geminiApiKey, apiVersion: 'v1beta' })
        : null;

  return {
    name: 'Gemini Speech-to-Text',

    isConfigured() {
      return Boolean(genaiClient && (client !== undefined || config.geminiApiKey));
    },

    async transcribe({ audioBuffer, languages = ['hi', 'en'], dictionaryContext = [] }) {
      if (!this.isConfigured()) {
        throw new AppError(
          503,
          'not_configured',
          'Speech recognition is not configured.',
          { status: 'not_configured', provider: 'gemini' }
        );
      }

      const promptText =
        'Transcribe the attached audio clip verbatim for a shopkeeper ledger command.';

      let interaction;
      let timer;
      try {
        const timeoutPromise = new Promise((_, reject) => {
          timer = setTimeout(() => {
            const timeoutErr = new Error('request timed out');
            timeoutErr.status = 504;
            reject(timeoutErr);
          }, 25_000);
        });
        interaction = await Promise.race([
          genaiClient.interactions.create({
            model: config.geminiSttModel || 'gemini-3.5-flash-lite',
            input: [
              { type: 'text', text: promptText },
              {
                type: 'audio',
                data: audioBuffer.toString('base64'),
                mime_type: 'audio/wav',
              },
            ],
            system_instruction: buildSttSystemInstruction({ languages, dictionaryContext }),
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: GEMINI_STT_JSON_SCHEMA,
            },
          }),
          timeoutPromise,
        ]);
      } catch (err) {
        const status = err?.status === 503 || err?.status === 429 || err?.status === 504 ? 503 : 502;
        throw new AppError(
          status,
          'voice_provider_error',
          `Gemini speech recognition failed: ${err?.error?.message || err?.message || 'provider error'}`
        );
      } finally {
        clearTimeout(timer);
      }

      const rawText = interaction?.output_text;
      if (!rawText || typeof rawText !== 'string') {
        throw new AppError(
          502,
          'voice_provider_error',
          'Gemini STT returned an empty response'
        );
      }

      let parsed;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new AppError(
          502,
          'voice_provider_error',
          'Gemini STT returned invalid JSON'
        );
      }

      const validated = GeminiSttResponseSchema.safeParse(parsed);
      if (!validated.success) {
        throw new AppError(
          502,
          'voice_provider_error',
          'Gemini STT returned an invalid transcript payload'
        );
      }

      return {
        transcript: validated.data.transcript.trim(),
        language: validated.data.language || languages[0] || 'unknown',
      };
    },
  };
}
