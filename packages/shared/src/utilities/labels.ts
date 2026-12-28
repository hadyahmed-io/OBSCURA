import type {
  AssessmentStatus,
  AuditActionType,
  ConfidenceLevel,
  EntityType,
  EpistemicLabel,
  HypothesisEvidenceStance,
  HypothesisStatus,
  InconsistencySeverity,
  InconsistencyStatus,
  InvestigationPriority,
  InvestigationStatus,
  RelationshipType,
  SourceReliabilityLevel,
  TimestampPrecision,
} from '../types/domain.js';

/** Stored values in the words a person reads, on screen, in print and in the PDF. */

export const STATUS_LABELS: Record<InvestigationStatus, string> = {
  draft: 'Draft',
  active: 'Open',
  on_hold: 'On hold',
  completed: 'Finished',
  archived: 'Archived',
};

export const PRIORITY_LABELS: Record<InvestigationPriority, string> = {
  low: 'Low priority',
  medium: 'Normal priority',
  high: 'High priority',
  critical: 'Urgent',
};

export const SEVERITY_LABELS: Record<InconsistencySeverity, string> = {
  low: 'Minor',
  medium: 'Worth checking',
  high: 'Serious',
  critical: 'Critical',
};

/** What happened, as a person would say it. */
export const ACTION_LABELS: Record<AuditActionType, string> = {
  'auth.registered': 'Account created',
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.password_changed': 'Password changed',
  'auth.login_failed': 'Sign-in failed',
  'auth.session_revoked': 'Device signed out',
  'investigation.created': 'Case created',
  'investigation.updated': 'Case details changed',
  'investigation.archived': 'Case archived',
  'investigation.reopened': 'Case reopened',
  'investigation.duplicated': 'Case copied',
  'investigation.deleted': 'Case deleted',
  'note.created': 'Note added',
  'note.updated': 'Note changed',
  'note.deleted': 'Note deleted',
  'evidence.imported': 'Evidence added',
  'evidence.updated': 'Evidence details changed',
  'evidence.deleted': 'Evidence deleted',
  'evidence.verified': 'Evidence file checked',
  'evidence.reprocessed': 'Evidence read again',
  'evidence.linked': 'Evidence linked',
  'evidence.unlinked': 'Evidence link removed',
  'entity.created': 'Person or thing added',
  'entity.updated': 'Person or thing changed',
  'entity.deleted': 'Person or thing deleted',
  'relationship.created': 'Connection added',
  'relationship.updated': 'Connection changed',
  'relationship.deleted': 'Connection deleted',
  'graph.layout_saved': 'Map layout saved',
  'event.created': 'Event added',
  'event.updated': 'Event changed',
  'event.deleted': 'Event deleted',
  'hypothesis.created': 'Theory added',
  'hypothesis.updated': 'Theory changed',
  'hypothesis.deleted': 'Theory deleted',
  'hypothesis.evidence_linked': 'Evidence weighed against a theory',
  'hypothesis.evidence_updated': 'Evidence reweighed',
  'hypothesis.evidence_unlinked': 'Evidence taken off a theory',
  'analysis.executed': 'Checked for conflicts',
  'inconsistency.reviewed': 'Conflict reviewed',
  'rule.created': 'Rule added',
  'rule.updated': 'Rule changed',
  'rule.deleted': 'Rule deleted',
  'report.generated': 'Report downloaded',
  'investigation.backed_up': 'Backup downloaded',
  'investigation.restored': 'Backup restored',
  'demo.seeded': 'Example case opened',
  'demo.reset': 'Example case started over',
};

export const CONFIDENCE_LABELS: Record<ConfidenceLevel, string> = {
  unassessed: 'Not judged yet',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export const RELIABILITY_LABELS: Record<SourceReliabilityLevel, string> = {
  unassessed: 'Not judged yet',
  unreliable: 'Unreliable',
  doubtful: 'Doubtful',
  fairly_reliable: 'Fairly reliable',
  usually_reliable: 'Usually reliable',
  reliable: 'Reliable',
};

export const ASSESSMENT_LABELS: Record<AssessmentStatus, string> = {
  unverified: 'Not checked',
  corroborated: 'Backed by another source',
  disputed: 'Disputed',
  confirmed: 'Confirmed',
};

/** Reads as a sentence between two names: "Henrik worked for Valen Maritime". */
export const RELATION_LABELS: Record<RelationshipType, string> = {
  KNOWN_ASSOCIATE: 'knows',
  WORKED_FOR: 'worked for',
  LOCATED_AT: 'located at',
  PARTICIPATED_IN: 'took part in',
  SENT_TO: 'sent to',
  RECEIVED_FROM: 'received from',
  MENTIONED_IN: 'mentioned in',
  OWNED_BY: 'owned by',
  CONNECTED_TO: 'connected to',
  OCCURRED_BEFORE: 'happened before',
  SUPPORTS: 'supports',
  CONTRADICTS: 'contradicts',
  POSSIBLY_RELATED_TO: 'may be related to',
};

export const THEORY_STATUS_LABELS: Record<HypothesisStatus, string> = {
  proposed: 'New',
  under_review: 'Being checked',
  supported: 'Backed by evidence',
  challenged: 'In doubt',
  archived: 'Set aside',
};

export const STANCE_LABELS: Record<HypothesisEvidenceStance, string> = {
  supports: 'For',
  contradicts: 'Against',
  contextual: 'Background',
};

export const PRECISION_LABELS: Record<TimestampPrecision, string> = {
  exact: 'To the second',
  minute: 'To the minute',
  hour: 'To the hour',
  day: 'The day only',
  month: 'The month only',
  year: 'The year only',
  approximate: 'About then',
  unknown: 'Not known',
};

export const DECISION_LABELS: Record<InconsistencyStatus, string> = {
  unresolved: 'Not settled',
  confirmed: 'Real conflict',
  dismissed: 'No conflict',
};

export const ENTITY_LABELS: Record<EntityType, string> = {
  person: 'Person',
  organization: 'Organisation',
  location: 'Place',
  event: 'Event',
  document: 'Document',
  evidence_item: 'Physical item',
  communication: 'Message',
  account: 'Account',
  vehicle: 'Vehicle or vessel',
  device: 'Device',
  claim: 'Claim',
  hypothesis: 'Theory',
};

/** How a statement is known: seen, said by a source, or worked out by a person. */
export const STATEMENT_LABELS: Record<EpistemicLabel, string> = {
  verified: 'Documented fact',
  source_reported: 'Reported by a source',
  observation: 'Observation',
  assumption: 'Assumption',
  inference: 'Inference',
  hypothesis: 'Theory',
};
