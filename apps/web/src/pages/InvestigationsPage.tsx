import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  Copy,
  Edit3,
  FolderKanban,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatCategoryLabel,
  INVESTIGATION_CATEGORIES,
  INVESTIGATION_PRIORITIES,
  type InvestigationSummary,
  type PaginatedResult,
} from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  NoticeBanner,
  PageHeader,
  Panel,
  ProgressBar,
  Select,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { InvestigationFormModal } from '../components/InvestigationFormModal.js';
import { formatRelativeTime, priorityTone, statusTone } from '../lib/presenters.js';
import { useToastStore, useUiStore } from '../stores/ui-store.js';

const STATUS_OPTIONS: SelectOption[] = [
  { value: 'non_archived', label: 'Open Cases' },
  { value: 'all', label: 'All Statuses' },
  { value: 'active', label: 'Active' },
  { value: 'draft', label: 'Draft' },
  { value: 'on_hold', label: 'On Hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
];

const SORT_OPTIONS: SelectOption[] = [
  { value: 'updatedAt', label: 'Recently Updated' },
  { value: 'createdAt', label: 'Date Created' },
  { value: 'priority', label: 'Priority' },
  { value: 'progress', label: 'Progress' },
  { value: 'title', label: 'Title' },
];

const STATUS_STRIPE: Record<string, string> = {
  active: 'bg-[#38B58B]',
  draft: 'bg-[#64748B]',
  on_hold: 'bg-[#E4A94C]',
  completed: 'bg-[#6C9BF2]',
  archived: 'bg-[#465165]',
};

export function InvestigationsPage() {
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);
  const setActiveContext = useUiStore((s) => s.setActiveInvestigationContext);

  const [result, setResult] = useState<PaginatedResult<InvestigationSummary> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('non_archived');
  const [category, setCategory] = useState('all');
  const [priority, setPriority] = useState('all');
  const [tagFilter, setTagFilter] = useState('');
  const [sortBy, setSortBy] = useState('updatedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InvestigationSummary | null>(null);
  const [deleting, setDeleting] = useState<InvestigationSummary | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const categoryOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Categories' },
      ...INVESTIGATION_CATEGORIES.map((cat) => ({
        value: cat,
        label: formatCategoryLabel(cat),
      })),
    ],
    [],
  );

  const priorityOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Priorities' },
      ...INVESTIGATION_PRIORITIES.map((p) => ({
        value: p,
        label: `Priority: ${p.charAt(0).toUpperCase() + p.slice(1)}`,
      })),
    ],
    [],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.investigations.list({
        search: search.trim() || undefined,
        status,
        category,
        priority,
        tag: tagFilter.trim() || undefined,
        sortBy,
        sortOrder,
        page,
        pageSize: 15,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load investigations.');
    } finally {
      setLoading(false);
    }
  }, [category, page, priority, search, sortBy, sortOrder, status, tagFilter]);

  useEffect(() => {
    setActiveContext(null);
  }, [setActiveContext]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  const handleArchiveToggle = async (inv: InvestigationSummary) => {
    setBusyAction(true);
    try {
      if (inv.status === 'archived') {
        await api.investigations.reopen(inv.id);
        pushToast({ tone: 'success', title: 'Investigation reopened', description: inv.title });
      } else {
        await api.investigations.archive(inv.id);
        pushToast({ tone: 'info', title: 'Investigation archived', description: inv.title });
      }
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Operation failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to update status.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleDuplicate = async (inv: InvestigationSummary) => {
    setBusyAction(true);
    try {
      const cloned = await api.investigations.duplicate(inv.id, { includeNotes: true });
      pushToast({
        tone: 'success',
        title: 'Investigation duplicated',
        description: `Created "${cloned.title}" in draft status.`,
      });
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Duplication failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to duplicate case.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteConfirm = async (typed?: string) => {
    if (!deleting || !typed) return;
    setBusyAction(true);
    try {
      await api.investigations.remove(deleting.id, typed);
      pushToast({
        tone: 'warning',
        title: 'Investigation permanently deleted',
        description: `"${deleting.title}" removed. Deletion logged in audit trail.`,
      });
      setDeleting(null);
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Deletion blocked',
        description: err instanceof ApiClientError ? err.message : 'Unable to delete case.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const hasActiveFilters =
    search.trim().length > 0 ||
    status !== 'non_archived' ||
    category !== 'all' ||
    priority !== 'all' ||
    tagFilter.length > 0;

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <PageHeader
        title="Investigations"
        scope="global"
        scopeLabel="Workspace Directory"
        description="Each investigation is an isolated environment with its own evidence repository, entity graph, timeline, discrepancy findings, hypotheses, and audit history."
        actions={
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            New Investigation
          </Button>
        }
      />

      {/* Compact Filter Bar */}
      <Panel variant="inset" className="p-3.5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
          <div className="relative md:col-span-4">
            <Search className="h-3.5 w-3.5 text-[#78859A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Search case titles, objectives, or tags…"
              className="pl-8"
            />
          </div>

          <div className="md:col-span-2">
            <Select
              aria-label="Filter by status"
              value={status}
              options={STATUS_OPTIONS}
              onChange={(val) => {
                setPage(1);
                setStatus(val);
              }}
            />
          </div>

          <div className="md:col-span-2">
            <Select
              aria-label="Filter by category"
              value={category}
              options={categoryOptions}
              onChange={(val) => {
                setPage(1);
                setCategory(val);
              }}
            />
          </div>

          <div className="md:col-span-2">
            <Select
              aria-label="Filter by priority"
              value={priority}
              options={priorityOptions}
              onChange={(val) => {
                setPage(1);
                setPriority(val);
              }}
            />
          </div>

          <div className="md:col-span-2 flex gap-1.5">
            <div className="flex-1 min-w-0">
              <Select
                aria-label="Sort investigations"
                value={sortBy}
                options={SORT_OPTIONS}
                onChange={setSortBy}
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="h-9 w-9 px-0 font-mono shrink-0"
              onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              aria-label={`Toggle sort direction (currently ${sortOrder})`}
            >
              {sortOrder === 'desc' ? '↓' : '↑'}
            </Button>
          </div>
        </div>

        {(tagFilter || hasActiveFilters) && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1D2533] text-xs text-[#8D9AB0]">
            <div className="flex flex-wrap items-center gap-2">
              {result && (
                <span className="font-mono text-[11px] tabular-nums">
                  {result.total} matching case{result.total === 1 ? '' : 's'}
                </span>
              )}
              {tagFilter && (
                <Badge tone="info" mono>
                  #{tagFilter}
                </Badge>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setPage(1);
                setSearch('');
                setStatus('non_archived');
                setCategory('all');
                setPriority('all');
                setTagFilter('');
              }}
              className="inline-flex items-center gap-1 text-xs text-[#8EB4F7] hover:underline cursor-pointer"
            >
              <X className="h-3 w-3" />
              <span>Reset filters</span>
            </button>
          </div>
        )}
      </Panel>

      {error && (
        <NoticeBanner tone="danger" title="Failed to load investigations" role="alert">
          {error}
        </NoticeBanner>
      )}

      {/* Workspace Directory */}
      {loading && !result ? (
        <Panel>
          <p className="text-xs text-[#808DA3] py-4">Loading workspace directory…</p>
        </Panel>
      ) : !result || result.items.length === 0 ? (
        <EmptyState
          compact
          icon={<FolderKanban className="h-5 w-5" />}
          title="No investigations match the current filters"
          description="Create a new investigation workspace or reset your status and search filters to view archived or other cases."
          action={
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
            >
              Create Investigation
            </Button>
          }
        />
      ) : (
        <Panel
          noPadding
          title={`Case Directory (${result.total})`}
          subtitle="Select any case to open its workspace, or use row controls to edit, duplicate, archive, or delete."
        >
          <div className="divide-y divide-[#1E2634]">
            {result.items.map((inv) => {
              const isArchived = inv.status === 'archived';
              return (
                <div
                  key={inv.id}
                  className={`relative flex flex-col lg:flex-row lg:items-center justify-between gap-4 px-5 py-4 transition-colors ${
                    isArchived
                      ? 'bg-[#0F131B]/75 opacity-80 hover:opacity-100 hover:bg-[#141A24]'
                      : 'hover:bg-[#171F2D]/80'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute inset-y-2.5 left-0 w-[3px] rounded-r-full ${
                      STATUS_STRIPE[inv.status] ?? 'bg-[#64748B]'
                    }`}
                  />

                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(`/investigations/${inv.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(`/investigations/${inv.id}`);
                      }
                    }}
                    className="min-w-0 flex-1 space-y-1.5 cursor-pointer focus-visible:outline-none"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        dir="auto"
                        className="text-[15px] font-semibold text-[#F1F3F6] hover:text-[#98BDF8] transition-colors"
                      >
                        {inv.title}
                      </h2>
                      {inv.isDemo && (
                        <Badge tone="warning" dot>
                          FICTIONAL DEMO
                        </Badge>
                      )}
                      <Badge tone={statusTone(inv.status)} dot>
                        {inv.status.replace('_', ' ')}
                      </Badge>
                      <Badge tone={priorityTone(inv.priority)} mono>
                        {inv.priority}
                      </Badge>
                      <span className="text-xs text-[#7E8BA1]">
                        {formatCategoryLabel(inv.category)}
                      </span>
                    </div>

                    {inv.description && (
                      <p
                        dir="auto"
                        className="text-xs text-[#98A6BC] line-clamp-2 max-w-3xl leading-relaxed"
                      >
                        {inv.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-xs">
                      <span className="font-mono text-[11px] tabular-nums text-[#A4B2C7]">
                        {inv.evidenceCount} evidence · {inv.entityCount} entities · {inv.eventCount}{' '}
                        events · {inv.noteCount} notes
                      </span>
                      {inv.unresolvedInconsistencyCount > 0 && (
                        <Badge tone="danger" dot>
                          {inv.unresolvedInconsistencyCount} open flag
                          {inv.unresolvedInconsistencyCount === 1 ? '' : 's'}
                        </Badge>
                      )}
                      <span className="text-[11.5px] text-[#7B889E]">
                        Updated {formatRelativeTime(inv.updatedAt)}
                      </span>
                      {inv.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {inv.tags.map((tag) => (
                            <button
                              key={tag.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPage(1);
                                setTagFilter(tag.name);
                              }}
                              className="rounded-[4px] border border-[#283347] bg-[#141B26] px-1.5 py-0.5 font-mono text-[10.5px] text-[#A2AFC3] hover:border-[#6C9BF2]/50 hover:text-[#F1F3F6] cursor-pointer"
                            >
                              #{tag.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <div className="w-32">
                      <ProgressBar value={inv.progress} />
                    </div>
                    <div className="flex items-center gap-1 border-l border-[#222B3B] pl-3">
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={`Edit ${inv.title}`}
                        title="Edit metadata"
                        onClick={() => {
                          setEditing(inv);
                          setModalOpen(true);
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={`Duplicate ${inv.title}`}
                        title="Duplicate case"
                        disabled={busyAction}
                        onClick={() => void handleDuplicate(inv)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={
                          isArchived ? `Reopen ${inv.title}` : `Archive ${inv.title}`
                        }
                        title={isArchived ? 'Reopen case' : 'Archive case'}
                        disabled={busyAction}
                        onClick={() => void handleArchiveToggle(inv)}
                      >
                        {isArchived ? (
                          <ArchiveRestore className="h-3.5 w-3.5 text-[#6FD6B2]" />
                        ) : (
                          <Archive className="h-3.5 w-3.5" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={`Delete ${inv.title}`}
                        title="Delete permanently"
                        onClick={() => setDeleting(inv)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#F3969E]" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {result.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#1E2634] bg-[#10151E] px-4 py-3 text-xs text-[#919EB3]">
              <span className="font-mono tabular-nums">
                Page {result.page} of {result.totalPages} ({result.total} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={page >= result.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Panel>
      )}

      <InvestigationFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        existing={editing}
        onSaved={() => void load()}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleDeleteConfirm}
        loading={busyAction}
        title="Delete Investigation Permanently"
        description="This permanently removes the investigation, all associated notes, and scoped records. The deletion itself remains recorded in the global audit log."
        confirmLabel="Delete Permanently"
        requireTypedMatch={deleting?.title}
      />
    </div>
  );
}
