import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarPlus, ListFilter, Pencil, Trash2, X } from 'lucide-react';
import {
  COMMON_TIMEZONES,
  localWallTimeToUtcIso,
  reconstructTimeline,
  UNSPECIFIED_TIMEZONE,
  type ReconstructedEvent,
  type TimelineGroupBy,
} from '@obscura/core';
import {
  EVENT_CATEGORIES,
  formatCategoryLabel,
  type EventCategory,
  type InvestigationTimelinePayload,
  type TimelineEventRecord,
  type TimestampPrecision,
} from '@obscura/shared';
import {
  Badge,
  Button,
  cn,
  ConfirmDialog,
  DatePicker,
  EmptyState,
  Panel,
  Select,
} from '@obscura/ui';
import { api } from '../../api/client.js';
import {
  formatDuration,
  formatEventClock,
  formatEventTime,
  PRECISION_LABELS,
  zoneName,
} from '../../lib/event-time.js';
import { CONFIDENCE_LABELS, labelOptions, RELIABILITY_LABELS } from '../../lib/labels.js';
import { errorText, notifyDone, notifyFailed } from '../../lib/notify.js';
import { plural } from '../../lib/presenters.js';
import { useParam } from '../../lib/use-param.js';
import { LoadError, LoadingLine } from '../CaseSection.js';
import { Facts, FilterSummary, RecordRow, SearchBox, SplitView } from '../RecordList.js';
import { EventFormModal } from './EventFormModal.js';
import { TimelineTrackChart } from './TimelineTrackChart.js';

type Item = ReconstructedEvent<TimelineEventRecord>;

const NO_FILTERS = {
  search: '',
  category: 'all',
  precision: 'all',
  entity: 'all',
  evidence: 'all',
  from: '',
  to: '',
};
const GROUPS = [
  { value: 'day', label: 'By day' },
  { value: 'month', label: 'By month' },
  { value: 'category', label: 'By kind' },
  { value: 'none', label: 'One list' },
];
const ownZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const ZONES = [
  ...COMMON_TIMEZONES.filter((z) => z.value !== UNSPECIFIED_TIMEZONE),
  ...(COMMON_TIMEZONES.some((z) => z.value === ownZone)
    ? []
    : [{ value: ownZone, label: zoneName(ownZone) }]),
].map((z) => ({ value: z.value as string, label: `${z.label} time` }));

function EventReader({
  item,
  caseId,
  zone,
  problems,
  onClose,
  onEdit,
  onDelete,
}: {
  item: Item;
  caseId: string;
  zone: string;
  problems: Array<{ id: string; summary: string; explanation: string }>;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { event, bounds } = item;
  const zoneKnown = event.timezone !== UNSPECIFIED_TIMEZONE;
  const at = (ms: number, inZone: string) => formatEventTime(ms, inZone, event.timestampPrecision);
  const linkClass = 'font-medium text-accent hover:underline';
  return (
    <article>
      <Button
        variant="ghost"
        size="xs"
        className="mb-3 -ml-2 xl:hidden"
        leftIcon={<ArrowLeft className="h-4 w-4" />}
        onClick={onClose}
      >
        All events
      </Button>
      <Panel>
        <header className="flex items-start gap-3">
          <h2 dir="auto" className="min-w-0 flex-1 text-lg font-bold break-words">
            {event.title}
          </h2>
          <div className="-mt-1 -mr-1 flex shrink-0">
            <Button variant="ghost" size="xs" className="w-8 px-0" aria-label="Edit event" title="Edit event" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="xs" className="w-8 px-0" aria-label="Delete event" title="Delete event" onClick={onDelete}>
              <Trash2 className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="xs" className="hidden w-8 px-0 xl:inline-flex" aria-label="Close" title="Close" onClick={onClose}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="mt-4 space-y-6">
          {problems.map((p) => (
            <div key={p.id} className="rounded-md bg-warn-wash p-3 text-sm">
              <p className="font-semibold">{p.summary}</p>
              <p className="mt-0.5 text-soft">{p.explanation}</p>
            </div>
          ))}
          <Facts
            rows={[
              ['Kind', formatCategoryLabel(event.category)],
              [
                'When',
                bounds.anchorStartMs === null
                  ? 'No date'
                  : `${at(bounds.anchorStartMs, event.timezone)}, ${zoneKnown ? `${zoneName(event.timezone)} time` : 'time zone not known'}`,
              ],
              [
                'Until',
                bounds.isDuration && bounds.anchorEndMs !== null
                  ? `${at(bounds.anchorEndMs, event.timezone)} (${formatDuration(bounds.anchorEndMs - bounds.anchorStartMs!)})`
                  : null,
              ],
              [
                `In ${zoneName(zone)}`,
                bounds.anchorStartMs !== null && zoneKnown && event.timezone !== zone
                  ? at(bounds.anchorStartMs, zone)
                  : null,
              ],
              ['In the source', event.rawDateText],
              ['How exact', PRECISION_LABELS[event.timestampPrecision]],
              ['Place', event.location],
              ['How sure', CONFIDENCE_LABELS[event.confidence]],
              ['Source', RELIABILITY_LABELS[event.sourceReliability]],
            ]}
          />
          {event.description && (
            <p dir="auto" className="max-w-[70ch] text-sm whitespace-pre-wrap">
              {event.description}
            </p>
          )}
          {event.notes && (
            <section>
              <h3 className="text-base font-semibold">Your notes</h3>
              <p dir="auto" className="mt-1 max-w-[70ch] text-sm whitespace-pre-wrap">
                {event.notes}
              </p>
            </section>
          )}
          <section>
            <h3 className="text-base font-semibold">Who and what was involved</h3>
            {event.associatedEntities.length === 0 && (
              <p className="mt-1 text-sm text-soft">Nobody and nothing is linked yet.</p>
            )}
            <ul className="mt-1.5">
              {event.associatedEntities.map((ent) => (
                <li key={ent.id} className="border-t border-line py-2 text-sm">
                  <Link
                    dir="auto"
                    to={`/entities?investigationId=${caseId}&entityId=${ent.id}`}
                    className={linkClass}
                  >
                    {ent.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3 className="text-base font-semibold">Evidence</h3>
            {event.supportingEvidence.length === 0 && (
              <p className="mt-1 text-sm text-soft">Nothing backs this event yet.</p>
            )}
            <ul className="mt-1.5">
              {event.supportingEvidence.map((ev) => (
                <li key={ev.id} className="border-t border-line py-2 text-sm">
                  <Link
                    dir="auto"
                    to={`/evidence?investigationId=${caseId}&evidenceId=${ev.id}`}
                    className={linkClass}
                  >
                    {ev.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Panel>
    </article>
  );
}

export function TimelineExplorerView({ investigationId }: { investigationId: string }) {
  const [selectedId, select] = useParam('eventId');
  const [data, setData] = useState<InvestigationTimelinePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [zone, setZone] = useState('UTC');
  const [groupBy, setGroupBy] = useState<TimelineGroupBy>('day');
  const [lit, setLit] = useState<{ id: string; events: Set<string> } | null>(null);
  const [form, setForm] = useState<{ existing: TimelineEventRecord | null } | null>(null);
  const [deleting, setDeleting] = useState<TimelineEventRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.timeline.get(investigationId));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [investigationId]);

  useEffect(() => {
    void load();
    window.addEventListener('obscura:data-mutated', load);
    return () => window.removeEventListener('obscura:data-mutated', load);
  }, [load]);

  const timeline = useMemo(() => {
    if (!data) return null;
    const midnight = (day: string) => {
      const iso = day && localWallTimeToUtcIso(day, zone);
      return iso ? Date.parse(iso) : undefined;
    };
    const nextDay = (day: string) => {
      const ms = Date.parse(`${day}T00:00:00Z`);
      return Number.isNaN(ms) ? '' : new Date(ms + 86_400_000).toISOString().slice(0, 10);
    };
    const until = filters.to ? midnight(nextDay(filters.to)) : undefined;
    return reconstructTimeline(data.events, {
      category: filters.category as EventCategory | 'all',
      precision: filters.precision as TimestampPrecision | 'all',
      entityId: filters.entity === 'all' ? undefined : filters.entity,
      evidenceId: filters.evidence === 'all' ? undefined : filters.evidence,
      fromMs: midnight(filters.from),
      toMs: until === undefined ? undefined : until - 1,
      searchQuery: filters.search,
      groupBy,
      displayTimeZone: zone,
      entityNames: Object.fromEntries(data.availableEntities.map((e) => [e.id, e.name])),
    });
  }, [data, filters, groupBy, zone]);

  if (!data || !timeline) {
    return error ? (
      <LoadError message={error} onRetry={() => void load()} />
    ) : (
      <LoadingLine>Loading events</LoadingLine>
    );
  }

  const active = (Object.keys(NO_FILTERS) as Array<keyof typeof NO_FILTERS>).filter(
    (key) => filters[key].trim() !== NO_FILTERS[key],
  );
  const activeInDrawer = active.filter((key) => key !== 'search').length;
  const set = (change: Partial<typeof NO_FILTERS>) => setFilters((prev) => ({ ...prev, ...change }));
  const titleOf = (id: string) => data.events.find((e) => e.id === id)?.title ?? 'an event';
  const all = [...timeline.anchored, ...timeline.unanchored];
  const selected = all.find((i) => i.event.id === selectedId);

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.timeline.deleteEvent(investigationId, deleting.id);
      notifyDone('Event deleted', deleting.title);
      if (selectedId === deleting.id) select(null);
      setDeleting(null);
      await load();
    } catch (err) {
      notifyFailed('The event was not deleted', err);
    } finally {
      setBusy(false);
    }
  };

  const addButton = (
    <Button
      variant="primary"
      leftIcon={<CalendarPlus className="h-4 w-4" />}
      onClick={() => setForm({ existing: null })}
    >
      Add event
    </Button>
  );
  const dialogs = (
    <>
      <EventFormModal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        investigationId={investigationId}
        availableEntities={data.availableEntities}
        availableEvidence={data.availableEvidence}
        existing={form?.existing}
        onSaved={(saved) => {
          select(saved.id);
          void load();
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        title="Delete this event?"
        description="The people, things and evidence linked to it stay. This cannot be undone."
        confirmLabel="Delete event"
      />
    </>
  );

  if (data.events.length === 0) {
    return (
      <Panel>
        <EmptyState
          icon={<CalendarPlus className="h-5 w-5" />}
          title="No events yet"
          description="Add what happened and when, as exactly as the source says. Obscura puts everything in order and points out times that cannot both be right."
          action={addButton}
        />
        {dialogs}
      </Panel>
    );
  }

  const findings = [
    ...timeline.anomalies.map((a) => ({
      id: a.id,
      summary: a.summary,
      detail: a.explanation,
      events: a.eventIds,
    })),
    ...timeline.gaps.map((g) => ({
      id: g.id,
      summary: `Nothing known for ${formatDuration(g.durationMs)}`,
      detail: `Between "${titleOf(g.beforeEventId)}" and "${titleOf(g.afterEventId)}".`,
      events: [g.beforeEventId, g.afterEventId],
    })),
  ];

  const row = (item: Item) => {
    const { event, bounds } = item;
    const clock =
      bounds.anchorStartMs === null
        ? (event.rawDateText ?? 'No date')
        : groupBy === 'day'
          ? formatEventClock(bounds.anchorStartMs, zone, event.timestampPrecision)
          : formatEventTime(bounds.anchorStartMs, zone, event.timestampPrecision);
    return (
      <RecordRow
        key={event.id}
        selected={event.id === selectedId}
        onSelect={() => {
          setLit(null);
          select(event.id);
        }}
        title={event.title}
        meta={[
          clock,
          bounds.isDuration &&
            bounds.anchorEndMs !== null &&
            `lasted ${formatDuration(bounds.anchorEndMs - bounds.anchorStartMs!)}`,
          event.location,
          event.associatedEntities.map((e) => e.name).join(', '),
        ]
          .filter(Boolean)
          .join(' · ')}
        badges={
          item.anomalyIds.length > 0 || item.orderingStatus === 'estimated' ? (
            <>
              {item.anomalyIds.length > 0 && <Badge tone="danger">Check this</Badge>}
              {item.orderingStatus === 'estimated' && <Badge tone="warning">Order not certain</Badge>}
            </>
          ) : undefined
        }
        trailing={
          event.supportingEvidence.length > 0
            ? `${event.supportingEvidence.length} evidence`
            : 'No evidence'
        }
      />
    );
  };

  const groupTitle = (key: string, label: string, items: Item[]) =>
    groupBy === 'day' || groupBy === 'month'
      ? formatEventTime(items[0]!.bounds.anchorStartMs!, zone, groupBy)
      : groupBy === 'category'
        ? formatCategoryLabel(key)
        : label;

  const list = (
    <div className="space-y-6">
      {timeline.groups.map((group) => (
        <section key={group.key}>
          <h2 className="mb-2 text-base font-semibold">
            {groupTitle(group.key, group.label, group.items)}
          </h2>
          <Panel noPadding>
            <ul>{group.items.map(row)}</ul>
          </Panel>
        </section>
      ))}
      {timeline.unanchored.length > 0 && (
        <section>
          <h2 className="text-base font-semibold">No date</h2>
          <p className="mb-2 text-xs text-soft">
            Nobody has said when these happened, so they are not placed in the order.
          </p>
          <Panel noPadding>
            <ul>{timeline.unanchored.map(row)}</ul>
          </Panel>
        </section>
      )}
      {all.length === 0 && <p className="py-8 text-sm text-soft">No event fits these filters.</p>}
    </div>
  );

  return (
    <div className="space-y-4">
      {error && <LoadError message={error} onRetry={() => void load()} />}
      <div className="flex flex-wrap gap-2">
        <SearchBox
          className="min-w-0 flex-[1_1_16rem]"
          label="Find an event"
          value={filters.search}
          onChange={(search) => set({ search })}
        />
        <Button
          aria-expanded={showFilters}
          className={cn(showFilters && 'bg-accent-wash')}
          leftIcon={<ListFilter className="h-4 w-4" />}
          onClick={() => setShowFilters((v) => !v)}
        >
          {activeInDrawer > 0 ? `Filters (${activeInDrawer})` : 'Filters'}
        </Button>
        <div className="w-32">
          <Select
            aria-label="Group events"
            value={groupBy}
            options={GROUPS}
            onChange={(val) => setGroupBy(val as TimelineGroupBy)}
          />
        </div>
        <div className="w-44">
          <Select aria-label="Show times in" value={zone} options={ZONES} onChange={setZone} />
        </div>
        {addButton}
      </div>

      {showFilters && (
        <div className="grid gap-3 rounded-md bg-sunk p-4 sm:grid-cols-2 lg:grid-cols-3">
          <Select
            aria-label="Who or what"
            searchable
            value={filters.entity}
            options={[
              { value: 'all', label: 'Anyone and anything' },
              ...data.availableEntities.map((e) => ({ value: e.id, label: e.name })),
            ]}
            onChange={(entity) => set({ entity })}
          />
          <Select
            aria-label="Evidence"
            searchable
            value={filters.evidence}
            options={[
              { value: 'all', label: 'Any evidence or none' },
              ...data.availableEvidence.map((e) => ({ value: e.id, label: e.title })),
            ]}
            onChange={(evidence) => set({ evidence })}
          />
          <Select
            aria-label="Kind"
            value={filters.category}
            options={[
              { value: 'all', label: 'Any kind' },
              ...EVENT_CATEGORIES.map((c) => ({ value: c, label: formatCategoryLabel(c) })),
            ]}
            onChange={(category) => set({ category })}
          />
          <Select
            aria-label="How exact"
            value={filters.precision}
            options={[{ value: 'all', label: 'Exact or not' }, ...labelOptions(PRECISION_LABELS)]}
            onChange={(precision) => set({ precision })}
          />
          <DatePicker
            aria-label="From day"
            placeholder="From day"
            value={filters.from}
            onChange={(from) => set({ from })}
          />
          <DatePicker
            aria-label="Up to day"
            placeholder="Up to day"
            value={filters.to}
            onChange={(to) => set({ to })}
          />
        </div>
      )}
      {active.length > 0 && (
        <FilterSummary
          text={plural(all.length, 'event fits', 'events fit')}
          onClear={() => setFilters(NO_FILTERS)}
        />
      )}

      {timeline.anchored.length > 0 && (
        <TimelineTrackChart
          items={timeline.anchored}
          spanStartMs={timeline.spanStartMs!}
          spanEndMs={timeline.spanEndMs!}
          gaps={timeline.gaps}
          displayTimeZone={zone}
          selectedEventId={selected?.event.id ?? null}
          highlightedEventIds={lit?.events ?? null}
          onSelectEvent={(id) => {
            setLit(null);
            select(id);
          }}
        />
      )}

      {findings.length > 0 && (
        <details className="rounded-lg border border-line bg-surface" open={findings.length <= 3}>
          <summary className="px-4 py-3 text-sm font-semibold sm:px-5">
            {plural(findings.length, 'thing', 'things')} to check
          </summary>
          <ul>
            {findings.map((f) => (
              <li key={f.id} className="border-t border-line">
                <button
                  type="button"
                  aria-pressed={lit?.id === f.id}
                  onClick={() =>
                    setLit((prev) =>
                      prev?.id === f.id ? null : { id: f.id, events: new Set(f.events) },
                    )
                  }
                  className={cn(
                    'w-full px-4 py-2.5 text-left sm:px-5',
                    lit?.id === f.id ? 'bg-accent-wash' : 'hover:bg-ground',
                  )}
                >
                  <span className="block text-sm font-medium">{f.summary}</span>
                  <span className="block text-xs text-soft">{f.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <SplitView
 detailId={selectedId}
        list={list}
        detail={
          selected ? (
            <EventReader
              key={selected.event.id}
              item={selected}
              caseId={investigationId}
              zone={zone}
              problems={timeline.anomalies.filter((a) => a.eventIds.includes(selected.event.id))}
              onClose={() => select(null)}
              onEdit={() => setForm({ existing: selected.event })}
              onDelete={() => setDeleting(selected.event)}
            />
          ) : null
        }
      />
      {dialogs}
    </div>
  );
}
