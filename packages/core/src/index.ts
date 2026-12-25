// Phase 1–7 Complete Core Engine Exports
export * from './audit-engine/index.js';
export * from './evidence-engine/index.js';
export * from './graph-engine/index.js';
export * from './timeline-engine/index.js';
export * from './search-engine/index.js';
export * from './contradiction-engine/index.js';
export * from './hypothesis-engine/index.js';
export * from './report-engine/index.js';

export interface EngineMetadata {
  readonly name: string;
  readonly phase: number;
  readonly implemented: boolean;
}

export const CORE_ENGINE_REGISTRY: readonly EngineMetadata[] = [
  { name: 'audit-engine', phase: 1, implemented: true },
  { name: 'evidence-engine', phase: 2, implemented: true },
  { name: 'graph-engine', phase: 3, implemented: true },
  { name: 'timeline-engine', phase: 4, implemented: true },
  { name: 'search-engine', phase: 5, implemented: true },
  { name: 'contradiction-engine', phase: 5, implemented: true },
  { name: 'hypothesis-engine', phase: 6, implemented: true },
  { name: 'report-engine', phase: 7, implemented: true },
] as const;
