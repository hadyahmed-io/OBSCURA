import { COMMON_TIMEZONES, isValidIanaTimeZone } from '@obscura/core';
import type { TimestampPrecision } from '@obscura/shared';

export { PRECISION_LABELS } from '@obscura/shared';

const FIELDS: Record<TimestampPrecision, Intl.DateTimeFormatOptions> = {
  year: { year: 'numeric' },
  month: { year: 'numeric', month: 'long' },
  day: { year: 'numeric', month: 'short', day: 'numeric' },
  hour: { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
  minute: { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
  exact: {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  },
  approximate: {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  },
  unknown: { year: 'numeric', month: 'short', day: 'numeric' },
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatIn(ms: number, timeZone: string, options: Intl.DateTimeFormatOptions): string {
  const zone = isValidIanaTimeZone(timeZone) ? timeZone : 'UTC';
  const key = `${zone}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(undefined, {
      ...options,
      ...(options.hour ? { hourCycle: 'h23' } : {}),
      timeZone: zone,
    });
    formatters.set(key, formatter);
  }
  return formatter.format(ms);
}

/** Shows no more detail than the source gave: "about Nov 14, 2026, 08:00". */
export function formatEventTime(
  ms: number,
  timeZone: string,
  precision: TimestampPrecision,
): string {
  const text = formatIn(ms, timeZone, FIELDS[precision]);
  return precision === 'approximate' ? `about ${text}` : text;
}

/** For a list already grouped by day, where repeating the date adds nothing. */
export function formatEventClock(ms: number, timeZone: string, precision: TimestampPrecision) {
  if (precision === 'day' || precision === 'month' || precision === 'year') return 'Any time';
  const clock = formatIn(ms, timeZone, {
    hour: '2-digit',
    minute: '2-digit',
    ...(precision === 'exact' ? { second: '2-digit' } : {}),
  }).replace(/:00$/, (seconds) => (precision === 'exact' ? '' : seconds));
  return precision === 'approximate' ? `about ${clock}` : clock;
}

export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  if (hours < 48) return `${Number(hours.toFixed(1))} h`;
  return `${Number((hours / 24).toFixed(1))} days`;
}

export function zoneName(timeZone: string): string {
  return (
    COMMON_TIMEZONES.find((z) => z.value === timeZone)?.label ??
    timeZone.split('/').pop()!.replace(/_/g, ' ')
  );
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const STEPS = [
  5 * 60_000,
  15 * 60_000,
  HOUR,
  3 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  2 * DAY,
  7 * DAY,
  14 * DAY,
];
const MONTH_STEPS = [1, 3, 6, 12, 24, 60, 120, 240];

/** Round times for the axis: whole hours, days or months, never "03:47". */
export function axisTicks(
  from: number,
  to: number,
  wanted: number,
  timeZone: string,
  offsetAt: (ms: number) => number,
): Array<{ ms: number; label: string }> {
  const ticks: Array<{ ms: number; label: string }> = [];
  const step = STEPS.find((s) => (to - from) / s <= wanted);
  if (step) {
    const wallStart = Math.ceil((from + offsetAt(from)) / step) * step;
    for (let wall = wallStart; ; wall += step) {
      const ms = wall - offsetAt(wall - offsetAt(from));
      if (ms > to) break;
      const midnight = wall % DAY === 0;
      ticks.push({
        ms,
        label:
          step >= DAY || midnight
            ? formatIn(ms, timeZone, { month: 'short', day: 'numeric' })
            : formatIn(ms, timeZone, { hour: '2-digit', minute: '2-digit' }),
      });
    }
    return ticks;
  }
  const months = MONTH_STEPS.find((m) => (to - from) / (m * 30 * DAY) <= wanted) ?? 600;
  const first = new Date(from);
  for (let i = 0; i < 500; i++) {
    const month = Math.ceil((first.getUTCFullYear() * 12 + first.getUTCMonth() + 1) / months + i);
    const wall = Date.UTC(2000, month * months - 24_000, 1);
    const ms = wall - offsetAt(wall);
    if (ms > to) break;
    if (ms < from) continue;
    ticks.push({
      ms,
      label: formatIn(
        ms,
        timeZone,
        months >= 12 ? { year: 'numeric' } : { month: 'short', year: 'numeric' },
      ),
    });
  }
  return ticks;
}
