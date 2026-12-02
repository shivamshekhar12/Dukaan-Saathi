export function escapeCsvCell(val) {
  let str = String(val ?? '');
  if (/^[\s]*[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export function escapeExcelHtmlCell(val) {
  let str = String(val ?? '');
  if (/^[\s]*[=+\-@\t\r]/.test(str)) str = `'${str}`;
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
