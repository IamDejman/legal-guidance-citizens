import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { migrate, openDb, type Db } from './db.ts';
import { brokenCitations, indexGuides, readGuides, type Guide } from './guides.ts';
import { ingestCorpus } from './ingest.ts';
import { byRefs, search } from './search.ts';

const PUBLIC = new URL('./public/', import.meta.url);
const FILES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html'],
  '/app.css': ['app.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
};
const MAX_BODY = 2048;
const MAX_QUESTION = 300;

const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
};

export interface AppOptions {
  /** Questions one address may ask per window. */
  limit?: number;
  windowMs?: number;
  /** Set only behind a proxy that appends the caller's address to X-Forwarded-For. */
  trustProxy?: boolean;
}

function send(res: ServerResponse, status: number, type: string, body: string, extra: Record<string, string> = {}): void {
  res.writeHead(status, { ...HEADERS, 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', ...extra });
  res.end(body);
}

const json = (res: ServerResponse, status: number, body: unknown, extra?: Record<string, string>): void =>
  send(res, status, 'application/json', JSON.stringify(body), extra);

async function readBody(req: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_BODY) throw new RangeError('request body too large');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

/** Every guide on disk. Throws if one cites text the corpus does not hold. */
export async function loadGuides(db: Db): Promise<Guide[]> {
  const guides = await readGuides();
  const held = await byRefs(db, guides.flatMap((g) => g.cites));
  const broken = brokenCitations(guides, new Set(held.map((h) => h.ref)));
  if (broken.length) throw new Error(`guides cite text that is not in the corpus: ${broken.join('; ')}`);
  return guides;
}

/** Fixed-window counter per address, held in memory. Returns seconds to wait, or 0 when allowed. */
function limiter(limit: number, windowMs: number): (key: string) => number {
  const seen = new Map<string, { count: number; reset: number }>();
  return (key) => {
    const now = Date.now();
    if (seen.size > 10_000) for (const [k, v] of seen) if (v.reset <= now) seen.delete(k);
    const entry = seen.get(key);
    if (!entry || entry.reset <= now) {
      seen.set(key, { count: 1, reset: now + windowMs });
      return 0;
    }
    entry.count += 1;
    return entry.count > limit ? Math.ceil((entry.reset - now) / 1000) : 0;
  };
}

/**
 * Read-only demo: one page, the list of guides, and one question endpoint. A question gets the
 * written guide it matches, or the closest guides to choose from, and the closest provisions. Questions arrive in the request
 * body, never in the URL, and are neither logged nor stored.
 */
export function createApp(db: Db, guides: Guide[] = [], opts: AppOptions = {}): Server {
  const index = indexGuides(guides);
  const wait = limiter(opts.limit ?? 30, opts.windowMs ?? 60_000);
  const caller = (req: IncomingMessage): string => {
    const forwarded = opts.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim() : '';
    return forwarded || req.socket.remoteAddress || '';
  };

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;

    const file = FILES[path];
    if (req.method === 'GET' && file) return send(res, 200, file[1], await readFile(new URL(file[0], PUBLIC), 'utf8'));
    if (req.method === 'GET' && path === '/healthz') return json(res, 200, { ok: true });
    if (req.method === 'GET' && path === '/api/guides') return json(res, 200, guides.map((g) => ({ title: g.title, topic: g.topic })));

    if (path === '/api/search') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
      const seconds = wait(caller(req));
      if (seconds) return json(res, 429, { error: 'too_many_requests' }, { 'retry-after': String(seconds) });
      const body: unknown = JSON.parse(await readBody(req));
      const q = typeof body === 'object' && body !== null && 'q' in body ? body.q : undefined;
      if (typeof q !== 'string' || !q.trim() || q.length > MAX_QUESTION) return json(res, 400, { error: 'bad_request' });

      const match = index.match(q);
      const law = match ? await byRefs(db, match.cites) : [];
      const hits = (await search(db, q, { limit: 8 })).filter((h) => !law.some((l) => l.ref === h.ref));
      const guide = match && {
        title: match.title,
        answer: match.answer,
        conditions: match.conditions,
        steps: match.steps,
        reviewed: match.approvedBy !== null,
        law,
      };
      // Without a clear match the person picks from the closest written answers.
      const suggestions = match ? [] : index.closest(q, 3).map((g) => g.title);
      return json(res, 200, { guide, suggestions, hits });
    }

    return json(res, 404, { error: 'not_found' });
  }

  return createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (err instanceof RangeError) return json(res, 413, { error: 'too_large' });
      if (err instanceof SyntaxError) return json(res, 400, { error: 'bad_request' });
      console.error(err instanceof Error ? err.message : err);
      if (!res.headersSent) json(res, 500, { error: 'server_error' });
      else res.end();
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openDb();
  await migrate(db);
  await ingestCorpus(db);
  const port = Number(process.env.PORT ?? 3000);
  const app = createApp(db, await loadGuides(db), { trustProxy: process.env.TRUST_PROXY === '1' });
  app.listen(port, () => console.log(`listening on http://localhost:${port}`));
}
