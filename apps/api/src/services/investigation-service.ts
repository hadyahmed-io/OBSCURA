import {
  and,
  asc,
  count,
  desc,
  entities,
  eq,
  events,
  evidence,
  hypotheses,
  ilike,
  inArray,
  inconsistencies,
  investigationNotes,
  investigations,
  investigationTags,
  ne,
  or,
  sql,
  tags,
  users,
  type DatabaseDriver,
  type ObscuraDatabase,
} from '@obscura/database';
import {
  computeTotalPages,
  deduplicateTags,
  deterministicTagColor,
  normalizeTagName,
  type CommandCenterSummary,
  type CreateInvestigationInput,
  type CreateNoteInput,
  type DuplicateInvestigationInput,
  type EpistemicLabel,
  type EvidenceProcessingStatus,
  type EvidenceType,
  type InvestigationCategory,
  type InvestigationDetail,
  type InvestigationNoteRecord,
  type InvestigationPriority,
  type InvestigationStatus,
  type InvestigationSummary,
  type ListInvestigationsQuery,
  type PaginatedResult,
  type TagRecord,
  type UpdateInvestigationInput,
  type UpdateNoteInput,
} from '@obscura/shared';
import type { LocalEvidenceStorage } from '@obscura/storage';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/http-errors.js';
import { containsPattern } from '../utils/sql.js';
import type { AuditService } from './audit-service.js';

type TransactionClient = Parameters<Parameters<ObscuraDatabase['db']['transaction']>[0]>[0];

function priorityRankSql() {
  return sql`CASE ${investigations.priority}
    WHEN 'critical' THEN 4
    WHEN 'high' THEN 3
    WHEN 'medium' THEN 2
    ELSE 1
  END`;
}

export class InvestigationService {
  constructor(
    private readonly database: ObscuraDatabase,
    private readonly auditService: AuditService,
    private readonly storage?: LocalEvidenceStorage,
  ) {}

  private assertOwnership(ownerId: string, userId: string): void {
    if (ownerId !== userId) {
      throw new ForbiddenError('You cannot open this case.');
    }
  }

  private async syncInvestigationTags(
    tx: TransactionClient,
    userId: string,
    investigationId: string,
    rawTagNames: string[],
  ): Promise<TagRecord[]> {
    const uniqueNames = deduplicateTags(rawTagNames);

    await tx
      .delete(investigationTags)
      .where(eq(investigationTags.investigationId, investigationId));

    if (uniqueNames.length === 0) {
      return [];
    }

    const normalizedNames = uniqueNames.map(normalizeTagName);
    const existingRows = await tx
      .select()
      .from(tags)
      .where(
        and(
          eq(tags.ownerId, userId),
          sql`${tags.investigationId} IS NULL`,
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
            investigationId: null,
            name,
            normalizedName: norm,
            color: deterministicTagColor(name),
          })
          .returning();
        tagRow = inserted!;
        byNorm.set(norm, tagRow);
      }

      await tx
        .insert(investigationTags)
        .values({
          investigationId,
          tagId: tagRow.id,
        })
        .onConflictDoNothing();

      resolved.push({
        id: tagRow.id,
        name: tagRow.name,
        color: tagRow.color,
      });
    }

    return resolved;
  }

  private async hydrateSummaries(
    rows: Array<{
      inv: typeof investigations.$inferSelect;
      ownerName: string;
    }>,
  ): Promise<InvestigationSummary[]> {
    if (rows.length === 0) {
      return [];
    }

    const db = this.database.db;
    const invIds = rows.map((r) => r.inv.id);

    const [tagRows, evRows, entRows, evtRows, noteRows, incRows, hypRows] = await Promise.all([
      db
        .select({
          investigationId: investigationTags.investigationId,
          id: tags.id,
          name: tags.name,
          color: tags.color,
        })
        .from(investigationTags)
        .innerJoin(tags, eq(investigationTags.tagId, tags.id))
        .where(inArray(investigationTags.investigationId, invIds)),
      db
        .select({ investigationId: evidence.investigationId, total: count() })
        .from(evidence)
        .where(inArray(evidence.investigationId, invIds))
        .groupBy(evidence.investigationId),
      db
        .select({ investigationId: entities.investigationId, total: count() })
        .from(entities)
        .where(inArray(entities.investigationId, invIds))
        .groupBy(entities.investigationId),
      db
        .select({ investigationId: events.investigationId, total: count() })
        .from(events)
        .where(inArray(events.investigationId, invIds))
        .groupBy(events.investigationId),
      db
        .select({ investigationId: investigationNotes.investigationId, total: count() })
        .from(investigationNotes)
        .where(inArray(investigationNotes.investigationId, invIds))
        .groupBy(investigationNotes.investigationId),
      db
        .select({ investigationId: inconsistencies.investigationId, total: count() })
        .from(inconsistencies)
        .where(
          and(
            inArray(inconsistencies.investigationId, invIds),
            eq(inconsistencies.status, 'unresolved'),
          ),
        )
        .groupBy(inconsistencies.investigationId),
      db
        .select({ investigationId: hypotheses.investigationId, total: count() })
        .from(hypotheses)
        .where(inArray(hypotheses.investigationId, invIds))
        .groupBy(hypotheses.investigationId),
    ]);

    const tagsByInv = new Map<string, TagRecord[]>();
    for (const row of tagRows) {
      const list = tagsByInv.get(row.investigationId) ?? [];
      list.push({ id: row.id, name: row.name, color: row.color });
      tagsByInv.set(row.investigationId, list);
    }

    const toCountMap = (list: Array<{ investigationId: string; total: number }>) =>
      new Map(list.map((item) => [item.investigationId, Number(item.total)]));

    const evMap = toCountMap(evRows);
    const entMap = toCountMap(entRows);
    const evtMap = toCountMap(evtRows);
    const noteMap = toCountMap(noteRows);
    const incMap = toCountMap(incRows);
    const hypMap = toCountMap(hypRows);

    return rows.map(({ inv, ownerName }) => ({
      id: inv.id,
      ownerId: inv.ownerId,
      ownerName,
      title: inv.title,
      description: inv.description,
      objectives: inv.objectives,
      category: inv.category as InvestigationCategory,
      status: inv.status as InvestigationStatus,
      priority: inv.priority as InvestigationPriority,
      progress: inv.progress,
      isDemo: inv.isDemo,
      tags: (tagsByInv.get(inv.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
      evidenceCount: evMap.get(inv.id) ?? 0,
      entityCount: entMap.get(inv.id) ?? 0,
      eventCount: evtMap.get(inv.id) ?? 0,
      noteCount: noteMap.get(inv.id) ?? 0,
      unresolvedInconsistencyCount: incMap.get(inv.id) ?? 0,
      hypothesisCount: hypMap.get(inv.id) ?? 0,
      archivedAt: inv.archivedAt ? inv.archivedAt.toISOString() : null,
      createdAt: inv.createdAt.toISOString(),
      updatedAt: inv.updatedAt.toISOString(),
    }));
  }

  async list(
    userId: string,
    query: ListInvestigationsQuery,
  ): Promise<PaginatedResult<InvestigationSummary>> {
    const db = this.database.db;
    const conditions = [eq(investigations.ownerId, userId)];

    if (query.status === 'non_archived') {
      conditions.push(ne(investigations.status, 'archived'));
    } else if (query.status !== 'all') {
      conditions.push(eq(investigations.status, query.status));
    }

    if (query.category !== 'all') {
      conditions.push(eq(investigations.category, query.category));
    }

    if (query.priority !== 'all') {
      conditions.push(eq(investigations.priority, query.priority));
    }

    if (query.tag && query.tag.trim().length > 0) {
      const normTag = normalizeTagName(query.tag);
      const tagged = await db
        .select({ investigationId: investigationTags.investigationId })
        .from(investigationTags)
        .innerJoin(tags, eq(investigationTags.tagId, tags.id))
        .where(and(eq(tags.ownerId, userId), eq(tags.normalizedName, normTag)));
      const taggedIds = tagged.map((r) => r.investigationId);
      if (taggedIds.length === 0) {
        return {
          items: [],
          total: 0,
          page: query.page,
          pageSize: query.pageSize,
          totalPages: 1,
        };
      }
      conditions.push(inArray(investigations.id, taggedIds));
    }

    if (query.search && query.search.trim().length > 0) {
      const pattern = containsPattern(query.search);
      const taggedMatches = await db
        .select({ investigationId: investigationTags.investigationId })
        .from(investigationTags)
        .innerJoin(tags, eq(investigationTags.tagId, tags.id))
        .where(and(eq(tags.ownerId, userId), ilike(tags.name, pattern)));
      const tagMatchIds = taggedMatches.map((r) => r.investigationId);

      const searchClauses = [
        ilike(investigations.title, pattern),
        ilike(investigations.description, pattern),
        ilike(investigations.objectives, pattern),
      ];
      if (tagMatchIds.length > 0) {
        searchClauses.push(inArray(investigations.id, tagMatchIds));
      }
      conditions.push(or(...searchClauses)!);
    }

    const whereClause = and(...conditions);

    const [totalRow] = await db
      .select({ total: count() })
      .from(investigations)
      .where(whereClause);

    const total = Number(totalRow?.total ?? 0);
    const offset = (query.page - 1) * query.pageSize;

    const direction = query.sortOrder === 'asc' ? asc : desc;
    let orderExpr;
    switch (query.sortBy) {
      case 'createdAt':
        orderExpr = direction(investigations.createdAt);
        break;
      case 'title':
        orderExpr = direction(investigations.title);
        break;
      case 'progress':
        orderExpr = direction(investigations.progress);
        break;
      case 'priority':
        orderExpr = query.sortOrder === 'asc' ? asc(priorityRankSql()) : desc(priorityRankSql());
        break;
      default:
        orderExpr = direction(investigations.updatedAt);
        break;
    }

    const rows = await db
      .select({
        inv: investigations,
        ownerName: users.displayName,
      })
      .from(investigations)
      .innerJoin(users, eq(investigations.ownerId, users.id))
      .where(whereClause)
      .orderBy(orderExpr, desc(investigations.createdAt))
      .limit(query.pageSize)
      .offset(offset);

    const items = await this.hydrateSummaries(rows);

    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: computeTotalPages(total, query.pageSize),
    };
  }

  /** Every case the user owns, newest change first. */
  async listAll(userId: string): Promise<InvestigationSummary[]> {
    const rows = await this.database.db
      .select({ inv: investigations, ownerName: users.displayName })
      .from(investigations)
      .innerJoin(users, eq(investigations.ownerId, users.id))
      .where(eq(investigations.ownerId, userId))
      .orderBy(desc(investigations.updatedAt));
    return this.hydrateSummaries(rows);
  }

  async create(userId: string, input: CreateInvestigationInput): Promise<InvestigationDetail> {
    const createdId = await this.database.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(investigations)
        .values({
          ownerId: userId,
          title: input.title,
          description: input.description,
          objectives: input.objectives,
          category: input.category,
          status: input.status,
          priority: input.priority,
          progress: input.progress,
        })
        .returning();

      const syncedTags = await this.syncInvestigationTags(tx, userId, inserted!.id, input.tags);

      await this.auditService.record(
        {
          investigationId: inserted!.id,
          actorId: userId,
          actionType: 'investigation.created',
          targetType: 'investigation',
          targetId: inserted!.id,
          afterState: {
            title: inserted!.title,
            category: inserted!.category,
            status: inserted!.status,
            priority: inserted!.priority,
            progress: inserted!.progress,
            tags: syncedTags.map((t) => t.name),
          },
          metadata: { investigationTitle: inserted!.title },
        },
        tx,
      );

      return inserted!.id;
    });

    return this.getById(userId, createdId);
  }

  async getById(userId: string, investigationId: string): Promise<InvestigationDetail> {
    const db = this.database.db;

    const [row] = await db
      .select({
        inv: investigations,
        ownerName: users.displayName,
      })
      .from(investigations)
      .innerJoin(users, eq(investigations.ownerId, users.id))
      .where(eq(investigations.id, investigationId))
      .limit(1);

    if (!row) {
      throw new NotFoundError('This case does not exist, or was deleted.');
    }
    this.assertOwnership(row.inv.ownerId, userId);

    const [summary] = await this.hydrateSummaries([row]);

    const noteRows = await db
      .select({
        note: investigationNotes,
        authorName: users.displayName,
      })
      .from(investigationNotes)
      .innerJoin(users, eq(investigationNotes.authorId, users.id))
      .where(eq(investigationNotes.investigationId, investigationId))
      .orderBy(desc(investigationNotes.updatedAt));

    const notes: InvestigationNoteRecord[] = noteRows.map(({ note, authorName }) => ({
      id: note.id,
      investigationId: note.investigationId,
      authorId: note.authorId,
      authorName,
      title: note.title,
      content: note.content,
      epistemicLabel: note.epistemicLabel as EpistemicLabel,
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
    }));

    const auditPage = await this.auditService.listForUser(userId, {
      investigationId,
      page: 1,
      pageSize: 25,
    });

    return {
      ...summary!,
      notes,
      recentActivity: auditPage.items,
    };
  }

  async update(
    userId: string,
    investigationId: string,
    input: UpdateInvestigationInput,
  ): Promise<InvestigationDetail> {
    const current = await this.getById(userId, investigationId);

    await this.database.db.transaction(async (tx) => {
      const nextStatus = input.status ?? current.status;
      let archivedAt: Date | null | undefined = undefined;
      if (input.status === 'archived' && current.status !== 'archived') {
        archivedAt = new Date();
      } else if (input.status && input.status !== 'archived' && current.status === 'archived') {
        archivedAt = null;
      }

      const [updated] = await tx
        .update(investigations)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.objectives !== undefined ? { objectives: input.objectives } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.progress !== undefined ? { progress: input.progress } : {}),
          ...(archivedAt !== undefined ? { archivedAt } : {}),
          updatedAt: new Date(),
        })
        .where(eq(investigations.id, investigationId))
        .returning();

      const nextTags =
        input.tags !== undefined
          ? await this.syncInvestigationTags(tx, userId, investigationId, input.tags)
          : current.tags;

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'investigation.updated',
          targetType: 'investigation',
          targetId: investigationId,
          beforeState: {
            title: current.title,
            description: current.description,
            objectives: current.objectives,
            category: current.category,
            status: current.status,
            priority: current.priority,
            progress: current.progress,
            tags: current.tags.map((t) => t.name),
          },
          afterState: {
            title: updated!.title,
            description: updated!.description,
            objectives: updated!.objectives,
            category: updated!.category,
            status: nextStatus,
            priority: updated!.priority,
            progress: updated!.progress,
            tags: nextTags.map((t) => t.name),
          },
          metadata: { investigationTitle: updated!.title },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId);
  }

  async archive(userId: string, investigationId: string): Promise<InvestigationDetail> {
    const current = await this.getById(userId, investigationId);
    if (current.status === 'archived') {
      return current;
    }

    await this.database.db.transaction(async (tx) => {
      const now = new Date();
      await tx
        .update(investigations)
        .set({ status: 'archived', archivedAt: now, updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'investigation.archived',
          targetType: 'investigation',
          targetId: investigationId,
          beforeState: { status: current.status },
          afterState: { status: 'archived' },
          metadata: { investigationTitle: current.title },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId);
  }

  async reopen(userId: string, investigationId: string): Promise<InvestigationDetail> {
    const current = await this.getById(userId, investigationId);
    if (current.status !== 'archived') {
      return current;
    }

    await this.database.db.transaction(async (tx) => {
      const now = new Date();
      await tx
        .update(investigations)
        .set({ status: 'active', archivedAt: null, updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'investigation.reopened',
          targetType: 'investigation',
          targetId: investigationId,
          beforeState: { status: 'archived' },
          afterState: { status: 'active' },
          metadata: { investigationTitle: current.title },
        },
        tx,
      );
    });

    return this.getById(userId, investigationId);
  }

  async duplicate(
    userId: string,
    investigationId: string,
    input: DuplicateInvestigationInput,
  ): Promise<InvestigationDetail> {
    const source = await this.getById(userId, investigationId);
    const nextTitle = input.title ?? `${source.title} (Copy)`;

    const clonedId = await this.database.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(investigations)
        .values({
          ownerId: userId,
          title: nextTitle,
          description: source.description,
          objectives: source.objectives,
          category: source.category,
          status: 'draft',
          priority: source.priority,
          progress: 0,
          isDemo: false,
        })
        .returning();

      await this.syncInvestigationTags(
        tx,
        userId,
        inserted!.id,
        source.tags.map((t) => t.name),
      );

      if (input.includeNotes && source.notes.length > 0) {
        await tx.insert(investigationNotes).values(
          source.notes.map((note) => ({
            investigationId: inserted!.id,
            authorId: userId,
            title: note.title,
            content: note.content,
            epistemicLabel: note.epistemicLabel,
          })),
        );
      }

      await this.auditService.record(
        {
          investigationId: inserted!.id,
          actorId: userId,
          actionType: 'investigation.duplicated',
          targetType: 'investigation',
          targetId: inserted!.id,
          afterState: {
            title: inserted!.title,
            status: inserted!.status,
            copiedNotes: input.includeNotes ? source.notes.length : 0,
          },
          metadata: {
            investigationTitle: inserted!.title,
            sourceInvestigationId: source.id,
            sourceInvestigationTitle: source.title,
          },
        },
        tx,
      );

      return inserted!.id;
    });

    return this.getById(userId, clonedId);
  }

  async remove(userId: string, investigationId: string, confirmTitle: string): Promise<void> {
    const current = await this.getById(userId, investigationId);

    if (confirmTitle.trim() !== current.title.trim()) {
      throw new BadRequestError(
        'Confirmation title does not match the investigation title. Deletion cancelled.',
      );
    }

    await this.database.db.transaction(async (tx) => {
      // Remove hypotheses first so `hypothesis_evidence.evidence_id ON DELETE RESTRICT`
      // does not block cascading deletion of the entire investigation.
      await tx.delete(hypotheses).where(eq(hypotheses.investigationId, investigationId));
      await tx.delete(investigations).where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId: null,
          actorId: userId,
          actionType: 'investigation.deleted',
          targetType: 'investigation',
          targetId: investigationId,
          beforeState: {
            id: current.id,
            title: current.title,
            category: current.category,
            status: current.status,
            noteCount: current.noteCount,
            evidenceCount: current.evidenceCount,
          },
          metadata: { investigationTitle: current.title },
        },
        tx,
      );
    });

    if (this.storage) {
      await this.storage.deleteInvestigationBlobs(investigationId).catch(() => {});
    }
  }

  async createNote(
    userId: string,
    investigationId: string,
    input: CreateNoteInput,
  ): Promise<InvestigationNoteRecord> {
    const current = await this.getById(userId, investigationId);

    const created = await this.database.db.transaction(async (tx) => {
      const now = new Date();
      const [inserted] = await tx
        .insert(investigationNotes)
        .values({
          investigationId,
          authorId: userId,
          title: input.title,
          content: input.content,
          epistemicLabel: input.epistemicLabel,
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
          actionType: 'note.created',
          targetType: 'note',
          targetId: inserted!.id,
          afterState: {
            title: inserted!.title,
            epistemicLabel: inserted!.epistemicLabel,
          },
          metadata: { investigationTitle: current.title },
        },
        tx,
      );

      return inserted!;
    });

    return {
      id: created.id,
      investigationId: created.investigationId,
      authorId: created.authorId,
      authorName: current.ownerName,
      title: created.title,
      content: created.content,
      epistemicLabel: created.epistemicLabel as EpistemicLabel,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  async updateNote(
    userId: string,
    investigationId: string,
    noteId: string,
    input: UpdateNoteInput,
  ): Promise<InvestigationNoteRecord> {
    const current = await this.getById(userId, investigationId);
    const existing = current.notes.find((n) => n.id === noteId);
    if (!existing) {
      throw new NotFoundError('This note no longer exists.');
    }

    const updated = await this.database.db.transaction(async (tx) => {
      const now = new Date();
      const [row] = await tx
        .update(investigationNotes)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.content !== undefined ? { content: input.content } : {}),
          ...(input.epistemicLabel !== undefined ? { epistemicLabel: input.epistemicLabel } : {}),
          updatedAt: now,
        })
        .where(
          and(
            eq(investigationNotes.id, noteId),
            eq(investigationNotes.investigationId, investigationId),
          ),
        )
        .returning();

      await tx
        .update(investigations)
        .set({ updatedAt: now })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'note.updated',
          targetType: 'note',
          targetId: noteId,
          beforeState: {
            title: existing.title,
            epistemicLabel: existing.epistemicLabel,
          },
          afterState: {
            title: row!.title,
            epistemicLabel: row!.epistemicLabel,
          },
          metadata: { investigationTitle: current.title },
        },
        tx,
      );

      return row!;
    });

    return {
      id: updated.id,
      investigationId: updated.investigationId,
      authorId: updated.authorId,
      authorName: existing.authorName,
      title: updated.title,
      content: updated.content,
      epistemicLabel: updated.epistemicLabel as EpistemicLabel,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteNote(userId: string, investigationId: string, noteId: string): Promise<void> {
    const current = await this.getById(userId, investigationId);
    const existing = current.notes.find((n) => n.id === noteId);
    if (!existing) {
      throw new NotFoundError('This note no longer exists.');
    }

    await this.database.db.transaction(async (tx) => {
      await tx
        .delete(investigationNotes)
        .where(
          and(
            eq(investigationNotes.id, noteId),
            eq(investigationNotes.investigationId, investigationId),
          ),
        );

      await tx
        .update(investigations)
        .set({ updatedAt: new Date() })
        .where(eq(investigations.id, investigationId));

      await this.auditService.record(
        {
          investigationId,
          actorId: userId,
          actionType: 'note.deleted',
          targetType: 'note',
          targetId: noteId,
          beforeState: {
            title: existing.title,
            epistemicLabel: existing.epistemicLabel,
          },
          metadata: { investigationTitle: current.title },
        },
        tx,
      );
    });
  }

  async getCommandCenter(
    userId: string,
    driver: DatabaseDriver,
    startedAtMs: number,
  ): Promise<CommandCenterSummary> {
    const db = this.database.db;

    const summaries = await this.listAll(userId);

    const activeInvestigations = summaries.filter((i) => i.status === 'active');
    const archivedInvestigations = summaries.filter((i) => i.status === 'archived');
    const pendingReviews = summaries.filter((i) => i.status === 'on_hold' || i.status === 'draft');

    const recentAudit = await this.auditService.listForUser(userId, {
      page: 1,
      pageSize: 12,
    });

    const recentEvidenceRows = await db
      .select({
        id: evidence.id,
        investigationId: evidence.investigationId,
        investigationTitle: investigations.title,
        title: evidence.title,
        evidenceType: evidence.evidenceType,
        originalFilename: evidence.originalFilename,
        fileSize: evidence.fileSize,
        processingStatus: evidence.processingStatus,
        importedAt: evidence.importedAt,
      })
      .from(evidence)
      .innerJoin(investigations, eq(evidence.investigationId, investigations.id))
      .where(eq(investigations.ownerId, userId))
      .orderBy(desc(evidence.importedAt))
      .limit(6);

    return {
      metrics: {
        activeInvestigations: activeInvestigations.length,
        totalInvestigations: summaries.length,
        archivedInvestigations: archivedInvestigations.length,
        totalEvidence: summaries.reduce((acc, s) => acc + s.evidenceCount, 0),
        totalEntities: summaries.reduce((acc, s) => acc + s.entityCount, 0),
        totalEvents: summaries.reduce((acc, s) => acc + s.eventCount, 0),
        unresolvedInconsistencies: summaries.reduce(
          (acc, s) => acc + s.unresolvedInconsistencyCount,
          0,
        ),
        pendingReviews: pendingReviews.length,
      },
      activeInvestigations: activeInvestigations.slice(0, 6),
      recentInvestigations: summaries.filter((i) => i.status !== 'archived').slice(0, 8),
      recentEvidence: recentEvidenceRows.map((row) => ({
        id: row.id,
        investigationId: row.investigationId,
        investigationTitle: row.investigationTitle,
        title: row.title,
        evidenceType: row.evidenceType as EvidenceType,
        originalFilename: row.originalFilename,
        fileSize: row.fileSize,
        processingStatus: row.processingStatus as EvidenceProcessingStatus,
        importedAt: row.importedAt.toISOString(),
      })),
      recentActivity: recentAudit.items,
      systemStatus: {
        databaseDriver: driver,
        uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
      },
    };
  }
}
