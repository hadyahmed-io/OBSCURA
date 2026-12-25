import { reconstructTimeline } from '@obscura/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from './app.js';

async function registerUser(built: BuiltApp, email: string, displayName: string) {
  const res = await built.app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, displayName, password: 'timeline-passphrase-2026' },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json();
  const rawSetCookie = res.headers['set-cookie'];
  const cookieStr = Array.isArray(rawSetCookie) ? rawSetCookie[0]! : String(rawSetCookie);
  return {
    cookie: cookieStr.split(';')[0]!,
    csrfToken: body.csrfToken as string,
    userId: body.user.id as string,
  };
}

describe('@obscura/api Phase 4 Timeline integration tests', () => {
  let built: BuiltApp;

  beforeEach(async () => {
    built = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: ':memory:' },
      logger: false,
    });
  });

  afterEach(async () => {
    await built.app.close();
  });

  it('supports timeline event CRUD, entity/evidence linking, filtering, global search, and temporal conflict reconstruction', async () => {
    const auth = await registerUser(built, 'timelead@obscura.local', 'Elena Vance');
    const headers = { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken };

    const invRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers,
      payload: { title: 'Cross-Timezone Customs Incident' },
    });
    const invId = invRes.json().id as string;

    // Create entity & evidence to link
    const entRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/entities`,
      headers,
      payload: { name: 'Viktor Kroll', entityType: 'person' },
    });
    const entityId = entRes.json().id as string;

    const evRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/manual`,
      headers,
      payload: { title: 'Gate Badge Access Log', evidenceType: 'text', contentText: 'Entry 08:10' },
    });
    const evidenceId = evRes.json().id as string;

    // Event 1: Duration event at Berth 4
    const e1Res = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/events`,
      headers,
      payload: {
        title: 'Port Inspection Attendance',
        category: 'movement',
        startTimestamp: '2026-12-18T08:00:00.000Z',
        endTimestamp: '2026-12-18T11:00:00.000Z',
        timezone: 'Europe/London',
        timestampPrecision: 'exact',
        location: 'Berth 4 Terminal',
        associatedEntityIds: [entityId],
        supportingEvidenceIds: [evidenceId],
        confidence: 'high',
      },
    });
    expect(e1Res.statusCode).toBe(201);
    const e1 = e1Res.json();
    expect(e1.associatedEntities).toHaveLength(1);
    expect(e1.supportingEvidence).toHaveLength(1);

    // Event 2: Overlapping event at distinct location for same entity
    const e2Res = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/events`,
      headers,
      payload: {
        title: 'Witness Sighting in Zurich',
        category: 'sighting',
        startTimestamp: '2026-12-18T09:15:00.000Z',
        endTimestamp: '2026-12-18T10:15:00.000Z',
        timezone: 'Europe/Berlin',
        timestampPrecision: 'minute',
        location: 'Zurich Financial District',
        associatedEntityIds: [entityId],
        confidence: 'medium',
      },
    });
    expect(e2Res.statusCode).toBe(201);

    // Event 3: Unknown date record
    const e3Res = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/events`,
      headers,
      payload: {
        title: 'Undated Shell Incorporation Note',
        category: 'document_event',
        timestampPrecision: 'unknown',
        rawDateText: 'Prior to winter shipment',
      },
    });
    expect(e3Res.statusCode).toBe(201);

    // Fetch full timeline payload & run reconstruction engine
    const tlRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/timeline`,
      headers,
    });
    expect(tlRes.statusCode).toBe(200);
    const tl = tlRes.json();
    expect(tl.events).toHaveLength(3);

    const reconstructed = reconstructTimeline(tl.events, {
      entityNames: { [entityId]: 'Viktor Kroll' },
    });
    expect(reconstructed.anchored).toHaveLength(2);
    expect(reconstructed.unanchored).toHaveLength(1);
    expect(reconstructed.overlaps).toHaveLength(1);
    expect(reconstructed.anomalies.some((a) => a.kind === 'impossible_location_overlap')).toBe(true);

    // Filter events by evidenceId
    const evFilterRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/events?evidenceId=${evidenceId}`,
      headers,
    });
    expect(evFilterRes.statusCode).toBe(200);
    expect(evFilterRes.json().items).toHaveLength(1);
    expect(evFilterRes.json().items[0].id).toBe(e1.id);

    // Global Search finds event by location ("Zurich")
    const searchRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/search?q=Zurich',
      headers,
    });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().events).toHaveLength(1);
    expect(searchRes.json().events[0].title).toBe('Witness Sighting in Zurich');

    // Update & Delete event
    const patchRes = await built.app.inject({
      method: 'PATCH',
      url: `/api/v1/investigations/${invId}/events/${e1.id}`,
      headers,
      payload: { notes: 'Verified against terminal camera timestamp.' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().notes).toBe('Verified against terminal camera timestamp.');

    const delRes = await built.app.inject({
      method: 'DELETE',
      url: `/api/v1/investigations/${invId}/events/${e1.id}`,
      headers,
    });
    expect(delRes.statusCode).toBe(200);
  });

  it('strictly isolates timeline events across investigators', async () => {
    const alice = await registerUser(built, 'alice-t@obscura.local', 'Alice');
    const bob = await registerUser(built, 'bob-t@obscura.local', 'Bob');

    const invRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers: { cookie: alice.cookie, 'x-csrf-token': alice.csrfToken },
      payload: { title: 'Alice Timeline Case' },
    });
    const invId = invRes.json().id as string;

    const bobGet = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/timeline`,
      headers: { cookie: bob.cookie },
    });
    expect(bobGet.statusCode).toBe(403);
  });
});
