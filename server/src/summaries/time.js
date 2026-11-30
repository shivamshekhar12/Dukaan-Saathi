const IST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Returns the current UTC timestamp in ISO-8601 format.
 */
export function utcNowIso() {
  return new Date().toISOString();
}

/**
 * Converts a UTC ISO timestamp or Date into YYYY-MM-DD in Asia/Kolkata.
 */
export function getIstDateString(input = new Date()) {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid date input');
  }
  return IST_FORMATTER.format(date);
}

/**
 * Computes half-open UTC ISO bounds [startUtcIso, endUtcIso) for a given YYYY-MM-DD in Asia/Kolkata.
 */
export function getIstDayUtcBounds(istDateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(istDateStr)) {
    throw new Error('istDate must be in YYYY-MM-DD format');
  }

  const start = new Date(`${istDateStr}T00:00:00.000+05:30`);
  if (Number.isNaN(start.getTime())) {
    throw new Error('Invalid IST date');
  }

  // Verify no calendar overflow (e.g. 2026-02-31)
  if (getIstDateString(start) !== istDateStr) {
    throw new Error('Non-existent calendar date');
  }

  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    startUtcIso: start.toISOString(),
    endUtcIso: end.toISOString(),
  };
}
