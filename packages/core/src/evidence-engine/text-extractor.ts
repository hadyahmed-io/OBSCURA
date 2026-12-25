import type { EvidenceProcessor, EvidenceProcessorInput } from './types.js';

const MAX_EXTRACTED_CHARS = 250_000;
const MAX_INDICATORS_PER_KIND = 40;

const EMAIL_RE = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]{4,300}/gi;
const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
const ISO_DATE_RE = /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g;

function extractUniqueMatches(text: string, regex: RegExp): string[] {
  const seen = new Set<string>();
  const matches: string[] = [];
  for (const match of text.matchAll(regex)) {
    const val = match[0];
    if (!seen.has(val)) {
      seen.add(val);
      matches.push(val);
      if (matches.length >= MAX_INDICATORS_PER_KIND) break;
    }
  }
  return matches;
}

function parseEmailHeaders(text: string): Record<string, string> | null {
  const sepIdx = text.search(/\r?\n\r?\n/);
  const headerBlock = sepIdx === -1 ? text.slice(0, 4096) : text.slice(0, Math.min(sepIdx, 8192));
  const lines = headerBlock.split(/\r?\n/);
  const headers: Record<string, string> = {};
  let lastKey: string | null = null;

  for (const line of lines) {
    if (/^[ \t]+/.test(line) && lastKey) {
      headers[lastKey] = `${headers[lastKey]} ${line.trim()}`.trim();
      continue;
    }
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (['from', 'to', 'cc', 'subject', 'date', 'message-id', 'reply-to'].includes(key)) {
      headers[key] = value;
      lastKey = key;
    } else {
      lastKey = null;
    }
  }

  return Object.keys(headers).length >= 2 ? headers : null;
}

export const textExtractorProcessor: EvidenceProcessor = {
  name: 'text-extractor',

  supports(input: EvidenceProcessorInput): boolean {
    return input.signature.isTextLike;
  },

  async process(input: EvidenceProcessorInput) {
    const raw = new TextDecoder('utf-8', { fatal: false }).decode(input.bytes);
    const cleaned = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
    const truncated = cleaned.length > MAX_EXTRACTED_CHARS;
    const extractedText = truncated ? cleaned.slice(0, MAX_EXTRACTED_CHARS) : cleaned;

    const lines = cleaned.length === 0 ? 0 : cleaned.split(/\r?\n/).length;
    const words = cleaned.trim().length === 0 ? 0 : cleaned.trim().split(/\s+/).length;

    const emailHeaders =
      input.signature.detectedMime === 'message/rfc822' ? parseEmailHeaders(cleaned) : null;

    const observableIndicators = {
      emails: extractUniqueMatches(extractedText, EMAIL_RE),
      urls: extractUniqueMatches(extractedText, URL_RE),
      ipv4Addresses: extractUniqueMatches(extractedText, IPV4_RE),
      isoDates: extractUniqueMatches(extractedText, ISO_DATE_RE),
      note: 'Automatically extracted string patterns from raw text; requires analyst verification.',
    };

    return {
      contentType: input.signature.detectedMime,
      status: 'completed',
      extractedText,
      metadata: {
        characterCount: cleaned.length,
        wordCount: words,
        lineCount: lines,
        truncated,
        ...(emailHeaders ? { emailHeaders } : {}),
        observableIndicators,
      },
      errorMessage: null,
    };
  },
};
