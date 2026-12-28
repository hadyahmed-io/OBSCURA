/**
 * Builds a Content-Disposition value. Header text is limited to ASCII, so a name in any other
 * script travels in the RFC 5987 `filename*` form, with a plain fallback beside it.
 */
export function attachmentDisposition(filename: string, inline = false): string {
  const fallback = filename.replace(/["\\]/g, '').replace(/[^\x20-\x7e]/g, '_');
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
