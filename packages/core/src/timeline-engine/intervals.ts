import type { TimestampPrecision } from '@obscura/shared';
import { localWallTimeToUtcIso, UNSPECIFIED_TIMEZONE } from './timezone.js';
import type { TemporalBounds, TimelineEventInput } from './types.js';

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

function parseRawDateFallback(
  rawDateText: string | null,
  timeZone: string,
): { startMs: number; inferredPrecision: TimestampPrecision } | null {
  if (!rawDateText) return null;
  const trimmed = rawDateText.trim();
  if (!trimmed) return null;

  // YYYY-MM-DD[T ]HH:mm[:ss]
  const isoLocal = trimmed.match(/(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?)/);
  if (isoLocal?.[1]) {
    const hasTime = isoLocal[1].includes('T') || isoLocal[1].includes(' ');
    const iso = localWallTimeToUtcIso(isoLocal[1], timeZone);
    if (iso) {
      return {
        startMs: Date.parse(iso),
        inferredPrecision: hasTime ? 'minute' : 'day',
      };
    }
  }

  // YYYY-MM
  const ym = trimmed.match(/^(\d{4})-(\d{2})$/);
  if (ym) {
    return {
      startMs: Date.UTC(Number(ym[1]), Number(ym[2]) - 1, 1),
      inferredPrecision: 'month',
    };
  }

  // YYYY
  const y = trimmed.match(/^(\d{4})$/);
  if (y) {
    return {
      startMs: Date.UTC(Number(y[1]), 0, 1),
      inferredPrecision: 'year',
    };
  }

  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return { startMs: parsed, inferredPrecision: 'approximate' };
  }
  return null;
}

function precisionWindowHalfSpanMs(precision: TimestampPrecision, baseMs: number): [number, number] {
  const d = new Date(baseMs);
  switch (precision) {
    case 'exact':
      return [0, 0];
    case 'minute':
      return [0, 59_999];
    case 'hour':
      return [0, HOUR_MS - 1];
    case 'day':
      return [0, DAY_MS - 1];
    case 'month': {
      const nextMonth = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
      return [0, Math.max(DAY_MS, nextMonth - baseMs - 1)];
    }
    case 'year': {
      const nextYear = Date.UTC(d.getUTCFullYear() + 1, 0, 1);
      return [0, Math.max(DAY_MS, nextYear - baseMs - 1)];
    }
    case 'approximate':
      return [12 * HOUR_MS, 12 * HOUR_MS];
    case 'unknown':
      return [0, 0];
  }
}

/**
 * Resolves an event's temporal bounds, explicitly representing precision uncertainty
 * and unzoned-local timezone ambiguity without silently treating local times as UTC.
 */
export function resolveTemporalBounds(event: TimelineEventInput): TemporalBounds {
  const timezoneUnspecified =
    !event.timezone || event.timezone.toUpperCase() === UNSPECIFIED_TIMEZONE;

  if (event.timestampPrecision === 'unknown' && !event.startTimestamp && !event.rawDateText) {
    return {
      anchored: false,
      anchorStartMs: null,
      anchorEndMs: null,
      earliestStartMs: null,
      latestStartMs: null,
      earliestEndMs: null,
      latestEndMs: null,
      isDuration: false,
      hasUncertaintyWindow: true,
      timezoneUnspecified,
      invalidRange: false,
    };
  }

  let startMs = event.startTimestamp ? Date.parse(event.startTimestamp) : Number.NaN;
  let effectivePrecision = event.timestampPrecision;

  if (Number.isNaN(startMs)) {
    const fallback = parseRawDateFallback(event.rawDateText, event.timezone);
    if (!fallback) {
      return {
        anchored: false,
        anchorStartMs: null,
        anchorEndMs: null,
        earliestStartMs: null,
        latestStartMs: null,
        earliestEndMs: null,
        latestEndMs: null,
        isDuration: false,
        hasUncertaintyWindow: true,
        timezoneUnspecified,
        invalidRange: false,
      };
    }
    startMs = fallback.startMs;
    if (effectivePrecision === 'unknown') {
      effectivePrecision = fallback.inferredPrecision;
    }
  }

  const rawEndMs = event.endTimestamp ? Date.parse(event.endTimestamp) : Number.NaN;
  const hasEnd = !Number.isNaN(rawEndMs);
  const invalidRange = hasEnd && rawEndMs < startMs;
  const anchorEndMs = hasEnd && !invalidRange ? rawEndMs : startMs;
  const isDuration = hasEnd && rawEndMs > startMs;

  const [beforePad, afterPad] = precisionWindowHalfSpanMs(effectivePrecision, startMs);

  // If timezone is explicitly UNSPECIFIED on a sub-day timestamp, widen uncertainty across UTC-12..UTC+14
  const tzBeforePad =
    timezoneUnspecified &&
    (effectivePrecision === 'exact' ||
      effectivePrecision === 'minute' ||
      effectivePrecision === 'hour')
      ? 14 * HOUR_MS
      : 0;
  const tzAfterPad =
    timezoneUnspecified &&
    (effectivePrecision === 'exact' ||
      effectivePrecision === 'minute' ||
      effectivePrecision === 'hour')
      ? 12 * HOUR_MS
      : 0;

  const earliestStartMs = startMs - beforePad - tzBeforePad;
  const latestStartMs = startMs + afterPad + tzAfterPad;
  const earliestEndMs = isDuration ? anchorEndMs - tzBeforePad : earliestStartMs;
  const latestEndMs = isDuration ? anchorEndMs + afterPad + tzAfterPad : latestStartMs;

  const hasUncertaintyWindow =
    earliestStartMs < startMs || latestEndMs > anchorEndMs || timezoneUnspecified;

  return {
    anchored: true,
    anchorStartMs: startMs,
    anchorEndMs,
    earliestStartMs,
    latestStartMs,
    earliestEndMs,
    latestEndMs,
    isDuration,
    hasUncertaintyWindow,
    timezoneUnspecified,
    invalidRange,
  };
}
