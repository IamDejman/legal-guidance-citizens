import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { migrate, openDb, type Db } from './db.ts';
import { ingestCorpus } from './ingest.ts';
import { search } from './search.ts';

const PAGE = new URL('./public/index.html', import.meta.url);
const MAX_BODY = 2048;
const MAX_QUESTION = 300;

const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
};

function send(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { ...HEADERS, 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
  res.end(body);
}

const json = (res: ServerResponse, status: number, body: unknown): void => send(res, status, 'application/json', JSON.stringify(body));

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

/**
 * Read-only demo: one page and one search endpoint over the corpus. Questions arrive in the
 * request body, never in the URL, and are neither logged nor stored.
 */
export function createApp(db: Db): Server {
  return createServer((req, res) => {
    handle(db, req, res).catch((err: unknown) => {
      if (err instanceof RangeError) return json(res, 413, { error: 'too_large' });
      if (err instanceof SyntaxError) return json(res, 400, { error: 'bad_request' });
      console.error(err instanceof Error ? err.message : err);
      if (!res.headersSent) json(res, 500, { error: 'server_error' });
      else res.end();
    });
  });
}

async function handle(db: Db, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;

  if (req.method === 'GET' && path === '/') return send(res, 200, 'text/html', await readFile(PAGE, 'utf8'));
  if (req.method === 'GET' && path === '/healthz') return json(res, 200, { ok: true });

  if (path === '/api/search') {
    if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
    const body: unknown = JSON.parse(await readBody(req));
    const q = typeof body === 'object' && body !== null && 'q' in body ? body.q : undefined;
    if (typeof q !== 'string' || !q.trim() || q.length > MAX_QUESTION) return json(res, 400, { error: 'bad_request' });
    return json(res, 200, { hits: await search(db, q, { limit: 8 }) });
  }

  return json(res, 404, { error: 'not_found' });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openDb();
  await migrate(db);
  await ingestCorpus(db);
  const port = Number(process.env.PORT ?? 3000);
  createApp(db).listen(port, () => console.log(`listening on http://localhost:${port}`));
}
