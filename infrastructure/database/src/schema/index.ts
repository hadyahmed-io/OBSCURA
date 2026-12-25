import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// ─── Users & Sessions ────────────────────────────────────────────────────────

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull().default('investigator'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('users_email_unique_idx').on(t.email)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    csrfToken: text('csrf_token').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_unique_idx').on(t.tokenHash),
    index('sessions_user_expires_idx').on(t.userId, t.expiresAt),
  ],
);

// ─── Investigations & Notes ──────────────────────────────────────────────────

export const investigations = pgTable(
  'investigations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    objectives: text('objectives').notNull().default(''),
    category: text('category').notNull().default('general'),
    status: text('status').notNull().default('active'),
    priority: text('priority').notNull().default('medium'),
    progress: integer('progress').notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('investigations_owner_status_updated_idx').on(t.ownerId, t.status, t.updatedAt),
    index('investigations_demo_idx').on(t.isDemo),
  ],
);

export const investigationNotes = pgTable(
  'investigation_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => investigations.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    content: text('content').notNull(),
    epistemicLabel: text('epistemic_label').notNull().default('observation'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('investigation_notes_inv_updated_idx').on(t.investigationId, t.updatedAt)],
);

// ─── Evidence, Versions & Extracted Content ──────────────────────────────────

export const evidence = pgTable(
  'evidence',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => investigations.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    evidenceType: text('evidence_type').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    source: text('source').notNull().default(''),
    originalFilename: text('original_filename'),
    storageKey: text('storage_key'),
    fileSize: bigint('file_size', { mode: 'number' }),
    mimeType: text('mime_type'),
    sha256Hash: text('sha256_hash'),
    notes: text('notes').notNull().default(''),
    provenance: jsonb('provenance').$type<Record<string, unknown>>().notNull().default({}),
    processingStatus: text('processing_status').notNull().default('pending'),
    processingError: text('processing_error'),
    importedAt: timestamp('imported_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('evidence_inv_imported_idx').on(t.investigationId, t.importedAt),
    index('evidence_sha256_idx').on(t.sha256Hash),
  ],
);

export const evidenceVersions = pgTable(
  'evidence_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    evidenceId: uuid('evidence_id')
      .notNull()
      .references(() => evidence.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    sha256Hash: text('sha256_hash'),
    storageKey: text('storage_key'),
    fileSize: bigint('file_size', { mode: 'number' }),
    mimeType: text('mime_type'),
    changeReason: text('change_reason').notNull().default('Initial import'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('evidence_versions_unique_idx').on(t.evidenceId, t.versionNumber)],
);

export const extractedContents = pgTable(
  'extracted_contents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    evidenceId: uuid('evidence_id')
      .notNull()
      .references(() => evidence.id, { onDelete: 'cascade' }),
    processorName: text('processor_name').notNull(),
    contentType: text('content_type').notNull(),
    extractedText: text('extracted_text'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('completed'),
    errorMessage: text('error_message'),
    extractedAt: timestamp('extracted_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('extracted_contents_evidence_proc_idx').on(t.evidenceId, t.processorName)],
);

// ─── Entities & Relationships ────────────────────────────────────────────────

export const entities = pgTable(
  'entities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => investigations.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').notNull(),
    name: text('name').notNull(),
    aliases: jsonb('aliases').$type<string[]>().notNull().default([]),
    description: text('description').notNull().default(''),
    attributes: jsonb('attributes').$type<Record<string, unknown>>().notNull().default({}),
    confidence: text('confidence').notNull().default('unassessed'),
    sourceReliability: text('source_reliability').notNull().default('unassessed'),
    pinned: boolean('pinned').notNull().default(false),
    graphX: doublePrecision('graph_x'),
    graphY: doublePrecision('graph_y'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('entities_inv_type_idx').on(t.investigationId, t.entityType),
    index('entities_inv_name_idx').on(t.investigationId, t.name),
  ],
);

export const relationships = pgTable(
  'relationships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => investigations.id, { onDelete: 'cascade' }),
    sourceEntityId: uuid('source_entity_id')
      .notNull()
      .references(() => entities.id, { onDelete: 'cascade' }),
    targetEntityId: uuid('target_entity_id')
      .notNull()
      .references(() => entities.id, { onDelete: 'cascade' }),
    relationshipType: text('relationship_type').notNull(),
    description: text('description').notNull().default(''),
    directionality: text('directionality').notNull().default('directed'),
    confidence: text('confidence').notNull().default('unassessed'),
    assessmentStatus: text('assessment_status').notNull().default('unverified'),
    provenance: jsonb('provenance').$type<Record<string, unknown>>().notNull().default({}),
    notes: text('notes').notNull().default(''),
    supportingEvidenceIds: jsonb('supporting_evidence_ids').$type<string[]>().notNull().default([]),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('relationships_inv_type_idx').on(t.investigationId, t.relationshipType),
    index('relationships_source_idx').on(t.sourceEntityId),
    index('relationships_target_idx').on(t.targetEntityId),
  ],
);

// ─── Timeline Events ─────────────────────────────────────────────────────────

export const events = pgTable(
  'events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => investigations.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    category: text('category').notNull().default('general'),
    startTimestamp: timestamp('start_timestamp', { withTimezone: true }),
    endTimestamp: timestamp('end_timestamp', { withTimezone: true }),
    rawDateText: text('raw_date_text'),
    timezone: text('timezone').notNull().default('UTC'),
    timestampPrecision: text('timestamp_precision').notNull().default('exact'),
    location: text('location'),
    associatedEntityIds: jsonb('associated_entity_ids').$type<string[]>().notNull().default([]),
    supportingEvidenceIds: jsonb('supporting_evidence_ids').$type<string[]>().notNull().default([]),
    sourceReliability: text('source_reliability').notNull().default('unassessed'),
    confidence: text('confidence').notNull().default('unassessed'),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('events_inv_start_idx').on(t.investigationId, t.startTimestamp)],
);

// ─── Hypotheses & Inconsistencies ────────────────────────────────────────────

export const hypotheses = pgTable(
  'hypotheses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => investigations.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    status: text('status').notNull().default('proposed'),
    epistemicCategory: text('epistemic_category').notNull().default('hypothesis'),
    assumptions: jsonb('assumptions').$type<string[]>().notNull().default([]),
    unresolvedQuestions: jsonb('unresolved_questions').$type<string[]>().notNull().default([]),
    relatedEntityIds: jsonb('related_entity_ids').$type<string[]>().notNull().default([]),
    relatedEventIds: jsonb('related_event_ids').$type<string[]>().notNull().default([]),
    investigatorAssessment: text('investigator_assessment').notNull().default(''),
    revisionHistory: jsonb('revision_history')
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('hypotheses_inv_status_idx').on(t.investigationId, t.status)],
);

export const hypothesisEvidence = pgTable(
  'hypothesis_evidence',
  {
    hypothesisId: uuid('hypothesis_id')
      .notNull()
      .references(() => hypotheses.id, { onDelete: 'cascade' }),
    evidenceId: uuid('evidence_id')
      .notNull()
      .references(() => evidence.id, { onDelete: 'restrict' }),
    stance: text('stance').notNull().default('supports'),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.hypothesisId, t.evidenceId] })],
);

export const inconsistencies = pgTable(
  'inconsistencies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => investigations.id, { onDelete: 'cascade' }),
    fingerprint: text('fingerprint').notNull().default(''),
    ruleId: text('rule_id').notNull(),
    ruleName: text('rule_name').notNull(),
    severity: text('severity').notNull().default('medium'),
    status: text('status').notNull().default('unresolved'),
    summary: text('summary').notNull(),
    explanation: text('explanation').notNull(),
    falsePositiveConsiderations: text('false_positive_considerations').notNull().default(''),
    affectedRecords: jsonb('affected_records').$type<Array<Record<string, unknown>>>().notNull().default([]),
    differingFields: jsonb('differing_fields').$type<Array<Record<string, unknown>>>().notNull().default([]),
    supportingEvidenceIds: jsonb('supporting_evidence_ids').$type<string[]>().notNull().default([]),
    reviewNotes: text('review_notes').notNull().default(''),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    detectedAt: timestamp('detected_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('inconsistencies_inv_status_sev_idx').on(t.investigationId, t.status, t.severity),
    index('inconsistencies_inv_fingerprint_idx').on(t.investigationId, t.fingerprint),
  ],
);

export const analysisRules = pgTable(
  'analysis_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => investigations.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    description: text('description').notNull(),
    ruleKind: text('rule_kind').notNull(),
    severity: text('severity').notNull().default('medium'),
    enabled: boolean('enabled').notNull().default(true),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    falsePositiveGuidance: text('false_positive_guidance').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('analysis_rules_inv_enabled_idx').on(t.investigationId, t.enabled)],
);

// ─── Audit Trail (Append-Only) ───────────────────────────────────────────────

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    investigationId: uuid('investigation_id').references(() => investigations.id, {
      onDelete: 'set null',
    }),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actionType: text('action_type').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    beforeState: jsonb('before_state').$type<Record<string, unknown> | null>(),
    afterState: jsonb('after_state').$type<Record<string, unknown> | null>(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('audit_events_inv_created_idx').on(t.investigationId, t.createdAt),
    index('audit_events_actor_created_idx').on(t.actorId, t.createdAt),
    index('audit_events_action_idx').on(t.actionType),
  ],
);

// ─── Tags & Relational Join Tables ───────────────────────────────────────────

export const tags = pgTable(
  'tags',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    investigationId: uuid('investigation_id').references(() => investigations.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    color: text('color').notNull().default('#5B8DEF'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('tags_owner_norm_idx').on(t.ownerId, t.normalizedName),
    index('tags_inv_norm_idx').on(t.investigationId, t.normalizedName),
  ],
);

export const investigationTags = pgTable(
  'investigation_tags',
  {
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => investigations.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.investigationId, t.tagId] })],
);

export const evidenceTags = pgTable(
  'evidence_tags',
  {
    evidenceId: uuid('evidence_id')
      .notNull()
      .references(() => evidence.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.evidenceId, t.tagId] })],
);

export const entityTags = pgTable(
  'entity_tags',
  {
    entityId: uuid('entity_id')
      .notNull()
      .references(() => entities.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.entityId, t.tagId] })],
);

export const evidenceEntities = pgTable(
  'evidence_entities',
  {
    evidenceId: uuid('evidence_id')
      .notNull()
      .references(() => evidence.id, { onDelete: 'cascade' }),
    entityId: uuid('entity_id')
      .notNull()
      .references(() => entities.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.evidenceId, t.entityId] })],
);

export const evidenceEvents = pgTable(
  'evidence_events',
  {
    evidenceId: uuid('evidence_id')
      .notNull()
      .references(() => evidence.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.evidenceId, t.eventId] })],
);

export const schema = {
  users,
  sessions,
  investigations,
  investigationNotes,
  evidence,
  evidenceVersions,
  extractedContents,
  entities,
  relationships,
  events,
  hypotheses,
  hypothesisEvidence,
  inconsistencies,
  analysisRules,
  auditEvents,
  tags,
  investigationTags,
  evidenceTags,
  entityTags,
  evidenceEntities,
  evidenceEvents,
};

export type ObscuraSchema = typeof schema;
