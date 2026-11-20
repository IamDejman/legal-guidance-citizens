import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type Anthropic from '@anthropic-ai/sdk';
import { MAX_TURNS, buildSystem, citationFilter, parseTurns, scrub } from '../src/chat.ts';
import { readContacts, type Contact } from '../src/contacts.ts';
import { migrate, openPglite, type Db } from '../src/db.ts';
import { ingestCorpus } from '../src/ingest.ts';
import { RefusalError, TOOL_ROUNDS, anthropicLlm, resolveModels, type Llm, type Turn, type Usage } from '../src/models.ts';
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

type Seen = { system: string; turns: Turn[]; tools: string[] };
/** Runs the reply's search_law tool, as the model would, and gives back what it returned. */
type Search = (input: unknown) => Promise<string>;

const fake = (make: (system: string, turns: Turn[], search: Search) => string[] | Promise<string[]>): Llm & { seen: Seen[] } => {
  const seen: Seen[] = [];
  return {
    model: 'fake',
    seen,
    async *stream(system, turns, _signal, opts) {
      seen.push({ system, turns, tools: (opts?.tools ?? []).map((t) => t.name) });
      const search: Search = async (input) => {
        const tool = opts?.tools?.find((t) => t.name === 'search_law');
        if (!tool) throw new Error('no search_law tool');
        return (await tool.run(input)).text;
      };
      for (const c of await make(system, turns, search)) yield c;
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

test('the citation filter gives a ref without its act the act of the ref before it in the bracket', () => {
  const r = run(['ACJA 2015 s.32(1)', 'ACJA 2015 s.32(2)'], 'Apply [ACJA 2015 s.32(1), s.32(2), s.99] or [s.32(2)].');
  assert.equal(r.out, 'Apply [ACJA 2015 s.32(1)] [ACJA 2015 s.32(2)] or.');
  assert.deepEqual(r.cited, ['ACJA 2015 s.32(1)', 'ACJA 2015 s.32(2)']);
  assert.equal(r.removed, 2);
});

test('the citation filter cites the held provision for a paragraph inside it, once per bracket', () => {
  const r = run(['ACJA 2015 s.6(2)'], 'Told [ACJA 2015 s.6(2)(a); ACJA 2015 s.6(2)(b)] now [ACJA 2015 s.7(1)(a)].');
  assert.equal(r.out, 'Told [ACJA 2015 s.6(2)] now.');
  assert.deepEqual(r.cited, ['ACJA 2015 s.6(2)']);
  assert.equal(r.removed, 1);
});

test('the citation filter judges a bracket opened inside an unclosed one', () => {
  const r = run(['ACJA 2015 s.6(2)'], 'See [note [FAKE 9 s.9(1)] and [note [ACJA 2015 s.6(2)].');
  assert.equal(r.out, 'See [note and [note [ACJA 2015 s.6(2)].');
  assert.equal(r.removed, 1);
});

test('the citation filter never closes a bracket it gave up on', () => {
  assert.equal(run([], 'see [FAKE 9 s.99\n] then').out, 'see [FAKE 9 s.99\n then');
  assert.equal(run([], `see [${'x'.repeat(90)} s.1] then`).out, `see [${'x'.repeat(90)} s.1 then`);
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
  assert.equal(base.generate.effort, 'low');
  const over = resolveModels({ MODEL_GENERATE: 'anthropic:claude-sonnet-5-5' });
  assert.equal(over.generate.model, 'claude-sonnet-5-5');
  assert.equal(over.generate.effort, 'low');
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
// The first provision of the Administration of Criminal Justice Act in a search result.
const ref = (law: string): string => /^\[(ACJA [^\]]+)\]/m.exec(law)?.[1] ?? '';
/** Searches the law, then cites the first provision it was given and one it was not. */
const citing = (): ReturnType<typeof fake> & { given: string[] } => {
  const given: string[] = [];
  const llm = fake(async (_system, _turns, search) => {
    const first = ref(await search({ queries: ['inform of the cause of arrest'], refs: ['ACJA 2015 s.6'] }));
    given.push(first);
    return ['Police must ', 'tell you why [', first, '] and [FAKE 9 s.9].'];
  });
  return Object.assign(llm, { given });
};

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
    const first = llm.given[0] ?? '';
    assert.ok(first, 'the search gives provisions as [REF] lines');
    assert.deepEqual(llm.seen[0]?.tools, ['search_law']);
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

test('the system prompt names the law held but not its text, and stays the same across requests, so it can be cached', async () => {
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
    assert.match(a.system, /the Administration of Criminal Justice Act 2015, cited ACJA 2015/);
    assert.doesNotMatch(a.system, /^\[CFRN 1999 s\.35\(4\)\]/m, 'the law comes from searches, not the prompt');
    assert.doesNotMatch(a.system, /\{\{HELD\}\}/);
    assert.match(a.system, /^\[contact:lac-hq\] /m);
    assert.doesNotMatch(a.system.split('<notes>')[0] ?? '', /\u2014/, 'the rules never use the em dash');
  });
});

test('the system prompt says where a law applies, and adds the rule for judgments only when it holds one', () => {
  const act = { title: 'Sample Law of Lagos State, 2011', prefix: 'SL 2011', applies: 'Lagos State', judgment: false, tier: 4 };
  const statutes = buildSystem({ instruments: [act], guides: [], contacts: [] });
  assert.match(statutes, /the Sample Law of Lagos State 2011, cited SL 2011 \(applies in Lagos State\)\./);
  assert.doesNotMatch(statutes, /judgment passage|NGSC/);
  const judgment = { title: 'Sample v State', prefix: '2014 NGSC 15', applies: null, judgment: true, tier: null };
  const both = buildSystem({ instruments: [act, judgment], guides: [], contacts: [] });
  assert.match(both, /court judgments: Sample v State, cited 2014 NGSC 15\. A judgment passage shows/);
});

test('a citation the searches did not give is removed, even one an earlier reply cited', async () => {
  let law = '';
  const llm = fake(async (_system, _turns, search) => {
    law = await search({ queries: ['search warrant'] });
    return ['As before [CFRN 1999 s.35(4)].'];
  });
  await withApp({ llm }, async (base) => {
    const messages = [
      { role: 'user', content: 'can police hold me for days?' },
      { role: 'assistant', content: 'Not beyond 24 hours without a court order [CFRN 1999 s.35(4)].' },
      { role: 'user', content: 'and after?' },
    ];
    const all = await events(await post(base, { consent: true, messages }));
    assert.ok(law.startsWith('<act ') && !law.includes('[CFRN 1999 s.35'), 'the search gave other provisions');
    assert.equal(all.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'As before.');
    assert.equal((all.find((e) => e.type === 'done') as { removed: number }).removed, 1);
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

type Round = { text?: string; content: unknown[]; stop: string };
/** A model client that answers each call with the next round, and keeps what each call was sent. */
const client = (rounds: Round[]): { client: Anthropic; calls: Record<string, unknown>[] } => {
  const calls: Record<string, unknown>[] = [];
  const fakeClient = {
    messages: {
      stream: (params: Record<string, unknown>) => {
        // Kept as sent: the loop adds to its messages array after each call.
        calls.push(structuredClone(params));
        const round = rounds[calls.length - 1];
        if (!round) throw new Error('no more rounds');
        return {
          async *[Symbol.asyncIterator]() {
            if (round.text) yield { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: round.text } };
          },
          finalMessage: async () => ({
            stop_reason: round.stop,
            content: round.content,
            usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 },
          }),
        };
      },
    },
  };
  return { client: fakeClient as unknown as Anthropic, calls };
};

test('the model call caches the system prompt for an hour', async () => {
  const { client: c, calls } = client([{ text: 'hi', content: [{ type: 'text', text: 'hi' }], stop: 'end_turn' }]);
  const llm = anthropicLlm(resolveModels({}), c);
  let out = '';
  for await (const text of llm.stream('SYSTEM', [{ role: 'user', content: 'hello' }], new AbortController().signal)) out += text;
  assert.equal(out, 'hi');
  const params = calls[0] as { system: unknown; model: string; tools?: unknown };
  assert.equal(params.model, 'claude-haiku-5-5');
  assert.deepEqual(params.system, [{ type: 'text', text: 'SYSTEM', cache_control: { type: 'ephemeral', ttl: '1h' } }]);
  assert.equal(params.tools, undefined);
});

test('the model searches, gets the results back with its thinking unchanged, then must answer', async () => {
  const thinking = { type: 'thinking', thinking: 'They were arrested.', signature: 'sig' };
  const call = (id: string): Round => ({
    text: id === 'a' ? 'Let me check.' : undefined,
    content: [thinking, ...(id === 'a' ? [{ type: 'text', text: 'Let me check.' }] : []), { type: 'tool_use', id, name: 'search_law', input: { queries: [id] } }],
    stop: 'tool_use',
  });
  const rounds = [call('a'), call('b'), { text: 'Police must tell you why.', content: [{ type: 'text', text: 'Police must tell you why.' }], stop: 'end_turn' }];
  const { client: c, calls } = client(rounds);
  const ran: unknown[] = [];
  const tool = {
    name: 'search_law',
    description: 'Searches.',
    schema: { type: 'object' },
    run: async (input: unknown) => {
      ran.push(input);
      return { text: `law for ${JSON.stringify(input)}` };
    },
  };
  let used: Usage | null = null;
  const llm = anthropicLlm(resolveModels({}), c);
  let out = '';
  const stream = llm.stream('SYSTEM', [{ role: 'user', content: 'hello' }], new AbortController().signal, { tools: [tool], usage: (u) => (used = u) });
  for await (const text of stream) out += text;
  assert.equal(TOOL_ROUNDS, 2);
  assert.equal(out, 'Let me check.\n\nPolice must tell you why.');
  assert.deepEqual(ran, [{ queries: ['a'] }, { queries: ['b'] }]);
  assert.deepEqual(
    calls.map((p) => (p.tool_choice as { type: string }).type),
    ['auto', 'auto', 'none'],
  );
  assert.deepEqual((calls[0]?.tools as { name: string; input_schema: unknown }[])[0], { name: 'search_law', description: 'Searches.', input_schema: { type: 'object' } });
  const last = calls[2]?.messages as { role: string; content: unknown }[];
  assert.equal(last.length, 5);
  assert.deepEqual(last[1], { role: 'assistant', content: rounds[0]?.content });
  assert.deepEqual(last[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: 'law for {"queries":["a"]}' }] });
  const sum = used as Usage | null;
  assert.deepEqual({ ...sum, cost: undefined }, { input: 300, output: 30, cacheRead: 3000, cacheWrite: 0, cost: undefined });
  assert.ok(typeof sum?.cost === 'number' && sum.cost > 0, 'the three calls are priced and added up');
});

test('an unknown tool gets an error result and the reply goes on', async () => {
  const { client: c, calls } = client([
    { content: [{ type: 'tool_use', id: 'x', name: 'nope', input: {} }], stop: 'tool_use' },
    { text: 'ok', content: [{ type: 'text', text: 'ok' }], stop: 'end_turn' },
  ]);
  const tool = { name: 'search_law', description: 'Searches.', schema: { type: 'object' }, run: async () => ({ text: 'law' }) };
  let out = '';
  for await (const text of anthropicLlm(resolveModels({}), c).stream('S', [{ role: 'user', content: 'hi' }], new AbortController().signal, { tools: [tool] })) out += text;
  assert.equal(out, 'ok');
  const sent = (calls[1]?.messages as { content: unknown }[])[2];
  assert.deepEqual(sent?.content, [{ type: 'tool_result', tool_use_id: 'x', content: 'There is no tool named nope.', is_error: true }]);
});

test('a failing tool gets an error result, and a reply cut off at the length limit fails with its tokens counted', async () => {
  const { client: c, calls } = client([
    { content: [{ type: 'tool_use', id: 'x', name: 'search_law', input: {} }], stop: 'tool_use' },
    { text: 'Police must', content: [{ type: 'text', text: 'Police must' }], stop: 'max_tokens' },
  ]);
  const tool = { name: 'search_law', description: 'Searches.', schema: { type: 'object' }, run: async () => Promise.reject(new Error('db down')) };
  let out = '';
  let used: Usage | null = null;
  await assert.rejects(async () => {
    for await (const text of anthropicLlm(resolveModels({}), c).stream('S', [{ role: 'user', content: 'hi' }], new AbortController().signal, {
      tools: [tool],
      usage: (u) => (used = u),
    })) out += text;
  }, /cut off: max_tokens/);
  assert.equal(out, 'Police must');
  const sent = (calls[1]?.messages as { content: unknown }[])[2];
  assert.deepEqual(sent?.content, [{ type: 'tool_result', tool_use_id: 'x', content: 'The tool failed. Try again, or answer without it.', is_error: true }]);
  assert.equal((used as Usage | null)?.input, 200, 'both rounds counted');
});

test('every page language has the same words, keeps {number} and {privacy}, and has no em dash', async () => {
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
    assert.match(String(words.noticeFirst), /\{privacy\}/, code);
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
