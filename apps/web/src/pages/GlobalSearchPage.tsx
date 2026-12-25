import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Clock, History, Search, Sparkles, X } from 'lucide-react';
import {
  ENTITY_TYPES,
  formatCategoryLabel,
  SEARCH_RECORD_TYPES,
  type GlobalSearchResponse,
  type InvestigationSummary,
  type RankedSearchHit,
  type SearchHighlightSegment,
} from '@obscura/shared';
import {
  Badge,
  Button,
  EmptyState,
  EpistemicBadge,
  Input,
  NoticeBanner,
  PageHeader,
  Panel,
  Select,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { AuditEventRow } from '../components/AuditEventRow.js';
import { formatRelativeTime, statusTone } from '../lib/presenters.js';
import { useUiStore } from '../stores/ui-store.js';

const HISTORY_STORAGE_KEY = 'obscura:search-history:v1';
const MAX_HISTORY_ITEMS = 8;

function loadSearchHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, MAX_HISTORY_ITEMS)
      : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(items: string[]): void {
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function HighlightedText({
  segments,
  fallback,
}: {
  segments?: SearchHighlightSegment[];
  fallback: string;
}) {
  if (!segments || segments.length === 0) {
    return <>{fallback}</>;
  }
  return (
    <>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={idx}
            className="rounded-[2px] bg-[#5B8DEF]/25 px-0.5 text-[#E8F0FF] font-medium"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}

function hitDestination(hit: RankedSearchHit): string {
  switch (hit.recordType) {
    case 'investigation':
      return `/investigations/${hit.investigationId}`;
    case 'evidence':
      return `/evidence?investigationId=${hit.investigationId}`;
    case 'entity':
      return `/graph?investigationId=${hit.investigationId}&focus=${hit.id}`;
    case 'event':
      return `/timeline?investigationId=${hit.investigationId}`;
    case 'relationship':
      return `/graph?investigationId=${hit.investigationId}`;
    case 'hypothesis':
      return `/hypotheses?investigationId=${hit.investigationId}`;
    case 'note':
      return `/investigations/${hit.investigationId}`;
  }
}

function matchKindTone(kind: RankedSearchHit['matchKind']): 'success' | 'info' | 'warning' {
  if (kind === 'phrase') return 'success';
  if (kind === 'fuzzy') return 'warning';
  return 'info';
}

export function GlobalSearchPage() {
  const [params, setParams] = useSearchParams();
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);

  const urlQuery = params.get('q') ?? '';
  const urlInvId = params.get('investigationId') ?? 'all';
  const urlRecordType = params.get('recordType') ?? 'all';
  const urlEntityType = params.get('entityType') ?? 'all';
  const urlFuzzy = params.get('fuzzy') !== 'false';

  const [inputValue, setInputValue] = useState(urlQuery);
  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
  const [results, setResults] = useState<GlobalSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'ranked' | 'grouped'>('ranked');

  // Suggestions & History
  const [liveSuggestions, setLiveSuggestions] = useState<
    Array<{ term: string; documentFrequency: number }>
  >([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);
  const [history, setHistory] = useState<string[]>(() => loadSearchHistory());

  useEffect(() => {
    setActiveContext(null);
    api.investigations
      .list({ status: 'all', pageSize: 100 })
      .then((res) => setInvestigations(res.items))
      .catch(() => {});
  }, [setActiveContext]);

  const invOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Investigations' },
      ...investigations.map((i) => ({ value: i.id, label: i.title })),
    ],
    [investigations],
  );

  const recordTypeOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Record Types' },
      ...SEARCH_RECORD_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    ],
    [],
  );

  const entityTypeOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Entity Types' },
      ...ENTITY_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    ],
    [],
  );

  const fuzzyOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'true', label: 'Exact + Fuzzy Matching' },
      { value: 'false', label: 'Exact & Phrase Only' },
    ],
    [],
  );

  // Debounced live prefix suggestions from inverted index
  useEffect(() => {
    const trimmed = inputValue.trim();
    const lastWord = trimmed.replace(/"/g, '').split(/\s+/).pop() ?? '';
    if (lastWord.length < 2 || lastWord.startsWith('-')) {
      setLiveSuggestions([]);
      return;
    }

    const timer = window.setTimeout(() => {
      api.search
        .suggest(lastWord, 6)
        .then((res) => setLiveSuggestions(res.suggestions))
        .catch(() => setLiveSuggestions([]));
    }, 180);

    return () => window.clearTimeout(timer);
  }, [inputValue]);

  // Execute search when URL params change
  useEffect(() => {
    const q = urlQuery.trim();
    if (!q) {
      setResults(null);
      return;
    }
    setInputValue(q);
    let active = true;
    setLoading(true);
    setError(null);

    api.search
      .query(q, {
        investigationId: urlInvId !== 'all' ? urlInvId : undefined,
        recordType: urlRecordType,
        entityType: urlEntityType,
        fuzzy: urlFuzzy,
        limit: 40,
      })
      .then((res) => {
        if (!active) return;
        setResults(res);
        setHistory((prev) => {
          const next = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(
            0,
            MAX_HISTORY_ITEMS,
          );
          saveSearchHistory(next);
          return next;
        });
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiClientError ? err.message : 'Search request failed.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [urlQuery, urlInvId, urlRecordType, urlEntityType, urlFuzzy]);

  const updateSearchParams = (overrides: {
    q?: string;
    investigationId?: string;
    recordType?: string;
    entityType?: string;
    fuzzy?: boolean;
  }) => {
    const nextQ = (overrides.q ?? inputValue).trim();
    const nextInv = overrides.investigationId ?? urlInvId;
    const nextRec = overrides.recordType ?? urlRecordType;
    const nextEnt = overrides.entityType ?? urlEntityType;
    const nextFuzzy = overrides.fuzzy ?? urlFuzzy;

    const next: Record<string, string> = {};
    if (nextQ) next.q = nextQ;
    if (nextInv !== 'all') next.investigationId = nextInv;
    if (nextRec !== 'all') next.recordType = nextRec;
    if (nextEnt !== 'all') next.entityType = nextEnt;
    if (!nextFuzzy) next.fuzzy = 'false';
    setParams(next);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setShowSuggestions(false);
    const trimmed = inputValue.trim();
    if (!trimmed) {
      setError('Enter a keyword, quoted "exact phrase", or -excluded term to search.');
      setParams({});
      return;
    }
    setError(null);
    updateSearchParams({ q: trimmed });
  };

  const applySuggestionTerm = (term: string) => {
    const parts = inputValue.trim().split(/\s+/);
    parts[parts.length - 1] = term;
    const nextQuery = parts.join(' ');
    setInputValue(nextQuery);
    setShowSuggestions(false);
    updateSearchParams({ q: nextQuery });
  };

  return (
    <div className="space-y-5 max-w-[1320px] mx-auto">
      <PageHeader
        title="Global Search"
        scope="global"
        scopeLabel="Cross-Case Index"
        description="Search investigations, extracted document text, entities, aliases, relationships, timeline events, hypotheses, and analyst notes with relevance ranking and typo recovery."
      />

      {/* Search Form & Filters */}
      <Panel variant="elevated">
        <form noValidate onSubmit={handleSubmit} className="space-y-3.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-[#7F8CA2] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={inputValue}
                invalid={Boolean(error)}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => window.setTimeout(() => setShowSuggestions(false), 160)}
                onKeyDown={(e) => {
                  if (!showSuggestions || liveSuggestions.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveSuggestionIdx((prev) => (prev + 1) % liveSuggestions.length);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveSuggestionIdx(
                      (prev) => (prev - 1 + liveSuggestions.length) % liveSuggestions.length,
                    );
                  } else if (e.key === 'Escape') {
                    setShowSuggestions(false);
                    setActiveSuggestionIdx(-1);
                  } else if (e.key === 'Enter' && activeSuggestionIdx >= 0) {
                    const chosen = liveSuggestions[activeSuggestionIdx];
                    if (chosen) {
                      e.preventDefault();
                      applySuggestionTerm(chosen.term);
                      setActiveSuggestionIdx(-1);
                    }
                  }
                }}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  setShowSuggestions(true);
                  setActiveSuggestionIdx(-1);
                  if (error) setError(null);
                }}
                placeholder='Search keywords, "exact phrase", -excluded term, aliases, or extracted text…'
                className="pl-9"
                autoFocus
              />

              {/* Live Index Suggestions Dropdown */}
              {showSuggestions && liveSuggestions.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Indexed term suggestions"
                  className="obscura-menu-animate obscura-menu-scroll absolute left-0 right-0 top-full mt-1.5 z-50 rounded-[9px] border border-[#2D3546] bg-[#141924] shadow-[0_20px_48px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.05)] p-1.5"
                >
                  <p className="px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[#7D8596]">
                    Indexed term suggestions
                  </p>
                  <div className="space-y-0.5">
                    {liveSuggestions.map((item, idx) => (
                      <button
                        key={item.term}
                        type="button"
                        role="option"
                        aria-selected={idx === activeSuggestionIdx}
                        onMouseEnter={() => setActiveSuggestionIdx(idx)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applySuggestionTerm(item.term);
                        }}
                        className={`w-full flex items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                          idx === activeSuggestionIdx
                            ? 'bg-[#1F2C43] text-[#F1F4FA] font-medium'
                            : 'text-[#C2C9D6] hover:bg-[#1B2231] hover:text-[#E8EAF0]'
                        }`}
                      >
                        <span dir="auto" className="font-mono">
                          {item.term}
                        </span>
                        <span className="font-mono text-[10.5px] text-[#7D8596]">
                          {item.documentFrequency} doc{item.documentFrequency === 1 ? '' : 's'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <Button type="submit" variant="primary" loading={loading} className="shrink-0">
              Search
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <Select
              aria-label="Filter by investigation"
              value={urlInvId}
              options={invOptions}
              onChange={(val) => updateSearchParams({ investigationId: val })}
            />
            <Select
              aria-label="Filter by record type"
              value={urlRecordType}
              options={recordTypeOptions}
              onChange={(val) =>
                updateSearchParams({
                  recordType: val,
                  entityType: val !== 'all' && val !== 'entity' ? 'all' : urlEntityType,
                })
              }
            />
            <Select
              aria-label="Filter by entity type"
              value={urlEntityType}
              options={entityTypeOptions}
              disabled={urlRecordType !== 'all' && urlRecordType !== 'entity'}
              onChange={(val) =>
                updateSearchParams({
                  recordType: val !== 'all' ? 'entity' : urlRecordType,
                  entityType: val,
                })
              }
            />
            <Select
              aria-label="Fuzzy matching mode"
              value={urlFuzzy ? 'true' : 'false'}
              options={fuzzyOptions}
              onChange={(val) => updateSearchParams({ fuzzy: val === 'true' })}
            />
          </div>

          {/* Search Syntax Guide */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-[#8492A8]">
            <span className="text-[#9AA7BC] font-medium">Syntax:</span>
            <span>
              <code className="rounded bg-[#0D1118] border border-[#232D3F] px-1.5 py-0.5 font-mono text-[11px] text-[#C5D1E3]">
                &quot;exact phrase&quot;
              </code>{' '}
              adjacent words
            </span>
            <span>
              <code className="rounded bg-[#0D1118] border border-[#232D3F] px-1.5 py-0.5 font-mono text-[11px] text-[#C5D1E3]">
                -term
              </code>{' '}
              exclude matches
            </span>
            <span>
              Fuzzy mode recovers minor spelling variations across indexed records
            </span>
          </div>

          {/* Persistent Search History */}
          {history.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[#1E2635]">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8492A8] mr-1">
                <History className="h-3.5 w-3.5" />
                Recent queries:
              </span>
              {history.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setInputValue(item);
                    updateSearchParams({ q: item });
                  }}
                  dir="auto"
                  className="rounded-[5px] border border-[#253044] bg-[#0D1118] px-2 py-0.5 font-mono text-[11px] text-[#B4C0D2] hover:border-[#6C9BF2] hover:text-[#F1F3F6] transition-colors cursor-pointer"
                >
                  {item}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setHistory([]);
                  saveSearchHistory([]);
                }}
                aria-label="Clear search history"
                className="ml-auto inline-flex items-center gap-1 text-[11px] text-[#8492A8] hover:text-[#F3969E] cursor-pointer"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            </div>
          )}
        </form>
      </Panel>

      {error && (
        <NoticeBanner tone="danger" role="alert">
          {error}
        </NoticeBanner>
      )}

      {!results && !loading && (
        <Panel>
          <EmptyState
            compact
            icon={<Search className="h-5 w-5" />}
            title="Search across your investigative workspace"
            description='Enter keywords, quoted "exact phrases", or -excluded terms to query extracted document text, entities, aliases, timeline events, relationships, hypotheses, and analyst notes.'
          />
        </Panel>
      )}

      {results && (
        <div className="space-y-4">
          {/* Search Telemetry & View Mode Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#232C3D] bg-[#131821] px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#9AA7BC]">
              <span>
                <strong className="font-mono text-[#F1F3F6]">{results.stats.totalHits}</strong> hit
                {results.stats.totalHits === 1 ? '' : 's'} for{' '}
                <span dir="auto" className="font-mono text-[#9EC1FA]">
                  &quot;{results.query}&quot;
                </span>
              </span>
              <span className="font-mono text-[11px] text-[#8492A8]">
                {results.stats.indexedDocuments} indexed docs
              </span>
              <span className="font-mono text-[11px] text-[#8492A8]">
                {results.stats.queryTimeMs}ms
              </span>
              {results.stats.phraseMatchCount > 0 && (
                <span className="font-mono text-[11px] text-[#6FD6B2]">
                  {results.stats.phraseMatchCount} phrase match
                  {results.stats.phraseMatchCount === 1 ? '' : 'es'}
                </span>
              )}
              {results.stats.fuzzyHitCount > 0 && (
                <span className="font-mono text-[11px] text-[#F0C479]">
                  {results.stats.fuzzyHitCount} fuzzy recover
                  {results.stats.fuzzyHitCount === 1 ? 'y' : 'ies'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-[6px] border border-[#232D3F] bg-[#0D1118] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('ranked')}
                className={`rounded-[4px] px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  viewMode === 'ranked'
                    ? 'bg-[#1C273A] text-[#F1F3F6]'
                    : 'text-[#8F9CB1] hover:text-[#E4EAF3]'
                }`}
              >
                Relevance Ranked
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grouped')}
                className={`rounded-[4px] px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  viewMode === 'grouped'
                    ? 'bg-[#1C273A] text-[#F1F3F6]'
                    : 'text-[#8F9CB1] hover:text-[#E4EAF3]'
                }`}
              >
                Grouped by Type
              </button>
            </div>
          </div>

          {/* Query Suggestions */}
          {results.suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="inline-flex items-center gap-1 text-[11.5px] text-[#8F9CB1]">
                <Sparkles className="h-3.5 w-3.5 text-[#7CA7F4]" />
                Related indexed terms:
              </span>
              {results.suggestions.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setInputValue(term);
                    updateSearchParams({ q: term });
                  }}
                  dir="auto"
                  className="rounded-[5px] border border-[#28364F] bg-[#131A26] px-2 py-0.5 font-mono text-[11px] text-[#B4C8EA] hover:border-[#6C9BF2] hover:text-[#F1F3F6] transition-colors cursor-pointer"
                >
                  {term}
                </button>
              ))}
            </div>
          )}

          {/* VIEW 1: UNIFIED BM25F RELEVANCE RANKED */}
          {viewMode === 'ranked' && (
            <Panel
              title={`Relevance-Ranked Results (${results.rankedResults.length})`}
              subtitle="Ordered by field-weighted term relevance, phrase proximity, and typo edit distance."
              noPadding
            >
              {results.rankedResults.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    compact
                    icon={<Search className="h-5 w-5" />}
                    title="No matching records found"
                    description={
                      results.fuzzyEnabled
                        ? 'Try broadening your query, clearing scope filters, or selecting a related term above.'
                        : 'Spelling tolerance is disabled. Switch to "Exact + Fuzzy Matching" to catch minor spelling variations.'
                    }
                  />
                </div>
              ) : (
                <div className="divide-y divide-[#1D2534]">
                  {results.rankedResults.map((hit) => (
                    <Link
                      key={`${hit.recordType}-${hit.id}`}
                      to={hitDestination(hit)}
                      className="block px-4 py-3.5 hover:bg-[#171E2B] transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <Badge tone="violet">{formatCategoryLabel(hit.recordType)}</Badge>
                          {hit.entityType && (
                            <Badge tone="neutral">{formatCategoryLabel(hit.entityType)}</Badge>
                          )}
                          {hit.evidenceType && (
                            <Badge tone="neutral">{formatCategoryLabel(hit.evidenceType)}</Badge>
                          )}
                          {hit.epistemicLabel && (
                            <EpistemicBadge category={hit.epistemicLabel} compact />
                          )}
                          <span dir="auto" className="text-[13px] font-semibold text-[#F1F3F6]">
                            {hit.title}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Badge tone={matchKindTone(hit.matchKind)} mono>
                            {hit.matchKind} · {hit.score.toFixed(2)}
                          </Badge>
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#8492A8]">
                            <Clock className="h-3 w-3" />
                            {formatRelativeTime(hit.timestamp)}
                          </span>
                        </div>
                      </div>

                      <p dir="auto" className="mt-1.5 text-xs leading-relaxed text-[#B2BDD0]">
                        <HighlightedText segments={hit.highlights} fallback={hit.excerpt} />
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] text-[#7D8BA1]">
                        <span dir="auto">Case: {hit.investigationTitle}</span>
                        {hit.matchedFields.length > 0 && (
                          <span>Fields: {hit.matchedFields.join(', ')}</span>
                        )}
                        {hit.matchedTerms.length > 0 && (
                          <span>Terms: {hit.matchedTerms.join(', ')}</span>
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </Panel>
          )}

          {/* VIEW 2: GROUPED BY RECORD CATEGORY */}
          {viewMode === 'grouped' && (
            <div className="space-y-4">
              <Panel title={`Investigations (${results.investigations.length})`} noPadding>
                {results.investigations.length === 0 ? (
                  <p className="p-4 text-xs text-[#6B778C]">No matching investigations.</p>
                ) : (
                  <div className="divide-y divide-[#19202C]">
                    {results.investigations.map((inv) => (
                      <Link
                        key={inv.id}
                        to={`/investigations/${inv.id}`}
                        className="block px-4 py-3 hover:bg-[#121721] transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#E6EAF0]">{inv.title}</span>
                          <Badge tone={statusTone(inv.status)} mono>
                            {inv.status}
                          </Badge>
                        </div>
                        {inv.description && (
                          <p className="mt-1 text-xs text-[#8996AB] line-clamp-2">
                            {inv.description}
                          </p>
                        )}
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title={`Evidence & Extracted Content (${results.evidence.length})`} noPadding>
                {results.evidence.length === 0 ? (
                  <p className="p-4 text-xs text-[#6B778C]">No matching evidence items.</p>
                ) : (
                  <div className="divide-y divide-[#19202C]">
                    {results.evidence.map((ev) => (
                      <Link
                        key={ev.id}
                        to={`/evidence?investigationId=${ev.investigationId}`}
                        className="block px-4 py-3 hover:bg-[#121721] transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[#E6EAF0]">{ev.title}</span>
                            <Badge tone="info" mono>
                              {formatCategoryLabel(ev.evidenceType)}
                            </Badge>
                          </div>
                          <span className="text-[11px] text-[#6D798E]">
                            {ev.investigationTitle} · {formatRelativeTime(ev.importedAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#98A4B9]">
                          <HighlightedText segments={ev.highlights} fallback={ev.excerpt} />
                        </p>
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title={`Entities & Aliases (${results.entities.length})`} noPadding>
                {results.entities.length === 0 ? (
                  <p className="p-4 text-xs text-[#6B778C]">No matching entities.</p>
                ) : (
                  <div className="divide-y divide-[#19202C]">
                    {results.entities.map((ent) => (
                      <Link
                        key={ent.id}
                        to={`/graph?investigationId=${ent.investigationId}&focus=${ent.id}`}
                        className="block px-4 py-3 hover:bg-[#121721] transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[#E6EAF0]">{ent.name}</span>
                            <Badge tone="violet" mono>
                              {formatCategoryLabel(ent.entityType)}
                            </Badge>
                          </div>
                          <span className="text-[11px] text-[#6D798E]">
                            {ent.investigationTitle} · {formatRelativeTime(ent.updatedAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#98A4B9]">
                          <HighlightedText segments={ent.highlights} fallback={ent.excerpt} />
                        </p>
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title={`Relationships (${results.relationships.length})`} noPadding>
                {results.relationships.length === 0 ? (
                  <p className="p-4 text-xs text-[#6B778C]">No matching relationships.</p>
                ) : (
                  <div className="divide-y divide-[#19202C]">
                    {results.relationships.map((rel) => (
                      <Link
                        key={rel.id}
                        to={`/graph?investigationId=${rel.investigationId}`}
                        className="block px-4 py-3 hover:bg-[#121721] transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[#E6EAF0]">
                              {rel.sourceEntityName} → {rel.targetEntityName}
                            </span>
                            <Badge tone="info" mono>
                              {rel.relationshipType}
                            </Badge>
                          </div>
                          <span className="text-[11px] text-[#6D798E]">
                            {rel.investigationTitle} · {formatRelativeTime(rel.updatedAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#98A4B9]">
                          <HighlightedText segments={rel.highlights} fallback={rel.excerpt} />
                        </p>
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title={`Timeline Events (${results.events.length})`} noPadding>
                {results.events.length === 0 ? (
                  <p className="p-4 text-xs text-[#6B778C]">No matching timeline events.</p>
                ) : (
                  <div className="divide-y divide-[#19202C]">
                    {results.events.map((evt) => (
                      <Link
                        key={evt.id}
                        to={`/timeline?investigationId=${evt.investigationId}`}
                        className="block px-4 py-3 hover:bg-[#121721] transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[#E6EAF0]">{evt.title}</span>
                            <Badge tone="info" mono>
                              {formatCategoryLabel(evt.category)}
                            </Badge>
                          </div>
                          <span className="text-[11px] text-[#6D798E]">
                            {evt.investigationTitle} ·{' '}
                            {evt.rawDateText ?? evt.startTimestamp ?? 'Unknown date'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#98A4B9]">
                          <HighlightedText segments={evt.highlights} fallback={evt.excerpt} />
                        </p>
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title={`Hypotheses (${results.hypotheses?.length ?? 0})`} noPadding>
                {!results.hypotheses || results.hypotheses.length === 0 ? (
                  <p className="p-4 text-xs text-[#6B778C]">No matching hypotheses.</p>
                ) : (
                  <div className="divide-y divide-[#19202C]">
                    {results.hypotheses.map((hyp) => (
                      <Link
                        key={hyp.id}
                        to={`/hypotheses?investigationId=${hyp.investigationId}`}
                        className="block px-4 py-3 hover:bg-[#121721] transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span dir="auto" className="text-xs font-semibold text-[#F1F3F6]">
                              {hyp.title}
                            </span>
                            <EpistemicBadge category={hyp.epistemicCategory} compact />
                            <Badge tone="neutral" mono>
                              {hyp.status.replace('_', ' ')}
                            </Badge>
                          </div>
                          <span className="text-[11px] text-[#6D798E]">
                            {hyp.investigationTitle} · {formatRelativeTime(hyp.updatedAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#98A4B9]">
                          <HighlightedText segments={hyp.highlights} fallback={hyp.excerpt} />
                        </p>
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title={`Analyst Notes (${results.notes.length})`} noPadding>
                {results.notes.length === 0 ? (
                  <p className="p-4 text-xs text-[#6B778C]">No matching analyst notes.</p>
                ) : (
                  <div className="divide-y divide-[#19202C]">
                    {results.notes.map((note) => (
                      <Link
                        key={note.id}
                        to={`/investigations/${note.investigationId}`}
                        className="block px-4 py-3 hover:bg-[#121721] transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span dir="auto" className="text-xs font-semibold text-[#F1F3F6]">
                              {note.title}
                            </span>
                            <EpistemicBadge category={note.epistemicLabel} compact />
                          </div>
                          <span className="text-[11px] text-[#6D798E]">
                            {note.investigationTitle} · {formatRelativeTime(note.updatedAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#98A4B9]">
                          <HighlightedText segments={note.highlights} fallback={note.excerpt} />
                        </p>
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title={`Audit Trail Matches (${results.auditEvents.length})`} noPadding>
                {results.auditEvents.length === 0 ? (
                  <p className="p-4 text-xs text-[#6B778C]">No matching audit events.</p>
                ) : (
                  results.auditEvents.map((evt) => <AuditEventRow key={evt.id} event={evt} />)
                )}
              </Panel>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
