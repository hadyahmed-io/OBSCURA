import {
  and,
  eq,
  events,
  hypotheses,
  inconsistencies,
  relationships,
  sql,
  type ObscuraDatabase,
} from '@obscura/database';

type Tx = Parameters<Parameters<ObscuraDatabase['db']['transaction']>[0]>[0];

/** Builds a "contains" pattern in which %, _ and \ typed by the user stand for themselves. */
export function containsPattern(text: string): string {
  return `%${text.trim().replace(/[\\%_]/g, '\\$&')}%`;
}

/**
 * Events, relationships, hypotheses and findings keep the ids of what they refer to in JSON
 * lists, which the database cannot clean up by itself. Call these in the same transaction as
 * the delete, or the lists go on naming records that no longer exist.
 */
export async function dropEvidenceReferences(tx: Tx, investigationId: string, evidenceId: string) {
  for (const table of [events, relationships, inconsistencies]) {
    await tx
      .update(table)
      .set({ supportingEvidenceIds: sql`${table.supportingEvidenceIds} - ${evidenceId}::text` })
      .where(
        and(
          eq(table.investigationId, investigationId),
          sql`${table.supportingEvidenceIds} @> ${JSON.stringify([evidenceId])}::jsonb`,
        ),
      );
  }
}

export async function dropEntityReferences(tx: Tx, investigationId: string, entityId: string) {
  await tx
    .update(events)
    .set({ associatedEntityIds: sql`${events.associatedEntityIds} - ${entityId}::text` })
    .where(
      and(
        eq(events.investigationId, investigationId),
        sql`${events.associatedEntityIds} @> ${JSON.stringify([entityId])}::jsonb`,
      ),
    );
  await tx
    .update(hypotheses)
    .set({ relatedEntityIds: sql`${hypotheses.relatedEntityIds} - ${entityId}::text` })
    .where(
      and(
        eq(hypotheses.investigationId, investigationId),
        sql`${hypotheses.relatedEntityIds} @> ${JSON.stringify([entityId])}::jsonb`,
      ),
    );
}

export async function dropEventReferences(tx: Tx, investigationId: string, eventId: string) {
  await tx
    .update(hypotheses)
    .set({ relatedEventIds: sql`${hypotheses.relatedEventIds} - ${eventId}::text` })
    .where(
      and(
        eq(hypotheses.investigationId, investigationId),
        sql`${hypotheses.relatedEventIds} @> ${JSON.stringify([eventId])}::jsonb`,
      ),
    );
}
