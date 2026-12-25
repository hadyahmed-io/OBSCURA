import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Edit3,
  FileSearch,
  MapPin,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  formatTemporalDisplay,
  reconstructTimeline,
  UNSPECIFIED_TIMEZONE,
  type TimelineGroupBy,
} from '@obscura/core';
import {
  EVENT_CATEGORIES,
  formatCategoryLabel,
  TIMESTAMP_PRECISIONS,
  type EventCategory,
  type InvestigationTimelinePayload,
  type TimelineEventRecord,
  type TimestampPrecision,
} from '@obscura/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  DatePicker,
  EmptyState,
  Input,
  Panel,
  Select,
  type SelectOption,
} from '@obscura/ui';
import { api, ApiClientError } from '../../api/client.js';
import { useToastStore } from '../../stores/ui-store.js';
import { EventFormModal } from './EventFormModal.js';
import { TimelineTrackChart } from './TimelineTrackChart.js';

interface TimelineExplorerViewProps {
  investigationId: string;
  onTimelineMutated?: () => void;
}

const DISPLAY_TZ_OPTIONS: SelectOption[] = [
  { value: 'UTC', label: 'Display TZ: UTC' },
  { value: 'America/New_York', label: 'Display TZ: New York' },
  { value: 'Europe/London', label: 'Display TZ: London' },
  { value: 'Europe/Berlin', label: 'Display TZ: Berlin' },
  { value: 'Africa/Cairo', label: 'Display TZ: Cairo' },
  { value: 'Asia/Tokyo', label: 'Display TZ: Tokyo' },
];

const GROUP_BY_OPTIONS: SelectOption[] = [
  { value: 'day', label: 'Group: By Day' },
  { value: 'month', label: 'Group: By Month' },
  { value: 'category', label: 'Group: By Category' },
  { value: 'none', label: 'Group: Flat Chronological' },
];

function formatDurationHuman(ms: number): string {
  const mins = Math.round(ms / 60_000);
  if (mins < 60) return `${mins}m`;
  const hrs = mins / 60;
  if (hrs < 48) return `${hrs.toFixed(1)}h`;
  return `${(hrs / 24).toFixed(1)}d`;
}

export function TimelineExplorerView({
  investigationId,
  onTimelineMutated,
}: TimelineExplorerViewProps) {
  const pushToast = useToastStore((s) => s.push);

  const [payload, setPayload] = useState<InvestigationTimelinePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & view controls
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [precision, setPrecision] = useState<string>('all');
  const [entityFilter, setEntityFilter] = useState<string>('all');
  const [evidenceFilter, setEvidenceFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [displayTz, setDisplayTz] = useState('UTC');
  const [groupBy, setGroupBy] = useState<TimelineGroupBy>('day');

  // Selection, highlight, modals
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [highlightedEventIds, setHighlightedEventIds] = useState<Set<string> | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<TimelineEventRecord | null>(null);
  const [deletingEvent, setDeletingEvent] = useState<TimelineEventRecord | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.timeline.get(investigationId);
      setPayload(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load timeline.');
    } finally {
      setLoading(false);
    }
  }, [investigationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const categoryOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Categories' },
      ...EVENT_CATEGORIES.map((c) => ({ value: c, label: formatCategoryLabel(c) })),
    ],
    [],
  );

  const precisionOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Precisions' },
      ...TIMESTAMP_PRECISIONS.map((p) => ({ value: p, label: formatCategoryLabel(p) })),
    ],
    [],
  );

  const entityOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Entities (Timeline)' },
      ...(payload?.availableEntities ?? []).map((e) => ({
        value: e.id,
        label: `Entity: ${e.name}`,
      })),
    ],
    [payload?.availableEntities],
  );

  const evidenceOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: 'All Evidence Sources' },
      ...(payload?.availableEvidence ?? []).map((ev) => ({
        value: ev.id,
        label: `Evidence: ${ev.title}`,
      })),
    ],
    [payload?.availableEvidence],
  );

  const entityNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const ent of payload?.availableEntities ?? []) {
      map[ent.id] = ent.name;
    }
    return map;
  }, [payload?.availableEntities]);

  const reconstructed = useMemo(() => {
    if (!payload) return null;
    const fromMs = fromDate.trim() ? Date.parse(`${fromDate.trim()}T00:00:00.000Z`) : undefined;
    const toMs = toDate.trim() ? Date.parse(`${toDate.trim()}T23:59:59.999Z`) : undefined;

    return reconstructTimeline(payload.events, {
      category: category as EventCategory | 'all',
      precision: precision as TimestampPrecision | 'all',
      entityId: entityFilter !== 'all' ? entityFilter : undefined,
      evidenceId: evidenceFilter !== 'all' ? evidenceFilter : undefined,
      fromMs: fromMs && !Number.isNaN(fromMs) ? fromMs : undefined,
      toMs: toMs && !Number.isNaN(toMs) ? toMs : undefined,
      searchQuery,
      groupBy,
      displayTimeZone: displayTz,
      entityNames: entityNameMap,
    });
  }, [
    payload,
    category,
    precision,
    entityFilter,
    evidenceFilter,
    fromDate,
    toDate,
    searchQuery,
    groupBy,
    displayTz,
    entityNameMap,
  ]);

  const selectedItem = useMemo(() => {
    if (!reconstructed || !selectedEventId) return null;
    return (
      reconstructed.anchored.find((i) => i.event.id === selectedEventId) ??
      reconstructed.unanchored.find((i) => i.event.id === selectedEventId) ??
      null
    );
  }, [reconstructed, selectedEventId]);

  const handleDelete = async () => {
    if (!deletingEvent) return;
    setBusyDelete(true);
    try {
      await api.timeline.deleteEvent(investigationId, deletingEvent.id);
      if (selectedEventId === deletingEvent.id) setSelectedEventId(null);
      setDeletingEvent(null);
      await load();
      onTimelineMutated?.();
      pushToast({ tone: 'warning', title: 'Timeline event deleted' });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Deletion failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to delete event.',
      });
    } finally {
      setBusyDelete(false);
    }
  };

  if (loading && !payload) {
    return <Panel><p className="text-xs text-[#738096]">Reconstructing timeline…</p></Panel>;
  }

  if (error || !payload || !reconstructed) {
    return <Panel><p className="text-xs text-[#F39AA2]">{error ?? 'Timeline unavailable.'}</p></Panel>;
  }

  return (
    <div className="space-y-4">
      {/* Unified Temporal Telemetry Rail */}
      <section
        aria-label="Timeline summary metrics"
        className="rounded-[8px] border border-[#222B3B] bg-[#131821] overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.3)]"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-[#1E2634]">
          {[
            { label: 'Total Events', val: reconstructed.stats.totalEvents, cls: 'text-[#F1F3F6]' },
            {
              label: 'Established Order',
              val: reconstructed.stats.establishedOrderCount,
              cls: 'text-[#6FD6B2]',
            },
            {
              label: 'Estimated / Uncertain',
              val: reconstructed.stats.estimatedOrderCount,
              cls: 'text-[#F0C479]',
            },
            { label: 'Unanchored', val: reconstructed.stats.unanchoredCount, cls: 'text-[#B4C0D2]' },
            { label: 'Overlaps', val: reconstructed.stats.overlapCount, cls: 'text-[#98BDF8]' },
            {
              label: 'Anomalies',
              val: reconstructed.stats.anomalyCount,
              cls: reconstructed.stats.anomalyCount > 0 ? 'text-[#F3969E]' : 'text-[#98A6BC]',
            },
            { label: 'Missing Gaps', val: reconstructed.stats.gapCount, cls: 'text-[#C3B8FC]' },
          ].map((cell) => (
            <div key={cell.label} className="px-3.5 py-3">
              <p className="text-[11px] font-medium text-[#8B98AE] truncate">{cell.label}</p>
              <p className={`mt-1 font-mono text-xl font-semibold tabular-nums ${cell.cls}`}>
                {cell.val}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Filter & Controls Toolbar */}
      <Panel>
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-[#667387] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search event titles, descriptions, locations, or raw date notes…"
                className="pl-8"
              />
            </div>

            <div className="w-40">
              <DatePicker
                value={fromDate}
                onChange={setFromDate}
                placeholder="From YYYY-MM-DD"
                aria-label="Filter from date"
              />
            </div>
            <div className="w-40">
              <DatePicker
                value={toDate}
                onChange={setToDate}
                placeholder="To YYYY-MM-DD"
                aria-label="Filter to date"
              />
            </div>

            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => {
                setEditingEvent(null);
                setModalOpen(true);
              }}
            >
              Add Event
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            <Select
              aria-label="Filter by entity"
              value={entityFilter}
              options={entityOptions}
              onChange={setEntityFilter}
            />
            <Select
              aria-label="Filter by evidence"
              value={evidenceFilter}
              options={evidenceOptions}
              onChange={setEvidenceFilter}
            />
            <Select
              aria-label="Filter by event category"
              value={category}
              options={categoryOptions}
              onChange={setCategory}
            />
            <Select
              aria-label="Filter by timestamp precision"
              value={precision}
              options={precisionOptions}
              onChange={setPrecision}
            />
            <Select
              aria-label="Group timeline events"
              value={groupBy}
              options={GROUP_BY_OPTIONS}
              onChange={(val) => setGroupBy(val as TimelineGroupBy)}
            />
            <Select
              aria-label="Display timezone"
              value={displayTz}
              options={DISPLAY_TZ_OPTIONS}
              onChange={setDisplayTz}
            />
          </div>

          <p className="text-[11.5px] text-[#8391A7] pt-1 border-t border-[#1D2533]">
            Display timezone (<span className="font-mono text-[#B9C6DA]">{displayTz}</span>) changes
            viewing presentation only—original source timestamps and unspecified-timezone uncertainty
            windows are never altered or silently reinterpreted as UTC.
          </p>
        </div>
      </Panel>

      {/* Proportional Swimlane & Duration Track */}
      {reconstructed.anchored.length > 0 && (
        <TimelineTrackChart
          items={reconstructed.anchored}
          laneCount={reconstructed.laneCount}
          spanStartMs={reconstructed.spanStartMs}
          spanEndMs={reconstructed.spanEndMs}
          gaps={reconstructed.gaps}
          displayTimeZone={displayTz}
          selectedEventId={selectedEventId}
          highlightedEventIds={highlightedEventIds}
          onSelectEvent={(id) => {
            setHighlightedEventIds(null);
            setSelectedEventId(id);
          }}
        />
      )}

      {/* Temporal Anomalies & Missing Gaps Callouts */}
      {(reconstructed.anomalies.length > 0 || reconstructed.gaps.length > 0) && (
        <Panel
          title={`Temporal Analysis Findings (${reconstructed.anomalies.length} ${
            reconstructed.anomalies.length === 1 ? 'anomaly' : 'anomalies'
          } · ${reconstructed.gaps.length} ${reconstructed.gaps.length === 1 ? 'gap' : 'gaps'})`}
          subtitle="Deterministic temporal checks; click a finding to highlight the involved events."
        >
          <div
            className={`grid grid-cols-1 ${
              reconstructed.anomalies.length + reconstructed.gaps.length > 1 ? 'md:grid-cols-2' : ''
            } gap-2.5`}
          >
            {reconstructed.anomalies.map((anom) => (
              <button
                key={anom.id}
                type="button"
                onClick={() => {
                  setHighlightedEventIds(new Set(anom.eventIds));
                  if (anom.eventIds[0]) setSelectedEventId(anom.eventIds[0]);
                }}
                className={`text-left rounded-[5px] border p-3 transition-colors cursor-pointer ${
                  anom.severity === 'high'
                    ? 'border-[#DC5B66]/45 bg-[#DC5B66]/[0.07] hover:border-[#DC5B66]/75'
                    : 'border-[#D99B43]/40 bg-[#D99B43]/[0.06] hover:border-[#D99B43]/70'
                }`}
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className={`h-3.5 w-3.5 shrink-0 ${
                      anom.severity === 'high' ? 'text-[#EF8B94]' : 'text-[#E8BC76]'
                    }`}
                  />
                  <Badge tone={anom.severity === 'high' ? 'danger' : 'warning'} mono>
                    {anom.kind.replace(/_/g, ' ')}
                  </Badge>
                </div>
                <p className="mt-1.5 text-xs font-semibold text-[#E6EAF0]">{anom.summary}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#A3AFC2]">
                  {anom.explanation}
                </p>
              </button>
            ))}

            {reconstructed.gaps.map((gap) => (
              <button
                key={gap.id}
                type="button"
                onClick={() => {
                  setHighlightedEventIds(new Set([gap.beforeEventId, gap.afterEventId]));
                  setSelectedEventId(gap.beforeEventId);
                }}
                className="text-left rounded-[5px] border border-[#8B7CF6]/35 bg-[#8B7CF6]/[0.06] p-3 hover:border-[#8B7CF6]/65 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-[#B3A8FA]" />
                  <Badge tone="violet" mono>
                    MISSING PERIOD · {formatDurationHuman(gap.durationMs)}
                  </Badge>
                </div>
                <p className="mt-1.5 text-xs font-medium text-[#E6EAF0]">
                  Unexplained timeline gap of {formatDurationHuman(gap.durationMs)}
                </p>
                <p className="mt-1 font-mono text-[10.5px] text-[#8D99B0]">
                  {formatTemporalDisplay(gap.startMs, displayTz, 'minute')} →{' '}
                  {formatTemporalDisplay(gap.endMs, displayTz, 'minute')}
                </p>
              </button>
            ))}
          </div>
        </Panel>
      )}

      {/* Main Split View: Grouped Chronological Stream + Event Inspector */}
      <div className={`grid grid-cols-1 ${selectedItem ? 'xl:grid-cols-12' : ''} gap-4 items-start`}>
        <div className={selectedItem ? 'xl:col-span-7 space-y-4' : 'space-y-4'}>
          {reconstructed.anchored.length === 0 && reconstructed.unanchored.length === 0 ? (
            <Panel>
              <EmptyState
                icon={<Clock className="h-5 w-5" />}
                title="No timeline events match"
                description="Record chronological events with explicit timezones, precision levels, durations, locations, and supporting evidence to reconstruct sequences."
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setEditingEvent(null);
                      setModalOpen(true);
                    }}
                  >
                    Record First Event
                  </Button>
                }
              />
            </Panel>
          ) : (
            <>
              {reconstructed.groups.map((group) => (
                <Panel key={group.key} title={`${group.label} (${group.items.length})`} noPadding>
                  <div className="divide-y divide-[#181F2B]">
                    {group.items.map((item) => {
                      const ev = item.event;
                      const isSelected = selectedEventId === ev.id;
                      const hasAnomaly = item.anomalyIds.length > 0;
                      const durationMs =
                        item.bounds.isDuration && item.bounds.anchorStartMs !== null && item.bounds.anchorEndMs !== null
                          ? item.bounds.anchorEndMs - item.bounds.anchorStartMs
                          : null;

                      return (
                        <div
                          key={ev.id}
                          onClick={() => setSelectedEventId(ev.id)}
                          className={`px-4 py-3 transition-colors cursor-pointer ${
                            isSelected ? 'bg-[#162033]' : 'hover:bg-[#121721]'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] text-[#8CB2F8]">
                                  {formatTemporalDisplay(
                                    item.bounds.anchorStartMs!,
                                    displayTz,
                                    ev.timestampPrecision,
                                  )}
                                </span>
                                {durationMs && (
                                  <Badge tone="info" mono>
                                    {formatDurationHuman(durationMs)}
                                  </Badge>
                                )}
                                <Badge
                                  tone={item.orderingStatus === 'established' ? 'success' : 'warning'}
                                  mono
                                >
                                  {item.orderingStatus} order
                                </Badge>
                                <Badge tone="neutral" mono>
                                  {formatCategoryLabel(ev.category)}
                                </Badge>
                                {hasAnomaly && (
                                  <Badge tone="danger" mono>
                                    CONFLICT
                                  </Badge>
                                )}
                              </div>

                              <p className="mt-1 text-xs font-semibold text-[#E6EAF0]">{ev.title}</p>

                              {ev.description && (
                                <p className="mt-0.5 text-[11.5px] text-[#98A4B9] line-clamp-2">
                                  {ev.description}
                                </p>
                              )}

                              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#738096]">
                                {ev.location && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3 w-3" />
                                    {ev.location}
                                  </span>
                                )}
                                {ev.associatedEntities.length > 0 && (
                                  <span className="inline-flex items-center gap-1">
                                    <Users className="h-3 w-3" />
                                    {ev.associatedEntities.map((e) => e.name).join(', ')}
                                  </span>
                                )}
                                {ev.supportingEvidence.length > 0 && (
                                  <span className="inline-flex items-center gap-1">
                                    <FileSearch className="h-3 w-3" />
                                    {ev.supportingEvidence.length} evidence
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Panel>
              ))}

              {/* Unanchored / Unknown Date Section */}
              {reconstructed.unanchored.length > 0 && (
                <Panel
                  title={`Unanchored / Unknown Date Events (${reconstructed.unanchored.length})`}
                  subtitle="Records lacking a parseable timestamp remain isolated here rather than placed on fabricated dates."
                  noPadding
                >
                  <div className="divide-y divide-[#181F2B]">
                    {reconstructed.unanchored.map((item) => (
                      <div
                        key={item.event.id}
                        onClick={() => setSelectedEventId(item.event.id)}
                        className={`px-4 py-3 transition-colors cursor-pointer ${
                          selectedEventId === item.event.id ? 'bg-[#162033]' : 'hover:bg-[#121721]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Badge tone="warning" mono>
                            UNKNOWN DATE
                          </Badge>
                          <span className="text-xs font-semibold text-[#E6EAF0]">
                            {item.event.title}
                          </span>
                        </div>
                        {item.event.rawDateText && (
                          <p className="mt-1 font-mono text-[11px] text-[#8E9AB0]">
                            Raw reference: "{item.event.rawDateText}"
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </Panel>
              )}
            </>
          )}
        </div>

        {/* Dedicated Event Inspector */}
        {selectedItem && (
          <div className="xl:col-span-5">
            <Panel
              title={selectedItem.event.title}
              subtitle={`${formatCategoryLabel(selectedItem.event.category)} · Precision: ${formatCategoryLabel(selectedItem.event.timestampPrecision)}`}
              actions={
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Edit event"
                    onClick={() => {
                      setEditingEvent(selectedItem.event);
                      setModalOpen(true);
                    }}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Delete event"
                    onClick={() => setDeletingEvent(selectedItem.event)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#EF8B94]" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Close event inspector"
                    onClick={() => setSelectedEventId(null)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              }
            >
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  <Badge
                    tone={
                      selectedItem.orderingStatus === 'established'
                        ? 'success'
                        : selectedItem.orderingStatus === 'estimated'
                          ? 'warning'
                          : 'neutral'
                    }
                    mono
                  >
                    {selectedItem.orderingStatus} ordering
                  </Badge>
                  <Badge tone="info" mono>
                    Conf: {selectedItem.event.confidence}
                  </Badge>
                  <Badge tone="neutral" mono>
                    Rel: {selectedItem.event.sourceReliability.replace('_', ' ')}
                  </Badge>
                </div>

                <dl className="rounded-[5px] border border-[#1B2230] bg-[#0B0E13] p-3 space-y-2">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#728096]">Declared Timezone</dt>
                    <dd className="font-mono text-[#E6EAF0]">
                      {selectedItem.event.timezone === UNSPECIFIED_TIMEZONE
                        ? 'Unspecified (not assumed UTC)'
                        : selectedItem.event.timezone}
                    </dd>
                  </div>
                  {selectedItem.bounds.anchorStartMs !== null && (
                    <>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#728096]">Original TZ Start</dt>
                        <dd className="font-mono text-[11px] text-[#DCE2EC]">
                          {formatTemporalDisplay(
                            selectedItem.bounds.anchorStartMs,
                            selectedItem.event.timezone,
                            selectedItem.event.timestampPrecision,
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#728096]">UTC Reference</dt>
                        <dd className="font-mono text-[11px] text-[#98A4B9]">
                          {formatTemporalDisplay(
                            selectedItem.bounds.anchorStartMs,
                            'UTC',
                            selectedItem.event.timestampPrecision,
                          )}
                        </dd>
                      </div>
                    </>
                  )}
                  {selectedItem.bounds.isDuration && selectedItem.bounds.anchorEndMs !== null && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#728096]">End Timestamp</dt>
                      <dd className="font-mono text-[11px] text-[#DCE2EC]">
                        {formatTemporalDisplay(
                          selectedItem.bounds.anchorEndMs,
                          selectedItem.event.timezone,
                          selectedItem.event.timestampPrecision,
                        )}
                      </dd>
                    </div>
                  )}
                  {selectedItem.event.rawDateText && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#728096]">Raw Date Text</dt>
                      <dd className="font-mono text-[11px] text-[#E8BC76]">
                        {selectedItem.event.rawDateText}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#728096]">Location</dt>
                    <dd className="text-[#DCE2EC]">{selectedItem.event.location || '—'}</dd>
                  </div>
                </dl>

                {selectedItem.event.description && (
                  <div>
                    <p className="font-mono text-[10px] uppercase text-[#647084] mb-1">
                      Description
                    </p>
                    <p className="leading-relaxed text-[#C2CCDC] whitespace-pre-wrap">
                      {selectedItem.event.description}
                    </p>
                  </div>
                )}

                {selectedItem.event.notes && (
                  <div>
                    <p className="font-mono text-[10px] uppercase text-[#647084] mb-1">
                      Analyst Notes
                    </p>
                    <p className="leading-relaxed text-[#AEB9CB] rounded-[4px] border border-[#1A212E] bg-[#0B0E13] p-2.5 whitespace-pre-wrap">
                      {selectedItem.event.notes}
                    </p>
                  </div>
                )}

                <div>
                  <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                    Associated Entities ({selectedItem.event.associatedEntities.length})
                  </p>
                  {selectedItem.event.associatedEntities.length === 0 ? (
                    <p className="text-[#6B778C]">None linked.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedItem.event.associatedEntities.map((ent) => (
                        <Badge key={ent.id} tone="violet">
                          {ent.name}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <p className="font-mono text-[10px] uppercase text-[#647084] mb-1.5">
                    Supporting Evidence ({selectedItem.event.supportingEvidence.length})
                  </p>
                  {selectedItem.event.supportingEvidence.length === 0 ? (
                    <p className="text-[#6B778C]">None linked.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedItem.event.supportingEvidence.map((ev) => (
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
              </div>
            </Panel>
          </div>
        )}
      </div>

      <EventFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        investigationId={investigationId}
        availableEntities={payload.availableEntities}
        availableEvidence={payload.availableEvidence}
        existing={editingEvent}
        onSaved={(saved) => {
          setSelectedEventId(saved.id);
          void load();
          onTimelineMutated?.();
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingEvent)}
        onClose={() => setDeletingEvent(null)}
        onConfirm={handleDelete}
        loading={busyDelete}
        title="Delete Timeline Event"
        description="Permanently removes this event from the timeline. Linked entities and evidence items remain intact."
        confirmLabel="Delete Event"
      />
    </div>
  );
}
