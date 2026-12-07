import { AppError } from '../../middleware/errorHandler.js';

export const WISPR_FLOW_REST_URL = 'https://platform-api.wisprflow.ai/api/v1/dash/api';

/**
 * Official Wispr Flow (by Wispr AI) Voice Interface REST provider adapter.
 * Docs: https://platform.wisprflow.ai
 * Expects 16kHz mono 16-bit PCM WAV audio buffer (encoded as base64 in JSON).
 */
export function createWhisperFlowProvider(config, { fetchImpl = fetch } = {}) {
  return {
    name: 'Wispr Flow',

    isConfigured() {
      return Boolean(config.wisprFlowApiKey);
    },

    async transcribe({ audioBuffer, languages = ['hi', 'en'], dictionaryContext = [] }) {
      if (!this.isConfigured()) {
        throw new AppError(
          503,
          'not_configured',
          'Speech recognition is not configured.',
          { status: 'not_configured', provider: 'wispr_flow' }
        );
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      let response;
      try {
        response = await fetchImpl(WISPR_FLOW_REST_URL, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.wisprFlowApiKey}`,
          },
          body: JSON.stringify({
            audio: audioBuffer.toString('base64'),
            language: languages,
            context: {
              app: {
                name: 'Dukaan Saathi',
                type: 'other',
              },
              dictionary_context: dictionaryContext.slice(0, 100),
            },
          }),
        });
      } catch (err) {
        throw new AppError(
          503,
          'voice_provider_error',
          `Failed to reach Wispr Flow API: ${err?.name === 'AbortError' ? 'request timed out' : err?.message || 'network error'}`
        );
      } finally {
        clearTimeout(timer);
      }

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        console.error(`Wispr Flow transcription failed (${response.status}):`, detail.slice(0, 200));
        const status = response.status === 429 || response.status >= 500 ? 503 : 502;
        throw new AppError(
          status,
          'voice_provider_error',
          `Speech transcription failed (${response.status})`
        );
      }

      const data = await response.json().catch(() => null);
      if (!data || typeof data.text !== 'string') {
        throw new AppError(
          502,
          'voice_provider_error',
          'Wispr Flow returned an invalid response payload'
        );
      }

      return {
        transcript: data.text.trim(),
        language: data.detected_language || languages[0] || 'unknown',
      };
    },
  };
}
