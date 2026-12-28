import { buildHypothesisRevisionEntry } from '@obscura/core';
import {
  and,
  auditEvents,
  desc,
  entities,
  eq,
  events,
  evidence,
  hypotheses,
  hypothesisEvidence,
  inArray,
  investigations,
  users,
  type ObscuraDatabase,
} from '@obscura/database';
import type {
  AuditActionType,
  AuditEventRecord,
  AuditTargetType,
  CreateHypothesisInput,
  EntityType,
  EpistemicLabel,
  EvidenceType,
  HypothesisDetail,
  HypothesisEvidenceLinkRecord,
  HypothesisEvidenceStance,
  HypothesisRecord,
  HypothesisRevisionRecord,
  HypothesisStatus,
  InvestigationHypothesesPayload,
  LinkHypothesisEvidenceInput,
  LinkedEntityRef,
  LinkedEventRef,
  ListHypothesesQuery,
  SupportingEvidenceRef,
  UpdateHypothesisInput,
} from '@obscura/shared';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/http-errors.js';
import type { AuditService } from './audit-service.js';

export class HypothesisService {
  constructor(
    private readonly database: ObscuraDatabase,
    private readonly auditService: AuditService,
  ) {}

  private async assertInvestigationOwned(
    userId: string,
    investigationId: string,
  ): Promise<{ id: string; title: string; ownerName: string }> {
    const [row] = await this.database.db
      .select({
        id: investigations.id,
        ownerId: investigations.ownerId,
        title: investigations.title,
        ownerName: users.displayName,
      })
      .from(investigations)
      .innerJoin(users, eq(investigations.ownerId, users.id))
      .where(eq(investigations.id, investigationId))
      .limit(1);

    if (!row) throw new NotFoundError('This case does not exist, or was deleted.');
    if (row.ownerId !== userId) {
      throw new ForbiddenError('You cannot open this case.');
    }
    return { id: row.id, title: row.title, ownerName: row.ownerName };
  }

  private async validateLinkedIds(
    investigationId: string,
    entityIds: string[],
    eventIds: string[],
  ): Promise<{ uniqueEntityIds: string[]; uniqueEventIds: string[] }> {
    const db = this.database.db;
    const uniqueEntityIds = Array.from(new Set(entityIds));
    const uniqueEventIds = Array.from(new Set(eventIds));

    if (uniqueEntityIds.length > 0) {
      const rows = await db
        .select({ id: entities.id })
        .from(entities)
        .where(
          and(eq(entities.investigationId, investigationId), inArray(entities.id, uniqueEntityIds)),
        );
      if (rows.length !== uniqueEntityIds.length) {
        throw new BadRequestError('Some of these people or things are not in this case.');
      }
    }

    if (uniqueEventIds.length > 0) {
      const rows = await db
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.investigationId, investigationId), inArray(events.id, uniqueEventIds)));
      if (rows.length !== uniqueEventIds.length) {
        throw new BadRequestError('Some of these events are not in this case.');
      }
    }

    return { uniqueEntityIds, uniqueEventIds };
  }

  private async hydrateHypotheses(
    rows: Array<{
      hyp: typeof hypotheses.$inferSelect;
      investigationTitle: string;
      createdByName: string | null;
    }>,
  ): Promise<HypothesisRecord[]> {
    if (rows.length === 0) return [];
    const db = this.database.db;

    const hypIds = rows.map((r) => r.hyp.id);
    const allEntityIds = Array.from(new Set(rows.flatMap((r) => r.hyp.relatedEntityIds ?? [])));
    const allEventIds = Array.from(new Set(rows.flatMap((r) => r.hyp.relatedEventIds ?? [])));

    const [linkRows, entRows, evtRows] = await Promise.all([
      db
        .select({
          hypothesisId: hypothesisEvidence.hypothesisId,
          evidenceId: hypothesisEvidence.evidenceId,
          stance: hypothesisEvidence.stance,
          notes: hypothesisEvidence.notes,
          createdBy: hypothesisEvidence.createdBy,
          createdByName: users.displayName,
          createdAt: hypothesisEvidence.createdAt,
          title: evidence.title,
          evidenceType: evidence.evidenceType,
          originalFilename: evidence.originalFilename,
        })
        .from(hypothesisEvidence)
        .innerJoin(evidence, eq(hypothesisEvidence.evidenceId, evidence.id))
        .leftJoin(users, eq(hypothesisEvidence.createdBy, users.id))
        .where(inArray(hypothesisEvidence.hypothesisId, hypIds))
        .orderBy(desc(hypothesisEvidence.createdAt)),
      allEntityIds.length > 0
        ? db
            .select({
              id: entities.id,
              entityType: entities.entityType,
              name: entities.name,
              description: entities.description,
            })
            .from(entities)
            .where(inArray(entities.id, allEntityIds))
        : Promise.resolve([]),
      allEventIds.length > 0
        ? db
            .select({
              id: events.id,
              title: events.title,
              category: events.category,
              startTimestamp: events.startTimestamp,
              rawDateText: events.rawDateText,
            })
            .from(events)
            .where(inArray(events.id, allEventIds))
        : Promise.resolve([]),
    ]);

    const linksByHyp = new Map<string, HypothesisEvidenceLinkRecord[]>();
    for (const row of linkRows) {
      const list = linksByHyp.get(row.hypothesisId) ?? [];
      list.push({
        evidenceId: row.evidenceId,
        title: row.title,
        evidenceType: row.evidenceType as EvidenceType,
        originalFilename: row.originalFilename,
        stance: row.stance as HypothesisEvidenceStance,
        notes: row.notes,
        createdBy: row.createdBy,
        createdByName: row.createdByName,
        createdAt: row.createdAt.toISOString(),
      });
      linksByHyp.set(row.hypothesisId, list);
    }

    const entMap = new Map<string, LinkedEntityRef>(
      entRows.map((e) => [
        e.id,
        {
          id: e.id,
          entityType: e.entityType as EntityType,
          name: e.name,
          description: e.description,
        },
      ]),
    );

    const evtMap = new Map<string, LinkedEventRef>(
      evtRows.map((e) => [
        e.id,
        {
          id: e.id,
          title: e.title,
          category: e.category,
          startTimestamp: e.startTimestamp ? e.startTimestamp.toISOString() : null,
          rawDateText: e.rawDateText,
        },
      ]),
    );

    return rows.map(({ hyp, investigationTitle, createdByName }) => {
      const entIds = (hyp.relatedEntityIds ?? []).filter((id) => entMap.has(id));
      const evtIds = (hyp.relatedEventIds ?? []).filter((id) => evtMap.has(id));
      return {
        id: hyp.id,
        investigationId: hyp.investigationId,
        investigationTitle,
        title: hyp.title,
        description: hyp.description,
        status: hyp.status as HypothesisStatus,
        epistemicCategory: hyp.epistemicCategory as EpistemicLabel,
        assumptions: hyp.assumptions ?? [],
        unresolvedQuestions: hyp.unresolvedQuestions ?? [],
        relatedEntityIds: entIds,
        relatedEntities: entIds
          .map((id) => entMap.get(id))
          .filter((item): item is LinkedEntityRef => Boolean(item)),
        relatedEventIds: evtIds,
        relatedEvents: evtIds
          .map((id) => evtMap.get(id))
          .filter((item): item is LinkedEventRef => Boolean(item)),
        evidenceLinks: linksByHyp.get(hyp.id) ?? [],
        investigatorAssessment: hyp.investigatorAssessment,
        revisionHistory: (hyp.revisionHistory ?? []) as unknown as HypothesisRevisionRecord[],
        createdBy: hyp.createdBy,
        createdByName,
        createdAt: hyp.createdAt.toISOString(),
        updatedAt: hyp.updatedAt.toISOString(),
      };
    });
  }

  async getInvestigationHypotheses(
    userId: string,
    investigationId: string,
  ): Promise<InvestigationHypothesesPayload> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;

    const [hypRows, evRows, entRows, evtRows] = await Promise.all([
      db
        .select({
          hyp: hypotheses,
          createdByName: users.displayName,
        })
        .from(hypotheses)
        .leftJoin(users, eq(hypotheses.createdBy, users.id))
        .where(eq(hypotheses.investigationId, investigationId))
        .orderBy(desc(hypotheses.updatedAt)),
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
      db
        .select({
          id: entities.id,
          entityType: entities.entityType,
          name: entities.name,
          description: entities.description,
        })
        .from(entities)
        .where(eq(entities.investigationId, investigationId))
        .orderBy(desc(entities.updatedAt)),
      db
        .select({
          id: events.id,
          title: events.title,
          category: events.category,
          startTimestamp: events.startTimestamp,
          rawDateText: events.rawDateText,
        })
        .from(events)
        .where(eq(events.investigationId, investigationId))
        .orderBy(desc(events.updatedAt)),
    ]);

    const hydrated = await this.hydrateHypotheses(
      hypRows.map((r) => ({
        hyp: r.hyp,
        investigationTitle: inv.title,
        createdByName: r.createdByName,
      })),
    );

    return {
      investigationId: inv.id,
      investigationTitle: inv.title,
      hypotheses: hydrated,
      availableEvidence: evRows.map<SupportingEvidenceRef>((e) => ({
        id: e.id,
        title: e.title,
        evidenceType: e.evidenceType as EvidenceType,
        originalFilename: e.originalFilename,
      })),
      availableEntities: entRows.map<LinkedEntityRef>((e) => ({
        id: e.id,
        entityType: e.entityType as EntityType,
        name: e.name,
        description: e.description,
      })),
      availableEvents: evtRows.map<LinkedEventRef>((e) => ({
        id: e.id,
        title: e.title,
        category: e.category,
        startTimestamp: e.startTimestamp ? e.startTimestamp.toISOString() : null,
        rawDateText: e.rawDateText,
      })),
    };
  }

  async list(userId: string, query: ListHypothesesQuery): Promise<HypothesisRecord[]> {
    const db = this.database.db;
    const conditions = [eq(investigations.ownerId, userId)];

    if (query.investigationId) {
      await this.assertInvestigationOwned(userId, query.investigationId);
      conditions.push(eq(hypotheses.investigationId, query.investigationId));
    }
    if (query.status !== 'all') {
      conditions.push(eq(hypotheses.status, query.status));
    }
    if (query.epistemicCategory !== 'all') {
      conditions.push(eq(hypotheses.epistemicCategory, query.epistemicCategory));
    }

    const rows = await db
      .select({
        hyp: hypotheses,
        investigationTitle: investigations.title,
        createdByName: users.displayName,
      })
      .from(hypotheses)
      .innerJoin(investigations, eq(hypotheses.investigationId, investigations.id))
      .leftJoin(users, eq(hypotheses.createdBy, users.id))
      .where(and(...conditions))
      .orderBy(desc(hypotheses.updatedAt));

    let hydrated = await this.hydrateHypotheses(rows);

    if (query.search && query.search.trim()) {
      const needle = query.search.trim().toLowerCase();
      hydrated = hydrated.filter(
        (h) =>
          h.title.toLowerCase().includes(needle) ||
          h.description.toLowerCase().includes(needle) ||
          h.investigatorAssessment.toLowerCase().includes(needle) ||
          h.assumptions.some((a) => a.toLowerCase().includes(needle)) ||
          h.unresolvedQuestions.some((q) => q.toLowerCase().includes(needle)),
      );
    }

    return hydrated;
  }

  async getById(
    userId: string,
    investigationId: string,
    hypothesisId: string,
  ): Promise<HypothesisDetail> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const db = this.database.db;

    const [row] = await db
      .select({
        hyp: hypotheses,
        createdByName: users.displayName,
      })
      .from(hypotheses)
      .leftJoin(users, eq(hypotheses.createdBy, users.id))
      .where(
        and(eq(hypotheses.id, hypothesisId), eq(hypotheses.investigationId, investigationId)),
      )
      .limit(1);

    if (!row) throw new NotFoundError('This theory no longer exists.');

    const [hydrated] = await this.hydrateHypotheses([
      {
        hyp: row.hyp,
        investigationTitle: inv.title,
        createdByName: row.createdByName,
      },
    ]);

    const auditRows = await db
      .select({
        id: auditEvents.id,
        investigationId: auditEvents.investigationId,
        actorId: auditEvents.actorId,
        actorName: users.displayName,
        actionType: auditEvents.actionType,
        targetType: auditEvents.targetType,
        targetId: auditEvents.targetId,
        beforeState: auditEvents.beforeState,
        afterState: auditEvents.afterState,
        metadata: auditEvents.metadata,
        createdAt: auditEvents.createdAt,
      })
      .from(auditEvents)
      .leftJoin(users, eq(auditEvents.actorId, users.id))
      .where(
        and(
          eq(auditEvents.investigationId, investigationId),
          eq(auditEvents.targetType, 'hypothesis'),
          eq(auditEvents.targetId, hypothesisId),
        ),
      )
      .orderBy(desc(auditEvents.createdAt))
      .limit(30);

    const auditHistory: AuditEventRecord[] = auditRows.map((a) => ({
      id: a.id,
      investigationId: a.investigationId,
      investigationTitle: inv.title,
      actorId: a.actorId,
      actorName: a.actorName,
      actionType: a.actionType as AuditActionType,
      targetType: a.targetType as AuditTargetType,
      targetId: a.targetId,
      beforeState: a.beforeState,
      afterState: a.afterState,
      metadata: a.metadata ?? {},
      createdAt: a.createdAt.toISOString(),
    }));

    return {
      ...hydrated!,
      auditHistory,
    };
  }

  async create(
    userId: string,
    investigationId: string,
    input: CreateHypothesisInput,
  ): Promise<HypothesisDetail> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const { uniqueEntityIds, uniqueEventIds } = await this.validateLinkedIds(
      investigationId,
      input.relatedEntityIds,
      input.relatedEventIds,
    );

    const initialRevision = buildHypothesisRevisionEntry({
      previousRevisions: [],
      beforeState: null,
      afterState: {
        title: input.title,
        status: input.status,
        epistemicCategory: input.epistemicCategory,
        assumptions: input.assumptions,
        unresolvedQuestions: input.unresolvedQuestions,
      },
      actorId: userId,
      actorName: inv.ownerName,
      snapshot: {
        title: input.title,
        status: input.status,
        epistemicCategory: input.epistemicCategory,
        assumptionsCount: input.assumptions.length,
        unresolvedQuestionsCount: input.unresolvedQuestions.length,
        supportingEvidenceCount: 0,
        contradictingEvidenceCount: 0,
        investigatorAssessment: input.investigatorAssessment,
      },
    });

    const createdId = await this.database.db.transaction(async (tx) => {
      const now = new Date();
      const [inserted] = await tx
        .insert(hypotheses)
        .values({
          investigationId,
          title: input.title,
          description: input.description,
          status: input.status,
          epistemicCategory: input.epistemicCategory,
          assumptions: input.assumptions,
          unresolvedQuestions: input.unresolvedQuestions,
          relatedEntityIds: uniqueEntityIds,
          relatedEventIds: uniqueEventIds,
          investigatorAssessment: input.investigatorAssessment,
          revisionHistory: [initialRevision as unknown as Record<string, unknown>],
          createdBy: userId,
        })
        .returning();

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'hypothesis.created',
          targetType: 'hypothesis',
          targetId: inserted!.id,
          afterState: {
            title: inserted!.title,
            status: inserted!.status,
            epistemicCategory: inserted!.epistemicCategory,
            assumptionsCount: input.assumptions.length,
            unresolvedQuestionsCount: input.unresolvedQuestions.length,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );

      return inserted!.id;
    });

    return this.getById(userId, investigationId, createdId);
  }

  async update(
    userId: string,
    investigationId: string,
    hypothesisId: string,
    input: UpdateHypothesisInput,
  ): Promise<HypothesisDetail> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const current = await this.getById(userId, investigationId, hypothesisId);

    const { uniqueEntityIds, uniqueEventIds } = await this.validateLinkedIds(
      investigationId,
      input.relatedEntityIds ?? current.relatedEntityIds,
      input.relatedEventIds ?? current.relatedEventIds,
    );

    const nextTitle = input.title ?? current.title;
    const nextDescription = input.description ?? current.description;
    const nextStatus = input.status ?? current.status;
    const nextEpistemic = input.epistemicCategory ?? current.epistemicCategory;
    const nextAssumptions = input.assumptions ?? current.assumptions;
    const nextQuestions = input.unresolvedQuestions ?? current.unresolvedQuestions;
    const nextAssessment = input.investigatorAssessment ?? current.investigatorAssessment;

    const supportingCount = current.evidenceLinks.filter((e) => e.stance === 'supports').length;
    const contradictingCount = current.evidenceLinks.filter(
      (e) => e.stance === 'contradicts',
    ).length;

    const beforeSnapshot = {
      title: current.title,
      description: current.description,
      status: current.status,
      epistemicCategory: current.epistemicCategory,
      assumptions: current.assumptions,
      unresolvedQuestions: current.unresolvedQuestions,
      relatedEntityIds: current.relatedEntityIds,
      relatedEventIds: current.relatedEventIds,
      investigatorAssessment: current.investigatorAssessment,
    };

    const afterSnapshot = {
      title: nextTitle,
      description: nextDescription,
      status: nextStatus,
      epistemicCategory: nextEpistemic,
      assumptions: nextAssumptions,
      unresolvedQuestions: nextQuestions,
      relatedEntityIds: uniqueEntityIds,
      relatedEventIds: uniqueEventIds,
      investigatorAssessment: nextAssessment,
    };

    const nextRevision = buildHypothesisRevisionEntry({
      previousRevisions: current.revisionHistory,
      beforeState: beforeSnapshot,
      afterState: afterSnapshot,
      actorId: userId,
      actorName: inv.ownerName,
      explicitSummary: input.revisionSummary,
      snapshot: {
        title: nextTitle,
        status: nextStatus,
        epistemicCategory: nextEpistemic,
        assumptionsCount: nextAssumptions.length,
        unresolvedQuestionsCount: nextQuestions.length,
        supportingEvidenceCount: supportingCount,
        contradictingEvidenceCount: contradictingCount,
        investigatorAssessment: nextAssessment,
      },
    });

    const nextHistory = [...current.revisionHistory, nextRevision].slice(-50);

    await this.database.db.transaction(async (tx) => {
      const now = new Date();
      await tx
        .update(hypotheses)
        .set({
          title: nextTitle,
          description: nextDescription,
          status: nextStatus,
          epistemicCategory: nextEpistemic,
          assumptions: nextAssumptions,
          unresolvedQuestions: nextQuestions,
          relatedEntityIds: uniqueEntityIds,
          relatedEventIds: uniqueEventIds,
          investigatorAssessment: nextAssessment,
          revisionHistory: nextHistory as unknown as Array<Record<string, unknown>>,
          updatedAt: now,
        })
        .where(
          and(eq(hypotheses.id, hypothesisId), eq(hypotheses.investigationId, investigationId)),
        );

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'hypothesis.updated',
          targetType: 'hypothesis',
          targetId: hypothesisId,
          beforeState: {
            title: current.title,
            status: current.status,
            epistemicCategory: current.epistemicCategory,
            assumptionsCount: current.assumptions.length,
            unresolvedQuestionsCount: current.unresolvedQuestions.length,
            investigatorAssessment: current.investigatorAssessment,
          },
          afterState: {
            title: nextTitle,
            status: nextStatus,
            epistemicCategory: nextEpistemic,
            assumptionsCount: nextAssumptions.length,
            unresolvedQuestionsCount: nextQuestions.length,
            investigatorAssessment: nextAssessment,
          },
          metadata: {
            investigationTitle: inv.title,
            revisionVersion: nextRevision.version,
            revisionSummary: nextRevision.summary,
          },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId, hypothesisId);
  }

  async linkEvidence(
    userId: string,
    investigationId: string,
    hypothesisId: string,
    input: LinkHypothesisEvidenceInput,
  ): Promise<HypothesisDetail> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const current = await this.getById(userId, investigationId, hypothesisId);
    const db = this.database.db;

    const [evRow] = await db
      .select({ id: evidence.id, title: evidence.title })
      .from(evidence)
      .where(and(eq(evidence.id, input.evidenceId), eq(evidence.investigationId, investigationId)))
      .limit(1);

    if (!evRow) {
      throw new BadRequestError('This evidence is not in this case.');
    }

    const existingLink = current.evidenceLinks.find((l) => l.evidenceId === input.evidenceId);
    const updatedLinks = existingLink
      ? current.evidenceLinks.map((l) =>
          l.evidenceId === input.evidenceId
            ? { ...l, stance: input.stance, notes: input.notes }
            : l,
        )
      : [
          ...current.evidenceLinks,
          {
            evidenceId: evRow.id,
            title: evRow.title,
            evidenceType: 'manual_record' as EvidenceType,
            originalFilename: null,
            stance: input.stance,
            notes: input.notes,
            createdBy: userId,
            createdByName: inv.ownerName,
            createdAt: new Date().toISOString(),
          },
        ];

    const supportingCount = updatedLinks.filter((l) => l.stance === 'supports').length;
    const contradictingCount = updatedLinks.filter((l) => l.stance === 'contradicts').length;

    const nextRevision = buildHypothesisRevisionEntry({
      previousRevisions: current.revisionHistory,
      beforeState: existingLink
        ? { evidenceId: evRow.id, stance: existingLink.stance, notes: existingLink.notes }
        : { evidenceLinked: null },
      afterState: { evidenceId: evRow.id, stance: input.stance, notes: input.notes },
      actorId: userId,
      actorName: inv.ownerName,
      explicitSummary: existingLink
        ? `Updated evidence "${evRow.title}" stance to ${input.stance}`
        : `Linked evidence "${evRow.title}" as ${input.stance}`,
      snapshot: {
        title: current.title,
        status: current.status,
        epistemicCategory: current.epistemicCategory,
        assumptionsCount: current.assumptions.length,
        unresolvedQuestionsCount: current.unresolvedQuestions.length,
        supportingEvidenceCount: supportingCount,
        contradictingEvidenceCount: contradictingCount,
        investigatorAssessment: current.investigatorAssessment,
      },
    });

    const nextHistory = [...current.revisionHistory, nextRevision].slice(-50);

    await db.transaction(async (tx) => {
      const now = new Date();
      if (existingLink) {
        await tx
          .update(hypothesisEvidence)
          .set({ stance: input.stance, notes: input.notes })
          .where(
            and(
              eq(hypothesisEvidence.hypothesisId, hypothesisId),
              eq(hypothesisEvidence.evidenceId, input.evidenceId),
            ),
          );
      } else {
        await tx.insert(hypothesisEvidence).values({
          hypothesisId,
          evidenceId: input.evidenceId,
          stance: input.stance,
          notes: input.notes,
          createdBy: userId,
        });
      }

      await tx
        .update(hypotheses)
        .set({
          revisionHistory: nextHistory as unknown as Array<Record<string, unknown>>,
          updatedAt: now,
        })
        .where(eq(hypotheses.id, hypothesisId));

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: existingLink ? 'hypothesis.evidence_updated' : 'hypothesis.evidence_linked',
          targetType: 'hypothesis',
          targetId: hypothesisId,
          beforeState: existingLink
            ? { evidenceTitle: evRow.title, stance: existingLink.stance, notes: existingLink.notes }
            : null,
          afterState: {
            evidenceId: evRow.id,
            evidenceTitle: evRow.title,
            stance: input.stance,
            notes: input.notes,
          },
          metadata: { investigationTitle: inv.title, hypothesisTitle: current.title },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId, hypothesisId);
  }

  async unlinkEvidence(
    userId: string,
    investigationId: string,
    hypothesisId: string,
    evidenceId: string,
  ): Promise<HypothesisDetail> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const current = await this.getById(userId, investigationId, hypothesisId);
    const existingLink = current.evidenceLinks.find((l) => l.evidenceId === evidenceId);
    if (!existingLink) {
      throw new NotFoundError('This evidence is not linked to the theory.');
    }

    const remainingLinks = current.evidenceLinks.filter((l) => l.evidenceId !== evidenceId);
    const supportingCount = remainingLinks.filter((l) => l.stance === 'supports').length;
    const contradictingCount = remainingLinks.filter((l) => l.stance === 'contradicts').length;

    const nextRevision = buildHypothesisRevisionEntry({
      previousRevisions: current.revisionHistory,
      beforeState: { evidenceTitle: existingLink.title, stance: existingLink.stance },
      afterState: { evidenceLinked: null },
      actorId: userId,
      actorName: inv.ownerName,
      explicitSummary: `Unlinked evidence "${existingLink.title}" (${existingLink.stance})`,
      snapshot: {
        title: current.title,
        status: current.status,
        epistemicCategory: current.epistemicCategory,
        assumptionsCount: current.assumptions.length,
        unresolvedQuestionsCount: current.unresolvedQuestions.length,
        supportingEvidenceCount: supportingCount,
        contradictingEvidenceCount: contradictingCount,
        investigatorAssessment: current.investigatorAssessment,
      },
    });

    const nextHistory = [...current.revisionHistory, nextRevision].slice(-50);

    await this.database.db.transaction(async (tx) => {
      const now = new Date();
      await tx
        .delete(hypothesisEvidence)
        .where(
          and(
            eq(hypothesisEvidence.hypothesisId, hypothesisId),
            eq(hypothesisEvidence.evidenceId, evidenceId),
          ),
        );

      await tx
        .update(hypotheses)
        .set({
          revisionHistory: nextHistory as unknown as Array<Record<string, unknown>>,
          updatedAt: now,
        })
        .where(eq(hypotheses.id, hypothesisId));

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'hypothesis.evidence_unlinked',
          targetType: 'hypothesis',
          targetId: hypothesisId,
          beforeState: {
            evidenceId,
            evidenceTitle: existingLink.title,
            stance: existingLink.stance,
          },
          metadata: { investigationTitle: inv.title, hypothesisTitle: current.title },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId, hypothesisId);
  }

  async remove(userId: string, investigationId: string, hypothesisId: string): Promise<void> {
    const inv = await this.assertInvestigationOwned(userId, investigationId);
    const current = await this.getById(userId, investigationId, hypothesisId);

    await this.database.db.transaction(async (tx) => {
      await tx
        .delete(hypotheses)
        .where(
          and(eq(hypotheses.id, hypothesisId), eq(hypotheses.investigationId, investigationId)),
        );

      await tx
        .update(investigations)
        .set({ updatedAt: new Date() })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'hypothesis.deleted',
          targetType: 'hypothesis',
          targetId: hypothesisId,
          beforeState: {
            title: current.title,
            status: current.status,
            epistemicCategory: current.epistemicCategory,
            evidenceLinksCount: current.evidenceLinks.length,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );
    });
  }
}
