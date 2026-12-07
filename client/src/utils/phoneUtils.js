export function sanitizePhoneForTel(phone) {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  const digitsOnly = cleaned.replace(/\D/g, '');
  return digitsOnly.length >= 7 ? cleaned : null;
}

export function buildWhatsAppUrl(phone, text) {
  const digits = String(phone || '').replace(/\D/g, '');
  const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;
  const encoded = encodeURIComponent(text || '');
  return normalizedPhone ? `https://wa.me/${normalizedPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildSmsUrl(phone, text) {
  const clean = sanitizePhoneForTel(phone);
  const encoded = encodeURIComponent(text || '');
  return clean ? `sms:${clean}?&body=${encoded}` : `sms:?&body=${encoded}`;
}

export function buildDefaultReminderText({ customerName, outstandingPaise, formatRupees }) {
  const amtText = formatRupees(Math.max(0, Number(outstandingPaise || 0)));
  return `Namaste ${customerName || 'ji'}, aapka ${amtText} ka payment pending hai. Kripya suvidha anusar payment kar dein. Dhanyavaad.`;
}
