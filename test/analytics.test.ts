import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { field, named, openDataApi, statements, type DataApiClient } from '../src/dataapi.ts';
import { migrate, openPglite, type Db } from '../src/db.ts';
import { ingestCorpus } from '../src/ingest.ts';
import { RefusalError, type Llm } from '../src/models.ts';
import { dbRecorder, type Recorder } from '../src/record.ts';
import { dashboard } from '../src/admin.ts';
import { thumbsDown } from '../src/thumbs.ts';
import { createApp, device, loadGuides, type AppOptions } from '../src/server.ts';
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

const PASSWORD = 'local-test-password';
const CHAT = '3f1c2a4e-8b7d-4c6a-9e5f-1a2b3c4d5e6f';
const VISITOR = '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d';
const SESSION = '0d9c8b7a-6f5e-4d3c-ab2a-1f0e9d8c7b6a';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

async function chatsDb(): Promise<{ chats: Db; recorder: Recorder }> {
  const chats = await openPglite();
  return { chats, recorder: dbRecorder(chats) };
}

async function withApp<T>(opts: AppOptions, body: (base: string) => Promise<T>): Promise<T> {
  const server = createApp(db, guides, opts).listen(0);
  try {
    return await body(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

const postJson = (base: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

const basic = (password: string): Record<string, string> => ({ authorization: `Basic ${Buffer.from(`admin:${password}`).toString('base64')}` });

/** Saving happens after the response, so tests wait for the row to appear. */
async function until<T>(read: () => Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value !== undefined) return value;
    await new Promise((done) => setTimeout(done, 20));
  }
  throw new Error('timed out');
}

const reply = (text: string[], usage = true, search?: unknown): Llm => ({
  model: 'fake-model',
  async *stream(_system, _turns, _signal, opts) {
    if (search) await opts?.tools?.[0]?.run(search);
    for (const piece of text) yield piece;
    if (usage) opts?.usage?.({ input: 1000, output: 200, cacheRead: 40000, cacheWrite: 0, cost: 0.005 });
  },
});

test('device reads the operating system and browser family and marks crawlers', () => {
  assert.deepEqual(device(ANDROID), { os: 'Android', browser: 'Chrome', bot: false });
  assert.deepEqual(device('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'), {
    os: 'iOS',
    browser: 'Safari',
    bot: false,
  });
  assert.equal(device('Mozilla/5.0 (Linux; Android 13) Chrome/120.0 Mobile Safari/537.36 OPR/80.0').browser, 'Opera');
  assert.equal(device('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)').bot, true);
  assert.deepEqual(device(''), { os: 'Other', browser: 'Other', bot: false });
});

test('the Data API helpers name parameters, type values and split migrations', () => {
  assert.equal(named('select $1, $12 where a = $2'), 'select :p1, :p12 where a = :p2');
  assert.deepEqual(field(null), { isNull: true });
  assert.deepEqual(field(true), { booleanValue: true });
  assert.deepEqual(field(3), { longValue: 3 });
  assert.deepEqual(field(0.5), { doubleValue: 0.5 });
  assert.deepEqual(field('x'), { stringValue: 'x' });
  assert.deepEqual(field({ a: 1 }), { stringValue: '{"a":1}' });
  assert.deepEqual(statements('-- note\ncreate table a (x int);\n\ncreate index b on a (x);\n'), ['create table a (x int)', 'create index b on a (x)']);
});

test('the Data API adapter waits for a paused database, reads JSON rows and runs transactions', async () => {
  const sent: { kind: string; input: Record<string, unknown> }[] = [];
  let resuming = 1;
  const client: DataApiClient = {
    async send(command) {
      const kind = command.constructor.name;
      const input = (command as { input: Record<string, unknown> }).input;
      sent.push({ kind, input });
      if (kind === 'ExecuteStatementCommand' && resuming-- > 0) throw Object.assign(new Error('waking'), { name: 'DatabaseResumingException' });
      if (kind === 'BeginTransactionCommand') return { transactionId: 'tx-1' };
      if (kind === 'ExecuteStatementCommand' && String(input.sql).includes('fail')) throw new Error('boom');
      return { formattedRecords: JSON.stringify([{ n: 1 }]) };
    },
  };
  const api = await openDataApi({ resourceArn: 'arn:cluster', secretArn: 'arn:secret', database: 'chats' }, client);
  assert.deepEqual(await api.query('select $1 as n', [1]), [{ n: 1 }]);
  assert.equal(sent.filter((s) => s.kind === 'ExecuteStatementCommand').length, 2, 'retried once after the resume error');
  assert.equal(sent[1]?.input.sql, 'select :p1 as n');
  assert.deepEqual(sent[1]?.input.parameters, [{ name: 'p1', value: { longValue: 1 } }]);

  sent.length = 0;
  await api.tx(async (t) => t.query('select 1'));
  assert.deepEqual(sent.map((s) => s.kind), ['BeginTransactionCommand', 'ExecuteStatementCommand', 'CommitTransactionCommand']);
  assert.equal(sent[1]?.input.transactionId, 'tx-1');

  sent.length = 0;
  await assert.rejects(api.tx(async (t) => t.query('select fail')));
  assert.deepEqual(sent.map((s) => s.kind), ['BeginTransactionCommand', 'ExecuteStatementCommand', 'RollbackTransactionCommand']);
});

test('the recorder saves a reply, replaces it on retry, rates it and deletes rows older than a year', async () => {
  const { chats, recorder } = await chatsDb();
  try {
    const base = {
      chat: CHAT, seq: 0, visitor: VISITOR, lang: 'pcm' as const, question: 'Q', reply: 'first', outcome: 'done' as const, removed: 0,
      cited: ['ACJA 2015 s.6(2)'], model: 'm', tokens: null, firstTextMs: 100, totalMs: 900,
    };
    await recorder.reply(base);
    assert.equal(await recorder.rate(CHAT, 0, 1), true);
    assert.equal(await recorder.rate(CHAT, 5, 1), false, 'no such reply');
    await recorder.reply({ ...base, reply: 'second', tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, cost: 0.25 } });
    const [row] = await chats.query('select reply, rating, cost_usd, cited, lang from chat_replies');
    assert.deepEqual({ ...row, cited: row?.cited }, { reply: 'second', rating: null, cost_usd: 0.25, cited: ['ACJA 2015 s.6(2)'], lang: 'pcm' });
    assert.equal(await recorder.rate(CHAT, 0, -1), true);
    const [down, ...rest] = await thumbsDown(chats);
    assert.deepEqual([rest.length, down?.question, down?.cited, down?.lang, Object.keys(down ?? {}).sort()],
      [0, 'Q', ['ACJA 2015 s.6(2)'], 'pcm', ['cited', 'found', 'lang', 'outcome', 'question', 'rated', 'reply', 'searches']]);
    assert.equal(await recorder.rate(CHAT, 0, null), true);
    assert.equal((await chats.query('select rating from chat_replies'))[0]?.rating, null);

    await recorder.events([{ name: 'view', visitor: VISITOR, session: SESSION, lang: 'yo', props: { ai: true, width: '360 to 479' } }, { name: 'copy', chat: CHAT, props: { seq: 0 } }]);
    const events = await chats.query("select name, visitor::text as visitor, chat_id::text as chat, lang, props->>'width' as width from events order by id");
    assert.deepEqual(events, [
      { name: 'view', visitor: VISITOR, chat: null, lang: 'yo', width: '360 to 479' },
      { name: 'copy', visitor: null, chat: CHAT, lang: null, width: null },
    ]);

    await chats.query("update chat_replies set created_at = now() - interval '366 days'");
    await chats.query("update events set at = now() - interval '366 days' where name = 'view'");
    await dbRecorder(chats).events([{ name: 'copy', props: {} }]);
    assert.equal((await chats.query('select count(*)::int as n from chat_replies'))[0]?.n, 0);
    assert.deepEqual((await chats.query('select name from events order by id')).map((r) => r.name), ['copy', 'copy']);
  } finally {
    await chats.close();
  }
});

test('page events are checked against the list of names and properties, and views get the device', async () => {
  const { chats, recorder } = await chatsDb();
  try {
    await withApp({ recorder }, async (base) => {
      assert.deepEqual(await (await fetch(`${base}/api/config`)).json(), { ai: false, kept: true, signIn: [], whatsapp: false });
      const send = (events: unknown[], ua = ANDROID): Promise<Response> =>
        postJson(base, '/api/events', { visitor: VISITOR, session: SESSION, lang: 'ha', events }, { 'user-agent': ua });
      assert.equal((await send([{ name: 'view', props: { ai: true, touch: true, utm_source: 'flyer' } }, { name: 'cite', chat: CHAT, props: { ref: 'X', seq: 0 } }])).status, 204);
      assert.equal((await send([{ name: 'unknown' }])).status, 400);
      assert.equal((await send([{ name: 'copy', props: { seq: 0, extra: 1 } }])).status, 400);
      assert.equal((await send([{ name: 'copy', props: { seq: { nested: true } } }])).status, 400);
      // Each property has a type, so text where a number belongs cannot break the sums on the analytics page.
      assert.equal((await send([{ name: 'leave', props: { seconds: 'abc' } }])).status, 400);
      assert.equal((await send([{ name: 'leave', props: { seconds: 1.5 } }])).status, 400);
      assert.equal((await send([{ name: 'leave', props: { seconds: -1 } }])).status, 400);
      assert.equal((await send([{ name: 'view', props: { ai: 'yes' } }])).status, 400);
      assert.equal((await send([{ name: 'cite', props: { ref: 5 } }])).status, 400);
      assert.equal((await send([])).status, 400);
      assert.equal((await send(Array.from({ length: 26 }, () => ({ name: 'copy', props: { seq: 0 } })))).status, 400);
      assert.equal((await fetch(`${base}/api/events`)).status, 405);
      const rows = await until(async () => {
        const got = await chats.query("select name, lang, props from events order by id").catch(() => []);
        return got.length === 2 ? got : undefined;
      });
      assert.deepEqual(rows, [
        { name: 'view', lang: 'ha', props: { ai: true, touch: true, utm_source: 'flyer', os: 'Android', browser: 'Chrome', bot: false } },
        { name: 'cite', lang: 'ha', props: { ref: 'X', seq: 0 } },
      ]);
    });
    await withApp({}, async (base) => {
      assert.equal((await postJson(base, '/api/events', { events: [{ name: 'copy' }] })).status, 404, 'nothing is taken when nothing is kept');
    });
  } finally {
    await chats.close();
  }
});

test('a chat reply is saved with its outcome, timing and cost, and can be rated', async () => {
  const { chats, recorder } = await chatsDb();
  try {
    const searching = reply(['Bail at the station ', 'is free [ACJA 2015 s.30(1)].'], true, { queries: ['bail at the police station 08031234567'], refs: ['ACJA 2015 s.30'] });
    await withApp({ recorder, llm: searching }, async (base) => {
      const ask = (seq: number): Promise<Response> =>
        postJson(base, '/api/chat', { consent: true, chat: CHAT, seq, visitor: VISITOR, lang: 'en', messages: [{ role: 'user', content: 'Is bail free? Call 08031234567' }] });
      await (await ask(4)).text();
      // A thumbs up sent the moment the reply ends waits for the save instead of missing it.
      assert.equal((await postJson(base, '/api/feedback', { chat: CHAT, seq: 4, rating: 1, visitor: VISITOR })).status, 204);
      const [row] = await chats.query(
        'select seq, question, reply, outcome, model, input_tokens, cost_usd, rating, first_text_ms, total_ms, searches, found, cited from chat_replies',
      );
      assert.equal(row?.seq, 4, 'the number the page gave');
      assert.ok(!String(row?.question).includes('08031234567'), 'numbers are removed before saving');
      assert.equal(row?.reply, 'Bail at the station is free [ACJA 2015 s.30(1)].');
      assert.equal((row?.searches as string[]).length, 1);
      assert.ok(!(row?.searches as string[])[0]?.includes('08031234567'), 'numbers are removed from searches too');
      assert.ok((row?.found as string[]).includes('ACJA 2015 s.30(1)'), 'what the searches gave is saved');
      assert.deepEqual(row?.cited, ['ACJA 2015 s.30(1)']);
      assert.equal(row?.outcome, 'done');
      assert.equal(row?.model, 'fake-model');
      assert.equal(row?.input_tokens, 1000);
      assert.equal(row?.cost_usd, 0.005);
      assert.equal(row?.rating, 1);
      assert.ok(Number(row?.first_text_ms) >= 0 && Number(row?.total_ms) >= Number(row?.first_text_ms));

      assert.equal((await postJson(base, '/api/feedback', { chat: CHAT, seq: 9, rating: 1 })).status, 404);
      assert.equal((await postJson(base, '/api/feedback', { chat: CHAT, seq: 4, rating: 2 })).status, 400);
      assert.equal((await postJson(base, '/api/feedback', { chat: 'nope', seq: 4, rating: 1 })).status, 400);
      const feedback = await until(async () => {
        const got = await chats.query("select props from events where name = 'feedback'");
        return got.length ? got : undefined;
      });
      assert.deepEqual(feedback[0]?.props, { seq: 4, rating: 1 });

      // A retry keeps its number, so the saved reply is replaced and its rating cleared.
      await (await ask(4)).text();
      await until(async () => ((await chats.query('select rating from chat_replies'))[0]?.rating === null ? true : undefined));
      assert.equal((await chats.query('select count(*)::int as n from chat_replies'))[0]?.n, 1);
    });
    await withApp({ recorder, llm: { model: 'refuses', async *stream() { yield 'Half'; throw new RefusalError('no'); } } }, async (base) => {
      const other = '9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b';
      await (await postJson(base, '/api/chat', { consent: true, chat: other, messages: [{ role: 'user', content: 'hi' }] })).text();
      const row = await until(async () => (await chats.query('select seq, outcome from chat_replies where chat_id = cast($1 as uuid)', [other]))[0]);
      assert.deepEqual(row, { seq: 0, outcome: 'refusal' });
    });
  } finally {
    await chats.close();
  }
});

test('analytics need a password, shut out repeated wrong ones, and export what is kept', async () => {
  const { chats, recorder } = await chatsDb();
  try {
    await withApp({ recorder }, async (base) => {
      assert.equal((await fetch(`${base}/admin`)).status, 404, 'off without a password');
    });
    await withApp({ adminPassword: PASSWORD }, async (base) => {
      assert.equal((await fetch(`${base}/admin`)).status, 404, 'off without saving');
    });
    await recorder.reply({
      chat: CHAT, seq: 0, visitor: VISITOR, lang: 'yo', question: 'Can police hold him for a week?', reply: 'No.', outcome: 'done', removed: 0,
      cited: ['CFRN 1999 s.35(5)', 'contact:lac-hq'], searches: ['detention without trial'], found: ['CFRN 1999 s.35(4)', 'CFRN 1999 s.35(5)'],
      model: 'm', tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: 0.001 },
      firstTextMs: 500, totalMs: 2000,
    });
    await recorder.events([{ name: 'view', visitor: VISITOR, session: SESSION, props: { ai: true, os: 'Android', browser: 'Chrome', bot: false } }]);
    await withApp({ recorder, adminPassword: PASSWORD }, async (base) => {
      const open = await fetch(`${base}/admin`);
      assert.equal(open.status, 401);
      assert.match(open.headers.get('www-authenticate') ?? '', /^Basic /);
      assert.equal((await fetch(`${base}/admin`, { headers: basic('wrong') })).status, 401);

      const page = await fetch(`${base}/admin?days=7`, { headers: basic(PASSWORD) });
      assert.equal(page.status, 200);
      assert.equal(page.headers.get('x-robots-tag'), 'noindex');
      assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
      const html = await page.text();
      for (const words of ['Analytics', 'Can police hold him for a week?', 'CFRN 1999 s.35(5)', 'lac-hq', 'Yorùbá', 'Android', 'Law searches', 'detention without trial'])
        assert.ok(html.includes(words), words);
      assert.ok(!/—/.test(html), 'no em dash');
      assert.equal((await fetch(`${base}/admin`, { method: 'POST', headers: basic(PASSWORD) })).status, 405);

      const chat = await fetch(`${base}/admin/chats/${CHAT}`, { headers: basic(PASSWORD) });
      assert.equal(chat.status, 200);
      const transcript = await chat.text();
      assert.ok(transcript.includes('No.'));
      assert.ok(transcript.includes('<q>detention without trial</q>') && transcript.includes('2 provisions found'));
      assert.equal((await fetch(`${base}/admin/chats/not-a-uuid`, { headers: basic(PASSWORD) })).status, 404);

      const exported = await fetch(`${base}/admin/export/chats.jsonl?days=30`, { headers: basic(PASSWORD) });
      assert.match(exported.headers.get('content-disposition') ?? '', /attachment; filename="chats-30d-/);
      const lines = (await exported.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
      assert.equal(lines.length, 1);
      assert.equal(lines[0]?.question, 'Can police hold him for a week?');
      assert.deepEqual(lines[0]?.searches, ['detention without trial']);
      assert.deepEqual(lines[0]?.found, ['CFRN 1999 s.35(4)', 'CFRN 1999 s.35(5)']);
      const events = (await (await fetch(`${base}/admin/export/events.jsonl`, { headers: basic(PASSWORD) })).text()).split('\n').filter(Boolean);
      assert.equal(events.length, 1);

      for (let i = 0; i < 9; i++) await fetch(`${base}/admin`, { headers: basic('wrong') });
      const shut = await fetch(`${base}/admin`, { headers: basic(PASSWORD) });
      assert.equal(shut.status, 429, 'even the right password waits once an address is shut out');
      assert.ok(Number(shut.headers.get('retry-after')) > 0);
    });
  } finally {
    await chats.close();
  }
});

test('a caller turned away again and again is noted once a minute, not once a request', async () => {
  const { chats, recorder } = await chatsDb();
  try {
    await withApp({ recorder, limit: 1 }, async (base) => {
      for (let i = 0; i < 6; i++) await (await postJson(base, '/api/search', { q: 'bail' })).text();
      const names = await until(async () => {
        const got = await chats.query("select name from events order by id").catch(() => []);
        return got.some((r) => r.name === 'limited') ? got : undefined;
      });
      await new Promise((done) => setTimeout(done, 200));
      const limited = (await chats.query("select count(*)::int as n from events where name = 'limited'"))[0]?.n;
      assert.equal(limited, 1, `one note for five refusals, got ${JSON.stringify(names)}`);
    });
  } finally {
    await chats.close();
  }
});

test('a failed purge of old rows loses no reply and is tried again', async () => {
  const chats = await openPglite();
  let failing = true;
  const flaky: Db = {
    query: (sql, params) => (failing && sql.trimStart().startsWith('delete') ? Promise.reject(new Error('resuming')) : chats.query(sql, params)),
    exec: (sql) => chats.exec(sql),
    tx: (fn) => chats.tx(fn),
    close: () => chats.close(),
  };
  const recorder = dbRecorder(flaky);
  const logged = console.error;
  console.error = () => {};
  try {
    await recorder.reply({
      chat: CHAT, seq: 0, visitor: null, lang: null, question: 'Q', reply: 'R', outcome: 'done', removed: 0, cited: [], model: 'm', tokens: null,
      firstTextMs: null, totalMs: 1,
    });
    assert.equal((await chats.query('select count(*)::int as n from chat_replies'))[0]?.n, 1, 'saved despite the purge failing');
    await chats.query("update chat_replies set created_at = now() - interval '400 days'");
    failing = false;
    await recorder.events([{ name: 'copy', props: {} }]);
    assert.equal((await chats.query('select count(*)::int as n from chat_replies'))[0]?.n, 0, 'purged on the next save');
  } finally {
    console.error = logged;
    await chats.close();
  }
});

test('the dashboard adds up to the same numbers everywhere and survives odd rows', async () => {
  const { chats, recorder } = await chatsDb();
  try {
    const save = (chat: string, seq: number, cited: string[]): Promise<void> =>
      recorder.reply({
        chat, seq, visitor: VISITOR, lang: 'en', question: 'Q', reply: 'R', outcome: 'done', removed: 0, cited, model: 'm', tokens: null,
        firstTextMs: 1, totalMs: 2,
      });
    await save(CHAT, 0, ['CFRN 1999 s.35(4)', 'contact:lac-hq']);
    await save(CHAT, 1, ['CFRN 1999 s.35(4)']);
    await save('9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b', 0, ['ACJA 2015 s.6(2)', 'contact:lac-lagos']);
    // One chat spread over two hours and one reply near the start of the 24 hours.
    await chats.query("update chat_replies set created_at = now() - interval '23 hours 50 minutes' where seq = 1");
    await chats.query("update chat_replies set created_at = now() - interval '23 hours 55 minutes' where chat_id <> cast($1 as uuid)", [CHAT]);
    // Sixteen different provisions opened: shares are of all sixteen, not of the fifteen shown.
    await recorder.events(Array.from({ length: 16 }, (_, i) => ({ name: 'cite', visitor: VISITOR, props: { ref: `R${i}`, seq: 0 } })));
    // A row with text where a number belongs, written before the types were checked, must not break the page.
    await recorder.events([{ name: 'leave', props: { seconds: 'abc' } }, { name: 'leave', session: SESSION, props: { seconds: 90 } }]);
    const html = await dashboard(chats, 1);
    const total = (title: string): string | undefined => new RegExp(`<h3>${title}</h3><span class="total">([^<]*)</span>`).exec(html)?.[1];
    const tileValue = (label: string): string | undefined => new RegExp(`<dt>${label}</dt><dd>([^<]*)`).exec(html)?.[1];
    assert.equal(total('Chats'), '2');
    assert.equal(tileValue('Chats'), '2');
    assert.equal(total('Replies'), '3', 'a reply near the start of the window is in the chart too');
    assert.equal(tileValue('Replies'), '3');
    const section = (title: string): string => html.slice(html.indexOf(`<h3>${title}</h3>`), html.indexOf('</section>', html.indexOf(`<h3>${title}</h3>`)));
    assert.ok(section('Provisions cited').includes('CFRN 1999 s.35(4)') && !section('Provisions cited').includes('contact:'));
    assert.ok(section('Contacts given').includes('lac-hq') && section('Contacts given').includes('lac-lagos'));
    assert.match(section('Provisions opened'), /<td class="pct">6%<\/td>/);
    assert.equal(tileValue('Time on page'), '1 min 30 s');
  } finally {
    await chats.close();
  }
});
