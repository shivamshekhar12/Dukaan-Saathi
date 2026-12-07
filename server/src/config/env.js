import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..', '..');

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_PATH: z.string().trim().min(1).default('./data/dukaan-saathi.db'),
  CORS_ORIGIN: z
    .string()
    .trim()
    .min(1, 'CORS_ORIGIN must not be empty')
    .default('http://localhost:5173,http://localhost:3001'),
  SESSION_SECRET: z.string().min(8).default('dev-dukaan-saathi-session-secret'),
  APP_BASE_URL: z.string().url().default('http://localhost:3001'),

  DEMO_EMAIL: z.string().email().default('demo@dukaansaathi.in'),
  DEMO_PASSWORD: z.string().min(4).default('demo1234'),
  DEMO_USER_NAME: z.string().min(1).default('Demo Shopkeeper'),
  DEMO_STORE_NAME: z.string().min(1).default('Demo Kirana Store'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),

  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().min(1).default('gemini-3.5-flash-lite'),
  GEMINI_TTS_MODEL: z.string().min(1).default('gemini-3.8-flash-lite-tts'),
  TTS_MAX_TEXT_LENGTH: z.coerce.number().int().min(20).max(2000).default(500),
  TTS_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(25000),
  TTS_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
  TTS_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(30),
  LARGE_AMOUNT_THRESHOLD_PAISE: z.coerce.number().int().positive().default(1_000_000),

  WISPR_FLOW_API_KEY: z.string().optional().default(''),
  STT_PROVIDER: z.enum(['auto', 'gemini', 'wispr_flow']).default('auto'),
  GEMINI_STT_MODEL: z.string().min(1).default('gemini-3.5-flash-lite'),
  VOICE_MAX_BYTES: z.coerce.number().int().min(1024).max(26_214_400).default(10_485_760),
  VOICE_MAX_DURATION_SEC: z.coerce.number().int().min(1).max(360).default(120),
  VOICE_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
  VOICE_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),

  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_REDIRECT_URI: z.string().optional().default('http://localhost:3001/api/auth/google/callback'),
  TWILIO_ACCOUNT_SID: z.string().optional().default(''),
  TWILIO_AUTH_TOKEN: z.string().optional().default(''),
  TWILIO_SMS_FROM: z.string().optional().default(''),
  TWILIO_WHATSAPP_FROM: z.string().optional().default(''),
  OTP_EXPIRY_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().positive().default(60),
});

/**
 * Loads and validates runtime configuration from environment variables.
 * Works cleanly when .env is absent and when no API keys are provided.
 */
export function loadConfig(overrides = {}, { skipDotenv = false } = {}) {
  const dotenvPath = path.join(projectRoot, '.env');
  if (!skipDotenv && fs.existsSync(dotenvPath)) {
    dotenv.config({ path: dotenvPath });
  }

  const merged = { ...process.env, ...overrides };
  const parsed = EnvSchema.parse(merged);

  const corsOrigins = parsed.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (corsOrigins.length === 0) {
    throw new Error('CORS_ORIGIN must specify at least one valid origin');
  }

  const resolvedDbPath =
    parsed.DATABASE_PATH === ':memory:'
      ? ':memory:'
      : path.isAbsolute(parsed.DATABASE_PATH)
        ? parsed.DATABASE_PATH
        : path.resolve(projectRoot, parsed.DATABASE_PATH);

  return {
    port: parsed.PORT,
    nodeEnv: parsed.NODE_ENV,
    databasePath: resolvedDbPath,
    corsOrigins,
    migrationsDir: path.join(projectRoot, 'database', 'migrations'),
    clientDistDir: path.join(projectRoot, 'client', 'dist'),
    sessionSecret: parsed.SESSION_SECRET,
    appBaseUrl: parsed.APP_BASE_URL,
    demoEmail: parsed.DEMO_EMAIL.toLowerCase(),
    demoPassword: parsed.DEMO_PASSWORD,
    demoUserName: parsed.DEMO_USER_NAME.trim(),
    demoStoreName: parsed.DEMO_STORE_NAME.trim(),
    bcryptRounds: parsed.BCRYPT_ROUNDS,
    sessionTtlHours: parsed.SESSION_TTL_HOURS,
    authRateLimitWindowMs: parsed.AUTH_RATE_LIMIT_WINDOW_MS,
    authRateLimitMax: parsed.AUTH_RATE_LIMIT_MAX,
    geminiApiKey: parsed.GEMINI_API_KEY.trim(),
    geminiModel: parsed.GEMINI_MODEL.trim(),
    geminiTtsModel: parsed.GEMINI_TTS_MODEL.trim(),
    ttsMaxTextLength: parsed.TTS_MAX_TEXT_LENGTH,
    ttsTimeoutMs: parsed.TTS_TIMEOUT_MS,
    ttsRateLimitWindowMs: parsed.TTS_RATE_LIMIT_WINDOW_MS,
    ttsRateLimitMax: parsed.TTS_RATE_LIMIT_MAX,
    largeAmountThresholdPaise: parsed.LARGE_AMOUNT_THRESHOLD_PAISE,
    wisprFlowApiKey: parsed.WISPR_FLOW_API_KEY.trim(),
    sttProvider: parsed.STT_PROVIDER,
    geminiSttModel: parsed.GEMINI_STT_MODEL.trim(),
    voiceMaxBytes: parsed.VOICE_MAX_BYTES,
    voiceMaxDurationSec: parsed.VOICE_MAX_DURATION_SEC,
    voiceRateLimitWindowMs: parsed.VOICE_RATE_LIMIT_WINDOW_MS,
    voiceRateLimitMax: parsed.VOICE_RATE_LIMIT_MAX,
    googleClientId: parsed.GOOGLE_CLIENT_ID.trim(),
    googleClientSecret: parsed.GOOGLE_CLIENT_SECRET.trim(),
    googleRedirectUri: parsed.GOOGLE_REDIRECT_URI.trim(),
    twilioAccountSid: parsed.TWILIO_ACCOUNT_SID.trim(),
    twilioAuthToken: parsed.TWILIO_AUTH_TOKEN.trim(),
    twilioSmsFrom: parsed.TWILIO_SMS_FROM.trim(),
    twilioWhatsappFrom: parsed.TWILIO_WHATSAPP_FROM.trim(),
    otpExpirySeconds: parsed.OTP_EXPIRY_SECONDS,
    otpResendCooldownSeconds: parsed.OTP_RESEND_COOLDOWN_SECONDS,
  };
}

/**
 * Ensures the parent directory for the SQLite database file exists.
 * Does not create any database schema or business data.
 */
export function ensureDatabaseDirectory(databasePath) {
  if (!databasePath || databasePath === ':memory:') {
    return null;
  }
  const dir = path.dirname(databasePath);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Returns true only when Google OAuth client ID, secret, and redirect URI are all configured.
 */
export function isGoogleOAuthConfigured(config) {
  return Boolean(
    config.googleClientId && config.googleClientSecret && config.googleRedirectUri
  );
}

/**
 * Reports whether external provider integrations are configured without leaking secrets.
 */
export function getIntegrationStatus(config) {
  return {
    gemini: Boolean(config.geminiApiKey),
    wisprFlow: Boolean(config.wisprFlowApiKey),
    googleOAuth: isGoogleOAuthConfigured(config),
  };
}
