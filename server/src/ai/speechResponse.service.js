import { z } from 'zod';
import * as fsRepos from '../database/firestoreRepos.js';
import { AppError } from '../middleware/errorHandler.js';

export const ALLOWED_SPEECH_LANGUAGES = ['en', 'hi', 'hinglish'];

export function createSynthesizeSpeechSchema(maxLength = 500) {
  return z.object({
    text: z.string().trim().min(1, 'Speech text is required').max(maxLength),
    language: z.enum(ALLOWED_SPEECH_LANGUAGES).default('en'),
  });
}

export const SynthesizeSpeechSchema = createSynthesizeSpeechSchema(500);

function getStoreSettingsRow(db, storeId) {
  if (db?.isFirestore) return fsRepos.getStoreSettingsRow(db.firestore, storeId);
  return db
    .prepare('SELECT id, store_id, language, voice_enabled FROM settings WHERE store_id = ?')
    .get(storeId);
}

/**
 * Reads store-scoped speech configuration and voice preference without leaking keys.
 */
export async function getStoreSpeechStatus({ db, storeId, ttsClient, config }) {
  const settings = await getStoreSettingsRow(db, storeId);
  return {
    configured: Boolean(ttsClient?.isConfigured()),
    voiceEnabled: settings ? settings.voice_enabled === 1 : false,
    language: settings?.language || 'en',
    largeAmountThresholdPaise: config.largeAmountThresholdPaise,
  };
}

/**
 * Generates ephemeral audio in memory for the authenticated store when voice output
 * is enabled. Never writes to ledger or customer tables.
 */
export async function synthesizeStoreSpeech({ db, storeId, text, language, ttsClient }) {
  const settings = await getStoreSettingsRow(db, storeId);
  if (!settings || settings.voice_enabled !== 1) {
    throw new AppError(
      403,
      'voice_output_disabled',
      'Voice output is muted in store settings.'
    );
  }

  return ttsClient.synthesize({
    text,
    language: language || settings.language || 'en',
  });
}
