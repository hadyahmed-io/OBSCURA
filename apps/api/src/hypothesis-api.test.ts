import type {
  GlobalSearchResponse,
  HypothesisDetail,
  InvestigationHypothesesPayload,
} from '@obscura/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from './app.js';

async function registerUser(built: BuiltApp, email: string, displayName: string) {
  const res = await built.app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, displayName, password: 'hypothesis-passphrase-2026' },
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

describe('@obscura/api Phase 6 Hypothesis Management & Audit integration tests', () => {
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

  it('supports hypothesis CRUD, evidence stances, deletion safeguard, revision history, search indexing, and user isolation', async () => {
    const analystA = await registerUser(built, 'hyp-a@obscura.local', 'Elena Vance');
    const analystB = await registerUser(built, 'hyp-b@obscura.local', 'Marcus Cole');
    const headersA = { cookie: analystA.cookie, 'x-csrf-token': analystA.csrfToken };
    const headersB = { cookie: analystB.cookie, 'x-csrf-token': analystB.csrfToken };

    const invId = (
      await built.app.inject({
        method: 'POST',
        url: '/api/v1/investigations',
        headers: headersA,
        payload: { title: 'Meridian Transshipment Case' },
      })
    ).json().id as string;

    const entId = (
      await built.app.inject({
        method: 'POST',
        url: `/api/v1/investigations/${invId}/entities`,
        headers: headersA,
        payload: { name: 'Viktor Kroll', entityType: 'person' },
      })
    ).json().id as string;

    const ev1Id = (
      await built.app.inject({
        method: 'POST',
        url: `/api/v1/investigations/${invId}/evidence/manual`,
        headers: headersA,
        payload: { title: 'AIS Signal Gap Log', evidenceType: 'dataset', contentText: '4h AIS gap' },
      })
    ).json().id as string;

    const ev2Id = (
      await built.app.inject({
        method: 'POST',
        url: `/api/v1/investigations/${invId}/evidence/manual`,
        headers: headersA,
        payload: { title: 'Zurich Bank CCTV', evidenceType: 'video', contentText: 'Observed 09:15' },
      })
    ).json().id as string;

    // 1. Create competing hypotheses
    const h1Res = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/hypotheses`,
      headers: headersA,
      payload: {
        title: 'H1: Deliberate Transponder Spoofing & Transshipment',
        description: 'Transponder was disabled intentionally during off-manifest cargo unloading.',
        status: 'under_review',
        epistemicCategory: 'hypothesis',
        assumptions: ['AIS unit was manually powered off', 'Night crane crew was coordinated'],
        unresolvedQuestions: ['Which barge received the containers?'],
        relatedEntityIds: [entId],
        investigatorAssessment: 'Requires verification against Zurich CCTV.',
      },
    });
    expect(h1Res.statusCode).toBe(201);
    const h1 = h1Res.json() as HypothesisDetail;
    expect(h1.revisionHistory).toHaveLength(1);
    expect(h1.revisionHistory[0]?.version).toBe(1);
    expect(h1.relatedEntities).toHaveLength(1);

    // 2. Link supporting & contradicting evidence
    const link1Res = await built.app.inject({
      method: 'PUT',
      url: `/api/v1/investigations/${invId}/hypotheses/${h1.id}/evidence`,
      headers: headersA,
      payload: {
        evidenceId: ev1Id,
        stance: 'supports',
        notes: '4-hour AIS outage overlaps off-manifest berth window.',
      },
    });
    expect(link1Res.statusCode).toBe(200);
    expect((link1Res.json() as HypothesisDetail).revisionHistory).toHaveLength(2);

    const link2Res = await built.app.inject({
      method: 'PUT',
      url: `/api/v1/investigations/${invId}/hypotheses/${h1.id}/evidence`,
      headers: headersA,
      payload: {
        evidenceId: ev2Id,
        stance: 'contradicts',
        notes: 'Places Viktor Kroll in Zurich rather than on pier.',
      },
    });
    expect(link2Res.statusCode).toBe(200);
    const afterLinks = link2Res.json() as HypothesisDetail;
    expect(afterLinks.evidenceLinks).toHaveLength(2);
    expect(afterLinks.revisionHistory).toHaveLength(3);

    // 3. Safeguard: deleting evidence linked to a hypothesis must return 409 Conflict
    const blockedDelRes = await built.app.inject({
      method: 'DELETE',
      url: `/api/v1/investigations/${invId}/evidence/${ev1Id}`,
      headers: headersA,
    });
    expect(blockedDelRes.statusCode).toBe(409);

    // 4. Update hypothesis status & assessment -> revision v4 with changed fields
    const patchRes = await built.app.inject({
      method: 'PATCH',
      url: `/api/v1/investigations/${invId}/hypotheses/${h1.id}`,
      headers: headersA,
      payload: {
        status: 'challenged',
        investigatorAssessment: 'Challenged by Zurich CCTV until travel records are obtained.',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const patched = patchRes.json() as HypothesisDetail;
    expect(patched.status).toBe('challenged');
    expect(patched.revisionHistory).toHaveLength(4);
    expect(patched.revisionHistory[3]?.changedFields).toContain('status');
    expect(patched.auditHistory.length).toBeGreaterThanOrEqual(4);

    // 5. Global Search indexes hypothesis titles & assumptions
    const searchRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/search?q=transshipment&recordType=hypothesis',
      headers: headersA,
    });
    expect(searchRes.statusCode).toBe(200);
    const searchData = searchRes.json() as GlobalSearchResponse;
    expect(searchData.hypotheses).toHaveLength(1);
    expect(searchData.hypotheses[0]?.id).toBe(h1.id);

    // 6. Strict cross-investigator isolation
    const forbiddenRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/hypotheses`,
      headers: headersB,
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // 7. Unlink evidence & verify workspace payload
    const unlinkRes = await built.app.inject({
      method: 'DELETE',
      url: `/api/v1/investigations/${invId}/hypotheses/${h1.id}/evidence/${ev2Id}`,
      headers: headersA,
    });
    expect(unlinkRes.statusCode).toBe(200);
    expect((unlinkRes.json() as HypothesisDetail).evidenceLinks).toHaveLength(1);

    const payloadRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/hypotheses`,
      headers: headersA,
    });
    expect(payloadRes.statusCode).toBe(200);
    const payload = payloadRes.json() as InvestigationHypothesesPayload;
    expect(payload.hypotheses).toHaveLength(1);
    expect(payload.availableEvidence).toHaveLength(2);

    // 8. Delete hypothesis cleanly
    const delRes = await built.app.inject({
      method: 'DELETE',
      url: `/api/v1/investigations/${invId}/hypotheses/${h1.id}`,
      headers: headersA,
    });
    expect(delRes.statusCode).toBe(200);
  });
});
