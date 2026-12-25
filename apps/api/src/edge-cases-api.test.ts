import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from './app.js';

async function registerUser(built: BuiltApp, email: string, displayName: string) {
  const res = await built.app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, displayName, password: 'edge-case-passphrase-2026' },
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

function buildMultipartPayload(filename: string, content: Buffer, fields: Record<string, string>) {
  const boundary = '----ObscuraEdgeTestBoundary7890';
  const parts: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
        'utf8',
      ),
    );
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: text/plain\r\n\r\n`,
      'utf8',
    ),
  );
  parts.push(content);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
  return {
    payload: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('@obscura/api Phase 8 edge cases, security boundaries & concurrency', () => {
  let built: BuiltApp;

  beforeEach(async () => {
    built = await buildApp({
      config: {
        NODE_ENV: 'test',
        DATABASE_URL: ':memory:',
        MAX_UPLOAD_BYTES: 8192,
      },
      logger: false,
    });
  });

  afterEach(async () => {
    await built.app.close();
  });

  it('handles empty investigations cleanly across graph, timeline, analysis, reports, and backups', async () => {
    const auth = await registerUser(built, 'empty@obscura.local', 'Empty Tester');
    const headers = { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken };

    const invRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers,
      payload: { title: 'Empty Baseline Investigation' },
    });
    expect(invRes.statusCode).toBe(201);
    const invId = invRes.json().id as string;

    const [graphRes, tlRes, analysisRes, reportRes, pdfRes, backupRes] = await Promise.all([
      built.app.inject({ method: 'GET', url: `/api/v1/investigations/${invId}/graph`, headers }),
      built.app.inject({ method: 'GET', url: `/api/v1/investigations/${invId}/timeline`, headers }),
      built.app.inject({
        method: 'POST',
        url: `/api/v1/investigations/${invId}/analysis/run`,
        headers,
      }),
      built.app.inject({ method: 'GET', url: `/api/v1/investigations/${invId}/report`, headers }),
      built.app.inject({
        method: 'GET',
        url: `/api/v1/investigations/${invId}/report/pdf`,
        headers,
      }),
      built.app.inject({ method: 'GET', url: `/api/v1/investigations/${invId}/backup`, headers }),
    ]);

    expect(graphRes.statusCode).toBe(200);
    expect(graphRes.json().nodes).toEqual([]);
    expect(tlRes.statusCode).toBe(200);
    expect(tlRes.json().events).toEqual([]);
    expect(analysisRes.statusCode).toBe(200);
    expect(analysisRes.json().inconsistencies).toEqual([]);
    expect(reportRes.statusCode).toBe(200);
    expect(reportRes.json().sourcedRecords.evidenceInventory).toEqual([]);
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.rawPayload.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    expect(backupRes.statusCode).toBe(200);
    expect(backupRes.json().checksumSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('enforces cross-user investigation isolation and CSRF protection on state-changing routes', async () => {
    const userA = await registerUser(built, 'alice@obscura.local', 'Alice Investigator');
    const userB = await registerUser(built, 'bob@obscura.local', 'Bob Outsider');

    // Missing CSRF token must be rejected with 403
    const noCsrfRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers: { cookie: userA.cookie },
      payload: { title: 'Should Fail Without CSRF' },
    });
    expect(noCsrfRes.statusCode).toBe(403);

    const createRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers: { cookie: userA.cookie, 'x-csrf-token': userA.csrfToken },
      payload: { title: 'Alice Private Case' },
    });
    expect(createRes.statusCode).toBe(201);
    const invId = createRes.json().id as string;

    const bobHeaders = { cookie: userB.cookie, 'x-csrf-token': userB.csrfToken };
    const unauthorizedAttempts = await Promise.all([
      built.app.inject({ method: 'GET', url: `/api/v1/investigations/${invId}`, headers: bobHeaders }),
      built.app.inject({ method: 'GET', url: `/api/v1/investigations/${invId}/graph`, headers: bobHeaders }),
      built.app.inject({ method: 'GET', url: `/api/v1/investigations/${invId}/timeline`, headers: bobHeaders }),
      built.app.inject({ method: 'GET', url: `/api/v1/investigations/${invId}/report`, headers: bobHeaders }),
      built.app.inject({ method: 'GET', url: `/api/v1/investigations/${invId}/backup`, headers: bobHeaders }),
      built.app.inject({
        method: 'POST',
        url: `/api/v1/investigations/${invId}/analysis/run`,
        headers: bobHeaders,
      }),
    ]);

    for (const attempt of unauthorizedAttempts) {
      expect([403, 404]).toContain(attempt.statusCode);
    }
  });

  it('sanitizes path-traversal filenames, flags duplicate SHA-256 uploads, and rejects oversized files', async () => {
    const auth = await registerUser(built, 'files@obscura.local', 'File Security');
    const headers = { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken };

    const invId = (
      await built.app.inject({
        method: 'POST',
        url: '/api/v1/investigations',
        headers,
        payload: { title: 'Upload Edge Case Test' },
      })
    ).json().id as string;

    const sampleBytes = Buffer.from('Container KCL-4409 telemetry verified at Berth 7.\n', 'utf8');

    // 1. Path traversal filename attempt must be safely sanitized without leaving storage root
    const traversal = buildMultipartPayload('../../evil/../../manifest.txt', sampleBytes, {
      title: 'Traversal Attempt Record',
      evidenceType: 'text',
      source: 'Untrusted Drop',
    });
    const up1 = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/upload`,
      headers: { ...headers, 'content-type': traversal.contentType },
      payload: traversal.payload,
    });
    expect(up1.statusCode).toBe(201);
    const ev1 = up1.json();
    expect(ev1.originalFilename).not.toContain('..');
    expect(ev1.originalFilename).not.toContain('/');
    expect(ev1.sha256Hash).toMatch(/^[0-9a-f]{64}$/);

    // 2. Duplicate binary upload preserves a second immutable record with matching SHA-256
    const dup = buildMultipartPayload('copy-of-manifest.txt', sampleBytes, {
      title: 'Duplicate Telemetry File',
      evidenceType: 'text',
      source: 'Secondary Mirror',
    });
    const up2 = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/upload`,
      headers: { ...headers, 'content-type': dup.contentType },
      payload: dup.payload,
    });
    expect(up2.statusCode).toBe(201);
    const ev2 = up2.json();
    expect(ev2.id).not.toBe(ev1.id);
    expect(ev2.sha256Hash).toBe(ev1.sha256Hash);
    expect(ev2.duplicateCount).toBeGreaterThanOrEqual(1);

    // 3. Oversized file (> MAX_UPLOAD_BYTES = 8192) is rejected cleanly
    const oversized = buildMultipartPayload('too-large.txt', Buffer.alloc(12_000, 0x41), {
      title: 'Oversized Payload',
      evidenceType: 'text',
    });
    const up3 = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/upload`,
      headers: { ...headers, 'content-type': oversized.contentType },
      payload: oversized.payload,
    });
    expect([400, 413]).toContain(up3.statusCode);
  });

  it('handles concurrent mutations and rejects malformed validation payloads cleanly', async () => {
    const auth = await registerUser(built, 'concurrent@obscura.local', 'Concurrency Tester');
    const headers = { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken };

    const invId = (
      await built.app.inject({
        method: 'POST',
        url: '/api/v1/investigations',
        headers,
        payload: { title: 'Concurrent Integrity Case' },
      })
    ).json().id as string;

    // Fire 8 concurrent note creations
    const notePromises = Array.from({ length: 8 }, (_, idx) =>
      built.app.inject({
        method: 'POST',
        url: `/api/v1/investigations/${invId}/notes`,
        headers,
        payload: {
          title: `Parallel Note ${idx + 1}`,
          content: `Observed telemetry packet #${idx + 1}`,
          epistemicLabel: idx % 2 === 0 ? 'observation' : 'source_reported',
        },
      }),
    );
    const noteResults = await Promise.all(notePromises);
    for (const res of noteResults) {
      expect(res.statusCode).toBe(201);
    }

    const detailRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}`,
      headers,
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().notes).toHaveLength(8);

    // Malformed event timestamp / missing title must return structured 400 VALIDATION_ERROR
    const badEventRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/events`,
      headers,
      payload: {
        title: '',
        category: 'invalid_category',
        timezone: 'UTC',
        timestampPrecision: 'exact',
      },
    });
    expect(badEventRes.statusCode).toBe(400);
    expect(badEventRes.json().error.code).toBe('VALIDATION_ERROR');
    expect(badEventRes.json().error.details.fieldErrors).toBeTruthy();
  });
});
