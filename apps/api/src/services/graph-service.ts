import {
  and,
  asc,
  auditEvents,
  count,
  desc,
  entities,
  entityTags,
  eq,
  evidence,
  evidenceEntities,
  ilike,
  inArray,
  investigations,
  or,
  relationships,
  sql,
  tags,
  users,
  type ObscuraDatabase,
} from '@obscura/database';
import {
  computeTotalPages,
  deduplicateTags,
  deterministicTagColor,
  normalizeTagName,
  type AssessmentStatus,
  type AuditActionType,
  type AuditEventRecord,
  type AuditTargetType,
  type ConfidenceLevel,
  type CreateEntityInput,
  type CreateRelationshipInput,
  type EntityDetail,
  type EntitySummary,
  type EntityType,
  type EvidenceType,
  type InvestigationGraphPayload,
  type ListEntitiesQuery,
  type PaginatedResult,
  type RelationshipDirectionality,
  type RelationshipRecord,
  type RelationshipType,
  type SaveGraphLayoutInput,
  type SourceReliabilityLevel,
  type SupportingEvidenceRef,
  type TagRecord,
  type UpdateEntityInput,
  type UpdateRelationshipInput,
} from '@obscura/shared';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/http-errors.js';
import { containsPattern, dropEntityReferences } from '../utils/sql.js';
import type { AuditService } from './audit-service.js';

type TransactionClient = Parameters<Parameters<ObscuraDatabase['db']['transaction']>[0]>[0];

export class GraphService {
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

  private async syncEntityTags(
    tx: TransactionClient,
    userId: string,
    investigationId: string,
    entityId: string,
    rawTagNames: string[],
  ): Promise<TagRecord[]> {
    const uniqueNames = deduplicateTags(rawTagNames);
    await tx.delete(entityTags).where(eq(entityTags.entityId, entityId));
    if (uniqueNames.length === 0) return [];

    const normalizedNames = uniqueNames.map(normalizeTagName);
    const existingRows = await tx
      .select()
      .from(tags)
      .where(
        and(
          eq(tags.ownerId, userId),
          eq(tags.investigationId, investigationId),
          inArray(tags.normalizedName, normalizedNames),
        ),
      );

    const byNorm = new Map(existingRows.map((row) => [row.normalizedName, row]));
    const resolved: TagRecord[] = [];

    for (const name of uniqueNames) {
      const norm = normalizeTagName(name);
      let tagRow = byNorm.get(norm);
      if (!tagRow) {
        const [inserted] = await tx
          .insert(tags)
          .values({
            ownerId: userId,
            investigationId,
            name,
            normalizedName: norm,
            color: deterministicTagColor(name),
          })
          .returning();
        tagRow = inserted!;
        byNorm.set(norm, tagRow);
      }

      await tx.insert(entityTags).values({ entityId, tagId: tagRow.id }).onConflictDoNothing();
      resolved.push({ id: tagRow.id, name: tagRow.name, color: tagRow.color });
    }
    return resolved;
  }

  private async hydrateEntities(
    rows: Array<{
      ent: typeof entities.$inferSelect;
      investigationTitle: string;
    }>,
  ): Promise<EntitySummary[]> {
    if (rows.length === 0) return [];
    const db = this.database.db;
    const entityIds = rows.map((r) => r.ent.id);

    const [tagRows, evRows, relRows] = await Promise.all([
      db
        .select({
          entityId: entityTags.entityId,
          id: tags.id,
          name: tags.name,
          color: tags.color,
        })
        .from(entityTags)
        .innerJoin(tags, eq(entityTags.tagId, tags.id))
        .where(inArray(entityTags.entityId, entityIds)),
      db
        .select({ entityId: evidenceEntities.entityId, total: count() })
        .from(evidenceEntities)
        .where(inArray(evidenceEntities.entityId, entityIds))
        .groupBy(evidenceEntities.entityId),
      db
        .select({
          id: relationships.id,
          sourceEntityId: relationships.sourceEntityId,
          targetEntityId: relationships.targetEntityId,
        })
        .from(relationships)
        .where(
          or(
            inArray(relationships.sourceEntityId, entityIds),
            inArray(relationships.targetEntityId, entityIds),
          ),
        ),
    ]);

    const tagsByEntity = new Map<string, TagRecord[]>();
    for (const r of tagRows) {
      const list = tagsByEntity.get(r.entityId) ?? [];
      list.push({ id: r.id, name: r.name, color: r.color });
      tagsByEntity.set(r.entityId, list);
    }

    const evCountMap = new Map(evRows.map((r) => [r.entityId, Number(r.total)]));
    const degreeMap = new Map<string, Set<string>>();
    for (const rel of relRows) {
      if (entityIds.includes(rel.sourceEntityId)) {
        const s = degreeMap.get(rel.sourceEntityId) ?? new Set();
        s.add(rel.id);
        degreeMap.set(rel.sourceEntityId, s);
      }
      if (entityIds.includes(rel.targetEntityId)) {
        const s = degreeMap.get(rel.targetEntityId) ?? new Set();
        s.add(rel.id);
        degreeMap.set(rel.targetEntityId, s);
      }
    }

    return rows.map(({ ent, investigationTitle }) => ({
      id: ent.id,
      investigationId: ent.investigationId,
      investigationTitle,
      entityType: ent.entityType as EntityType,
      name: ent.name,
      aliases: ent.aliases ?? [],
      description: ent.description,
      attributes: ent.attributes ?? {},
      confidence: ent.confidence as ConfidenceLevel,
      sourceReliability: ent.sourceReliability as SourceReliabilityLevel,
      pinned: ent.pinned,
      graphX: ent.graphX ?? null,
      graphY: ent.graphY ?? null,
      tags: (tagsByEntity.get(ent.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
      degree: degreeMap.get(ent.id)?.size ?? 0,
      linkedEvidenceCount: evCountMap.get(ent.id) ?? 0,
      createdBy: ent.createdBy,
      createdAt: ent.createdAt.toISOString(),
      updatedAt: ent.updatedAt.toISOString(),
    }));
  }

  private async hydrateRelationships(
    relRows: Array<typeof relationships.$inferSelect>,
  ): Promise<RelationshipRecord[]> {
    if (relRows.length === 0) return [];
    const db = this.database.db;

    const entityIds = Array.from(
      new Set(relRows.flatMap((r) => [r.sourceEntityId, r.targetEntityId])),
    );
    const evIds = Array.from(
      new Set(relRows.flatMap((r) => r.supportingEvidenceIds ?? [])),
    );

    const [entityRows, evidenceRows] = await Promise.all([
      db
        .select({ id: entities.id, name: entities.name, entityType: entities.entityType })
        .from(entities)
        .where(inArray(entities.id, entityIds)),
      evIds.length > 0
        ? db
            .select({
              id: evidence.id,
              title: evidence.title,
              evidenceType: evidence.evidenceType,
              originalFilename: evidence.originalFilename,
            })
            .from(evidence)
            .where(inArray(evidence.id, evIds))
        : Promise.resolve([]),
    ]);

    const entMap = new Map(entityRows.map((e) => [e.id, e]));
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

    return relRows.map((r) => {
      const src = entMap.get(r.sourceEntityId);
      const tgt = entMap.get(r.targetEntityId);
      const supIds = (r.supportingEvidenceIds ?? []).filter((id) => evMap.has(id));
      return {
        id: r.id,
        investigationId: r.investigationId,
        sourceEntityId: r.sourceEntityId,
        sourceEntityName: src?.name ?? 'Unknown Entity',
        sourceEntityType: (src?.entityType ?? 'person') as EntityType,
        targetEntityId: r.targetEntityId,
        targetEntityName: tgt?.name ?? 'Unknown Entity',
        targetEntityType: (tgt?.entityType ?? 'person') as EntityType,
        relationshipType: r.relationshipType as RelationshipType,
        description: r.description,
        directionality: r.directionality as RelationshipDirectionality,
        confidence: r.confidence as ConfidenceLevel,
        assessmentStatus: r.assessmentStatus as AssessmentStatus,
        provenance: r.provenance ?? {},
        notes: r.notes,
        supportingEvidenceIds: supIds,
        supportingEvidence: supIds
          .map((id) => evMap.get(id))
          .filter((item): item is SupportingEvidenceRef => Boolean(item)),
        createdBy: r.createdBy,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  }

  async listEntities(
    userId: string,
    query: ListEntitiesQuery,
  ): Promise<PaginatedResult<EntitySummary>> {
    const db = this.database.db;
    const conditions = [eq(investigations.ownerId, userId)];

    if (query.investigationId) {
      await this.requireOwnedInvestigation(userId, query.investigationId);
      conditions.push(eq(entities.investigationId, query.investigationId));
    }

    if (query.entityType !== 'all') {
      conditions.push(eq(entities.entityType, query.entityType));
    }

    if (query.confidence !== 'all') {
      conditions.push(eq(entities.confidence, query.confidence));
    }

    if (query.tag && query.tag.trim().length > 0) {
      const norm = normalizeTagName(query.tag);
      const tagged = await db
        .select({ entityId: entityTags.entityId })
        .from(entityTags)
        .innerJoin(tags, eq(entityTags.tagId, tags.id))
        .where(and(eq(tags.ownerId, userId), eq(tags.normalizedName, norm)));
      const ids = tagged.map((r) => r.entityId);
      if (ids.length === 0) {
        return {
          items: [],
          total: 0,
          page: query.page,
          pageSize: query.pageSize,
          totalPages: 1,
        };
      }
      conditions.push(inArray(entities.id, ids));
    }

    if (query.search && query.search.trim().length > 0) {
      const pattern = containsPattern(query.search);
      conditions.push(
        or(
          ilike(entities.name, pattern),
          ilike(entities.description, pattern),
          sql`${entities.aliases}::text ILIKE ${pattern}`,
        )!,
      );
    }

    const whereClause = and(...conditions);

    const [totalRow] = await db
      .select({ total: count() })
      .from(entities)
      .innerJoin(investigations, eq(entities.investigationId, investigations.id))
      .where(whereClause);

    const total = Number(totalRow?.total ?? 0);
    const offset = (query.page - 1) * query.pageSize;

    const dir = query.sortOrder === 'asc' ? asc : desc;
    let orderExpr;
    switch (query.sortBy) {
      case 'name':
        orderExpr = dir(entities.name);
        break;
      case 'entityType':
        orderExpr = dir(entities.entityType);
        break;
      case 'createdAt':
        orderExpr = dir(entities.createdAt);
        break;
      default:
        orderExpr = dir(entities.updatedAt);
        break;
    }

    const rows = await db
      .select({
        ent: entities,
        investigationTitle: investigations.title,
      })
      .from(entities)
      .innerJoin(investigations, eq(entities.investigationId, investigations.id))
      .where(whereClause)
      .orderBy(orderExpr, asc(entities.name))
      .limit(query.pageSize)
      .offset(offset);

    const items = await this.hydrateEntities(rows);
    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: computeTotalPages(total, query.pageSize),
    };
  }

  async createEntity(
    userId: string,
    investigationId: string,
    input: CreateEntityInput,
  ): Promise<EntityDetail> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);

    const createdId = await this.database.db.transaction(async (tx) => {
      const now = new Date();
      const [inserted] = await tx
        .insert(entities)
        .values({
          investigationId,
          entityType: input.entityType,
          name: input.name,
          aliases: input.aliases,
          description: input.description,
          attributes: input.attributes,
          confidence: input.confidence,
          sourceReliability: input.sourceReliability,
          pinned: input.pinned,
          graphX: input.graphX ?? null,
          graphY: input.graphY ?? null,
          createdBy: userId,
        })
        .returning();

      const syncedTags = await this.syncEntityTags(
        tx,
        userId,
        investigationId,
        inserted!.id,
        input.tags,
      );

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'entity.created',
          targetType: 'entity',
          targetId: inserted!.id,
          afterState: {
            name: inserted!.name,
            entityType: inserted!.entityType,
            aliases: inserted!.aliases,
            confidence: inserted!.confidence,
            tags: syncedTags.map((t) => t.name),
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );

      return inserted!.id;
    });

    return this.getEntityById(userId, investigationId, createdId);
  }

  async getEntityById(
    userId: string,
    investigationId: string,
    entityId: string,
  ): Promise<EntityDetail> {
    await this.requireOwnedInvestigation(userId, investigationId);
    const db = this.database.db;

    const [row] = await db
      .select({
        ent: entities,
        investigationTitle: investigations.title,
      })
      .from(entities)
      .innerJoin(investigations, eq(entities.investigationId, investigations.id))
      .where(and(eq(entities.id, entityId), eq(entities.investigationId, investigationId)))
      .limit(1);

    if (!row) {
      throw new NotFoundError('This person or thing no longer exists.');
    }

    const [summary] = await this.hydrateEntities([row]);

    const [relRows, linkedEvRows, auditRows] = await Promise.all([
      db
        .select()
        .from(relationships)
        .where(
          and(
            eq(relationships.investigationId, investigationId),
            or(
              eq(relationships.sourceEntityId, entityId),
              eq(relationships.targetEntityId, entityId),
            ),
          ),
        )
        .orderBy(desc(relationships.updatedAt)),
      db
        .select({
          id: evidence.id,
          title: evidence.title,
          evidenceType: evidence.evidenceType,
          originalFilename: evidence.originalFilename,
        })
        .from(evidenceEntities)
        .innerJoin(evidence, eq(evidenceEntities.evidenceId, evidence.id))
        .where(eq(evidenceEntities.entityId, entityId))
        .orderBy(desc(evidence.importedAt)),
      db
        .select({
          ae: auditEvents,
          actorName: users.displayName,
        })
        .from(auditEvents)
        .leftJoin(users, eq(auditEvents.actorId, users.id))
        .where(and(eq(auditEvents.targetType, 'entity'), eq(auditEvents.targetId, entityId)))
        .orderBy(desc(auditEvents.createdAt))
        .limit(25),
    ]);

    const hydratedRels = await this.hydrateRelationships(relRows);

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
      ...summary!,
      relationships: hydratedRels,
      linkedEvidence: linkedEvRows.map((ev) => ({
        id: ev.id,
        title: ev.title,
        evidenceType: ev.evidenceType as EvidenceType,
        originalFilename: ev.originalFilename,
      })),
      auditHistory,
    };
  }

  async updateEntity(
    userId: string,
    investigationId: string,
    entityId: string,
    input: UpdateEntityInput,
  ): Promise<EntityDetail> {
    const current = await this.getEntityById(userId, investigationId, entityId);

    await this.database.db.transaction(async (tx) => {
      const now = new Date();
      await tx
        .update(entities)
        .set({
          ...(input.entityType !== undefined ? { entityType: input.entityType } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.aliases !== undefined ? { aliases: input.aliases } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.attributes !== undefined ? { attributes: input.attributes } : {}),
          ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
          ...(input.sourceReliability !== undefined
            ? { sourceReliability: input.sourceReliability }
            : {}),
          ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
          ...(input.graphX !== undefined ? { graphX: input.graphX } : {}),
          ...(input.graphY !== undefined ? { graphY: input.graphY } : {}),
          updatedAt: now,
        })
        .where(and(eq(entities.id, entityId), eq(entities.investigationId, investigationId)));

      const nextTags =
        input.tags !== undefined
          ? await this.syncEntityTags(tx, userId, investigationId, entityId, input.tags)
          : current.tags;

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'entity.updated',
          targetType: 'entity',
          targetId: entityId,
          beforeState: {
            name: current.name,
            entityType: current.entityType,
            aliases: current.aliases,
            confidence: current.confidence,
            pinned: current.pinned,
            tags: current.tags.map((t) => t.name),
          },
          afterState: {
            name: input.name ?? current.name,
            entityType: input.entityType ?? current.entityType,
            aliases: input.aliases ?? current.aliases,
            confidence: input.confidence ?? current.confidence,
            pinned: input.pinned ?? current.pinned,
            tags: nextTags.map((t) => t.name),
          },
          metadata: { investigationTitle: current.investigationTitle },
        },
        tx,
      );
    });

    return this.getEntityById(userId, investigationId, entityId);
  }

  async deleteEntity(userId: string, investigationId: string, entityId: string): Promise<void> {
    const current = await this.getEntityById(userId, investigationId, entityId);

    await this.database.db.transaction(async (tx) => {
      await dropEntityReferences(tx, investigationId, entityId);
      await tx
        .delete(entities)
        .where(and(eq(entities.id, entityId), eq(entities.investigationId, investigationId)));

      await tx
        .update(investigations)
        .set({ updatedAt: new Date() })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'entity.deleted',
          targetType: 'entity',
          targetId: entityId,
          beforeState: {
            name: current.name,
            entityType: current.entityType,
            relationshipCount: current.relationships.length,
          },
          metadata: { investigationTitle: current.investigationTitle },
        },
        tx,
      );
    });
  }

  async getInvestigationGraph(
    userId: string,
    investigationId: string,
  ): Promise<InvestigationGraphPayload> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    const db = this.database.db;

    const [entityRows, relRows, evidenceRows] = await Promise.all([
      db
        .select()
        .from(entities)
        .where(eq(entities.investigationId, investigationId))
        .orderBy(asc(entities.name)),
      db
        .select()
        .from(relationships)
        .where(eq(relationships.investigationId, investigationId))
        .orderBy(asc(relationships.createdAt)),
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

    const nodes = await this.hydrateEntities(
      entityRows.map((ent) => ({ ent, investigationTitle: inv.title })),
    );
    const edges = await this.hydrateRelationships(relRows);

    return {
      investigationId: inv.id,
      investigationTitle: inv.title,
      nodes,
      edges,
      availableEvidence: evidenceRows.map((ev) => ({
        id: ev.id,
        title: ev.title,
        evidenceType: ev.evidenceType as EvidenceType,
        originalFilename: ev.originalFilename,
      })),
    };
  }

  async createRelationship(
    userId: string,
    investigationId: string,
    input: CreateRelationshipInput,
  ): Promise<RelationshipRecord> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    const db = this.database.db;

    const endpointRows = await db
      .select({ id: entities.id, name: entities.name })
      .from(entities)
      .where(
        and(
          eq(entities.investigationId, investigationId),
          inArray(entities.id, [input.sourceEntityId, input.targetEntityId]),
        ),
      );
    if (endpointRows.length < 2) {
      throw new BadRequestError('Both ends of a connection must be in this case.');
    }

    if (input.supportingEvidenceIds.length > 0) {
      const validEv = await db
        .select({ id: evidence.id })
        .from(evidence)
        .where(
          and(
            eq(evidence.investigationId, investigationId),
            inArray(evidence.id, input.supportingEvidenceIds),
          ),
        );
      if (validEv.length !== new Set(input.supportingEvidenceIds).size) {
        throw new BadRequestError('Some of this evidence is not in this case.');
      }
    }

    const createdRow = await db.transaction(async (tx) => {
      const now = new Date();
      const [inserted] = await tx
        .insert(relationships)
        .values({
          investigationId,
          sourceEntityId: input.sourceEntityId,
          targetEntityId: input.targetEntityId,
          relationshipType: input.relationshipType,
          description: input.description,
          directionality: input.directionality,
          confidence: input.confidence,
          assessmentStatus: input.assessmentStatus,
          provenance: input.provenance,
          notes: input.notes,
          supportingEvidenceIds: Array.from(new Set(input.supportingEvidenceIds)),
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
          actionType: 'relationship.created',
          targetType: 'relationship',
          targetId: inserted!.id,
          afterState: {
            sourceEntityId: inserted!.sourceEntityId,
            targetEntityId: inserted!.targetEntityId,
            relationshipType: inserted!.relationshipType,
            directionality: inserted!.directionality,
            assessmentStatus: inserted!.assessmentStatus,
            supportingEvidenceCount: inserted!.supportingEvidenceIds.length,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );

      return inserted!;
    });

    const [hydrated] = await this.hydrateRelationships([createdRow]);
    return hydrated!;
  }

  async updateRelationship(
    userId: string,
    investigationId: string,
    relationshipId: string,
    input: UpdateRelationshipInput,
  ): Promise<RelationshipRecord> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    const db = this.database.db;

    const [existing] = await db
      .select()
      .from(relationships)
      .where(
        and(
          eq(relationships.id, relationshipId),
          eq(relationships.investigationId, investigationId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError('This connection no longer exists.');
    }

    if (input.supportingEvidenceIds && input.supportingEvidenceIds.length > 0) {
      const validEv = await db
        .select({ id: evidence.id })
        .from(evidence)
        .where(
          and(
            eq(evidence.investigationId, investigationId),
            inArray(evidence.id, input.supportingEvidenceIds),
          ),
        );
      if (validEv.length !== new Set(input.supportingEvidenceIds).size) {
        throw new BadRequestError('Some of this evidence is not in this case.');
      }
    }

    const updatedRow = await db.transaction(async (tx) => {
      const now = new Date();
      const [row] = await tx
        .update(relationships)
        .set({
          ...(input.relationshipType !== undefined ? { relationshipType: input.relationshipType } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.directionality !== undefined ? { directionality: input.directionality } : {}),
          ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
          ...(input.assessmentStatus !== undefined ? { assessmentStatus: input.assessmentStatus } : {}),
          ...(input.provenance !== undefined
            ? { provenance: { ...(existing.provenance ?? {}), ...input.provenance } }
            : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.supportingEvidenceIds !== undefined
            ? { supportingEvidenceIds: Array.from(new Set(input.supportingEvidenceIds)) }
            : {}),
          updatedAt: now,
        })
        .where(eq(relationships.id, relationshipId))
        .returning();

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'relationship.updated',
          targetType: 'relationship',
          targetId: relationshipId,
          beforeState: {
            relationshipType: existing.relationshipType,
            directionality: existing.directionality,
            confidence: existing.confidence,
            assessmentStatus: existing.assessmentStatus,
            supportingEvidenceIds: existing.supportingEvidenceIds,
          },
          afterState: {
            relationshipType: row!.relationshipType,
            directionality: row!.directionality,
            confidence: row!.confidence,
            assessmentStatus: row!.assessmentStatus,
            supportingEvidenceIds: row!.supportingEvidenceIds,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );

      return row!;
    });

    const [hydrated] = await this.hydrateRelationships([updatedRow]);
    return hydrated!;
  }

  async deleteRelationship(
    userId: string,
    investigationId: string,
    relationshipId: string,
  ): Promise<void> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    const db = this.database.db;

    const [existing] = await db
      .select()
      .from(relationships)
      .where(
        and(
          eq(relationships.id, relationshipId),
          eq(relationships.investigationId, investigationId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError('This connection no longer exists.');
    }

    await db.transaction(async (tx) => {
      await tx.delete(relationships).where(eq(relationships.id, relationshipId));
      await tx
        .update(investigations)
        .set({ updatedAt: new Date() })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'relationship.deleted',
          targetType: 'relationship',
          targetId: relationshipId,
          beforeState: {
            sourceEntityId: existing.sourceEntityId,
            targetEntityId: existing.targetEntityId,
            relationshipType: existing.relationshipType,
          },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );
    });
  }

  async saveLayout(
    userId: string,
    investigationId: string,
    input: SaveGraphLayoutInput,
  ): Promise<{ updatedCount: number }> {
    const inv = await this.requireOwnedInvestigation(userId, investigationId);
    let updatedCount = 0;

    await this.database.db.transaction(async (tx) => {
      const now = new Date();
      for (const pos of input.positions) {
        const res = await tx
          .update(entities)
          .set({
            graphX: pos.graphX,
            graphY: pos.graphY,
            ...(pos.pinned !== undefined ? { pinned: pos.pinned } : {}),
            updatedAt: now,
          })
          .where(and(eq(entities.id, pos.entityId), eq(entities.investigationId, investigationId)))
          .returning({ id: entities.id });
        if (res.length > 0) updatedCount += 1;
      }

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'graph.layout_saved',
          targetType: 'investigation',
          targetId: investigationId,
          afterState: { updatedNodes: updatedCount },
          metadata: { investigationTitle: inv.title },
        },
        tx,
      );
    });

    return { updatedCount };
  }
}
