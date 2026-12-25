import type {
  EpistemicLabel,
  EvidenceType,
  HypothesisEvidenceStance,
  HypothesisRevisionRecord,
  HypothesisStatus,
} from '@obscura/shared';

export interface HypothesisEvidenceInput {
  readonly evidenceId: string;
  readonly title: string;
  readonly evidenceType: EvidenceType;
  readonly originalFilename: string | null;
  readonly stance: HypothesisEvidenceStance;
  readonly notes: string;
}

export interface HypothesisEvaluationInput {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly status: HypothesisStatus;
  readonly epistemicCategory: EpistemicLabel;
  readonly assumptions: readonly string[];
  readonly unresolvedQuestions: readonly string[];
  readonly relatedEntityIds: readonly string[];
  readonly relatedEventIds: readonly string[];
  readonly evidenceLinks: readonly HypothesisEvidenceInput[];
  readonly investigatorAssessment: string;
}

export interface CaseEvidenceSummaryInput {
  readonly id: string;
  readonly title: string;
  readonly evidenceType: EvidenceType;
  readonly originalFilename: string | null;
}

export type HypothesisEvidenceBalance =
  | 'untested'
  | 'corroborated_uncontested'
  | 'contested'
  | 'challenged_only'
  | 'contextual_only';

export interface EpistemicHygieneWarning {
  readonly code:
    | 'supported_without_evidence'
    | 'supported_with_contradictions'
    | 'contradictions_unaddressed'
    | 'unverified_assumptions'
    | 'open_questions'
    | 'single_hypothesis_bias'
    | 'non_hypothesis_epistemic_label';
  readonly severity: 'info' | 'warning';
  readonly message: string;
}

export interface HypothesisStructuralDiagnostic {
  readonly hypothesisId: string;
  readonly supportingCount: number;
  readonly contradictingCount: number;
  readonly contextualCount: number;
  readonly totalLinkedEvidence: number;
  readonly assumptionCount: number;
  readonly unresolvedQuestionCount: number;
  readonly linkedEntityCount: number;
  readonly linkedEventCount: number;
  readonly balance: HypothesisEvidenceBalance;
  readonly balanceLabel: string;
  readonly warnings: readonly EpistemicHygieneWarning[];
}

export type EvidenceDiagnosticity =
  | 'diagnostic'
  | 'shared_consistent'
  | 'shared_contradicting'
  | 'partial_coverage'
  | 'single_hypothesis';

export interface ComparisonMatrixCell {
  readonly stance: HypothesisEvidenceStance | null;
  readonly notes: string;
}

export interface ComparisonMatrixRow {
  readonly evidenceId: string;
  readonly evidenceTitle: string;
  readonly evidenceType: EvidenceType;
  readonly originalFilename: string | null;
  readonly diagnosticity: EvidenceDiagnosticity;
  readonly diagnosticExplanation: string;
  readonly supportingHypothesisIds: readonly string[];
  readonly contradictingHypothesisIds: readonly string[];
  readonly contextualHypothesisIds: readonly string[];
  readonly cells: Readonly<Record<string, ComparisonMatrixCell>>;
}

export interface HypothesisComparisonColumn {
  readonly id: string;
  readonly title: string;
  readonly status: HypothesisStatus;
  readonly epistemicCategory: EpistemicLabel;
  readonly diagnostic: HypothesisStructuralDiagnostic;
}

export interface HypothesisComparisonMatrix {
  readonly columns: readonly HypothesisComparisonColumn[];
  readonly rows: readonly ComparisonMatrixRow[];
  readonly summary: {
    readonly comparedHypothesesCount: number;
    readonly mappedEvidenceCount: number;
    readonly diagnosticEvidenceCount: number;
    readonly sharedConsistentCount: number;
    readonly unmappedCaseEvidenceCount: number;
    readonly epistemicNotice: string;
  };
}

export interface BuildRevisionParams {
  readonly previousRevisions: readonly HypothesisRevisionRecord[];
  readonly beforeState: Record<string, unknown> | null;
  readonly afterState: Record<string, unknown>;
  readonly actorId: string | null;
  readonly actorName: string;
  readonly explicitSummary?: string;
  readonly snapshot: HypothesisRevisionRecord['snapshot'];
  readonly timestamp?: string;
}
