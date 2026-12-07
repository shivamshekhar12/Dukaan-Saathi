import crypto from 'node:crypto';
import { withTransaction } from '../database/db.js';
import {
  createSession,
  getUserStoreMembership,
  provisionEmptyStoreUser,
} from './authService.js';
import { AppError } from '../middleware/errorHandler.js';
import { getMessagingStatus, sendMessageViaProvider } from '../services/messagingProvider.js';

const MAX_OTP_VERIFY_ATTEMPTS = 5;
const MAX_OTP_REQUESTS_PER_HOUR = 5;
const EPHEMERAL_OTP_SECRET = crypto.randomBytes(32).toString('hex');

export function normalizeIndianPhone(input) {
  if (!input || typeof input !== 'string') {
    throw new AppError(400, 'invalid_phone', 'Enter a valid 10-digit Indian mobile number (+91)');
  }
  const digits = input.replace(/[^\d]/g, '');
  let tenDigits = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    tenDigits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    tenDigits = digits.slice(1);
  }
  if (!/^[6-9]\d{9}$/.test(tenDigits)) {
    throw new AppError(
      400,
      'invalid_phone',
      'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9'
    );
  }
  return `+91${tenDigits}`;
}

function hashOtpCode(phone, otpCode, secret = '') {
  return crypto
    .createHmac('sha256', String(secret || EPHEMERAL_OTP_SECRET))
    .update(`${phone}:${otpCode}`)
    .digest('hex');
}

function constantTimeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export async function requestPhoneOtp(
  db,
  config,
  { phone },
  { sendSms = null, otpGenerator = null } = {}
) {
  const normalizedPhone = normalizeIndianPhone(phone);
  const messaging = getMessagingStatus(config);

  if (!sendSms && !messaging.smsConfigured) {
    throw new AppError(
      503,
      'otp_provider_unavailable',
      'Phone OTP SMS service is not configured yet. Configure Twilio SMS credentials or use Email/Google login.'
    );
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cooldownSec = Number(config.otpResendCooldownSeconds) || 60;
  const expirySec = Number(config.otpExpirySeconds) || 300;

  if (!db?.isFirestore) {
    // Prune stale OTPs older than 24 hours to prevent unbounded DB growth
    const pruneBeforeIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    db.prepare('DELETE FROM phone_otps WHERE expires_at < ?').run(pruneBeforeIso);

    const latest = db
      .prepare(
        'SELECT id, last_sent_at FROM phone_otps WHERE phone = ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(normalizedPhone);

    if (latest) {
      const elapsedSec = Math.floor((nowMs - Date.parse(latest.last_sent_at)) / 1000);
      if (Number.isFinite(elapsedSec) && elapsedSec < cooldownSec) {
        const retryAfterSec = Math.max(1, cooldownSec - elapsedSec);
        throw new AppError(
          429,
          'otp_cooldown_active',
          `Please wait ${retryAfterSec}s before requesting another OTP.`,
          { retryAfterSec }
        );
      }
    }

    // Per-phone hourly SMS pumping limit
    const hourAgoIso = new Date(nowMs - 60 * 60 * 1000).toISOString();
    const hourRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM phone_otps WHERE phone = ? AND created_at >= ?')
      .get(normalizedPhone, hourAgoIso);
    if (Number(hourRow?.cnt || 0) >= MAX_OTP_REQUESTS_PER_HOUR) {
      throw new AppError(
        429,
        'otp_hourly_limit_exceeded',
        'Too many OTP requests for this number. Please try again after 1 hour.'
      );
    }

    // Invalidate previous active OTPs for this number so only the newest code works
    db.prepare('UPDATE phone_otps SET consumed_at = ? WHERE phone = ? AND consumed_at IS NULL').run(
      nowIso,
      normalizedPhone
    );
  }

  const rawCode =
    typeof otpGenerator === 'function'
      ? String(otpGenerator())
      : String(crypto.randomInt(100000, 1000000));
  const otpHash = hashOtpCode(normalizedPhone, rawCode, config.sessionSecret);
  const expiresAt = new Date(nowMs + expirySec * 1000).toISOString();
  const otpId = crypto.randomUUID();

  if (!db?.isFirestore) {
    db.prepare(
      `INSERT INTO phone_otps (id, phone, otp_hash, expires_at, consumed_at, attempts, last_sent_at, created_at)
       VALUES (?, ?, ?, ?, NULL, 0, ?, ?)`
    ).run(otpId, normalizedPhone, otpHash, expiresAt, nowIso, nowIso);
  }

  const delivery = sendSms
    ? await sendSms({
        to: normalizedPhone,
        channel: 'sms',
        body: `Your Dukaan Saathi login OTP is ${rawCode}. Valid for ${Math.ceil(expirySec / 60)} minutes. Do not share with anyone.`,
      })
    : await sendMessageViaProvider(config, {
        to: normalizedPhone,
        channel: 'sms',
        body: `Your Dukaan Saathi login OTP is ${rawCode}. Valid for ${Math.ceil(expirySec / 60)} minutes. Do not share with anyone.`,
      });

  if (!delivery?.ok) {
    if (!db?.isFirestore) {
      db.prepare('DELETE FROM phone_otps WHERE id = ?').run(otpId);
    }
    throw new AppError(
      delivery?.status === 'provider_unavailable' ? 503 : 502,
      delivery?.error || 'otp_delivery_failed',
      delivery?.message || 'Could not send OTP SMS'
    );
  }

  return {
    sent: true,
    phone: normalizedPhone,
    expiresInSeconds: expirySec,
    cooldownSeconds: cooldownSec,
    provider: 'twilio',
  };
}

export async function verifyPhoneOtp(db, config, { phone, otp, name = '', shopName = '' }) {
  const normalizedPhone = normalizeIndianPhone(phone);
  const code = String(otp || '').trim();
  if (!/^\d{6}$/.test(code)) {
    throw new AppError(400, 'invalid_otp_format', 'Enter the 6-digit OTP');
  }

  if (db?.isFirestore) {
    throw new AppError(
      503,
      'otp_storage_unavailable',
      'Phone OTP verification requires SQLite backend mode.'
    );
  }

  const nowIso = new Date().toISOString();

  const authOutcome = withTransaction(db, () => {
    const record = db
      .prepare(
        `SELECT id, otp_hash, expires_at, consumed_at, attempts
         FROM phone_otps
         WHERE phone = ? AND consumed_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(normalizedPhone);

    if (!record) {
      throw new AppError(400, 'otp_not_found', 'No active OTP found. Request a new OTP.');
    }

    if (record.attempts >= MAX_OTP_VERIFY_ATTEMPTS) {
      throw new AppError(429, 'otp_attempts_exceeded', 'Too many wrong attempts. Request a new OTP.');
    }

    if (record.expires_at <= nowIso) {
      db.prepare('UPDATE phone_otps SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL').run(
        nowIso,
        record.id
      );
      return {
        ok: false,
        error: new AppError(400, 'otp_expired', 'OTP has expired. Request a new OTP.'),
      };
    }

    const expectedHash = hashOtpCode(normalizedPhone, code, config.sessionSecret);
    if (!constantTimeHexEqual(record.otp_hash, expectedHash)) {
      db.prepare('UPDATE phone_otps SET attempts = attempts + 1 WHERE id = ?').run(record.id);
      const remaining = Math.max(0, MAX_OTP_VERIFY_ATTEMPTS - (record.attempts + 1));
      return {
        ok: false,
        error: new AppError(
          401,
          'invalid_otp',
          remaining > 0 ? `Incorrect OTP. ${remaining} attempts left.` : 'Incorrect OTP. Request a new OTP.'
        ),
      };
    }

    // Atomic single-use consumption prevents concurrent replay races
    const consumeRes = db
      .prepare('UPDATE phone_otps SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL')
      .run(nowIso, record.id);
    if (Number(consumeRes.changes || 0) !== 1) {
      throw new AppError(400, 'otp_already_used', 'OTP has already been used. Request a new OTP.');
    }

    let user = db
      .prepare('SELECT id, name, email, phone, created_at FROM users WHERE phone = ?')
      .get(normalizedPhone);

    let isNewUser = false;
    if (!user) {
      isNewUser = true;
      const digitsOnly = normalizedPhone.replace(/[^\d]/g, '');
      const displayName = name?.trim() || `Shopkeeper ${digitsOnly.slice(-4)}`;
      const resolvedStoreName = shopName?.trim() || `${displayName}'s Store`;
      const syntheticEmail = `phone-${digitsOnly}@phone.dukaansaathi.local`;

      user = provisionEmptyStoreUser(db, {
        name: displayName,
        email: syntheticEmail,
        storeName: resolvedStoreName,
      });
      db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(normalizedPhone, user.id);
      user = { ...user, phone: normalizedPhone };
    }

    const store = getUserStoreMembership(db, user.id);
    if (!store) {
      throw new AppError(403, 'no_store_membership', 'User does not belong to an active store');
    }

    const session = createSession(db, user.id, config.sessionTtlHours);
    return { ok: true, isNewUser, user, store, session };
  });

  if (!authOutcome.ok) {
    throw authOutcome.error;
  }

  const { isNewUser, user, store, session } = authOutcome;
  return {
    isNewUser,
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone || normalizedPhone,
      createdAt: user.created_at,
    },
    store,
  };
}
