/**
 * Utilidades compartidas de escape HTML/XML y saneamiento de nombres de archivo.
 */
export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function escapeXml(value: string, escapeSingleQuote = true): string {
  const escaped = String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  return escapeSingleQuote ? escaped.replace(/'/g, '&#39;') : escaped;
}

export function sanitizeFilename(name: string, fallback = 'document', slugify = true): string {
  if (!slugify) {
    return (
      String(name || '')
        .replace(/[<>:"/\\|?*]+/g, '_')
        .replace(/\s+/g, '_')
        .slice(0, 80) || fallback
    );
  }
  return (
    String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '') || fallback
  );
}
