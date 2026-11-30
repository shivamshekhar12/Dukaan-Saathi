import { AppError } from '../../middleware/errorHandler.js';
import { createGeminiSttProvider } from './geminiStt.js';
import { createWhisperFlowProvider } from './whisperFlow.js';

function createUnconfiguredVoiceProvider() {
  return {
    name: 'Speech Recognition',
    isConfigured() {
      return false;
    },
    async transcribe() {
      throw new AppError(
        503,
        'not_configured',
        'Speech recognition is not configured.',
        { status: 'not_configured' }
      );
    },
  };
}

/**
 * Selects the active Speech-to-Text provider from runtime config:
 * - 'wispr_flow': Wispr Flow REST provider
 * - 'gemini': Gemini HTTP audio transcription provider
 * - 'auto': Wispr Flow when WISPR_FLOW_API_KEY is set, else Gemini when GEMINI_API_KEY is set
 */
export function createVoiceProvider(config, deps = {}) {
  const mode = config.sttProvider || 'auto';

  if (mode === 'wispr_flow') {
    return createWhisperFlowProvider(config, deps);
  }
  if (mode === 'gemini') {
    return createGeminiSttProvider(config, deps);
  }

  if (config.wisprFlowApiKey) {
    return createWhisperFlowProvider(config, deps);
  }
  if (config.geminiApiKey) {
    return createGeminiSttProvider(config, deps);
  }

  return createUnconfiguredVoiceProvider();
}
