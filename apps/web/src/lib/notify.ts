import { ApiClientError } from '../api/client.js';
import { useToastStore } from '../stores/ui-store.js';

export function notifyDone(title: string, description?: string): void {
  useToastStore.getState().push({ tone: 'success', title, description });
}

export function errorText(err: unknown): string {
  return err instanceof ApiClientError ? err.message : 'Try again in a moment.';
}

/** Says what did not happen, and why if the server gave a reason. */
export function notifyFailed(title: string, err: unknown): void {
  useToastStore.getState().push({ tone: 'danger', title, description: errorText(err) });
}
