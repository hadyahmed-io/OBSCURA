import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiClientError } from '../api/client.js';
import { useTourStore } from '../stores/tour-store.js';
import { useToastStore } from '../stores/ui-store.js';

/** Opens the made-up example case with its tour, or puts it back to how it started. */
export function useExampleCase() {
  const navigate = useNavigate();
  const startTour = useTourStore((s) => s.startTour);
  const pushToast = useToastStore((s) => s.push);
  const [busy, setBusy] = useState(false);

  const run = async (action: 'open' | 'startOver'): Promise<boolean> => {
    setBusy(true);
    try {
      const res = action === 'open' ? await api.demo.seed() : await api.demo.reset();
      startTour(res.investigationId);
      navigate(`/investigations/${res.investigationId}`);
      if (action === 'startOver') {
        pushToast({ tone: 'success', title: 'The example case is back to how it started' });
      }
      return true;
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'The example case could not be opened',
        description: err instanceof ApiClientError ? err.message : 'Try again in a moment.',
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { busy, open: () => run('open'), startOver: () => run('startOver') };
}

export const START_OVER_TEXT =
  'Everything changed or added in the example case is deleted, including files and notes. Your own cases are not touched.';
