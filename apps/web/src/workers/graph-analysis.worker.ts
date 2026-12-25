import {
  analyzeGraph,
  computeForceLayout,
  InvestigationGraph,
  type ForceLayoutOptions,
  type GraphAnalyticsSummary,
  type GraphEdge,
  type GraphNode,
  type LayoutPosition,
} from '@obscura/core';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '@obscura/workers';

export interface GraphAnalyzeWorkerPayload {
  nodes: GraphNode[];
  edges: GraphEdge[];
  computeLayout?: boolean;
  layoutOptions?: ForceLayoutOptions;
  directedBetweenness?: boolean;
}

export interface GraphAnalyzeWorkerResult {
  analytics: GraphAnalyticsSummary;
  layout?: Record<string, LayoutPosition>;
}

self.onmessage = (event: MessageEvent<WorkerInboundMessage<GraphAnalyzeWorkerPayload>>) => {
  const msg = event.data;
  if ('cancel' in msg) {
    return;
  }

  if (msg.kind !== 'graph.analyze') {
    const errMsg: WorkerOutboundMessage = {
      taskId: msg.taskId,
      type: 'error',
      code: 'UNSUPPORTED_TASK',
      message: `Unsupported graph worker task: ${msg.kind}`,
    };
    self.postMessage(errMsg);
    return;
  }

  try {
    const { taskId, payload } = msg;

    const progress1: WorkerOutboundMessage = {
      taskId,
      type: 'progress',
      ratio: 0.25,
      stage: 'Indexing adjacency lists',
    };
    self.postMessage(progress1);

    const graph = new InvestigationGraph(payload.nodes, payload.edges);

    const progress2: WorkerOutboundMessage = {
      taskId,
      type: 'progress',
      ratio: 0.6,
      stage: 'Computing centrality, components, and cycles',
    };
    self.postMessage(progress2);

    const analytics = analyzeGraph(graph, {
      directedBetweenness: payload.directedBetweenness ?? false,
    });

    let layout: Record<string, LayoutPosition> | undefined;
    if (payload.computeLayout) {
      const progress3: WorkerOutboundMessage = {
        taskId,
        type: 'progress',
        ratio: 0.85,
        stage: 'Simulating force-directed layout',
      };
      self.postMessage(progress3);
      layout = computeForceLayout(graph, payload.layoutOptions);
    }

    const resultMsg: WorkerOutboundMessage<GraphAnalyzeWorkerResult> = {
      taskId,
      type: 'result',
      result: { analytics, layout },
    };
    self.postMessage(resultMsg);
  } catch (error) {
    const errMsg: WorkerOutboundMessage = {
      taskId: msg.taskId,
      type: 'error',
      code: 'GRAPH_ANALYSIS_FAILED',
      message: error instanceof Error ? error.message : 'Graph analysis failed.',
    };
    self.postMessage(errMsg);
  }
};
