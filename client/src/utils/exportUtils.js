export function downloadBlob(filename, contentOrBlob, mimeType = 'application/octet-stream') {
  const blob =
    contentOrBlob instanceof Blob
      ? contentOrBlob
      : new Blob([contentOrBlob], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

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
