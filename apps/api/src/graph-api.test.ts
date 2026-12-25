import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from './app.js';

async function registerUser(built: BuiltApp, email: string, displayName: string) {
  const res = await built.app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, displayName, password: 'graph-passphrase-2026' },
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

describe('@obscura/api Phase 3 Entity & Graph integration tests', () => {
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

  it('supports entity CRUD, typed relationships with evidence backing, layout persistence, and search', async () => {
    const auth = await registerUser(built, 'graphlead@obscura.local', 'Marcus Hale');
    const headers = { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken };

    const invRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers,
      payload: { title: 'Shipping Shell Network' },
    });
    const invId = invRes.json().id as string;

    // Create supporting manual evidence
    const evRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/manual`,
      headers,
      payload: {
        title: 'Corporate Registry Filing #409',
        evidenceType: 'document',
        source: 'Maritime Registry',
        contentText: 'Viktor Kroll listed as director of Meridian Holdings Ltd.',
      },
    });
    expect(evRes.statusCode).toBe(201);
    const evId = evRes.json().id as string;

    // Create entities
    const ent1Res = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/entities`,
      headers,
      payload: {
        entityType: 'person',
        name: 'Viktor Kroll',
        aliases: ['V. Kroll', 'Kroll-M'],
        description: 'Shipping broker linked to shell companies.',
        attributes: { nationality: 'Unknown', passportCount: 2 },
        confidence: 'medium',
        tags: ['broker', 'key-subject'],
      },
    });
    expect(ent1Res.statusCode).toBe(201);
    const ent1 = ent1Res.json();
    expect(ent1.aliases).toEqual(['V. Kroll', 'Kroll-M']);
    expect(ent1.tags).toHaveLength(2);

    const ent2Res = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/entities`,
      headers,
      payload: {
        entityType: 'organization',
        name: 'Meridian Holdings Ltd',
        confidence: 'high',
        tags: ['shell-company'],
      },
    });
    expect(ent2Res.statusCode).toBe(201);
    const ent2 = ent2Res.json();

    // Self-loop relationship rejected by schema
    const selfLoop = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/relationships`,
      headers,
      payload: {
        sourceEntityId: ent1.id,
        targetEntityId: ent1.id,
        relationshipType: 'KNOWN_ASSOCIATE',
      },
    });
    expect(selfLoop.statusCode).toBe(400);

    // Valid relationship backed by evidence
    const relRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/relationships`,
      headers,
      payload: {
        sourceEntityId: ent1.id,
        targetEntityId: ent2.id,
        relationshipType: 'WORKED_FOR',
        directionality: 'directed',
        confidence: 'high',
        assessmentStatus: 'corroborated',
        description: 'Listed as beneficial director in filing #409.',
        supportingEvidenceIds: [evId],
      },
    });
    expect(relRes.statusCode).toBe(201);
    const rel = relRes.json();
    expect(rel.supportingEvidence).toHaveLength(1);
    expect(rel.supportingEvidence[0].title).toBe('Corporate Registry Filing #409');

    // Save graph layout & verify persistence
    const layoutRes = await built.app.inject({
      method: 'PUT',
      url: `/api/v1/investigations/${invId}/graph/layout`,
      headers,
      payload: {
        positions: [
          { entityId: ent1.id, graphX: 120.5, graphY: 240.25, pinned: true },
          { entityId: ent2.id, graphX: 480, graphY: 240.25, pinned: false },
        ],
      },
    });
    expect(layoutRes.statusCode).toBe(200);
    expect(layoutRes.json().updatedCount).toBe(2);

    const graphRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/graph`,
      headers,
    });
    expect(graphRes.statusCode).toBe(200);
    const graph = graphRes.json();
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toHaveLength(1);
    const savedEnt1 = graph.nodes.find((n: any) => n.id === ent1.id);
    expect(savedEnt1.graphX).toBe(120.5);
    expect(savedEnt1.pinned).toBe(true);
    expect(savedEnt1.degree).toBe(1);

    // Search by alias finds Viktor Kroll
    const searchRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/search?q=Kroll-M',
      headers,
    });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().entities).toHaveLength(1);
    expect(searchRes.json().entities[0].name).toBe('Viktor Kroll');

    // Delete entity cascades its relationship cleanly
    const delRes = await built.app.inject({
      method: 'DELETE',
      url: `/api/v1/investigations/${invId}/entities/${ent1.id}`,
      headers,
    });
    expect(delRes.statusCode).toBe(200);

    const afterGraph = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/graph`,
      headers,
    });
    expect(afterGraph.json().nodes).toHaveLength(1);
    expect(afterGraph.json().edges).toHaveLength(0);
  });

  it('isolates entities, relationships, and graph payloads between investigators', async () => {
    const alice = await registerUser(built, 'alice-g@obscura.local', 'Alice');
    const bob = await registerUser(built, 'bob-g@obscura.local', 'Bob');

    const invRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers: { cookie: alice.cookie, 'x-csrf-token': alice.csrfToken },
      payload: { title: 'Alice Graph Case' },
    });
    const invId = invRes.json().id as string;

    const bobGraph = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/graph`,
      headers: { cookie: bob.cookie },
    });
    expect(bobGraph.statusCode).toBe(403);

    const bobCreate = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/entities`,
      headers: { cookie: bob.cookie, 'x-csrf-token': bob.csrfToken },
      payload: { name: 'Injected Node', entityType: 'person' },
    });
    expect(bobCreate.statusCode).toBe(403);
  });
});
