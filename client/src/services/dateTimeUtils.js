export const IST_TIMEZONE = 'Asia/Kolkata';

const istDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const istTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const istShortDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const istLongDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const istPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatIsoToIstDate(isoOrDate) {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return String(isoOrDate || '').slice(0, 10);
  return istDateFormatter.format(d);
}

export function getTodayIstDate() {
  return formatIsoToIstDate(new Date());
}

export function formatIstTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return istTimeFormatter.format(d);
}

export function formatIstShortDate(iso) {
  if (!iso) return 'No activity yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return istShortDateFormatter.format(d);
}

export function formatIstDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${istShortDateFormatter.format(d)} · ${istTimeFormatter.format(d)}`;
}

export function formatIstDateSeparator(dateKey) {
  const todayKey = getTodayIstDate();
  const yesterdayKey = formatIsoToIstDate(new Date(Date.now() - 86400000));
  if (dateKey === todayKey) return 'Today';
  if (dateKey === yesterdayKey) return 'Yesterday';

  const d = new Date(`${dateKey}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return dateKey;
  return istLongDateFormatter.format(d);
}

export function toIstDateTimeLocalInput(iso) {
  const d = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const parts = Object.fromEntries(istPartsFormatter.formatToParts(safe).map((p) => [p.type, p.value]));
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}`;
}

export function fromIstDateTimeLocalInput(localVal) {
  const clean = String(localVal || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(clean)) {
    return new Date().toISOString();
  }
  const withSec = clean.length === 16 ? `${clean}:00` : clean;
  const parsed = new Date(`${withSec}+05:30`);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

/**
 * Resolves a YYYY-MM-DD date picker value to an ISO UTC timestamp:
 * - Preserves original instant when preserveIso matches the selected IST date.
 * - For today (IST), uses the exact current instant so message times match real time.
 * - For past/custom dates, uses 12:00 PM IST (+05:30) so IST calendar date never shifts across midnight.
 */
export function buildOccurredAtFromDateInput(dateInput, preserveIso = null) {
  if (!dateInput) return preserveIso || new Date().toISOString();
  if (preserveIso && formatIsoToIstDate(preserveIso) === dateInput) {
    return preserveIso;
  }
  if (dateInput === getTodayIstDate()) return new Date().toISOString();
  return new Date(`${dateInput}T12:00:00+05:30`).toISOString();
}

export function compareOccurredAtDesc(a, b) {
  const ta = new Date(a?.occurredAt || a?.occurred_at || a?.createdAt || 0).getTime();
  const tb = new Date(b?.occurredAt || b?.occurred_at || b?.createdAt || 0).getTime();
  const diff = (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  if (diff !== 0) return diff;
  const ca = new Date(a?.createdAt || a?.created_at || 0).getTime();
  const cb = new Date(b?.createdAt || b?.created_at || 0).getTime();
  return (Number.isFinite(cb) ? cb : 0) - (Number.isFinite(ca) ? ca : 0);
}
