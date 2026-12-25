import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import pg from 'pg';
import { MIGRATIONS } from './migrations/index.js';
import { schema, type ObscuraSchema } from './schema/index.js';

export type DatabaseDriver = 'postgres' | 'pglite';
export type DrizzleClient = NodePgDatabase<ObscuraSchema> | PgliteDatabase<ObscuraSchema>;

export interface DatabaseOptions {
  connectionString?: string;
}

export interface ObscuraDatabase {
  readonly driver: DatabaseDriver;
  readonly db: NodePgDatabase<ObscuraSchema>;
  migrate(): Promise<string[]>;
  healthCheck(): Promise<boolean>;
  close(): Promise<void>;
}

function findWorkspaceRoot(startDir: string): string {
  let current = path.resolve(startDir);
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return startDir;
}

function resolvePgliteDir(connectionString: string): string | undefined {
  if (connectionString === ':memory:' || connectionString === 'pglite://memory') {
    return undefined;
  }
  const stripped = connectionString.replace(/^pglite:\/\//, '');
  const baseDir = findWorkspaceRoot(process.cwd());
  const resolved = path.isAbsolute(stripped) ? stripped : path.resolve(baseDir, stripped);
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

export async function createDatabase(options: DatabaseOptions = {}): Promise<ObscuraDatabase> {
  const connectionString =
    options.connectionString ??
    process.env.DATABASE_URL ??
    'pglite://infrastructure/storage/pgdata';

  const isExternalPostgres =
    connectionString.startsWith('postgres://') || connectionString.startsWith('postgresql://');

  if (isExternalPostgres) {
    const pool = new pg.Pool({
      connectionString,
      max: 15,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    const db = drizzlePg(pool, { schema });

    return {
      driver: 'postgres',
      db,
      async migrate(): Promise<string[]> {
        return runMigrations(async (stmt, params) => {
          const res = await pool.query(stmt, params);
          return res.rows as Array<Record<string, unknown>>;
        });
      },
      async healthCheck(): Promise<boolean> {
        const res = await db.execute(sql`SELECT 1 AS ok`);
        return res.rows.length > 0;
      },
      async close(): Promise<void> {
        await pool.end();
      },
    };
  }

  const dataDir = resolvePgliteDir(connectionString);
  const pglite = dataDir ? new PGlite(dataDir) : new PGlite();
  await pglite.waitReady;

  const db = drizzlePglite(pglite, { schema }) as unknown as NodePgDatabase<ObscuraSchema>;

  return {
    driver: 'pglite',
    db,
    async migrate(): Promise<string[]> {
      return runMigrations(async (stmt, params) => {
        const res = await pglite.query<Record<string, unknown>>(stmt, params);
        return res.rows;
      });
    },
    async healthCheck(): Promise<boolean> {
      const res = await pglite.query<{ ok: number }>('SELECT 1 AS ok');
      return res.rows[0]?.ok === 1;
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };
}

async function runMigrations(
  exec: (statement: string, params?: unknown[]) => Promise<Array<Record<string, unknown>>>,
): Promise<string[]> {
  await exec(`
    CREATE TABLE IF NOT EXISTS _obscura_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const appliedRows = await exec('SELECT id FROM _obscura_migrations');
  const appliedIds = new Set(appliedRows.map((row) => String(row.id)));
  const newlyApplied: string[] = [];

  for (const migration of MIGRATIONS) {
    if (appliedIds.has(migration.id)) {
      continue;
    }
    await exec('BEGIN');
    try {
      for (const statement of migration.statements) {
        await exec(statement);
      }
      await exec('INSERT INTO _obscura_migrations (id) VALUES ($1)', [migration.id]);
      await exec('COMMIT');
      newlyApplied.push(migration.id);
    } catch (error) {
      await exec('ROLLBACK');
      throw error;
    }
  }

  return newlyApplied;
}
