import { IncrementalSha256 } from '@obscura/core';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '@obscura/workers';

const CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB streaming slices
const cancelledTasks = new Set<string>();

interface HashFilePayload {
  file: File;
}

self.onmessage = async (event: MessageEvent<WorkerInboundMessage<HashFilePayload>>) => {
  const msg = event.data;

  if ('cancel' in msg) {
    cancelledTasks.add(msg.taskId);
    return;
  }

  if (msg.kind !== 'evidence.hash') {
    const errMsg: WorkerOutboundMessage = {
      taskId: msg.taskId,
      type: 'error',
      code: 'UNSUPPORTED_TASK',
      message: `Unsupported worker task: ${msg.kind}`,
    };
    self.postMessage(errMsg);
    return;
  }

  const { taskId, payload } = msg;
  const file = payload.file;
  const total = file.size;

  try {
    const hasher = new IncrementalSha256();
    let offset = 0;

    while (offset < total) {
      if (cancelledTasks.has(taskId)) {
        cancelledTasks.delete(taskId);
        const cancelMsg: WorkerOutboundMessage = {
          taskId,
          type: 'error',
          code: 'CANCELLED',
          message: 'Hashing cancelled by user.',
          cancelled: true,
        };
        self.postMessage(cancelMsg);
        return;
      }

      const end = Math.min(total, offset + CHUNK_SIZE);
      const buffer = await file.slice(offset, end).arrayBuffer();
      hasher.update(new Uint8Array(buffer));
      offset = end;

      const progressMsg: WorkerOutboundMessage = {
        taskId,
        type: 'progress',
        ratio: total > 0 ? offset / total : 1,
        stage: `Hashing chunk ${Math.ceil(offset / CHUNK_SIZE)} of ${Math.max(1, Math.ceil(total / CHUNK_SIZE))}`,
      };
      self.postMessage(progressMsg);
    }

    const sha256Hex = hasher.digestHex();
    const resultMsg: WorkerOutboundMessage<{ sha256Hex: string; byteLength: number }> = {
      taskId,
      type: 'result',
      result: { sha256Hex, byteLength: total },
    };
    self.postMessage(resultMsg);
  } catch (error) {
    const errMsg: WorkerOutboundMessage = {
      taskId,
      type: 'error',
      code: 'HASH_FAILED',
      message: error instanceof Error ? error.message : 'Unable to hash file.',
    };
    self.postMessage(errMsg);
  }
};
