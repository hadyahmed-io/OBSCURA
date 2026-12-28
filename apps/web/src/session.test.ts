import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiClientError } from './api/client.js';
import { loadSearchHistory, saveSearchHistory } from './lib/search-history.js';
import { useAuthStore } from './stores/auth-store.js';
import { useTourStore } from './stores/tour-store.js';
import { useUiStore } from './stores/ui-store.js';
import { useUndoStore } from './stores/undo-store.js';

const session = {
  csrfToken: 'token',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  user: {
    id: '00000000-0000-0000-0000-000000000001',
    email: 'lead@obscura.local',
    displayName: 'Elena Vance',
    role: 'investigator' as const,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
};

function reply(status: number, body: string, type = 'application/json') {
  return new Response(body, { status, headers: { 'Content-Type': type } });
}

const signedOutBody = JSON.stringify({
  error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
});

describe('talking to the server', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ status: 'loading', session: null, notice: null });
    useUndoStore.getState().clear();
    useTourStore.setState({ active: false, demoInvestigationId: null });
    useUiStore.setState({ activeInvestigationContext: null });
  });

  it('reports a server that cannot be reached, instead of signing the person out', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await useAuthStore.getState().hydrate();
    expect(useAuthStore.getState().status).toBe('unreachable');
  });

  it('treats a server error during start-up as unreachable, and 401 as signed out', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockResolvedValueOnce(reply(502, '<html>Bad gateway</html>', 'text/html'));
    await useAuthStore.getState().hydrate();
    expect(useAuthStore.getState().status).toBe('unreachable');

    fetchMock.mockResolvedValueOnce(reply(401, signedOutBody));
    await useAuthStore.getState().hydrate();
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('turns network failures and pages that are not JSON into readable errors', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const offline = await api.dashboard.get().catch((e: unknown) => e);
    expect(offline).toBeInstanceOf(ApiClientError);
    expect((offline as ApiClientError).code).toBe('NETWORK_ERROR');

    fetchMock.mockResolvedValueOnce(reply(504, '<html>Timeout</html>', 'text/html'));
    const gateway = await api.dashboard.get().catch((e: unknown) => e);
    expect(gateway).toBeInstanceOf(ApiClientError);
    expect((gateway as ApiClientError).status).toBe(504);

    fetchMock.mockResolvedValueOnce(reply(200, '<html>Captive portal</html>', 'text/html'));
    const wrong = await api.dashboard.get().catch((e: unknown) => e);
    expect(wrong).toBeInstanceOf(ApiClientError);
  });

  it('returns to sign-in with an explanation when the session ends mid-use', async () => {
    useAuthStore.setState({ status: 'authenticated', session });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(401, signedOutBody));
    await api.dashboard.get().catch(() => undefined);
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().notice).toMatch(/session has ended/i);
  });

  it('keeps nothing from one account for the next one', async () => {
    useAuthStore.setState({ status: 'authenticated', session });
    useUndoStore.getState().push({
      label: 'Delete note',
      undo: async () => undefined,
      redo: async () => undefined,
    });
    useTourStore.getState().startTour('case-1');
    useUiStore.getState().setActiveInvestigationContext({ id: 'case-1', title: 'Private case' });
    saveSearchHistory(['a private name']);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(200, '{"ok":true}'));
    await useAuthStore.getState().logout();

    expect(useUndoStore.getState().past).toHaveLength(0);
    expect(useTourStore.getState().active).toBe(false);
    expect(useUiStore.getState().activeInvestigationContext).toBeNull();
    expect(loadSearchHistory()).toEqual([]);
  });

  it('stays signed in when signing out did not reach the server', async () => {
    useAuthStore.setState({ status: 'authenticated', session });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(useAuthStore.getState().logout()).rejects.toBeInstanceOf(ApiClientError);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });
});
