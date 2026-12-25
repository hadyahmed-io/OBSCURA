import type {
  AssessmentStatus,
  ConfidenceLevel,
  EntityType,
  RelationshipDirectionality,
  RelationshipType,
} from '@obscura/shared';

export interface GraphNode {
  readonly id: string;
  readonly entityType: EntityType;
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly confidence?: ConfidenceLevel;
  readonly pinned?: boolean;
  readonly graphX?: number | null;
  readonly graphY?: number | null;
}

export interface GraphEdge {
  readonly id: string;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly relationshipType: RelationshipType;
  readonly directionality: RelationshipDirectionality;
  readonly confidence?: ConfidenceLevel;
  readonly assessmentStatus?: AssessmentStatus;
  readonly supportingEvidenceIds?: readonly string[];
}

export interface TraversalOptions {
  directed?: boolean;
  maxDepth?: number;
  allowedEdgeTypes?: ReadonlySet<RelationshipType>;
  allowedNodeTypes?: ReadonlySet<EntityType>;
}

export interface TraversalResult {
  readonly startNodeId: string;
  readonly visitedOrder: string[];
  readonly depths: Record<string, number>;
  readonly parents: Record<string, string | null>;
  readonly traversedEdgeIds: string[];
}

export interface ShortestPathResult {
  readonly found: boolean;
  readonly sourceId: string;
  readonly targetId: string;
  readonly nodeIds: string[];
  readonly edgeIds: string[];
  readonly distance: number;
}

export interface ConnectedComponent {
  readonly id: number;
  readonly nodeIds: string[];
  readonly edgeIds: string[];
  readonly size: number;
}

export interface DegreeCentralityEntry {
  readonly nodeId: string;
  readonly inDegree: number;
  readonly outDegree: number;
  readonly totalDegree: number;
  readonly normalized: number;
}

export interface BetweennessCentralityEntry {
  readonly nodeId: string;
  readonly score: number;
  readonly normalized: number;
}

export interface BetweennessCentralityResult {
  readonly computed: boolean;
  readonly skippedReason: string | null;
  readonly entries: BetweennessCentralityEntry[];
}

export interface CycleResult {
  readonly nodeIds: string[];
  readonly edgeIds: string[];
  readonly length: number;
}

export interface MultiHopResult {
  readonly startNodeId: string;
  readonly maxHops: number;
  readonly hops: Record<number, string[]>;
  readonly allReachableNodeIds: string[];
  readonly edgeIds: string[];
}

export interface GraphFilterOptions {
  nodeTypes?: ReadonlySet<EntityType>;
  edgeTypes?: ReadonlySet<RelationshipType>;
  hiddenNodeIds?: ReadonlySet<string>;
  includeNodeIds?: ReadonlySet<string>;
  searchQuery?: string;
}

export interface LayoutPosition {
  readonly x: number;
  readonly y: number;
  readonly pinned: boolean;
}

export interface ForceLayoutOptions {
  width?: number;
  height?: number;
  iterations?: number;
  repulsion?: number;
  springLength?: number;
  gravity?: number;
}

export interface GraphAnalyticsSummary {
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly density: number;
  readonly componentCount: number;
  readonly components: ConnectedComponent[];
  readonly degreeCentrality: DegreeCentralityEntry[];
  readonly betweennessCentrality: BetweennessCentralityResult;
  readonly cycles: CycleResult[];
  readonly durationMs: number;
}
