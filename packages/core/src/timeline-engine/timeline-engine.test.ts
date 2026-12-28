import { describe, expect, it } from 'vitest';
import {
  localWallTimeToUtcIso,
  reconstructTimeline,
  resolveTemporalBounds,
  UNSPECIFIED_TIMEZONE,
  type TimelineEventInput,
} from './index.js';

function makeEvent(overrides: Partial<TimelineEventInput> & { id: string; title: string }): TimelineEventInput {
  return {
    category: 'general',
    startTimestamp: null,
    endTimestamp: null,
    rawDateText: null,
    timezone: 'UTC',
    timestampPrecision: 'exact',
    location: null,
    associatedEntityIds: [],
    supportingEvidenceIds: [],
    ...overrides,
  };
}

describe('@obscura/core timeline-engine', () => {
  it('converts local wall-clock times accurately across IANA timezones and DST', () => {
    // Winter EST (UTC-5)
    expect(localWallTimeToUtcIso('2026-12-18T08:10:00', 'America/New_York')).toBe(
      '2026-12-18T13:10:00.000Z',
    );
    // Summer EDT (UTC-4)
    expect(localWallTimeToUtcIso('2026-07-18T08:10:00', 'America/New_York')).toBe(
      '2026-07-18T12:10:00.000Z',
    );
    // Asia/Tokyo (UTC+9)
    expect(localWallTimeToUtcIso('2026-12-18T17:10:00', 'Asia/Tokyo')).toBe(
      '2026-12-18T08:10:00.000Z',
    );
  });

  it('does not assume UTC when timezone is UNSPECIFIED and flags timezone ambiguity', () => {
    const ev = makeEvent({
      id: 'e-unzoned',
      title: 'Unzoned Local Log Entry',
      startTimestamp: '2026-12-18T08:00:00.000Z',
      timezone: UNSPECIFIED_TIMEZONE,
      timestampPrecision: 'exact',
    });

    const bounds = resolveTemporalBounds(ev);
    expect(bounds.timezoneUnspecified).toBe(true);
    expect(bounds.hasUncertaintyWindow).toBe(true);
    expect(bounds.earliestStartMs!).toBeLessThan(bounds.anchorStartMs!);
    expect(bounds.latestEndMs!).toBeGreaterThan(bounds.anchorEndMs!);

    const result = reconstructTimeline([ev]);
    expect(result.anchored[0]?.orderingStatus).toBe('estimated');
    expect(result.anomalies.some((a) => a.kind === 'timezone_ambiguity')).toBe(true);
  });

  it('distinguishes established ordering from estimated ordering and isolates unknown-date events', () => {
    const events: TimelineEventInput[] = [
      makeEvent({
        id: 'e1',
        title: 'Gate Entry',
        startTimestamp: '2026-12-18T08:00:00.000Z',
        timestampPrecision: 'exact',
      }),
      makeEvent({
        id: 'e2',
        title: 'Approximate Witness Sighting',
        startTimestamp: '2026-12-18T12:00:00.000Z',
        timestampPrecision: 'approximate',
      }),
      makeEvent({
        id: 'e3',
        title: 'Confirmed Wire Transfer',
        startTimestamp: '2026-12-22T15:30:00.000Z',
        timestampPrecision: 'exact',
      }),
      makeEvent({
        id: 'e4',
        title: 'Undated Document Note',
        timestampPrecision: 'unknown',
        rawDateText: 'Sometime prior to audit',
      }),
    ];

    const res = reconstructTimeline(events);
    expect(res.anchored.map((x) => x.event.id)).toEqual(['e1', 'e2', 'e3']);
    expect(res.unanchored.map((x) => x.event.id)).toEqual(['e4']);

    // e1 overlaps e2's ±12h approximate window -> both estimated; e3 is 4 days later -> established
    expect(res.anchored.find((x) => x.event.id === 'e2')?.orderingStatus).toBe('estimated');
    expect(res.anchored.find((x) => x.event.id === 'e3')?.orderingStatus).toBe('established');
    expect(res.gaps.length).toBeGreaterThanOrEqual(1);
  });

  it('assigns non-colliding swimlanes and detects impossible simultaneous locations for a shared entity', () => {
    const events: TimelineEventInput[] = [
      makeEvent({
        id: 'e1',
        title: 'Vessel Inspection at Berth 4',
        startTimestamp: '2026-12-18T08:00:00.000Z',
        endTimestamp: '2026-12-18T11:00:00.000Z',
        location: 'Berth 4 Terminal',
        associatedEntityIds: ['person-1'],
      }),
      makeEvent({
        id: 'e2',
        title: 'In-Person Bank Meeting',
        startTimestamp: '2026-12-18T09:30:00.000Z',
        endTimestamp: '2026-12-18T10:30:00.000Z',
        location: 'Zurich Branch Office',
        associatedEntityIds: ['person-1'],
      }),
    ];

    const res = reconstructTimeline(events, {
      entityNames: { 'person-1': 'Viktor Kroll' },
    });

    expect(res.laneCount).toBe(2);
    expect(res.anchored[0]?.lane).not.toBe(res.anchored[1]?.lane);
    expect(res.overlaps).toHaveLength(1);
    expect(res.overlaps[0]?.sharedEntityIds).toEqual(['person-1']);

    const locAnomaly = res.anomalies.find((a) => a.kind === 'impossible_location_overlap');
    expect(locAnomaly).toBeDefined();
    expect(locAnomaly?.severity).toBe('high');
    expect(locAnomaly?.explanation).toContain('Viktor Kroll');
  });

  it('flags end-before-start errors and explicit chronological constraint violations', () => {
    const events: TimelineEventInput[] = [
      makeEvent({
        id: 'e-bad',
        title: 'Inverted Duration Event',
        startTimestamp: '2026-12-18T12:00:00.000Z',
        endTimestamp: '2026-12-18T09:00:00.000Z',
      }),
      makeEvent({
        id: 'e-late',
        title: 'Invoice Issued',
        startTimestamp: '2026-12-19T10:00:00.000Z',
      }),
      makeEvent({
        id: 'e-early',
        title: 'Goods Delivered',
        startTimestamp: '2026-12-17T10:00:00.000Z',
      }),
    ];

    const res = reconstructTimeline(events, {
      constraints: [{ beforeEventId: 'e-late', afterEventId: 'e-early' }],
    });

    expect(res.anomalies.some((a) => a.kind === 'end_before_start')).toBe(true);
    expect(res.anomalies.some((a) => a.kind === 'constraint_violation')).toBe(true);
  });

  it('supports entity-specific and evidence-specific timeline filtering', () => {
    const events: TimelineEventInput[] = [
      makeEvent({
        id: 'e1',
        title: 'Alpha',
        startTimestamp: '2026-12-18T08:00:00.000Z',
        associatedEntityIds: ['ent-a'],
        supportingEvidenceIds: ['ev-1'],
      }),
      makeEvent({
        id: 'e2',
        title: 'Beta',
        startTimestamp: '2026-12-18T10:00:00.000Z',
        associatedEntityIds: ['ent-b'],
        supportingEvidenceIds: ['ev-2'],
      }),
    ];

    expect(reconstructTimeline(events, { entityId: 'ent-a' }).anchored).toHaveLength(1);
    expect(reconstructTimeline(events, { evidenceId: 'ev-2' }).anchored[0]?.event.id).toBe('e2');
  });

  it('does not report a gap while a longer event is still going on', () => {
    const result = reconstructTimeline(
      [
        makeEvent({
          id: 'voyage',
          title: 'Voyage',
          startTimestamp: '2026-11-01T00:00:00.000Z',
          endTimestamp: '2026-11-20T00:00:00.000Z',
        }),
        makeEvent({ id: 'call', title: 'Call', startTimestamp: '2026-11-02T00:00:00.000Z' }),
        makeEvent({ id: 'arrival', title: 'Arrival', startTimestamp: '2026-11-19T00:00:00.000Z' }),
        makeEvent({ id: 'later', title: 'Later', startTimestamp: '2026-12-20T00:00:00.000Z' }),
      ],
      { gapThresholdMs: 3 * 24 * 3600 * 1000 },
    );
    expect(result.gaps.map((g) => [g.beforeEventId, g.afterEventId])).toEqual([
      ['voyage', 'later'],
    ]);
  });

  it('refuses dates and times that do not exist instead of moving them', () => {
    expect(localWallTimeToUtcIso('2026-02-31', 'UTC')).toBeNull();
    expect(localWallTimeToUtcIso('2026-13-01', 'UTC')).toBeNull();
    expect(localWallTimeToUtcIso('2026-12-18 24:30', 'UTC')).toBeNull();
    expect(localWallTimeToUtcIso('2028-02-29', 'UTC')).toBe('2028-02-29T00:00:00.000Z');
  });
});
