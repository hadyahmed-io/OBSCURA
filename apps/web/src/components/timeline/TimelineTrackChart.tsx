import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { getTimeZoneOffsetMs, type ReconstructedEvent, type TimelineGap } from '@obscura/core';
import type { TimelineEventRecord } from '@obscura/shared';
import { cn } from '@obscura/ui';
import { axisTicks, formatDuration, formatEventTime } from '../../lib/event-time.js';

type Item = ReconstructedEvent<TimelineEventRecord>;

interface Placed {
  item: Item;
  row: number;
  /** Where the event really starts and ends, in pixels. Never moved to make room. */
  startPx: number;
  endPx: number;
  labelLeftPx: number;
  labelWidthPx: number;
}

const ROW = 34;
const ZOOMS = [1, 2, 4, 8, 16];

/**
 * Events drawn to scale. A dot is a moment, a bar is something that lasted, and a dashed line shows
 * when it may have happened if the source is not exact.
 */
export function TimelineTrackChart({
  items,
  spanStartMs,
  spanEndMs,
  gaps,
  displayTimeZone,
  selectedEventId,
  highlightedEventIds,
  onSelectEvent,
}: {
  items: Item[];
  spanStartMs: number;
  spanEndMs: number;
  gaps: TimelineGap[];
  displayTimeZone: string;
  selectedEventId: string | null;
  highlightedEventIds: ReadonlySet<string> | null;
  onSelectEvent: (eventId: string) => void;
}) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frameWidth, setFrameWidth] = useState(900);
  const [zoom, setZoom] = useState(0);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => setFrameWidth(Math.floor(frame.clientWidth) || 900);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const width = Math.max(640, frameWidth) * ZOOMS[zoom]!;
  const { from, to } = useMemo(() => {
    const span = Math.max(3_600_000, spanEndMs - spanStartMs);
    return { from: spanStartMs - span * 0.03, to: spanEndMs + span * 0.03 };
  }, [spanEndMs, spanStartMs]);
  const px = (ms: number) => ((ms - from) / (to - from)) * width;

  const ticks = useMemo(
    () =>
      axisTicks(from, to, Math.max(4, Math.floor(width / 110)), displayTimeZone, (ms) =>
        getTimeZoneOffsetMs(ms, displayTimeZone),
      ),
    [displayTimeZone, from, to, width],
  );

  const { placed, rows } = useMemo(() => {
    const taken: Array<Array<[number, number]>> = [];
    const result: Placed[] = items.map((item) => {
      const startPx = px(item.bounds.anchorStartMs!);
      const endPx = Math.max(startPx + 10, px(item.bounds.anchorEndMs!));
      const labelWidthPx = Math.min(340, item.event.title.length * 6.9 + 16);
      const fitsRight = endPx + labelWidthPx + 4 <= width;
      const labelLeftPx = fitsRight ? endPx + 4 : Math.max(0, startPx - labelWidthPx - 4);
      const left = Math.min(startPx, labelLeftPx) - 6;
      const right = Math.max(endPx, labelLeftPx + labelWidthPx) + 6;
      let row = taken.findIndex((spans) => spans.every(([a, b]) => right <= a || left >= b));
      if (row === -1) row = taken.push([]) - 1;
      taken[row]!.push([left, right]);
      return { item, row, startPx, endPx, labelLeftPx, labelWidthPx };
    });
    return { placed: result, rows: Math.max(1, taken.length) };
    // px only depends on the values listed here.
  }, [from, items, to, width]);

  // Follow the chosen event when the chart is wider than its frame.
  useEffect(() => {
    const target = placed.find((p) => p.item.event.id === selectedEventId);
    const frame = frameRef.current;
    if (!target || !frame || width <= frame.clientWidth) return;
    const middle = target.startPx - frame.clientWidth / 2;
    frame.scrollTo?.({ left: middle, behavior: 'auto' });
  }, [placed, selectedEventId, width]);

  const zoomButton =
    'flex h-8 w-8 items-center justify-center rounded-md border border-edge text-ink transition-colors hover:bg-raised disabled:opacity-40';

  return (
    <section aria-label="Events drawn to scale" className="print-blue bg-ground overflow-hidden rounded-lg text-ink">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 pt-3 text-xs text-soft">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border-2 border-ink" />
            Moment
          </span>
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-7 rounded-sm border-2 border-ink" />
            Lasted a while
          </span>
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="w-7 border-t-2 border-dashed border-edge" />
            Could be any time in here
          </span>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            aria-label="Further away"
            disabled={zoom === 0}
            onClick={() => setZoom((z) => z - 1)}
            className={zoomButton}
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Closer"
            disabled={zoom === ZOOMS.length - 1}
            onClick={() => setZoom((z) => z + 1)}
            className={zoomButton}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div ref={frameRef} tabIndex={0} aria-label="Scroll the timeline" className="mt-3 overflow-x-auto focus-visible:-outline-offset-2">
        <div className="relative" style={{ width, height: rows * ROW + 46 }}>
          {ticks.map((tick) => (
            <div
              key={tick.ms}
              style={{ left: px(tick.ms) }}
              className="pointer-events-none absolute inset-y-0 border-l border-line"
            >
              <span className="absolute top-0 left-1.5 text-2xs whitespace-nowrap tabular-nums text-soft">
                {tick.label}
              </span>
            </div>
          ))}

          {gaps.map((gap) => (
            <div
              key={gap.id}
              style={{ left: px(gap.startMs), width: px(gap.endMs) - px(gap.startMs) }}
              className="pointer-events-none absolute top-6 bottom-0 flex items-end justify-center overflow-hidden bg-raised/50 pb-1 text-2xs whitespace-nowrap text-soft"
            >
              {px(gap.endMs) - px(gap.startMs) > 170 &&
                `Nothing known for ${formatDuration(gap.durationMs)}`}
            </div>
          ))}

          {placed.map(({ item, row, startPx, endPx, labelLeftPx, labelWidthPx }) => {
            const { event, bounds } = item;
            const isSelected = selectedEventId === event.id;
            const isLit = isSelected || Boolean(highlightedEventIds?.has(event.id));
            const dimmed = Boolean(highlightedEventIds?.size) && !isLit;
            const hasProblem = item.anomalyIds.length > 0;
            const top = 26 + row * ROW;
            const early = px(bounds.earliestStartMs!);
            const late = px(bounds.latestEndMs!);
            const left = Math.min(startPx, labelLeftPx);
            const markWidth = bounds.isDuration ? endPx - startPx : 12;
            return (
              <div key={event.id} className={cn('transition-opacity', dimmed && 'opacity-35')}>
                {bounds.hasUncertaintyWindow && late > early + 2 && (
                  <div
                    aria-hidden="true"
                    style={{ top: top + 13, left: early, width: late - early }}
                    className="pointer-events-none absolute border-t-2 border-dashed border-edge"
                  />
                )}
                <button
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${event.title}, ${formatEventTime(bounds.anchorStartMs!, displayTimeZone, event.timestampPrecision)}${hasProblem ? ', something to check' : ''}`}
                  title={event.title}
                  onClick={() => onSelectEvent(event.id)}
                  style={{
                    top,
                    left,
                    width: Math.max(endPx, labelLeftPx + labelWidthPx) - left,
                  }}
                  className="group absolute h-7 text-left"
                >
                  <span
                    aria-hidden="true"
                    style={{ left: startPx - left - (bounds.isDuration ? 0 : 1), width: markWidth }}
                    className={cn(
                      'absolute top-2 h-3 border-2',
                      bounds.isDuration ? 'rounded-sm' : 'rounded-full',
                      hasProblem ? 'border-warn' : 'border-ink',
                      isLit ? (hasProblem ? 'bg-warn' : 'bg-ink') : 'bg-ground',
                    )}
                  />
                  <span
                    dir="auto"
                    style={{ left: labelLeftPx - left, width: labelWidthPx }}
                    className={cn(
                      'absolute top-1 truncate rounded-sm px-1.5 text-xs leading-5 group-hover:underline',
                      isSelected ? 'bg-ink font-semibold text-ground' : 'bg-ground',
                    )}
                  >
                    {event.title}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
