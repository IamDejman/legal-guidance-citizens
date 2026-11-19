import type { Field, SqlParameter } from '@aws-sdk/client-rds-data';
import type { Db, Row } from './db.ts';

/** Where an Aurora database is, for the RDS Data API. Credentials come from the usual AWS environment variables. */
export interface DataApiTarget {
  resourceArn: string;
  secretArn: string;
  database: string;
}

/** The part of RDSDataClient this adapter uses, so tests can pass a fake. */
export interface DataApiClient {
  send(command: object): Promise<{ formattedRecords?: string; transactionId?: string }>;
}

/** `$1` placeholders become `:p1`, the Data API's named parameters. Only for SQL written in this repository. */
export const named = (sql: string): string => sql.replace(/\$(\d+)/g, ':p$1');

export function field(value: unknown): Field {
  if (value === null || value === undefined) return { isNull: true };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { longValue: value } : { doubleValue: value };
  if (typeof value === 'string') return { stringValue: value };
  return { stringValue: JSON.stringify(value) };
}

export const parameters = (params: unknown[]): SqlParameter[] => params.map((value, i) => ({ name: `p${i + 1}`, value: field(value) }));

/** A migration file as single statements, since the Data API runs one at a time. */
export const statements = (sql: string): string[] =>
  sql
    .split(/;\s*(?:\n|$)/)
    .map((part) => part.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);

const RESUMING = 'DatabaseResumingException';
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * An Aurora database through the RDS Data API: HTTPS calls signed with AWS credentials, so no database port is open
 * to the internet. A paused database answers DatabaseResumingException while it wakes, so calls retry for up to a
 * minute.
 */
export async function openDataApi(target: DataApiTarget, given?: DataApiClient): Promise<Db> {
  const sdk = await import('@aws-sdk/client-rds-data');
  const client: DataApiClient = given ?? new sdk.RDSDataClient({});
  const call = async (command: object): Promise<{ formattedRecords?: string; transactionId?: string }> => {
    for (let wait = 1000; ; wait *= 2) {
      try {
        return await client.send(command);
      } catch (err: unknown) {
        if (!(err instanceof Error && err.name === RESUMING) || wait > 32_000) throw err;
        await sleep(wait);
      }
    }
  };
  const at = { resourceArn: target.resourceArn, secretArn: target.secretArn, database: target.database };

  const wrap = (transactionId?: string): Db => ({
    query: async <T extends Row>(sql: string, params: unknown[] = []) => {
      const out = await call(
        new sdk.ExecuteStatementCommand({ ...at, sql: named(sql), parameters: parameters(params), formatRecordsAs: 'JSON', transactionId }),
      );
      return (out.formattedRecords ? JSON.parse(out.formattedRecords) : []) as T[];
    },
    exec: async (sql) => {
      for (const one of statements(sql)) await call(new sdk.ExecuteStatementCommand({ ...at, sql: one, transactionId }));
    },
    tx: async (fn) => {
      if (transactionId) return fn(wrap(transactionId));
      const begun = await call(new sdk.BeginTransactionCommand(at));
      const id = begun.transactionId;
      if (!id) throw new Error('Data API began no transaction');
      try {
        const result = await fn(wrap(id));
        await call(new sdk.CommitTransactionCommand({ resourceArn: at.resourceArn, secretArn: at.secretArn, transactionId: id }));
        return result;
      } catch (err) {
        await call(new sdk.RollbackTransactionCommand({ resourceArn: at.resourceArn, secretArn: at.secretArn, transactionId: id })).catch(() => {});
        throw err;
      }
    },
    close: async () => {},
  });
  return wrap();
}
