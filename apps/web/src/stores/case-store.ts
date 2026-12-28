import type { InvestigationSummary } from '@obscura/shared';
import { create } from 'zustand';
import { api, ApiClientError } from '../api/client.js';

interface CaseState {
  cases: InvestigationSummary[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  refresh: () => Promise<void>;
  reset: () => void;
}

const empty = { cases: [], status: 'idle' as const, error: null };
let latest = 0;

/** The person's cases with their counts. The rail, the case picker and every section share it. */
export const useCaseStore = create<CaseState>((set, get) => ({
  ...empty,
  refresh: async () => {
    const ticket = ++latest;
    if (get().status !== 'ready') set({ status: 'loading' });
    try {
      const res = await api.investigations.list({ status: 'all', pageSize: 100 });
      if (ticket === latest) set({ cases: res.items, status: 'ready', error: null });
    } catch (err) {
      if (ticket !== latest) return;
      // Keep showing what we have; only an empty screen needs the error.
      if (get().status !== 'ready') {
        set({
          status: 'error',
          error: err instanceof ApiClientError ? err.message : 'Your cases could not be loaded.',
        });
      }
    }
  },
  reset: () => {
    latest += 1;
    set(empty);
  },
}));
