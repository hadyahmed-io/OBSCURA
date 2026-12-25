import type {
  AffectedRecordRef,
  BuiltInRuleDescriptor,
  ContradictionRuleCategory,
  CustomRuleConfig,
  CustomRuleKind,
  DifferingFieldComparison,
  EntityType,
  EventCategory,
  EvidenceType,
  InconsistencySeverity,
  RelationshipDirectionality,
  RelationshipType,
  TimestampPrecision,
} from '@obscura/shared';

export interface ContradictionEntityInput {
  readonly id: string;
  readonly entityType: EntityType;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly description: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly linkedEvidenceIds: readonly string[];
}

export interface ContradictionEventInput {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly category: EventCategory;
  readonly startTimestamp: string | null;
  readonly endTimestamp: string | null;
  readonly rawDateText: string | null;
  readonly timezone: string;
  readonly timestampPrecision: TimestampPrecision;
  readonly location: string | null;
  readonly associatedEntityIds: readonly string[];
  readonly supportingEvidenceIds: readonly string[];
  readonly notes: string;
}

export interface ContradictionEvidenceInput {
  readonly id: string;
  readonly title: string;
  readonly evidenceType: EvidenceType;
  readonly source: string;
  readonly originalFilename: string | null;
  readonly sha256Hash: string | null;
  readonly description: string;
  readonly notes: string;
  readonly extractedTexts: readonly string[];
}

export interface ContradictionRelationshipInput {
  readonly id: string;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly relationshipType: RelationshipType;
  readonly directionality: RelationshipDirectionality;
  readonly assessmentStatus: string;
  readonly description: string;
  readonly supportingEvidenceIds: readonly string[];
}

export interface ContradictionNoteInput {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly epistemicLabel: string;
}

export interface CustomRuleDefinitionInput {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly ruleKind: CustomRuleKind;
  readonly severity: InconsistencySeverity;
  readonly enabled: boolean;
  readonly config: CustomRuleConfig;
  readonly falsePositiveGuidance: string;
}

export interface ContradictionAnalysisInput {
  readonly entities: readonly ContradictionEntityInput[];
  readonly events: readonly ContradictionEventInput[];
  readonly evidence: readonly ContradictionEvidenceInput[];
  readonly relationships: readonly ContradictionRelationshipInput[];
  readonly notes: readonly ContradictionNoteInput[];
  readonly customRules?: readonly CustomRuleDefinitionInput[];
  readonly disabledRuleIds?: ReadonlySet<string>;
}

export interface DetectedInconsistencyCandidate {
  readonly fingerprint: string;
  readonly ruleId: string;
  readonly ruleName: string;
  readonly ruleCategory: ContradictionRuleCategory;
  readonly severity: InconsistencySeverity;
  readonly summary: string;
  readonly explanation: string;
  readonly falsePositiveConsiderations: string;
  readonly affectedRecords: readonly AffectedRecordRef[];
  readonly differingFields: readonly DifferingFieldComparison[];
  readonly supportingEvidenceIds: readonly string[];
}

export interface ContradictionRuleDefinition extends BuiltInRuleDescriptor {
  evaluate(input: ContradictionAnalysisInput): DetectedInconsistencyCandidate[];
}

export interface ContradictionEngineResult {
  readonly findings: readonly DetectedInconsistencyCandidate[];
  readonly rulesEvaluated: number;
  readonly customRulesEvaluated: number;
  readonly builtInRules: readonly BuiltInRuleDescriptor[];
}
