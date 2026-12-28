import { resolveTemporalBounds } from './intervals.js';
import { formatDayKeyInTimeZone, formatMonthKeyInTimeZone } from './timezone.js';
import type {
  OrderingCertainty,
  OverlapFinding,
  ReconstructedEvent,
  TemporalAnomaly,
  TemporalBounds,
  TemporalProximityFinding,
  TimelineEventInput,
  TimelineFilterOptions,
  TimelineGap,
  TimelineGroup,
  TimelineReconstructionResult,
} from './types.js';

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

function intersectIds(a: readonly string[], b: readonly string[]): string[] {
  if (a.length === 0 || b.length === 0) return [];
  const setB = new Set(b);
  return a.filter((id) => setB.has(id));
}

function normalizeLocation(loc: string | null | undefined): string | null {
  if (!loc) return null;
  const clean = loc.trim().toLowerCase().replace(/\s+/g, ' ');
  return clean.length > 0 ? clean : null;
}

/**
 * Greedy interval-partitioning swimlane assignment.
 * Complexity: O(N log N) over anchored events sorted by earliestStartMs.
 */
function assignSwimlanes(
  items: Array<{ bounds: TemporalBounds }>,
): { lanes: number[]; laneCount: number } {
  const laneEndTimes: number[] = [];
  const lanes: number[] = [];

  for (const item of items) {
    const start = item.bounds.anchorStartMs ?? 0;
    const end = Math.max(start + 1, item.bounds.anchorEndMs ?? start + 1);

    let assigned = -1;
    for (let i = 0; i < laneEndTimes.length; i += 1) {
      if (laneEndTimes[i]! <= start) {
        assigned = i;
        laneEndTimes[i] = end;
        break;
      }
    }
    if (assigned === -1) {
      assigned = laneEndTimes.length;
      laneEndTimes.push(end);
    }
    lanes.push(assigned);
  }

  return { lanes, laneCount: Math.max(1, laneEndTimes.length) };
}

/**
 * Reconstructs, filters, orders, groups, and analyzes multi-source timeline events.
 *
 * Complexity:
 * - Sorting & swimlane assignment: O(N log N)
 * - Sweep-line overlap & anomaly scan: O(N log N + K) where K is overlapping pairs
 * - Gap & proximity detection: O(N)
 */
export function reconstructTimeline<T extends TimelineEventInput>(
  rawEvents: readonly T[],
  options: TimelineFilterOptions = {},
): TimelineReconstructionResult<T> {
  const displayTz = options.displayTimeZone ?? 'UTC';
  const groupBy = options.groupBy ?? 'day';
  const search = options.searchQuery?.trim().toLowerCase() ?? '';
  const entityNames = options.entityNames ?? {};

  // 1. Filter by metadata & resolve temporal bounds
  const resolved = rawEvents
    .filter((ev) => {
      if (options.category && options.category !== 'all' && ev.category !== options.category) {
        return false;
      }
      if (
        options.precision &&
        options.precision !== 'all' &&
        ev.timestampPrecision !== options.precision
      ) {
        return false;
      }
      if (options.entityId && !ev.associatedEntityIds.includes(options.entityId)) {
        return false;
      }
      if (options.evidenceId && !ev.supportingEvidenceIds.includes(options.evidenceId)) {
        return false;
      }
      if (search) {
        const hay = [
          ev.title,
          ev.description ?? '',
          ev.location ?? '',
          ev.rawDateText ?? '',
          ev.category,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .map((event) => ({
      event,
      bounds: resolveTemporalBounds(event),
    }))
    .filter(({ bounds }) => {
      if (!bounds.anchored) {
        // Keep unanchored events unless strict date range filter is active
        return options.fromMs === undefined && options.toMs === undefined;
      }
      if (options.fromMs !== undefined && (bounds.latestEndMs ?? 0) < options.fromMs) {
        return false;
      }
      if (options.toMs !== undefined && (bounds.earliestStartMs ?? 0) > options.toMs) {
        return false;
      }
      return true;
    });

  const anchoredRaw = resolved
    .filter((item) => item.bounds.anchored)
    .sort((a, b) => {
      const aStart = a.bounds.anchorStartMs ?? 0;
      const bStart = b.bounds.anchorStartMs ?? 0;
      if (aStart !== bStart) return aStart - bStart;
      const aEarly = a.bounds.earliestStartMs ?? 0;
      const bEarly = b.bounds.earliestStartMs ?? 0;
      if (aEarly !== bEarly) return aEarly - bEarly;
      return a.event.title.localeCompare(b.event.title);
    });

  const unanchoredRaw = resolved
    .filter((item) => !item.bounds.anchored)
    .sort((a, b) => a.event.title.localeCompare(b.event.title));

  // 2. Assign swimlanes & established-vs-estimated ordering status
  const { lanes, laneCount } = assignSwimlanes(anchoredRaw);
  const anomalies: TemporalAnomaly[] = [];
  const anomalyIdsByEvent = new Map<string, string[]>();
  const addAnomaly = (anomaly: TemporalAnomaly) => {
    anomalies.push(anomaly);
    for (const eid of anomaly.eventIds) {
      const list = anomalyIdsByEvent.get(eid) ?? [];
      list.push(anomaly.id);
      anomalyIdsByEvent.set(eid, list);
    }
  };

  let anomalySeq = 0;

  // Check per-event anomalies (end before start, unspecified timezone)
  for (const { event, bounds } of anchoredRaw) {
    if (bounds.invalidRange) {
      anomalySeq += 1;
      addAnomaly({
        id: `anom-${anomalySeq}`,
        kind: 'end_before_start',
        severity: 'high',
        summary: `"${event.title}" ends before it starts`,
        explanation: `It starts at ${event.startTimestamp} and ends at ${event.endTimestamp}. One of the two must be wrong.`,
        eventIds: [event.id],
        sharedEntityIds: [],
      });
    }

    if (
      bounds.timezoneUnspecified &&
      (event.timestampPrecision === 'exact' ||
        event.timestampPrecision === 'minute' ||
        event.timestampPrecision === 'hour')
    ) {
      anomalySeq += 1;
      addAnomaly({
        id: `anom-${anomalySeq}`,
        kind: 'timezone_ambiguity',
        severity: 'medium',
        summary: `The time zone of "${event.title}" is not known`,
        explanation:
          'The source gives a clock time but not where it was read. It may have happened up to 14 hours earlier or 12 hours later than shown.',
        eventIds: [event.id],
        sharedEntityIds: [],
      });
    }
  }

  // 3. Sweep-line overlap & impossible location conflict detection
  const overlaps: OverlapFinding[] = [];
  const proximities: TemporalProximityFinding[] = [];
  const proximityWindowMs = options.proximityWindowMs ?? 2 * HOUR_MS;
  const active: Array<{ index: number; event: T; bounds: TemporalBounds }> = [];

  for (let i = 0; i < anchoredRaw.length; i += 1) {
    const cur = anchoredRaw[i]!;
    const curEarlyStart = cur.bounds.earliestStartMs!;
    const curAnchorStart = cur.bounds.anchorStartMs!;
    const curAnchorEnd = cur.bounds.anchorEndMs!;

    // Evict finished active intervals
    for (let j = active.length - 1; j >= 0; j -= 1) {
      if (active[j]!.bounds.latestEndMs! < curEarlyStart) {
        active.splice(j, 1);
      }
    }

    for (const prev of active) {
      const exactOverlap =
        prev.bounds.anchorStartMs! <= curAnchorEnd &&
        curAnchorStart <= prev.bounds.anchorEndMs! &&
        (prev.bounds.isDuration ||
          cur.bounds.isDuration ||
          prev.bounds.anchorStartMs === curAnchorStart);

      const uncertainOverlap =
        prev.bounds.earliestStartMs! <= cur.bounds.latestEndMs! &&
        cur.bounds.earliestStartMs! <= prev.bounds.latestEndMs!;

      if (!exactOverlap && !uncertainOverlap) continue;

      const sharedEntities = intersectIds(
        prev.event.associatedEntityIds,
        cur.event.associatedEntityIds,
      );

      if (exactOverlap) {
        overlaps.push({
          id: `ov-${overlaps.length + 1}`,
          eventIds: [prev.event.id, cur.event.id],
          overlapStartMs: Math.max(prev.bounds.anchorStartMs!, curAnchorStart),
          overlapEndMs: Math.min(prev.bounds.anchorEndMs!, curAnchorEnd),
          sharedEntityIds: sharedEntities,
          exactOverlap: true,
        });

        // Impossible simultaneous location check for shared entity
        const locA = normalizeLocation(prev.event.location);
        const locB = normalizeLocation(cur.event.location);
        if (sharedEntities.length > 0 && locA && locB && locA !== locB) {
          const names = sharedEntities.map((id) => entityNames[id] ?? id.slice(0, 8)).join(', ');
          anomalySeq += 1;
          addAnomaly({
            id: `anom-${anomalySeq}`,
            kind: 'impossible_location_overlap',
            severity: 'high',
            summary: `${names} in two places at once`,
            explanation: `"${prev.event.title}" (${prev.event.location}) and "${cur.event.title}" (${cur.event.location}) happened at the same time, and ${names} is linked to both. Check the times and the links.`,
            eventIds: [prev.event.id, cur.event.id],
            sharedEntityIds: sharedEntities,
          });
        }
      }
    }

    active.push({ index: i, event: cur.event, bounds: cur.bounds });
  }

  // 4. Explicit chronological constraint checks (OCCURRED_BEFORE)
  const boundsById = new Map(anchoredRaw.map((item) => [item.event.id, item]));
  for (const constraint of options.constraints ?? []) {
    const beforeItem = boundsById.get(constraint.beforeEventId);
    const afterItem = boundsById.get(constraint.afterEventId);
    if (!beforeItem || !afterItem) continue;

    if (beforeItem.bounds.earliestStartMs! > afterItem.bounds.latestEndMs!) {
      anomalySeq += 1;
      addAnomaly({
        id: `anom-${anomalySeq}`,
        kind: 'constraint_violation',
        severity: 'high',
        summary: `"${beforeItem.event.title}" and "${afterItem.event.title}" are in the wrong order`,
        explanation: `A connection says "${beforeItem.event.title}" happened first, but by the recorded times it came later.`,
        eventIds: [beforeItem.event.id, afterItem.event.id],
        sharedEntityIds: [],
      });
    }
  }

  // 5. Gap detection & temporal proximity detection over consecutive anchored events
  const gaps: TimelineGap[] = [];
  const consecutiveDeltas: number[] = [];
  // The event that has lasted longest so far. A long voyage covers the quiet days between two calls.
  let latest = anchoredRaw[0];
  const lastToEndBefore = anchoredRaw.map((item, i) => {
    const before = i === 0 ? item : latest!;
    if (item.bounds.anchorEndMs! > latest!.bounds.anchorEndMs!) latest = item;
    return before;
  });
  for (let i = 1; i < anchoredRaw.length; i += 1) {
    const delta =
      anchoredRaw[i]!.bounds.anchorStartMs! - lastToEndBefore[i]!.bounds.anchorEndMs!;
    if (delta > 0) consecutiveDeltas.push(delta);
  }

  let effectiveGapThresholdMs = options.gapThresholdMs;
  if (effectiveGapThresholdMs === undefined) {
    if (consecutiveDeltas.length >= 3) {
      const sorted = [...consecutiveDeltas].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)]!;
      effectiveGapThresholdMs = Math.max(DAY_MS, median * 2.5);
    } else {
      effectiveGapThresholdMs = 3 * DAY_MS;
    }
  }

  for (let i = 1; i < anchoredRaw.length; i += 1) {
    const prev = anchoredRaw[i - 1]!;
    const cur = anchoredRaw[i]!;
    const delta = cur.bounds.anchorStartMs! - prev.bounds.anchorEndMs!;
    const last = lastToEndBefore[i]!;
    const quiet = cur.bounds.anchorStartMs! - last.bounds.anchorEndMs!;

    if (quiet >= effectiveGapThresholdMs) {
      gaps.push({
        id: `gap-${gaps.length + 1}`,
        startMs: last.bounds.anchorEndMs!,
        endMs: cur.bounds.anchorStartMs!,
        durationMs: quiet,
        beforeEventId: last.event.id,
        afterEventId: cur.event.id,
      });
    } else if (delta > 0 && delta <= proximityWindowMs) {
      const sharedEntities = intersectIds(
        prev.event.associatedEntityIds,
        cur.event.associatedEntityIds,
      );
      const locA = normalizeLocation(prev.event.location);
      const locB = normalizeLocation(cur.event.location);
      const sameLocation = Boolean(locA && locB && locA === locB);

      if (sharedEntities.length > 0 || sameLocation) {
        const mins = Math.max(1, Math.round(delta / 60_000));
        proximities.push({
          id: `prox-${proximities.length + 1}`,
          eventIds: [prev.event.id, cur.event.id],
          deltaMs: delta,
          reason:
            sharedEntities.length > 0
              ? `Shared entity across consecutive events separated by ${mins} min`
              : `Same location (${prev.event.location}) separated by ${mins} min`,
        });
      }
    }
  }

  // 6. Determine established vs estimated ordering status per anchored event
  const anchored: ReconstructedEvent<T>[] = anchoredRaw.map((item, idx) => {
    let uncertainOrder = item.bounds.hasUncertaintyWindow;
    if (!uncertainOrder && idx > 0) {
      const prev = anchoredRaw[idx - 1]!;
      if (prev.bounds.latestEndMs! >= item.bounds.earliestStartMs!) {
        uncertainOrder = true;
      }
    }
    if (!uncertainOrder && idx + 1 < anchoredRaw.length) {
      const next = anchoredRaw[idx + 1]!;
      if (item.bounds.latestEndMs! >= next.bounds.earliestStartMs!) {
        uncertainOrder = true;
      }
    }

    const orderingStatus: OrderingCertainty = uncertainOrder ? 'estimated' : 'established';
    const ms = item.bounds.anchorStartMs!;
    const displayGroupKey =
      groupBy === 'day'
        ? formatDayKeyInTimeZone(ms, displayTz)
        : groupBy === 'month'
          ? formatMonthKeyInTimeZone(ms, displayTz)
          : groupBy === 'category'
            ? item.event.category
            : 'all';

    return {
      event: item.event,
      bounds: item.bounds,
      orderingStatus,
      lane: lanes[idx] ?? 0,
      anomalyIds: anomalyIdsByEvent.get(item.event.id) ?? [],
      displayGroupKey,
    };
  });

  const unanchored: ReconstructedEvent<T>[] = unanchoredRaw.map((item) => ({
    event: item.event,
    bounds: item.bounds,
    orderingStatus: 'unanchored',
    lane: 0,
    anomalyIds: anomalyIdsByEvent.get(item.event.id) ?? [],
    displayGroupKey: 'unanchored',
  }));

  // 7. Build grouped structure
  const groupMap = new Map<string, ReconstructedEvent<T>[]>();
  for (const item of anchored) {
    const bucket = groupMap.get(item.displayGroupKey) ?? [];
    bucket.push(item);
    groupMap.set(item.displayGroupKey, bucket);
  }
  const groups: TimelineGroup<T>[] = Array.from(groupMap.entries()).map(([key, items]) => ({
    key,
    label:
      groupBy === 'category'
        ? key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
        : groupBy === 'none'
          ? 'All events in order'
          : key,
    items,
  }));

  let spanStartMs: number | null = null;
  let spanEndMs: number | null = null;
  for (const item of anchored) {
    const s = item.bounds.earliestStartMs!;
    const e = item.bounds.latestEndMs!;
    if (spanStartMs === null || s < spanStartMs) spanStartMs = s;
    if (spanEndMs === null || e > spanEndMs) spanEndMs = e;
  }

  return {
    anchored,
    unanchored,
    groups,
    laneCount,
    spanStartMs,
    spanEndMs,
    overlaps,
    anomalies,
    gaps,
    proximities,
    stats: {
      totalEvents: anchored.length + unanchored.length,
      anchoredCount: anchored.length,
      unanchoredCount: unanchored.length,
      establishedOrderCount: anchored.filter((a) => a.orderingStatus === 'established').length,
      estimatedOrderCount: anchored.filter((a) => a.orderingStatus === 'estimated').length,
      overlapCount: overlaps.length,
      anomalyCount: anomalies.length,
      gapCount: gaps.length,
    },
  };
}
