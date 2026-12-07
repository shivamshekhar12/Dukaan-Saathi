import crypto from 'node:crypto';
import { getCustomerBalance } from '../ledger/ledgerService.js';
import { AppError } from '../middleware/errorHandler.js';
import { getMessagingStatus, sendMessageViaProvider } from '../services/messagingProvider.js';

export const DEFAULT_REMINDER_INTERVAL_DAYS = 3;

export function normalizeReminderE164Phone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return `+${digits}`;
  }
  if (raw.startsWith('+') && digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }
  return null;
}

export function getReminderSettings(db, storeId) {
  if (db?.isFirestore) {
    return {
      storeId,
      enabled: false,
      intervalDays: DEFAULT_REMINDER_INTERVAL_DAYS,
      channel: 'sms',
      updatedAt: null,
    };
  }

  const row = db
    .prepare(
      'SELECT store_id, enabled, interval_days, channel, updated_at FROM reminder_settings WHERE store_id = ?'
    )
    .get(storeId);

  if (!row) {
    return {
      storeId,
      enabled: false,
      intervalDays: DEFAULT_REMINDER_INTERVAL_DAYS,
      channel: 'sms',
      updatedAt: null,
    };
  }

  return {
    storeId: row.store_id,
    enabled: row.enabled === 1,
    intervalDays: Number(row.interval_days || DEFAULT_REMINDER_INTERVAL_DAYS),
    channel: row.channel || 'sms',
    updatedAt: row.updated_at,
  };
}

export function updateReminderSettings(
  db,
  storeId,
  { enabled, intervalDays, channel = 'sms' } = {}
) {
  if (db?.isFirestore) {
    throw new AppError(
      503,
      'reminders_sqlite_required',
      'Server reminder persistence requires SQLite'
    );
  }

  const current = getReminderSettings(db, storeId);
  const nextEnabled = enabled !== undefined ? Boolean(enabled) : current.enabled;
  const parsedDays =
    intervalDays !== undefined ? Number(intervalDays) : current.intervalDays;
  if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 90) {
    throw new AppError(
      400,
      'invalid_reminder_interval',
      'Reminder interval must be between 1 and 90 days'
    );
  }
  const nextChannel =
    channel === 'whatsapp' || channel === 'sms' ? channel : current.channel || 'sms';
  const updatedAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO reminder_settings (store_id, enabled, interval_days, channel, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(store_id) DO UPDATE SET
       enabled = excluded.enabled,
       interval_days = excluded.interval_days,
       channel = excluded.channel,
       updated_at = excluded.updated_at`
  ).run(storeId, nextEnabled ? 1 : 0, parsedDays, nextChannel, updatedAt);

  return getReminderSettings(db, storeId);
}

/**
 * Cancels active cycle reminders when customer balance drops to <= 0,
 * and ensures partial payments reflect updated remaining balances on future sends.
 */
export function reconcileCustomerReminders(db, storeId, customerId) {
  if (!db || db?.isFirestore || !customerId) {
    return { cancelled: 0, balancePaise: 0 };
  }
  const bal = getCustomerBalance(db, storeId, customerId);
  if (bal.balancePaise <= 0) {
    const nowIso = new Date().toISOString();
    const res = db
      .prepare(
        `UPDATE reminder_logs
         SET cancelled_at = ?
         WHERE store_id = ? AND customer_id = ? AND cancelled_at IS NULL`
      )
      .run(nowIso, storeId, customerId);
    return { cancelled: Number(res.changes || 0), balancePaise: bal.balancePaise };
  }
  return { cancelled: 0, balancePaise: bal.balancePaise };
}

export function listReminderLogs(db, storeId, { limit = 50 } = {}) {
  if (db?.isFirestore) return [];
  const rows = db
    .prepare(
      `SELECT r.*, c.name AS customer_name, c.phone AS customer_phone
       FROM reminder_logs r
       LEFT JOIN customers c ON c.id = r.customer_id AND c.store_id = r.store_id
       WHERE r.store_id = ?
       ORDER BY r.sent_at DESC
       LIMIT ?`
    )
    .all(storeId, limit);

  return rows.map((row) => ({
    id: row.id,
    storeId: row.store_id,
    customerId: row.customer_id,
    customerName: row.customer_name || 'Customer',
    customerPhone: row.customer_phone || null,
    duePaise: Number(row.due_paise),
    cycleKey: row.cycle_key,
    channel: row.channel,
    status: row.status,
    providerMessageId: row.provider_message_id || null,
    errorMessage: row.error_message || null,
    sentAt: row.sent_at,
    cancelledAt: row.cancelled_at || null,
  }));
}

export function computeCycleKey(intervalDays = DEFAULT_REMINDER_INTERVAL_DAYS, nowMs = Date.now()) {
  const periodMs = Math.max(1, Number(intervalDays || DEFAULT_REMINDER_INTERVAL_DAYS)) * 86400000;
  const bucket = Math.floor(nowMs / periodMs);
  return `period-${intervalDays}d-${bucket}`;
}

export async function runAutoUdhaarReminders(
  db,
  config,
  storeId,
  { sendSms = null, force = false, nowMs = Date.now() } = {}
) {
  if (db?.isFirestore) {
    return {
      ran: false,
      reason: 'sqlite_required',
      sentCount: 0,
      skippedCount: 0,
      failedCount: 0,
      results: [],
    };
  }

  const settings = getReminderSettings(db, storeId);
  if (!settings.enabled && !force) {
    return {
      ran: false,
      reason: 'disabled',
      sentCount: 0,
      skippedCount: 0,
      failedCount: 0,
      results: [],
    };
  }

  const messaging = getMessagingStatus(config);
  const store = db.prepare('SELECT name FROM stores WHERE id = ?').get(storeId);
  const shopName = store?.name || 'Dukaan Saathi';
  const cycleKey = computeCycleKey(settings.intervalDays, nowMs);

  const customers = db
    .prepare(
      `SELECT
        c.id, c.name, c.phone,
        COALESCE(SUM(
          CASE
            WHEN t.type = 'credit' AND t.reverses_id IS NULL THEN t.amount_paise
            WHEN t.type = 'credit' AND t.reverses_id IS NOT NULL THEN -t.amount_paise
            WHEN t.type = 'repayment' AND t.reverses_id IS NULL THEN -t.amount_paise
            WHEN t.type = 'repayment' AND t.reverses_id IS NOT NULL THEN t.amount_paise
            ELSE 0
          END
        ), 0) AS balance_paise
      FROM customers c
      LEFT JOIN transactions t ON t.customer_id = c.id AND t.store_id = c.store_id
      WHERE c.store_id = ? AND c.archived_at IS NULL
      GROUP BY c.id`
    )
    .all(storeId);

  const results = [];
  let sentCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const customer of customers) {
    const duePaise = Number(customer.balance_paise || 0);
    if (duePaise <= 0) {
      reconcileCustomerReminders(db, storeId, customer.id);
      skippedCount += 1;
      continue;
    }

    const existingActive = db
      .prepare(
        `SELECT id, status, due_paise FROM reminder_logs
         WHERE store_id = ? AND customer_id = ? AND cycle_key = ? AND cancelled_at IS NULL`
      )
      .get(storeId, customer.id, cycleKey);

    if (existingActive && existingActive.due_paise === duePaise && existingActive.status === 'sent') {
      skippedCount += 1;
      results.push({
        customerId: customer.id,
        customerName: customer.name,
        status: 'skipped_duplicate',
        duePaise,
      });
      continue;
    }

    if (!customer.phone || !String(customer.phone).trim()) {
      skippedCount += 1;
      results.push({
        customerId: customer.id,
        customerName: customer.name,
        status: 'skipped_no_phone',
        duePaise,
      });
      continue;
    }

    const e164Phone = normalizeReminderE164Phone(customer.phone);
    if (!e164Phone) {
      skippedCount += 1;
      results.push({
        customerId: customer.id,
        customerName: customer.name,
        status: 'skipped_invalid_phone',
        duePaise,
      });
      continue;
    }

    if (!sendSms && !messaging.configured) {
      failedCount += 1;
      results.push({
        customerId: customer.id,
        customerName: customer.name,
        status: 'provider_unavailable',
        duePaise,
        error: 'Messaging provider (Twilio SMS/WhatsApp) is not configured.',
      });
      continue;
    }

    const rupeesText = (duePaise / 100).toFixed(2).replace(/\.00$/, '');
    const messageBody = `Namaste ${customer.name} ji, ${shopName} se yaad dilana hai ki aapka ₹${rupeesText} udhaar baaki hai. Kripya jaldi jama karein. Dhanyavaad!`;

    const delivery = sendSms
      ? await sendSms({
          to: e164Phone,
          channel: settings.channel,
          body: messageBody,
        })
      : await sendMessageViaProvider(config, {
          to: e164Phone,
          channel: settings.channel,
          body: messageBody,
        });

    const sentAt = new Date(nowMs).toISOString();
    const logStatus = delivery?.ok
      ? 'sent'
      : delivery?.status === 'provider_unavailable'
      ? 'provider_unavailable'
      : 'failed';

    if (existingActive) {
      db.prepare(
        `UPDATE reminder_logs
         SET due_paise = ?, status = ?, provider_message_id = ?, error_message = ?, sent_at = ?
         WHERE id = ?`
      ).run(
        duePaise,
        logStatus,
        delivery?.providerMessageId || null,
        delivery?.message || null,
        sentAt,
        existingActive.id
      );
    } else {
      db.prepare(
        `INSERT INTO reminder_logs (
          id, store_id, customer_id, due_paise, cycle_key, channel, status, provider_message_id, error_message, sent_at, cancelled_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      ).run(
        crypto.randomUUID(),
        storeId,
        customer.id,
        duePaise,
        cycleKey,
        settings.channel,
        logStatus,
        delivery?.providerMessageId || null,
        delivery?.message || null,
        sentAt
      );
    }

    if (delivery?.ok) {
      sentCount += 1;
    } else {
      failedCount += 1;
    }

    results.push({
      customerId: customer.id,
      customerName: customer.name,
      status: logStatus,
      duePaise,
      error: delivery?.message || null,
    });
  }

  return {
    ran: true,
    cycleKey,
    providerConfigured: Boolean(sendSms || messaging.configured),
    sentCount,
    skippedCount,
    failedCount,
    results,
  };
}
