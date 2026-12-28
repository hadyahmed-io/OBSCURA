import { getTimeZoneOffsetMs } from '@obscura/core';
import { describe, expect, it } from 'vitest';
import { axisTicks, formatDuration, formatEventClock } from './event-time.js';

const ticks = (from: string, to: string, zone: string) =>
  axisTicks(Date.parse(from), Date.parse(to), 8, zone, (ms) => getTimeZoneOffsetMs(ms, zone)).map(
    (t) => new Date(t.ms).toISOString(),
  );

describe('event times', () => {
  it('puts axis marks on whole hours of the shown time zone', () => {
    expect(ticks('2026-11-14T03:47:00Z', '2026-11-14T08:30:00Z', 'UTC')).toEqual([
      '2026-11-14T04:00:00.000Z',
      '2026-11-14T05:00:00.000Z',
      '2026-11-14T06:00:00.000Z',
      '2026-11-14T07:00:00.000Z',
      '2026-11-14T08:00:00.000Z',
    ]);
  });

  it('keeps day marks at midnight when the clocks change', () => {
    // New York leaves daylight saving time on 1 November 2026.
    expect(ticks('2026-10-30T12:00:00Z', '2026-11-03T12:00:00Z', 'America/New_York')).toContain(
      '2026-11-02T05:00:00.000Z',
    );
    expect(ticks('2026-10-30T12:00:00Z', '2026-11-03T12:00:00Z', 'America/New_York')).toContain(
      '2026-10-31T04:00:00.000Z',
    );
  });

  it('marks months and years on long timelines', () => {
    expect(ticks('2026-01-15T00:00:00Z', '2026-07-15T00:00:00Z', 'UTC')).toEqual([
      '2026-02-01T00:00:00.000Z',
      '2026-03-01T00:00:00.000Z',
      '2026-04-01T00:00:00.000Z',
      '2026-05-01T00:00:00.000Z',
      '2026-06-01T00:00:00.000Z',
      '2026-07-01T00:00:00.000Z',
    ]);
    const years = ticks('1990-05-01T00:00:00Z', '2026-07-15T00:00:00Z', 'UTC');
    expect(years.length).toBeGreaterThan(3);
    expect(years.every((t) => t.includes('-01-01T00:00'))).toBe(true);
  });

  it('shows no more detail than the source gave', () => {
    const ms = Date.parse('2026-11-14T08:10:00Z');
    expect(formatEventClock(ms, 'UTC', 'day')).toBe('Any time');
    expect(formatEventClock(ms, 'UTC', 'approximate')).toBe('about 08:10');
    expect(formatDuration(90 * 60_000)).toBe('1.5 h');
  });
});
