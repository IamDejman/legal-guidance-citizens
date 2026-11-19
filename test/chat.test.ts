import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type Anthropic from '@anthropic-ai/sdk';
import { MAX_TURNS, citationFilter, parseTurns, scrub } from '../src/chat.ts';
import { readContacts, type Contact } from '../src/contacts.ts';
import { migrate, openPglite, type Db } from '../src/db.ts';
import { ingestCorpus } from '../src/ingest.ts';
import { RefusalError, anthropicLlm, resolveModels, type Llm, type Turn } from '../src/models.ts';
import { createApp, loadGuides, type AppOptions } from '../src/server.ts';
import type { Guide } from '../src/guides.ts';

let db: Db;
let guides: Guide[];

before(async () => {
  db = await openPglite();
  await migrate(db);
  await ingestCorpus(db);
  guides = await loadGuides(db);
});
after(() => db.close());

const fake = (make: (system: string, turns: Turn[]) => string[]): Llm & { seen: { system: string; turns: Turn[] }[] } => {
  const seen: { system: string; turns: Turn[] }[] = [];
  return {
    model: 'fake',
    seen,
    async *stream(system, turns) {
      seen.push({ system, turns });
      for (const c of make(system, turns)) yield c;
    },
  };
};

const run = (allowed: string[], text: string, size = 1): { out: string; removed: number; cited: string[] } => {
  const filter = citationFilter(new Set(allowed));
  let out = '';
  for (let i = 0; i < text.length; i += size) out += filter.push(text.slice(i, i + size));
  out += filter.flush();
  return { out, removed: filter.removed(), cited: filter.cited() };
};

test('the citation filter keeps an allowed citation split across any chunk boundary', () => {
  for (const size of [1, 2, 5, 100]) {
    const r = run(['ACJA 2015 s.8(2)'], 'The law [ACJA 2015 s.8(2)] says.', size);
    assert.equal(r.out, 'The law [ACJA 2015 s.8(2)] says.');
    assert.deepEqual(r.cited, ['ACJA 2015 s.8(2)']);
    assert.equal(r.removed, 0);
  }
});

test('the citation filter drops a citation that is not allowed, with its space', () => {
  const r = run([], 'Yes [FAKE 1 s.1].');
  assert.equal(r.out, 'Yes.');
  assert.equal(r.removed, 1);
});

test('the citation filter keeps the allowed part of a grouped citation', () => {
  const r = run(['A 1 s.1'], '[A 1 s.1, B 2 s.2]');
  assert.equal(r.out, '[A 1 s.1]');
  assert.equal(r.removed, 1);
});

test('the citation filter replaces the em dash and releases an unclosed bracket on flush', () => {
  assert.equal(run([], 'a\u2014b').out, 'a - b');
  assert.equal(run([], 'see [note').out, 'see [note');
});

test('scrub removes emails and long numbers but keeps short ones', () => {
  const out = scrub('call 0803 123 4567 or me@x.com, held 48 hours since 2015');
  assert.ok(!out.includes('0803') && !out.includes('me@x.com'));
  assert.ok(out.includes('48') && out.includes('2015'));
  for (const phone of ['+234 803 123 4567', '0803-123-4567', '0803.123.4567', '(0803) 123 4567', '12345678901']) {
    assert.equal(scrub(`my number na ${phone} o`), 'my number na [number] o', phone);
  }
  assert.equal(scrub('arrested on 17.11.2026 under s.35(4) 35(5)'), 'arrested on 17.11.2026 under s.35(4) 35(5)');
});

test('parseTurns accepts a valid conversation and rejects malformed ones', () => {
  const u = (content: string): Turn => ({ role: 'user', content });
  const a = (content: string): Turn => ({ role: 'assistant', content });
  assert.deepEqual(parseTurns([u(' hi '), a('hello'), u('more')]), [u('hi'), a('hello'), u('more')]);
  assert.equal(parseTurns([u('hi'), a('hello')]), null);
  assert.equal(parseTurns([a('hello'), u('hi')]), null);
  assert.equal(parseTurns([u('hi'), u('again')]), null);
  assert.equal(parseTurns([u('x'.repeat(2001))]), null);
  assert.equal(parseTurns([u(` ${'x'.repeat(2000)} `)]), null);
  assert.equal(parseTurns(Array.from({ length: MAX_TURNS + 1 }, (_, i) => (i % 2 ? a('x') : u('x')))), null);
  assert.equal(parseTurns([{ role: 'user', content: 'hi', extra: 1 }]), null);
  assert.equal(parseTurns([{ role: 'user', content: 5 }]), null);
  assert.equal(parseTurns('hi'), null);
});

test('resolveModels reads the config and takes an override', () => {
  const base = resolveModels({});
  assert.equal(base.generate.model, 'claude-haiku-5-5');
  assert.equal(base.generate.effort, 'medium');
  const over = resolveModels({ MODEL_GENERATE: 'anthropic:claude-sonnet-5-5' });
  assert.equal(over.generate.model, 'claude-sonnet-5-5');
  assert.equal(over.generate.effort, 'medium');
  assert.throws(() => resolveModels({ MODEL_GENERATE: 'openai:gpt-x' }));
  assert.throws(() => resolveModels({ MODEL_GENERATE: 'anthropic' }));
  assert.throws(() => resolveModels({ MODEL_GENERATE: 'anthropic:' }));
});

async function withApp<T>(opts: AppOptions, body: (base: string) => Promise<T>): Promise<T> {
  const server = createApp(db, guides, opts).listen(0);
  try {
    return await body(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

const post = (base: string, body: unknown): Promise<Response> =>
  fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const events = async (res: Response): Promise<Record<string, unknown>[]> =>
  (await res.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);

const ASK = 'police carry me go station, dem no tell me why. my number na 08031234567';
// The first provision of the Administration of Criminal Justice Act in the system prompt.
const ref = (system: string): string => /^\[(ACJA [^\]]+)\]/m.exec(system)?.[1] ?? '';
const citing = (): ReturnType<typeof fake> => fake((system) => ['Police must ', 'tell you why [', ref(system), '] and [FAKE 9 s.9].']);

test('without a model the chat endpoint is off', async () => {
  await withApp({}, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/config`)).json(), { ai: false, kept: false });
    const res = await post(base, { consent: true, messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'ai_off' });
  });
});

test('chat checks consent and the shape of the conversation', async () => {
  await withApp({ llm: citing() }, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/config`)).json(), { ai: true, kept: false });
    assert.equal((await fetch(`${base}/api/chat`)).status, 405);
    const res = await post(base, { messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'consent_required' });
    const bad = await post(base, { consent: true, messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'ok' }] });
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), { error: 'bad_request' });
  });
});

test('chat streams a reply with only real citations, each provision sent before the text that cites it', async () => {
  const llm = citing();
  await withApp({ llm }, async (base) => {
    const res = await post(base, { consent: true, messages: [{ role: 'user', content: ASK }] });
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type')?.startsWith('application/x-ndjson'));
    const all = await events(res);
    const first = ref(llm.seen[0]?.system ?? '');
    assert.ok(first, 'the system prompt lists provisions as [REF] lines');
    assert.equal(all.filter((e) => e.type === 'text').map((e) => e.text).join(''), `Police must tell you why [${first}] and.`);
    const at = all.findIndex((e) => e.type === 'law');
    const law = all[at] as { provision: { ref: string; content: string; instrument: string } };
    assert.equal(law.provision.ref, first);
    assert.ok(law.provision.content && law.provision.instrument);
    assert.equal(all.filter((e) => e.type === 'law').length, 1);
    const cites = all.findIndex((e) => e.type === 'text' && String(e.text).includes(`[${first}]`));
    assert.ok(at >= 0 && at < cites, 'the provision arrives before the citation');
    assert.ok(!all.some((e) => e.type === 'sources'));
    assert.equal((all.find((e) => e.type === 'done') as { removed: number }).removed, 1);
    assert.ok(!llm.seen[0]?.turns.some((t) => t.content.includes('08031234567')));
  });
});

test('the system prompt holds the whole law and stays the same across requests, so it can be cached', async () => {
  const llm = fake(() => ['ok']);
  await withApp({ llm }, async (base) => {
    const messages = [
      { role: 'user', content: 'can police hold me for days?' },
      { role: 'assistant', content: 'Not beyond 24 hours without a court order [CFRN 1999 s.35(4)].' },
      { role: 'user', content: 'and if dem still no release me?' },
    ];
    await (await post(base, { consent: true, messages })).text();
    await (await post(base, { consent: true, messages: [{ role: 'user', content: 'bail' }] })).text();
    const [a, b] = llm.seen;
    assert.ok(a && b);
    assert.equal(a.system, b.system);
    assert.match(a.system, /^\[CFRN 1999 s\.35\(4\)\]/m);
    assert.match(a.system, /<act name="Administration of Criminal Justice Act 2015">/);
    assert.match(a.system, /^\[contact:lac-hq\] /m);
    assert.doesNotMatch(a.system.split('<law>')[0] ?? '', /\u2014/, 'the rules never use the em dash');
  });
});

const CONTACTS: Contact[] = [
  { id: 'lac-lagos', name: 'Legal Aid Council, Lagos', state: 'Lagos', for: 'Free legal help in Lagos', phones: ['08012345678'], email: 'lagos@example.org', source: 'test' },
];

test('a contact marker passes through and sends the card the page shows', async () => {
  const llm = fake(() => ['Call them:\n\n[contact:', 'lac-lagos]\n\n[contact:nowhere]']);
  await withApp({ llm, contacts: CONTACTS }, async (base) => {
    const all = await events(await post(base, { consent: true, messages: [{ role: 'user', content: 'I am in Lagos' }] }));
    assert.equal(all.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'Call them:\n\n[contact:lac-lagos]\n\n');
    const card = all.find((e) => e.type === 'contact') as { ref: string; contact: Record<string, unknown> };
    assert.equal(card.ref, 'contact:lac-lagos');
    assert.deepEqual(card.contact, { id: 'lac-lagos', name: 'Legal Aid Council, Lagos', phones: ['08012345678'], email: 'lagos@example.org' });
    assert.equal((all.find((e) => e.type === 'done') as { removed: number }).removed, 1);
  });
});

test('readContacts loads the directory and rejects a malformed entry', () => {
  const all = readContacts();
  assert.ok(all.some((c) => c.id === 'lac-hq'));
  assert.ok(all.every((c) => c.phones.every((p) => /^\d+$/.test(p))));
  const dir = mkdtempSync(join(tmpdir(), 'contacts-'));
  const write = (entry: Record<string, unknown>): URL => {
    const file = join(dir, `${Object.keys(entry).join('-') || 'empty'}.json`);
    writeFileSync(file, JSON.stringify({ contacts: [entry] }));
    return pathToFileURL(file);
  };
  const good = { id: 'x', name: 'X', state: 'Lagos', for: 'help', phones: ['0801'], source: 'test' };
  assert.equal(readContacts(write(good))[0]?.id, 'x');
  assert.throws(() => readContacts(write({ ...good, id: 'Bad Id' })), /id/);
  assert.throws(() => readContacts(write({ ...good, phones: ['0801 234'] })), /phones/);
  assert.throws(() => readContacts(write({ ...good, website: 'http://x.example' })), /website/);
  assert.throws(() => readContacts(write({ ...good, for: '' })), /needs/);
});

test('the model call caches the system prompt for an hour', async () => {
  const calls: unknown[] = [];
  const client = {
    messages: {
      stream: (params: unknown) => {
        calls.push(params);
        return {
          async *[Symbol.asyncIterator]() {
            yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } };
          },
          finalMessage: async () => ({ stop_reason: 'end_turn' }),
        };
      },
    },
  } as unknown as Anthropic;
  const llm = anthropicLlm(resolveModels({}), client);
  let out = '';
  for await (const text of llm.stream('SYSTEM', [{ role: 'user', content: 'hello' }], new AbortController().signal)) out += text;
  assert.equal(out, 'hi');
  const params = calls[0] as { system: unknown; model: string };
  assert.equal(params.model, 'claude-haiku-5-5');
  assert.deepEqual(params.system, [{ type: 'text', text: 'SYSTEM', cache_control: { type: 'ephemeral', ttl: '1h' } }]);
});

test('every page language has the same words, keeps {number}, and has no em dash', async () => {
  const file = new URL('../src/public/strings.js', import.meta.url).href;
  const mod: unknown = await import(file);
  const strings = (mod as { STRINGS: Record<string, Record<string, unknown>> }).STRINGS;
  assert.deepEqual(Object.keys(strings), ['en', 'pcm', 'yo', 'ig', 'ha']);
  const shape = (words: Record<string, unknown>): string[] =>
    Object.entries(words).flatMap(([k, v]) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.keys(v).map((f) => `${k}.${f}`) : [k])).sort();
  const en = strings.en ?? {};
  for (const [code, words] of Object.entries(strings)) {
    assert.deepEqual(shape(words), shape(en), code);
    assert.match(String(words.call), /\{number\}/, code);
    assert.equal((words.examples as unknown[]).length, 4, code);
    assert.doesNotMatch(JSON.stringify(words), /\u2014/, code);
  }
});

test('a refusal ends the stream with a refusal event', async () => {
  const llm: Llm = {
    model: 'fake',
    stream: () => ({
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(new RefusalError('refused')),
      }),
    }),
  };
  await withApp({ llm }, async (base) => {
    const all = await events(await post(base, { consent: true, messages: [{ role: 'user', content: 'hi there' }] }));
    assert.deepEqual(all[all.length - 1], { type: 'error', error: 'refusal' });
  });
});

test('chat is limited per address and per day', async () => {
  const body = { consent: true, messages: [{ role: 'user', content: 'police arrest' }] };
  await withApp({ llm: fake(() => ['ok']), chatLimit: 1 }, async (base) => {
    assert.equal((await post(base, body)).status, 200);
    assert.equal((await post(base, body)).status, 429);
  });
  await withApp({ llm: fake(() => ['ok']), chatLimit: 100, dailyLimit: 1 }, async (base) => {
    await (await post(base, body)).text();
    const res = await post(base, body);
    assert.equal(res.status, 429);
    assert.deepEqual(await res.json(), { error: 'daily_limit' });
  });
});
