import {
  analyzeGraph,
  computeForceLayout,
  InvestigationGraph,
  type ForceLayoutOptions,
  type GraphEdge,
  type GraphNode,
} from '@obscura/core';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '@obscura/workers';
import type {
  GraphAnalyzeWorkerPayload,
  GraphAnalyzeWorkerResult,
} from '../workers/graph-analysis.worker.js';

export interface GraphWorkerHandle {
  promise: Promise<GraphAnalyzeWorkerResult>;
  cancel: () => void;
}

export function runGraphAnalysisInWorker(
  payload: GraphAnalyzeWorkerPayload,
  onProgress?: (ratio: number, stage: string) => void,
): GraphWorkerHandle {
  if (typeof Worker === 'undefined') {
    const promise = Promise.resolve().then(() => {
      const graph = new InvestigationGraph(payload.nodes, payload.edges);
      const analytics = analyzeGraph(graph, {
        directedBetweenness: payload.directedBetweenness ?? false,
      });
      const layout = payload.computeLayout
        ? computeForceLayout(graph, payload.layoutOptions)
        : undefined;
      return { analytics, layout };
    });
    return { promise, cancel: () => {} };
  }

  const taskId = `graph-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const worker = new Worker(new URL('../workers/graph-analysis.worker.ts', import.meta.url), {
    type: 'module',
  });

  let settled = false;

  const promise = new Promise<GraphAnalyzeWorkerResult>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<WorkerOutboundMessage<GraphAnalyzeWorkerResult>>) => {
      const msg = event.data;
      if (msg.taskId !== taskId) return;
      if (msg.type === 'progress') {
        onProgress?.(msg.ratio, msg.stage);
      } else if (msg.type === 'result') {
        settled = true;
        worker.terminate();
        onProgress?.(1, 'Analysis complete');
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
        reject(new Error(err.message || 'Graph worker crashed.'));
      }
    };

    const req: WorkerInboundMessage<GraphAnalyzeWorkerPayload> = {
      taskId,
      kind: 'graph.analyze',
      payload,
    };
    worker.postMessage(req);
  });

  return {
    promise,
    cancel: () => {
      if (!settled) {
        settled = true;
        worker.terminate();
      }
    },
  };
}

export type { ForceLayoutOptions, GraphEdge, GraphNode };
