import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { migrate, openDb, type Db } from './db.ts';
import { FREE_REPLIES, SESSION_DAYS, dbAccounts, emailOf, googleSignIn, type Account, type GoogleSignIn, type Mailer } from './accounts.ts';
import { dbRecorder, openChats, isLang, isUuid, type EventRecord, type Outcome, type Props, type Recorder } from './record.ts';
import { RANGES, adminCss, chatPage, dashboard, exportRows } from './admin.ts';
import { brokenCitations, indexGuides, readGuides, type Guide } from './guides.ts';
import { ingestCorpus } from './ingest.ts';
import { byRefs, instruments, search } from './search.ts';
import { lawSearch } from './retrieve.ts';
import { RefusalError, anthropicLlm, resolveModels, type Llm, type Turn, type Usage } from './models.ts';
import { buildSystem, citationFilter, contactRef, detailGuard, parseTurns, scrub } from './chat.ts';
import { card, readContacts, type Contact } from './contacts.ts';
import { SAY, conversations, forWhatsApp, incoming, signed, whatsAppFromEnv, type WhatsApp } from './whatsapp.ts';

const PUBLIC = new URL('./public/', import.meta.url);
const FILES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html'],
  '/app.css': ['app.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/strings.js': ['strings.js', 'text/javascript'],
  '/privacy': ['privacy.html', 'text/html'],
  '/privacy.js': ['privacy.js', 'text/javascript'],
};
const MAX_BODY = 2048;
const MAX_CHAT_BODY = 1024 * 1024;
const MAX_QUESTION = 300;
const MAX_EVENTS_BODY = 16 * 1024;
const MAX_EVENTS = 25;

/** A property's type: text, yes or no, or a whole number from 0 up, which the analytics page can add up. */
type PropType = 'text' | 'flag' | 'count';
/** What the page may report, and the properties each may carry. */
const PAGE_EVENTS: Record<string, Readonly<Record<string, PropType>>> = {
  view: {
    ai: 'flag', returning: 'flag', width: 'text', touch: 'flag', standalone: 'flag', ref: 'text',
    utm_source: 'text', utm_medium: 'text', utm_campaign: 'text',
  },
  language: { from: 'text', to: 'text' },
  starter: { index: 'count' },
  cite: { ref: 'text', seq: 'count' },
  source: { ref: 'text' },
  contact: { id: 'text', way: 'text', seq: 'count' },
  copy: { seq: 'count' },
  retry: { seq: 'count' },
  stop: { seq: 'count' },
  new_chat: { exchanges: 'count' },
  signin_asked: {},
  signin: { way: 'text' },
  error: { kind: 'text' },
  leave: { seconds: 'count', exchanges: 'count' },
};
const MAX_COUNT = 10_000_000;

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
  /** Writes chat replies. Without it the chat endpoint answers 503 and the page uses search. */
  llm?: Llm;
  /** Chat replies one address may ask for per window. */
  chatLimit?: number;
  /** Replies one address may have in 24 hours, so no one caller uses up the day's replies. */
  addressDaily?: number;
  /** Chat replies the whole service writes per UTC day, to cap model spend. */
  dailyLimit?: number;
  /** Offices the model may point people to. Defaults to contacts/ng.json. */
  contacts?: Contact[];
  /** Keeps chats and page events. Without it nothing is saved and the page does not say it is. */
  recorder?: Recorder;
  /** Opens the analytics page at /admin, behind HTTP Basic sign-in. Without it /admin does not exist. */
  adminPassword?: string;
  /** Ways to sign in. With a recorder and at least one way, a visitor is asked to sign in after FREE_REPLIES replies. */
  signIn?: { google?: GoogleSignIn; mail?: Mailer };
  /** Answers questions sent to the service's WhatsApp number. Without it /api/whatsapp does not exist. */
  whatsapp?: WhatsApp;
}

/** The system prompt and the contacts a reply may give, by citation. */
interface Prompt { system: string; contacts: Map<string, Contact> }

function send(res: ServerResponse, status: number, type: string, body: string, extra: Record<string, string | string[]> = {}): void {
  res.writeHead(status, { ...HEADERS, 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', ...extra });
  res.end(body);
}

/** Everything the person wrote in this chat, so that a state they named counts in each of the model's searches. */
const written = (turns: Turn[]): string => turns.filter((t) => t.role === 'user').map((t) => t.content).join(' ');

const json = (res: ServerResponse, status: number, body: unknown, extra?: Record<string, string | string[]>): void =>
  send(res, status, 'application/json', JSON.stringify(body), extra);

async function readBody(req: IncomingMessage, max = MAX_BODY): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > max) throw new RangeError('request body too large');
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

const field = (body: unknown, key: string): unknown =>
  typeof body === 'object' && body !== null && !Array.isArray(body) && key in body ? (body as Record<string, unknown>)[key] : undefined;
const uuidOrNull = (value: unknown): string | null => (isUuid(value) ? value : null);
const cookie = (req: IncomingMessage, name: string): string | null => {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
};

/** Flat properties of the types `schema` gives, with short text. Null when any key or value is anything else. */
function readProps(value: unknown, schema: Readonly<Record<string, PropType>>): Props | null {
  if (value === undefined) return {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const out: Props = {};
  for (const [key, v] of Object.entries(value)) {
    const type = Object.hasOwn(schema, key) ? schema[key] : undefined;
    if (type === 'text' && typeof v === 'string' && v.length <= 200) out[key] = v;
    else if (type === 'flag' && typeof v === 'boolean') out[key] = v;
    else if (type === 'count' && Number.isSafeInteger(v) && Number(v) >= 0 && Number(v) <= MAX_COUNT) out[key] = Number(v);
    else return null;
  }
  return out;
}

/** The operating system and browser family from a User-Agent header, and whether it is a crawler. */
export function device(ua: string): { os: string; browser: string; bot: boolean } {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows'
    : /CrOS/.test(ua) ? 'ChromeOS' : /Macintosh|Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const browser = /OPR\/|Opera/.test(ua) ? 'Opera' : /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /UCBrowser/.test(ua) ? 'UC Browser' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome'
    : /Safari/.test(ua) ? 'Safari' : 'Other';
  return { os, browser, bot: /bot|crawl|spider|slurp|headless|lighthouse/i.test(ua) };
}

const digest = (text: string): Buffer => createHash('sha256').update(text).digest();
/** True when the request signs in with HTTP Basic and the password matches. The user name is ignored. */
function signedIn(req: IncomingMessage, password: string): boolean {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const given = decoded.slice(decoded.indexOf(':') + 1);
  return timingSafeEqual(digest(given), digest(password));
}

/** Fixed-window counter per address, held in memory. Returns seconds to wait, or 0 when allowed. */
function limiter(limit: number, windowMs: number): (key: string, add?: boolean) => number {
  const seen = new Map<string, { count: number; reset: number }>();
  // With `add` false it only reports the wait, without counting this call.
  return (key, add = true) => {
    const now = Date.now();
    if (seen.size > 10_000) for (const [k, v] of seen) if (v.reset <= now) seen.delete(k);
    const entry = seen.get(key);
    if (!entry || entry.reset <= now) {
      if (add) seen.set(key, { count: 1, reset: now + windowMs });
      return 0;
    }
    if (add) entry.count += 1;
    // A check without counting asks whether one more call would go over.
    return entry.count + (add ? 0 : 1) > limit ? Math.ceil((entry.reset - now) / 1000) : 0;
  };
}

/**
 * Read-only site: one page, the list of guides, one question endpoint and a chat endpoint. A question gets the
 * written guide it matches, or the closest guides to choose from, and the closest provisions. The chat endpoint,
 * when a model is given, streams a reply the model writes after searching the corpus, citing provisions and help
 * contacts that the page shows as they arrive. Questions arrive in the request body, never in the URL, and are never logged. With a
 * recorder, each reply and what people do on the page are saved for the analytics page; without one, nothing is.
 */
export function createApp(db: Db, guides: Guide[] = [], opts: AppOptions = {}): Server {
  const index = indexGuides(guides);
  const wait = limiter(opts.limit ?? 30, opts.windowMs ?? 60_000);
  const chatWait = limiter(opts.chatLimit ?? 10, opts.windowMs ?? 60_000);
  const dayWait = limiter(opts.addressDaily ?? 60, 24 * 60 * 60_000);
  const eventWait = limiter(60, opts.windowMs ?? 60_000);
  // Failed sign-ins only: ten a minute per address, after which the address is shut out until the minute is up.
  const adminWait = limiter(10, opts.windowMs ?? 60_000);
  const recorder = opts.recorder;
  // Saving never holds up or breaks a reply. A failure is logged by name only, since its message could quote a chat.
  const keep = (what: string, work: (r: Recorder) => Promise<unknown>): Promise<void> =>
    recorder
      ? work(recorder).then(
          () => {},
          (err: unknown) => console.error(`saving ${what} failed: ${err instanceof Error ? err.name : 'unknown'}`),
        )
      : Promise.resolve();
  // Replies still being saved, so a thumbs up that arrives first waits for its reply instead of missing it.
  const saving = new Map<string, Promise<void>>();
  const note = (event: EventRecord): void => void keep('event', (r) => r.events([event]));
  const daily = { day: '', count: 0 };
  /** Counts one more reply today. True when the day's replies are used up. */
  const dayFull = (): boolean => {
    const today = new Date().toISOString().slice(0, 10);
    if (daily.day !== today) {
      daily.day = today;
      daily.count = 0;
    }
    if (daily.count >= (opts.dailyLimit ?? 500)) return true;
    daily.count += 1;
    return false;
  };
  const caller = (req: IncomingMessage): string => {
    const forwarded = opts.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim() : '';
    return forwarded || req.socket.remoteAddress || '';
  };
  // A caller turned away is noted once a window per route and reason, so a flood of refused requests writes one row.
  const awayWait = limiter(1, opts.windowMs ?? 60_000);
  const turnedAway = (req: IncomingMessage, event: EventRecord & { props: { route: string; kind: string } }): void => {
    if (!awayWait(`${caller(req)} ${event.props.route} ${event.props.kind}`)) note(event);
  };

  // Sign-in needs somewhere to keep accounts and at least one way in. Without both, nobody is asked.
  const ways = recorder ? opts.signIn ?? {} : {};
  const accounts = recorder && (ways.google || ways.mail) ? dbAccounts(recorder) : null;
  const signInWait = limiter(20, opts.windowMs ?? 60_000);
  // Codes mailed to one address: three in ten minutes, so the form cannot be used to flood an inbox.
  const mailWait = limiter(3, 10 * 60_000);
  const pastWait = limiter(60, opts.windowMs ?? 60_000);
  const who = async (req: IncomingMessage): Promise<Account | null> => {
    const token = accounts && cookie(req, 'sid');
    if (!accounts || !token) return null;
    try {
      return await accounts.who(token);
    } catch (err: unknown) {
      console.error(`reading a session failed: ${err instanceof Error ? err.name : 'unknown'}`);
      return null;
    }
  };
  const baked = (name: string, value: string, seconds: number): string =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${opts.trustProxy ? '; Secure' : ''}`;
  const signedInCookie = (token: string): string => baked('sid', token, SESSION_DAYS * 86_400);
  const origin = (req: IncomingMessage): string =>
    `${opts.trustProxy && String(req.headers['x-forwarded-proto']).split(',')[0]?.trim() === 'https' ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`;
  const redirect = (res: ServerResponse, location: string, cookies: string[]): void => {
    res.writeHead(302, { ...HEADERS, location, 'cache-control': 'no-store', 'set-cookie': cookies });
    res.end();
  };

  const contacts = opts.contacts ?? readContacts();
  // Built on the first chat and reused, so every conversation sends the same prompt and the provider can cache it.
  let prompt: Promise<Prompt> | null = null;
  const loadPrompt = (): Promise<Prompt> => {
    if (!prompt) {
      const made = instruments(db).then((held): Prompt => ({
        system: buildSystem({ instruments: held, guides, contacts }),
        contacts: new Map(contacts.map((c) => [contactRef(c.id), c])),
      }));
      made.catch(() => {
        if (prompt === made) prompt = null;
      });
      prompt = made;
    }
    return prompt;
  };

  // WhatsApp gets the same reply as the page, written whole and sent as one message. The same limits apply by number.
  const wa = opts.llm && opts.whatsapp;
  const llm = opts.llm;
  const told = limiter(1, opts.windowMs ?? 60_000);
  const receive = wa && llm && conversations({
    sender: wa.sender,
    refuse(from, asking) {
      const key = `wa ${from}`;
      const why = !asking ? (chatWait(key) ? SAY.slow : undefined) : dayWait(key) ? SAY.spent : dayFull() ? SAY.full : undefined;
      // A refusal is said once a window, so a flood of messages gets one answer.
      return why === undefined ? undefined : told(`${key} ${why}`) ? '' : why;
    },
    async answer(turns: Turn[], chat: string, seq: number) {
      const began = performance.now();
      const scrubbed = turns.map((t) => ({ ...t, content: scrub(t.content) }));
      const { system, contacts: helpers } = await loadPrompt();
      const law = lawSearch(db, written(scrubbed));
      const filter = citationFilter({ has: (ref) => law.found.has(ref) || helpers.has(ref) }, law);
      const guard = detailGuard();
      let said = '';
      let used: Usage | null = null;
      let outcome: Outcome = 'failed';
      try {
        const signal = AbortSignal.timeout(120_000);
        for await (const chunk of llm.stream(system, scrubbed, signal, { tools: [law.tool], usage: (u) => (used = u) })) said += guard.push(await filter.push(chunk));
        said += guard.push(filter.flush()) + guard.flush();
        outcome = 'done';
      } catch (err: unknown) {
        outcome = err instanceof RefusalError ? 'refusal' : 'failed';
        console.error(`whatsapp: reply failed: ${err instanceof Error ? err.name : 'unknown'}`);
      }
      // Saved like a chat on the page, under a random id: the phone number is not in the row.
      void keep('reply', (r) => r.reply({
        chat, seq, visitor: null, lang: null,
        question: scrubbed[scrubbed.length - 1]?.content ?? '',
        reply: said, outcome, removed: filter.removed(), cited: filter.cited(),
        searches: law.queries.map(scrub), found: [...law.found.keys()],
        model: llm.model, tokens: used, firstTextMs: null, totalMs: Math.round(performance.now() - began),
      }));
      if (outcome === 'refusal') return null;
      if (outcome !== 'done' || !said.trim()) throw new Error('no reply');
      return { reply: said, text: forWhatsApp(said, law.found, helpers) };
    },
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;

    const file = FILES[path];
    if (req.method === 'GET' && file) return send(res, 200, file[1], await readFile(new URL(file[0], PUBLIC), 'utf8'));
    if (req.method === 'GET' && path === '/healthz') return json(res, 200, { ok: true });
    if (req.method === 'GET' && path === '/api/guides') return json(res, 200, guides.map((g) => ({ title: g.title, topic: g.topic })));

    if (path === '/api/whatsapp' && wa && receive) {
      if (req.method === 'GET') {
        // Meta checks the address once, when the webhook is set up, and expects its challenge back.
        const asked = new URL(req.url ?? '/', 'http://localhost').searchParams;
        const known = timingSafeEqual(digest(asked.get('hub.verify_token') ?? ''), digest(wa.verifyToken));
        if (asked.get('hub.mode') !== 'subscribe' || !known) return json(res, 403, { error: 'forbidden' });
        return send(res, 200, 'text/plain; charset=utf-8', asked.get('hub.challenge') ?? '');
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
      const raw = await readBody(req, MAX_CHAT_BODY);
      if (!signed(wa.appSecret, raw, req.headers['x-hub-signature-256'])) return json(res, 401, { error: 'bad_signature' });
      const messages = incoming(JSON.parse(raw), wa.phoneId);
      // Meta sends a call again unless it is answered at once, so the reply is written after the 200.
      json(res, 200, { ok: true });
      for (const message of messages) void receive(message, `${origin(req)}/privacy`);
      return;
    }

    if (req.method === 'GET' && path === '/api/config') {
      const signIn = accounts ? [ways.google && 'google', ways.mail && 'email'].filter(Boolean) : [];
      return json(res, 200, { ai: Boolean(opts.llm), kept: Boolean(recorder), signIn, whatsapp: Boolean(receive) });
    }

    // A signed-in person's saved chats, so one started on a phone can be read and continued on a laptop.
    if (accounts && req.method === 'GET' && (path === '/api/chats' || path.startsWith('/api/chats/'))) {
      const account = await who(req);
      if (!account) return json(res, 401, { error: 'signin_required' });
      const seconds = pastWait(account.id);
      if (seconds) return json(res, 429, { error: 'too_many_requests' }, { 'retry-after': String(seconds) });
      if (path === '/api/chats') return json(res, 200, { chats: await accounts.chats(account) });
      const id = path.slice('/api/chats/'.length);
      const replies = isUuid(id) ? await accounts.chat(account, id) : [];
      if (!replies.length) return json(res, 404, { error: 'not_found' });
      // The provisions and contacts each reply cited are read again, as only their citations are saved.
      const { contacts: helpers } = await loadPrompt();
      const law = new Map((await byRefs(db, [...new Set(replies.flatMap((r) => r.cited))].filter((ref) => !helpers.has(ref)))).map((p) => [p.ref, p]));
      return json(res, 200, {
        exchanges: replies.map((r) => ({
          seq: r.seq,
          q: r.question,
          reply: r.reply,
          rating: r.rating,
          law: Object.fromEntries(r.cited.flatMap((ref) => {
            const p = law.get(ref);
            return p ? [[ref, { ref: p.ref, heading: p.heading, content: p.content, instrument: p.instrument, sourceUrl: p.sourceUrl, unchecked: p.unchecked }]] : [];
          })),
          contacts: Object.fromEntries(r.cited.flatMap((ref) => {
            const contact = helpers.get(ref);
            return contact ? [[ref, card(contact)]] : [];
          })),
        })),
      });
    }

    if (accounts && (path === '/api/me' || path === '/api/signout' || path.startsWith('/api/signin/'))) {
      if (req.method === 'GET' && path === '/api/me') return json(res, 200, { email: (await who(req))?.email ?? null });
      const seconds = signInWait(caller(req));
      if (seconds) return json(res, 429, { error: 'too_many_requests' }, { 'retry-after': String(seconds) });
      const token = cookie(req, 'sid');
      if (req.method === 'POST' && path === '/api/signout') {
        if (token) await accounts.signOut(token);
        return json(res, 200, { ok: true }, { 'set-cookie': baked('sid', '', 0) });
      }
      if (req.method === 'DELETE' && path === '/api/me') {
        const account = await who(req);
        if (!account) return json(res, 401, { error: 'signin_required' });
        await accounts.remove(account);
        return json(res, 200, { ok: true }, { 'set-cookie': baked('sid', '', 0) });
      }
      if (req.method === 'POST' && path === '/api/signin/email' && ways.mail) {
        const email = emailOf(field(JSON.parse(await readBody(req)), 'email'));
        if (!email) return json(res, 400, { error: 'bad_email' });
        const wait = mailWait(email);
        if (wait) return json(res, 429, { error: 'too_many_requests' }, { 'retry-after': String(wait) });
        await ways.mail(email, await accounts.code(email));
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && path === '/api/signin/code' && ways.mail) {
        const body: unknown = JSON.parse(await readBody(req));
        const email = emailOf(field(body, 'email'));
        const code = field(body, 'code');
        if (!email || typeof code !== 'string' || !/^\d{6}$/.test(code) || !(await accounts.redeem(email, code))) return json(res, 400, { error: 'bad_code' });
        return json(res, 200, { email }, { 'set-cookie': signedInCookie(await accounts.signIn(email)) });
      }
      if (req.method === 'GET' && path === '/api/signin/google' && ways.google) {
        const state = randomBytes(16).toString('base64url');
        return redirect(res, ways.google.url(state, `${origin(req)}/api/signin/google/back`), [baked('state', state, 600)]);
      }
      if (req.method === 'GET' && path === '/api/signin/google/back' && ways.google) {
        const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
        const state = cookie(req, 'state');
        const code = query.get('code');
        const cookies = [baked('state', '', 0)];
        // The state must be the one this browser was sent out with. Any failure lands back on the page, still signed out.
        if (code && state && query.get('state') === state) {
          try {
            const email = await ways.google.email(code, `${origin(req)}/api/signin/google/back`);
            if (email) cookies.push(signedInCookie(await accounts.signIn(email)));
          } catch (err: unknown) {
            console.error(`google sign-in failed: ${err instanceof Error ? err.name : 'unknown'}`);
          }
        }
        return redirect(res, '/', cookies);
      }
      return json(res, 404, { error: 'not_found' });
    }

    if (path === '/admin' || path === '/admin.css' || path.startsWith('/admin/')) {
      const password = opts.adminPassword;
      if (!password || !recorder) return json(res, 404, { error: 'not_found' });
      const seconds = adminWait(caller(req), false);
      if (seconds) return json(res, 429, { error: 'too_many_requests' }, { 'retry-after': String(seconds) });
      if (!signedIn(req, password)) {
        if (req.headers.authorization) adminWait(caller(req));
        return send(res, 401, 'text/plain', 'Sign in to see analytics.', { 'www-authenticate': 'Basic realm="analytics", charset="UTF-8"' });
      }
      if (req.method !== 'GET') return json(res, 405, { error: 'method_not_allowed' });
      const extra = { 'x-robots-tag': 'noindex', 'content-security-policy': `${HEADERS['content-security-policy']}; frame-ancestors 'none'` };
      if (path === '/admin.css') return send(res, 200, 'text/css', adminCss, extra);
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
      const asked = Number(query.get('days'));
      const days = (RANGES as readonly number[]).includes(asked) ? asked : 30;
      if (path === '/admin') {
        const from = Number(query.get('from'));
        return send(res, 200, 'text/html', await dashboard(recorder.db, days, Number.isInteger(from) && from > 0 ? from : 0), extra);
      }
      const what = path === '/admin/export/chats.jsonl' ? 'chats' : path === '/admin/export/events.jsonl' ? 'events' : null;
      if (what) {
        res.writeHead(200, {
          ...HEADERS,
          ...extra,
          'content-type': 'application/x-ndjson; charset=utf-8',
          'cache-control': 'no-store',
          'content-disposition': `attachment; filename="${what}-${days}d-${new Date().toISOString().slice(0, 10)}.jsonl"`,
        });
        try {
          for await (const line of exportRows(recorder.db, what, days)) if (!res.write(line)) await new Promise((go) => res.once('drain', go));
        } catch (err: unknown) {
          console.error(`export failed: ${err instanceof Error ? err.name : 'unknown'}`);
        }
        return void res.end();
      }
      const id = path.slice('/admin/chats/'.length);
      const page = path.startsWith('/admin/chats/') && isUuid(id) ? await chatPage(recorder.db, id) : null;
      return page ? send(res, 200, 'text/html', page, extra) : json(res, 404, { error: 'not_found' });
    }

    if (path === '/api/events') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
      if (!recorder) return json(res, 404, { error: 'not_found' });
      const seconds = eventWait(caller(req));
      if (seconds) return json(res, 429, { error: 'too_many_requests' }, { 'retry-after': String(seconds) });
      const body: unknown = JSON.parse(await readBody(req, MAX_EVENTS_BODY));
      const list = field(body, 'events');
      if (!Array.isArray(list) || !list.length || list.length > MAX_EVENTS) return json(res, 400, { error: 'bad_request' });
      const lang = field(body, 'lang');
      const base = { visitor: uuidOrNull(field(body, 'visitor')), session: uuidOrNull(field(body, 'session')), lang: isLang(lang) ? lang : null };
      const seen = device(String(req.headers['user-agent'] ?? ''));
      const batch: EventRecord[] = [];
      for (const item of list as unknown[]) {
        const name = field(item, 'name');
        const schema = typeof name === 'string' && Object.hasOwn(PAGE_EVENTS, name) ? PAGE_EVENTS[name] : undefined;
        const props = schema && readProps(field(item, 'props'), schema);
        if (typeof name !== 'string' || !props) return json(res, 400, { error: 'bad_request' });
        // The device comes from the request, not the page, and crawlers are marked so they can be left out.
        batch.push({ ...base, name, chat: uuidOrNull(field(item, 'chat')), props: name === 'view' ? { ...props, ...seen } : props });
      }
      keep('events', (r) => r.events(batch));
      res.writeHead(204, HEADERS);
      return void res.end();
    }

    if (path === '/api/feedback') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
      if (!recorder) return json(res, 404, { error: 'not_found' });
      const seconds = eventWait(caller(req));
      if (seconds) return json(res, 429, { error: 'too_many_requests' }, { 'retry-after': String(seconds) });
      const body: unknown = JSON.parse(await readBody(req));
      const chat = field(body, 'chat');
      const seq = field(body, 'seq');
      const rating = field(body, 'rating');
      if (!isUuid(chat) || !Number.isInteger(seq) || typeof seq !== 'number' || seq < 0 || !(rating === 1 || rating === -1 || rating === null)) {
        return json(res, 400, { error: 'bad_request' });
      }
      await saving.get(`${chat}:${seq}`);
      if (!(await recorder.rate(chat, seq, rating))) return json(res, 404, { error: 'not_found' });
      note({ name: 'feedback', visitor: uuidOrNull(field(body, 'visitor')), chat, props: { seq, rating: rating ?? 0 } });
      res.writeHead(204, HEADERS);
      return void res.end();
    }

    if (path === '/api/search') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
      const seconds = wait(caller(req));
      if (seconds) {
        turnedAway(req, { name: 'limited', props: { route: 'search', kind: 'rate' } });
        return json(res, 429, { error: 'too_many_requests' }, { 'retry-after': String(seconds) });
      }
      const body: unknown = JSON.parse(await readBody(req));
      const q = field(body, 'q');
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
      note({
        name: 'search',
        visitor: uuidOrNull(field(body, 'visitor')),
        session: uuidOrNull(field(body, 'session')),
        props: { q: scrub(q.trim()), guide: match?.title ?? '', suggestions: suggestions.length, hits: hits.length },
      });
      return json(res, 200, { guide, suggestions, hits });
    }

    if (path === '/api/chat') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
      if (!opts.llm) return json(res, 503, { error: 'ai_off' });
      const llm = opts.llm;
      const began = performance.now();
      const seconds = chatWait(caller(req));
      if (seconds) {
        turnedAway(req, { name: 'limited', props: { route: 'chat', kind: 'rate' } });
        return json(res, 429, { error: 'too_many_requests' }, { 'retry-after': String(seconds) });
      }
      const body: unknown = JSON.parse(await readBody(req, MAX_CHAT_BODY));
      if (field(body, 'consent') !== true) return json(res, 400, { error: 'consent_required' });
      const turns = parseTurns(field(body, 'messages'));
      if (!turns) return json(res, 400, { error: 'bad_request' });
      const chatId = uuidOrNull(field(body, 'chat'));
      // The page numbers each message, and a retry keeps its number, so the saved reply is replaced rather than added.
      const seqField = field(body, 'seq');
      const seq = Number.isInteger(seqField) && typeof seqField === 'number' && seqField >= 0 && seqField < 10_000 ? seqField : null;
      const visitor = uuidOrNull(field(body, 'visitor'));
      const langField = field(body, 'lang');
      const lang = isLang(langField) ? langField : null;

      // Without an account a visitor gets a few replies, then is asked to sign in. The page always sends its ids.
      const account = await who(req);
      let lastFree = false;
      if (accounts && !account) {
        let had = FREE_REPLIES;
        if (visitor && chatId) {
          had = await accounts.answered(visitor).catch((err: unknown) => {
            console.error(`counting replies failed: ${err instanceof Error ? err.name : 'unknown'}`);
            return 0;
          });
        }
        if (had >= FREE_REPLIES) {
          turnedAway(req, { name: 'limited', visitor, chat: chatId, lang, props: { route: 'chat', kind: 'signin' } });
          return json(res, 401, { error: 'signin_required' });
        }
        lastFree = had + 1 >= FREE_REPLIES;
      }

      if (dayWait(caller(req))) {
        turnedAway(req, { name: 'limited', visitor, chat: chatId, lang, props: { route: 'chat', kind: 'address' } });
        return json(res, 429, { error: 'address_limit' });
      }
      if (dayFull()) {
        turnedAway(req, { name: 'limited', visitor, chat: chatId, lang, props: { route: 'chat', kind: 'daily' } });
        return json(res, 429, { error: 'daily_limit' });
      }

      // Earlier replies come back from the client, so they are scrubbed too.
      const scrubbed = turns.map((t) => ({ ...t, content: scrub(t.content) }));
      const stop = new AbortController();
      res.on('close', () => stop.abort());
      const { system, contacts: helpers } = await loadPrompt();
      if (stop.signal.aborted) return;
      // The model searches the law as it writes, and may cite only what its searches returned in this reply.
      const law = lawSearch(db, written(scrubbed));
      const filter = citationFilter({ has: (ref) => law.found.has(ref) || helpers.has(ref) }, law);
      // Addresses and numbers reach the page only on contact cards, whatever the model is talked into writing.
      const guard = detailGuard();
      res.writeHead(200, { ...HEADERS, 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const emit = (event: object): boolean => res.write(`${JSON.stringify(event)}\n`);
      // Each provision or contact goes out just before the first text that cites it, so the page can show it at once.
      let shown = 0;
      let said = '';
      let firstText: number | null = null;
      let used: Usage | null = null;
      let outcome: Outcome = 'failed';
      const write = (text: string): void => {
        const cited = filter.cited();
        for (const ref of cited.slice(shown)) {
          const contact = helpers.get(ref);
          const p = law.found.get(ref);
          if (contact) emit({ type: 'contact', ref, contact: card(contact) });
          else if (p) emit({ type: 'law', provision: { ref: p.ref, heading: p.heading, content: p.content, instrument: p.instrument, sourceUrl: p.sourceUrl, unchecked: p.unchecked } });
        }
        shown = cited.length;
        if (!text) return;
        firstText ??= performance.now() - began;
        said += text;
        emit({ type: 'text', text });
      };
      try {
        for await (const chunk of llm.stream(system, scrubbed, stop.signal, { tools: [law.tool], usage: (u) => (used = u) })) write(guard.push(await filter.push(chunk)));
        write(guard.push(filter.flush()) + guard.flush());
        if (stop.signal.aborted) outcome = 'stopped';
        else {
          emit({ type: 'done', removed: filter.removed(), ...(lastFree && { signIn: true }) });
          outcome = 'done';
        }
        if (guard.removed()) console.log(`chat: removed ${guard.removed()} addresses or numbers the model wrote`);
        if (filter.removed()) console.log(`chat: removed ${filter.removed()} citations not in the sources`);
        for (const c of filter.corrected()) console.log(`chat: cited ${c.to} in place of ${c.from}`);
      } catch (err: unknown) {
        if (stop.signal.aborted) outcome = 'stopped';
        else {
          outcome = err instanceof RefusalError ? 'refusal' : 'failed';
          emit({ type: 'error', error: outcome });
          // The error name only: its message could quote the question.
          console.error(`chat failed: ${err instanceof Error ? err.name : 'unknown'}`);
        }
      } finally {
        res.end();
      }
      if (chatId) {
        const record = {
          chat: chatId,
          seq: seq ?? turns.filter((turn) => turn.role === 'user').length - 1,
          visitor,
          user: account?.id ?? null,
          lang,
          question: scrubbed[scrubbed.length - 1]?.content ?? '',
          reply: said,
          outcome,
          removed: filter.removed(),
          cited: filter.cited(),
          searches: law.queries.map(scrub),
          found: [...law.found.keys()],
          model: llm.model,
          tokens: used,
          firstTextMs: firstText === null ? null : Math.round(firstText),
          totalMs: Math.round(performance.now() - began),
        };
        const key = `${chatId}:${record.seq}`;
        // Replies the browser had before it signed in join the account with this one.
        const saved = keep('reply', async (r) => {
          await r.reply(record);
          if (accounts && account && visitor) await accounts.claim(account, visitor);
        });
        saving.set(key, saved);
        void saved.then(() => {
          if (saving.get(key) === saved) saving.delete(key);
        });
      }
      return;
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
  const llm = process.env.ANTHROPIC_API_KEY && process.env.AI !== 'off' ? anthropicLlm(resolveModels()) : undefined;
  const chatsDb = await openChats();
  const { GOOGLE_CLIENT_ID: googleId, GOOGLE_CLIENT_SECRET: googleSecret } = process.env;
  const whatsapp = whatsAppFromEnv();
  const app = createApp(db, await loadGuides(db), {
    trustProxy: process.env.TRUST_PROXY === '1',
    llm,
    dailyLimit: Number(process.env.CHAT_DAILY_LIMIT) || 500,
    addressDaily: Number(process.env.CHAT_ADDRESS_DAILY_LIMIT) || 60,
    contacts: readContacts(),
    recorder: chatsDb && dbRecorder(chatsDb),
    adminPassword: process.env.ADMIN_PASSWORD || undefined,
    signIn: { google: googleId && googleSecret ? googleSignIn(googleId, googleSecret) : undefined },
    whatsapp,
  });
  const on = (yes: unknown): string => (yes ? 'on' : 'off');
  app.listen(port, () => console.log(`listening on http://localhost:${port}, AI chat ${on(llm)}, saving ${on(chatsDb)}, WhatsApp ${on(llm && whatsapp)}`));
}
