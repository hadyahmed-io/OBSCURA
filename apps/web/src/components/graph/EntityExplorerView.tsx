import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Network, Pencil, Trash2, UserPlus, X } from 'lucide-react';
import {
  formatCategoryLabel,
  type EntityDetail,
  type EntitySummary,
  type PaginatedResult,
} from '@obscura/shared';
import { Badge, Button, ConfirmDialog, EmptyState, Panel, Select } from '@obscura/ui';
import { api } from '../../api/client.js';
import {
  CONFIDENCE_LABELS,
  labelOptions,
  RELATION_LABELS,
  RELIABILITY_LABELS,
} from '../../lib/labels.js';
import { errorText, notifyDone, notifyFailed } from '../../lib/notify.js';
import { plural } from '../../lib/presenters.js';
import { useParam } from '../../lib/use-param.js';
import { AuditEventRow } from '../AuditEventRow.js';
import { LoadError, LoadingLine } from '../CaseSection.js';
import { Pager } from '../Pager.js';
import {
  Facts,
  FilterSummary,
  RecordRow,
  SearchBox,
  SortControl,
  SplitView,
  type SortOrder,
} from '../RecordList.js';
import { EntityFormModal } from './EntityFormModal.js';
import { ENTITY_TYPE_OPTIONS, ENTITY_VISUALS } from './graph-palette.js';

const SORT_OPTIONS = [
  { value: 'updatedAt', label: 'Last changed' },
  { value: 'createdAt', label: 'Date added' },
  { value: 'name', label: 'Name' },
  { value: 'entityType', label: 'Kind' },
];
const NO_FILTERS = { search: '', entityType: 'all', confidence: 'all', tag: '' };

function EntityReader({
  investigationId,
  entityId,
  revision,
  onClose,
  onEdit,
  onDelete,
  onSelect,
  onSelectTag,
}: {
  investigationId: string;
  entityId: string;
  revision: number;
  onClose: () => void;
  onEdit: (entity: EntityDetail) => void;
  onDelete: (entity: EntityDetail) => void;
  onSelect: (id: string) => void;
  onSelectTag: (name: string) => void;
}) {
  const [detail, setDetail] = useState<EntityDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setDetail(await api.entities.get(investigationId, entityId));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [entityId, investigationId]);
  useEffect(() => void load(), [load, revision]);

  const back = (
    <Button
      variant="ghost"
      size="xs"
      className="mb-3 -ml-2 xl:hidden"
      leftIcon={<ArrowLeft className="h-4 w-4" />}
      onClick={onClose}
    >
      All people and things
    </Button>
  );
  if (!detail) {
    return (
      <div>
        {back}
        {error ? (
          <LoadError message={error} onRetry={() => void load()} />
        ) : (
          <LoadingLine>Loading</LoadingLine>
        )}
      </div>
    );
  }

  const { icon: Icon, label } = ENTITY_VISUALS[detail.entityType] ?? ENTITY_VISUALS.person;
  const iconButton = 'w-8 px-0';
  return (
    <article>
      {back}
      <Panel>
        <header className="flex items-start gap-3">
          <Icon aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <h2 dir="auto" className="text-lg font-bold break-words">
              {detail.name}
            </h2>
            {detail.aliases.length > 0 && (
              <p dir="auto" className="text-xs text-soft">
                Also known as {detail.aliases.join(', ')}
              </p>
            )}
          </div>
          <div className="-mt-1 -mr-1 flex shrink-0">
            <Link
              to={`/graph?investigationId=${investigationId}&focus=${detail.id}`}
              aria-label="Show on the map of connections"
              title="Show on the map of connections"
              className="flex h-8 w-8 items-center justify-center rounded-md text-soft hover:bg-raised hover:text-ink"
            >
              <Network className="h-4 w-4" />
            </Link>
            <Button
              variant="ghost"
              size="xs"
              className={iconButton}
              aria-label="Edit"
              title="Edit"
              onClick={() => onEdit(detail)}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className={iconButton}
              aria-label="Delete"
              title="Delete"
              onClick={() => onDelete(detail)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="hidden w-8 px-0 xl:inline-flex"
              aria-label="Close"
              title="Close"
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="mt-5 space-y-7">
          {detail.description && (
            <p dir="auto" className="max-w-[70ch] text-sm whitespace-pre-wrap">
              {detail.description}
            </p>
          )}
          <Facts
            rows={[
              ['Kind', label],
              ['How sure', CONFIDENCE_LABELS[detail.confidence]],
              ['Source', RELIABILITY_LABELS[detail.sourceReliability]],
              ...Object.entries(detail.attributes ?? {}).map(
                ([key, value]) => [formatCategoryLabel(key), String(value ?? '')] as [string, string],
              ),
            ]}
          />

          <section>
            <h3 className="text-base font-semibold">Connections</h3>
            {detail.relationships.length === 0 ? (
              <p className="mt-1 text-sm text-soft">Not connected to anyone or anything yet.</p>
            ) : (
              <ul className="mt-2">
                {detail.relationships.map((rel) => {
                  const outgoing = rel.sourceEntityId === detail.id;
                  const other = outgoing
                    ? { id: rel.targetEntityId, name: rel.targetEntityName }
                    : { id: rel.sourceEntityId, name: rel.sourceEntityName };
                  const link = (
                    <button
                      type="button"
                      dir="auto"
                      onClick={() => onSelect(other.id)}
                      className="text-left font-medium text-accent hover:underline"
                    >
                      {other.name}
                    </button>
                  );
                  return (
                    <li key={rel.id} className="border-t border-line py-2.5 text-sm">
                      {outgoing ? (
                        <>
                          <bdi>{detail.name}</bdi> {RELATION_LABELS[rel.relationshipType]} {link}
                        </>
                      ) : (
                        <>
                          {link} {RELATION_LABELS[rel.relationshipType]} <bdi>{detail.name}</bdi>
                        </>
                      )}
                      <span className="block text-xs text-soft">
                        {rel.supportingEvidence.length === 0
                          ? 'No evidence yet'
                          : `Backed by ${plural(rel.supportingEvidence.length, 'item')} of evidence`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section>
            <h3 className="text-base font-semibold">Evidence</h3>
            {detail.linkedEvidence.length === 0 ? (
              <p className="mt-1 text-sm text-soft">
                No evidence is linked. Links are added from the evidence itself.
              </p>
            ) : (
              <ul className="mt-2">
                {detail.linkedEvidence.map((ev) => (
                  <li key={ev.id} className="border-t border-line py-2.5 text-sm">
                    <Link
                      to={`/evidence?investigationId=${investigationId}&evidenceId=${ev.id}`}
                      dir="auto"
                      className="font-medium text-accent hover:underline"
                    >
                      {ev.title}
                    </Link>
                    <span className="block text-xs text-soft">
                      {formatCategoryLabel(ev.evidenceType)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {detail.tags.length > 0 && (
            <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
              {detail.tags.map((tag) => (
                <li key={tag.id}>
                  <button
                    type="button"
                    onClick={() => onSelectTag(tag.name)}
                    className="h-7 rounded-md bg-raised px-2.5 text-xs text-soft hover:text-ink"
                  >
                    {tag.name}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {detail.auditHistory.length > 0 && (
            <details>
              <summary className="text-base font-semibold">History</summary>
              <div className="-mx-4 mt-2 sm:-mx-5">
                {detail.auditHistory.map((event) => (
                  <AuditEventRow key={event.id} event={event} showCase={false} />
                ))}
              </div>
            </details>
          )}
        </div>
      </Panel>
    </article>
  );
}

export function EntityExplorerView({ investigationId }: { investigationId: string }) {
  const [selectedId, select] = useParam('entityId');
  const [result, setResult] = useState<PaginatedResult<EntitySummary> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sortBy, setSortBy] = useState('updatedAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<{ existing: EntitySummary | null } | null>(null);
  const [deleting, setDeleting] = useState<EntitySummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await api.entities.list({
        investigationId,
        search: filters.search.trim() || undefined,
        entityType: filters.entityType,
        confidence: filters.confidence,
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

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.entities.remove(investigationId, deleting.id);
      notifyDone('Deleted', deleting.name);
      if (selectedId === deleting.id) select(null);
      setDeleting(null);
      await load();
    } catch (err) {
      notifyFailed(`${deleting.name} was not deleted`, err);
    } finally {
      setBusy(false);
    }
  };

  const addButton = (
    <Button
      variant="primary"
      leftIcon={<UserPlus className="h-4 w-4" />}
      onClick={() => setForm({ existing: null })}
    >
      Add person or thing
    </Button>
  );

  const list = (
    <div className="space-y-4">
      {error && <LoadError message={error} onRetry={() => void load()} />}
      {!result && !error && <LoadingLine>Loading people and things</LoadingLine>}
      {result && result.items.length > 0 && (
        <Panel noPadding>
          <ul>
            {result.items.map((item) => {
              const { icon: Icon, label } = ENTITY_VISUALS[item.entityType] ?? ENTITY_VISUALS.person;
              return (
                <RecordRow
                  key={item.id}
                  selected={item.id === selectedId}
                  onSelect={() => select(item.id)}
                  icon={<Icon className="h-4 w-4" />}
                  title={item.name}
                  meta={[label, item.aliases.length > 0 && `also ${item.aliases.join(', ')}`]
                    .filter(Boolean)
                    .join(', ')}
                  badges={
                    item.confidence === 'low' ? <Badge tone="warning">Not sure</Badge> : undefined
                  }
                  trailing={
                    <>
                      <span className="block">{plural(item.degree, 'connection')}</span>
                      <span className="block">{item.linkedEvidenceCount} evidence</span>
                    </>
                  }
                />
              );
            })}
          </ul>
          <Pager page={result.page} totalPages={result.totalPages} onPage={setPage} />
        </Panel>
      )}
      {result && result.items.length === 0 && filtered && (
        <p className="py-8 text-sm text-soft">Nobody and nothing fits these filters.</p>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {result && result.total === 0 && !filtered ? (
        <Panel>
          <EmptyState
            icon={<UserPlus className="h-5 w-5" />}
            title="Nobody and nothing has been added yet"
            description="Add the people, organisations, places, vehicles and accounts in this case. Then you can connect them."
            action={addButton}
          />
        </Panel>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <SearchBox
              className="min-w-0 flex-[1_1_18rem]"
              label="Find by name, other name or description"
              value={filters.search}
              onChange={(search) => filter({ search })}
            />
            {addButton}
          </div>
          <div className="grid grid-cols-2 gap-2 lg:max-w-2xl lg:grid-cols-3">
            <Select
              aria-label="Kind"
              value={filters.entityType}
              options={[{ value: 'all', label: 'Any kind' }, ...ENTITY_TYPE_OPTIONS]}
              onChange={(entityType) => filter({ entityType })}
            />
            <Select
              aria-label="Certainty"
              value={filters.confidence}
              options={[
                { value: 'all', label: 'Any certainty' },
                ...labelOptions(CONFIDENCE_LABELS).map((o) => ({
                  ...o,
                  label: o.value === 'unassessed' ? o.label : `${o.label} certainty`,
                })),
              ]}
              onChange={(confidence) => filter({ confidence })}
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
              text={`${result.total} found`}
              tag={filters.tag}
              onClear={() => filter(NO_FILTERS)}
            />
          )}
          <SplitView
 detailId={selectedId}
            list={list}
            detail={
              selectedId && (
                <EntityReader
                  key={selectedId}
                  investigationId={investigationId}
                  entityId={selectedId}
                  revision={revision}
                  onClose={() => select(null)}
                  onEdit={(existing) => setForm({ existing })}
                  onDelete={setDeleting}
                  onSelect={select}
                  onSelectTag={(tag) => filter({ tag })}
                />
              )
            }
          />
        </>
      )}

      <EntityFormModal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        investigationId={investigationId}
        existing={form?.existing}
        onSaved={(saved) => {
          select(saved.id);
          setRevision((r) => r + 1);
          void load();
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        title={`Delete ${deleting?.name ?? ''}?`}
        description="Every connection to it is deleted too. Evidence stays. This cannot be undone."
        confirmLabel="Delete"
      />
    </div>
  );
}
