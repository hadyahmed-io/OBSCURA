export {
  DEFAULT_STOP_WORDS,
  normalizeText,
  parseSearchQuery,
  tokenizeSimple,
  tokenizeWithOffsets,
  type ParsedSearchQuery,
  type TokenOccurrence,
} from './tokenizer.js';
export {
  damerauLevenshteinBounded,
  jaccardTokenSimilarity,
  jaroWinklerSimilarity,
} from './fuzzy.js';
export {
  InvertedSearchIndex,
  type SearchDocumentInput,
  type SearchExecutionResult,
  type SearchHighlightSpan,
  type SearchIndexOptions,
  type SearchMatchHit,
  type SearchQueryOptions,
  type SearchSuggestionItem,
} from './inverted-index.js';
