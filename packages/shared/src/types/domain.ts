// ─── Domain Enumerations ─────────────────────────────────────────────────────

export const USER_ROLES = ['investigator', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const INVESTIGATION_STATUSES = [
  'draft',
  'active',
  'on_hold',
  'completed',
  'archived',
] as const;
export type InvestigationStatus = (typeof INVESTIGATION_STATUSES)[number];

export const INVESTIGATION_PRIORITIES = [
  'low',
  'medium',
  'high',
  'critical',
] as const;
export type InvestigationPriority = (typeof INVESTIGATION_PRIORITIES)[number];

export const INVESTIGATION_CATEGORIES = [
  'general',
  'cyber_incident',
  'osint_research',
  'financial_trace',
  'journalism',
  'compliance_review',
  'threat_intelligence',
  'other',
] as const;
export type InvestigationCategory = (typeof INVESTIGATION_CATEGORIES)[number];

export const EVIDENCE_TYPES = [
  'document',
  'image',
  'video',
  'audio',
  'email',
  'message',
  'text',
  'dataset',
  'web_reference',
  'manual_record',
] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const EVIDENCE_PROCESSING_STATUSES = [
  'pending',
  'processing',
  'completed',
  'failed',
] as const;
export type EvidenceProcessingStatus = (typeof EVIDENCE_PROCESSING_STATUSES)[number];

export const ENTITY_TYPES = [
  'person',
  'organization',
  'location',
  'event',
  'document',
  'evidence_item',
  'communication',
  'account',
  'vehicle',
  'device',
  'claim',
  'hypothesis',
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const RELATIONSHIP_TYPES = [
  'KNOWN_ASSOCIATE',
  'WORKED_FOR',
  'LOCATED_AT',
  'PARTICIPATED_IN',
  'SENT_TO',
  'RECEIVED_FROM',
  'MENTIONED_IN',
  'OWNED_BY',
  'CONNECTED_TO',
  'OCCURRED_BEFORE',
  'SUPPORTS',
  'CONTRADICTS',
  'POSSIBLY_RELATED_TO',
] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const RELATIONSHIP_DIRECTIONALITIES = [
  'directed',
  'undirected',
  'bidirectional',
] as const;
export type RelationshipDirectionality = (typeof RELATIONSHIP_DIRECTIONALITIES)[number];

export const CONFIDENCE_LEVELS = ['unassessed', 'low', 'medium', 'high'] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export const SOURCE_RELIABILITY_LEVELS = [
  'unassessed',
  'unreliable',
  'doubtful',
  'fairly_reliable',
  'usually_reliable',
  'reliable',
] as const;
export type SourceReliabilityLevel = (typeof SOURCE_RELIABILITY_LEVELS)[number];

export const ASSESSMENT_STATUSES = [
  'unverified',
  'corroborated',
  'disputed',
  'confirmed',
] as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];

export const TIMESTAMP_PRECISIONS = [
  'exact',
  'minute',
  'hour',
  'day',
  'month',
  'year',
  'approximate',
  'unknown',
] as const;
export type TimestampPrecision = (typeof TIMESTAMP_PRECISIONS)[number];

export const EVENT_CATEGORIES = [
  'general',
  'incident',
  'communication',
  'transaction',
  'movement',
  'sighting',
  'document_event',
  'system_log',
  'statement',
  'other',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EPISTEMIC_LABELS = [
  'verified',
  'source_reported',
  'observation',
  'assumption',
  'inference',
  'hypothesis',
] as const;
export type EpistemicLabel = (typeof EPISTEMIC_LABELS)[number];

export const HYPOTHESIS_STATUSES = [
  'proposed',
  'under_review',
  'supported',
  'challenged',
  'archived',
] as const;
export type HypothesisStatus = (typeof HYPOTHESIS_STATUSES)[number];

export const HYPOTHESIS_EVIDENCE_STANCES = ['supports', 'contradicts', 'contextual'] as const;
export type HypothesisEvidenceStance = (typeof HYPOTHESIS_EVIDENCE_STANCES)[number];

export const INCONSISTENCY_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export type InconsistencySeverity = (typeof INCONSISTENCY_SEVERITIES)[number];

export const INCONSISTENCY_STATUSES = ['unresolved', 'confirmed', 'dismissed'] as const;
export type InconsistencyStatus = (typeof INCONSISTENCY_STATUSES)[number];

export const AUDIT_ACTION_TYPES = [
  'auth.registered',
  'auth.login',
  'auth.logout',
  'auth.password_changed',
  'auth.login_failed',
  'auth.session_revoked',
  'investigation.created',
  'investigation.updated',
  'investigation.archived',
  'investigation.reopened',
  'investigation.duplicated',
  'investigation.deleted',
  'note.created',
  'note.updated',
  'note.deleted',
  'evidence.imported',
  'evidence.updated',
  'evidence.deleted',
  'evidence.verified',
  'evidence.reprocessed',
  'evidence.linked',
  'evidence.unlinked',
  'entity.created',
  'entity.updated',
  'entity.deleted',
  'relationship.created',
  'relationship.updated',
  'relationship.deleted',
  'graph.layout_saved',
  'event.created',
  'event.updated',
  'event.deleted',
  'hypothesis.created',
  'hypothesis.updated',
  'hypothesis.deleted',
  'hypothesis.evidence_linked',
  'hypothesis.evidence_updated',
  'hypothesis.evidence_unlinked',
  'analysis.executed',
  'inconsistency.reviewed',
  'rule.created',
  'rule.updated',
  'rule.deleted',
  'report.generated',
  'investigation.backed_up',
  'investigation.restored',
  'demo.seeded',
  'demo.reset',
] as const;
export type AuditActionType = (typeof AUDIT_ACTION_TYPES)[number];

export const AUDIT_TARGET_TYPES = [
  'user',
  'session',
  'investigation',
  'note',
  'evidence',
  'entity',
  'relationship',
  'event',
  'hypothesis',
  'inconsistency',
  'analysis_rule',
  'report',
] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export const SEARCH_RECORD_TYPES = [
  'investigation',
  'evidence',
  'entity',
  'event',
  'relationship',
  'hypothesis',
  'note',
] as const;
export type SearchRecordType = (typeof SEARCH_RECORD_TYPES)[number];

export const CONTRADICTION_RULE_CATEGORIES = [
  'date_conflict',
  'attribute_conflict',
  'temporal_consistency',
  'duplicate_record',
  'similarity_match',
  'relationship_conflict',
  'custom',
] as const;
export type ContradictionRuleCategory = (typeof CONTRADICTION_RULE_CATEGORIES)[number];

export const CUSTOM_RULE_KINDS = [
  'entity_attribute_conflict',
  'entity_missing_attribute',
  'event_date_window_conflict',
  'keyword_cooccurrence_conflict',
] as const;
export type CustomRuleKind = (typeof CUSTOM_RULE_KINDS)[number];

// ─── Domain Models ───────────────────────────────────────────────────────────

export interface UserPublic {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionPayload {
  user: UserPublic;
  csrfToken: string;
  expiresAt: string;
}

export interface TagRecord {
  id: string;
  name: string;
  color: string;
}

export interface InvestigationCounts {
  evidenceCount: number;
  entityCount: number;
  eventCount: number;
  noteCount: number;
  unresolvedInconsistencyCount: number;
  hypothesisCount: number;
}

export interface InvestigationSummary extends InvestigationCounts {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  objectives: string;
  category: InvestigationCategory;
  status: InvestigationStatus;
  priority: InvestigationPriority;
  progress: number;
  isDemo: boolean;
  tags: TagRecord[];
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvestigationNoteRecord {
  id: string;
  investigationId: string;
  authorId: string;
  authorName: string;
  title: string;
  content: string;
  epistemicLabel: EpistemicLabel;
  createdAt: string;
  updatedAt: string;
}

export interface InvestigationDetail extends InvestigationSummary {
  notes: InvestigationNoteRecord[];
  recentActivity: AuditEventRecord[];
}

export interface AuditEventRecord {
  id: string;
  investigationId: string | null;
  investigationTitle: string | null;
  actorId: string | null;
  actorName: string | null;
  actionType: AuditActionType;
  targetType: AuditTargetType;
  targetId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CommandCenterSummary {
  metrics: {
    activeInvestigations: number;
    totalInvestigations: number;
    archivedInvestigations: number;
    totalEvidence: number;
    totalEntities: number;
    totalEvents: number;
    unresolvedInconsistencies: number;
    pendingReviews: number;
  };
  activeInvestigations: InvestigationSummary[];
  recentInvestigations: InvestigationSummary[];
  recentEvidence: Array<{
    id: string;
    investigationId: string;
    investigationTitle: string;
    title: string;
    evidenceType: EvidenceType;
    originalFilename: string | null;
    fileSize: number | null;
    processingStatus: EvidenceProcessingStatus;
    importedAt: string;
  }>;
  recentActivity: AuditEventRecord[];
  systemStatus: {
    databaseDriver: 'postgres' | 'pglite';
    uptimeSeconds: number;
  };
}

export interface SearchHighlightSegment {
  text: string;
  matched: boolean;
}

export interface RankedSearchHit {
  id: string;
  recordType: SearchRecordType;
  investigationId: string;
  investigationTitle: string;
  title: string;
  subtitle: string;
  entityType?: EntityType;
  evidenceType?: EvidenceType;
  eventCategory?: EventCategory;
  epistemicLabel?: EpistemicLabel;
  score: number;
  matchKind: 'exact' | 'phrase' | 'fuzzy';
  matchedTerms: string[];
  matchedFields: string[];
  excerpt: string;
  highlights: SearchHighlightSegment[];
  timestamp: string;
}

export interface GlobalSearchResponse {
  query: string;
  normalizedQuery: string;
  fuzzyEnabled: boolean;
  stats: {
    totalHits: number;
    indexedDocuments: number;
    queryTimeMs: number;
    fuzzyHitCount: number;
    phraseMatchCount: number;
  };
  suggestions: string[];
  rankedResults: RankedSearchHit[];
  investigations: InvestigationSummary[];
  evidence: Array<{
    id: string;
    investigationId: string;
    investigationTitle: string;
    title: string;
    evidenceType: EvidenceType;
    originalFilename: string | null;
    excerpt: string;
    score?: number;
    matchKind?: 'exact' | 'phrase' | 'fuzzy';
    highlights?: SearchHighlightSegment[];
    importedAt: string;
  }>;
  entities: Array<{
    id: string;
    investigationId: string;
    investigationTitle: string;
    entityType: EntityType;
    name: string;
    aliases: string[];
    excerpt: string;
    score?: number;
    matchKind?: 'exact' | 'phrase' | 'fuzzy';
    highlights?: SearchHighlightSegment[];
    updatedAt: string;
  }>;
  events: Array<{
    id: string;
    investigationId: string;
    investigationTitle: string;
    title: string;
    category: EventCategory;
    startTimestamp: string | null;
    rawDateText: string | null;
    location: string | null;
    excerpt: string;
    score?: number;
    matchKind?: 'exact' | 'phrase' | 'fuzzy';
    highlights?: SearchHighlightSegment[];
    updatedAt: string;
  }>;
  relationships: Array<{
    id: string;
    investigationId: string;
    investigationTitle: string;
    relationshipType: RelationshipType;
    sourceEntityName: string;
    targetEntityName: string;
    excerpt: string;
    score?: number;
    matchKind?: 'exact' | 'phrase' | 'fuzzy';
    highlights?: SearchHighlightSegment[];
    updatedAt: string;
  }>;
  hypotheses: Array<{
    id: string;
    investigationId: string;
    investigationTitle: string;
    title: string;
    status: HypothesisStatus;
    epistemicCategory: EpistemicLabel;
    excerpt: string;
    score?: number;
    matchKind?: 'exact' | 'phrase' | 'fuzzy';
    highlights?: SearchHighlightSegment[];
    updatedAt: string;
  }>;
  notes: Array<{
    id: string;
    investigationId: string;
    investigationTitle: string;
    title: string;
    excerpt: string;
    epistemicLabel: EpistemicLabel;
    score?: number;
    matchKind?: 'exact' | 'phrase' | 'fuzzy';
    highlights?: SearchHighlightSegment[];
    updatedAt: string;
  }>;
  auditEvents: AuditEventRecord[];
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

// ─── Phase 2: Evidence Management Models ─────────────────────────────────────

export interface EvidenceVersionRecord {
  id: string;
  evidenceId: string;
  versionNumber: number;
  sha256Hash: string | null;
  fileSize: number | null;
  mimeType: string | null;
  changeReason: string;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface ExtractedContentRecord {
  id: string;
  evidenceId: string;
  processorName: string;
  contentType: string;
  extractedText: string | null;
  metadata: Record<string, unknown>;
  status: 'completed' | 'failed' | 'skipped';
  errorMessage: string | null;
  extractedAt: string;
}

export interface LinkedEntityRef {
  id: string;
  entityType: EntityType;
  name: string;
  description: string;
}

export interface LinkedEventRef {
  id: string;
  title: string;
  category: string;
  startTimestamp: string | null;
  rawDateText: string | null;
}

export interface DuplicateHashRef {
  id: string;
  title: string;
  originalFilename: string | null;
  importedAt: string;
}

export interface EvidenceSummary {
  id: string;
  investigationId: string;
  investigationTitle: string;
  createdBy: string | null;
  createdByName: string | null;
  evidenceType: EvidenceType;
  title: string;
  description: string;
  source: string;
  originalFilename: string | null;
  hasFile: boolean;
  fileSize: number | null;
  mimeType: string | null;
  sha256Hash: string | null;
  notes: string;
  provenance: Record<string, unknown>;
  processingStatus: EvidenceProcessingStatus;
  processingError: string | null;
  tags: TagRecord[];
  relatedEntityCount: number;
  relatedEventCount: number;
  extractedCount: number;
  duplicateCount: number;
  importedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceDetail extends EvidenceSummary {
  versions: EvidenceVersionRecord[];
  extractedContents: ExtractedContentRecord[];
  relatedEntities: LinkedEntityRef[];
  relatedEvents: LinkedEventRef[];
  duplicateMatches: DuplicateHashRef[];
  auditHistory: AuditEventRecord[];
}

export interface EvidenceIntegrityCheckResult {
  evidenceId: string;
  hasFile: boolean;
  fileExists: boolean;
  expectedHash: string | null;
  actualHash: string | null;
  verified: boolean;
  checkedAt: string;
  note: string;
}

// ─── Phase 3: Entity & Relationship Graph Models ─────────────────────────────

export interface EntitySummary {
  id: string;
  investigationId: string;
  investigationTitle: string;
  entityType: EntityType;
  name: string;
  aliases: string[];
  description: string;
  attributes: Record<string, unknown>;
  confidence: ConfidenceLevel;
  sourceReliability: SourceReliabilityLevel;
  pinned: boolean;
  graphX: number | null;
  graphY: number | null;
  tags: TagRecord[];
  degree: number;
  linkedEvidenceCount: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupportingEvidenceRef {
  id: string;
  title: string;
  evidenceType: EvidenceType;
  originalFilename: string | null;
}

export interface RelationshipRecord {
  id: string;
  investigationId: string;
  sourceEntityId: string;
  sourceEntityName: string;
  sourceEntityType: EntityType;
  targetEntityId: string;
  targetEntityName: string;
  targetEntityType: EntityType;
  relationshipType: RelationshipType;
  description: string;
  directionality: RelationshipDirectionality;
  confidence: ConfidenceLevel;
  assessmentStatus: AssessmentStatus;
  provenance: Record<string, unknown>;
  notes: string;
  supportingEvidenceIds: string[];
  supportingEvidence: SupportingEvidenceRef[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EntityDetail extends EntitySummary {
  relationships: RelationshipRecord[];
  linkedEvidence: SupportingEvidenceRef[];
  auditHistory: AuditEventRecord[];
}

export interface InvestigationGraphPayload {
  investigationId: string;
  investigationTitle: string;
  nodes: EntitySummary[];
  edges: RelationshipRecord[];
  availableEvidence: SupportingEvidenceRef[];
}

// ─── Phase 4: Timeline Reconstruction Models ─────────────────────────────────

export interface TimelineEventRecord {
  id: string;
  investigationId: string;
  investigationTitle: string;
  title: string;
  description: string;
  category: EventCategory;
  startTimestamp: string | null;
  endTimestamp: string | null;
  rawDateText: string | null;
  timezone: string;
  timestampPrecision: TimestampPrecision;
  location: string | null;
  associatedEntityIds: string[];
  associatedEntities: LinkedEntityRef[];
  supportingEvidenceIds: string[];
  supportingEvidence: SupportingEvidenceRef[];
  sourceReliability: SourceReliabilityLevel;
  confidence: ConfidenceLevel;
  notes: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineEventDetail extends TimelineEventRecord {
  auditHistory: AuditEventRecord[];
}

export interface InvestigationTimelinePayload {
  investigationId: string;
  investigationTitle: string;
  events: TimelineEventRecord[];
  availableEntities: LinkedEntityRef[];
  availableEvidence: SupportingEvidenceRef[];
}

// ─── Phase 5: Contradiction Detection & Custom Rule Models ───────────────────

export interface AffectedRecordRef {
  recordType: 'entity' | 'event' | 'evidence' | 'relationship' | 'note';
  recordId: string;
  label: string;
  sublabel?: string;
}

export interface DifferingFieldComparison {
  field: string;
  recordALabel: string;
  valueA: string;
  recordBLabel: string;
  valueB: string;
}

export interface InconsistencyRecord {
  id: string;
  investigationId: string;
  investigationTitle: string;
  fingerprint: string;
  ruleId: string;
  ruleName: string;
  severity: InconsistencySeverity;
  status: InconsistencyStatus;
  summary: string;
  explanation: string;
  falsePositiveConsiderations: string;
  affectedRecords: AffectedRecordRef[];
  differingFields: DifferingFieldComparison[];
  supportingEvidenceIds: string[];
  supportingEvidence: SupportingEvidenceRef[];
  reviewNotes: string;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  detectedAt: string;
}

export interface CustomRuleConfig {
  entityType?: EntityType | 'all';
  matchAttribute?: string;
  compareAttribute?: string;
  requiredAttribute?: string;
  eventCategory?: EventCategory | 'all';
  minDate?: string;
  maxDate?: string;
  requireSupportingEvidence?: boolean;
  subjectKeyword?: string;
  termA?: string;
  termB?: string;
}

export interface CustomAnalysisRuleRecord {
  id: string;
  investigationId: string;
  createdBy: string | null;
  name: string;
  description: string;
  ruleKind: CustomRuleKind;
  severity: InconsistencySeverity;
  enabled: boolean;
  config: CustomRuleConfig;
  falsePositiveGuidance: string;
  createdAt: string;
  updatedAt: string;
}

export interface BuiltInRuleDescriptor {
  id: string;
  name: string;
  category: ContradictionRuleCategory;
  description: string;
  inputRequirements: string[];
  defaultSeverity: InconsistencySeverity;
  falsePositiveConsiderations: string;
}

export interface AnalysisRunResult {
  investigationId: string;
  executedAt: string;
  durationMs: number;
  rulesEvaluated: number;
  customRulesEvaluated: number;
  totalDetected: number;
  newlyCreated: number;
  preservedReviewed: number;
  staleUnresolvedRemoved: number;
  inconsistencies: InconsistencyRecord[];
}

export interface InvestigationAnalysisPayload {
  investigationId: string;
  investigationTitle: string;
  inconsistencies: InconsistencyRecord[];
  customRules: CustomAnalysisRuleRecord[];
  builtInRules: BuiltInRuleDescriptor[];
  availableEvidence: SupportingEvidenceRef[];
}

export interface SearchSuggestionResponse {
  prefix: string;
  suggestions: Array<{
    term: string;
    documentFrequency: number;
  }>;
}

// ─── Phase 6: Hypothesis Management Models ───────────────────────────────────

export interface HypothesisEvidenceLinkRecord {
  evidenceId: string;
  title: string;
  evidenceType: EvidenceType;
  originalFilename: string | null;
  stance: HypothesisEvidenceStance;
  notes: string;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface HypothesisRevisionRecord {
  version: number;
  timestamp: string;
  actorId: string | null;
  actorName: string;
  summary: string;
  changedFields: string[];
  snapshot: {
    title: string;
    status: HypothesisStatus;
    epistemicCategory: EpistemicLabel;
    assumptionsCount: number;
    unresolvedQuestionsCount: number;
    supportingEvidenceCount: number;
    contradictingEvidenceCount: number;
    investigatorAssessment: string;
  };
}

export interface HypothesisRecord {
  id: string;
  investigationId: string;
  investigationTitle: string;
  title: string;
  description: string;
  status: HypothesisStatus;
  epistemicCategory: EpistemicLabel;
  assumptions: string[];
  unresolvedQuestions: string[];
  relatedEntityIds: string[];
  relatedEntities: LinkedEntityRef[];
  relatedEventIds: string[];
  relatedEvents: LinkedEventRef[];
  evidenceLinks: HypothesisEvidenceLinkRecord[];
  investigatorAssessment: string;
  revisionHistory: HypothesisRevisionRecord[];
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HypothesisDetail extends HypothesisRecord {
  auditHistory: AuditEventRecord[];
}

export interface InvestigationHypothesesPayload {
  investigationId: string;
  investigationTitle: string;
  hypotheses: HypothesisRecord[];
  availableEvidence: SupportingEvidenceRef[];
  availableEntities: LinkedEntityRef[];
  availableEvents: LinkedEventRef[];
}

// ─── Phase 7: Reports, Backup/Restore & Demo Models ──────────────────────────

export interface ReportSectionSelection {
  includeEvidenceInventory: boolean;
  includeEntities: boolean;
  includeRelationships: boolean;
  includeTimeline: boolean;
  includeInconsistencies: boolean;
  includeHypotheses: boolean;
  includeAnalystNotes: boolean;
  includeAuditSummary: boolean;
}

export interface ReportEvidenceReference {
  refCode: string;
  id: string;
  title: string;
  evidenceType: EvidenceType;
  source: string;
  originalFilename: string | null;
  fileSize: number | null;
  mimeType: string | null;
  sha256Hash: string | null;
  processingStatus: EvidenceProcessingStatus;
  importedAt: string;
  description: string;
  extractedExcerpt: string;
}

export interface ReportEntityEntry {
  id: string;
  name: string;
  entityType: EntityType;
  aliases: string[];
  description: string;
  attributes: Record<string, unknown>;
  confidence: ConfidenceLevel;
  sourceReliability: SourceReliabilityLevel;
  degreeCentrality: number;
  betweennessCentrality: number;
  supportingEvidenceRefs: string[];
}

export interface ReportRelationshipEntry {
  id: string;
  sourceEntityName: string;
  targetEntityName: string;
  relationshipType: RelationshipType;
  directionality: RelationshipDirectionality;
  assessmentStatus: AssessmentStatus;
  confidence: ConfidenceLevel;
  description: string;
  supportingEvidenceRefs: string[];
}

export interface ReportTimelineEntry {
  id: string;
  title: string;
  category: EventCategory;
  orderingStatus: 'established' | 'estimated' | 'unanchored';
  displayTimestamp: string;
  timezone: string;
  timestampPrecision: TimestampPrecision;
  location: string | null;
  description: string;
  associatedEntityNames: string[];
  supportingEvidenceRefs: string[];
  sourceReliability: SourceReliabilityLevel;
  confidence: ConfidenceLevel;
}

export interface ReportInconsistencyEntry {
  id: string;
  ruleId: string;
  ruleName: string;
  severity: InconsistencySeverity;
  status: InconsistencyStatus;
  summary: string;
  explanation: string;
  falsePositiveConsiderations: string;
  differingFields: DifferingFieldComparison[];
  supportingEvidenceRefs: string[];
  reviewNotes: string;
  reviewedByName: string | null;
  reviewedAt: string | null;
}

export interface ReportHypothesisEntry {
  id: string;
  title: string;
  status: HypothesisStatus;
  epistemicCategory: EpistemicLabel;
  description: string;
  balanceLabel: string;
  assumptions: string[];
  unresolvedQuestions: string[];
  investigatorAssessment: string;
  supportingEvidence: Array<{ refCode: string; title: string; notes: string }>;
  contradictingEvidence: Array<{ refCode: string; title: string; notes: string }>;
  contextualEvidence: Array<{ refCode: string; title: string; notes: string }>;
  revisionCount: number;
}

export interface InvestigationReportDocument {
  schemaVersion: '1.0.0';
  reportId: string;
  generatedAt: string;
  generatedBy: {
    id: string;
    displayName: string;
    email: string;
  };
  epistemicClassificationNotice: string;
  fictionalDemoNotice: string | null;
  summary: {
    investigationId: string;
    title: string;
    category: InvestigationCategory;
    status: InvestigationStatus;
    priority: InvestigationPriority;
    progress: number;
    isDemo: boolean;
    ownerName: string;
    tags: string[];
    createdAt: string;
    updatedAt: string;
    counts: {
      evidence: number;
      entities: number;
      relationships: number;
      events: number;
      inconsistencies: number;
      unresolvedInconsistencies: number;
      hypotheses: number;
      notes: number;
      auditEvents: number;
    };
  };
  scopeAndObjectives: {
    description: string;
    objectives: string;
  };
  sourcedRecords: {
    evidenceInventory: ReportEvidenceReference[];
    entities: ReportEntityEntry[];
    relationships: ReportRelationshipEntry[];
    timeline: {
      anchoredCount: number;
      unanchoredCount: number;
      establishedOrderCount: number;
      estimatedOrderCount: number;
      anomalySummaries: string[];
      gapSummaries: string[];
      events: ReportTimelineEntry[];
    };
  };
  analyticalFindings: {
    graphSummary: {
      nodeCount: number;
      edgeCount: number;
      connectedComponents: number;
      cycleCount: number;
      topCentralEntities: Array<{ name: string; degree: number; betweenness: number }>;
      epistemicNote: string;
    };
    inconsistencies: ReportInconsistencyEntry[];
  };
  analystInterpretations: {
    hypotheses: ReportHypothesisEntry[];
    competingMatrixSummary: {
      comparedHypothesesCount: number;
      mappedEvidenceCount: number;
      diagnosticEvidenceCount: number;
      sharedConsistentCount: number;
      epistemicNotice: string;
    };
    notesByEpistemicLabel: Record<
      EpistemicLabel,
      Array<{
        id: string;
        title: string;
        content: string;
        authorName: string;
        updatedAt: string;
      }>
    >;
  };
  unresolvedQuestions: Array<{
    source: 'hypothesis' | 'inconsistency' | 'timeline';
    sourceTitle: string;
    question: string;
  }>;
  auditSummary: {
    totalEvents: number;
    recentActions: Array<{
      actionType: AuditActionType;
      targetType: AuditTargetType;
      actorName: string | null;
      createdAt: string;
    }>;
  };
  methodologyAndLimitations: string[];
}

export interface InvestigationBackupArchive {
  format: 'obscura.investigation.backup';
  version: 1;
  exportedAt: string;
  checksumSha256: string;
  payload: {
    investigation: {
      title: string;
      description: string;
      objectives: string;
      category: InvestigationCategory;
      status: InvestigationStatus;
      priority: InvestigationPriority;
      progress: number;
      isDemo: boolean;
      tags: string[];
    };
    notes: Array<{
      title: string;
      content: string;
      epistemicLabel: EpistemicLabel;
    }>;
    evidence: Array<{
      legacyId: string;
      evidenceType: EvidenceType;
      title: string;
      description: string;
      source: string;
      originalFilename: string | null;
      fileSize: number | null;
      mimeType: string | null;
      sha256Hash: string | null;
      notes: string;
      provenance: Record<string, unknown>;
      processingStatus: EvidenceProcessingStatus;
      tags: string[];
      extractedContents: Array<{
        processorName: string;
        contentType: string;
        extractedText: string | null;
        metadata: Record<string, unknown>;
        status: string;
      }>;
    }>;
    entities: Array<{
      legacyId: string;
      entityType: EntityType;
      name: string;
      aliases: string[];
      description: string;
      attributes: Record<string, unknown>;
      confidence: ConfidenceLevel;
      sourceReliability: SourceReliabilityLevel;
      pinned: boolean;
      graphX: number | null;
      graphY: number | null;
      tags: string[];
      linkedEvidenceLegacyIds: string[];
    }>;
    relationships: Array<{
      sourceEntityLegacyId: string;
      targetEntityLegacyId: string;
      relationshipType: RelationshipType;
      description: string;
      directionality: RelationshipDirectionality;
      confidence: ConfidenceLevel;
      assessmentStatus: AssessmentStatus;
      provenance: Record<string, unknown>;
      notes: string;
      supportingEvidenceLegacyIds: string[];
    }>;
    events: Array<{
      legacyId: string;
      title: string;
      description: string;
      category: EventCategory;
      startTimestamp: string | null;
      endTimestamp: string | null;
      rawDateText: string | null;
      timezone: string;
      timestampPrecision: TimestampPrecision;
      location: string | null;
      associatedEntityLegacyIds: string[];
      supportingEvidenceLegacyIds: string[];
      sourceReliability: SourceReliabilityLevel;
      confidence: ConfidenceLevel;
      notes: string;
    }>;
    customRules: Array<{
      name: string;
      description: string;
      ruleKind: CustomRuleKind;
      severity: InconsistencySeverity;
      enabled: boolean;
      config: CustomRuleConfig;
      falsePositiveGuidance: string;
    }>;
    hypotheses: Array<{
      title: string;
      description: string;
      status: HypothesisStatus;
      epistemicCategory: EpistemicLabel;
      assumptions: string[];
      unresolvedQuestions: string[];
      relatedEntityLegacyIds: string[];
      relatedEventLegacyIds: string[];
      investigatorAssessment: string;
      evidenceLinks: Array<{
        evidenceLegacyId: string;
        stance: HypothesisEvidenceStance;
        notes: string;
      }>;
    }>;
    /** Decisions about conflicts. The conflicts themselves are found again after restoring. */
    reviews: Array<{
      rule: string;
      records: Array<{ recordType: string; label: string }>;
      status: InconsistencyStatus;
      reviewNotes: string;
      evidenceLegacyIds: string[];
      reviewedAt: string | null;
    }>;
  };
}

export interface DemoSeedResult {
  investigationId: string;
  title: string;
  alreadyExisted: boolean;
  counts: {
    evidence: number;
    entities: number;
    relationships: number;
    events: number;
    hypotheses: number;
    inconsistencies: number;
    notes: number;
  };
}



