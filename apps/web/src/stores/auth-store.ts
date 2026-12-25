import type { AuthSessionPayload, LoginInput, RegisterInput } from '@obscura/shared';
import { create } from 'zustand';
import { api, ApiClientError, setCsrfToken } from '../api/client.js';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthState {
  status: AuthStatus;
  session: AuthSessionPayload | null;
  hydrate: () => Promise<void>;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'loading',
  session: null,

  hydrate: async () => {
    try {
      const session = await api.auth.me();
      setCsrfToken(session.csrfToken);
      set({ status: 'authenticated', session });
    } catch (error) {
      setCsrfToken(null);
      if (error instanceof ApiClientError && error.status === 401) {
        set({ status: 'unauthenticated', session: null });
        return;
      }
      set({ status: 'unauthenticated', session: null });
    }
  },

  login: async (input) => {
    const session = await api.auth.login(input);
    setCsrfToken(session.csrfToken);
    set({ status: 'authenticated', session });
  },

  register: async (input) => {
    const session = await api.auth.register(input);
    setCsrfToken(session.csrfToken);
    set({ status: 'authenticated', session });
  },

  logout: async () => {
    try {
      await api.auth.logout();
    } finally {
      setCsrfToken(null);
      set({ status: 'unauthenticated', session: null });
    }
  },
}));
