import type {
  AnalysisRunResult,
  CustomAnalysisRuleRecord,
  GlobalSearchResponse,
  InconsistencyRecord,
  InvestigationAnalysisPayload,
  SearchSuggestionResponse,
} from '@obscura/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from './app.js';

async function registerUser(built: BuiltApp, email: string, displayName: string) {
  const res = await built.app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, displayName, password: 'analysis-passphrase-2026' },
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

describe('@obscura/api Phase 5 Search & Contradiction Analysis integration tests', () => {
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

  it('executes BM25F inverted-index search, phrase queries, fuzzy recovery, suggestions, and strict user isolation', async () => {
    const analystA = await registerUser(built, 'searcha@obscura.local', 'Elena Vance');
    const analystB = await registerUser(built, 'searchb@obscura.local', 'Marcus Cole');
    const headersA = { cookie: analystA.cookie, 'x-csrf-token': analystA.csrfToken };
    const headersB = { cookie: analystB.cookie, 'x-csrf-token': analystB.csrfToken };

    const invRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers: headersA,
      payload: {
        title: 'Harbor Customs Review',
        description: 'Reviewing vessel departures and container manifest discrepancies.',
        tags: ['maritime', 'customs'],
      },
    });
    const invId = invRes.json().id as string;

    await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/entities`,
      headers: headersA,
      payload: {
        name: 'Viktor Kroll',
        entityType: 'person',
        aliases: ['V. Kroll', 'Director Kroll'],
        description: 'Senior logistics director operating at Berth 4 Terminal.',
      },
    });

    await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/manual`,
      headers: headersA,
      payload: {
        title: 'Container Seal Inspection Report',
        evidenceType: 'document',
        contentText:
          'Inspector logged vessel MV Meridian docked at Berth 4 Terminal with broken transponder seal.',
      },
    });

    // 1. Phrase query matches exact adjacent sequence with highlight segments
    const phraseRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/search?q=${encodeURIComponent('"berth 4 terminal"')}`,
      headers: headersA,
    });
    expect(phraseRes.statusCode).toBe(200);
    const phraseData = phraseRes.json() as GlobalSearchResponse;
    expect(phraseData.stats.phraseMatchCount).toBeGreaterThanOrEqual(2);
    expect(phraseData.rankedResults.length).toBeGreaterThanOrEqual(2);
    expect(phraseData.rankedResults[0]?.highlights.some((h) => h.matched)).toBe(true);

    // 2. Fuzzy typo recovery finds "Viktor Kroll" via "vikotr"
    const fuzzyRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/search?q=vikotr&fuzzy=true&recordType=entity&entityType=person',
      headers: headersA,
    });
    expect(fuzzyRes.statusCode).toBe(200);
    const fuzzyData = fuzzyRes.json() as GlobalSearchResponse;
    expect(fuzzyData.entities).toHaveLength(1);
    expect(fuzzyData.entities[0]?.name).toBe('Viktor Kroll');
    expect(fuzzyData.stats.fuzzyHitCount).toBe(1);

    // 3. Disabling fuzzy returns 0 for typo
    const exactRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/search?q=vikotr&fuzzy=false',
      headers: headersA,
    });
    expect((exactRes.json() as GlobalSearchResponse).rankedResults).toHaveLength(0);

    // 4. Suggestions endpoint returns indexed terms
    const sugRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/search/suggest?prefix=transp',
      headers: headersA,
    });
    expect(sugRes.statusCode).toBe(200);
    const sugData = sugRes.json() as SearchSuggestionResponse;
    expect(sugData.suggestions.some((s) => s.term === 'transponder')).toBe(true);

    // 5. User B cannot see any of User A's indexed records
    const isoRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/search?q=transponder',
      headers: headersB,
    });
    expect(isoRes.statusCode).toBe(200);
    expect((isoRes.json() as GlobalSearchResponse).rankedResults).toHaveLength(0);
  });

  it('runs deterministic contradiction analysis, preserves analyst triage across re-runs, and evaluates custom rules', async () => {
    const auth = await registerUser(built, 'analyst@obscura.local', 'Elena Vance');
    const headers = { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken };

    const invRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers,
      payload: { title: 'Meridian Contradiction Case' },
    });
    const invId = invRes.json().id as string;

    const ev1 = (
      await built.app.inject({
        method: 'POST',
        url: `/api/v1/investigations/${invId}/evidence/manual`,
        headers,
        payload: {
          title: 'Harbor Access Record',
          evidenceType: 'text',
          contentText: 'MV Meridian cargo arrived sealed on pier.',
        },
      })
    ).json();

    const ev2 = (
      await built.app.inject({
        method: 'POST',
        url: `/api/v1/investigations/${invId}/evidence/manual`,
        headers,
        payload: {
          title: 'Customs Audit Memo',
          evidenceType: 'document',
          contentText: 'MV Meridian container seal was reported broken and unsealed.',
        },
      })
    ).json();

    const entViktor = (
      await built.app.inject({
        method: 'POST',
        url: `/api/v1/investigations/${invId}/entities`,
        headers,
        payload: {
          name: 'Viktor Kroll',
          entityType: 'person',
          aliases: ['V. Kroll'],
          attributes: { passport: 'CH-1001' },
        },
      })
    ).json();

    await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/entities`,
      headers,
      payload: {
        name: 'Viktor Kroll',
        entityType: 'person',
        aliases: ['V. Kroll'],
        attributes: { passport: 'CY-9999' },
      },
    });

    await built.app.inject({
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
        associatedEntityIds: [entViktor.id],
        supportingEvidenceIds: [ev1.id],
      },
    });

    await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/events`,
      headers,
      payload: {
        title: 'Zurich Bank Meeting',
        category: 'sighting',
        startTimestamp: '2026-12-18T09:15:00.000Z',
        endTimestamp: '2026-12-18T10:15:00.000Z',
        timezone: 'Europe/Berlin',
        timestampPrecision: 'minute',
        location: 'Zurich Financial District',
        associatedEntityIds: [entViktor.id],
        supportingEvidenceIds: [ev2.id],
      },
    });

    // Create custom investigator rule (keyword co-occurrence)
    const ruleRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/rules`,
      headers,
      payload: {
        name: 'Seal Status Contradiction',
        description: 'Flag conflicting claims about whether MV Meridian cargo was sealed or unsealed.',
        ruleKind: 'keyword_cooccurrence_conflict',
        severity: 'high',
        enabled: true,
        config: { subjectKeyword: 'meridian', termA: 'sealed', termB: 'unsealed' },
        falsePositiveGuidance: 'Customs officials may open seals legally during inspection.',
      },
    });
    expect(ruleRes.statusCode).toBe(201);
    const createdRule = ruleRes.json() as CustomAnalysisRuleRecord;

    // Run deterministic contradiction analysis
    const run1Res = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/analysis/run`,
      headers,
    });
    expect(run1Res.statusCode).toBe(200);
    const run1 = run1Res.json() as AnalysisRunResult;
    expect(run1.rulesEvaluated).toBe(7);
    expect(run1.customRulesEvaluated).toBe(1);
    expect(run1.newlyCreated).toBeGreaterThanOrEqual(3);

    const ruleIds = new Set(run1.inconsistencies.map((i) => i.ruleId));
    expect(ruleIds.has('rule.temporal.impossible_location')).toBe(true);
    expect(ruleIds.has('rule.entity.attribute_conflict')).toBe(true);
    expect(ruleIds.has(`custom.${createdRule.id}`)).toBe(true);

    // Review (confirm) the impossible location overlap finding and attach extra evidence
    const targetFinding = run1.inconsistencies.find(
      (i) => i.ruleId === 'rule.temporal.impossible_location',
    )!;
    const reviewRes = await built.app.inject({
      method: 'PATCH',
      url: `/api/v1/investigations/${invId}/inconsistencies/${targetFinding.id}`,
      headers,
      payload: {
        status: 'confirmed',
        reviewNotes: 'Confirmed flight time London-Zurich makes overlap physically impossible.',
        supportingEvidenceIds: [ev1.id, ev2.id],
      },
    });
    expect(reviewRes.statusCode).toBe(200);
    const reviewed = reviewRes.json() as InconsistencyRecord;
    expect(reviewed.status).toBe('confirmed');
    expect(reviewed.supportingEvidence).toHaveLength(2);
    expect(reviewed.reviewedByName).toBe('Elena Vance');

    // Re-running analysis must PRESERVE the confirmed status and notes via fingerprint matching
    const run2Res = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/analysis/run`,
      headers,
    });
    expect(run2Res.statusCode).toBe(200);
    const run2 = run2Res.json() as AnalysisRunResult;
    expect(run2.preservedReviewed).toBe(1);
    const reloadedFinding = run2.inconsistencies.find((i) => i.id === targetFinding.id)!;
    expect(reloadedFinding.status).toBe('confirmed');
    expect(reloadedFinding.reviewNotes).toContain('London-Zurich');

    // Delete custom rule and confirm GET analysis payload reflects removal
    const delRuleRes = await built.app.inject({
      method: 'DELETE',
      url: `/api/v1/investigations/${invId}/rules/${createdRule.id}`,
      headers,
    });
    expect(delRuleRes.statusCode).toBe(200);

    const payloadRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/analysis`,
      headers,
    });
    expect(payloadRes.statusCode).toBe(200);
    const payload = payloadRes.json() as InvestigationAnalysisPayload;
    expect(payload.customRules).toHaveLength(0);
    expect(payload.builtInRules).toHaveLength(7);
  });
});
