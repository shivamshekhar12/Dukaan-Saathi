import { listCustomers } from '../customers/customerService.js';
import { AppError } from '../middleware/errorHandler.js';

const ALLOWED_WAV_MIME_TYPES = new Set([
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/vnd.wave',
]);

/**
 * Validates WAV RIFF/PCM header and checks duration bounds without logging raw audio.
 */
export function validateWavBuffer(buffer, { maxDurationSec = 120, minDurationSec = 0.1 } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) {
    throw new AppError(400, 'invalid_audio', 'Uploaded file is not a valid WAV audio file');
  }

  const riff = buffer.toString('ascii', 0, 4);
  const wave = buffer.toString('ascii', 8, 12);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new AppError(400, 'invalid_audio', 'Audio must be a valid RIFF/WAVE WAV file');
  }

  // Locate fmt and data chunks safely
  let offset = 12;
  let audioFormat = null;
  let channels = null;
  let sampleRate = null;
  let byteRate = null;
  let bitsPerSample = null;
  let dataSize = null;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;

    if (chunkStart + chunkSize > buffer.length) {
      break;
    }

    if (chunkId === 'fmt ' && chunkSize >= 16) {
      audioFormat = buffer.readUInt16LE(chunkStart);
      channels = buffer.readUInt16LE(chunkStart + 2);
      sampleRate = buffer.readUInt32LE(chunkStart + 4);
      byteRate = buffer.readUInt32LE(chunkStart + 8);
      bitsPerSample = buffer.readUInt16LE(chunkStart + 14);
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (
    audioFormat !== 1 ||
    !channels ||
    channels > 2 ||
    !sampleRate ||
    sampleRate < 8000 ||
    sampleRate > 48000 ||
    !byteRate ||
    !bitsPerSample ||
    dataSize === null
  ) {
    throw new AppError(400, 'invalid_audio', 'Unsupported or corrupt PCM WAV format');
  }

  const durationSec = dataSize / byteRate;
  if (durationSec < minDurationSec) {
    throw new AppError(400, 'audio_too_short', 'Recorded audio is too short to transcribe');
  }
  if (durationSec > maxDurationSec) {
    throw new AppError(
      400,
      'audio_too_long',
      `Audio duration (${durationSec.toFixed(1)}s) exceeds limit of ${maxDurationSec}s`
    );
  }

  return { channels, sampleRate, bitsPerSample, durationSec };
}

/**
 * Validates audio upload, resolves store customer dictionary context, and calls the
 * configured speech provider. Never logs audio and never writes to the database.
 */
export async function transcribeStoreAudio({
  db,
  storeId,
  fileBuffer,
  mimeType,
  voiceProvider,
  config,
}) {
  if (!voiceProvider || !voiceProvider.isConfigured()) {
    return {
      httpStatus: 503,
      body: {
        status: 'not_configured',
        message: 'Speech recognition is not configured.',
      },
    };
  }

  const normalizedMime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (!ALLOWED_WAV_MIME_TYPES.has(normalizedMime)) {
    throw new AppError(
      400,
      'invalid_audio_type',
      `Unsupported audio MIME type "${normalizedMime || 'unknown'}". Expected audio/wav.`
    );
  }

  validateWavBuffer(fileBuffer, { maxDurationSec: config.voiceMaxDurationSec });

  const { customers } = await listCustomers(db, storeId, {
    includeArchived: false,
    limit: 100,
    offset: 0,
  });
  const dictionaryContext = customers.map((c) => c.name);

  const result = await voiceProvider.transcribe({
    audioBuffer: fileBuffer,
    languages: ['hi', 'en'],
    dictionaryContext,
  });

  return {
    httpStatus: 200,
    body: {
      status: 'success',
      transcript: result.transcript,
      language: result.language,
    },
  };
}
