/**
 * Typed Worker Protocol for OBSCURA computationally intensive background tasks
 * (hashing, document parsing, graph centrality, search indexing, contradiction scans).
 */

export type WorkerTaskKind =
  | 'evidence.hash'
  | 'evidence.extract'
  | 'graph.analyze'
  | 'search.index'
  | 'contradiction.scan';

export interface WorkerRequestMessage<TPayload = unknown> {
  readonly taskId: string;
  readonly kind: WorkerTaskKind;
  readonly payload: TPayload;
}

export interface WorkerCancelMessage {
  readonly taskId: string;
  readonly cancel: true;
}

export type WorkerInboundMessage<TPayload = unknown> =
  | WorkerRequestMessage<TPayload>
  | WorkerCancelMessage;

export interface WorkerProgressMessage {
  readonly taskId: string;
  readonly type: 'progress';
  readonly ratio: number;
  readonly stage: string;
}

export interface WorkerResultMessage<TResult = unknown> {
  readonly taskId: string;
  readonly type: 'result';
  readonly result: TResult;
}

export interface WorkerErrorMessage {
  readonly taskId: string;
  readonly type: 'error';
  readonly code: string;
  readonly message: string;
  readonly cancelled?: boolean;
}

export type WorkerOutboundMessage<TResult = unknown> =
  | WorkerProgressMessage
  | WorkerResultMessage<TResult>
  | WorkerErrorMessage;
