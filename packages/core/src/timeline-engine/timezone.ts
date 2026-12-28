import type { TimestampPrecision } from '@obscura/shared';

export const UNSPECIFIED_TIMEZONE = 'UNSPECIFIED';

export const COMMON_TIMEZONES = [
  { value: 'UTC', label: 'UTC' },
  { value: UNSPECIFIED_TIMEZONE, label: 'Not known' },
  { value: 'America/New_York', label: 'New York' },
  { value: 'America/Chicago', label: 'Chicago' },
  { value: 'America/Denver', label: 'Denver' },
  { value: 'America/Los_Angeles', label: 'Los Angeles' },
  { value: 'Europe/London', label: 'London' },
  { value: 'Europe/Berlin', label: 'Berlin' },
  { value: 'Europe/Paris', label: 'Paris' },
  { value: 'Africa/Cairo', label: 'Cairo' },
  { value: 'Asia/Dubai', label: 'Dubai' },
  { value: 'Asia/Singapore', label: 'Singapore' },
  { value: 'Asia/Tokyo', label: 'Tokyo' },
  { value: 'Australia/Sydney', label: 'Sydney' },
] as const;

const MAX_CACHED_ZONES = 512;
const tzValidityCache = new Map<string, boolean>();
const dtfCache = new Map<string, Intl.DateTimeFormat>();

function getCachedFormatter(
  cacheKey: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  let formatter = dtfCache.get(cacheKey);
  if (!formatter) {
    if (dtfCache.size >= MAX_CACHED_ZONES * 4) {
      dtfCache.clear();
    }
    formatter = new Intl.DateTimeFormat(locale, options);
    dtfCache.set(cacheKey, formatter);
  }
  return formatter;
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone === UNSPECIFIED_TIMEZONE) return false;
  const cached = tzValidityCache.get(timeZone);
  if (cached !== undefined) return cached;
  let valid = false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    valid = true;
  } catch {
    valid = false;
  }
  if (tzValidityCache.size >= MAX_CACHED_ZONES) {
    tzValidityCache.clear();
  }
  tzValidityCache.set(timeZone, valid);
  return valid;
}

/**
 * Returns the offset in milliseconds between UTC and wall-clock time in `timeZone`
 * at the given UTC epoch ms (`wallClockAsUtcMs - utcMs`).
 */
export function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  if (timeZone === 'UTC' || timeZone === 'Etc/UTC') return 0;
  if (!isValidIanaTimeZone(timeZone)) return 0;

  const dtf = getCachedFormatter(`parts|${timeZone}`, 'en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = dtf.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }

  const wallAsUtc = Date.UTC(
    map.year ?? 1970,
    (map.month ?? 1) - 1,
    map.day ?? 1,
    map.hour === 24 ? 0 : (map.hour ?? 0),
    map.minute ?? 0,
    map.second ?? 0,
  );
  return wallAsUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Converts a local wall-clock datetime string (`YYYY-MM-DDTHH:mm[:ss]`) in an explicit
 * IANA timezone into a canonical UTC ISO-8601 timestamp string.
 * Uses two-pass fixed-point iteration to resolve DST transitions cleanly.
 */
export function localWallTimeToUtcIso(wallTimeLocal: string, timeZone: string): string | null {
  const match = wallTimeLocal
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4] ?? 0);
  const minute = Number(match[5] ?? 0);
  const second = Number(match[6] ?? 0);

  const wallUtcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  // Date.UTC turns 31 February into 3 March. A date that does not exist is a typing mistake.
  const check = new Date(wallUtcGuess);
  if (
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }

  if (timeZone === 'UTC' || timeZone === UNSPECIFIED_TIMEZONE || !isValidIanaTimeZone(timeZone)) {
    return new Date(wallUtcGuess).toISOString();
  }

  const offset1 = getTimeZoneOffsetMs(wallUtcGuess, timeZone);
  const refined1 = wallUtcGuess - offset1;
  const offset2 = getTimeZoneOffsetMs(refined1, timeZone);
  const finalUtcMs = wallUtcGuess - offset2;
  return new Date(finalUtcMs).toISOString();
}

/**
 * Formats an epoch timestamp in a target IANA timezone respecting timestamp precision.
 */
export function formatTemporalDisplay(
  utcMs: number,
  timeZone: string,
  precision: TimestampPrecision,
): string {
  const safeTz = isValidIanaTimeZone(timeZone) ? timeZone : 'UTC';
  const date = new Date(utcMs);

  if (precision === 'year') {
    return getCachedFormatter(`year|${safeTz}`, 'en-CA', {
      timeZone: safeTz,
      year: 'numeric',
    }).format(date);
  }
  if (precision === 'month') {
    return getCachedFormatter(`month|${safeTz}`, 'en-US', {
      timeZone: safeTz,
      year: 'numeric',
      month: 'short',
    }).format(date);
  }
  if (precision === 'day') {
    return getCachedFormatter(`day|${safeTz}`, 'en-CA', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  const variant = precision === 'exact' ? 'exact' : 'minute';
  const formatted = getCachedFormatter(`${variant}|${safeTz}`, 'en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    ...(precision === 'exact' ? { second: '2-digit' } : {}),
    hourCycle: 'h23',
  }).format(date);

  const tzSuffix = timeZone === UNSPECIFIED_TIMEZONE ? ' (time zone not known)' : ` ${safeTz}`;
  return `${formatted.replace(',', '')}${tzSuffix}`;
}

export function formatDayKeyInTimeZone(utcMs: number, timeZone: string): string {
  const safeTz = isValidIanaTimeZone(timeZone) ? timeZone : 'UTC';
  return getCachedFormatter(`day|${safeTz}`, 'en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(utcMs));
}

export function formatMonthKeyInTimeZone(utcMs: number, timeZone: string): string {
  return formatDayKeyInTimeZone(utcMs, timeZone).slice(0, 7);
}
