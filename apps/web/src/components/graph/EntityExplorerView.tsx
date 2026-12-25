import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Edit3,
  GitFork,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  CONFIDENCE_LEVELS,
  ENTITY_TYPES,
  formatCategoryLabel,
  type EntityDetail,
  type EntitySummary,
  type InvestigationSummary,
  type PaginatedResult,
} from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  Panel,
  Select,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { formatRelativeTime } from '../../lib/presenters.js';
import { useToastStore } from '../../stores/ui-store.js';
import { AuditEventRow } from '../AuditEventRow.js';
import { EntityFormModal } from './EntityFormModal.js';
import { ENTITY_VISUALS, formatRelationshipLabel } from './graph-palette.js';

interface EntityExplorerViewProps {
  investigationId?: string;
  initialInvestigationId?: string;
  onInspectInGraph?: (entityId: string) => void;
  onEntityMutated?: () => void;
}

const SORT_OPTIONS: SelectOption[] = [
  { value: 'updatedAt', label: 'Updated' },
  { value: 'name', label: 'Name' },
  { value: 'entityType', label: 'Entity Type' },
  { value: 'createdAt', label: 'Created' },
];

export function EntityExplorerView({
  investigationId,
  initialInvestigationId,
  onInspectInGraph,
  onEntityMutated,
}: EntityExplorerViewProps) {
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);

  const [result, setResult] = useState<PaginatedResult<EntitySummary> | null>(null);
  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [invFilter, setInvFilter] = useState(investigationId ?? initialInvestigationId ?? 'all');
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState('all');
  const [confidence, setConfidence] = useState('all');
  const [tagFilter, setTagFilter] = useState('');
  const [sortBy, setSortBy] = useState('updatedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [selectedDetail, setSelectedDetail] = useState<EntityDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EntitySummary | null>(null);
  const [deleting, setDeleting] = useState<EntitySummary | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  const invOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Investigations' },
      ...investigations.map((i) => ({ value: i.id, label: i.title })),
    ],
    [investigations],
  );
  const typeOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Node Types' },
      ...ENTITY_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    ],
    [],
  );
  const confOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Confidence' },
      ...CONFIDENCE_LEVELS.map((c) => ({ value: c, label: formatCategoryLabel(c) })),
    ],
    [],
  );

  useEffect(() => {
    if (investigationId) {
      setInvFilter(investigationId);
      return;
    }
    if (initialInvestigationId) {
      setInvFilter(initialInvestigationId);
    }
    api.investigations
      .list({ status: 'all', pageSize: 100 })
      .then((res) => setInvestigations(res.items))
      .catch(() => setInvestigations([]));
  }, [investigationId, initialInvestigationId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const targetInv = investigationId ?? (invFilter !== 'all' ? invFilter : undefined);
      const res = await api.entities.list({
        investigationId: targetInv,
        search: search.trim() || undefined,
        entityType,
        confidence,
        tag: tagFilter.trim() || undefined,
        sortBy,
        sortOrder,
        page,
        pageSize: 20,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load entities.');
    } finally {
      setLoading(false);
    }
  }, [confidence, entityType, invFilter, investigationId, page, search, sortBy, sortOrder, tagFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  const openEntityDetail = async (item: EntitySummary) => {
    setLoadingDetail(true);
    try {
      const detail = await api.entities.get(item.investigationId, item.id);
      setSelectedDetail(detail);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Unable to load entity',
        description: err instanceof ApiClientError ? err.message : 'Fetch failed.',
      });
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      await api.entities.remove(deleting.investigationId, deleting.id);
      if (selectedDetail?.id === deleting.id) setSelectedDetail(null);
      setDeleting(null);
      await load();
      onEntityMutated?.();
      pushToast({ tone: 'warning', title: 'Entity deleted' });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Deletion failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to remove entity.',
      });
    } finally {
      setBusyDelete(false);
    }
  };

  const canCreate = Boolean(investigationId) || investigations.length > 0;

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-[#667387] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
                placeholder="Search entity names, aliases, or descriptions…"
                className="pl-8"
              />
            </div>

            <Button
              variant="primary"
              size="sm"
              disabled={!canCreate}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
            >
              Add Entity
            </Button>
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              investigationId ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
            } gap-2.5`}
          >
            {!investigationId && (
              <Select
                aria-label="Filter entities by investigation"
                value={invFilter}
                options={invOptions}
                onChange={(val) => {
                  setPage(1);
                  setInvFilter(val);
                }}
              />
            )}
            <Select
              aria-label="Filter by entity type"
              value={entityType}
              options={typeOptions}
              onChange={(val) => {
                setPage(1);
                setEntityType(val);
              }}
            />
            <Select
              aria-label="Filter by confidence"
              value={confidence}
              options={confOptions}
              onChange={(val) => {
                setPage(1);
                setConfidence(val);
              }}
            />
            <div className="flex gap-1.5">
              <div className="flex-1 min-w-0">
                <Select
                  aria-label="Sort entities"
                  value={sortBy}
                  options={SORT_OPTIONS}
                  onChange={setSortBy}
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="h-9 w-9 px-0 font-mono shrink-0"
                aria-label={`Toggle sort direction (currently ${sortOrder})`}
                onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              >
                {sortOrder === 'desc' ? '↓' : '↑'}
              </Button>
            </div>
          </div>
        </div>

        {tagFilter && (
          <div className="mt-2.5 flex items-center gap-2 text-xs text-[#8C99AE]">
            <span>Active tag filter:</span>
            <Badge tone="info" mono>
              #{tagFilter}
            </Badge>
            <button
              type="button"
              onClick={() => {
                setPage(1);
                setTagFilter('');
              }}
              className="text-[#8CB2F8] hover:underline cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
      </Panel>

      {error && (
        <div
          role="alert"
          className="rounded-[6px] border border-[#DC5B66]/45 bg-[#DC5B66]/10 px-4 py-3 text-xs text-[#F39AA2]"
        >
          {error}
        </div>
      )}

      <div className={`grid grid-cols-1 ${selectedDetail ? 'xl:grid-cols-12' : ''} gap-4 items-start`}>
        <div className={selectedDetail ? 'xl:col-span-7' : ''}>
          <Panel
            noPadding
            title={result ? `Entities (${result.total})` : 'Entities'}
            subtitle="Select an entity to inspect its attributes, relationships, linked evidence, and audit log."
          >
            {loading && !result ? (
              <div className="p-8 text-xs text-[#707D92]">Loading entity registry…</div>
            ) : !result || result.items.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  compact
                  icon={<Users className="h-5 w-5" />}
                  title="No entities recorded"
                  description="Create typed entities (people, organizations, locations, devices, vessels, accounts) to map relationships in the graph engine."
                  action={
                    canCreate ? (
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<Plus className="h-3.5 w-3.5" />}
                        onClick={() => {
                          setEditing(null);
                          setModalOpen(true);
                        }}
                      >
                        Create First Entity
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#202938] bg-[#10151E] text-[11px] font-medium text-[#8B98AE]">
                      <th className="py-2.5 px-4 font-medium">Entity</th>
                      {!investigationId && <th className="py-2.5 px-3 font-medium">Case</th>}
                      <th className="py-2.5 px-3 font-medium">Type</th>
                      <th className="py-2.5 px-3 font-medium text-right">Links</th>
                      <th className="py-2.5 px-3 font-medium text-right">Evidence</th>
                      <th className="py-2.5 px-4 font-medium text-right">Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.map((item) => {
                      const vis = ENTITY_VISUALS[item.entityType] ?? ENTITY_VISUALS.person;
                      const active = selectedDetail?.id === item.id;
                      return (
                        <tr
                          key={item.id}
                          tabIndex={0}
                          onClick={() => void openEntityDetail(item)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void openEntityDetail(item);
                            }
                          }}
                          className={`border-b border-[#1D2533] last:border-b-0 transition-colors cursor-pointer focus:outline-none focus:bg-[#1A2538] ${
                            active ? 'bg-[#1A2538]' : 'hover:bg-[#171F2D]'
                          }`}
                        >
                          <td className="obscura-table-cell py-3 px-4">
                            <p dir="auto" className="text-[13px] font-semibold text-[#F1F3F6]">
                              {item.name}
                            </p>
                            {item.aliases.length > 0 && (
                              <p
                                dir="auto"
                                className="text-[11.5px] text-[#8391A7] truncate max-w-[260px]"
                              >
                                aka {item.aliases.join(', ')}
                              </p>
                            )}
                            {item.tags.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {item.tags.slice(0, 3).map((tag) => (
                                  <button
                                    key={tag.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPage(1);
                                      setTagFilter(tag.name);
                                    }}
                                    className="rounded-[3px] border border-[#252E3F] bg-[#131823] px-1 py-0.5 font-mono text-[9.5px] text-[#9AA6BA] cursor-pointer"
                                  >
                                    #{tag.name}
                                  </button>
                                ))}
                              </div>
                            )}
                          </td>
                          {!investigationId && (
                            <td className="py-2.5 px-3 text-xs text-[#98A4B9] max-w-[160px] truncate">
                              {item.investigationTitle}
                            </td>
                          )}
                          <td className="py-2.5 px-3">
                            <span
                              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#242E40] px-1.5 py-0.5 font-mono text-[10px]"
                              style={{ backgroundColor: vis.bg, color: vis.color }}
                            >
                              {vis.code} · {vis.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-[#8CB2F8]">
                            {item.degree}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-[#9BA7BA]">
                            {item.linkedEvidenceCount}
                          </td>
                          <td className="py-2.5 px-4 text-right text-[11px] text-[#7D8A9F] whitespace-nowrap">
                            {formatRelativeTime(item.updatedAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        {selectedDetail && (
          <div className="xl:col-span-5">
            <Panel
              title={selectedDetail.name}
              subtitle={`${formatCategoryLabel(selectedDetail.entityType)} · ${selectedDetail.investigationTitle}`}
              actions={
                <div className="flex items-center gap-1">
                  <Button
                    variant="secondary"
                    size="xs"
                    leftIcon={<GitFork className="h-3.5 w-3.5" />}
                    onClick={() => {
                      if (onInspectInGraph) {
                        onInspectInGraph(selectedDetail.id);
                      } else {
                        navigate(
                          `/graph?investigationId=${selectedDetail.investigationId}&focus=${selectedDetail.id}`,
                        );
                      }
                    }}
                  >
                    Graph
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Edit entity"
                    onClick={() => {
                      setEditing(selectedDetail);
                      setModalOpen(true);
                    }}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Delete entity"
                    onClick={() => setDeleting(selectedDetail)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#EF8B94]" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Close entity inspector"
                    onClick={() => setSelectedDetail(null)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              }
            >
              {loadingDetail ? (
                <p className="text-xs text-[#738096]">Loading entity details…</p>
              ) : (
                <div className="space-y-4 text-xs max-h-[68vh] overflow-y-auto pr-1">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="info" mono>
                      Confidence: {selectedDetail.confidence}
                    </Badge>
                    <Badge tone="neutral" mono>
                      Reliability: {selectedDetail.sourceReliability.replace('_', ' ')}
                    </Badge>
                  </div>

                  {selectedDetail.aliases.length > 0 && (
                    <div>
                      <p className="font-mono text-[10px] uppercase text-[#647084] mb-1">Aliases</p>
                      <div className="flex flex-wrap gap-1">
                        {selectedDetail.aliases.map((alias) => (
                          <Badge key={alias} tone="neutral">
                            {alias}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedDetail.description && (
                    <p className="leading-relaxed text-[#C2CCDC] whitespace-pre-wrap">
                      {selectedDetail.description}
                    </p>
                  )}

                  {Object.keys(selectedDetail.attributes ?? {}).length > 0 && (
                    <div>
                      <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                        Structured Attributes
                      </p>
                      <dl className="rounded-[5px] border border-[#1B2230] bg-[#0B0E13] p-2.5 space-y-1.5">
                        {Object.entries(selectedDetail.attributes).map(([k, v]) => (
                          <div key={k} className="flex justify-between gap-2">
                            <dt className="font-mono text-[11px] text-[#78859A]">{k}</dt>
                            <dd className="text-[#E6EAF0] text-right break-all">{String(v)}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}

                  <div>
                    <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                      Relationships ({selectedDetail.relationships.length})
                    </p>
                    {selectedDetail.relationships.length === 0 ? (
                      <p className="text-[#6B778C]">No graph relationships linked yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {selectedDetail.relationships.map((rel) => (
                          <div
                            key={rel.id}
                            className="rounded-[4px] border border-[#1D2433] bg-[#0B0E13] px-2.5 py-2 flex flex-wrap items-center justify-between gap-2"
                          >
                            <span className="text-[#DCE2EC]">
                              {rel.sourceEntityName}{' '}
                              <span className="font-mono text-[10px] text-[#8CB2F8]">
                                —[{formatRelationshipLabel(rel.relationshipType)}]→
                              </span>{' '}
                              {rel.targetEntityName}
                            </span>
                            <Badge tone="neutral" mono>
                              {rel.supportingEvidence.length} ev
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                      Linked Evidence ({selectedDetail.linkedEvidence.length})
                    </p>
                    {selectedDetail.linkedEvidence.length === 0 ? (
                      <p className="text-[#6B778C]">No evidence linked directly to this entity.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {selectedDetail.linkedEvidence.map((ev) => (
                          <div
                            key={ev.id}
                            className="rounded-[4px] border border-[#1D2433] bg-[#0B0E13] px-2.5 py-1.5 flex items-center justify-between gap-2"
                          >
                            <span className="truncate text-[#E6EAF0]">{ev.title}</span>
                            <Badge tone="neutral" mono>
                              {formatCategoryLabel(ev.evidenceType)}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {selectedDetail.auditHistory.length > 0 && (
                    <div>
                      <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                        Entity Audit History
                      </p>
                      <div className="rounded-[5px] border border-[#1A212E] overflow-hidden">
                        {selectedDetail.auditHistory.slice(0, 5).map((evt) => (
                          <AuditEventRow key={evt.id} event={evt} />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Panel>
          </div>
        )}
      </div>

      <EntityFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        investigationId={investigationId}
        investigations={investigations}
        existing={editing}
        onSaved={(saved) => {
          setSelectedDetail(saved);
          void load();
          onEntityMutated?.();
        }}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        loading={busyDelete}
        title="Delete Entity"
        description="Removes this entity and any connected relationship edges. Linked evidence files remain untouched."
        confirmLabel="Delete Entity"
      />
    </div>
  );
}
