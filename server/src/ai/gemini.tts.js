import { GoogleGenAI } from '@google/genai';
import { AppError } from '../middleware/errorHandler.js';

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new AppError(
          504,
          'tts_timeout',
          `Speech synthesis timed out after ${timeoutMs}ms`
        )
      );
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * Official Google Gemini TTS client using @google/genai Interactions API (v1beta).
 * Keeps API credentials on the backend and decodes audio strictly in memory.
 */
export function createGeminiTtsClient(config, { sdkClient = null } = {}) {
  const client =
    sdkClient ||
    (config.geminiApiKey
      ? new GoogleGenAI({ apiKey: config.geminiApiKey, apiVersion: 'v1beta' })
      : null);

  return {
    isConfigured() {
      return Boolean((config.geminiApiKey || sdkClient) && client);
    },

    async synthesize({ text, language = 'en' }) {
      if (!this.isConfigured()) {
        throw new AppError(
          503,
          'not_configured',
          'Speech synthesis is not configured.',
          { status: 'not_configured', provider: 'gemini_tts' }
        );
      }

      const prompt =
        language === 'hi'
          ? `Speak clearly in natural Hindi: ${text}`
          : language === 'hinglish'
            ? `Speak clearly in natural Indian Hinglish: ${text}`
            : text;

      let interaction;
      try {
        interaction = await withTimeout(
          client.interactions.create({
            model: config.geminiTtsModel,
            input: prompt,
            response_modalities: ['audio'],
            store: false,
          }),
          config.ttsTimeoutMs
        );
      } catch (err) {
        if (err instanceof AppError) {
          throw err;
        }
        console.error('Gemini TTS error:', err?.message || err);
        const status = err?.status === 503 || err?.status === 429 ? 503 : 502;
        throw new AppError(
          status,
          'tts_provider_error',
          'Speech synthesis is temporarily unavailable.'
        );
      }

      const audio = interaction?.output_audio;
      if (!audio?.data) {
        throw new AppError(502, 'tts_empty_audio', 'Gemini TTS returned empty audio');
      }

      const audioBuffer = Buffer.from(audio.data, 'base64');
      if (audioBuffer.length === 0) {
        throw new AppError(502, 'tts_empty_audio', 'Gemini TTS returned invalid audio bytes');
      }

      return {
        audioBuffer,
        mimeType: audio.mime_type || 'audio/wav',
      };
    },
  };
}
