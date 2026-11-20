import { openDataApi } from './dataapi.ts';
import { CHAT_MIGRATIONS, migrate, openPostgres, type Db } from './db.ts';

/** Saved chats and analytics are deleted after this many days. The page tells people so. */
export const KEEP_DAYS = 365;

export const LANGS = ['en', 'pcm', 'yo', 'ig', 'ha'] as const;
export type Lang = (typeof LANGS)[number];

export type Outcome = 'done' | 'failed' | 'refusal' | 'stopped';

export interface ReplyRecord {
  chat: string;
  seq: number;
  visitor: string | null;
  /** The account that asked, when signed in. */
  user?: string | null;
  lang: Lang | null;
  /** The person's message as sent to the model, with numbers and emails removed. */
  question: string;
  /** The reply as the page showed it. */
  reply: string;
  outcome: Outcome;
  removed: number;
  cited: string[];
  /** What the model searched the law for, with numbers and emails removed. */
  searches?: string[];
  /** Every provision the searches gave the model, by citation. */
  found?: string[];
  model: string;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number | null } | null;
  firstTextMs: number | null;
  totalMs: number;
}

export type Props = Record<string, string | number | boolean>;

export interface EventRecord {
  name: string;
  visitor?: string | null;
  session?: string | null;
  chat?: string | null;
  lang?: Lang | null;
  props?: Props;
}

/** Where chats and page events are kept. */
export interface Recorder {
  /** Resolves once the tables exist. */
  ready(): Promise<void>;
  reply(record: ReplyRecord): Promise<void>;
  /** A thumbs up (1) or down (-1) on a saved reply, or null to take it back. False when there is no such reply. */
  rate(chat: string, seq: number, rating: 1 | -1 | null): Promise<boolean>;
  events(batch: EventRecord[]): Promise<void>;
  /** The database, for the analytics page. */
  readonly db: Db;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
export const isLang = (value: unknown): value is Lang => typeof value === 'string' && (LANGS as readonly string[]).includes(value);

/** The chats database: Aurora through the Data API when it is configured, or any Postgres by URL. */
export async function openChats(env: NodeJS.ProcessEnv = process.env): Promise<Db | undefined> {
  const { CHATS_CLUSTER_ARN: cluster, CHATS_SECRET_ARN: secret, CHATS_DATABASE_URL: url } = env;
  if (cluster && secret) return openDataApi({ resourceArn: cluster, secretArn: secret, database: env.CHATS_DATABASE ?? 'chats' });
  return url ? openPostgres(url) : undefined;
}

/**
 * Records into a Postgres database with the chat migrations. The schema is made on first use, and once a day the
 * rows older than KEEP_DAYS are deleted.
 */
export function dbRecorder(db: Db): Recorder {
  let ready: Promise<unknown> | null = null;
  let purged = '';
  let purging: Promise<void> | null = null;
  const prepare = async (): Promise<void> => {
    if (!ready) {
      const made = migrate(db, CHAT_MIGRATIONS);
      made.catch(() => {
        if (ready === made) ready = null;
      });
      ready = made;
    }
    await ready;
    const today = new Date().toISOString().slice(0, 10);
    // The purge is marked done only once it succeeds, and a failed one is retried on the next save without losing it.
    if (purged !== today && !purging) {
      purging = (async () => {
        await db.query(`delete from chat_replies where created_at < now() - make_interval(days => ${KEEP_DAYS})`);
        await db.query(`delete from events where at < now() - make_interval(days => ${KEEP_DAYS})`);
        await db.query('delete from sessions where expires_at < now()');
        await db.query('delete from login_codes where expires_at < now()');
        purged = today;
      })()
        .catch((err: unknown) => console.error(`purging old chats failed: ${err instanceof Error ? err.name : 'unknown'}`))
        .finally(() => {
          purging = null;
        });
    }
    if (purging) await purging;
  };

  return {
    db,
    ready: prepare,
    async reply(r) {
      await prepare();
      const t = r.tokens;
      await db.query(
        `insert into chat_replies (chat_id, seq, visitor, lang, question, reply, outcome, removed, cited, model,
           input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, first_text_ms, total_ms, searches, found, user_id)
         values (cast($1 as uuid), $2, cast($3 as uuid), $4, $5, $6, $7, $8, cast($9 as jsonb), $10, $11, $12, $13, $14, $15, $16, $17,
           cast($18 as jsonb), cast($19 as jsonb), cast($20 as uuid))
         on conflict (chat_id, seq) do update set
           visitor = excluded.visitor, lang = excluded.lang, question = excluded.question, reply = excluded.reply,
           outcome = excluded.outcome, removed = excluded.removed, cited = excluded.cited, model = excluded.model,
           input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
           cache_read_tokens = excluded.cache_read_tokens, cache_write_tokens = excluded.cache_write_tokens,
           cost_usd = excluded.cost_usd, first_text_ms = excluded.first_text_ms, total_ms = excluded.total_ms,
           searches = excluded.searches, found = excluded.found, user_id = excluded.user_id, rating = null, rated_at = null, created_at = now()`,
        [
          r.chat, r.seq, r.visitor, r.lang, r.question, r.reply, r.outcome, r.removed, JSON.stringify(r.cited), r.model,
          t?.input ?? null, t?.output ?? null, t?.cacheRead ?? null, t?.cacheWrite ?? null, t?.cost ?? null,
          r.firstTextMs, r.totalMs, JSON.stringify(r.searches ?? []), JSON.stringify(r.found ?? []), r.user ?? null,
        ],
      );
    },
    async rate(chat, seq, rating) {
      await prepare();
      const rows = await db.query(
        `update chat_replies set rating = cast($3 as smallint), rated_at = case when cast($3 as smallint) is null then null else now() end
         where chat_id = cast($1 as uuid) and seq = $2 returning seq`,
        [chat, seq, rating],
      );
      return rows.length > 0;
    },
    async events(batch) {
      if (!batch.length) return;
      await prepare();
      // One statement per batch: a row per event from parallel JSON arrays.
      await db.query(
        `insert into events (name, visitor, session, chat_id, lang, props)
         select e->>'name', cast(e->>'visitor' as uuid), cast(e->>'session' as uuid), cast(e->>'chat' as uuid), e->>'lang',
                coalesce(e->'props', '{}'::jsonb)
         from jsonb_array_elements(cast($1 as jsonb)) as e`,
        [JSON.stringify(batch.map((e) => ({ name: e.name, visitor: e.visitor ?? null, session: e.session ?? null, chat: e.chat ?? null, lang: e.lang ?? null, props: e.props ?? {} })))],
      );
    },
  };
}
