import { z } from 'zod';
import {
  ASSESSMENT_STATUSES,
  AUDIT_ACTION_TYPES,
  CONFIDENCE_LEVELS,
  CUSTOM_RULE_KINDS,
  ENTITY_TYPES,
  EPISTEMIC_LABELS,
  EVENT_CATEGORIES,
  EVIDENCE_PROCESSING_STATUSES,
  EVIDENCE_TYPES,
  HYPOTHESIS_EVIDENCE_STANCES,
  HYPOTHESIS_STATUSES,
  INCONSISTENCY_SEVERITIES,
  INCONSISTENCY_STATUSES,
  INVESTIGATION_CATEGORIES,
  INVESTIGATION_PRIORITIES,
  INVESTIGATION_STATUSES,
  RELATIONSHIP_DIRECTIONALITIES,
  RELATIONSHIP_TYPES,
  SEARCH_RECORD_TYPES,
  SOURCE_RELIABILITY_LEVELS,
  TIMESTAMP_PRECISIONS,
} from '../types/domain.js';

const TAG_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9 _:-]{0,39}$/;

export const uuidSchema = z.guid('This link is not valid.');

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
  displayName: z
    .string()
    .trim()
    .min(2, 'Your name must be at least 2 characters.')
    .max(80, 'Your name must be 80 characters or fewer.'),
  password: z
    .string()
    .min(10, 'The password must be at least 10 characters.')
    .max(128, 'The password must be 128 characters or fewer.'),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.').max(128),
  newPassword: z
    .string()
    .min(10, 'The new password must be at least 10 characters.')
    .max(128, 'The new password must be 128 characters or fewer.'),
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const tagInputSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(TAG_REGEX, 'A tag starts with a letter or number, and can contain letters, numbers, spaces, _, - and :.');

export const createInvestigationSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'The title must be at least 3 characters.')
    .max(160, 'The title must be 160 characters or fewer.'),
  description: z.string().trim().max(5000).default(''),
  objectives: z.string().trim().max(5000).default(''),
  category: z.enum(INVESTIGATION_CATEGORIES).default('general'),
  status: z.enum(['draft', 'active', 'on_hold', 'completed']).default('active'),
  priority: z.enum(INVESTIGATION_PRIORITIES).default('medium'),
  progress: z.number().int().min(0).max(100).default(0),
  tags: z.array(tagInputSchema).max(20).default([]),
});
export type CreateInvestigationInput = z.infer<typeof createInvestigationSchema>;

export const updateInvestigationSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().max(5000).optional(),
    objectives: z.string().trim().max(5000).optional(),
    category: z.enum(INVESTIGATION_CATEGORIES).optional(),
    status: z.enum(INVESTIGATION_STATUSES).optional(),
    priority: z.enum(INVESTIGATION_PRIORITIES).optional(),
    progress: z.number().int().min(0).max(100).optional(),
    tags: z.array(tagInputSchema).max(20).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Nothing to change was sent.',
  });
export type UpdateInvestigationInput = z.infer<typeof updateInvestigationSchema>;

export const duplicateInvestigationSchema = z.object({
  title: z.string().trim().min(3).max(160).optional(),
  includeNotes: z.boolean().default(true),
});
export type DuplicateInvestigationInput = z.infer<typeof duplicateInvestigationSchema>;

export const deleteInvestigationSchema = z.object({
  confirmTitle: z.string().trim().min(1, 'Type the title of the case to delete it.'),
});
export type DeleteInvestigationInput = z.infer<typeof deleteInvestigationSchema>;

export const listInvestigationsQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  status: z.enum([...INVESTIGATION_STATUSES, 'all', 'non_archived']).default('non_archived'),
  category: z.enum([...INVESTIGATION_CATEGORIES, 'all']).default('all'),
  priority: z.enum([...INVESTIGATION_PRIORITIES, 'all']).default('all'),
  tag: z.string().trim().max(40).optional(),
  sortBy: z.enum(['updatedAt', 'createdAt', 'title', 'priority', 'progress']).default('updatedAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListInvestigationsQuery = z.infer<typeof listInvestigationsQuerySchema>;

export const createNoteSchema = z.object({
  title: z.string().trim().min(1, 'Give the note a title.').max(160),
  content: z.string().trim().min(1, 'Write something in the note.').max(20000),
  epistemicLabel: z.enum(EPISTEMIC_LABELS).default('observation'),
});
export type CreateNoteInput = z.infer<typeof createNoteSchema>;

export const updateNoteSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    content: z.string().trim().min(1).max(20000).optional(),
    epistemicLabel: z.enum(EPISTEMIC_LABELS).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Nothing to change was sent.',
  });
export type UpdateNoteInput = z.infer<typeof updateNoteSchema>;

export const listAuditQuerySchema = z.object({
  investigationId: uuidSchema.optional(),
  actionType: z.enum(AUDIT_ACTION_TYPES).optional(),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});
export type ListAuditQuery = z.infer<typeof listAuditQuerySchema>;

export const globalSearchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Enter something to search for.').max(200),
  investigationId: uuidSchema.optional(),
  recordType: z.enum([...SEARCH_RECORD_TYPES, 'all']).default('all'),
  entityType: z.enum([...ENTITY_TYPES, 'all']).default('all'),
  fuzzy: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .default(true),
  limit: z.coerce.number().int().min(1).max(60).default(25),
});
export type GlobalSearchQuery = z.infer<typeof globalSearchQuerySchema>;

export const searchSuggestQuerySchema = z.object({
  prefix: z.string().trim().min(1).max(80),
  investigationId: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});
export type SearchSuggestQuery = z.infer<typeof searchSuggestQuerySchema>;

// ─── Phase 2: Evidence Validation Schemas ────────────────────────────────────

export const sha256HexSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-f]{64}$/, 'Must be a valid 64-character lowercase SHA-256 hex digest.');

export const provenanceSchema = z
  .object({
    collectedBy: z.string().trim().max(160).optional(),
    collectionMethod: z.string().trim().max(200).optional(),
    collectedAt: z.string().trim().max(80).optional(),
    sourceUrl: z.string().trim().max(2048).optional(),
    custodyNotes: z.string().trim().max(2000).optional(),
  })
  .passthrough();

export const createManualEvidenceSchema = z.object({
  evidenceType: z.enum(EVIDENCE_TYPES).default('manual_record'),
  title: z
    .string()
    .trim()
    .min(2, 'The title must be at least 2 characters.')
    .max(200, 'The title must be 200 characters or fewer.'),
  description: z.string().trim().max(5000).default(''),
  source: z.string().trim().max(500).default(''),
  contentText: z.string().max(200000).optional(),
  notes: z.string().trim().max(10000).default(''),
  tags: z.array(tagInputSchema).max(20).default([]),
  provenance: provenanceSchema.default({}),
});
export type CreateManualEvidenceInput = z.infer<typeof createManualEvidenceSchema>;

export const uploadEvidenceMetaSchema = z.object({
  evidenceType: z.enum(EVIDENCE_TYPES).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).default(''),
  source: z.string().trim().max(500).default(''),
  notes: z.string().trim().max(10000).default(''),
  clientSha256: sha256HexSchema.optional(),
  tags: z.array(tagInputSchema).max(20).default([]),
  provenance: provenanceSchema.default({}),
});
export type UploadEvidenceMetaInput = z.infer<typeof uploadEvidenceMetaSchema>;

export const updateEvidenceSchema = z
  .object({
    title: z.string().trim().min(2).max(200).optional(),
    evidenceType: z.enum(EVIDENCE_TYPES).optional(),
    description: z.string().trim().max(5000).optional(),
    source: z.string().trim().max(500).optional(),
    notes: z.string().trim().max(10000).optional(),
    tags: z.array(tagInputSchema).max(20).optional(),
    provenance: provenanceSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Nothing to change was sent.',
  });
export type UpdateEvidenceInput = z.infer<typeof updateEvidenceSchema>;

export const listEvidenceQuerySchema = z.object({
  investigationId: uuidSchema.optional(),
  search: z.string().trim().max(200).optional(),
  evidenceType: z.enum([...EVIDENCE_TYPES, 'all']).default('all'),
  processingStatus: z.enum([...EVIDENCE_PROCESSING_STATUSES, 'all']).default('all'),
  tag: z.string().trim().max(40).optional(),
  sortBy: z.enum(['importedAt', 'updatedAt', 'title', 'fileSize']).default('importedAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListEvidenceQuery = z.infer<typeof listEvidenceQuerySchema>;

export const linkEvidenceEntitySchema = z.union([
  z.object({
    entityId: uuidSchema,
  }),
  z.object({
    createEntity: z.object({
      name: z.string().trim().min(1, 'Enter a name.').max(160),
      entityType: z.enum(ENTITY_TYPES).default('person'),
      description: z.string().trim().max(2000).default(''),
    }),
  }),
]);
export type LinkEvidenceEntityInput = z.infer<typeof linkEvidenceEntitySchema>;

export const linkEvidenceEventSchema = z.union([
  z.object({
    eventId: uuidSchema,
  }),
  z.object({
    createEvent: z.object({
      title: z.string().trim().min(2, 'The title must be at least 2 characters.').max(180),
      category: z.string().trim().min(1).max(60).default('general'),
      rawDateText: z.string().trim().max(120).optional(),
      startTimestamp: z.string().datetime({ offset: true }).optional(),
      description: z.string().trim().max(2000).default(''),
    }),
  }),
]);
export type LinkEvidenceEventInput = z.infer<typeof linkEvidenceEventSchema>;

// ─── Phase 3: Entity & Relationship Validation Schemas ───────────────────────

const entityAttributeValueSchema = z.union([z.string().max(1000), z.number(), z.boolean(), z.null()]);

export const createEntitySchema = z.object({
  entityType: z.enum(ENTITY_TYPES).default('person'),
  name: z
    .string()
    .trim()
    .min(1, 'Enter a name.')
    .max(160, 'The name must be 160 characters or fewer.'),
  aliases: z.array(z.string().trim().min(1).max(120)).max(25).default([]),
  description: z.string().trim().max(5000).default(''),
  attributes: z.record(z.string().trim().min(1).max(80), entityAttributeValueSchema).default({}),
  confidence: z.enum(CONFIDENCE_LEVELS).default('unassessed'),
  sourceReliability: z.enum(SOURCE_RELIABILITY_LEVELS).default('unassessed'),
  pinned: z.boolean().default(false),
  graphX: z.number().finite().nullable().optional(),
  graphY: z.number().finite().nullable().optional(),
  tags: z.array(tagInputSchema).max(20).default([]),
});
export type CreateEntityInput = z.infer<typeof createEntitySchema>;

export const updateEntitySchema = z
  .object({
    entityType: z.enum(ENTITY_TYPES).optional(),
    name: z.string().trim().min(1, 'Enter a name.').max(160).optional(),
    aliases: z.array(z.string().trim().min(1).max(120)).max(25).optional(),
    description: z.string().trim().max(5000).optional(),
    attributes: z.record(z.string().trim().min(1).max(80), entityAttributeValueSchema).optional(),
    confidence: z.enum(CONFIDENCE_LEVELS).optional(),
    sourceReliability: z.enum(SOURCE_RELIABILITY_LEVELS).optional(),
    pinned: z.boolean().optional(),
    graphX: z.number().finite().nullable().optional(),
    graphY: z.number().finite().nullable().optional(),
    tags: z.array(tagInputSchema).max(20).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Nothing to change was sent.',
  });
export type UpdateEntityInput = z.infer<typeof updateEntitySchema>;

export const listEntitiesQuerySchema = z.object({
  investigationId: uuidSchema.optional(),
  search: z.string().trim().max(200).optional(),
  entityType: z.enum([...ENTITY_TYPES, 'all']).default('all'),
  confidence: z.enum([...CONFIDENCE_LEVELS, 'all']).default('all'),
  tag: z.string().trim().max(40).optional(),
  sortBy: z.enum(['updatedAt', 'createdAt', 'name', 'entityType']).default('updatedAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListEntitiesQuery = z.infer<typeof listEntitiesQuerySchema>;

export const createRelationshipSchema = z
  .object({
    sourceEntityId: uuidSchema,
    targetEntityId: uuidSchema,
    relationshipType: z.enum(RELATIONSHIP_TYPES).default('CONNECTED_TO'),
    description: z.string().trim().max(3000).default(''),
    directionality: z.enum(RELATIONSHIP_DIRECTIONALITIES).default('directed'),
    confidence: z.enum(CONFIDENCE_LEVELS).default('unassessed'),
    assessmentStatus: z.enum(ASSESSMENT_STATUSES).default('unverified'),
    provenance: provenanceSchema.default({}),
    notes: z.string().trim().max(5000).default(''),
    supportingEvidenceIds: z.array(uuidSchema).max(50).default([]),
  })
  .refine((data) => data.sourceEntityId !== data.targetEntityId, {
    message: 'Choose two different ends for the connection.',
    path: ['targetEntityId'],
  });
export type CreateRelationshipInput = z.infer<typeof createRelationshipSchema>;

export const updateRelationshipSchema = z
  .object({
    relationshipType: z.enum(RELATIONSHIP_TYPES).optional(),
    description: z.string().trim().max(3000).optional(),
    directionality: z.enum(RELATIONSHIP_DIRECTIONALITIES).optional(),
    confidence: z.enum(CONFIDENCE_LEVELS).optional(),
    assessmentStatus: z.enum(ASSESSMENT_STATUSES).optional(),
    provenance: provenanceSchema.optional(),
    notes: z.string().trim().max(5000).optional(),
    supportingEvidenceIds: z.array(uuidSchema).max(50).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Nothing to change was sent.',
  });
export type UpdateRelationshipInput = z.infer<typeof updateRelationshipSchema>;

export const saveGraphLayoutSchema = z.object({
  positions: z
    .array(
      z.object({
        entityId: uuidSchema,
        graphX: z.number().finite(),
        graphY: z.number().finite(),
        pinned: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(2000),
});
export type SaveGraphLayoutInput = z.infer<typeof saveGraphLayoutSchema>;

// ─── Phase 4: Timeline Event Validation Schemas ──────────────────────────────

const isoTimestampNullable = z
  .union([z.string().datetime({ offset: true }), z.literal(''), z.null()])
  .transform((val) => (val === '' ? null : val))
  .optional();

export const createTimelineEventSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'The title must be at least 2 characters.')
    .max(180, 'The title must be 180 characters or fewer.'),
  description: z.string().trim().max(5000).default(''),
  category: z.enum(EVENT_CATEGORIES).default('general'),
  startTimestamp: isoTimestampNullable,
  endTimestamp: isoTimestampNullable,
  rawDateText: z.string().trim().max(160).nullable().optional(),
  timezone: z.string().trim().min(1).max(64).default('UTC'),
  timestampPrecision: z.enum(TIMESTAMP_PRECISIONS).default('exact'),
  location: z.string().trim().max(240).nullable().optional(),
  associatedEntityIds: z.array(uuidSchema).max(50).default([]),
  supportingEvidenceIds: z.array(uuidSchema).max(50).default([]),
  sourceReliability: z.enum(SOURCE_RELIABILITY_LEVELS).default('unassessed'),
  confidence: z.enum(CONFIDENCE_LEVELS).default('unassessed'),
  notes: z.string().trim().max(5000).default(''),
});
export type CreateTimelineEventInput = z.infer<typeof createTimelineEventSchema>;

export const updateTimelineEventSchema = z
  .object({
    title: z.string().trim().min(2, 'The title must be at least 2 characters.').max(180).optional(),
    description: z.string().trim().max(5000).optional(),
    category: z.enum(EVENT_CATEGORIES).optional(),
    startTimestamp: isoTimestampNullable,
    endTimestamp: isoTimestampNullable,
    rawDateText: z.string().trim().max(160).nullable().optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    timestampPrecision: z.enum(TIMESTAMP_PRECISIONS).optional(),
    location: z.string().trim().max(240).nullable().optional(),
    associatedEntityIds: z.array(uuidSchema).max(50).optional(),
    supportingEvidenceIds: z.array(uuidSchema).max(50).optional(),
    sourceReliability: z.enum(SOURCE_RELIABILITY_LEVELS).optional(),
    confidence: z.enum(CONFIDENCE_LEVELS).optional(),
    notes: z.string().trim().max(5000).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Nothing to change was sent.',
  });
export type UpdateTimelineEventInput = z.infer<typeof updateTimelineEventSchema>;

export const listEventsQuerySchema = z.object({
  investigationId: uuidSchema.optional(),
  search: z.string().trim().max(200).optional(),
  category: z.enum([...EVENT_CATEGORIES, 'all']).default('all'),
  precision: z.enum([...TIMESTAMP_PRECISIONS, 'all']).default('all'),
  entityId: uuidSchema.optional(),
  evidenceId: uuidSchema.optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(100),
});
export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;

// ─── Phase 5: Contradiction & Custom Rule Validation Schemas ─────────────────

export const listInconsistenciesQuerySchema = z.object({
  investigationId: uuidSchema.optional(),
  status: z.enum([...INCONSISTENCY_STATUSES, 'all']).default('all'),
  severity: z.enum([...INCONSISTENCY_SEVERITIES, 'all']).default('all'),
  ruleId: z.string().trim().max(120).optional(),
  search: z.string().trim().max(200).optional(),
});
export type ListInconsistenciesQuery = z.infer<typeof listInconsistenciesQuerySchema>;

export const reviewInconsistencySchema = z.object({
  status: z.enum(INCONSISTENCY_STATUSES),
  reviewNotes: z.string().trim().max(5000).default(''),
  supportingEvidenceIds: z.array(uuidSchema).max(50).optional(),
});
export type ReviewInconsistencyInput = z.infer<typeof reviewInconsistencySchema>;

export const customRuleConfigSchema = z.object({
  entityType: z.enum([...ENTITY_TYPES, 'all']).optional(),
  matchAttribute: z.string().trim().max(80).optional(),
  compareAttribute: z.string().trim().max(80).optional(),
  requiredAttribute: z.string().trim().max(80).optional(),
  eventCategory: z.enum([...EVENT_CATEGORIES, 'all']).optional(),
  minDate: z.string().trim().max(40).optional(),
  maxDate: z.string().trim().max(40).optional(),
  requireSupportingEvidence: z.boolean().optional(),
  subjectKeyword: z.string().trim().max(120).optional(),
  termA: z.string().trim().max(120).optional(),
  termB: z.string().trim().max(120).optional(),
});

export const createCustomRuleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, 'The name must be at least 3 characters.')
    .max(140, 'The name must be 140 characters or fewer.'),
  description: z
    .string()
    .trim()
    .min(5, 'Say what this rule looks for, in at least 5 characters.')
    .max(2000),
  ruleKind: z.enum(CUSTOM_RULE_KINDS),
  severity: z.enum(INCONSISTENCY_SEVERITIES).default('medium'),
  enabled: z.boolean().default(true),
  config: customRuleConfigSchema.default({}),
  falsePositiveGuidance: z.string().trim().max(2000).default(''),
});
export type CreateCustomRuleInput = z.infer<typeof createCustomRuleSchema>;

export const updateCustomRuleSchema = z
  .object({
    name: z.string().trim().min(3).max(140).optional(),
    description: z.string().trim().min(5).max(2000).optional(),
    severity: z.enum(INCONSISTENCY_SEVERITIES).optional(),
    enabled: z.boolean().optional(),
    config: customRuleConfigSchema.optional(),
    falsePositiveGuidance: z.string().trim().max(2000).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Nothing to change was sent.',
  });
export type UpdateCustomRuleInput = z.infer<typeof updateCustomRuleSchema>;

// ─── Phase 6: Hypothesis Validation Schemas ──────────────────────────────────

export const createHypothesisSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'The title must be at least 3 characters.')
    .max(200, 'The title must be 200 characters or fewer.'),
  description: z.string().trim().max(10000).default(''),
  status: z.enum(HYPOTHESIS_STATUSES).default('proposed'),
  epistemicCategory: z.enum(EPISTEMIC_LABELS).default('hypothesis'),
  assumptions: z.array(z.string().trim().min(1).max(500)).max(40).default([]),
  unresolvedQuestions: z.array(z.string().trim().min(1).max(500)).max(40).default([]),
  relatedEntityIds: z.array(uuidSchema).max(50).default([]),
  relatedEventIds: z.array(uuidSchema).max(50).default([]),
  investigatorAssessment: z.string().trim().max(10000).default(''),
});
export type CreateHypothesisInput = z.infer<typeof createHypothesisSchema>;

export const updateHypothesisSchema = z
  .object({
    title: z.string().trim().min(3, 'The title must be at least 3 characters.').max(200).optional(),
    description: z.string().trim().max(10000).optional(),
    status: z.enum(HYPOTHESIS_STATUSES).optional(),
    epistemicCategory: z.enum(EPISTEMIC_LABELS).optional(),
    assumptions: z.array(z.string().trim().min(1).max(500)).max(40).optional(),
    unresolvedQuestions: z.array(z.string().trim().min(1).max(500)).max(40).optional(),
    relatedEntityIds: z.array(uuidSchema).max(50).optional(),
    relatedEventIds: z.array(uuidSchema).max(50).optional(),
    investigatorAssessment: z.string().trim().max(10000).optional(),
    revisionSummary: z.string().trim().max(240).optional(),
  })
  .refine((data) => Object.keys(data).filter((k) => k !== 'revisionSummary').length > 0, {
    message: 'Nothing to change was sent.',
  });
export type UpdateHypothesisInput = z.infer<typeof updateHypothesisSchema>;

export const linkHypothesisEvidenceSchema = z.object({
  evidenceId: uuidSchema,
  stance: z.enum(HYPOTHESIS_EVIDENCE_STANCES).default('supports'),
  notes: z.string().trim().max(4000).default(''),
});
export type LinkHypothesisEvidenceInput = z.infer<typeof linkHypothesisEvidenceSchema>;

export const listHypothesesQuerySchema = z.object({
  investigationId: uuidSchema.optional(),
  status: z.enum([...HYPOTHESIS_STATUSES, 'all']).default('all'),
  epistemicCategory: z.enum([...EPISTEMIC_LABELS, 'all']).default('all'),
  search: z.string().trim().max(200).optional(),
});
export type ListHypothesesQuery = z.infer<typeof listHypothesesQuerySchema>;

// ─── Phase 7: Report & Backup/Restore Validation Schemas ─────────────────────

const boolQuery = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((v) => v === true || v === 'true')
  .default(true);

export const reportSectionQuerySchema = z.object({
  includeEvidenceInventory: boolQuery,
  includeEntities: boolQuery,
  includeRelationships: boolQuery,
  includeTimeline: boolQuery,
  includeInconsistencies: boolQuery,
  includeHypotheses: boolQuery,
  includeAnalystNotes: boolQuery,
  includeAuditSummary: boolQuery,
});
export type ReportSectionQuery = z.infer<typeof reportSectionQuerySchema>;

export const restoreBackupSchema = z.object({
  format: z.literal('obscura.investigation.backup'),
  version: z.literal(1),
  exportedAt: z.string().min(1),
  checksumSha256: sha256HexSchema,
  payload: z.object({
    investigation: z.object({
      title: z.string().trim().min(3).max(160),
      description: z.string().max(5000).default(''),
      objectives: z.string().max(5000).default(''),
      category: z.enum(INVESTIGATION_CATEGORIES).default('general'),
      status: z.enum(INVESTIGATION_STATUSES).default('active'),
      priority: z.enum(INVESTIGATION_PRIORITIES).default('medium'),
      progress: z.number().int().min(0).max(100).default(0),
      isDemo: z.boolean().default(false),
      tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    }),
    notes: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(160),
          content: z.string().max(20000),
          epistemicLabel: z.enum(EPISTEMIC_LABELS).default('observation'),
        }),
      )
      .max(500)
      .default([]),
    evidence: z
      .array(
        z.object({
          legacyId: z.string().min(1),
          evidenceType: z.enum(EVIDENCE_TYPES),
          title: z.string().trim().min(1).max(200),
          description: z.string().max(5000).default(''),
          source: z.string().max(500).default(''),
          originalFilename: z.string().max(255).nullable().default(null),
          fileSize: z.number().int().nonnegative().nullable().default(null),
          mimeType: z.string().max(160).nullable().default(null),
          sha256Hash: z.string().max(64).nullable().default(null),
          notes: z.string().max(10000).default(''),
          provenance: z.record(z.string(), z.unknown()).default({}),
          processingStatus: z.enum(EVIDENCE_PROCESSING_STATUSES).default('completed'),
          tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
          extractedContents: z
            .array(
              z.object({
                processorName: z.string().min(1).max(100),
                contentType: z.string().min(1).max(100),
                extractedText: z.string().max(200000).nullable().default(null),
                metadata: z.record(z.string(), z.unknown()).default({}),
                status: z.string().default('completed'),
              }),
            )
            .max(20)
            .default([]),
        }),
      )
      .max(1000)
      .default([]),
    entities: z
      .array(
        z.object({
          legacyId: z.string().min(1),
          entityType: z.enum(ENTITY_TYPES),
          name: z.string().trim().min(1).max(160),
          aliases: z.array(z.string().max(120)).max(25).default([]),
          description: z.string().max(5000).default(''),
          attributes: z.record(z.string(), z.unknown()).default({}),
          confidence: z.enum(CONFIDENCE_LEVELS).default('unassessed'),
          sourceReliability: z.enum(SOURCE_RELIABILITY_LEVELS).default('unassessed'),
          pinned: z.boolean().default(false),
          graphX: z.number().finite().nullable().default(null),
          graphY: z.number().finite().nullable().default(null),
          tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
          linkedEvidenceLegacyIds: z.array(z.string()).max(100).default([]),
        }),
      )
      .max(2000)
      .default([]),
    relationships: z
      .array(
        z.object({
          sourceEntityLegacyId: z.string().min(1),
          targetEntityLegacyId: z.string().min(1),
          relationshipType: z.enum(RELATIONSHIP_TYPES),
          description: z.string().max(3000).default(''),
          directionality: z.enum(RELATIONSHIP_DIRECTIONALITIES).default('directed'),
          confidence: z.enum(CONFIDENCE_LEVELS).default('unassessed'),
          assessmentStatus: z.enum(ASSESSMENT_STATUSES).default('unverified'),
          provenance: z.record(z.string(), z.unknown()).default({}),
          notes: z.string().max(5000).default(''),
          supportingEvidenceLegacyIds: z.array(z.string()).max(100).default([]),
        }),
      )
      .max(5000)
      .default([]),
    events: z
      .array(
        z.object({
          legacyId: z.string().min(1),
          title: z.string().trim().min(1).max(180),
          description: z.string().max(5000).default(''),
          category: z.enum(EVENT_CATEGORIES).default('general'),
          startTimestamp: z.string().nullable().default(null),
          endTimestamp: z.string().nullable().default(null),
          rawDateText: z.string().max(160).nullable().default(null),
          timezone: z.string().max(64).default('UTC'),
          timestampPrecision: z.enum(TIMESTAMP_PRECISIONS).default('exact'),
          location: z.string().max(240).nullable().default(null),
          associatedEntityLegacyIds: z.array(z.string()).max(100).default([]),
          supportingEvidenceLegacyIds: z.array(z.string()).max(100).default([]),
          sourceReliability: z.enum(SOURCE_RELIABILITY_LEVELS).default('unassessed'),
          confidence: z.enum(CONFIDENCE_LEVELS).default('unassessed'),
          notes: z.string().max(5000).default(''),
        }),
      )
      .max(2000)
      .default([]),
    customRules: z
      .array(
        z.object({
          name: z.string().trim().min(3).max(140),
          description: z.string().max(2000),
          ruleKind: z.enum(CUSTOM_RULE_KINDS),
          severity: z.enum(INCONSISTENCY_SEVERITIES).default('medium'),
          enabled: z.boolean().default(true),
          config: customRuleConfigSchema.default({}),
          falsePositiveGuidance: z.string().max(2000).default(''),
        }),
      )
      .max(200)
      .default([]),
    hypotheses: z
      .array(
        z.object({
          title: z.string().trim().min(3).max(200),
          description: z.string().max(10000).default(''),
          status: z.enum(HYPOTHESIS_STATUSES).default('proposed'),
          epistemicCategory: z.enum(EPISTEMIC_LABELS).default('hypothesis'),
          assumptions: z.array(z.string().max(500)).max(40).default([]),
          unresolvedQuestions: z.array(z.string().max(500)).max(40).default([]),
          relatedEntityLegacyIds: z.array(z.string()).max(100).default([]),
          relatedEventLegacyIds: z.array(z.string()).max(100).default([]),
          investigatorAssessment: z.string().max(10000).default(''),
          evidenceLinks: z
            .array(
              z.object({
                evidenceLegacyId: z.string().min(1),
                stance: z.enum(HYPOTHESIS_EVIDENCE_STANCES).default('supports'),
                notes: z.string().max(4000).default(''),
              }),
            )
            .max(200)
            .default([]),
        }),
      )
      .max(500)
      .default([]),
    // Backups made before this was added have no reviews.
    reviews: z
      .array(
        z.object({
          rule: z.string().min(1).max(200),
          records: z
            .array(z.object({ recordType: z.string().max(40), label: z.string().max(1000) }))
            .max(100),
          status: z.enum(INCONSISTENCY_STATUSES),
          reviewNotes: z.string().max(10000).default(''),
          evidenceLegacyIds: z.array(z.string()).max(1000).default([]),
          reviewedAt: z.string().datetime().nullable().default(null),
        }),
      )
      .max(5000)
      .default([]),
  }),
});
export type RestoreBackupInput = z.infer<typeof restoreBackupSchema>;
