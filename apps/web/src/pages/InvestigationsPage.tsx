import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import {
  formatCategoryLabel,
  INVESTIGATION_CATEGORIES,
  INVESTIGATION_PRIORITIES,
  INVESTIGATION_STATUSES,
  type InvestigationSummary,
  type PaginatedResult,
} from '@obscura/shared';
import { Badge, Button, PageHeader, Panel, ProgressBar, Select } from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { useCaseActions } from '../components/CaseActions.js';
import { LoadError, LoadingLine, NoCases } from '../components/CaseSection.js';
import { Pager } from '../components/Pager.js';
import { FilterSummary, SearchBox, SortControl, type SortOrder } from '../components/RecordList.js';
import {
  formatRelativeTime,
  plural,
  PRIORITY_LABELS,
  STATUS_LABELS,
  statusTone,
} from '../lib/presenters.js';
import { useUiStore } from '../stores/ui-store.js';

const STATUS_OPTIONS = [
  { value: 'non_archived', label: 'All but archived' },
  { value: 'all', label: 'Any status' },
  ...INVESTIGATION_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] })),
];
const CATEGORY_OPTIONS = [
  { value: 'all', label: 'Any kind' },
  ...INVESTIGATION_CATEGORIES.map((value) => ({ value, label: formatCategoryLabel(value) })),
];
const PRIORITY_OPTIONS = [
  { value: 'all', label: 'Any priority' },
  ...INVESTIGATION_PRIORITIES.map((value) => ({ value, label: PRIORITY_LABELS[value] })),
];
const SORT_OPTIONS = [
  { value: 'updatedAt', label: 'Last changed' },
  { value: 'createdAt', label: 'Date started' },
  { value: 'priority', label: 'Priority' },
  { value: 'progress', label: 'Progress' },
  { value: 'title', label: 'Name' },
];
const NO_FILTERS = { search: '', status: 'non_archived', category: 'all', priority: 'all' };

export function InvestigationsPage() {
  const [params, setParams] = useSearchParams();
  const tag = params.get('tag') ?? '';
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);

  const [result, setResult] = useState<PaginatedResult<InvestigationSummary> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sortBy, setSortBy] = useState('updatedAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    try {
      const res = await api.investigations.list({
        ...filters,
        search: filters.search.trim() || undefined,
        tag: tag || undefined,
        sortBy,
        sortOrder,
        page,
        pageSize: 15,
      });
      // Deleting the last case on a page would otherwise leave an empty page behind.
      if (res.items.length === 0 && page > 1) setPage(Math.max(1, res.totalPages));
      setResult(res);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Try again in a moment.');
    }
  }, [filters, page, sortBy, sortOrder, tag]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  const actions = useCaseActions({
    onChanged: () => void load(),
    onDeleted: () => void load(),
  });

  const filter = (change: Partial<typeof NO_FILTERS>) => {
    setPage(1);
    setFilters((prev) => ({ ...prev, ...change }));
  };
  const setTag = (name: string) => {
    setPage(1);
    setParams(name ? { tag: name } : {});
  };
  const filtered =
    Boolean(tag) ||
    (Object.keys(NO_FILTERS) as Array<keyof typeof NO_FILTERS>).some(
      (key) => filters[key].trim() !== NO_FILTERS[key],
    );
  const clear = () => {
    setFilters(NO_FILTERS);
    setTag('');
  };

  return (
    <div className="mx-auto max-w-[1280px] space-y-5">
      <PageHeader
        title="Cases"
        description="Each case keeps its own evidence, people, events and theories."
        actions={
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setCreateOpen(true)}
          >
            New case
          </Button>
        }
      />

      {result && result.total === 0 && !filtered ? (
        <NoCases />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_minmax(0,1.45fr)]">
            <SearchBox
              className="col-span-2 md:col-span-1"
              label="Find a case"
              value={filters.search}
              onChange={(search) => filter({ search })}
            />
            <Select
              aria-label="Status"
              value={filters.status}
              options={STATUS_OPTIONS}
              onChange={(status) => filter({ status })}
            />
            <Select
              aria-label="Kind"
              value={filters.category}
              options={CATEGORY_OPTIONS}
              onChange={(category) => filter({ category })}
            />
            <Select
              aria-label="Priority"
              value={filters.priority}
              options={PRIORITY_OPTIONS}
              onChange={(priority) => filter({ priority })}
            />
            <SortControl
              value={sortBy}
              order={sortOrder}
              options={SORT_OPTIONS}
              onChange={setSortBy}
              onOrder={setSortOrder}
            />
          </div>

          {filtered && result && (
            <FilterSummary
              text={plural(result.total, 'case fits', 'cases fit')}
              tag={tag}
              onClear={clear}
            />
          )}

          {error && <LoadError message={error} onRetry={() => void load()} />}
          {!result && !error && <LoadingLine>Loading your cases</LoadingLine>}

          {result && result.items.length > 0 && (
            <Panel noPadding>
              <ul>
                {result.items.map((inv) => (
                  <li
                    key={inv.id}
                    className="relative flex items-start gap-4 border-t border-line px-4 py-4 transition-colors first:border-t-0 hover:bg-ground sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <h2 dir="auto" className="text-base font-semibold">
                          <Link
                            to={`/investigations/${inv.id}`}
                            className="after:absolute after:inset-0"
                          >
                            {inv.title}
                          </Link>
                        </h2>
                        {inv.isDemo && <Badge tone="violet">Example</Badge>}
                        <Badge tone={statusTone(inv.status)}>{STATUS_LABELS[inv.status]}</Badge>
                        {(inv.priority === 'high' || inv.priority === 'critical') && (
                          <Badge tone={inv.priority === 'critical' ? 'danger' : 'warning'}>
                            {PRIORITY_LABELS[inv.priority]}
                          </Badge>
                        )}
                      </div>
                      {inv.description && (
                        <p dir="auto" className="mt-1 line-clamp-2 max-w-[80ch] text-sm text-soft">
                          {inv.description}
                        </p>
                      )}
                      <p className="mt-2 text-xs text-soft">
                        {plural(inv.evidenceCount, 'item')} of evidence,{' '}
                        {plural(inv.eventCount, 'event')}, {plural(inv.noteCount, 'note')}
                        {inv.unresolvedInconsistencyCount > 0 && (
                          <span className="font-semibold text-bad">
                            , {plural(inv.unresolvedInconsistencyCount, 'open conflict')}
                          </span>
                        )}
                      </p>
                      {inv.tags.length > 0 && (
                        <div className="relative mt-2 flex flex-wrap gap-1.5">
                          {inv.tags.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setTag(t.name)}
                              aria-label={`Show cases tagged ${t.name}`}
                              className="h-7 rounded-md bg-raised px-2.5 text-xs text-soft hover:text-ink"
                            >
                              {t.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="hidden w-36 shrink-0 pt-1 md:block">
                      <ProgressBar label={`Progress of ${inv.title}`} value={inv.progress} />
                      <p className="mt-1.5 text-xs text-soft">
                        Changed {formatRelativeTime(inv.updatedAt)}
                      </p>
                    </div>
                    <div className="relative shrink-0">{actions.menu(inv)}</div>
                  </li>
                ))}
              </ul>
              <Pager page={result.page} totalPages={result.totalPages} onPage={setPage} />
            </Panel>
          )}

          {result && result.total === 0 && filtered && (
            <p className="py-8 text-sm text-soft">
              No case fits these filters. Archived cases show when the status is Archived or Any.
            </p>
          )}
        </>
      )}

      {actions.dialogs}
    </div>
  );
}
