import type { AuthSessionPayload, LoginInput, RegisterInput } from '@obscura/shared';
import { create } from 'zustand';
import { api, ApiClientError, setCsrfToken, setSessionEndedHandler } from '../api/client.js';
import { clearSearchHistory } from '../lib/search-history.js';
import { useCaseStore } from './case-store.js';
import { useTourStore } from './tour-store.js';
import { useUiStore } from './ui-store.js';
import { useUndoStore } from './undo-store.js';

/** `unreachable` means we could not find out, which is not the same as signed out. */
export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'unreachable';

interface AuthState {
  status: AuthStatus;
  session: AuthSessionPayload | null;
  /** Why the person is looking at the sign-in page, when they did not ask to be. */
  notice: string | null;
  hydrate: () => Promise<void>;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
}

/** Forgets everything the last account left on screen, so the next one starts clean. */
function clearAccountState(): void {
  setCsrfToken(null);
  useUndoStore.getState().clear();
  useTourStore.getState().reset();
  useCaseStore.getState().reset();
  useUiStore.setState({
    activeInvestigationContext: null,
    commandPaletteOpen: false,
    createInvestigationOpen: false,
  });
}

export const useAuthStore = create<AuthState>((set, get) => {
  const begin = (session: AuthSessionPayload) => {
    setCsrfToken(session.csrfToken);
    set({ status: 'authenticated', session, notice: null });
  };

  setSessionEndedHandler(() => {
    if (get().status !== 'authenticated') return;
    clearAccountState();
    set({
      status: 'unauthenticated',
      session: null,
      notice: 'Your session has ended. Sign in again to carry on.',
    });
  });

  return {
    status: 'loading',
    session: null,
    notice: null,

    hydrate: async () => {
      try {
        begin(await api.auth.me());
      } catch (error) {
        setCsrfToken(null);
        const signedOut = error instanceof ApiClientError && error.status === 401;
        set({ status: signedOut ? 'unauthenticated' : 'unreachable', session: null });
      }
    },

    login: async (input) => begin(await api.auth.login(input)),

    register: async (input) => begin(await api.auth.register(input)),

    logout: async () => {
      try {
        await api.auth.logout();
      } catch (error) {
        // An already ended session is signed out. Anything else means it is still open.
        if (!(error instanceof ApiClientError && error.status === 401)) throw error;
      }
      clearAccountState();
      clearSearchHistory();
      set({ status: 'unauthenticated', session: null, notice: null });
    },
  };
});
