export function normalizeTagName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function deduplicateTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const trimmed = tag.trim().replace(/\s+/g, ' ');
    const normalized = trimmed.toLowerCase();
    if (trimmed.length > 0 && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(trimmed);
    }
  }
  return result;
}

export function buildExcerpt(text: string, query: string, maxLength = 180): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) {
    return clean;
  }
  const idx = clean.toLowerCase().indexOf(query.trim().toLowerCase());
  if (idx === -1) {
    return `${clean.slice(0, maxLength - 1)}…`;
  }
  const half = Math.floor(maxLength / 2);
  const start = Math.max(0, idx - half);
  const end = Math.min(clean.length, start + maxLength);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

export function computeTotalPages(total: number, pageSize: number): number {
  if (pageSize <= 0) {
    return 0;
  }
  return Math.max(1, Math.ceil(total / pageSize));
}

export function deterministicTagColor(tagName: string): string {
  const palette = [
    '#5B8DEF',
    '#8B7CF6',
    '#3FA87B',
    '#D99B43',
    '#52A8B5',
    '#94A3B8',
  ] as const;
  let hash = 0;
  const normalized = normalizeTagName(tagName);
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length] ?? '#5B8DEF';
}

const ACRONYMS = new Set(['osint', 'pdf', 'csv', 'json', 'sha256', 'url', 'ip', 'dns', 'id']);

/** Turns a stored key such as "web_reference" into "Web reference". */
export function formatCategoryLabel(category: string): string {
  const words = category
    .split('_')
    .filter(Boolean)
    .map((part) => (ACRONYMS.has(part.toLowerCase()) ? part.toUpperCase() : part));
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) {
    return 'No file';
  }
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'] as const;
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[idx]}`;
}

/**
 * Sanitizes an untrusted user-supplied filename for safe display and logging.
 * Note: OBSCURA never uses user-supplied filenames as storage paths on disk.
 */
export function sanitizeFilename(raw: string): string {
  const base = raw
    .replace(/\\/g, '/')
    .split('/')
    .pop() ?? 'evidence.bin';
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  const bounded = cleaned.slice(0, 200);
  return bounded.length > 0 ? bounded : 'evidence.bin';
}

export function formatActionLabel(actionType: string): string {
  const [scope, verb] = actionType.split('.');
  const formattedVerb = (verb ?? actionType).replace(/_/g, ' ');
  const formattedScope = (scope ?? '').replace(/_/g, ' ');
  return `${formattedScope} ${formattedVerb}`.trim();
}
