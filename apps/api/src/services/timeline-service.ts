import {
  and,
  asc,
  auditEvents,
  count,
  desc,
  entities,
  eq,
  events,
  evidence,
  evidenceEvents,
  ilike,
  inArray,
  investigations,
  or,
  sql,
  users,
  type ObscuraDatabase,
} from '@obscura/database';
import {
  computeTotalPages,
  type AuditActionType,
  type AuditEventRecord,
  type AuditTargetType,
  type ConfidenceLevel,
  type CreateTimelineEventInput,
  type EntityType,
  type EventCategory,
  type EvidenceType,
  type InvestigationTimelinePayload,
  type LinkedEntityRef,
  type ListEventsQuery,
  type PaginatedResult,
  type SourceReliabilityLevel,
  type SupportingEvidenceRef,
  type TimelineEventDetail,
  type TimelineEventRecord,
  type TimestampPrecision,
  type UpdateTimelineEventInput,
} from '@obscura/shared';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/http-errors.js';
import { containsPattern, dropEventReferences } from '../utils/sql.js';
import type { AuditService } from './audit-service.js';

export class TimelineService {
  constructor(
    private readonly database: ObscuraDatabase,
    private readonly auditService: AuditService,
  ) {}

  private async requireOwnedInvestigation(userId: string, investigationId: string) {
    const [inv] = await this.database.db
      .select()
      .from(investigations)
      .where(eq(investigations.id, investigationId))
      .limit(1);
    if (!inv) {
      throw new NotFoundError('This case does not exist, or was deleted.');
    }
    if (inv.ownerId !== userId) {
      throw new ForbiddenError('You cannot open this case.');
    }
    return inv;
  }

  private async hydrateEvents(
    rows: Array<{
      evt: typeof events.$inferSelect;
      investigationTitle: string;
    }>,
  ): Promise<TimelineEventRecord[]> {
    if (rows.length === 0) return [];
    const db = this.database.db;

    const eventIds = rows.map((r) => r.evt.id);

    // Merge supporting evidence IDs from both JSONB column & evidence_events join table
    const joinRows = await db
      .select({
        eventId: evidenceEvents.eventId,
        evidenceId: evidenceEvents.evidenceId,
      })
      .from(evidenceEvents)
      .where(inArray(evidenceEvents.eventId, eventIds));

    const joinedEvByEvent = new Map<string, Set<string>>();
    for (const jr of joinRows) {
      const set = joinedEvByEvent.get(jr.eventId) ?? new Set<string>();
      set.add(jr.evidenceId);
      joinedEvByEvent.set(jr.eventId, set);
    }

    const allEntityIds = Array.from(
      new Set(rows.flatMap((r) => r.evt.associatedEntityIds ?? [])),
    );
    const allEvidenceIds = Array.from(
      new Set([
        ...rows.flatMap((r) => r.evt.supportingEvidenceIds ?? []),
        ...joinRows.map((jr) => jr.evidenceId),
      ]),
    );

    const [entityRows, evidenceRows] = await Promise.all([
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
      allEvidenceIds.length > 0
        ? db
            .select({
              id: evidence.id,
              title: evidence.title,
              evidenceType: evidence.evidenceType,
              originalFilename: evidence.originalFilename,
            })
            .from(evidence)
            .where(inArray(evidence.id, allEvidenceIds))
        : Promise.resolve([]),
    ]);

    const entMap = new Map<string, LinkedEntityRef>(
      entityRows.map((e) => [
        e.id,
        {
          id: e.id,
          entityType: e.entityType as EntityType,
          name: e.name,
          description: e.description,
        },
      ]),
    );

    const evMap = new Map<string, SupportingEvidenceRef>(
      evidenceRows.map((ev) => [
        ev.id,
        {
          id: ev.id,
          title: ev.title,
          evidenceType: ev.evidenceType as EvidenceType,
          originalFilename: ev.originalFilename,
        },
      ]),
    );

    return rows.map(({ evt, investigationTitle }) => {
      const entIds = Array.from(new Set(evt.associatedEntityIds ?? [])).filter((id) => entMap.has(id));
      const evIdSet = new Set<string>([
        ...(evt.supportingEvidenceIds ?? []),
        ...(joinedEvByEvent.get(evt.id) ?? []),
      ]);
      const evIds = Array.from(evIdSet).filter((id) => evMap.has(id));

      return {
        id: evt.id,
        investigationId: evt.investigationId,
        investigationTitle,
        title: evt.title,
        description: evt.description,
        category: evt.category as EventCategory,
        startTimestamp: evt.startTimestamp ? evt.startTimestamp.toISOString() : null,
        endTimestamp: evt.endTimestamp ? evt.endTimestamp.toISOString() : null,
        rawDateText: evt.rawDateText,
        timezone: evt.timezone,
        timestampPrecision: evt.timestampPrecision as TimestampPrecision,
        location: evt.location,
        associatedEntityIds: entIds,
        associatedEntities: entIds
          .map((id) => entMap.get(id))
          .filter((item): item is LinkedEntityRef => Boolean(item)),
        supportingEvidenceIds: evIds,
        supportingEvidence: evIds
          .map((id) => evMap.get(id))
          .filter((item): item is SupportingEvidenceRef => Boolean(item)),
        sourceReliability: evt.sourceReliability as SourceReliabilityLevel,
        confidence: evt.confidence as ConfidenceLevel,
        notes: evt.notes,
        createdBy: evt.createdBy,
        createdAt: evt.createdAt.toISOString(),
        updatedAt: evt.updatedAt.toISOString(),
      };
    });
  }

  private async validateLinkedReferences(
    investigationId: string,
    entityIds: string[],
    evidenceIds: string[],
  ): Promise<void> {
    const db = this.database.db;
    if (entityIds.length > 0) {
      const uniqueEnt = Array.from(new Set(entityIds));
      const found = await db
        .select({ id: entities.id })
        .from(entities)
        .where(and(eq(entities.investigationId, investigationId), inArray(entities.id, uniqueEnt)));
      if (found.length !== uniqueEnt.length) {
        throw new BadRequestError('Some of these people or things are not in this case.');
      }
    }
    if (evidenceIds.length > 0) {
      const uniqueEv = Array.from(new Set(evidenceIds));
      const found = await db
        .select({ id: evidence.id })
        .from(evidence)
        .where(and(eq(evidence.investigationId, investigationId), inArray(evidence.id, uniqueEv)));
      if (found.length !== uniqueEv.length) {
        throw new BadRequestError('Some of this evidence is not in this case.');
      }
    }
  }

  async listEvents(
    userId: string,
    query: ListEventsQuery,
  ): Promise<PaginatedResult<TimelineEventRecord>> {
    const db = this.database.db;
    const conditions = [eq(investigations.ownerId, userId)];

    if (query.investigationId) {
      await this.requireOwnedInvestigation(userId, query.investigationId);
      conditions.push(eq(events.investigationId, query.investigationId));
    }

    if (query.category !== 'all') {
      conditions.push(eq(events.category, query.category));
    }

    if (query.precision !== 'all') {
      conditions.push(eq(events.timestampPrecision, query.precision));
    }

    if (query.entityId) {
      conditions.push(sql`${events.associatedEntityIds} @> ${JSON.stringify([query.entityId])}::jsonb`);
    }

    if (query.evidenceId) {
      const joined = await db
        .select({ eventId: evidenceEvents.eventId })
        .from(evidenceEvents)
        .where(eq(evidenceEvents.evidenceId, query.evidenceId));
      const joinedIds = joined.map((r) => r.eventId);
      const clauses = [
        sql`${events.supportingEvidenceIds} @> ${JSON.stringify([query.evidenceId])}::jsonb`,
      ];
      if (joinedIds.length > 0) {
        clauses.push(inArray(events.id, joinedIds));
      }
      conditions.push(or(...clauses)!);
    }

    if (query.search && query.search.trim().length > 0) {
      const pattern = containsPattern(query.search);
      conditions.push(
        or(
          ilike(events.title, pattern),
          ilike(events.description, pattern),
          ilike(events.location, pattern),
          ilike(events.rawDateText, pattern),
          ilike(events.notes, pattern),
        )!,
      );
    }

    if (query.from) {
      conditions.push(sql`${events.startTimestamp} >= ${new Date(query.from)}`);
    }
    if (query.to) {
      conditions.push(sql`${events.startTimestamp} <= ${new Date(query.to)}`);
    }

    const whereClause = and(...conditions);

    const [totalRow] = await db
      .select({ total: count() })
      .from(events)
      .innerJoin(investigations, eq(events.investigationId, investigations.id))
      .where(whereClause);

    const total = Number(totalRow?.total ?? 0);
    const offset = (query.page - 1) * query.pageSize;

    const rows = await db
      .select({
        evt: events,
        investigationTitle: investigations.title,
      })
      .from(events)
      .innerJoin(investigations, eq(events.investigationId, investigations.id))
      .where(whereClause)
      .orderBy(asc(events.startTimestamp), desc(events.createdAt))
      .limit(query.pageSize)
      .offset(offset);

    const items = await this.hydrateEvents(rows);
    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: computeTotalPages(total, query.pageSize),
    };
  }

  async getInvestigationTimeline(
    userId: string,
    investigationId: string,
  ): Promise<InvestigationTimelinePayload> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    const db = this.database.db;

    const [eventRows, entityRows, evidenceRows] = await Promise.all([
      db
        .select()
        .from(events)
        .where(eq(events.investigationId, investigationId))
        .orderBy(asc(events.startTimestamp), asc(events.createdAt)),
      db
        .select({
          id: entities.id,
          entityType: entities.entityType,
          name: entities.name,
          description: entities.description,
        })
        .from(entities)
        .where(eq(entities.investigationId, investigationId))
        .orderBy(asc(entities.name)),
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

    const hydrated = await this.hydrateEvents(
      eventRows.map((evt) => ({ evt, investigationTitle: inv.title })),
    );

    return {
      investigationId: inv.id,
      investigationTitle: inv.title,
      events: hydrated,
      availableEntities: entityRows.map((e) => ({
        id: e.id,
        entityType: e.entityType as EntityType,
        name: e.name,
        description: e.description,
      })),
      availableEvidence: evidenceRows.map((ev) => ({
        id: ev.id,
        title: ev.title,
        evidenceType: ev.evidenceType as EvidenceType,
        originalFilename: ev.originalFilename,
      })),
    };
  }

  async createEvent(
    userId: string,
    investigationId: string,
    input: CreateTimelineEventInput,
  ): Promise<TimelineEventDetail> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    const uniqueEntityIds = Array.from(new Set(input.associatedEntityIds));
    const uniqueEvidenceIds = Array.from(new Set(input.supportingEvidenceIds));
    await this.validateLinkedReferences(investigationId, uniqueEntityIds, uniqueEvidenceIds);

    const createdId = await this.database.db.transaction(async (tx) => {
      const now = new Date();
      const [inserted] = await tx
        .insert(events)
        .values({
          investigationId,
          title: input.title,
          description: input.description,
          category: input.category,
          startTimestamp: input.startTimestamp ? new Date(input.startTimestamp) : null,
          endTimestamp: input.endTimestamp ? new Date(input.endTimestamp) : null,
          rawDateText: input.rawDateText ?? null,
          timezone: input.timezone,
          timestampPrecision: input.timestampPrecision,
          location: input.location ?? null,
          associatedEntityIds: uniqueEntityIds,
          supportingEvidenceIds: uniqueEvidenceIds,
          sourceReliability: input.sourceReliability,
          confidence: input.confidence,
          notes: input.notes,
          createdBy: userId,
        })
        .returning();

      if (uniqueEvidenceIds.length > 0) {
        await tx
          .insert(evidenceEvents)
          .values(uniqueEvidenceIds.map((evidenceId) => ({ evidenceId, eventId: inserted!.id })))
          .onConflictDoNothing();
      }

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'event.created',
          targetType: 'event',
          targetId: inserted!.id,
          afterState: {
            title: inserted!.title,
            category: inserted!.category,
            startTimestamp: inserted!.startTimestamp?.toISOString() ?? null,
            endTimestamp: inserted!.endTimestamp?.toISOString() ?? null,
            timezone: inserted!.timezone,
            timestampPrecision: inserted!.timestampPrecision,
            location: inserted!.location,
            supportingEvidenceCount: uniqueEvidenceIds.length,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );

      return inserted!.id;
    });

    return this.getEventById(userId, investigationId, createdId);
  }

  async getEventById(
    userId: string,
    investigationId: string,
    eventId: string,
  ): Promise<TimelineEventDetail> {
    await this.requireOwnedInvestigation(userId, investigationId);
    const db = this.database.db;

    const [row] = await db
      .select({
        evt: events,
        investigationTitle: investigations.title,
      })
      .from(events)
      .innerJoin(investigations, eq(events.investigationId, investigations.id))
      .where(and(eq(events.id, eventId), eq(events.investigationId, investigationId)))
      .limit(1);

    if (!row) {
      throw new NotFoundError('This event no longer exists.');
    }

    const [record] = await this.hydrateEvents([row]);

    const auditRows = await db
      .select({
        ae: auditEvents,
        actorName: users.displayName,
      })
      .from(auditEvents)
      .leftJoin(users, eq(auditEvents.actorId, users.id))
      .where(and(eq(auditEvents.targetType, 'event'), eq(auditEvents.targetId, eventId)))
      .orderBy(desc(auditEvents.createdAt))
      .limit(25);

    const auditHistory: AuditEventRecord[] = auditRows.map(({ ae, actorName }) => ({
      id: ae.id,
      investigationId: ae.investigationId,
      investigationTitle: row.investigationTitle,
      actorId: ae.actorId,
      actorName,
      actionType: ae.actionType as AuditActionType,
      targetType: ae.targetType as AuditTargetType,
      targetId: ae.targetId,
      beforeState: ae.beforeState,
      afterState: ae.afterState,
      metadata: ae.metadata ?? {},
      createdAt: ae.createdAt.toISOString(),
    }));

    return {
      ...record!,
      auditHistory,
    };
  }

  async updateEvent(
    userId: string,
    investigationId: string,
    eventId: string,
    input: UpdateTimelineEventInput,
  ): Promise<TimelineEventDetail> {
    const current = await this.getEventById(userId, investigationId, eventId);
    const nextEntityIds =
      input.associatedEntityIds !== undefined
        ? Array.from(new Set(input.associatedEntityIds))
        : current.associatedEntityIds;
    const nextEvidenceIds =
      input.supportingEvidenceIds !== undefined
        ? Array.from(new Set(input.supportingEvidenceIds))
        : current.supportingEvidenceIds;

    await this.validateLinkedReferences(investigationId, nextEntityIds, nextEvidenceIds);

    await this.database.db.transaction(async (tx) => {
      const now = new Date();
      await tx
        .update(events)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.startTimestamp !== undefined
            ? { startTimestamp: input.startTimestamp ? new Date(input.startTimestamp) : null }
            : {}),
          ...(input.endTimestamp !== undefined
            ? { endTimestamp: input.endTimestamp ? new Date(input.endTimestamp) : null }
            : {}),
          ...(input.rawDateText !== undefined ? { rawDateText: input.rawDateText } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(input.timestampPrecision !== undefined
            ? { timestampPrecision: input.timestampPrecision }
            : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.associatedEntityIds !== undefined
            ? { associatedEntityIds: nextEntityIds }
            : {}),
          ...(input.supportingEvidenceIds !== undefined
            ? { supportingEvidenceIds: nextEvidenceIds }
            : {}),
          ...(input.sourceReliability !== undefined
            ? { sourceReliability: input.sourceReliability }
            : {}),
          ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          updatedAt: now,
        })
        .where(and(eq(events.id, eventId), eq(events.investigationId, investigationId)));

      if (input.supportingEvidenceIds !== undefined) {
        await tx.delete(evidenceEvents).where(eq(evidenceEvents.eventId, eventId));
        if (nextEvidenceIds.length > 0) {
          await tx
            .insert(evidenceEvents)
            .values(nextEvidenceIds.map((evidenceId) => ({ evidenceId, eventId })))
            .onConflictDoNothing();
        }
      }

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'event.updated',
          targetType: 'event',
          targetId: eventId,
          beforeState: {
            title: current.title,
            startTimestamp: current.startTimestamp,
            endTimestamp: current.endTimestamp,
            timezone: current.timezone,
            timestampPrecision: current.timestampPrecision,
            location: current.location,
          },
          afterState: {
            title: input.title ?? current.title,
            startTimestamp:
              input.startTimestamp !== undefined ? input.startTimestamp : current.startTimestamp,
            endTimestamp:
              input.endTimestamp !== undefined ? input.endTimestamp : current.endTimestamp,
            timezone: input.timezone ?? current.timezone,
            timestampPrecision: input.timestampPrecision ?? current.timestampPrecision,
            location: input.location !== undefined ? input.location : current.location,
          },
          metadata: { investigationTitle: current.investigationTitle },
        },
        tx,
      );
    });

    return this.getEventById(userId, investigationId, eventId);
  }

  async deleteEvent(userId: string, investigationId: string, eventId: string): Promise<void> {
    const current = await this.getEventById(userId, investigationId, eventId);

    await this.database.db.transaction(async (tx) => {
      await dropEventReferences(tx, investigationId, eventId);
      await tx
        .delete(events)
        .where(and(eq(events.id, eventId), eq(events.investigationId, investigationId)));

      await tx
        .update(investigations)
        .set({ updatedAt: new Date() })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'event.deleted',
          targetType: 'event',
          targetId: eventId,
          beforeState: {
            title: current.title,
            startTimestamp: current.startTimestamp,
            location: current.location,
          },
          metadata: { investigationTitle: current.investigationTitle },
        },
        tx,
      );
    });
  }
}
