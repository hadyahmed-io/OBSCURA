import type { EventCategory, TimestampPrecision } from '@obscura/shared';

export interface TimelineEventInput {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly category: EventCategory;
  readonly startTimestamp: string | null;
  readonly endTimestamp: string | null;
  readonly rawDateText: string | null;
  readonly timezone: string;
  readonly timestampPrecision: TimestampPrecision;
  readonly location: string | null;
  readonly associatedEntityIds: readonly string[];
  readonly supportingEvidenceIds: readonly string[];
  readonly confidence?: string;
  readonly sourceReliability?: string;
}

export type OrderingCertainty = 'established' | 'estimated' | 'unanchored';

export interface TemporalBounds {
  readonly anchored: boolean;
  readonly anchorStartMs: number | null;
  readonly anchorEndMs: number | null;
  readonly earliestStartMs: number | null;
  readonly latestStartMs: number | null;
  readonly earliestEndMs: number | null;
  readonly latestEndMs: number | null;
  readonly isDuration: boolean;
  readonly hasUncertaintyWindow: boolean;
  readonly timezoneUnspecified: boolean;
  readonly invalidRange: boolean;
}

export interface ReconstructedEvent<T extends TimelineEventInput = TimelineEventInput> {
  readonly event: T;
  readonly bounds: TemporalBounds;
  readonly orderingStatus: OrderingCertainty;
  readonly lane: number;
  readonly anomalyIds: string[];
  readonly displayGroupKey: string;
}

export interface OverlapFinding {
  readonly id: string;
  readonly eventIds: [string, string];
  readonly overlapStartMs: number;
  readonly overlapEndMs: number;
  readonly sharedEntityIds: string[];
  readonly exactOverlap: boolean;
}

export type TemporalAnomalyKind =
  | 'end_before_start'
  | 'impossible_location_overlap'
  | 'constraint_violation'
  | 'timezone_ambiguity'
  | 'conflicting_timestamps';

export interface TemporalAnomaly {
  readonly id: string;
  readonly kind: TemporalAnomalyKind;
  readonly severity: 'low' | 'medium' | 'high';
  readonly summary: string;
  readonly explanation: string;
  readonly eventIds: string[];
  readonly sharedEntityIds: string[];
}

export interface TimelineGap {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly durationMs: number;
  readonly beforeEventId: string;
  readonly afterEventId: string;
}

export interface TemporalProximityFinding {
  readonly id: string;
  readonly eventIds: [string, string];
  readonly deltaMs: number;
  readonly reason: string;
}

export interface TemporalConstraint {
  readonly beforeEventId: string;
  readonly afterEventId: string;
  readonly sourceLabel?: string;
}

export type TimelineGroupBy = 'none' | 'day' | 'month' | 'category';

export interface TimelineFilterOptions {
  readonly category?: EventCategory | 'all';
  readonly precision?: TimestampPrecision | 'all';
  readonly entityId?: string;
  readonly evidenceId?: string;
  readonly fromMs?: number;
  readonly toMs?: number;
  readonly searchQuery?: string;
  readonly groupBy?: TimelineGroupBy;
  readonly displayTimeZone?: string;
  readonly gapThresholdMs?: number;
  readonly proximityWindowMs?: number;
  readonly constraints?: readonly TemporalConstraint[];
  readonly entityNames?: Readonly<Record<string, string>>;
}

export interface TimelineGroup<T extends TimelineEventInput = TimelineEventInput> {
  readonly key: string;
  readonly label: string;
  readonly items: ReconstructedEvent<T>[];
}

export interface TimelineReconstructionResult<T extends TimelineEventInput = TimelineEventInput> {
  readonly anchored: ReconstructedEvent<T>[];
  readonly unanchored: ReconstructedEvent<T>[];
  readonly groups: TimelineGroup<T>[];
  readonly laneCount: number;
  readonly spanStartMs: number | null;
  readonly spanEndMs: number | null;
  readonly overlaps: OverlapFinding[];
  readonly anomalies: TemporalAnomaly[];
  readonly gaps: TimelineGap[];
  readonly proximities: TemporalProximityFinding[];
  readonly stats: {
    readonly totalEvents: number;
    readonly anchoredCount: number;
    readonly unanchoredCount: number;
    readonly establishedOrderCount: number;
    readonly estimatedOrderCount: number;
    readonly overlapCount: number;
    readonly anomalyCount: number;
    readonly gapCount: number;
  };
}
