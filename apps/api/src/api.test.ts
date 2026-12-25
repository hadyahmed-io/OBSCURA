import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from './app.js';

interface TestAuth {
  cookie: string;
  csrfToken: string;
  userId: string;
}

async function registerUser(
  built: BuiltApp,
  email: string,
  displayName: string,
  password: string,
): Promise<TestAuth> {
  const res = await built.app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, displayName, password },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json();
  const rawSetCookie = res.headers['set-cookie'];
  const cookieStr = Array.isArray(rawSetCookie) ? rawSetCookie[0]! : String(rawSetCookie);
  const cookiePair = cookieStr.split(';')[0]!;
  return {
    cookie: cookiePair,
    csrfToken: body.csrfToken,
    userId: body.user.id,
  };
}

describe('@obscura/api integration tests', () => {
  let built: BuiltApp;

  beforeEach(async () => {
    built = await buildApp({
      config: {
        NODE_ENV: 'test',
        DATABASE_URL: ':memory:',
      },
      logger: false,
    });
  });

  afterEach(async () => {
    await built.app.close();
  });

  it('serves health endpoint with security headers', async () => {
    const res = await built.app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.databaseDriver).toBe('pglite');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('enforces authentication, CSRF tokens, password change, and session revocation', async () => {
    const unauth = await built.app.inject({ method: 'GET', url: '/api/v1/investigations' });
    expect(unauth.statusCode).toBe(401);

    const auth = await registerUser(
      built,
      'elena@obscura.local',
      'Elena Vance',
      'forensic-passphrase-2026',
    );

    // Duplicate registration blocked
    const dup = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'elena@obscura.local',
        displayName: 'Duplicate',
        password: 'forensic-passphrase-2026',
      },
    });
    expect(dup.statusCode).toBe(409);

    // Mutating request without CSRF token rejected
    const noCsrf = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers: { cookie: auth.cookie },
      payload: { title: 'Blocked Case' },
    });
    expect(noCsrf.statusCode).toBe(403);

    // Password change works with valid CSRF token
    const pwRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken },
      payload: {
        currentPassword: 'forensic-passphrase-2026',
        newPassword: 'rotated-passphrase-2026',
      },
    });
    expect(pwRes.statusCode).toBe(200);

    // Logout revokes active session
    const logoutRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken },
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogout = await built.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: auth.cookie },
    });
    expect(afterLogout.statusCode).toBe(401);

    // Login succeeds with rotated password
    const loginRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'elena@obscura.local',
        password: 'rotated-passphrase-2026',
      },
    });
    expect(loginRes.statusCode).toBe(200);
  });

  it('supports full investigation lifecycle, notes, duplication, safeguards, search, and audit trail', async () => {
    const auth = await registerUser(
      built,
      'analyst@obscura.local',
      'Marcus Hale',
      'investigation-secret-99',
    );
    const headers = {
      cookie: auth.cookie,
      'x-csrf-token': auth.csrfToken,
    };

    // Create investigation
    const createRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers,
      payload: {
        title: 'Meridian Port Telemetry Review',
        description: 'Review anomalous customs filings and vessel transponder gaps.',
        objectives: 'Verify vessel docking intervals against port manifest records.',
        category: 'osint_research',
        status: 'active',
        priority: 'high',
        progress: 25,
        tags: ['maritime', 'OSINT', 'maritime'],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.tags).toHaveLength(2);
    expect(created.progress).toBe(25);

    // Create note
    const noteRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${created.id}/notes`,
      headers,
      payload: {
        title: 'Transponder blackout window',
        content: 'AIS broadcast ceased for 14 hours near berth 4.',
        epistemicLabel: 'source_reported',
      },
    });
    expect(noteRes.statusCode).toBe(201);
    const note = noteRes.json();

    // Update investigation
    const updateRes = await built.app.inject({
      method: 'PATCH',
      url: `/api/v1/investigations/${created.id}`,
      headers,
      payload: { progress: 60, priority: 'critical' },
    });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.json().progress).toBe(60);
    expect(updateRes.json().priority).toBe('critical');

    // Duplicate investigation
    const dupRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${created.id}/duplicate`,
      headers,
      payload: { title: 'Meridian Port Clone', includeNotes: true },
    });
    expect(dupRes.statusCode).toBe(201);
    const cloned = dupRes.json();
    expect(cloned.id).not.toBe(created.id);
    expect(cloned.status).toBe('draft');
    expect(cloned.notes).toHaveLength(1);
    expect(cloned.notes[0].title).toBe(note.title);

    // Archive and reopen
    const archRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${created.id}/archive`,
      headers,
    });
    expect(archRes.statusCode).toBe(200);
    expect(archRes.json().status).toBe('archived');
    expect(archRes.json().archivedAt).not.toBeNull();

    const reopenRes = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${created.id}/reopen`,
      headers,
    });
    expect(reopenRes.statusCode).toBe(200);
    expect(reopenRes.json().status).toBe('active');
    expect(reopenRes.json().archivedAt).toBeNull();

    // Command Center & Global Search reflect real persisted data
    const dashRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/dashboard',
      headers,
    });
    expect(dashRes.statusCode).toBe(200);
    expect(dashRes.json().metrics.totalInvestigations).toBe(2);
    expect(dashRes.json().metrics.activeInvestigations).toBe(1);

    const searchRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/search?q=transponder',
      headers,
    });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().investigations.length).toBeGreaterThanOrEqual(1);
    expect(searchRes.json().notes.length).toBe(2);

    // Delete safeguard rejects mismatched confirmation title
    const badDel = await built.app.inject({
      method: 'DELETE',
      url: `/api/v1/investigations/${created.id}`,
      headers,
      payload: { confirmTitle: 'Wrong Title' },
    });
    expect(badDel.statusCode).toBe(400);

    // Delete succeeds with exact title and retains audit event
    const okDel = await built.app.inject({
      method: 'DELETE',
      url: `/api/v1/investigations/${created.id}`,
      headers,
      payload: { confirmTitle: 'Meridian Port Telemetry Review' },
    });
    expect(okDel.statusCode).toBe(200);

    const auditRes = await built.app.inject({
      method: 'GET',
      url: '/api/v1/audit?actionType=investigation.deleted',
      headers,
    });
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.json().items).toHaveLength(1);
    expect(auditRes.json().items[0].beforeState.title).toBe('Meridian Port Telemetry Review');
  });

  it('strictly isolates investigations between different investigators', async () => {
    const alice = await registerUser(built, 'alice@obscura.local', 'Alice', 'alice-secret-password');
    const bob = await registerUser(built, 'bob@obscura.local', 'Bob', 'bob-secret-password');

    const createdRes = await built.app.inject({
      method: 'POST',
      url: '/api/v1/investigations',
      headers: { cookie: alice.cookie, 'x-csrf-token': alice.csrfToken },
      payload: { title: 'Alice Private Case' },
    });
    const invId = createdRes.json().id;

    // Bob cannot view, update, or delete Alice's investigation
    const bobGet = await built.app.inject({
      method: 'GET',
      url: `/api/v1/investigations/${invId}`,
      headers: { cookie: bob.cookie },
    });
    expect(bobGet.statusCode).toBe(403);

    const bobPatch = await built.app.inject({
      method: 'PATCH',
      url: `/api/v1/investigations/${invId}`,
      headers: { cookie: bob.cookie, 'x-csrf-token': bob.csrfToken },
      payload: { title: 'Tampered' },
    });
    expect(bobPatch.statusCode).toBe(403);

    const bobList = await built.app.inject({
      method: 'GET',
      url: '/api/v1/investigations',
      headers: { cookie: bob.cookie },
    });
    expect(bobList.json().items).toHaveLength(0);
  });
});
