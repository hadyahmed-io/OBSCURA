import { sha256Hex } from '@obscura/core';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '@obscura/workers';

export interface HashFileHandle {
  promise: Promise<{ sha256Hex: string; byteLength: number }>;
  cancel: () => void;
}

/**
 * Computes a file's SHA-256 digest without blocking the main UI thread.
 * - Uses a dedicated Web Worker executing FIPS 180-4 IncrementalSha256 in 2 MB slices.
 * - Falls back cleanly to Web Crypto API / pure sha256Hex if Worker is unavailable.
 */
export function hashFileInWorker(
  file: File,
  onProgress?: (ratio: number, stage: string) => void,
): HashFileHandle {
  if (typeof Worker === 'undefined') {
    const promise = (async () => {
      const buf = new Uint8Array(await file.arrayBuffer());
      onProgress?.(0.5, 'Computing SHA-256 digest');
      let digest: string;
      if (typeof crypto !== 'undefined' && crypto.subtle) {
        const hashBuf = await crypto.subtle.digest('SHA-256', buf);
        digest = Array.from(new Uint8Array(hashBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      } else {
        digest = sha256Hex(buf);
      }
      onProgress?.(1, 'Digest complete');
      return { sha256Hex: digest, byteLength: file.size };
    })();
    return { promise, cancel: () => {} };
  }

  const taskId = `hash-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const worker = new Worker(new URL('../workers/evidence-hash.worker.ts', import.meta.url), {
    type: 'module',
  });

  let settled = false;

  const promise = new Promise<{ sha256Hex: string; byteLength: number }>((resolve, reject) => {
    worker.onmessage = (
      event: MessageEvent<WorkerOutboundMessage<{ sha256Hex: string; byteLength: number }>>,
    ) => {
      const msg = event.data;
      if (msg.taskId !== taskId) return;

      if (msg.type === 'progress') {
        onProgress?.(msg.ratio, msg.stage);
      } else if (msg.type === 'result') {
        settled = true;
        worker.terminate();
        onProgress?.(1, 'Digest complete');
        resolve(msg.result);
      } else if (msg.type === 'error') {
        settled = true;
        worker.terminate();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (err) => {
      if (!settled) {
        settled = true;
        worker.terminate();
        reject(new Error(err.message || 'Evidence hashing worker crashed.'));
      }
    };

    const req: WorkerInboundMessage<{ file: File }> = {
      taskId,
      kind: 'evidence.hash',
      payload: { file },
    };
    worker.postMessage(req);
  });

  return {
    promise,
    cancel: () => {
      if (!settled) {
        settled = true;
        const cancelMsg: WorkerInboundMessage = { taskId, cancel: true };
        worker.postMessage(cancelMsg);
        worker.terminate();
      }
    },
  };
}
