import { fileURLToPath } from 'node:url';
import { scrub } from './chat.ts';
import type { Db } from './db.ts';
import { dbRecorder, openChats } from './record.ts';

/** A reply someone marked thumbs down, without the chat, visitor or account it came from. */
export interface ThumbDown {
  lang: string | null;
  question: string;
  reply: string;
  outcome: string;
  cited: string[];
  searches: string[];
  found: string[];
  rated: string;
}

const list = (value: unknown): string[] => {
  const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  return Array.isArray(parsed) ? parsed.map(String) : [];
};

/**
 * Thumbs-down replies, newest first, to read before writing evaluation questions from them. The text was saved with
 * emails and long numbers removed and is scrubbed again here, but names and places can remain: rewrite each case in
 * your own words, and keep this output out of the repository.
 */
export async function thumbsDown(db: Db, days = 365): Promise<ThumbDown[]> {
  const rows = await db.query(
    `select lang, question, reply, outcome, cited::text as cited, searches::text as searches, found::text as found, rated_at::text as rated
     from chat_replies where rating = -1 and rated_at > now() - make_interval(days => cast($1 as int)) order by rated_at desc`,
    [days],
  );
  return rows.map((r) => ({
    lang: typeof r.lang === 'string' ? r.lang : null,
    question: scrub(String(r.question)),
    reply: scrub(String(r.reply)),
    outcome: String(r.outcome),
    cited: list(r.cited),
    searches: list(r.searches).map(scrub),
    found: list(r.found),
    rated: String(r.rated),
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openChats();
  if (!db) throw new Error('Set CHATS_CLUSTER_ARN and CHATS_SECRET_ARN, or CHATS_DATABASE_URL.');
  try {
    await dbRecorder(db).ready();
    const days = Number(process.argv[2]) || 365;
    const rows = await thumbsDown(db, days);
    for (const row of rows) console.log(JSON.stringify(row));
    console.error(`${rows.length} thumbs-down replies in the last ${days} days`);
  } finally {
    await db.close();
  }
}
