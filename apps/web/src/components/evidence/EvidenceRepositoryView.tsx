import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileSearch,
  FileText,
  Image as ImageIcon,
  Mail,
  Plus,
  Search,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import {
  EVIDENCE_PROCESSING_STATUSES,
  EVIDENCE_TYPES,
  formatCategoryLabel,
  formatFileSize,
  type EvidenceSummary,
  type EvidenceType,
  type InvestigationSummary,
  type PaginatedResult,
} from '@obscura/shared';
import {
  Badge,
  Button,
  CopyableHash,
  EmptyState,
  Input,
  Panel,
  Select,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { formatRelativeTime } from '../../lib/presenters.js';
import { EvidenceInspector } from './EvidenceInspector.js';
import { EvidenceUploadModal } from './EvidenceUploadModal.js';

interface EvidenceRepositoryViewProps {
  investigationId?: string;
  initialInvestigationId?: string;
  onEvidenceMutated?: () => void;
}

function EvidenceTypeIcon({ type }: { type: EvidenceType }) {
  switch (type) {
    case 'image':
      return <ImageIcon className="h-3.5 w-3.5 text-[#8B7CF6]" />;
    case 'email':
    case 'message':
      return <Mail className="h-3.5 w-3.5 text-[#5B8DEF]" />;
    case 'dataset':
      return <Table2 className="h-3.5 w-3.5 text-[#3FA87B]" />;
    default:
      return <FileText className="h-3.5 w-3.5 text-[#8B97AB]" />;
  }
}

const SORT_OPTIONS: SelectOption[] = [
  { value: 'importedAt', label: 'Imported' },
  { value: 'updatedAt', label: 'Updated' },
  { value: 'title', label: 'Title' },
  { value: 'fileSize', label: 'File Size' },
];

export function EvidenceRepositoryView({
  investigationId,
  initialInvestigationId,
  onEvidenceMutated,
}: EvidenceRepositoryViewProps) {
  const [result, setResult] = useState<PaginatedResult<EvidenceSummary> | null>(null);
  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [invFilter, setInvFilter] = useState(investigationId ?? initialInvestigationId ?? 'all');
  const [search, setSearch] = useState('');
  const [evidenceType, setEvidenceType] = useState('all');
  const [processingStatus, setProcessingStatus] = useState('all');
  const [tagFilter, setTagFilter] = useState('');
  const [sortBy, setSortBy] = useState('importedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState<{ id: string; investigationId: string } | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);

  const typeOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Evidence Types' },
      ...EVIDENCE_TYPES.map((t) => ({ value: t, label: formatCategoryLabel(t) })),
    ],
    [],
  );

  const statusOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Processing States' },
      ...EVIDENCE_PROCESSING_STATUSES.map((s) => ({
        value: s,
        label: s.charAt(0).toUpperCase() + s.slice(1),
      })),
    ],
    [],
  );

  const invOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Investigations' },
      ...investigations.map((i) => ({ value: i.id, label: i.title })),
    ],
    [investigations],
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
      const res = await api.evidence.list({
        investigationId: targetInv,
        search: search.trim() || undefined,
        evidenceType,
        processingStatus,
        tag: tagFilter.trim() || undefined,
        sortBy,
        sortOrder,
        page,
        pageSize: 20,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load evidence repository.');
    } finally {
      setLoading(false);
    }
  }, [
    evidenceType,
    invFilter,
    investigationId,
    page,
    processingStatus,
    search,
    sortBy,
    sortOrder,
    tagFilter,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  const canImport = Boolean(investigationId) || investigations.length > 0;

  return (
    <div className="space-y-4">
      {/* Filter & Import Toolbar */}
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
                placeholder="Search evidence titles, filenames, SHA-256 digests, notes, or extracted text…"
                className="pl-8"
              />
            </div>

            <Button
              variant="primary"
              size="sm"
              disabled={!canImport}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setUploadOpen(true)}
            >
              Import Evidence
            </Button>
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              investigationId ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
            } gap-2.5`}
          >
            {!investigationId && (
              <Select
                aria-label="Filter by investigation"
                value={invFilter}
                options={invOptions}
                onChange={(val) => {
                  setPage(1);
                  setInvFilter(val);
                }}
              />
            )}

            <Select
              aria-label="Filter by evidence type"
              value={evidenceType}
              options={typeOptions}
              onChange={(val) => {
                setPage(1);
                setEvidenceType(val);
              }}
            />

            <Select
              aria-label="Filter by processing status"
              value={processingStatus}
              options={statusOptions}
              onChange={(val) => {
                setPage(1);
                setProcessingStatus(val);
              }}
            />

            <div className="flex gap-1.5">
              <div className="flex-1 min-w-0">
                <Select
                  aria-label="Sort evidence"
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

      {/* Split-Pane Evidence Table + Inspector */}
      <div className={`grid grid-cols-1 ${selected ? 'xl:grid-cols-12' : ''} gap-5 items-start`}>
        <div className={selected ? 'xl:col-span-7' : ''}>
          <Panel
            noPadding
            title={result ? `Evidence Items (${result.total})` : 'Evidence Items'}
            subtitle="Select any item to open the forensic Evidence Inspector."
          >
            {loading && !result ? (
              <div className="p-6 text-xs text-[#808DA3]">Loading evidence repository…</div>
            ) : !result || result.items.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  compact
                  icon={<FileSearch className="h-5 w-5" />}
                  title="No evidence records found"
                  description={
                    canImport
                      ? 'Import files (documents, images, emails, CSV/JSON datasets, PDFs) with SHA-256 verification or log manual records with provenance metadata.'
                      : 'Create an investigation first before importing evidence.'
                  }
                  action={
                    canImport ? (
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<Plus className="h-3.5 w-3.5" />}
                        onClick={() => setUploadOpen(true)}
                      >
                        Import First Evidence Item
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#202938] bg-[#10151E] text-[11px] font-medium text-[#8B98AE]">
                        <th className="py-2.5 px-4 font-medium">Evidence Item</th>
                        {!investigationId && <th className="py-2.5 px-3 font-medium">Case</th>}
                        <th className="py-2.5 px-3 font-medium">Category</th>
                        <th className="py-2.5 px-3 font-medium">SHA-256 / Size</th>
                        <th className="py-2.5 px-3 font-medium text-right">Links</th>
                        <th className="py-2.5 px-4 font-medium text-right">Imported</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.items.map((item) => {
                        const isSelected = selected?.id === item.id;
                        return (
                          <tr
                            key={item.id}
                            tabIndex={0}
                            onClick={() =>
                              setSelected({ id: item.id, investigationId: item.investigationId })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelected({ id: item.id, investigationId: item.investigationId });
                              }
                            }}
                            className={`border-b border-[#1D2533] last:border-b-0 transition-colors cursor-pointer focus:outline-none focus:bg-[#1A2538] ${
                              isSelected ? 'bg-[#1A2538]' : 'hover:bg-[#171F2D]'
                            }`}
                          >
                            <td className="obscura-table-cell py-3 px-4">
                              <div className="flex items-start gap-2.5">
                                <span className="mt-0.5 shrink-0">
                                  <EvidenceTypeIcon type={item.evidenceType} />
                                </span>
                                <div className="min-w-0">
                                  <p
                                    dir="auto"
                                    className="text-[13px] font-semibold text-[#F1F3F6] truncate max-w-[270px]"
                                  >
                                    {item.title}
                                  </p>
                                  <p
                                    dir="auto"
                                    className="text-[11.5px] text-[#8391A7] truncate max-w-[270px]"
                                  >
                                    {item.originalFilename ?? item.source ?? 'Manual record'}
                                  </p>
                                  {item.tags.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1">
                                      {item.tags.slice(0, 3).map((tag) => (
                                        <button
                                          key={tag.id}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setPage(1);
                                            setTagFilter(tag.name);
                                          }}
                                          className="rounded-[4px] border border-[#283347] bg-[#141B26] px-1.5 py-0.5 font-mono text-[10px] text-[#A4B2C7] hover:border-[#6C9BF2]/50 cursor-pointer"
                                        >
                                          #{tag.name}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>

                            {!investigationId && (
                              <td
                                dir="auto"
                                className="obscura-table-cell py-3 px-3 text-xs text-[#A7B4C7] max-w-[170px] truncate"
                              >
                                {item.investigationTitle}
                              </td>
                            )}

                            <td className="obscura-table-cell py-3 px-3">
                              <div className="flex flex-col items-start gap-1">
                                <Badge tone="neutral">
                                  {formatCategoryLabel(item.evidenceType)}
                                </Badge>
                                {item.duplicateCount > 0 && (
                                  <Badge tone="warning" dot>
                                    Duplicate Hash
                                  </Badge>
                                )}
                              </div>
                            </td>

                            <td className="obscura-table-cell py-3 px-3">
                              {item.sha256Hash ? (
                                <CopyableHash
                                  hash={item.sha256Hash}
                                  truncate={10}
                                  verified={item.processingStatus === 'completed'}
                                />
                              ) : (
                                <span className="text-[11px] text-[#7D8A9F]">No binary digest</span>
                              )}
                              <p className="mt-1 font-mono text-[10.5px] text-[#7E8CA2]">
                                {formatFileSize(item.fileSize)}
                              </p>
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono text-[11px] tabular-nums text-[#8F9CB1] whitespace-nowrap">
                              {item.relatedEntityCount}E · {item.relatedEventCount}T
                            </td>

                            <td className="py-2.5 px-4 text-right text-[11px] text-[#7D8A9F] whitespace-nowrap">
                              {formatRelativeTime(item.importedAt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {result.totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-[#1A202C] bg-[#0B0E13] px-4 py-2.5 text-xs text-[#8390A6]">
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
              </>
            )}
          </Panel>
        </div>

        {selected && (
          <div className="xl:col-span-5">
            <EvidenceInspector
              investigationId={selected.investigationId}
              evidenceId={selected.id}
              onClose={() => setSelected(null)}
              onChanged={() => {
                void load();
                onEvidenceMutated?.();
              }}
              onDeleted={() => {
                setSelected(null);
                void load();
                onEvidenceMutated?.();
              }}
              onSelectEvidence={(nextId) =>
                setSelected({ id: nextId, investigationId: selected.investigationId })
              }
            />
          </div>
        )}
      </div>

      <EvidenceUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        investigationId={investigationId}
        investigations={investigations}
        onImported={(created) => {
          setSelected({ id: created.id, investigationId: created.investigationId });
          void load();
          onEvidenceMutated?.();
        }}
      />
    </div>
  );
}
