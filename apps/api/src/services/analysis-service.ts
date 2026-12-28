import {
  getBuiltInRuleDescriptors,
  runContradictionAnalysis,
  type ContradictionAnalysisInput,
} from '@obscura/core';
import {
  analysisRules,
  and,
  desc,
  entities,
  eq,
  events,
  evidence,
  evidenceEntities,
  evidenceEvents,
  extractedContents,
  inArray,
  inconsistencies,
  investigationNotes,
  investigations,
  relationships,
  users,
  type ObscuraDatabase,
} from '@obscura/database';
import type {
  AffectedRecordRef,
  AnalysisRunResult,
  CreateCustomRuleInput,
  CustomAnalysisRuleRecord,
  CustomRuleConfig,
  CustomRuleKind,
  DifferingFieldComparison,
  EntityType,
  EventCategory,
  EvidenceType,
  InconsistencyRecord,
  InconsistencySeverity,
  InconsistencyStatus,
  InvestigationAnalysisPayload,
  ListInconsistenciesQuery,
  RelationshipDirectionality,
  RelationshipType,
  ReviewInconsistencyInput,
  SupportingEvidenceRef,
  TimestampPrecision,
  UpdateCustomRuleInput,
} from '@obscura/shared';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/http-errors.js';
import type { AuditService } from './audit-service.js';

const SEVERITY_ORDER: Record<InconsistencySeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export class AnalysisService {
  constructor(
    private readonly database: ObscuraDatabase,
    private readonly auditService: AuditService,
  ) {}

  private async assertInvestigationOwned(
    userId: string,
    investigationId: string,
  ): Promise<{ id: string; title: string }> {
    const [inv] = await this.database.db
      .select({ id: investigations.id, ownerId: investigations.ownerId, title: investigations.title })
      .from(investigations)
      .where(eq(investigations.id, investigationId))
      .limit(1);

    if (!inv) throw new NotFoundError('This case does not exist, or was deleted.');
    if (inv.ownerId !== userId) {
      throw new ForbiddenError('You cannot open this case.');
    }
    return { id: inv.id, title: inv.title };
  }

  private async hydrateInconsistencies(
    rows: Array<{
      inc: typeof inconsistencies.$inferSelect;
      investigationTitle: string;
      reviewedByName: string | null;
    }>,
  ): Promise<InconsistencyRecord[]> {
    if (rows.length === 0) return [];

    const allEvIds = Array.from(
      new Set(rows.flatMap((r) => r.inc.supportingEvidenceIds ?? [])),
    );

    const evidenceMap = new Map<string, SupportingEvidenceRef>();
    if (allEvIds.length > 0) {
      const evRows = await this.database.db
        .select({
          id: evidence.id,
          title: evidence.title,
          evidenceType: evidence.evidenceType,
          originalFilename: evidence.originalFilename,
        })
        .from(evidence)
        .where(inArray(evidence.id, allEvIds));

      for (const ev of evRows) {
        evidenceMap.set(ev.id, {
          id: ev.id,
          title: ev.title,
          evidenceType: ev.evidenceType as EvidenceType,
          originalFilename: ev.originalFilename,
        });
      }
    }

    const hydrated: InconsistencyRecord[] = rows.map(({ inc, investigationTitle, reviewedByName }) => {
      const evIds = (inc.supportingEvidenceIds ?? []).filter((id) => evidenceMap.has(id));
      return {
        id: inc.id,
        investigationId: inc.investigationId,
        investigationTitle,
        fingerprint: inc.fingerprint,
        ruleId: inc.ruleId,
        ruleName: inc.ruleName,
        severity: inc.severity as InconsistencySeverity,
        status: inc.status as InconsistencyStatus,
        summary: inc.summary,
        explanation: inc.explanation,
        falsePositiveConsiderations: inc.falsePositiveConsiderations ?? '',
        affectedRecords: (inc.affectedRecords ?? []) as unknown as AffectedRecordRef[],
        differingFields: (inc.differingFields ?? []) as unknown as DifferingFieldComparison[],
        supportingEvidenceIds: evIds,
        supportingEvidence: evIds
          .map((id) => evidenceMap.get(id))
          .filter((item): item is SupportingEvidenceRef => Boolean(item)),
        reviewNotes: inc.reviewNotes ?? '',
        reviewedBy: inc.reviewedBy,
        reviewedByName,
        reviewedAt: inc.reviewedAt ? inc.reviewedAt.toISOString() : null,
        detectedAt: inc.detectedAt.toISOString(),
      };
    });

    // Deterministic sort: unresolved first -> severity desc -> detectedAt desc
    hydrated.sort((a, b) => {
      const statusWeight = (s: InconsistencyStatus) =>
        s === 'unresolved' ? 0 : s === 'confirmed' ? 1 : 2;
      const stDiff = statusWeight(a.status) - statusWeight(b.status);
      if (stDiff !== 0) return stDiff;
      const sevDiff = SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity];
      if (sevDiff !== 0) return sevDiff;
      return b.detectedAt.localeCompare(a.detectedAt);
    });

    return hydrated;
  }

  private mapRuleRow(row: typeof analysisRules.$inferSelect): CustomAnalysisRuleRecord {
    return {
      id: row.id,
      investigationId: row.investigationId,
      createdBy: row.createdBy,
      name: row.name,
      description: row.description,
      ruleKind: row.ruleKind as CustomRuleKind,
      severity: row.severity as InconsistencySeverity,
      enabled: row.enabled,
      config: (row.config ?? {}) as CustomRuleConfig,
      falsePositiveGuidance: row.falsePositiveGuidance ?? '',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getInvestigationAnalysis(
    userId: string,
    investigationId: string,
  ): Promise<InvestigationAnalysisPayload> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;

    const [incRows, ruleRows, evRows] = await Promise.all([
      db
        .select({
          inc: inconsistencies,
          reviewedByName: users.displayName,
        })
        .from(inconsistencies)
        .leftJoin(users, eq(inconsistencies.reviewedBy, users.id))
        .where(eq(inconsistencies.investigationId, investigationId))
        .orderBy(desc(inconsistencies.detectedAt)),
      db
        .select()
        .from(analysisRules)
        .where(eq(analysisRules.investigationId, investigationId))
        .orderBy(desc(analysisRules.createdAt)),
      db
        .select({
          id: evidence.id,
          title: evidence.title,
          evidenceType: evidence.evidenceType,
          originalFilename: evidence.originalFilename,
        })
        .from(evidence)
        .where(eq(evidence.investigationId, investigationId))
        .orderBy(desc(evidence.importedAt)),
    ]);

    const hydrated = await this.hydrateInconsistencies(
      incRows.map((r) => ({
        inc: r.inc,
        investigationTitle: inv.title,
        reviewedByName: r.reviewedByName,
      })),
    );

    return {
      investigationId: inv.id,
      investigationTitle: inv.title,
      inconsistencies: hydrated,
      customRules: ruleRows.map((r) => this.mapRuleRow(r)),
      builtInRules: getBuiltInRuleDescriptors(),
      availableEvidence: evRows.map((e) => ({
        id: e.id,
        title: e.title,
        evidenceType: e.evidenceType as EvidenceType,
        originalFilename: e.originalFilename,
      })),
    };
  }

  async listInconsistencies(
    userId: string,
    query: ListInconsistenciesQuery,
  ): Promise<InconsistencyRecord[]> {
    const db = this.database.db;
    const conditions = [eq(investigations.ownerId, userId)];

    if (query.investigationId) {
      await this.assertInvestigationOwned(userId, query.investigationId);
      conditions.push(eq(inconsistencies.investigationId, query.investigationId));
    }
    if (query.status !== 'all') {
      conditions.push(eq(inconsistencies.status, query.status));
    }
    if (query.severity !== 'all') {
      conditions.push(eq(inconsistencies.severity, query.severity));
    }
    if (query.ruleId && query.ruleId.trim()) {
      conditions.push(eq(inconsistencies.ruleId, query.ruleId.trim()));
    }

    const rows = await db
      .select({
        inc: inconsistencies,
        investigationTitle: investigations.title,
        reviewedByName: users.displayName,
      })
      .from(inconsistencies)
      .innerJoin(investigations, eq(inconsistencies.investigationId, investigations.id))
      .leftJoin(users, eq(inconsistencies.reviewedBy, users.id))
      .where(and(...conditions))
      .orderBy(desc(inconsistencies.detectedAt));

    let hydrated = await this.hydrateInconsistencies(rows);

    if (query.search && query.search.trim()) {
      const needle = query.search.trim().toLowerCase();
      hydrated = hydrated.filter(
        (item) =>
          item.summary.toLowerCase().includes(needle) ||
          item.explanation.toLowerCase().includes(needle) ||
          item.ruleName.toLowerCase().includes(needle) ||
          item.reviewNotes.toLowerCase().includes(needle) ||
          item.affectedRecords.some((r) => r.label.toLowerCase().includes(needle)),
      );
    }

    return hydrated;
  }

  async runAnalysis(userId: string, investigationId: string): Promise<AnalysisRunResult> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;
    const startedAt = performance.now();

    const [
      entRows,
      evtRows,
      evRows,
      relRows,
      noteRows,
      ruleRows,
      evEntLinks,
      evEvtLinks,
      extRows,
    ] = await Promise.all([
      db.select().from(entities).where(eq(entities.investigationId, investigationId)),
      db.select().from(events).where(eq(events.investigationId, investigationId)),
      db.select().from(evidence).where(eq(evidence.investigationId, investigationId)),
      db.select().from(relationships).where(eq(relationships.investigationId, investigationId)),
      db
        .select()
        .from(investigationNotes)
        .where(eq(investigationNotes.investigationId, investigationId)),
      db
        .select()
        .from(analysisRules)
        .where(eq(analysisRules.investigationId, investigationId)),
      db
        .select({
          entityId: evidenceEntities.entityId,
          evidenceId: evidenceEntities.evidenceId,
        })
        .from(evidenceEntities)
        .innerJoin(evidence, eq(evidenceEntities.evidenceId, evidence.id))
        .where(eq(evidence.investigationId, investigationId)),
      db
        .select({
          eventId: evidenceEvents.eventId,
          evidenceId: evidenceEvents.evidenceId,
        })
        .from(evidenceEvents)
        .innerJoin(evidence, eq(evidenceEvents.evidenceId, evidence.id))
        .where(eq(evidence.investigationId, investigationId)),
      db
        .select({
          evidenceId: extractedContents.evidenceId,
          extractedText: extractedContents.extractedText,
        })
        .from(extractedContents)
        .innerJoin(evidence, eq(extractedContents.evidenceId, evidence.id))
        .where(eq(evidence.investigationId, investigationId)),
    ]);

    const evidenceByEntity = new Map<string, string[]>();
    for (const link of evEntLinks) {
      const list = evidenceByEntity.get(link.entityId) ?? [];
      list.push(link.evidenceId);
      evidenceByEntity.set(link.entityId, list);
    }

    const evidenceByEvent = new Map<string, string[]>();
    for (const link of evEvtLinks) {
      const list = evidenceByEvent.get(link.eventId) ?? [];
      list.push(link.evidenceId);
      evidenceByEvent.set(link.eventId, list);
    }

    const extractedByEvidence = new Map<string, string[]>();
    for (const row of extRows) {
      if (!row.extractedText) continue;
      const list = extractedByEvidence.get(row.evidenceId) ?? [];
      list.push(row.extractedText);
      extractedByEvidence.set(row.evidenceId, list);
    }

    const engineInput: ContradictionAnalysisInput = {
      entities: entRows.map((e) => ({
        id: e.id,
        entityType: e.entityType as EntityType,
        name: e.name,
        aliases: e.aliases ?? [],
        description: e.description,
        attributes: e.attributes ?? {},
        linkedEvidenceIds: evidenceByEntity.get(e.id) ?? [],
      })),
      events: evtRows.map((e) => ({
        id: e.id,
        title: e.title,
        description: e.description,
        category: e.category as EventCategory,
        startTimestamp: e.startTimestamp ? e.startTimestamp.toISOString() : null,
        endTimestamp: e.endTimestamp ? e.endTimestamp.toISOString() : null,
        rawDateText: e.rawDateText,
        timezone: e.timezone,
        timestampPrecision: e.timestampPrecision as TimestampPrecision,
        location: e.location,
        associatedEntityIds: e.associatedEntityIds ?? [],
        supportingEvidenceIds: Array.from(
          new Set([...(e.supportingEvidenceIds ?? []), ...(evidenceByEvent.get(e.id) ?? [])]),
        ),
        notes: e.notes,
      })),
      evidence: evRows.map((e) => ({
        id: e.id,
        title: e.title,
        evidenceType: e.evidenceType as EvidenceType,
        source: e.source,
        originalFilename: e.originalFilename,
        sha256Hash: e.sha256Hash,
        description: e.description,
        notes: e.notes,
        extractedTexts: extractedByEvidence.get(e.id) ?? [],
      })),
      relationships: relRows.map((r) => ({
        id: r.id,
        sourceEntityId: r.sourceEntityId,
        targetEntityId: r.targetEntityId,
        relationshipType: r.relationshipType as RelationshipType,
        directionality: r.directionality as RelationshipDirectionality,
        assessmentStatus: r.assessmentStatus,
        description: r.description,
        supportingEvidenceIds: r.supportingEvidenceIds ?? [],
      })),
      notes: noteRows.map((n) => ({
        id: n.id,
        title: n.title,
        content: n.content,
        epistemicLabel: n.epistemicLabel,
      })),
      customRules: ruleRows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        ruleKind: r.ruleKind as CustomRuleKind,
        severity: r.severity as InconsistencySeverity,
        enabled: r.enabled,
        config: (r.config ?? {}) as CustomRuleConfig,
        falsePositiveGuidance: r.falsePositiveGuidance ?? '',
      })),
    };

    const engineResult = runContradictionAnalysis(engineInput);

    let newlyCreated = 0;
    let preservedReviewed = 0;
    let staleUnresolvedRemoved = 0;
    const now = new Date();

    await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(inconsistencies)
        .where(eq(inconsistencies.investigationId, investigationId));

      const existingByFp = new Map<string, typeof inconsistencies.$inferSelect>();
      for (const row of existingRows) {
        if (row.fingerprint) {
          existingByFp.set(row.fingerprint, row);
        }
      }

      const activeFingerprints = new Set<string>();

      for (const candidate of engineResult.findings) {
        activeFingerprints.add(candidate.fingerprint);
        const existing = existingByFp.get(candidate.fingerprint);

        if (existing) {
          const mergedEvidenceIds = Array.from(
            new Set([
              ...(existing.supportingEvidenceIds ?? []),
              ...candidate.supportingEvidenceIds,
            ]),
          );
          if (existing.status !== 'unresolved') {
            preservedReviewed += 1;
          }
          await tx
            .update(inconsistencies)
            .set({
              ruleName: candidate.ruleName,
              severity: candidate.severity,
              summary: candidate.summary,
              explanation: candidate.explanation,
              falsePositiveConsiderations: candidate.falsePositiveConsiderations,
              affectedRecords: candidate.affectedRecords as unknown as Array<Record<string, unknown>>,
              differingFields: candidate.differingFields as unknown as Array<Record<string, unknown>>,
              supportingEvidenceIds: mergedEvidenceIds,
              detectedAt: now,
            })
            .where(eq(inconsistencies.id, existing.id));
        } else {
          newlyCreated += 1;
          await tx.insert(inconsistencies).values({
            investigationId,
            fingerprint: candidate.fingerprint,
            ruleId: candidate.ruleId,
            ruleName: candidate.ruleName,
            severity: candidate.severity,
            status: 'unresolved',
            summary: candidate.summary,
            explanation: candidate.explanation,
            falsePositiveConsiderations: candidate.falsePositiveConsiderations,
            affectedRecords: candidate.affectedRecords as unknown as Array<Record<string, unknown>>,
            differingFields: candidate.differingFields as unknown as Array<Record<string, unknown>>,
            supportingEvidenceIds: [...candidate.supportingEvidenceIds],
            detectedAt: now,
          });
        }
      }

      // Remove stale UNRESOLVED findings that no longer apply after case edits,
      // while keeping all analyst-reviewed (confirmed/dismissed) records intact for auditability.
      const staleIds = existingRows
        .filter((row) => row.status === 'unresolved' && !activeFingerprints.has(row.fingerprint))
        .map((row) => row.id);

      if (staleIds.length > 0) {
        staleUnresolvedRemoved = staleIds.length;
        await tx.delete(inconsistencies).where(inArray(inconsistencies.id, staleIds));
      }

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'analysis.executed',
          targetType: 'investigation',
          targetId: investigationId,
          afterState: {
            rulesEvaluated: engineResult.rulesEvaluated,
            customRulesEvaluated: engineResult.customRulesEvaluated,
            totalDetected: engineResult.findings.length,
            newlyCreated,
            preservedReviewed,
            staleUnresolvedRemoved,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );
    });

    const refreshed = await this.getInvestigationAnalysis(userId, investigationId);
    const durationMs = Number((performance.now() - startedAt).toFixed(2));

    return {
      investigationId: inv.id,
      executedAt: now.toISOString(),
      durationMs,
      rulesEvaluated: engineResult.rulesEvaluated,
      customRulesEvaluated: engineResult.customRulesEvaluated,
      totalDetected: engineResult.findings.length,
      newlyCreated,
      preservedReviewed,
      staleUnresolvedRemoved,
      inconsistencies: refreshed.inconsistencies,
    };
  }

  async reviewInconsistency(
    userId: string,
    investigationId: string,
    inconsistencyId: string,
    input: ReviewInconsistencyInput,
  ): Promise<InconsistencyRecord> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;

    const [existing] = await db
      .select()
      .from(inconsistencies)
      .where(
        and(
          eq(inconsistencies.id, inconsistencyId),
          eq(inconsistencies.investigationId, investigationId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError('This conflict no longer exists. Check for conflicts again.');
    }

    let nextEvidenceIds = existing.supportingEvidenceIds ?? [];
    if (input.supportingEvidenceIds !== undefined) {
      const uniqueIds = Array.from(new Set(input.supportingEvidenceIds));
      if (uniqueIds.length > 0) {
        const validRows = await db
          .select({ id: evidence.id })
          .from(evidence)
          .where(
            and(eq(evidence.investigationId, investigationId), inArray(evidence.id, uniqueIds)),
          );
        if (validRows.length !== uniqueIds.length) {
          throw new BadRequestError(
            'Some of this evidence is not in this case.',
          );
        }
      }
      nextEvidenceIds = uniqueIds;
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(inconsistencies)
        .set({
          status: input.status,
          reviewNotes: input.reviewNotes,
          supportingEvidenceIds: nextEvidenceIds,
          reviewedBy: input.status === 'unresolved' && !input.reviewNotes ? null : userId,
          reviewedAt: input.status === 'unresolved' && !input.reviewNotes ? null : now,
        })
        .where(eq(inconsistencies.id, inconsistencyId));

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'inconsistency.reviewed',
          targetType: 'inconsistency',
          targetId: inconsistencyId,
          beforeState: {
            status: existing.status,
            reviewNotes: existing.reviewNotes,
            supportingEvidenceCount: (existing.supportingEvidenceIds ?? []).length,
          },
          afterState: {
            status: input.status,
            reviewNotes: input.reviewNotes,
            supportingEvidenceCount: nextEvidenceIds.length,
          },
          metadata: {
            investigationTitle: inv.title,
            ruleId: existing.ruleId,
            summary: existing.summary,
          },
        },
        tx,
      );
    });

    const [updatedRow] = await db
      .select({
        inc: inconsistencies,
        reviewedByName: users.displayName,
      })
      .from(inconsistencies)
      .leftJoin(users, eq(inconsistencies.reviewedBy, users.id))
      .where(eq(inconsistencies.id, inconsistencyId))
      .limit(1);

    const [hydrated] = await this.hydrateInconsistencies([
      {
        inc: updatedRow!.inc,
        investigationTitle: inv.title,
        reviewedByName: updatedRow!.reviewedByName,
      },
    ]);
    return hydrated!;
  }

  async createCustomRule(
    userId: string,
    investigationId: string,
    input: CreateCustomRuleInput,
  ): Promise<CustomAnalysisRuleRecord> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;

    const inserted = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(analysisRules)
        .values({
          investigationId,
          createdBy: userId,
          name: input.name,
          description: input.description,
          ruleKind: input.ruleKind,
          severity: input.severity,
          enabled: input.enabled,
          config: input.config as Record<string, unknown>,
          falsePositiveGuidance: input.falsePositiveGuidance,
        })
        .returning();

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'rule.created',
          targetType: 'analysis_rule',
          targetId: row!.id,
          afterState: {
            name: row!.name,
            ruleKind: row!.ruleKind,
            severity: row!.severity,
            enabled: row!.enabled,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );

      return row!;
    });

    return this.mapRuleRow(inserted);
  }

  async updateCustomRule(
    userId: string,
    investigationId: string,
    ruleId: string,
    input: UpdateCustomRuleInput,
  ): Promise<CustomAnalysisRuleRecord> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;

    const [existing] = await db
      .select()
      .from(analysisRules)
      .where(and(eq(analysisRules.id, ruleId), eq(analysisRules.investigationId, investigationId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundError('This rule no longer exists.');
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(analysisRules)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.severity !== undefined ? { severity: input.severity } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.config !== undefined ? { config: input.config as Record<string, unknown> } : {}),
          ...(input.falsePositiveGuidance !== undefined
            ? { falsePositiveGuidance: input.falsePositiveGuidance }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(analysisRules.id, ruleId))
        .returning();

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'rule.updated',
          targetType: 'analysis_rule',
          targetId: ruleId,
          beforeState: {
            name: existing.name,
            severity: existing.severity,
            enabled: existing.enabled,
          },
          afterState: {
            name: row!.name,
            severity: row!.severity,
            enabled: row!.enabled,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );

      return row!;
    });

    return this.mapRuleRow(updated);
  }

  async deleteCustomRule(
    userId: string,
    investigationId: string,
    ruleId: string,
  ): Promise<void> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;

    const [existing] = await db
      .select()
      .from(analysisRules)
      .where(and(eq(analysisRules.id, ruleId), eq(analysisRules.investigationId, investigationId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundError('This rule no longer exists.');
    }

    await db.transaction(async (tx) => {
      await tx.delete(analysisRules).where(eq(analysisRules.id, ruleId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'rule.deleted',
          targetType: 'analysis_rule',
          targetId: ruleId,
          beforeState: {
            name: existing.name,
            ruleKind: existing.ruleKind,
            severity: existing.severity,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );
    });
  }
}
