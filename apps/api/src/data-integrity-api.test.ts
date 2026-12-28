import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq, investigations, sessions, tags } from '@obscura/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from './app.js';

interface Client {
  cookie: string;
  csrfToken: string;
  userId: string;
}

const PASSWORD = 'forensic-password-2026';

describe('@obscura/api data integrity and failure handling', () => {
  let built: BuiltApp;
  let storageDir: string;
  let me: Client;
  let invId: string;

  function clientFrom(res: { headers: Record<string, unknown>; json: () => any }): Client {
    const raw = res.headers['set-cookie'];
    const cookie = String(Array.isArray(raw) ? raw[0] : raw).split(';')[0]!;
    const body = res.json();
    return { cookie, csrfToken: body.csrfToken, userId: body.user.id };
  }

  async function register(email: string): Promise<Client> {
    const res = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email, displayName: 'Test Person', password: PASSWORD },
    });
    expect(res.statusCode).toBe(201);
    return clientFrom(res);
  }

  function call(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: unknown,
    as: Client = me,
  ) {
    return built.app.inject({
      method,
      url: `/api/v1${url}`,
      headers: { cookie: as.cookie, 'x-csrf-token': as.csrfToken },
      ...(payload === undefined ? {} : { payload: payload as object }),
    });
  }

  async function created(url: string, payload: unknown): Promise<any> {
    const res = await call('POST', url, payload);
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  }

  async function upload(filename: string, data: Buffer) {
    const boundary = `----ObscuraTest${crypto.randomBytes(6).toString('hex')}`;
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: text/plain\r\n\r\n`,
        'utf8',
      ),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
    ]);
    const res = await built.app.inject({
      method: 'POST',
      url: `/api/v1/investigations/${invId}/evidence/upload`,
      headers: {
        cookie: me.cookie,
        'x-csrf-token': me.csrfToken,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  }

  beforeEach(async () => {
    storageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'obscura-integrity-'));
    built = await buildApp({
      config: {
        NODE_ENV: 'test',
        DATABASE_URL: ':memory:',
        STORAGE_ROOT: storageDir,
        MAX_UPLOAD_BYTES: 5 * 1024 * 1024,
      },
      logger: false,
    });
    me = await register('me@example.test');
    invId = (await created('/investigations', { title: 'Harbour ledger' })).id;
  });

  afterEach(async () => {
    await built.app.close();
    await fsp.rm(storageDir, { recursive: true, force: true });
  });

  it('answers malformed requests as client errors, not server faults', async () => {
    const badJson = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{"email": ',
    });
    expect(badJson.statusCode).toBe(400);
    expect(badJson.json().error.code).toBe('BAD_REQUEST');

    const wrongType = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/xml' },
      payload: '<login/>',
    });
    expect(wrongType.statusCode).toBe(415);

    const missing = await built.app.inject({ method: 'GET', url: '/api/v1/no-such-thing' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');
  });

  it('signs every other device out when the password changes', async () => {
    const login = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'me@example.test', password: PASSWORD },
    });
    const otherDevice = clientFrom(login);
    expect((await call('GET', '/auth/me', undefined, otherDevice)).statusCode).toBe(200);

    const change = await call('POST', '/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: 'another-long-passphrase-77',
    });
    expect(change.statusCode, change.body).toBe(200);

    expect((await call('GET', '/auth/me')).statusCode).toBe(200);
    expect((await call('GET', '/auth/me', undefined, otherDevice)).statusCode).toBe(401);
  });

  it('records failed sign-ins and removed sessions, and clears out expired sessions', async () => {
    const db = built.database.db;
    await db.insert(sessions).values({
      userId: me.userId,
      tokenHash: 'expired-token-hash',
      csrfToken: 'x',
      expiresAt: new Date(Date.now() - 60_000),
    });

    const failed = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'me@example.test', password: 'not-the-password' },
    });
    expect(failed.statusCode).toBe(401);

    const login = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'me@example.test', password: PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    const expired = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, 'expired-token-hash'));
    expect(expired).toHaveLength(0);

    const list = (await call('GET', '/auth/sessions')).json().sessions;
    const other = list.find((s: { isCurrent: boolean }) => !s.isCurrent);
    expect((await call('DELETE', `/auth/sessions/${other.id}`)).statusCode).toBe(200);

    const actions = (await call('GET', '/audit?pageSize=50'))
      .json()
      .items.map((a: { actionType: string }) => a.actionType);
    expect(actions).toContain('auth.login_failed');
    expect(actions).toContain('auth.session_revoked');
  });

  it('lets only one of two simultaneous registrations for the same address through', async () => {
    const attempt = () =>
      built.app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email: 'twice@example.test', displayName: 'Twice', password: PASSWORD },
      });
    const codes = (await Promise.all([attempt(), attempt()])).map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 409]);
  });

  it('keeps linked records editable after the evidence behind them is deleted', async () => {
    const ev = await created(`/investigations/${invId}/evidence/manual`, {
      title: 'Gate log',
      contentText: 'Gate opened 04:10',
    });
    const a = await created(`/investigations/${invId}/entities`, { name: 'Ada' });
    const b = await created(`/investigations/${invId}/entities`, { name: 'Bo' });
    const rel = await created(`/investigations/${invId}/relationships`, {
      sourceEntityId: a.id,
      targetEntityId: b.id,
      supportingEvidenceIds: [ev.id],
    });
    const event = await created(`/investigations/${invId}/events`, {
      title: 'Gate opened',
      supportingEvidenceIds: [ev.id],
    });

    expect((await call('DELETE', `/investigations/${invId}/evidence/${ev.id}`)).statusCode).toBe(200);

    const editedEvent = await call('PATCH', `/investigations/${invId}/events/${event.id}`, {
      title: 'Gate opened early',
    });
    expect(editedEvent.statusCode, editedEvent.body).toBe(200);
    expect(editedEvent.json().supportingEvidenceIds).toEqual([]);

    const graph = (await call('GET', `/investigations/${invId}/graph`)).json();
    const edge = graph.edges.find((e: { id: string }) => e.id === rel.id);
    expect(edge.supportingEvidenceIds).toEqual([]);
  });

  it('keeps events and hypotheses editable after a linked person or event is deleted', async () => {
    const a = await created(`/investigations/${invId}/entities`, { name: 'Ada' });
    const event = await created(`/investigations/${invId}/events`, {
      title: 'Meeting',
      associatedEntityIds: [a.id],
    });
    const later = await created(`/investigations/${invId}/events`, { title: 'Second meeting' });
    const hyp = await created(`/investigations/${invId}/hypotheses`, {
      title: 'Ada arranged both meetings',
      relatedEntityIds: [a.id],
      relatedEventIds: [event.id, later.id],
    });

    expect((await call('DELETE', `/investigations/${invId}/entities/${a.id}`)).statusCode).toBe(200);
    expect((await call('DELETE', `/investigations/${invId}/events/${later.id}`)).statusCode).toBe(200);

    const editedEvent = await call('PATCH', `/investigations/${invId}/events/${event.id}`, {
      title: 'First meeting',
    });
    expect(editedEvent.statusCode, editedEvent.body).toBe(200);
    expect(editedEvent.json().associatedEntityIds).toEqual([]);

    const editedHyp = await call('PATCH', `/investigations/${invId}/hypotheses/${hyp.id}`, {
      status: 'under_review',
    });
    expect(editedHyp.statusCode, editedHyp.body).toBe(200);
    expect(editedHyp.json().relatedEntityIds).toEqual([]);
    expect(editedHyp.json().relatedEventIds).toEqual([event.id]);
  });

  it('really removes an event link when it is unlinked from the evidence side', async () => {
    const ev = await created(`/investigations/${invId}/evidence/manual`, {
      title: 'Gate log',
      contentText: 'Gate opened 04:10',
    });
    const event = await created(`/investigations/${invId}/events`, {
      title: 'Gate opened',
      supportingEvidenceIds: [ev.id],
    });
    const res = await call(
      'DELETE',
      `/investigations/${invId}/evidence/${ev.id}/events/${event.id}`,
    );
    expect(res.statusCode).toBe(200);
    const after = (await call('GET', `/investigations/${invId}/events/${event.id}`)).json();
    expect(after.supportingEvidenceIds).toEqual([]);
  });

  it('serves files whose names are not Latin', async () => {
    const ev = await upload('تقرير الميناء.txt', Buffer.from('Manifest 4409'));
    expect(ev.originalFilename).toBe('تقرير الميناء.txt');
    const file = await call('GET', `/investigations/${invId}/evidence/${ev.id}/file`);
    expect(file.statusCode).toBe(200);
    expect(file.body).toBe('Manifest 4409');
    expect(file.headers['content-disposition']).toContain(
      `filename*=UTF-8''${encodeURIComponent('تقرير الميناء.txt')}`,
    );
  });

  it('does not claim a record without its file has been verified', async () => {
    const ev = await upload('manifest.txt', Buffer.from('Manifest 4409'));
    const backup = (await call('GET', `/investigations/${invId}/backup`)).json();
    const restored = await created('/investigations/restore', backup);
    const list = (await call('GET', `/investigations/${restored.id}/evidence`)).json();
    const copy = list.items.find((i: { title: string }) => i.title === ev.title);
    const check = (
      await call('POST', `/investigations/${restored.id}/evidence/${copy.id}/verify`)
    ).json();
    expect(check.hasFile).toBe(false);
    expect(check.verified).toBe(false);
    expect(check.actualHash).toBeNull();
  });

  it('keeps decisions about conflicts, with their reasons, in a backup', async () => {
    const own = await created('/investigations', { title: 'Two hulls', category: 'general' });
    for (const flag of ['Panama', 'Malta']) {
      await created(`/investigations/${own.id}/entities`, {
        entityType: 'vehicle',
        name: 'MV Albatross',
        attributes: { flag },
      });
    }
    const run = await call('POST', `/investigations/${own.id}/analysis/run`);
    const found = run.json().inconsistencies as Array<{ id: string; ruleId: string }>;
    const conflict = found.find((f) => f.ruleId === 'rule.entity.attribute_conflict')!;
    await call('PATCH', `/investigations/${own.id}/inconsistencies/${conflict.id}`, {
      status: 'dismissed',
      reviewNotes: 'Reflagged in 2024.',
    });

    const backup = (await call('GET', `/investigations/${own.id}/backup`)).json();
    const restored = await created('/investigations/restore', backup);
    const after = (await call('GET', `/investigations/${restored.id}/analysis`)).json()
      .inconsistencies as Array<{ ruleId: string; status: string; reviewNotes: string }>;
    expect(after).toHaveLength(found.length);
    expect(after.find((f) => f.ruleId === conflict.ruleId)).toMatchObject({
      status: 'dismissed',
      reviewNotes: 'Reflagged in 2024.',
    });
    expect(after.filter((f) => f.status === 'unresolved')).toHaveLength(found.length - 1);
  });

  it('re-uses existing tags when a backup is restored', async () => {
    const tagged = await created('/investigations', { title: 'Tagged case', tags: ['smuggling'] });
    const backup = (await call('GET', `/investigations/${tagged.id}/backup`)).json();
    await created('/investigations/restore', backup);
    await created('/investigations/restore', backup);
    const rows = await built.database.db
      .select()
      .from(tags)
      .where(eq(tags.normalizedName, 'smuggling'));
    expect(rows).toHaveLength(1);
  });

  it('treats % and _ in a search as ordinary characters', async () => {
    await created('/investigations', { title: 'Margin at 100% of invoice' });
    const percent = (await call('GET', '/investigations?search=%25')).json();
    expect(percent.items.map((i: { title: string }) => i.title)).toEqual([
      'Margin at 100% of invoice',
    ]);
    const underscore = (await call('GET', '/investigations?search=_')).json();
    expect(underscore.total).toBe(0);
  });

  it('searches every case, not just the hundred most recent', async () => {
    const old = new Date('2020-01-01T00:00:00Z');
    await built.database.db
      .update(investigations)
      .set({ title: 'Zanzibar customs case', updatedAt: old })
      .where(eq(investigations.id, invId));
    await built.database.db.insert(investigations).values(
      Array.from({ length: 105 }, (_, i) => ({ ownerId: me.userId, title: `Filler case ${i}` })),
    );
    const res = (await call('GET', '/search?q=Zanzibar')).json();
    expect(res.investigations.map((i: { id: string }) => i.id)).toContain(invId);
  });

  it('deletes files added to the example case when it is reset', async () => {
    const demo = await call('POST', '/demo/seed', {});
    invId = demo.json().investigationId;
    await upload('mine.txt', Buffer.from('extra'));
    expect(await fsp.readdir(path.join(storageDir, invId))).toHaveLength(1);
    expect((await call('POST', '/demo/reset', {})).statusCode).toBe(201);
    await expect(fsp.readdir(path.join(storageDir, invId))).rejects.toThrow();
  });
});
