import type { EvidenceProcessor, EvidenceProcessorInput } from './types.js';

const MAX_PREVIEW_ROWS = 12;
const MAX_JSON_FLATTEN_CHARS = 120_000;

export interface ParsedCsvResult {
  delimiter: string;
  headers: string[];
  rowCount: number;
  columnCount: number;
  columnTypes: Record<string, string>;
  sampleRows: Array<Record<string, string>>;
}

function detectDelimiter(firstLine: string): string {
  const candidates = [',', ';', '\t'] as const;
  let best = ',';
  let bestCount = 0;
  for (const delim of candidates) {
    const count = firstLine.split(delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

/**
 * Custom RFC-4180 compliant CSV parser handling quoted fields, escaped quotes (""),
 * and embedded newlines inside quoted cells.
 * Time Complexity: O(N) over input characters.
 */
export function parseCsvRecords(input: string, explicitDelimiter?: string): {
  delimiter: string;
  rows: string[][];
} {
  const clean = input.startsWith('\uFEFF') ? input.slice(1) : input;
  const firstLineEnd = clean.indexOf('\n');
  const firstLine = firstLineEnd === -1 ? clean : clean.slice(0, firstLineEnd);
  const delimiter = explicitDelimiter ?? detectDelimiter(firstLine);

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      currentRow.push(field.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      field = '';
    } else if (ch === '\n') {
      currentRow.push(field.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return { delimiter, rows };
}

function inferColumnType(values: string[]): string {
  const nonEmpty = values.filter((v) => v.length > 0);
  if (nonEmpty.length === 0) return 'empty';
  if (nonEmpty.every((v) => /^-?\d+(?:\.\d+)?$/.test(v))) return 'number';
  if (nonEmpty.every((v) => /^(true|false)$/i.test(v))) return 'boolean';
  if (nonEmpty.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v))) return 'date_like';
  return 'string';
}

export function profileCsv(text: string): ParsedCsvResult {
  const { delimiter, rows } = parseCsvRecords(text);
  if (rows.length === 0) {
    return {
      delimiter,
      headers: [],
      rowCount: 0,
      columnCount: 0,
      columnTypes: {},
      sampleRows: [],
    };
  }

  const headers = rows[0]!.map((h, idx) => (h.length > 0 ? h : `column_${idx + 1}`));
  const dataRows = rows.slice(1);
  const columnTypes: Record<string, string> = {};

  for (let col = 0; col < headers.length; col += 1) {
    const colSamples = dataRows.slice(0, 100).map((r) => r[col] ?? '');
    columnTypes[headers[col]!] = inferColumnType(colSamples);
  }

  const sampleRows = dataRows.slice(0, MAX_PREVIEW_ROWS).map((row) => {
    const obj: Record<string, string> = {};
    for (let col = 0; col < headers.length; col += 1) {
      obj[headers[col]!] = row[col] ?? '';
    }
    return obj;
  });

  return {
    delimiter,
    headers,
    rowCount: dataRows.length,
    columnCount: headers.length,
    columnTypes,
    sampleRows,
  };
}

function flattenJsonSearchText(value: unknown, out: string[], depth = 0): void {
  if (depth > 8 || out.join('\n').length >= MAX_JSON_FLATTEN_CHARS) return;
  if (value === null || value === undefined) return;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    out.push(String(value));
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < Math.min(value.length, 500); i += 1) {
      flattenJsonSearchText(value[i], out, depth + 1);
    }
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        out.push(`${k}: ${String(v)}`);
      } else {
        out.push(k);
        flattenJsonSearchText(v, out, depth + 1);
      }
    }
  }
}

export const structuredDataProcessor: EvidenceProcessor = {
  name: 'structured-data',

  supports(input: EvidenceProcessorInput): boolean {
    return (
      input.signature.detectedMime === 'text/csv' ||
      input.signature.detectedMime === 'application/json'
    );
  },

  async process(input: EvidenceProcessorInput) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(input.bytes);

    if (input.signature.detectedMime === 'text/csv') {
      const profile = profileCsv(text);
      return {
        contentType: 'application/vnd.obscura.csv-profile+json',
        status: 'completed',
        extractedText: [
          `Columns (${profile.columnCount}): ${profile.headers.join(', ')}`,
          ...profile.sampleRows.map((row) =>
            profile.headers.map((h) => `${h}=${row[h] ?? ''}`).join(' | '),
          ),
        ].join('\n'),
        metadata: {
          format: 'csv',
          delimiter: profile.delimiter,
          headers: profile.headers,
          rowCount: profile.rowCount,
          columnCount: profile.columnCount,
          columnTypes: profile.columnTypes,
          sampleRows: profile.sampleRows,
        },
        errorMessage: null,
      };
    }

    try {
      const parsed = JSON.parse(text) as unknown;
      const isArray = Array.isArray(parsed);
      const topKeys =
        !isArray && parsed && typeof parsed === 'object'
          ? Object.keys(parsed as Record<string, unknown>).slice(0, 50)
          : isArray && parsed[0] && typeof parsed[0] === 'object' && !Array.isArray(parsed[0])
            ? Object.keys(parsed[0] as Record<string, unknown>).slice(0, 50)
            : [];

      const flatLines: string[] = [];
      flattenJsonSearchText(parsed, flatLines);

      return {
        contentType: 'application/vnd.obscura.json-profile+json',
        status: 'completed',
        extractedText: flatLines.join('\n').slice(0, MAX_JSON_FLATTEN_CHARS),
        metadata: {
          format: 'json',
          rootType: isArray ? 'array' : parsed === null ? 'null' : typeof parsed,
          itemCount: isArray ? parsed.length : topKeys.length,
          topLevelKeys: topKeys,
        },
        errorMessage: null,
      };
    } catch (error) {
      return {
        contentType: 'application/json',
        status: 'failed',
        extractedText: null,
        metadata: { format: 'json', validJson: false },
        errorMessage: error instanceof Error ? `Invalid JSON: ${error.message}` : 'Invalid JSON syntax.',
      };
    }
  },
};
