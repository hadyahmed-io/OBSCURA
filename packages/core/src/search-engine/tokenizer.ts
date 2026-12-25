export interface TokenOccurrence {
  readonly term: string;
  readonly position: number;
  readonly start: number;
  readonly end: number;
}

export interface ParsedSearchQuery {
  readonly raw: string;
  readonly normalized: string;
  readonly phrases: readonly (readonly string[])[];
  readonly terms: readonly string[];
  readonly excludedTerms: readonly string[];
}

export const DEFAULT_STOP_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'that',
  'the',
  'to',
  'was',
  'were',
  'with',
]);

/**
 * Strips Unicode combining diacritics and folds to lowercase ASCII-compatible text.
 */
export function normalizeText(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const TOKEN_REGEX = /[\p{L}\p{N}]+(?:[_-][\p{L}\p{N}]+)*/gu;

/**
 * Tokenizes text into normalized terms with exact character offsets and sequential positions.
 * Preserves hyphenated/underscored identifiers (e.g., "berth-4", "imo_9482") AND also emits
 * constituent sub-tokens at the same logical position when compounds contain separators so
 * both exact identifier search and part-word search succeed.
 */
export function tokenizeWithOffsets(
  input: string,
  options: { stripStopWords?: boolean } = {},
): TokenOccurrence[] {
  if (!input) return [];
  const occurrences: TokenOccurrence[] = [];
  let pos = 0;

  // Match on original string so character offsets map 1:1 back to raw text for highlighting.
  const regex = new RegExp(TOKEN_REGEX.source, 'gu');
  let match: RegExpExecArray | null;
  while ((match = regex.exec(input)) !== null) {
    const rawToken = match[0];
    const start = match.index;
    const end = start + rawToken.length;
    const normalized = normalizeText(rawToken);
    if (!normalized) continue;

    if (options.stripStopWords && DEFAULT_STOP_WORDS.has(normalized)) {
      pos += 1;
      continue;
    }

    occurrences.push({ term: normalized, position: pos, start, end });

    // If compound identifier (contains - or _), also index sub-parts at the same position
    // so searching "meridian" matches "mv-meridian" and phrase adjacency stays intact.
    if (normalized.includes('-') || normalized.includes('_')) {
      const parts = normalized.split(/[-_]+/).filter(Boolean);
      if (parts.length > 1) {
        let localOffset = 0;
        for (const part of parts) {
          if (options.stripStopWords && DEFAULT_STOP_WORDS.has(part)) continue;
          const idx = normalizeText(rawToken).indexOf(part, localOffset);
          const partStart = idx >= 0 ? start + idx : start;
          const partEnd = Math.min(end, partStart + part.length);
          localOffset = idx >= 0 ? idx + part.length : localOffset;
          occurrences.push({
            term: part,
            position: pos,
            start: partStart,
            end: partEnd,
          });
        }
      }
    }

    pos += 1;
  }

  return occurrences;
}

export function tokenizeSimple(input: string, stripStopWords = false): string[] {
  return tokenizeWithOffsets(input, { stripStopWords }).map((t) => t.term);
}

/**
 * Parses an investigator query supporting:
 * - Quoted exact phrases: `"berth 4 terminal"`
 * - Excluded terms: `-archived`
 * - Plain keywords: `viktor manifest`
 */
export function parseSearchQuery(rawQuery: string): ParsedSearchQuery {
  const trimmed = rawQuery.trim();
  const phrases: string[][] = [];
  const terms: string[] = [];
  const excludedTerms: string[] = [];

  // Extract quoted phrases first
  const withoutPhrases = trimmed.replace(/"([^"]+)"/g, (_match, inner: string) => {
    const phraseTokens = tokenizeWithOffsets(inner)
      .filter((tok, idx, arr) => idx === 0 || tok.position !== arr[idx - 1]!.position)
      .map((tok) => tok.term);
    if (phraseTokens.length >= 2) {
      phrases.push(phraseTokens);
    } else if (phraseTokens.length === 1) {
      terms.push(phraseTokens[0]!);
    }
    return ' ';
  });

  // Extract negated terms (-word) and regular keywords
  const parts = withoutPhrases.split(/\s+/).filter(Boolean);
  for (const part of parts) {
    if (part.startsWith('-') && part.length > 1) {
      const negTokens = tokenizeSimple(part.slice(1));
      for (const tok of negTokens) {
        if (!excludedTerms.includes(tok)) excludedTerms.push(tok);
      }
      continue;
    }

    const partTokens = tokenizeWithOffsets(part)
      .filter((tok, idx, arr) => idx === 0 || tok.position !== arr[idx - 1]!.position)
      .map((tok) => tok.term);
    for (const tok of partTokens) {
      if (!terms.includes(tok)) terms.push(tok);
    }
  }

  return {
    raw: rawQuery,
    normalized: normalizeText(trimmed).replace(/\s+/g, ' ').trim(),
    phrases,
    terms,
    excludedTerms,
  };
}
