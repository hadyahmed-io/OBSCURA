import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from './app.js';

function buildMultipartPayload(
  fields: Record<string, string>,
  file: { name: string; filename: string; contentType: string; data: Buffer },
): { payload: Buffer; contentType: string } {
  const boundary = `----ObscuraTestBoundary${crypto.randomBytes(6).toString('hex')}`;
  const chunks: Buffer[] = [];

  for (const [key, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
        'utf8',
      ),
    );
  }

  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
      'utf8',
    ),
  );
  chunks.push(file.data);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));

  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

async function registerTestUser(built: BuiltApp, email: string, name: string) {
  const res = await built.app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, displayName: name, password: 'forensic-password-2026' },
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

describe('@obscura/api Phase 2 Evidence Management integration tests', () => {
  let built: BuiltApp;
  let storageDir: string;

  beforeEach(async () => {
    storageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'obscura-api-storage-'));
    built = await buildApp({
      config: {
        NODE_ENV: 'test',
        DATABASE_URL: ':memory:',
        STORAGE_ROOT: storageDir,
        MAX_UPLOAD_BYTES: 5 * 1024 * 1024,
      },
      logger: false,
    });
  });

  afterEach(async () => {
    await built.app.close();
    await fsp.rm(storageDir, { recursive: true, force: true });
  });

  it('uploads CSV with client SHA-256 verification, extracts structured rows, detects duplicates, verifies integrity & tampering, and links entities/events', async () => {
    const auth = await registerTestUser(built, 'lead@obscura.local', 'Elena Vance');
    const authHeaders = { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken };

    const invRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers: authHeaders,
      payload: { title: 'Port Manifest Investigation' },
    });
    const invId = invRes.json().id as string;

    const csvData = Buffer.from(
      'vessel,berth,timestamp,tonnage\nMV Meridian,Berth 4,2026-12-18T08:10:00Z,4200\nSS Borealis,Berth 2,2026-12-18T09:45:00Z,3100\n',
      'utf8',
    );
    const validSha = crypto.createHash('sha256').update(csvData).digest('hex');

    // 1. Mismatched client SHA-256 rejected
    const badMp = buildMultipartPayload(
      { title: 'Corrupt Manifest', clientSha256: '0'.repeat(64) },
      { name: 'file', filename: 'manifest.csv', contentType: 'text/csv', data: csvData },
    );
    const badRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/upload`,
      headers: { ...authHeaders, 'content-type': badMp.contentType },
      payload: badMp.payload,
    });
    expect(badRes.statusCode).toBe(400);

    // 2. Valid upload succeeds, parses CSV, records immutable v1
    const goodMp = buildMultipartPayload(
      {
        title: 'Port Manifest Dec 18',
        source: 'Customs Export',
        tags: JSON.stringify(['customs', 'berth-4']),
        clientSha256: validSha,
      },
      { name: 'file', filename: 'manifest.csv', contentType: 'text/csv', data: csvData },
    );
    const upRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/upload`,
      headers: { ...authHeaders, 'content-type': goodMp.contentType },
      payload: goodMp.payload,
    });
    expect(upRes.statusCode).toBe(201);
    const ev = upRes.json();
    expect(ev.sha256Hash).toBe(validSha);
    expect(ev.evidenceType).toBe('dataset');
    expect(ev.versions).toHaveLength(1);
    expect(ev.extractedContents.some((c: any) => c.processorName === 'structured-data')).toBe(true);
    const csvExtract = ev.extractedContents.find((c: any) => c.processorName === 'structured-data');
    expect(csvExtract.metadata.rowCount).toBe(2);
    expect(csvExtract.metadata.headers).toEqual(['vessel', 'berth', 'timestamp', 'tonnage']);

    // 3. Duplicate upload surfaces duplicateMatches
    const dupMp = buildMultipartPayload(
      { title: 'Manifest Mirror Copy' },
      { name: 'file', filename: 'copy.csv', contentType: 'text/csv', data: csvData },
    );
    const dupRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/upload`,
      headers: { ...authHeaders, 'content-type': dupMp.contentType },
      payload: dupMp.payload,
    });
    expect(dupRes.statusCode).toBe(201);
    expect(dupRes.json().duplicateMatches).toHaveLength(1);
    expect(dupRes.json().duplicateMatches[0].id).toBe(ev.id);

    // 4. Integrity check passes
    const verifyOk = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/${ev.id}/verify`,
      headers: authHeaders,
    });
    expect(verifyOk.statusCode).toBe(200);
    expect(verifyOk.json().verified).toBe(true);
    expect(verifyOk.json().actualHash).toBe(validSha);

    // 5. Metadata update preserves original hash and logs audit diff
    const patchRes = await built.app.inject({
      method: 'PATCH',
      url: `/api/v1/investigations/${invId}/evidence/${ev.id}`,
      headers: authHeaders,
      payload: { notes: 'Reviewed berth 4 docking entry.' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().sha256Hash).toBe(validSha);
    expect(patchRes.json().notes).toBe('Reviewed berth 4 docking entry.');

    // 6. Link entity & event to evidence
    const linkEntRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/${ev.id}/entities`,
      headers: authHeaders,
      payload: { createEntity: { name: 'MV Meridian', entityType: 'vehicle', description: 'Cargo vessel' } },
    });
    expect(linkEntRes.statusCode).toBe(201);
    expect(linkEntRes.json().relatedEntities).toHaveLength(1);

    const linkEvtRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/${ev.id}/events`,
      headers: authHeaders,
      payload: { createEvent: { title: 'Berth 4 Arrival', rawDateText: '2026-12-18 08:10 UTC' } },
    });
    expect(linkEvtRes.statusCode).toBe(201);
    expect(linkEvtRes.json().relatedEvents).toHaveLength(1);

    // 7. Global search finds extracted CSV content ("Borealis")
    const searchRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/search?q=Borealis',
      headers: authHeaders,
    });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().evidence.length).toBeGreaterThanOrEqual(1);

    // 8. Tampering with stored file on disk triggers integrity alert on /verify
    const invFiles = await fsp.readdir(path.join(storageDir, invId));
    for (const fname of invFiles) {
      await fsp.appendFile(path.join(storageDir, invId, fname), 'TAMPERED');
    }
    const verifyTampered = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/${ev.id}/verify`,
      headers: authHeaders,
    });
    expect(verifyTampered.statusCode).toBe(200);
    expect(verifyTampered.json().verified).toBe(false);
    expect(verifyTampered.json().note).toContain('INTEGRITY ALERT');
  });

  it('never serves untrusted HTML inline and isolates evidence across investigators', async () => {
    const alice = await registerTestUser(built, 'alice2@obscura.local', 'Alice');
    const bob = await registerTestUser(built, 'bob2@obscura.local', 'Bob');
    const aliceHeaders = { cookie: alice.cookie, 'x-csrf-token': alice.csrfToken };

    const invRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers: aliceHeaders,
      payload: { title: 'Phishing Artifact Review' },
    });
    const invId = invRes.json().id as string;

    const htmlArtifact = Buffer.from('<html><body><script>alert(1)</script></body></html>', 'utf8');
    const mp = buildMultipartPayload(
      { title: 'Captured Phishing Page' },
      { name: 'file', filename: '../../evil.html', contentType: 'text/html', data: htmlArtifact },
    );

    const upRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/upload`,
      headers: { ...aliceHeaders, 'content-type': mp.contentType },
      payload: mp.payload,
    });
    expect(upRes.statusCode).toBe(201);
    const ev = upRes.json();
    expect(ev.originalFilename).toBe('evil.html'); // Traversal stripped

    // Requesting inline download of text/html still enforces sandbox CSP + safe headers
    const dlRes = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/evidence/${ev.id}/file?disposition=inline`,
      headers: aliceHeaders,
    });
    expect(dlRes.statusCode).toBe(200);
    expect(dlRes.headers['content-security-policy']).toContain('sandbox');
    expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
    expect(dlRes.headers['content-type']).not.toContain('text/html');

    // Bob cannot view or download Alice's evidence
    const bobGet = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/evidence/${ev.id}`,
      headers: { cookie: bob.cookie },
    });
    expect(bobGet.statusCode).toBe(403);

    const bobDl = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}/evidence/${ev.id}/file`,
      headers: { cookie: bob.cookie },
    });
    expect(bobDl.statusCode).toBe(403);
  });
});
