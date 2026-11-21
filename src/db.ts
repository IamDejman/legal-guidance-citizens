import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export type Row = Record<string, unknown>;

/** The only database surface the app uses, so Postgres and PGlite are interchangeable. */
export interface Db {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

/** In-process Postgres with pgvector. Used for tests, local work and the site. */
export async function openPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { vector } = await import('@electric-sql/pglite-pgvector');
  const pg = await PGlite.create({ dataDir, extensions: { vector } });
  type Runner = Pick<typeof pg, 'query' | 'exec'>;
  const wrap = (runner: Runner): Db => ({
    query: async <T extends Row>(sql: string, params: unknown[] = []) =>
      (await runner.query<T>(sql, params)).rows,
    exec: async (sql) => {
      await runner.exec(sql);
    },
    tx: (fn) => pg.transaction((t) => fn(wrap(t))) as Promise<Awaited<ReturnType<typeof fn>>>,
    close: () => pg.close(),
  });
  return wrap(pg);
}

/** A real Postgres server (needs the pgvector extension available). */
export async function openPostgres(connectionString: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString });
  type Runner = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };
  const wrap = (runner: Runner): Db => ({
    query: async <T extends Row>(sql: string, params: unknown[] = []) =>
      (await runner.query(sql, params)).rows as T[],
    exec: async (sql) => {
      await runner.query(sql);
    },
    tx: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const out = await fn(wrap(client));
        await client.query('commit');
        return out;
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  });
  return wrap(pool);
}

export function openDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  return url ? openPostgres(url) : openPglite(process.env.PGLITE_DIR);
}

/** The chat and analytics database's own migrations. */
export const CHAT_MIGRATIONS = fileURLToPath(new URL('../migrations/chats/', import.meta.url));

/** Apply every migration in `dir` that has not run yet, in filename order. */
export async function migrate(db: Db, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  await db.exec(
    'create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())',
  );
  const done = new Set((await db.query<{ name: string }>('select name from schema_migrations')).map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(path.join(dir, file), 'utf8');
    await db.tx(async (t) => {
      await t.exec(sql);
      await t.query('insert into schema_migrations (name) values ($1)', [file]);
    });
    applied.push(file);
  }
  return applied;
}
