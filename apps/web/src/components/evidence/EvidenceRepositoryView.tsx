import { useCallback, useEffect, useState } from 'react';
import {
  FilePlus2,
  FileText,
  Globe,
  Image as ImageIcon,
  Mail,
  Music,
  PenLine,
  Table2,
  Video,
  type LucideIcon,
} from 'lucide-react';
import {
  EVIDENCE_TYPES,
  formatCategoryLabel,
  formatFileSize,
  type EvidenceSummary,
  type EvidenceType,
  type PaginatedResult,
} from '@obscura/shared';
import { Badge, Button, EmptyState, Panel, Select } from '@obscura/ui';
import { api } from '../../api/client.js';
import { errorText } from '../../lib/notify.js';
import { formatRelativeTime, plural } from '../../lib/presenters.js';
import { useParam } from '../../lib/use-param.js';
import { LoadError, LoadingLine } from '../CaseSection.js';
import { Pager } from '../Pager.js';
import {
  FilterSummary,
  RecordRow,
  SearchBox,
  SortControl,
  SplitView,
  type SortOrder,
} from '../RecordList.js';
import { EvidenceInspector } from './EvidenceInspector.js';
import { EvidenceUploadModal } from './EvidenceUploadModal.js';

const TYPE_ICONS: Record<EvidenceType, LucideIcon> = {
  document: FileText,
  image: ImageIcon,
  video: Video,
  audio: Music,
  email: Mail,
  message: Mail,
  text: FileText,
  dataset: Table2,
  web_reference: Globe,
  manual_record: PenLine,
};

const TYPE_OPTIONS = [
  { value: 'all', label: 'Any kind' },
  ...EVIDENCE_TYPES.map((value) => ({ value, label: formatCategoryLabel(value) })),
];
const READ_OPTIONS = [
  { value: 'all', label: 'In any state' },
  { value: 'completed', label: 'Read' },
  { value: 'failed', label: 'Could not be read' },
  { value: 'processing', label: 'Being read' },
  { value: 'pending', label: 'Waiting' },
];
const SORT_OPTIONS = [
  { value: 'importedAt', label: 'Date added' },
  { value: 'updatedAt', label: 'Last changed' },
  { value: 'title', label: 'Name' },
  { value: 'fileSize', label: 'Size' },
];
const NO_FILTERS = { search: '', evidenceType: 'all', processingStatus: 'all', tag: '' };

export function EvidenceRepositoryView({ investigationId }: { investigationId: string }) {
  const [selectedId, select] = useParam('evidenceId');
  const [result, setResult] = useState<PaginatedResult<EvidenceSummary> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sortBy, setSortBy] = useState('importedAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.evidence.list({
        investigationId,
        search: filters.search.trim() || undefined,
        evidenceType: filters.evidenceType,
        processingStatus: filters.processingStatus,
        tag: filters.tag || undefined,
        sortBy,
        sortOrder,
        page,
        pageSize: 20,
      });
      if (res.items.length === 0 && page > 1) setPage(Math.max(1, res.totalPages));
      setResult(res);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [filters, investigationId, page, sortBy, sortOrder]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  const filter = (change: Partial<typeof NO_FILTERS>) => {
    setPage(1);
    setFilters((prev) => ({ ...prev, ...change }));
  };
  const filtered = Object.entries(NO_FILTERS).some(
    ([key, value]) => filters[key as keyof typeof NO_FILTERS].trim() !== value,
  );
  const addButton = (
    <Button
      variant="primary"
      leftIcon={<FilePlus2 className="h-4 w-4" />}
      onClick={() => setAdding(true)}
    >
      Add evidence
    </Button>
  );

  const list = (
    <div className="space-y-4">
      {error && <LoadError message={error} onRetry={() => void load()} />}
      {!result && !error && <LoadingLine>Loading evidence</LoadingLine>}
      {result && result.items.length > 0 && (
        <Panel noPadding>
          <ul>
            {result.items.map((item) => {
              const Icon = TYPE_ICONS[item.evidenceType] ?? FileText;
              const links = item.relatedEntityCount + item.relatedEventCount;
              return (
                <RecordRow
                  key={item.id}
                  selected={item.id === selectedId}
                  onSelect={() => select(item.id)}
                  icon={<Icon className="h-4 w-4" />}
                  title={item.title}
                  meta={[
                    formatCategoryLabel(item.evidenceType),
                    item.source,
                    item.hasFile && formatFileSize(item.fileSize),
                    links > 0 && plural(links, 'link'),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  badges={
                    item.duplicateCount > 0 || item.processingStatus === 'failed' ? (
                      <>
                        {item.duplicateCount > 0 && <Badge tone="warning">Same file twice</Badge>}
                        {item.processingStatus === 'failed' && (
                          <Badge tone="danger">Could not be read</Badge>
                        )}
                      </>
                    ) : undefined
                  }
                  trailing={formatRelativeTime(item.importedAt)}
                />
              );
            })}
          </ul>
          <Pager page={result.page} totalPages={result.totalPages} onPage={setPage} />
        </Panel>
      )}
      {result && result.items.length === 0 && filtered && (
        <p className="py-8 text-sm text-soft">No evidence fits these filters.</p>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {result && result.total === 0 && !filtered ? (
        <Panel>
          <EmptyState
            icon={<FilePlus2 className="h-5 w-5" />}
            title="Nothing has been added yet"
            description="Add a document, picture, email, spreadsheet or PDF, or write down something you saw or were told."
            action={addButton}
          />
        </Panel>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <SearchBox
              className="min-w-0 flex-[1_1_18rem]"
              label="Find by name, contents, source or note"
              value={filters.search}
              onChange={(search) => filter({ search })}
            />
            {addButton}
          </div>
          <div className="grid grid-cols-2 gap-2 lg:max-w-2xl lg:grid-cols-3">
            <Select
              aria-label="Kind"
              value={filters.evidenceType}
              options={TYPE_OPTIONS}
              onChange={(evidenceType) => filter({ evidenceType })}
            />
            <Select
              aria-label="State"
              value={filters.processingStatus}
              options={READ_OPTIONS}
              onChange={(processingStatus) => filter({ processingStatus })}
            />
            <div className="col-span-2 lg:col-span-1">
              <SortControl
                value={sortBy}
                order={sortOrder}
                options={SORT_OPTIONS}
                onChange={setSortBy}
                onOrder={setSortOrder}
              />
            </div>
          </div>
          {filtered && result && (
            <FilterSummary
              text={plural(result.total, 'item fits', 'items fit')}
              tag={filters.tag}
              onClear={() => filter(NO_FILTERS)}
            />
          )}
          <SplitView
 detailId={selectedId}
            list={list}
            detail={
              selectedId && (
                <EvidenceInspector
                  key={selectedId}
                  investigationId={investigationId}
                  evidenceId={selectedId}
                  onClose={() => select(null)}
                  onChanged={() => void load()}
                  onDeleted={() => {
                    select(null);
                    void load();
                  }}
                  onSelectEvidence={select}
                  onSelectTag={(tag) => filter({ tag })}
                />
              )
            }
          />
        </>
      )}

      <EvidenceUploadModal
        open={adding}
        onClose={() => setAdding(false)}
        investigationId={investigationId}
        onImported={(created) => {
          select(created.id);
          void load();
        }}
      />
    </div>
  );
}
