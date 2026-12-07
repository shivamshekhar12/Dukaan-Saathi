/**
 * Real SMS & WhatsApp delivery provider (Twilio REST API).
 * Returns an honest provider-unavailable status when credentials are not configured,
 * and allows a custom fetch implementation to be injected for testing.
 */

export function getMessagingStatus(config = {}) {
  const sid = (config.twilioAccountSid || '').trim();
  const token = (config.twilioAuthToken || '').trim();
  const smsFrom = (config.twilioSmsFrom || '').trim();
  const whatsappFrom = (config.twilioWhatsappFrom || '').trim();

  const smsConfigured = Boolean(sid && token && smsFrom);
  const whatsappConfigured = Boolean(sid && token && (whatsappFrom || smsFrom));

  return {
    provider: 'twilio',
    smsConfigured,
    whatsappConfigured,
    configured: smsConfigured || whatsappConfigured,
    smsFrom: smsConfigured ? smsFrom : null,
    whatsappFrom: whatsappConfigured ? whatsappFrom || `whatsapp:${smsFrom}` : null,
  };
}

export async function sendMessageViaProvider(
  config = {},
  { to, channel = 'sms', body },
  { fetchImpl = globalThis.fetch } = {}
) {
  const status = getMessagingStatus(config);
  const normalizedChannel = channel === 'whatsapp' ? 'whatsapp' : 'sms';

  if (normalizedChannel === 'sms' && !status.smsConfigured) {
    return {
      ok: false,
      status: 'provider_unavailable',
      error: 'sms_provider_unavailable',
      message: 'SMS provider is not configured. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_SMS_FROM.',
    };
  }

  if (normalizedChannel === 'whatsapp' && !status.whatsappConfigured) {
    return {
      ok: false,
      status: 'provider_unavailable',
      error: 'whatsapp_provider_unavailable',
      message: 'WhatsApp provider is not configured. Add Twilio credentials and TWILIO_WHATSAPP_FROM.',
    };
  }

  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      status: 'provider_unavailable',
      error: 'fetch_unavailable',
      message: 'HTTP client unavailable for messaging delivery.',
    };
  }

  const fromAddress =
    normalizedChannel === 'whatsapp'
      ? status.whatsappFrom.startsWith('whatsapp:')
        ? status.whatsappFrom
        : `whatsapp:${status.whatsappFrom}`
      : status.smsFrom;

  const toAddress =
    normalizedChannel === 'whatsapp' && !String(to).startsWith('whatsapp:')
      ? `whatsapp:${to}`
      : String(to);

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
    config.twilioAccountSid
  )}/Messages.json`;

  const authHeader = Buffer.from(
    `${config.twilioAccountSid}:${config.twilioAuthToken}`,
    'utf8'
  ).toString('base64');

  const form = new URLSearchParams({
    From: fromAddress,
    To: toAddress,
    Body: String(body || ''),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        status: 'failed',
        error: 'provider_delivery_failed',
        message: data?.message || `Messaging provider rejected request (${response.status})`,
      };
    }

    return {
      ok: true,
      status: 'sent',
      providerMessageId: data?.sid || null,
      channel: normalizedChannel,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      error: 'provider_network_error',
      message: err?.name === 'AbortError' ? 'Messaging provider request timed out' : err?.message || 'Unable to reach messaging provider',
    };
  } finally {
    clearTimeout(timer);
  }
}
