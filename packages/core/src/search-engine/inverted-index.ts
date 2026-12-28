import { damerauLevenshteinBounded } from './fuzzy.js';
import {
  normalizeText,
  parseSearchQuery,
  tokenizeWithOffsets,
  type ParsedSearchQuery,
} from './tokenizer.js';

export interface SearchDocumentInput<TMeta = Record<string, unknown>> {
  readonly id: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly metadata: TMeta;
}

export interface SearchIndexOptions {
  /** Relative importance weights per field name for BM25F scoring. */
  readonly fieldWeights?: Readonly<Record<string, number>>;
  /** BM25 term-frequency saturation parameter (default 1.5). */
  readonly k1?: number;
  /** BM25 field-length normalization parameter (default 0.75). */
  readonly b?: number;
}

export interface SearchHighlightSpan {
  readonly text: string;
  readonly matched: boolean;
}

export interface SearchMatchHit<TMeta = Record<string, unknown>> {
  readonly id: string;
  readonly score: number;
  readonly matchKind: 'exact' | 'phrase' | 'fuzzy';
  readonly matchedTerms: readonly string[];
  readonly matchedFields: readonly string[];
  readonly bestField: string;
  readonly excerpt: string;
  readonly highlights: readonly SearchHighlightSpan[];
  readonly metadata: TMeta;
}

export interface SearchQueryOptions<TMeta = Record<string, unknown>> {
  readonly fuzzy?: boolean;
  readonly limit?: number;
  readonly snippetLength?: number;
  readonly snippetFields?: readonly string[];
  readonly filter?: (metadata: TMeta, id: string) => boolean;
}

export interface SearchExecutionResult<TMeta = Record<string, unknown>> {
  readonly parsedQuery: ParsedSearchQuery;
  readonly totalHits: number;
  readonly indexedDocuments: number;
  readonly fuzzyHitCount: number;
  readonly phraseMatchCount: number;
  readonly hits: readonly SearchMatchHit<TMeta>[];
}

export interface SearchSuggestionItem {
  readonly term: string;
  readonly documentFrequency: number;
}

interface StoredDocument<TMeta> {
  readonly id: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly fieldLengths: ReadonlyMap<string, number>;
  readonly indexedTerms: ReadonlySet<string>;
  readonly metadata: TMeta;
}

interface DocScoreAccumulator {
  score: number;
  hasLiteralExact: boolean;
  hasPrefix: boolean;
  hasPhrase: boolean;
  hasFuzzy: boolean;
  matchedTerms: Set<string>;
  matchedFields: Map<string, number>;
}

const DEFAULT_FIELD_WEIGHTS: Readonly<Record<string, number>> = {
  title: 3.2,
  name: 3.2,
  aliases: 2.6,
  tags: 2.2,
  location: 1.8,
  source: 1.5,
  filename: 1.8,
  description: 1.4,
  objectives: 1.4,
  notes: 1.2,
  attributes: 1.4,
  extractedText: 1.1,
  content: 1.2,
};

function maxFuzzyDistanceForTerm(term: string): number {
  if (term.length >= 7) return 2;
  if (term.length >= 4) return 1;
  return 0;
}

function buildHighlightedSnippet(
  rawText: string,
  matchedTerms: ReadonlySet<string>,
  phrases: readonly (readonly string[])[],
  maxLength: number,
): { excerpt: string; highlights: SearchHighlightSpan[] } {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { excerpt: '', highlights: [] };
  }

  const tokens = tokenizeWithOffsets(cleaned);
  const matchedRanges: Array<{ start: number; end: number }> = [];

  for (const tok of tokens) {
    if (matchedTerms.has(tok.term)) {
      matchedRanges.push({ start: tok.start, end: tok.end });
    }
  }

  // Also capture exact phrase spans if present
  if (phrases.length > 0) {
    const normCleaned = normalizeText(cleaned);
    for (const phrase of phrases) {
      const joined = phrase.join(' ');
      const idx = normCleaned.indexOf(joined);
      if (idx >= 0) {
        matchedRanges.push({ start: idx, end: Math.min(cleaned.length, idx + joined.length) });
      }
    }
  }

  // Merge overlapping/adjacent ranges
  matchedRanges.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const r of matchedRanges) {
    const prev = merged[merged.length - 1];
    if (prev && r.start <= prev.end) {
      prev.end = Math.max(prev.end, r.end);
    } else {
      merged.push({ start: r.start, end: r.end });
    }
  }

  // Center snippet window around first matched range
  let winStart = 0;
  let winEnd = Math.min(cleaned.length, maxLength);
  if (merged.length > 0 && cleaned.length > maxLength) {
    const first = merged[0]!;
    winStart = Math.max(0, first.start - Math.floor(maxLength * 0.35));
    winEnd = Math.min(cleaned.length, winStart + maxLength);
    if (winEnd - winStart < maxLength) {
      winStart = Math.max(0, winEnd - maxLength);
    }
  }

  const prefixEllipsis = winStart > 0 ? '…' : '';
  const suffixEllipsis = winEnd < cleaned.length ? '…' : '';
  const slice = cleaned.slice(winStart, winEnd);
  const excerpt = `${prefixEllipsis}${slice}${suffixEllipsis}`;

  const highlights: SearchHighlightSpan[] = [];
  if (prefixEllipsis) {
    highlights.push({ text: prefixEllipsis, matched: false });
  }

  let cursor = winStart;
  for (const range of merged) {
    if (range.end <= winStart || range.start >= winEnd) continue;
    const clippedStart = Math.max(winStart, range.start);
    const clippedEnd = Math.min(winEnd, range.end);
    if (clippedStart > cursor) {
      highlights.push({ text: cleaned.slice(cursor, clippedStart), matched: false });
    }
    if (clippedEnd > clippedStart) {
      highlights.push({ text: cleaned.slice(clippedStart, clippedEnd), matched: true });
    }
    cursor = clippedEnd;
  }

  if (cursor < winEnd) {
    highlights.push({ text: cleaned.slice(cursor, winEnd), matched: false });
  }
  if (suffixEllipsis) {
    highlights.push({ text: suffixEllipsis, matched: false });
  }

  return { excerpt, highlights };
}

/**
 * Custom Positional Field-Weighted Inverted Search Index (BM25F + Phrase + Bounded Fuzzy).
 *
 * Architecture:
 * - `postings`: term -> docId -> fieldName -> sorted token positions[]
 * - `vocabByLength`: token length -> Set<term> (accelerates bounded fuzzy candidate generation)
 * - `fieldTotalLength` / `fieldDocCount`: maintained incrementally on every upsert/delete for O(1) avgdl
 *
 * Completely independent of React, Fastify, and Drizzle; runs identically in Node.js or Web Workers.
 */
export class InvertedSearchIndex<TMeta = Record<string, unknown>> {
  private readonly fieldWeights: Readonly<Record<string, number>>;
  private readonly k1: number;
  private readonly b: number;

  private readonly docs = new Map<string, StoredDocument<TMeta>>();
  private readonly postings = new Map<string, Map<string, Map<string, number[]>>>();
  private readonly vocabByLength = new Map<number, Set<string>>();
  private readonly fieldTotalLength = new Map<string, number>();
  private readonly fieldDocCount = new Map<string, number>();

  constructor(options: SearchIndexOptions = {}) {
    this.fieldWeights = { ...DEFAULT_FIELD_WEIGHTS, ...(options.fieldWeights ?? {}) };
    this.k1 = options.k1 ?? 1.5;
    this.b = options.b ?? 0.75;
  }

  get size(): number {
    return this.docs.size;
  }

  get vocabularySize(): number {
    return this.postings.size;
  }

  hasDocument(id: string): boolean {
    return this.docs.has(id);
  }

  clear(): void {
    this.docs.clear();
    this.postings.clear();
    this.vocabByLength.clear();
    this.fieldTotalLength.clear();
    this.fieldDocCount.clear();
  }

  /**
   * Incrementally inserts or updates a single document in O(|tokens(doc)|).
   */
  upsertDocument(input: SearchDocumentInput<TMeta>): void {
    if (this.docs.has(input.id)) {
      this.removeDocument(input.id);
    }

    const fieldLengths = new Map<string, number>();
    const indexedTerms = new Set<string>();

    for (const [fieldName, rawValue] of Object.entries(input.fields)) {
      if (!rawValue) continue;
      const tokens = tokenizeWithOffsets(rawValue);
      if (tokens.length === 0) continue;

      // Count distinct logical positions as field length
      const logicalLength = (tokens[tokens.length - 1]?.position ?? 0) + 1;
      fieldLengths.set(fieldName, logicalLength);
      this.fieldTotalLength.set(
        fieldName,
        (this.fieldTotalLength.get(fieldName) ?? 0) + logicalLength,
      );
      this.fieldDocCount.set(fieldName, (this.fieldDocCount.get(fieldName) ?? 0) + 1);

      for (const tok of tokens) {
        indexedTerms.add(tok.term);
        let termPostings = this.postings.get(tok.term);
        if (!termPostings) {
          termPostings = new Map();
          this.postings.set(tok.term, termPostings);
          let bucket = this.vocabByLength.get(tok.term.length);
          if (!bucket) {
            bucket = new Set();
            this.vocabByLength.set(tok.term.length, bucket);
          }
          bucket.add(tok.term);
        }

        let docFields = termPostings.get(input.id);
        if (!docFields) {
          docFields = new Map();
          termPostings.set(input.id, docFields);
        }

        let positions = docFields.get(fieldName);
        if (!positions) {
          positions = [];
          docFields.set(fieldName, positions);
        }
        // Avoid duplicating same logical position if compound emits identical subtoken
        if (positions[positions.length - 1] !== tok.position) {
          positions.push(tok.position);
        }
      }
    }

    this.docs.set(input.id, {
      id: input.id,
      fields: { ...input.fields },
      fieldLengths,
      indexedTerms,
      metadata: input.metadata,
    });
  }

  /**
   * Incrementally removes a document in O(|uniqueTerms(doc)|).
   */
  removeDocument(id: string): boolean {
    const existing = this.docs.get(id);
    if (!existing) return false;

    for (const [fieldName, len] of existing.fieldLengths) {
      const nextTotal = Math.max(0, (this.fieldTotalLength.get(fieldName) ?? 0) - len);
      const nextCount = Math.max(0, (this.fieldDocCount.get(fieldName) ?? 0) - 1);
      if (nextCount === 0) {
        this.fieldTotalLength.delete(fieldName);
        this.fieldDocCount.delete(fieldName);
      } else {
        this.fieldTotalLength.set(fieldName, nextTotal);
        this.fieldDocCount.set(fieldName, nextCount);
      }
    }

    for (const term of existing.indexedTerms) {
      const termPostings = this.postings.get(term);
      if (!termPostings) continue;
      termPostings.delete(id);
      if (termPostings.size === 0) {
        this.postings.delete(term);
        const bucket = this.vocabByLength.get(term.length);
        if (bucket) {
          bucket.delete(term);
          if (bucket.size === 0) {
            this.vocabByLength.delete(term.length);
          }
        }
      }
    }

    this.docs.delete(id);
    return true;
  }

  /**
   * Returns top indexed vocabulary suggestions matching a prefix (with fuzzy fallback).
   */
  suggest(prefix: string, limit = 8): SearchSuggestionItem[] {
    const norm = normalizeText(prefix).trim();
    if (!norm) return [];

    const prefixMatches: SearchSuggestionItem[] = [];
    for (const [term, docMap] of this.postings) {
      if (term.startsWith(norm) && term.length >= norm.length) {
        prefixMatches.push({ term, documentFrequency: docMap.size });
      }
    }

    prefixMatches.sort((a, b) => {
      if (b.documentFrequency !== a.documentFrequency) {
        return b.documentFrequency - a.documentFrequency;
      }
      return a.term.length - b.term.length || a.term.localeCompare(b.term);
    });

    if (prefixMatches.length >= limit || norm.length < 3) {
      return prefixMatches.slice(0, limit);
    }

    // Fuzzy supplement if prefix hits are sparse
    const seen = new Set(prefixMatches.map((m) => m.term));
    const maxDist = maxFuzzyDistanceForTerm(norm);
    const fuzzyCandidates: Array<SearchSuggestionItem & { dist: number }> = [];

    for (let len = Math.max(2, norm.length - maxDist); len <= norm.length + maxDist; len += 1) {
      const bucket = this.vocabByLength.get(len);
      if (!bucket) continue;
      for (const candidate of bucket) {
        if (seen.has(candidate)) continue;
        const dist = damerauLevenshteinBounded(norm, candidate, maxDist);
        if (dist <= maxDist) {
          fuzzyCandidates.push({
            term: candidate,
            documentFrequency: this.postings.get(candidate)?.size ?? 0,
            dist,
          });
        }
      }
    }

    fuzzyCandidates.sort(
      (a, b) =>
        a.dist - b.dist ||
        b.documentFrequency - a.documentFrequency ||
        a.term.localeCompare(b.term),
    );

    return [
      ...prefixMatches,
      ...fuzzyCandidates.map(({ term, documentFrequency }) => ({ term, documentFrequency })),
    ].slice(0, limit);
  }

  /**
   * Executes a BM25F-ranked search supporting exact terms, quoted phrases,
   * prefix completions, negated terms, and bounded Damerau-Levenshtein fuzzy matching.
   */
  search(
    rawQuery: string,
    options: SearchQueryOptions<TMeta> = {},
  ): SearchExecutionResult<TMeta> {
    const parsedQuery = parseSearchQuery(rawQuery);
    const fuzzyEnabled = options.fuzzy ?? true;
    const limit = options.limit ?? 25;
    const snippetLength = options.snippetLength ?? 190;

    if (parsedQuery.terms.length === 0 && parsedQuery.phrases.length === 0) {
      return {
        parsedQuery,
        totalHits: 0,
        indexedDocuments: this.docs.size,
        fuzzyHitCount: 0,
        phraseMatchCount: 0,
        hits: [],
      };
    }

    const totalDocs = Math.max(1, this.docs.size);
    const accumulators = new Map<string, DocScoreAccumulator>();

    const getOrCreateAcc = (docId: string): DocScoreAccumulator => {
      let acc = accumulators.get(docId);
      if (!acc) {
        acc = {
          score: 0,
          hasLiteralExact: false,
          hasPrefix: false,
          hasPhrase: false,
          hasFuzzy: false,
          matchedTerms: new Set(),
          matchedFields: new Map(),
        };
        accumulators.set(docId, acc);
      }
      return acc;
    };

    const scoreTermAgainstDoc = (
      docId: string,
      fieldPositions: Map<string, number[]>,
      df: number,
      multiplier: number,
      termLabel: string,
      kind: 'exact' | 'prefix' | 'phrase' | 'fuzzy',
    ) => {
      const doc = this.docs.get(docId);
      if (!doc) return;
      if (options.filter && !options.filter(doc.metadata, docId)) return;

      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      let weightedTf = 0;

      const acc = getOrCreateAcc(docId);

      for (const [fieldName, positions] of fieldPositions) {
        const tf = positions.length;
        if (tf === 0) continue;
        const fieldWeight = this.fieldWeights[fieldName] ?? 1.0;
        const docFieldLen = doc.fieldLengths.get(fieldName) ?? 1;
        const fieldDocs = this.fieldDocCount.get(fieldName) ?? 1;
        const avgFieldLen = Math.max(1, (this.fieldTotalLength.get(fieldName) ?? 1) / fieldDocs);
        const normFactor = 1 - this.b + this.b * (docFieldLen / avgFieldLen);
        const fieldContrib = fieldWeight * (tf / normFactor);
        weightedTf += fieldContrib;
        acc.matchedFields.set(
          fieldName,
          (acc.matchedFields.get(fieldName) ?? 0) + fieldContrib * multiplier,
        );
      }

      const bm25 = idf * ((weightedTf * (this.k1 + 1)) / (weightedTf + this.k1)) * multiplier;
      acc.score += bm25;
      acc.matchedTerms.add(termLabel);
      if (kind === 'phrase') acc.hasPhrase = true;
      else if (kind === 'exact') acc.hasLiteralExact = true;
      else if (kind === 'prefix') acc.hasPrefix = true;
      else acc.hasFuzzy = true;
    };

    // 1. Evaluate quoted exact phrases via positional intersection
    const requiredPhraseDocSets: Set<string>[] = [];
    for (const phrase of parsedQuery.phrases) {
      const matchedDocs = this.matchPhrase(phrase, options.filter);
      requiredPhraseDocSets.push(new Set(matchedDocs.keys()));

      const phraseDf = Math.max(1, matchedDocs.size);
      const idf = Math.log(1 + (totalDocs - phraseDf + 0.5) / (phraseDf + 0.5));

      for (const [docId, fieldHitCounts] of matchedDocs) {
        const doc = this.docs.get(docId);
        if (!doc) continue;
        const acc = getOrCreateAcc(docId);
        let weightedTf = 0;
        for (const [fieldName, count] of fieldHitCounts) {
          const w = this.fieldWeights[fieldName] ?? 1.0;
          weightedTf += w * count;
          acc.matchedFields.set(fieldName, (acc.matchedFields.get(fieldName) ?? 0) + w * count * 2);
        }
        // Phrase matches earn a strong 2.2x precision boost over isolated bags of words.
        const phraseScore = idf * ((weightedTf * (this.k1 + 1)) / (weightedTf + this.k1)) * 2.2;
        acc.score += phraseScore;
        acc.hasPhrase = true;
        for (const t of phrase) acc.matchedTerms.add(t);
      }
    }

    // 2. Evaluate individual keywords (exact -> prefix -> bounded fuzzy)
    for (const qTerm of parsedQuery.terms) {
      const exactMatchedDocs = new Set<string>();
      const exactPostings = this.postings.get(qTerm);
      // A word nobody typed must not win just because it is rarer than the one they did type.
      const typedDf = exactPostings?.size ?? 0;

      if (exactPostings) {
        const df = exactPostings.size;
        for (const [docId, fieldPositions] of exactPostings) {
          scoreTermAgainstDoc(docId, fieldPositions, df, 1.0, qTerm, 'exact');
          exactMatchedDocs.add(docId);
        }
      }

      // Prefix match for terms >= 3 chars (e.g., "merid" -> "meridian")
      if (qTerm.length >= 3) {
        for (const [vocabTerm, vocabPostings] of this.postings) {
          if (vocabTerm === qTerm || !vocabTerm.startsWith(qTerm)) continue;
          const df = Math.max(typedDf, vocabPostings.size);
          for (const [docId, fieldPositions] of vocabPostings) {
            if (exactMatchedDocs.has(docId)) continue;
            scoreTermAgainstDoc(docId, fieldPositions, df, 0.82, vocabTerm, 'prefix');
            exactMatchedDocs.add(docId);
          }
        }
      }

      // Bounded Damerau-Levenshtein fuzzy expansion
      if (fuzzyEnabled) {
        const maxDist = maxFuzzyDistanceForTerm(qTerm);
        if (maxDist > 0) {
          const minLen = Math.max(2, qTerm.length - maxDist);
          const maxLen = qTerm.length + maxDist;

          for (let len = minLen; len <= maxLen; len += 1) {
            const bucket = this.vocabByLength.get(len);
            if (!bucket) continue;

            for (const candidate of bucket) {
              if (candidate === qTerm || candidate.startsWith(qTerm)) continue;
              const dist = damerauLevenshteinBounded(qTerm, candidate, maxDist);
              if (dist <= maxDist) {
                const candidatePostings = this.postings.get(candidate);
                if (!candidatePostings) continue;
                const df = Math.max(typedDf, candidatePostings.size);
                const fuzzyMultiplier = dist === 1 ? 0.65 : 0.45;
                for (const [docId, fieldPositions] of candidatePostings) {
                  if (exactMatchedDocs.has(docId)) continue;
                  scoreTermAgainstDoc(
                    docId,
                    fieldPositions,
                    df,
                    fuzzyMultiplier,
                    candidate,
                    'fuzzy',
                  );
                }
              }
            }
          }
        }
      }
    }

    // 3. Enforce required phrases (if query contains quotes, every quoted phrase must match)
    if (requiredPhraseDocSets.length > 0) {
      for (const docId of Array.from(accumulators.keys())) {
        const satisfiesAll = requiredPhraseDocSets.every((set) => set.has(docId));
        if (!satisfiesAll) {
          accumulators.delete(docId);
        }
      }
    }

    // 4. Enforce excluded terms (-word)
    if (parsedQuery.excludedTerms.length > 0) {
      for (const negTerm of parsedQuery.excludedTerms) {
        const negPostings = this.postings.get(negTerm);
        if (!negPostings) continue;
        for (const docId of negPostings.keys()) {
          accumulators.delete(docId);
        }
      }
    }

    // 5. Coverage bonus when multi-term queries match multiple distinct query concepts
    const queryConceptCount = parsedQuery.terms.length + parsedQuery.phrases.length;
    if (queryConceptCount > 1) {
      for (const acc of accumulators.values()) {
        const coverage = Math.min(1, acc.matchedTerms.size / queryConceptCount);
        acc.score *= 0.8 + 0.35 * coverage;
      }
    }

    // 6. Rank descending by score (tie-break deterministically by docId)
    const rankedEntries = Array.from(accumulators.entries()).sort((a, b) => {
      if (Math.abs(b[1].score - a[1].score) > 1e-9) {
        return b[1].score - a[1].score;
      }
      return a[0].localeCompare(b[0]);
    });

    let fuzzyHitCount = 0;
    let phraseMatchCount = 0;
    for (const [, acc] of rankedEntries) {
      if (acc.hasPhrase) phraseMatchCount += 1;
      else if (acc.hasFuzzy && !acc.hasLiteralExact) fuzzyHitCount += 1;
    }

    const hits: SearchMatchHit<TMeta>[] = rankedEntries.slice(0, limit).map(([docId, acc]) => {
      const doc = this.docs.get(docId)!;
      const sortedFields = Array.from(acc.matchedFields.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([field]) => field);

      // Pick best snippet field (preferring matched body fields over bare title if available)
      const snippetFieldOrder = options.snippetFields ?? [
        'extractedText',
        'content',
        'description',
        'notes',
        'objectives',
        'aliases',
        'attributes',
        'location',
        'title',
        'name',
      ];

      let bestField = sortedFields[0] ?? snippetFieldOrder[0] ?? Object.keys(doc.fields)[0] ?? '';
      const matchedBodyField = sortedFields.find(
        (f) => f !== 'title' && f !== 'name' && Boolean(doc.fields[f]?.trim()),
      );
      if (matchedBodyField) {
        bestField = matchedBodyField;
      } else if (!doc.fields[bestField]?.trim()) {
        bestField = snippetFieldOrder.find((f) => Boolean(doc.fields[f]?.trim())) ?? bestField;
      }

      const rawFieldText = doc.fields[bestField] ?? '';
      const { excerpt, highlights } = buildHighlightedSnippet(
        rawFieldText,
        acc.matchedTerms,
        parsedQuery.phrases,
        snippetLength,
      );

      const matchKind: 'exact' | 'phrase' | 'fuzzy' = acc.hasPhrase
        ? 'phrase'
        : acc.hasFuzzy && !acc.hasLiteralExact
          ? 'fuzzy'
          : 'exact';

      return {
        id: docId,
        score: Number(acc.score.toFixed(3)),
        matchKind,
        matchedTerms: Array.from(acc.matchedTerms),
        matchedFields: sortedFields,
        bestField,
        excerpt,
        highlights,
        metadata: doc.metadata,
      };
    });

    return {
      parsedQuery,
      totalHits: rankedEntries.length,
      indexedDocuments: this.docs.size,
      fuzzyHitCount,
      phraseMatchCount,
      hits,
    };
  }

  /**
   * Positional phrase intersection: returns `Map<docId, Map<fieldName, phraseOccurrences>>`
   * where consecutive phrase tokens appear at positions `p, p+1, ..., p+k-1` in the same field.
   */
  private matchPhrase(
    phraseTokens: readonly string[],
    filter?: (metadata: TMeta, id: string) => boolean,
  ): Map<string, Map<string, number>> {
    const result = new Map<string, Map<string, number>>();
    if (phraseTokens.length === 0) return result;

    const firstPostings = this.postings.get(phraseTokens[0]!);
    if (!firstPostings) return result;

    for (const [docId, firstFields] of firstPostings) {
      const doc = this.docs.get(docId);
      if (!doc) continue;
      if (filter && !filter(doc.metadata, docId)) continue;

      const fieldMatches = new Map<string, number>();

      for (const [fieldName, firstPositions] of firstFields) {
        let candidateStarts = firstPositions;

        for (let step = 1; step < phraseTokens.length; step += 1) {
          const nextPostings = this.postings.get(phraseTokens[step]!)?.get(docId)?.get(fieldName);
          if (!nextPostings || nextPostings.length === 0) {
            candidateStarts = [];
            break;
          }
          const nextSet = new Set(nextPostings);
          candidateStarts = candidateStarts.filter((p) => nextSet.has(p + step));
          if (candidateStarts.length === 0) break;
        }

        if (candidateStarts.length > 0) {
          fieldMatches.set(fieldName, candidateStarts.length);
        }
      }

      if (fieldMatches.size > 0) {
        result.set(docId, fieldMatches);
      }
    }

    return result;
  }
}
