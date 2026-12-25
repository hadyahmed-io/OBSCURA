import { afterEach, describe, expect, it } from 'vitest';
import {
  auditEvents,
  createDatabase,
  eq,
  investigationNotes,
  investigations,
  MIGRATIONS,
  type ObscuraDatabase,
  users,
} from './index.js';

describe('@obscura/database PostgreSQL migrations & integrity', () => {
  let database: ObscuraDatabase | null = null;

  afterEach(async () => {
    if (database) {
      await database.close();
      database = null;
    }
  });

  it('applies migrations idempotently and passes health check', async () => {
    database = await createDatabase({ connectionString: ':memory:' });
    const first = await database.migrate();
    expect(first).toEqual(MIGRATIONS.map((m) => m.id));

    const second = await database.migrate();
    expect(second).toEqual([]);
    expect(await database.healthCheck()).toBe(true);
  });

  it('cascades notes on investigation delete while retaining audit trail via SET NULL', async () => {
    database = await createDatabase({ connectionString: ':memory:' });
    await database.migrate();

    const [user] = await database.db
      .insert(users)
      .values({
        email: 'investigator@obscura.local',
        displayName: 'Lead Investigator',
        passwordHash: 'scrypt:test',
      })
      .returning();

    const [inv] = await database.db
      .insert(investigations)
      .values({
        ownerId: user!.id,
        title: 'Case Alpha',
      })
      .returning();

    await database.db.insert(investigationNotes).values({
      investigationId: inv!.id,
      authorId: user!.id,
      title: 'Initial observation',
      content: 'Observed anomalous login timestamp.',
    });

    await database.db.insert(auditEvents).values({
      investigationId: inv!.id,
      actorId: user!.id,
      actionType: 'investigation.created',
      targetType: 'investigation',
      targetId: inv!.id,
      afterState: { title: 'Case Alpha' },
    });

    await database.db.delete(investigations).where(eq(investigations.id, inv!.id));

    const remainingNotes = await database.db
      .select()
      .from(investigationNotes)
      .where(eq(investigationNotes.investigationId, inv!.id));
    expect(remainingNotes).toHaveLength(0);

    const preservedAudit = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.targetId, inv!.id));
    expect(preservedAudit).toHaveLength(1);
    expect(preservedAudit[0]?.investigationId).toBeNull();
  });
});
