import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatTemporalDisplay,
  type ReconstructedEvent,
  type TimelineGap,
} from '@obscura/core';
import type { EventCategory, TimelineEventRecord } from '@obscura/shared';

interface TimelineTrackChartProps {
  items: ReconstructedEvent<TimelineEventRecord>[];
  laneCount: number;
  spanStartMs: number | null;
  spanEndMs: number | null;
  gaps: TimelineGap[];
  displayTimeZone: string;
  selectedEventId: string | null;
  highlightedEventIds?: ReadonlySet<string> | null;
  onSelectEvent: (eventId: string) => void;
}

interface PositionedTrackItem {
  item: ReconstructedEvent<TimelineEventRecord>;
  visualLane: number;
  anchorStartPx: number;
  anchorEndPx: number;
  leftPx: number;
  pillWidthPx: number;
  earlyPct: number;
  latePct: number;
  trueDurationPx: number;
}

const CATEGORY_COLORS: Record<EventCategory, string> = {
  incident: '#DC5B66',
  communication: '#5B8DEF',
  transaction: '#8B7CF6',
  movement: '#3FA87B',
  sighting: '#D99B43',
  document_event: '#64A8C7',
  system_log: '#7D9CF5',
  statement: '#E09152',
  general: '#8896AC',
  other: '#8896AC',
};

function formatGapDuration(ms: number): string {
  const hours = ms / (3600 * 1000);
  if (hours < 48) return `${Math.round(hours)}h gap`;
  return `${(hours / 24).toFixed(1)}d gap`;
}

export function TimelineTrackChart({
  items,
  laneCount: _temporalLaneCount,
  spanStartMs,
  spanEndMs,
  gaps,
  displayTimeZone,
  selectedEventId,
  highlightedEventIds,
  onSelectEvent,
}: TimelineTrackChartProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [trackWidth, setTrackWidth] = useState(840);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.max(640, Math.floor(el.getBoundingClientRect().width));
      if (next > 0) setTrackWidth(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { minMs, maxMs, ticks } = useMemo(() => {
    if (spanStartMs === null || spanEndMs === null) {
      return { minMs: 0, maxMs: 1, ticks: [] as Array<{ pct: number; label: string }> };
    }
    const rawSpan = Math.max(3600 * 1000, spanEndMs - spanStartMs);
    const pad = Math.round(rawSpan * 0.06);
    const min = spanStartMs - pad;
    const max = spanEndMs + pad;
    const span = max - min;

    const tickCount = 5;
    const tickList: Array<{ pct: number; label: string }> = [];
    for (let i = 0; i <= tickCount; i += 1) {
      const pct = (i / tickCount) * 100;
      const t = min + (span * i) / tickCount;
      const label = formatTemporalDisplay(
        t,
        displayTimeZone,
        span > 5 * 24 * 3600 * 1000 ? 'day' : 'minute',
      ).replace(` ${displayTimeZone}`, '');
      tickList.push({ pct, label });
    }

    return { minMs: min, maxMs: max, ticks: tickList };
  }, [spanStartMs, spanEndMs, displayTimeZone]);

  const totalSpan = Math.max(1, maxMs - minMs);

  // Pixel-aware visual swimlane packing so rendered event pills never collide
  // even when closely spaced timestamps have minimum readable label widths.
  const { positionedItems, visualLaneCount } = useMemo(() => {
    if (items.length === 0 || spanStartMs === null || spanEndMs === null) {
      return { positionedItems: [] as PositionedTrackItem[], visualLaneCount: 1 };
    }

    const toPctLocal = (ms: number) => Math.max(0, Math.min(100, ((ms - minMs) / totalSpan) * 100));
    const laneRightEdges: number[] = [];
    const horizontalGapPx = 10;
    const positioned: PositionedTrackItem[] = [];

    for (const item of items) {
      const anchorStartPct = toPctLocal(item.bounds.anchorStartMs!);
      const anchorEndPct = toPctLocal(item.bounds.anchorEndMs!);
      const earlyPct = toPctLocal(item.bounds.earliestStartMs!);
      const latePct = toPctLocal(item.bounds.latestEndMs!);

      const anchorStartPx = (anchorStartPct / 100) * trackWidth;
      const anchorEndPx = (anchorEndPct / 100) * trackWidth;
      const trueDurationPx = Math.max(0, anchorEndPx - anchorStartPx);

      const estimatedLabelWidth = Math.min(
        220,
        Math.max(124, Math.ceil(item.event.title.length * 6.8 + 34)),
      );
      const pillWidthPx = item.bounds.isDuration
        ? Math.min(trackWidth, Math.max(estimatedLabelWidth, trueDurationPx))
        : Math.min(trackWidth, estimatedLabelWidth);

      const leftPx = Math.max(0, Math.min(anchorStartPx, Math.max(0, trackWidth - pillWidthPx)));
      const rightPx = leftPx + pillWidthPx;

      let chosenLane = -1;
      for (let laneIdx = 0; laneIdx < laneRightEdges.length; laneIdx += 1) {
        if ((laneRightEdges[laneIdx] ?? -Infinity) + horizontalGapPx <= leftPx) {
          chosenLane = laneIdx;
          break;
        }
      }
      if (chosenLane === -1) {
        chosenLane = laneRightEdges.length;
        laneRightEdges.push(rightPx);
      } else {
        laneRightEdges[chosenLane] = rightPx;
      }

      positioned.push({
        item,
        visualLane: chosenLane,
        anchorStartPx,
        anchorEndPx,
        leftPx,
        pillWidthPx,
        earlyPct,
        latePct,
        trueDurationPx,
      });
    }

    return {
      positionedItems: positioned,
      visualLaneCount: Math.max(1, laneRightEdges.length),
    };
  }, [items, spanStartMs, spanEndMs, minMs, totalSpan, trackWidth]);

  if (items.length === 0 || spanStartMs === null || spanEndMs === null) {
    return null;
  }

  const toPct = (ms: number) => Math.max(0, Math.min(100, ((ms - minMs) / totalSpan) * 100));

  const rowHeight = 40;
  const trackHeight = Math.max(92, visualLaneCount * rowHeight + 22);

  return (
    <div className="rounded-[6px] border border-[#1E2532] bg-[#0B0E13] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1A202C] px-4 py-2 text-[11px]">
        <span className="font-mono uppercase tracking-wider text-[#6D7A90]">
          Proportional Swimlane &amp; Duration Track ({displayTimeZone})
        </span>
        <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-[#7D8A9F]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-[2px] bg-[#5B8DEF]" />
            <span>Exact / Duration</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t border-dashed border-[#D99B43]" />
            <span>Uncertainty Window</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border border-[#DC5B66] bg-[#DC5B66]/25" />
            <span>Anomaly / Conflict</span>
          </span>
        </div>
      </div>

      {/* Time Axis Header */}
      <div className="relative h-7 border-b border-[#19202C] bg-[#090B0E] px-4">
        <div className="relative h-full w-full">
          {ticks.map((tick, idx) => (
            <div
              key={idx}
              style={{ left: `${tick.pct}%` }}
              className={`absolute top-1/2 -translate-y-1/2 font-mono text-[10px] text-[#667387] whitespace-nowrap ${
                idx === 0 ? 'translate-x-0' : idx === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2'
              }`}
            >
              {tick.label}
            </div>
          ))}
        </div>
      </div>

      {/* Swimlanes Canvas */}
      <div className="px-4 py-3 overflow-x-auto">
        <div ref={trackRef} className="relative min-w-[640px]" style={{ height: trackHeight }}>
          {/* Vertical Grid Lines */}
          {ticks.map((tick, idx) => (
            <div
              key={idx}
              style={{ left: `${tick.pct}%` }}
              className="pointer-events-none absolute top-0 bottom-0 border-l border-[#161C27]"
            />
          ))}

          {/* Missing-Period Gap Shaded Bands */}
          {gaps.map((gap) => {
            const left = toPct(gap.startMs);
            const right = toPct(gap.endMs);
            const width = Math.max(0.8, right - left);
            return (
              <div
                key={gap.id}
                style={{ left: `${left}%`, width: `${width}%` }}
                className="pointer-events-none absolute top-0 bottom-0 bg-[#D99B43]/[0.05] border-x border-dashed border-[#D99B43]/25 flex items-end justify-center pb-1"
              >
                <span className="rounded-[3px] bg-[#16130C] px-1.5 py-0.5 font-mono text-[9px] text-[#D99B43] border border-[#D99B43]/30 whitespace-nowrap">
                  {formatGapDuration(gap.durationMs)}
                </span>
              </div>
            );
          })}

          {/* Background Layer: Uncertainty Whiskers */}
          {positionedItems.map(({ item, visualLane, earlyPct, latePct }) => {
            if (!item.bounds.hasUncertaintyWindow || latePct <= earlyPct + 0.4) return null;
            const top = visualLane * rowHeight + 21;
            return (
              <div
                key={`whisker-${item.event.id}`}
                style={{
                  top,
                  left: `${earlyPct}%`,
                  width: `${Math.max(1, latePct - earlyPct)}%`,
                }}
                className="pointer-events-none absolute h-0.5 border-t border-dashed border-[#D99B43]/60 z-0"
              />
            );
          })}

          {/* Foreground Layer: Event Bars & Markers */}
          {positionedItems.map(({ item, visualLane, leftPx, pillWidthPx, trueDurationPx }) => {
            const top = visualLane * rowHeight + 8;
            const isSelected = selectedEventId === item.event.id;
            const isHighlighted = Boolean(highlightedEventIds?.has(item.event.id));
            const hasAnomaly = item.anomalyIds.length > 0;
            const color = CATEGORY_COLORS[item.event.category] ?? '#5B8DEF';

            return (
              <button
                key={item.event.id}
                type="button"
                onClick={() => onSelectEvent(item.event.id)}
                title={item.event.title}
                style={{
                  top,
                  left: `${leftPx}px`,
                  width: `${pillWidthPx}px`,
                  borderColor: isSelected
                    ? '#5B8DEF'
                    : hasAnomaly
                      ? '#DC5B66'
                      : isHighlighted
                        ? '#D99B43'
                        : '#283347',
                }}
                className={`absolute h-7 rounded-[4px] border px-2 flex items-center gap-1.5 text-left transition-colors cursor-pointer overflow-hidden ${
                  isSelected
                    ? 'bg-[#172338] text-[#F1F5FB] z-20 shadow-lg'
                    : hasAnomaly
                      ? 'bg-[#211216] text-[#F5C2C7] z-10 hover:bg-[#2A161B]'
                      : 'bg-[#121722] text-[#D8DFEA] hover:bg-[#192131] z-10'
                }`}
              >
                {item.bounds.isDuration && trueDurationPx > 0 && (
                  <span
                    aria-hidden="true"
                    style={{
                      width: `${Math.min(pillWidthPx, Math.max(4, trueDurationPx))}px`,
                      backgroundColor: color,
                    }}
                    className="pointer-events-none absolute left-0 bottom-0 h-[2px] opacity-80"
                  />
                )}
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate text-[11px] font-medium leading-none">
                  {item.event.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
