import { prepareAuditEntry, type AuditEntryInput } from '@obscura/core';
import {
  and,
  auditEvents,
  count,
  desc,
  eq,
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
  type ListAuditQuery,
  type PaginatedResult,
} from '@obscura/shared';
import { containsPattern } from '../utils/sql.js';

type DbExecutor = Pick<ObscuraDatabase['db'], 'insert'>;

export class AuditService {
  constructor(private readonly database: ObscuraDatabase) {}

  async record(input: AuditEntryInput, executor?: DbExecutor): Promise<void> {
    const entry = prepareAuditEntry(input);
    const db = executor ?? this.database.db;

    await db.insert(auditEvents).values({
      investigationId: entry.investigationId,
      actorId: entry.actorId,
      actionType: entry.actionType,
      targetType: entry.targetType,
      targetId: entry.targetId,
      beforeState: entry.beforeState,
      afterState: entry.afterState,
      metadata: entry.metadata,
    });
  }

  async listForUser(
    userId: string,
    query: ListAuditQuery,
  ): Promise<PaginatedResult<AuditEventRecord>> {
    const db = this.database.db;

    const ownedInvs = await db
      .select({ id: investigations.id })
      .from(investigations)
      .where(eq(investigations.ownerId, userId));
    const ownedInvIds = ownedInvs.map((row) => row.id);

    const conditions = [];

    if (query.investigationId) {
      if (!ownedInvIds.includes(query.investigationId)) {
        return {
          items: [],
          total: 0,
          page: query.page,
          pageSize: query.pageSize,
          totalPages: 1,
        };
      }
      conditions.push(eq(auditEvents.investigationId, query.investigationId));
    } else if (ownedInvIds.length > 0) {
      conditions.push(
        or(eq(auditEvents.actorId, userId), inArray(auditEvents.investigationId, ownedInvIds)),
      );
    } else {
      conditions.push(eq(auditEvents.actorId, userId));
    }

    if (query.actionType) {
      conditions.push(eq(auditEvents.actionType, query.actionType));
    }

    if (query.search && query.search.trim().length > 0) {
      const pattern = containsPattern(query.search);
      conditions.push(
        or(
          ilike(auditEvents.actionType, pattern),
          ilike(auditEvents.targetType, pattern),
          ilike(auditEvents.targetId, pattern),
          sql`${auditEvents.metadata}::text ILIKE ${pattern}`,
          sql`${auditEvents.afterState}::text ILIKE ${pattern}`,
        )!,
      );
    }

    const whereClause = conditions.length > 1 ? and(...conditions) : conditions[0];

    const [totalRow] = await db
      .select({ total: count() })
      .from(auditEvents)
      .where(whereClause);

    const total = Number(totalRow?.total ?? 0);
    const offset = (query.page - 1) * query.pageSize;

    const rows = await db
      .select({
        id: auditEvents.id,
        investigationId: auditEvents.investigationId,
        investigationTitle: investigations.title,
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
      .leftJoin(investigations, eq(auditEvents.investigationId, investigations.id))
      .where(whereClause)
      .orderBy(desc(auditEvents.createdAt))
      .limit(query.pageSize)
      .offset(offset);

    const items: AuditEventRecord[] = rows.map((row) => ({
      id: row.id,
      investigationId: row.investigationId,
      investigationTitle:
        row.investigationTitle ??
        (typeof row.metadata?.investigationTitle === 'string'
          ? row.metadata.investigationTitle
          : null),
      actorId: row.actorId,
      actorName: row.actorName,
      actionType: row.actionType as AuditActionType,
      targetType: row.targetType as AuditTargetType,
      targetId: row.targetId,
      beforeState: row.beforeState,
      afterState: row.afterState,
      metadata: row.metadata ?? {},
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: computeTotalPages(total, query.pageSize),
    };
  }
}
