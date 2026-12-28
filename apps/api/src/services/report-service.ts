import crypto from 'node:crypto';
import {
  buildHypothesisRevisionEntry,
  buildInvestigationReport,
  renderReportToPdf,
  type ReportEvidenceInput,
} from '@obscura/core';
import {
  analysisRules,
  and,
  desc,
  entities,
  entityTags,
  eq,
  events,
  evidence,
  evidenceEntities,
  evidenceEvents,
  evidenceTags,
  evidenceVersions,
  extractedContents,
  hypotheses,
  hypothesisEvidence,
  inArray,
  inconsistencies,
  investigationNotes,
  investigations,
  investigationTags,
  isNull,
  ne,
  or,
  relationships,
  tags,
  users,
  type ObscuraDatabase,
} from '@obscura/database';
import {
  deduplicateTags,
  deterministicTagColor,
  normalizeTagName,
  sanitizeFilename,
  type AffectedRecordRef,
  type AssessmentStatus,
  type ConfidenceLevel,
  type CustomRuleConfig,
  type CustomRuleKind,
  type EntityType,
  type EpistemicLabel,
  type EventCategory,
  type EvidenceProcessingStatus,
  type EvidenceType,
  type HypothesisEvidenceStance,
  type HypothesisStatus,
  type InconsistencySeverity,
  type InconsistencyStatus,
  type InvestigationBackupArchive,
  type InvestigationCategory,
  type InvestigationDetail,
  type InvestigationPriority,
  type InvestigationReportDocument,
  type InvestigationStatus,
  type RelationshipDirectionality,
  type RelationshipType,
  type ReportSectionSelection,
  type RestoreBackupInput,
  type SourceReliabilityLevel,
  type TimestampPrecision,
} from '@obscura/shared';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/http-errors.js';
import type { AnalysisService } from './analysis-service.js';
import type { AuditService } from './audit-service.js';
import type { GraphService } from './graph-service.js';
import type { HypothesisService } from './hypothesis-service.js';
import type { InvestigationService } from './investigation-service.js';
import type { TimelineService } from './timeline-service.js';

function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`).join(',')}}`;
}

type ConflictRow = typeof inconsistencies.$inferSelect;

/**
 * What a conflict is about, without ids, because every record gets a new id when it is restored.
 */
function conflictIdentity(row: Pick<ConflictRow, 'ruleId' | 'ruleName' | 'affectedRecords'>) {
  return {
    rule: row.ruleId.startsWith('custom.') ? `custom:${row.ruleName}` : row.ruleId,
    records: (row.affectedRecords as unknown as AffectedRecordRef[]).map(
      ({ recordType, label }) => ({ recordType, label }),
    ),
  };
}

const identityKey = ({
  rule,
  records,
}: {
  rule: string;
  records: Array<{ recordType: string; label: string }>;
}) =>
  JSON.stringify([rule, records.map((r) => `${r.recordType}:${r.label}`).sort()]);

function computeBackupChecksum(payload: unknown): string {
  return crypto.createHash('sha256').update(canonicalJsonStringify(payload)).digest('hex');
}

export class ReportService {
  constructor(
    private readonly database: ObscuraDatabase,
    private readonly auditService: AuditService,
    private readonly investigationService: InvestigationService,
    private readonly graphService: GraphService,
    private readonly timelineService: TimelineService,
    private readonly analysisService: AnalysisService,
    private readonly hypothesisService: HypothesisService,
  ) {}

  private async getUserPublic(userId: string): Promise<{ id: string; displayName: string; email: string }> {
    const [row] = await this.database.db
      .select({ id: users.id, displayName: users.displayName, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!row) throw new NotFoundError('This account no longer exists.');
    return row;
  }

  private async assertInvestigationOwned(userId: string, investigationId: string) {
    const [row] = await this.database.db
      .select({ id: investigations.id, ownerId: investigations.ownerId, title: investigations.title })
      .from(investigations)
      .where(eq(investigations.id, investigationId))
      .limit(1);
    if (!row) throw new NotFoundError('This case does not exist, or was deleted.');
    if (row.ownerId !== userId) {
      throw new ForbiddenError('You cannot open this case.');
    }
    return row;
  }

  async generateReport(
    userId: string,
    investigationId: string,
    options: { recordAudit?: boolean; format?: 'preview' | 'json' | 'pdf' } = {},
  ): Promise<InvestigationReportDocument> {
    await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;

    const [
      user,
      detail,
      graphPayload,
      timelinePayload,
      analysisPayload,
      hypPayload,
      evRows,
      extRows,
      evEntLinks,
      auditPage,
    ] = await Promise.all([
      this.getUserPublic(userId),
      this.investigationService.getById(userId, investigationId),
      this.graphService.getInvestigationGraph(userId, investigationId),
      this.timelineService.getInvestigationTimeline(userId, investigationId),
      this.analysisService.getInvestigationAnalysis(userId, investigationId),
      this.hypothesisService.getInvestigationHypotheses(userId, investigationId),
      db
        .select()
        .from(evidence)
        .where(eq(evidence.investigationId, investigationId))
        .orderBy(desc(evidence.importedAt)),
      db
        .select({
          evidenceId: extractedContents.evidenceId,
          extractedText: extractedContents.extractedText,
        })
        .from(extractedContents)
        .innerJoin(evidence, eq(extractedContents.evidenceId, evidence.id))
        .where(eq(evidence.investigationId, investigationId)),
      db
        .select({
          entityId: evidenceEntities.entityId,
          evidenceId: evidenceEntities.evidenceId,
        })
        .from(evidenceEntities)
        .innerJoin(evidence, eq(evidenceEntities.evidenceId, evidence.id))
        .where(eq(evidence.investigationId, investigationId)),
      this.auditService.listForUser(userId, {
        investigationId,
        page: 1,
        pageSize: 25,
      }),
    ]);

    const firstExtractByEv = new Map<string, string>();
    for (const row of extRows) {
      if (row.extractedText && !firstExtractByEv.has(row.evidenceId)) {
        firstExtractByEv.set(
          row.evidenceId,
          row.extractedText.replace(/\s+/g, ' ').trim().slice(0, 260),
        );
      }
    }

    const evIdsByEntity = new Map<string, string[]>();
    for (const link of evEntLinks) {
      const list = evIdsByEntity.get(link.entityId) ?? [];
      list.push(link.evidenceId);
      evIdsByEntity.set(link.entityId, list);
    }

    const reportEvidence: ReportEvidenceInput[] = evRows.map((ev) => ({
      id: ev.id,
      title: ev.title,
      evidenceType: ev.evidenceType as EvidenceType,
      source: ev.source,
      originalFilename: ev.originalFilename,
      fileSize: ev.fileSize,
      mimeType: ev.mimeType,
      sha256Hash: ev.sha256Hash,
      processingStatus: ev.processingStatus as EvidenceProcessingStatus,
      importedAt: ev.importedAt.toISOString(),
      description: ev.description,
      extractedExcerpt: firstExtractByEv.get(ev.id) ?? '',
    }));

    const reportId = crypto.randomUUID();
    const doc = buildInvestigationReport({
      reportId,
      generatedBy: user,
      investigation: detail,
      evidence: reportEvidence,
      entities: graphPayload.nodes.map((node) => ({
        ...node,
        linkedEvidenceIds: evIdsByEntity.get(node.id) ?? [],
      })),
      relationships: graphPayload.edges,
      events: timelinePayload.events,
      inconsistencies: analysisPayload.inconsistencies,
      hypotheses: hypPayload.hypotheses,
      auditEvents: auditPage.items,
      totalAuditCount: auditPage.total,
    });

    if (options.recordAudit) {
      await this.auditService.record({
        investigationId,
        actorId: userId,
        actionType: 'report.generated',
        targetType: 'report',
        targetId: reportId,
        afterState: {
          format: options.format ?? 'json',
          evidenceCount: doc.summary.counts.evidence,
          entityCount: doc.summary.counts.entities,
          eventCount: doc.summary.counts.events,
          inconsistencyCount: doc.summary.counts.inconsistencies,
          hypothesisCount: doc.summary.counts.hypotheses,
        },
        metadata: { investigationTitle: detail.title },
      });
    }

    return doc;
  }

  async generatePdfReport(
    userId: string,
    investigationId: string,
    sections: Partial<ReportSectionSelection> = {},
  ): Promise<{ bytes: Uint8Array; filename: string; report: InvestigationReportDocument }> {
    const report = await this.generateReport(userId, investigationId, {
      recordAudit: true,
      format: 'pdf',
    });
    const bytes = renderReportToPdf(report, sections);
    return {
      bytes,
      filename: sanitizeFilename(`${report.summary.title.slice(0, 80)} - report.pdf`),
      report,
    };
  }

  async exportBackup(userId: string, investigationId: string): Promise<InvestigationBackupArchive> {
    await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;

    const [
      detail,
      evRows,
      extRows,
      evTagRows,
      entRows,
      entTagRows,
      evEntRows,
      relRows,
      evtRows,
      ruleRows,
      hypRows,
      hypLinkRows,
      reviewRows,
    ] = await Promise.all([
      this.investigationService.getById(userId, investigationId),
      db.select().from(evidence).where(eq(evidence.investigationId, investigationId)),
      db
        .select({
          evidenceId: extractedContents.evidenceId,
          processorName: extractedContents.processorName,
          contentType: extractedContents.contentType,
          extractedText: extractedContents.extractedText,
          metadata: extractedContents.metadata,
          status: extractedContents.status,
        })
        .from(extractedContents)
        .innerJoin(evidence, eq(extractedContents.evidenceId, evidence.id))
        .where(eq(evidence.investigationId, investigationId)),
      db
        .select({ evidenceId: evidenceTags.evidenceId, name: tags.name })
        .from(evidenceTags)
        .innerJoin(tags, eq(evidenceTags.tagId, tags.id))
        .innerJoin(evidence, eq(evidenceTags.evidenceId, evidence.id))
        .where(eq(evidence.investigationId, investigationId)),
      db.select().from(entities).where(eq(entities.investigationId, investigationId)),
      db
        .select({ entityId: entityTags.entityId, name: tags.name })
        .from(entityTags)
        .innerJoin(tags, eq(entityTags.tagId, tags.id))
        .innerJoin(entities, eq(entityTags.entityId, entities.id))
        .where(eq(entities.investigationId, investigationId)),
      db
        .select({
          entityId: evidenceEntities.entityId,
          evidenceId: evidenceEntities.evidenceId,
        })
        .from(evidenceEntities)
        .innerJoin(evidence, eq(evidenceEntities.evidenceId, evidence.id))
        .where(eq(evidence.investigationId, investigationId)),
      db.select().from(relationships).where(eq(relationships.investigationId, investigationId)),
      db.select().from(events).where(eq(events.investigationId, investigationId)),
      db.select().from(analysisRules).where(eq(analysisRules.investigationId, investigationId)),
      db.select().from(hypotheses).where(eq(hypotheses.investigationId, investigationId)),
      db
        .select({
          hypothesisId: hypothesisEvidence.hypothesisId,
          evidenceId: hypothesisEvidence.evidenceId,
          stance: hypothesisEvidence.stance,
          notes: hypothesisEvidence.notes,
        })
        .from(hypothesisEvidence)
        .innerJoin(hypotheses, eq(hypothesisEvidence.hypothesisId, hypotheses.id))
        .where(eq(hypotheses.investigationId, investigationId)),
      db
        .select()
        .from(inconsistencies)
        .where(
          and(
            eq(inconsistencies.investigationId, investigationId),
            or(ne(inconsistencies.status, 'unresolved'), ne(inconsistencies.reviewNotes, '')),
          ),
        ),
    ]);

    const extByEv = new Map<string, typeof extRows>();
    for (const r of extRows) {
      const list = extByEv.get(r.evidenceId) ?? [];
      list.push(r);
      extByEv.set(r.evidenceId, list);
    }
    const tagsByEv = new Map<string, string[]>();
    for (const r of evTagRows) {
      const list = tagsByEv.get(r.evidenceId) ?? [];
      list.push(r.name);
      tagsByEv.set(r.evidenceId, list);
    }
    const tagsByEnt = new Map<string, string[]>();
    for (const r of entTagRows) {
      const list = tagsByEnt.get(r.entityId) ?? [];
      list.push(r.name);
      tagsByEnt.set(r.entityId, list);
    }
    const evByEnt = new Map<string, string[]>();
    for (const r of evEntRows) {
      const list = evByEnt.get(r.entityId) ?? [];
      list.push(r.evidenceId);
      evByEnt.set(r.entityId, list);
    }
    const linksByHyp = new Map<string, typeof hypLinkRows>();
    for (const r of hypLinkRows) {
      const list = linksByHyp.get(r.hypothesisId) ?? [];
      list.push(r);
      linksByHyp.set(r.hypothesisId, list);
    }

    const payload: InvestigationBackupArchive['payload'] = {
      investigation: {
        title: detail.title,
        description: detail.description,
        objectives: detail.objectives,
        category: detail.category as InvestigationCategory,
        status: detail.status as InvestigationStatus,
        priority: detail.priority as InvestigationPriority,
        progress: detail.progress,
        isDemo: detail.isDemo,
        tags: detail.tags.map((t) => t.name),
      },
      notes: detail.notes.map((n) => ({
        title: n.title,
        content: n.content,
        epistemicLabel: n.epistemicLabel,
      })),
      evidence: evRows.map((e) => ({
        legacyId: e.id,
        evidenceType: e.evidenceType as EvidenceType,
        title: e.title,
        description: e.description,
        source: e.source,
        originalFilename: e.originalFilename,
        fileSize: e.fileSize,
        mimeType: e.mimeType,
        sha256Hash: e.sha256Hash,
        notes: e.notes,
        provenance: e.provenance ?? {},
        processingStatus: e.processingStatus as EvidenceProcessingStatus,
        tags: tagsByEv.get(e.id) ?? [],
        extractedContents: (extByEv.get(e.id) ?? []).map((x) => ({
          processorName: x.processorName,
          contentType: x.contentType,
          extractedText: x.extractedText,
          metadata: x.metadata ?? {},
          status: x.status,
        })),
      })),
      entities: entRows.map((ent) => ({
        legacyId: ent.id,
        entityType: ent.entityType as EntityType,
        name: ent.name,
        aliases: ent.aliases ?? [],
        description: ent.description,
        attributes: ent.attributes ?? {},
        confidence: ent.confidence as ConfidenceLevel,
        sourceReliability: ent.sourceReliability as SourceReliabilityLevel,
        pinned: ent.pinned,
        graphX: ent.graphX,
        graphY: ent.graphY,
        tags: tagsByEnt.get(ent.id) ?? [],
        linkedEvidenceLegacyIds: evByEnt.get(ent.id) ?? [],
      })),
      relationships: relRows.map((rel) => ({
        sourceEntityLegacyId: rel.sourceEntityId,
        targetEntityLegacyId: rel.targetEntityId,
        relationshipType: rel.relationshipType as RelationshipType,
        description: rel.description,
        directionality: rel.directionality as RelationshipDirectionality,
        confidence: rel.confidence as ConfidenceLevel,
        assessmentStatus: rel.assessmentStatus as AssessmentStatus,
        provenance: rel.provenance ?? {},
        notes: rel.notes,
        supportingEvidenceLegacyIds: rel.supportingEvidenceIds ?? [],
      })),
      events: evtRows.map((evt) => ({
        legacyId: evt.id,
        title: evt.title,
        description: evt.description,
        category: evt.category as EventCategory,
        startTimestamp: evt.startTimestamp ? evt.startTimestamp.toISOString() : null,
        endTimestamp: evt.endTimestamp ? evt.endTimestamp.toISOString() : null,
        rawDateText: evt.rawDateText,
        timezone: evt.timezone,
        timestampPrecision: evt.timestampPrecision as TimestampPrecision,
        location: evt.location,
        associatedEntityLegacyIds: evt.associatedEntityIds ?? [],
        supportingEvidenceLegacyIds: evt.supportingEvidenceIds ?? [],
        sourceReliability: evt.sourceReliability as SourceReliabilityLevel,
        confidence: evt.confidence as ConfidenceLevel,
        notes: evt.notes,
      })),
      customRules: ruleRows.map((r) => ({
        name: r.name,
        description: r.description,
        ruleKind: r.ruleKind as CustomRuleKind,
        severity: r.severity as InconsistencySeverity,
        enabled: r.enabled,
        config: (r.config ?? {}) as CustomRuleConfig,
        falsePositiveGuidance: r.falsePositiveGuidance ?? '',
      })),
      hypotheses: hypRows.map((h) => ({
        title: h.title,
        description: h.description,
        status: h.status as HypothesisStatus,
        epistemicCategory: h.epistemicCategory as EpistemicLabel,
        assumptions: h.assumptions ?? [],
        unresolvedQuestions: h.unresolvedQuestions ?? [],
        relatedEntityLegacyIds: h.relatedEntityIds ?? [],
        relatedEventLegacyIds: h.relatedEventIds ?? [],
        investigatorAssessment: h.investigatorAssessment,
        evidenceLinks: (linksByHyp.get(h.id) ?? []).map((l) => ({
          evidenceLegacyId: l.evidenceId,
          stance: l.stance as HypothesisEvidenceStance,
          notes: l.notes,
        })),
      })),
      reviews: reviewRows.map((r) => ({
        ...conflictIdentity(r),
        status: r.status as InconsistencyStatus,
        reviewNotes: r.reviewNotes,
        evidenceLegacyIds: r.supportingEvidenceIds ?? [],
        reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      })),
    };

    const checksumSha256 = computeBackupChecksum(payload);
    const exportedAt = new Date().toISOString();

    await this.auditService.record({
      investigationId,
      actorId: userId,
      actionType: 'investigation.backed_up',
      targetType: 'investigation',
      targetId: investigationId,
      afterState: {
        checksumSha256,
        evidenceCount: payload.evidence.length,
        entityCount: payload.entities.length,
        eventCount: payload.events.length,
        hypothesisCount: payload.hypotheses.length,
      },
      metadata: { investigationTitle: detail.title },
    });

    return {
      format: 'obscura.investigation.backup',
      version: 1,
      exportedAt,
      checksumSha256,
      payload,
    };
  }

  async restoreBackup(
    userId: string,
    archive: RestoreBackupInput,
    rawPayloadForChecksum?: unknown,
  ): Promise<InvestigationDetail> {
    // 1. Verify cryptographic checksum over canonical raw payload before modifying database state
    const expectedHex = computeBackupChecksum(rawPayloadForChecksum ?? archive.payload);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(archive.checksumSha256.toLowerCase(), 'hex');
    if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      throw new BadRequestError(
        'This backup was changed or damaged after it was made, so nothing was restored.',
      );
    }

    const user = await this.getUserPublic(userId);
    const { payload } = archive;
    const restoredTitle = payload.investigation.title.includes('(Restored)')
      ? payload.investigation.title
      : `${payload.investigation.title} (Restored)`.slice(0, 160);

    const evIdMap = new Map<string, string>();
    const restoredInvId = await this.database.db.transaction(async (tx) => {
      const [inv] = await tx
        .insert(investigations)
        .values({
          ownerId: userId,
          title: restoredTitle,
          description: payload.investigation.description,
          objectives: payload.investigation.objectives,
          category: payload.investigation.category,
          status: payload.investigation.status === 'archived' ? 'active' : payload.investigation.status,
          priority: payload.investigation.priority,
          progress: payload.investigation.progress,
          isDemo: false, // Restored user copies are never treated as live demo targets
        })
        .returning();

      const invId = inv!.id;

      // Helper to upsert investigation-scoped tags
      const tagCache = new Map<string, string>();
      const getOrCreateTag = async (rawName: string, scoped: boolean): Promise<string> => {
        const norm = normalizeTagName(rawName);
        const cacheKey = `${scoped ? invId : 'global'}:${norm}`;
        const cached = tagCache.get(cacheKey);
        if (cached) return cached;
        if (!scoped) {
          const [existing] = await tx
            .select({ id: tags.id })
            .from(tags)
            .where(
              and(eq(tags.ownerId, userId), isNull(tags.investigationId), eq(tags.normalizedName, norm)),
            )
            .limit(1);
          if (existing) {
            tagCache.set(cacheKey, existing.id);
            return existing.id;
          }
        }
        const [inserted] = await tx
          .insert(tags)
          .values({
            ownerId: userId,
            investigationId: scoped ? invId : null,
            name: rawName,
            normalizedName: norm,
            color: deterministicTagColor(rawName),
          })
          .returning({ id: tags.id });
        tagCache.set(cacheKey, inserted!.id);
        return inserted!.id;
      };

      for (const tName of deduplicateTags(payload.investigation.tags)) {
        const tagId = await getOrCreateTag(tName, false);
        await tx
          .insert(investigationTags)
          .values({ investigationId: invId, tagId })
          .onConflictDoNothing();
      }

      if (payload.notes.length > 0) {
        await tx.insert(investigationNotes).values(
          payload.notes.map((n) => ({
            investigationId: invId,
            authorId: userId,
            title: n.title,
            content: n.content,
            epistemicLabel: n.epistemicLabel,
          })),
        );
      }

      // Restore evidence with fresh UUID mapping
      for (const ev of payload.evidence) {
        const [insEv] = await tx
          .insert(evidence)
          .values({
            investigationId: invId,
            createdBy: userId,
            evidenceType: ev.evidenceType,
            title: ev.title,
            description: ev.description,
            source: ev.source,
            originalFilename: ev.originalFilename,
            storageKey: null,
            fileSize: ev.fileSize,
            mimeType: ev.mimeType,
            sha256Hash: ev.sha256Hash,
            notes: ev.notes,
            provenance: { ...ev.provenance, restoredFromBackup: true },
            processingStatus: ev.processingStatus,
          })
          .returning({ id: evidence.id });

        const newEvId = insEv!.id;
        evIdMap.set(ev.legacyId, newEvId);

        await tx.insert(evidenceVersions).values({
          evidenceId: newEvId,
          versionNumber: 1,
          sha256Hash: ev.sha256Hash,
          storageKey: null,
          fileSize: ev.fileSize,
          mimeType: ev.mimeType,
          changeReason: 'Restored from a backup',
          createdBy: userId,
        });

        if (ev.extractedContents.length > 0) {
          await tx.insert(extractedContents).values(
            ev.extractedContents.map((x) => ({
              evidenceId: newEvId,
              processorName: x.processorName,
              contentType: x.contentType,
              extractedText: x.extractedText,
              metadata: x.metadata,
              status: x.status,
            })),
          );
        }

        for (const tName of deduplicateTags(ev.tags)) {
          const tagId = await getOrCreateTag(tName, true);
          await tx
            .insert(evidenceTags)
            .values({ evidenceId: newEvId, tagId })
            .onConflictDoNothing();
        }
      }

      // Restore entities + evidence_entities links
      const entIdMap = new Map<string, string>();
      for (const ent of payload.entities) {
        const [insEnt] = await tx
          .insert(entities)
          .values({
            investigationId: invId,
            entityType: ent.entityType,
            name: ent.name,
            aliases: ent.aliases,
            description: ent.description,
            attributes: ent.attributes,
            confidence: ent.confidence,
            sourceReliability: ent.sourceReliability,
            pinned: ent.pinned,
            graphX: ent.graphX,
            graphY: ent.graphY,
            createdBy: userId,
          })
          .returning({ id: entities.id });

        const newEntId = insEnt!.id;
        entIdMap.set(ent.legacyId, newEntId);

        for (const tName of deduplicateTags(ent.tags)) {
          const tagId = await getOrCreateTag(tName, true);
          await tx
            .insert(entityTags)
            .values({ entityId: newEntId, tagId })
            .onConflictDoNothing();
        }

        for (const oldEvId of ent.linkedEvidenceLegacyIds) {
          const mappedEvId = evIdMap.get(oldEvId);
          if (mappedEvId) {
            await tx
              .insert(evidenceEntities)
              .values({ evidenceId: mappedEvId, entityId: newEntId })
              .onConflictDoNothing();
          }
        }
      }

      // Restore relationships
      for (const rel of payload.relationships) {
        const srcId = entIdMap.get(rel.sourceEntityLegacyId);
        const tgtId = entIdMap.get(rel.targetEntityLegacyId);
        if (!srcId || !tgtId || srcId === tgtId) continue;

        const mappedEvIds = rel.supportingEvidenceLegacyIds
          .map((id) => evIdMap.get(id))
          .filter((id): id is string => Boolean(id));

        await tx.insert(relationships).values({
          investigationId: invId,
          sourceEntityId: srcId,
          targetEntityId: tgtId,
          relationshipType: rel.relationshipType,
          description: rel.description,
          directionality: rel.directionality,
          confidence: rel.confidence,
          assessmentStatus: rel.assessmentStatus,
          provenance: rel.provenance,
          notes: rel.notes,
          supportingEvidenceIds: mappedEvIds,
          createdBy: userId,
        });
      }

      // Restore timeline events + evidence_events links
      const evtIdMap = new Map<string, string>();
      for (const evt of payload.events) {
        const mappedEntIds = evt.associatedEntityLegacyIds
          .map((id) => entIdMap.get(id))
          .filter((id): id is string => Boolean(id));
        const mappedEvIds = evt.supportingEvidenceLegacyIds
          .map((id) => evIdMap.get(id))
          .filter((id): id is string => Boolean(id));

        const [insEvt] = await tx
          .insert(events)
          .values({
            investigationId: invId,
            title: evt.title,
            description: evt.description,
            category: evt.category,
            startTimestamp: evt.startTimestamp ? new Date(evt.startTimestamp) : null,
            endTimestamp: evt.endTimestamp ? new Date(evt.endTimestamp) : null,
            rawDateText: evt.rawDateText,
            timezone: evt.timezone,
            timestampPrecision: evt.timestampPrecision,
            location: evt.location,
            associatedEntityIds: mappedEntIds,
            supportingEvidenceIds: mappedEvIds,
            sourceReliability: evt.sourceReliability,
            confidence: evt.confidence,
            notes: evt.notes,
            createdBy: userId,
          })
          .returning({ id: events.id });

        const newEvtId = insEvt!.id;
        evtIdMap.set(evt.legacyId, newEvtId);

        for (const evId of mappedEvIds) {
          await tx
            .insert(evidenceEvents)
            .values({ evidenceId: evId, eventId: newEvtId })
            .onConflictDoNothing();
        }
      }

      // Restore custom rules
      if (payload.customRules.length > 0) {
        await tx.insert(analysisRules).values(
          payload.customRules.map((r) => ({
            investigationId: invId,
            createdBy: userId,
            name: r.name,
            description: r.description,
            ruleKind: r.ruleKind,
            severity: r.severity,
            enabled: r.enabled,
            config: r.config as Record<string, unknown>,
            falsePositiveGuidance: r.falsePositiveGuidance,
          })),
        );
      }

      // Restore hypotheses + hypothesis_evidence links
      for (const hyp of payload.hypotheses) {
        const mappedEntIds = hyp.relatedEntityLegacyIds
          .map((id) => entIdMap.get(id))
          .filter((id): id is string => Boolean(id));
        const mappedEvtIds = hyp.relatedEventLegacyIds
          .map((id) => evtIdMap.get(id))
          .filter((id): id is string => Boolean(id));

        const validLinks = hyp.evidenceLinks
          .map((l) => ({
            evidenceId: evIdMap.get(l.evidenceLegacyId),
            stance: l.stance,
            notes: l.notes,
          }))
          .filter((l): l is { evidenceId: string; stance: HypothesisEvidenceStance; notes: string } =>
            Boolean(l.evidenceId),
          );

        const rev1 = buildHypothesisRevisionEntry({
          previousRevisions: [],
          beforeState: null,
          afterState: { title: hyp.title, status: hyp.status },
          actorId: userId,
          actorName: user.displayName,
          explicitSummary: 'Restored from a backup',
          snapshot: {
            title: hyp.title,
            status: hyp.status,
            epistemicCategory: hyp.epistemicCategory,
            assumptionsCount: hyp.assumptions.length,
            unresolvedQuestionsCount: hyp.unresolvedQuestions.length,
            supportingEvidenceCount: validLinks.filter((l) => l.stance === 'supports').length,
            contradictingEvidenceCount: validLinks.filter((l) => l.stance === 'contradicts').length,
            investigatorAssessment: hyp.investigatorAssessment,
          },
        });

        const [insHyp] = await tx
          .insert(hypotheses)
          .values({
            investigationId: invId,
            title: hyp.title,
            description: hyp.description,
            status: hyp.status,
            epistemicCategory: hyp.epistemicCategory,
            assumptions: hyp.assumptions,
            unresolvedQuestions: hyp.unresolvedQuestions,
            relatedEntityIds: mappedEntIds,
            relatedEventIds: mappedEvtIds,
            investigatorAssessment: hyp.investigatorAssessment,
            revisionHistory: [rev1 as unknown as Record<string, unknown>],
            createdBy: userId,
          })
          .returning({ id: hypotheses.id });

        if (validLinks.length > 0) {
          await tx
            .insert(hypothesisEvidence)
            .values(
              validLinks.map((l) => ({
                hypothesisId: insHyp!.id,
                evidenceId: l.evidenceId,
                stance: l.stance,
                notes: l.notes,
                createdBy: userId,
              })),
            )
            .onConflictDoNothing();
        }
      }

      await this.auditService.record(
        {
          investigationId: invId,
          actorId: userId,
          actionType: 'investigation.restored',
          targetType: 'investigation',
          targetId: invId,
          afterState: {
            title: restoredTitle,
            verifiedChecksum: archive.checksumSha256,
            evidenceCount: payload.evidence.length,
            entityCount: payload.entities.length,
            eventCount: payload.events.length,
            hypothesisCount: payload.hypotheses.length,
          },
          metadata: { investigationTitle: restoredTitle },
        },
        tx,
      );

      return invId;
    });

    // The case itself is safely back by now. If this check fails it can be run again by hand.
    try {
      await this.analysisService.runAnalysis(userId, restoredInvId);
      await this.restoreReviews(userId, restoredInvId, payload.reviews, evIdMap);
    } catch (err) {
      console.error('Checking a restored case for conflicts failed', err);
    }

    return this.investigationService.getById(userId, restoredInvId);
  }

  private async restoreReviews(
    userId: string,
    investigationId: string,
    reviews: RestoreBackupInput['payload']['reviews'],
    evIdMap: ReadonlyMap<string, string>,
  ): Promise<void> {
    if (reviews.length === 0) return;
    const db = this.database.db;
    const found = await db
      .select()
      .from(inconsistencies)
      .where(eq(inconsistencies.investigationId, investigationId));
    for (const review of reviews) {
      const key = identityKey(review);
      const matches = found.filter((row) => identityKey(conflictIdentity(row)) === key);
      const sameReviews = reviews.filter((other) => identityKey(other) === key);
      // Records with equal names can make two conflicts look alike. Rather no decision than a
      // decision on the wrong one.
      if (matches.length !== 1 || sameReviews.length !== 1) continue;
      await db
        .update(inconsistencies)
        .set({
          status: review.status,
          reviewNotes: review.reviewNotes,
          supportingEvidenceIds: review.evidenceLegacyIds
            .map((id) => evIdMap.get(id))
            .filter((id): id is string => Boolean(id)),
          reviewedBy: userId,
          reviewedAt: review.reviewedAt ? new Date(review.reviewedAt) : new Date(),
        })
        .where(eq(inconsistencies.id, matches[0]!.id));
    }
  }
}
