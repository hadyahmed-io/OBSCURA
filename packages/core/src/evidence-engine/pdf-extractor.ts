import type { EvidenceProcessor, EvidenceProcessorInput } from './types.js';

const MAX_PDF_TEXT_CHARS = 200_000;

function bytesToLatin1(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const step = 16384;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + step));
    let s = '';
    for (let j = 0; j < slice.length; j += 1) {
      s += String.fromCharCode(slice[j]!);
    }
    chunks.push(s);
  }
  return chunks.join('');
}

function unescapePdfLiteral(raw: string): string {
  const named: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
  // One pass, so the second half of an escaped backslash is never read as a new escape.
  return raw.replace(/\\([0-7]{1,3}|\r?\n|[\s\S])/g, (_all, esc: string) => {
    if (/^[0-7]/.test(esc)) return String.fromCharCode(parseInt(esc, 8) & 0xff);
    if (esc.endsWith('\n')) return '';
    return named[esc] ?? esc;
  });
}

function extractTextOperators(streamText: string): string[] {
  const results: string[] = [];

  // Match BT ... ET text object blocks
  const blockRe = /BT([\s\S]*?)ET/g;
  for (const blockMatch of streamText.matchAll(blockRe)) {
    const body = blockMatch[1] ?? '';

    // Single string Tj operator: (Hello) Tj
    const tjRe = /\(((?:\\.|[^\\)])*)\)\s*Tj/g;
    for (const m of body.matchAll(tjRe)) {
      const val = unescapePdfLiteral(m[1] ?? '').trim();
      if (val) results.push(val);
    }

    // Array TJ operator: [(Hel) -10 (lo)] TJ
    const tjArrRe = /\[([\s\S]*?)\]\s*TJ/g;
    for (const m of body.matchAll(tjArrRe)) {
      const inner = m[1] ?? '';
      const parts: string[] = [];
      for (const strMatch of inner.matchAll(/\(((?:\\.|[^\\)])*)\)/g)) {
        parts.push(unescapePdfLiteral(strMatch[1] ?? ''));
      }
      const joined = parts.join('').trim();
      if (joined) results.push(joined);
    }
  }

  return results;
}

function extractInfoField(rawPdf: string, key: string): string | undefined {
  const re = new RegExp(`\\/${key}\\s*\\(((?:\\\\.|[^\\\\)]){1,500})\\)`);
  const match = rawPdf.match(re);
  if (!match?.[1]) return undefined;
  return unescapePdfLiteral(match[1]).trim() || undefined;
}

export const pdfExtractorProcessor: EvidenceProcessor = {
  name: 'pdf-extractor',

  supports(input: EvidenceProcessorInput): boolean {
    return input.signature.detectedMime === 'application/pdf';
  },

  async process(input: EvidenceProcessorInput) {
    const raw = bytesToLatin1(input.bytes);
    const versionMatch = raw.match(/^%PDF-(\d+\.\d+)/);
    const pdfVersion = versionMatch?.[1] ?? 'unknown';

    const pageMatches = raw.match(/\/Type\s*\/Page\b(?!s)/g);
    const pageCount = pageMatches ? pageMatches.length : 0;
    const isEncrypted = /\/Encrypt\b/.test(raw);

    const info: Record<string, string> = {};
    for (const field of ['Title', 'Author', 'Subject', 'Creator', 'Producer', 'CreationDate', 'ModDate']) {
      const value = extractInfoField(raw, field);
      if (value) info[field] = value;
    }

    const extractedLines: string[] = [];
    let extractedChars = 0;
    let streamsInspected = 0;
    let flateStreamsDecompressed = 0;

    if (!isEncrypted) {
      const streamRe = /<<([\s\S]{0,1500}?)>>\s*stream\r?\n/g;
      for (const match of raw.matchAll(streamRe)) {
        const dict = match[1] ?? '';
        const streamDataStart = (match.index ?? 0) + match[0].length;
        const endIdx = raw.indexOf('endstream', streamDataStart);
        if (endIdx === -1) continue;

        streamsInspected += 1;
        const isFlate = /\/FlateDecode\b/.test(dict);
        let decodedStreamText: string | null = null;

        if (isFlate && input.inflate) {
          try {
            let trimmedEnd = endIdx;
            if (trimmedEnd > streamDataStart && input.bytes[trimmedEnd - 1] === 0x0a) trimmedEnd -= 1;
            if (trimmedEnd > streamDataStart && input.bytes[trimmedEnd - 1] === 0x0d) trimmedEnd -= 1;
            const inflated = input.inflate(input.bytes.subarray(streamDataStart, trimmedEnd));
            decodedStreamText = bytesToLatin1(inflated);
            flateStreamsDecompressed += 1;
          } catch {
            // Skip corrupted or non-text compressed stream cleanly
          }
        } else if (!isFlate) {
          decodedStreamText = raw.slice(streamDataStart, endIdx);
        }

        if (decodedStreamText) {
          const ops = extractTextOperators(decodedStreamText);
          for (const line of ops) {
            extractedLines.push(line);
            extractedChars += line.length + 1;
          }
        }

        if (extractedChars >= MAX_PDF_TEXT_CHARS) break;
      }
    }

    const extractedText =
      extractedLines.length > 0
        ? extractedLines.join('\n').slice(0, MAX_PDF_TEXT_CHARS)
        : null;

    return {
      contentType: 'application/vnd.obscura.pdf-extract+json',
      status: 'completed',
      extractedText,
      metadata: {
        pdfVersion,
        pageCount,
        isEncrypted,
        info,
        streamsInspected,
        flateStreamsDecompressed,
        extractedSegmentCount: extractedLines.length,
        ...(isEncrypted
          ? { note: 'Encrypted PDF: text stream extraction skipped.' }
          : extractedText === null
            ? { note: 'No extractable text operators found (may be scanned imagery or custom font encoding).' }
            : {}),
      },
      errorMessage: null,
    };
  },
};
