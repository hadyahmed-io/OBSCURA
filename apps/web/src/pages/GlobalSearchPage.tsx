import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import {
  ENTITY_LABELS,
  formatCategoryLabel,
  SEARCH_RECORD_TYPES,
  type GlobalSearchResponse,
  type RankedSearchHit,
  type SearchHighlightSegment,
  type SearchRecordType,
} from '@obscura/shared';
import {
  Badge,
  Button,
  Checkbox,
  cn,
  Input,
  PageHeader,
  Panel,
  SegmentedControl,
  Select,
} from '@obscura/ui';
import { api } from '../api/client.js';
import { AuditEventRow } from '../components/AuditEventRow.js';
import { LoadError, LoadingLine } from '../components/CaseSection.js';
import { ENTITY_TYPE_OPTIONS } from '../components/graph/graph-palette.js';
import { labelOptions } from '../lib/labels.js';
import { errorText } from '../lib/notify.js';
import { formatRelativeTime, plural } from '../lib/presenters.js';
import { recordLink } from '../lib/record-link.js';
import { loadSearchHistory, MAX_HISTORY_ITEMS, saveSearchHistory } from '../lib/search-history.js';
import { useCaseStore } from '../stores/case-store.js';

const KINDS: Record<SearchRecordType, { one: string; many: string }> = {
  investigation: { one: 'Case', many: 'Cases' },
  evidence: { one: 'Evidence', many: 'Evidence' },
  entity: { one: 'Person or thing', many: 'People and things' },
  event: { one: 'Event', many: 'Events' },
  relationship: { one: 'Connection', many: 'Connections' },
  hypothesis: { one: 'Theory', many: 'Theories' },
  note: { one: 'Note', many: 'Notes' },
};
const VIEWS = labelOptions({ best: 'Best match first', kind: 'By kind' });
/** The most the server sends for one search. */
const LIMIT = 60;

function Highlighted({ segments, text }: { segments?: SearchHighlightSegment[]; text: string }) {
  if (!segments?.length) return <>{text}</>;
  return (
    <>
      {segments.map((seg, i) =>
        seg.matched ? (
          <mark key={i} className="rounded-sm bg-accent-wash px-0.5 font-semibold text-ink">
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </>
  );
}

function Hit({ hit }: { hit: RankedSearchHit }) {
  const kind = hit.entityType
    ? ENTITY_LABELS[hit.entityType]
    : hit.evidenceType
      ? formatCategoryLabel(hit.evidenceType)
      : KINDS[hit.recordType].one;
  return (
    <li className="border-t border-line first:border-t-0">
      <Link
        to={recordLink(hit.recordType, hit.investigationId, hit.id)}
        className="row-pad block px-4 transition-colors hover:bg-ground sm:px-5"
      >
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span dir="auto" className="text-sm font-semibold break-words text-accent">
            {hit.title}
          </span>
          {hit.matchKind === 'fuzzy' && <Badge tone="warning">Similar spelling</Badge>}
        </span>
        {hit.excerpt && (
          <span dir="auto" className="mt-0.5 block max-w-[80ch] text-sm break-words">
            <Highlighted segments={hit.highlights} text={hit.excerpt} />
          </span>
        )}
        <span className="mt-0.5 block text-xs text-soft">
          {kind}
          {hit.recordType !== 'investigation' && (
            <>
              {' in '}
              <span dir="auto">{hit.investigationTitle}</span>
            </>
          )}
          , {formatRelativeTime(hit.timestamp)}
        </span>
      </Link>
    </li>
  );
}

export function GlobalSearchPage() {
  const [params, setParams] = useSearchParams();
  const listId = useId();
  const { cases, status, refresh } = useCaseStore();
  const query = (params.get('q') ?? '').trim();
  const caseId = params.get('investigationId') ?? 'all';
  const kind = params.get('recordType') ?? 'all';
  const entityType = params.get('entityType') ?? 'all';
  const fuzzy = params.get('fuzzy') !== 'false';

  const [text, setText] = useState(query);
  const [results, setResults] = useState<GlobalSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<'best' | 'kind'>('best');
  const [terms, setTerms] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState(loadSearchHistory);

  useEffect(() => {
    if (status === 'idle') void refresh();
  }, [refresh, status]);

  const lastWord = text.trimEnd() === text ? (text.replace(/"/g, '').split(/\s+/).pop() ?? '') : '';
  useEffect(() => {
    setActive(-1);
    if (lastWord.length < 2 || lastWord.startsWith('-')) return setTerms([]);
    let current = true;
    const timer = window.setTimeout(() => {
      api.search
        .suggest(lastWord, 6)
        .then((res) => {
          if (!current) return;
          setTerms(res.suggestions.map((s) => s.term).filter((t) => t !== lastWord.toLowerCase()));
        })
        // Suggestions only save typing. Searching works without them.
        .catch(() => current && setTerms([]));
    }, 180);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [lastWord]);

  useEffect(() => {
    setText(query);
    if (!query) {
      setResults(null);
      setError(null);
      return;
    }
    let current = true;
    setLoading(true);
    setError(null);
    api.search
      .query(query, {
        investigationId: caseId === 'all' ? undefined : caseId,
        recordType: kind,
        entityType,
        fuzzy,
        limit: LIMIT,
      })
      .then((res) => {
        if (!current) return;
        setResults(res);
        setRecent((prev) => {
          const next = [
            query,
            ...prev.filter((item) => item.toLowerCase() !== query.toLowerCase()),
          ].slice(0, MAX_HISTORY_ITEMS);
          saveSearchHistory(next);
          return next;
        });
      })
      .catch((err) => {
        if (!current) return;
        setResults(null);
        setError(errorText(err));
      })
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [attempt, caseId, entityType, fuzzy, kind, query]);

  const change = (next: Record<string, string>) =>
    setParams((prev) => {
      const merged = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(next)) {
        if (!value || value === 'all') merged.delete(key);
        else merged.set(key, value);
      }
      return merged;
    });

  const search = (q: string) => {
    setOpen(false);
    setText(q);
    change({ q: q.trim() });
  };
  const complete = (term: string) => search(text.replace(/\S+$/, () => term));

  const showTerms = open && terms.length > 0;
  const onKeyDown = (e: KeyboardEvent) => {
    if (!showTerms) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((prev) => (prev + step + terms.length + (prev < 0 && step < 0 ? 1 : 0)) % terms.length);
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Enter' && terms[active]) {
      e.preventDefault();
      complete(terms[active]);
    }
  };

  const hits = results?.rankedResults ?? [];
  const filtered = caseId !== 'all' || kind !== 'all' || entityType !== 'all';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Search"
        description="Looks through every case at once: names, notes, theories and the text inside your files."
      />
      <form
        role="search"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          search(text);
        }}
        className="space-y-3"
      >
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-faint"
            />
            <Input
              autoFocus={!query}
              role="combobox"
              aria-label="Search all cases"
              aria-expanded={showTerms}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={showTerms && active >= 0 ? `${listId}-${active}` : undefined}
              autoComplete="off"
              value={text}
              className="pl-9"
              onBlur={() => setOpen(false)}
              onKeyDown={onKeyDown}
              onChange={(e) => {
                setText(e.target.value);
                setOpen(true);
              }}
            />
            {showTerms && (
              <ul
                id={listId}
                role="listbox"
                aria-label="Words in your cases"
                className="animate-pop absolute inset-x-0 top-full z-50 mt-1.5 rounded-lg border border-line bg-surface p-1.5 shadow-pop"
              >
                {terms.map((term, i) => (
                  <li
                    key={term}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    dir="auto"
                    onMouseEnter={() => setActive(i)}
                    // Before blur, or the list would close without choosing anything.
                    onMouseDown={(e) => {
                      e.preventDefault();
                      complete(term);
                    }}
                    className={cn(
                      'flex h-9 cursor-pointer items-center rounded-md px-3 text-sm',
                      i === active && 'bg-accent-wash',
                    )}
                  >
                    {term}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Button type="submit" variant="primary" loading={loading}>
            Search
          </Button>
        </div>
        <div className="grid items-center gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            aria-label="Case"
            searchable
            value={caseId}
            options={[
              { value: 'all', label: 'All cases' },
              ...cases.map((c) => ({ value: c.id, label: c.title })),
            ]}
            onChange={(investigationId) => change({ investigationId })}
          />
          <Select
            aria-label="Kind of record"
            value={kind}
            options={[
              { value: 'all', label: 'Every kind of record' },
              ...SEARCH_RECORD_TYPES.map((t) => ({ value: t, label: KINDS[t].many })),
            ]}
            onChange={(recordType) =>
              change({ recordType, ...(recordType === 'entity' ? {} : { entityType: 'all' }) })
            }
          />
          {kind === 'entity' && (
            <Select
              aria-label="Which people and things"
              value={entityType}
              options={[{ value: 'all', label: 'All of them' }, ...ENTITY_TYPE_OPTIONS]}
              onChange={(next) => change({ entityType: next })}
            />
          )}
          <Checkbox
            checked={fuzzy}
            onChange={(on) => change({ fuzzy: on ? '' : 'false' })}
            label="Find similar spellings too"
          />
        </div>
      </form>

      {error && <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {loading && !results && <LoadingLine>Searching</LoadingLine>}

      {!query && (
        <div className="grid gap-8 pt-2 lg:grid-cols-2">
          <section>
            <h2 className="text-base font-semibold">Narrow it down</h2>
            <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-sm">
              <dt className="font-semibold">"berth 7 gate"</dt>
              <dd className="text-soft">these words, next to each other</dd>
              <dt className="font-semibold">albatross -crane</dt>
              <dd className="text-soft">albatross, but nothing that mentions crane</dd>
            </dl>
          </section>
          {recent.length > 0 && (
            <section>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold">Recent searches</h2>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setRecent([]);
                    saveSearchHistory([]);
                  }}
                >
                  Forget these
                </Button>
              </div>
              <ul className="mt-1">
                {recent.map((item) => (
                  <li key={item} className="border-t border-line">
                    <button
                      type="button"
                      dir="auto"
                      onClick={() => search(item)}
                      className="w-full py-2 text-left text-sm font-medium text-accent hover:underline"
                    >
                      {item}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {results && query && (
        <div className={cn('space-y-4 transition-opacity', loading && 'opacity-60')}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-sm text-soft">
              {hits.length === 0
                ? 'Nothing found.'
                : results.stats.totalHits > hits.length
                  ? `The best ${hits.length} of ${results.stats.totalHits} results.`
                  : `${plural(results.stats.totalHits, 'result')}.`}
            </p>
            {hits.length > 1 && (
              <SegmentedControl
                ariaLabel="Order"
                value={view}
                options={VIEWS}
                onChange={setView}
              />
            )}
          </div>

          {hits.length === 0 && (
            <div className="max-w-[65ch] space-y-3 text-sm">
              <p>
                {!fuzzy
                  ? 'Only exact spellings were searched.'
                  : filtered
                    ? 'Only part of your cases was searched.'
                    : 'Try fewer words, or only the beginning of a name.'}
              </p>
              {!fuzzy ? (
                <Button size="sm" onClick={() => change({ fuzzy: '' })}>
                  Find similar spellings too
                </Button>
              ) : (
                filtered && (
                  <Button
                    size="sm"
                    onClick={() =>
                      change({ investigationId: 'all', recordType: 'all', entityType: 'all' })
                    }
                  >
                    Search everything
                  </Button>
                )
              )}
            </div>
          )}

          {results.suggestions.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="text-soft">Related words:</span>
              {results.suggestions.map((term) => (
                <button
                  key={term}
                  type="button"
                  dir="auto"
                  onClick={() => search(term)}
                  className="min-h-8 font-medium text-accent hover:underline"
                >
                  {term}
                </button>
              ))}
            </p>
          )}

          {hits.length > 0 &&
            (view === 'best' ? (
              <Panel noPadding>
                <ul>
                  {hits.map((hit) => (
                    <Hit key={`${hit.recordType}-${hit.id}`} hit={hit} />
                  ))}
                </ul>
              </Panel>
            ) : (
              SEARCH_RECORD_TYPES.map((type) => {
                const group = hits.filter((hit) => hit.recordType === type);
                if (group.length === 0) return null;
                return (
                  <section key={type}>
                    <h2 className="mb-2 text-base font-semibold">
                      {KINDS[type].many} ({group.length})
                    </h2>
                    <Panel noPadding>
                      <ul>
                        {group.map((hit) => (
                          <Hit key={hit.id} hit={hit} />
                        ))}
                      </ul>
                    </Panel>
                  </section>
                );
              })
            ))}

          {results.auditEvents.length > 0 && (
            <details>
              <summary className="text-base font-semibold">
                In the activity log ({results.auditEvents.length})
              </summary>
              <Panel noPadding className="mt-2">
                {results.auditEvents.map((evt) => (
                  <AuditEventRow key={evt.id} event={evt} />
                ))}
              </Panel>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
