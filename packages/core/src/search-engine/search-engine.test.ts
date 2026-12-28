import { describe, expect, it } from 'vitest';
import {
  damerauLevenshteinBounded,
  InvertedSearchIndex,
  jaroWinklerSimilarity,
  parseSearchQuery,
  tokenizeWithOffsets,
} from './index.js';

interface TestDocMeta {
  recordType: 'evidence' | 'entity' | 'event' | 'note';
  investigationId: string;
  entityType?: string;
}

describe('@obscura/core search-engine', () => {
  it('normalizes diacritics, preserves compound identifiers, and parses phrases and exclusions', () => {
    const tokens = tokenizeWithOffsets('Zürich Port-Manifest_2026 verified');
    const terms = tokens.map((t) => t.term);
    expect(terms).toContain('zurich');
    expect(terms).toContain('port-manifest_2026');
    expect(terms).toContain('port');
    expect(terms).toContain('manifest');
    expect(terms).toContain('2026');

    const parsed = parseSearchQuery('"berth 4 terminal" viktor -archived');
    expect(parsed.phrases).toEqual([['berth', '4', 'terminal']]);
    expect(parsed.terms).toEqual(['viktor']);
    expect(parsed.excludedTerms).toEqual(['archived']);
  });

  it('computes bounded Damerau-Levenshtein with adjacent transpositions and Jaro-Winkler similarity', () => {
    expect(damerauLevenshteinBounded('viktor', 'vikotr', 1)).toBe(1);
    expect(damerauLevenshteinBounded('meridian', 'meridan', 1)).toBe(1);
    expect(damerauLevenshteinBounded('meridian', 'completelydifferent', 2)).toBe(3);
    expect(jaroWinklerSimilarity('Viktor Kroll', 'Viktor Kröll')).toBeGreaterThan(0.9);
  });

  it('puts the word that was typed above a rarer word that only starts the same', () => {
    const idx = new InvertedSearchIndex<TestDocMeta>();
    const add = (id: string, title: string) =>
      idx.upsertDocument({
        id,
        fields: { title },
        metadata: { recordType: 'entity', investigationId: 'inv-1' },
      });
    add('near-miss', 'Henrik Lindholme');
    for (let i = 0; i < 5; i += 1) add(`exact-${i}`, 'Henrik Lindholm');
    for (let i = 0; i < 10; i += 1) add(`other-${i}`, 'Berth ledger');
    expect(idx.search('lindholm').hits.at(-1)?.id).toBe('near-miss');
  });

  it('ranks title matches higher than body matches via BM25F and produces safe highlight spans', () => {
    const idx = new InvertedSearchIndex<TestDocMeta>();
    idx.upsertDocument({
      id: 'doc-body',
      fields: {
        title: 'Weekly Port Ledger',
        extractedText:
          'Container manifests processed normally. One minor reference to Meridian arrived late in the appendix.',
      },
      metadata: { recordType: 'evidence', investigationId: 'inv-1' },
    });
    idx.upsertDocument({
      id: 'doc-title',
      fields: {
        title: 'MV Meridian Customs Declaration',
        extractedText: 'Cargo manifest verified at Berth 4 Terminal.',
      },
      metadata: { recordType: 'evidence', investigationId: 'inv-1' },
    });

    const result = idx.search('meridian');
    expect(result.totalHits).toBe(2);
    expect(result.hits[0]?.id).toBe('doc-title');
    expect(result.hits[0]!.score).toBeGreaterThan(result.hits[1]!.score);
    expect(result.hits[1]?.highlights.some((h) => h.matched && h.text.toLowerCase() === 'meridian')).toBe(
      true,
    );
  });

  it('enforces exact positional phrase matching and excludes negated terms', () => {
    const idx = new InvertedSearchIndex<TestDocMeta>();
    idx.upsertDocument({
      id: 'exact-phrase',
      fields: {
        title: 'Dock Log',
        content: 'Vessel arrived at Berth 4 Terminal before inspection.',
      },
      metadata: { recordType: 'note', investigationId: 'inv-1' },
    });
    idx.upsertDocument({
      id: 'scattered-words',
      fields: {
        title: 'Dock Log',
        content: 'Terminal inspection occurred near Berth number 4.',
      },
      metadata: { recordType: 'note', investigationId: 'inv-1' },
    });
    idx.upsertDocument({
      id: 'excluded-doc',
      fields: {
        title: 'Archived Draft',
        content: 'Berth 4 Terminal old draft copy.',
      },
      metadata: { recordType: 'note', investigationId: 'inv-1' },
    });

    const res = idx.search('"berth 4 terminal" -draft');
    expect(res.totalHits).toBe(1);
    expect(res.hits[0]?.id).toBe('exact-phrase');
    expect(res.hits[0]?.matchKind).toBe('phrase');
    expect(res.phraseMatchCount).toBe(1);
  });

  it('supports bounded fuzzy typo recovery and toggles cleanly when fuzzy is disabled', () => {
    const idx = new InvertedSearchIndex<TestDocMeta>();
    idx.upsertDocument({
      id: 'ent-viktor',
      fields: {
        name: 'Viktor Kroll',
        aliases: 'V. Kroll, Meridian Director',
      },
      metadata: { recordType: 'entity', investigationId: 'inv-1', entityType: 'person' },
    });

    const fuzzyRes = idx.search('vikotr krol', { fuzzy: true });
    expect(fuzzyRes.totalHits).toBe(1);
    expect(fuzzyRes.hits[0]?.id).toBe('ent-viktor');
    expect(fuzzyRes.hits[0]?.matchKind).toBe('fuzzy');
    expect(fuzzyRes.fuzzyHitCount).toBe(1);

    const exactOnlyRes = idx.search('vikotr', { fuzzy: false });
    expect(exactOnlyRes.totalHits).toBe(0);
  });

  it('updates postings, document frequencies, and suggestions incrementally on upsert and delete', () => {
    const idx = new InvertedSearchIndex<TestDocMeta>();
    idx.upsertDocument({
      id: 'd1',
      fields: { title: 'Transponder Spoofing Incident' },
      metadata: { recordType: 'event', investigationId: 'inv-1' },
    });
    idx.upsertDocument({
      id: 'd2',
      fields: { title: 'Transponder Telemetry Export' },
      metadata: { recordType: 'evidence', investigationId: 'inv-1' },
    });

    expect(idx.size).toBe(2);
    const sug = idx.suggest('transp', 5);
    expect(sug[0]).toEqual({ term: 'transponder', documentFrequency: 2 });

    // Update d1 to remove "spoofing"
    idx.upsertDocument({
      id: 'd1',
      fields: { title: 'AIS Signal Gap Incident' },
      metadata: { recordType: 'event', investigationId: 'inv-1' },
    });
    expect(idx.search('spoofing', { fuzzy: false }).totalHits).toBe(0);
    expect(idx.suggest('transp', 5)[0]).toEqual({ term: 'transponder', documentFrequency: 1 });

    // Delete d2 completely
    expect(idx.removeDocument('d2')).toBe(true);
    expect(idx.size).toBe(1);
    expect(idx.search('transponder', { fuzzy: false }).totalHits).toBe(0);
    expect(idx.suggest('transp', 5)).toEqual([]);
  });
});
