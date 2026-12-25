import type {
  DemoSeedResult,
  InvestigationBackupArchive,
  InvestigationDetail,
  InvestigationReportDocument,
} from '@obscura/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from './app.js';

async function registerUser(built: BuiltApp, email: string, displayName: string) {
  const res = await built.app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, displayName, password: 'report-demo-passphrase-2026' },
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

describe('@obscura/api Phase 7 Reports, Backup/Restore & Demo Mode integration tests', () => {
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

  it('seeds and resets the isolated fictional demo case, generates JSON & PDF reports, and verifies checksummed backup/restore', async () => {
    const auth = await registerUser(built, 'lead@obscura.local', 'Elena Vance');
    const headers = { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken };

    // Create a real user investigation first to prove demo reset never touches real user cases
    const realInvId = (
      await built.app.inject({
        method: 'POST',
        url: '/api/v1/investigations',
        headers,
        payload: { title: 'Real Private Investigation' },
      })
    ).json().id as string;

    // 1. Seed Fictional Demo Case
    const seed1Res = await built.app.inject({
      method: 'POST',
      url: '/api/v1/demo/seed',
      headers,
    });
    expect(seed1Res.statusCode).toBe(201);
    const seed1 = seed1Res.json() as DemoSeedResult;
    expect(seed1.alreadyExisted).toBe(false);
    expect(seed1.counts.evidence).toBeGreaterThanOrEqual(20);
    expect(seed1.counts.events).toBeGreaterThanOrEqual(15);
    expect(seed1.counts.entities).toBeGreaterThanOrEqual(12);
    expect(seed1.counts.hypotheses).toBe(3);
    expect(seed1.counts.inconsistencies).toBeGreaterThanOrEqual(5);

    // Calling seed again is idempotent
    const seed2Res = await built.app.inject({
      method: 'POST',
      url: '/api/v1/demo/seed',
      headers,
    });
    expect(seed2Res.statusCode).toBe(200);
    expect((seed2Res.json() as DemoSeedResult).alreadyExisted).toBe(true);
    expect((seed2Res.json() as DemoSeedResult).investigationId).toBe(seed1.investigationId);

    // 2. Generate Structured JSON Report & Downloadable JSON
    const reportPreviewRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${seed1.investigationId}/report`,
      headers,
    });
    expect(reportPreviewRes.statusCode).toBe(200);
    const reportDoc = reportPreviewRes.json() as InvestigationReportDocument;
    expect(reportDoc.fictionalDemoNotice).toContain('FICTIONAL DEMONSTRATION');
    expect(reportDoc.sourcedRecords.evidenceInventory.length).toBeGreaterThanOrEqual(20);
    expect(reportDoc.sourcedRecords.timeline.events.length).toBeGreaterThanOrEqual(15);
    expect(reportDoc.analyticalFindings.inconsistencies.length).toBeGreaterThanOrEqual(5);
    expect(reportDoc.analystInterpretations.hypotheses).toHaveLength(3);
    expect(
      reportDoc.analystInterpretations.competingMatrixSummary.diagnosticEvidenceCount,
    ).toBeGreaterThanOrEqual(2);

    const jsonDownloadRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${seed1.investigationId}/report/json`,
      headers,
    });
    expect(jsonDownloadRes.statusCode).toBe(200);
    expect(String(jsonDownloadRes.headers['content-disposition'])).toContain('attachment');

    // 3. Generate Binary PDF 1.4 Report
    const pdfRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${seed1.investigationId}/report/pdf`,
      headers,
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(String(pdfRes.headers['content-type'])).toContain('application/pdf');
    expect(String(pdfRes.headers['content-disposition'])).toContain('.pdf');
    const pdfText = pdfRes.rawPayload.toString('latin1');
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText.trim().endsWith('%%EOF')).toBe(true);
    expect(pdfText).toContain('Operation Glass Harbor');
    expect(pdfText).toContain('[EV-001]');

    // 4. Export Checksummed Backup Archive
    const backupRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${seed1.investigationId}/backup`,
      headers,
    });
    expect(backupRes.statusCode).toBe(200);
    const archive = backupRes.json() as InvestigationBackupArchive;
    expect(archive.format).toBe('obscura.investigation.backup');
    expect(archive.checksumSha256).toMatch(/^[0-9a-f]{64}$/);

    // Tampered archive MUST be rejected with 400
    const tampered = structuredClone(archive);
    tampered.payload.investigation.title = 'Tampered Title';
    const tamperedRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations/restore',
      headers,
      payload: tampered,
    });
    expect(tamperedRes.statusCode).toBe(400);

    // Valid archive restores cleanly into a new non-demo investigation
    const restoreRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations/restore',
      headers,
      payload: archive,
    });
    expect(restoreRes.statusCode).toBe(201);
    const restored = restoreRes.json() as InvestigationDetail;
    expect(restored.id).not.toBe(seed1.investigationId);
    expect(restored.isDemo).toBe(false);
    expect(restored.evidenceCount).toBe(archive.payload.evidence.length);
    expect(restored.entityCount).toBe(archive.payload.entities.length);
    expect(restored.eventCount).toBe(archive.payload.events.length);
    expect(restored.hypothesisCount).toBe(archive.payload.hypotheses.length);

    // 5. Reset Demo Case — creates fresh demo ID while preserving real user investigations
    const resetRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/demo/reset',
      headers,
    });
    expect(resetRes.statusCode).toBe(201);
    const resetData = resetRes.json() as DemoSeedResult;
    expect(resetData.investigationId).not.toBe(seed1.investigationId);

    const realCheckRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${realInvId}`,
      headers,
    });
    expect(realCheckRes.statusCode).toBe(200);
  });
});
