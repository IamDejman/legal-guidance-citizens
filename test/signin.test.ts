import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { FREE_REPLIES, emailOf, type GoogleSignIn } from '../src/accounts.ts';
import { migrate, openPglite, type Db } from '../src/db.ts';
import { ingestCorpus } from '../src/ingest.ts';
import type { Llm } from '../src/models.ts';
import { dbRecorder } from '../src/record.ts';
import { createApp, type AppOptions } from '../src/server.ts';

let db: Db;

before(async () => {
  db = await openPglite();
  await migrate(db);
  await ingestCorpus(db);
});
after(() => db.close());

const CHAT = '3f1c2a4e-8b7d-4c6a-9e5f-1a2b3c4d5e6f';
const VISITOR = '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d';
const EMAIL = 'ada@example.com';
const llm: Llm = {
  model: 'fake-model',
  async *stream() {
    yield 'A reply.';
  },
};

/** An app that saves chats and mails codes into `sent`. */
async function signInApp<T>(body: (base: string, chats: Db, sent: string[]) => Promise<T>, opts: AppOptions = {}): Promise<T> {
  const chats = await openPglite();
  const sent: string[] = [];
  const mail = async (_to: string, code: string): Promise<void> => void sent.push(code);
  const server = createApp(db, [], { llm, recorder: dbRecorder(chats), signIn: { mail }, ...opts }).listen(0);
  try {
    return await body(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, chats, sent);
  } finally {
    server.close();
    server.closeAllConnections();
    await chats.close();
  }
}

const post = (base: string, path: string, body: unknown, cookie = ''): Promise<Response> =>
  fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

/** Sends message number `seq` of the chat and returns the status and the events of the reply. */
async function ask(base: string, seq: number, cookie = '', ids: object = { chat: CHAT, visitor: VISITOR }): Promise<{ status: number; events: { type?: string; error?: string; signIn?: boolean }[] }> {
  const res = await post(base, '/api/chat', { consent: true, seq, messages: [{ role: 'user', content: `Question ${seq}` }], ...ids }, cookie);
  const text = await res.text();
  return { status: res.status, events: text.split('\n').filter(Boolean).map((line) => JSON.parse(line) as { type?: string; error?: string; signIn?: boolean }) };
}

/** Saving happens after the response, so tests wait for the rows. */
async function saved(chats: Db, count: number): Promise<{ seq: number; user_id: string | null }[]> {
  for (let i = 0; i < 100; i++) {
    const rows = await chats.query<{ seq: number; user_id: string | null }>('select seq, user_id from chat_replies order by seq').catch(() => []);
    if (rows.length >= count) return rows;
    await new Promise((done) => setTimeout(done, 20));
  }
  throw new Error('timed out');
}

const sid = (res: Response): string => (res.headers.getSetCookie().find((c) => c.startsWith('sid=')) ?? '').split(';')[0] ?? '';

async function signInByEmail(base: string, sent: string[]): Promise<string> {
  assert.equal((await post(base, '/api/signin/email', { email: ` ${EMAIL.toUpperCase()} ` })).status, 200);
  const res = await post(base, '/api/signin/code', { email: EMAIL, code: sent.at(-1) });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { email: EMAIL });
  assert.match(res.headers.getSetCookie().join(), /^sid=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=7776000$/);
  return sid(res);
}

test('emailOf keeps one form of an address and refuses what is not one', () => {
  assert.equal(emailOf('  Ada@Example.COM '), EMAIL);
  for (const bad of ['', 'ada', 'ada@example', 'a da@example.com', 5, null, `${'a'.repeat(250)}@x.co`]) assert.equal(emailOf(bad), null);
});

test('a visitor gets two replies, then must sign in, and the chat goes to the account', async () => {
  await signInApp(async (base, chats, sent) => {
    assert.deepEqual(await (await fetch(`${base}/api/config`)).json(), { ai: true, kept: true, signIn: ['email'], whatsapp: false });
    assert.deepEqual(await (await fetch(`${base}/api/me`)).json(), { email: null });

    // The page is told on the last free reply, and the next message is turned away before any model call.
    for (let seq = 0; seq < FREE_REPLIES; seq++) {
      const { status, events } = await ask(base, seq);
      assert.equal(status, 200);
      assert.equal(events.at(-1)?.signIn, seq === FREE_REPLIES - 1 ? true : undefined);
      await saved(chats, seq + 1);
    }
    const turned = await ask(base, FREE_REPLIES);
    assert.equal(turned.status, 401);
    assert.deepEqual(turned.events, [{ error: 'signin_required' }]);
    // A caller that hides who it is gets no free replies.
    assert.equal((await ask(base, 0, '', {})).status, 401);

    const cookie = await signInByEmail(base, sent);
    assert.deepEqual(await (await fetch(`${base}/api/me`, { headers: { cookie } })).json(), { email: EMAIL });
    const { status, events } = await ask(base, FREE_REPLIES, cookie);
    assert.equal(status, 200);
    assert.equal(events.at(-1)?.signIn, undefined);
    const rows = await saved(chats, FREE_REPLIES + 1);
    // The replies from before sign-in belong to the account too.
    for (let i = 0; i < 100 && rows.some((r) => !r.user_id); i++) {
      await new Promise((done) => setTimeout(done, 20));
      rows.splice(0, rows.length, ...(await saved(chats, FREE_REPLIES + 1)));
    }
    assert.equal(new Set(rows.map((r) => r.user_id)).size, 1);
    assert.ok(rows[0]?.user_id);

    // Signed out, the browser is a visitor that has had its replies. Deleting the account deletes its chats.
    assert.equal((await post(base, '/api/signout', {}, cookie)).status, 200);
    assert.deepEqual(await (await fetch(`${base}/api/me`, { headers: { cookie } })).json(), { email: null });
    assert.equal((await ask(base, FREE_REPLIES + 1, cookie)).status, 401);
    const again = await signInByEmail(base, sent);
    assert.equal((await fetch(`${base}/api/me`, { method: 'DELETE' })).status, 401);
    assert.equal((await fetch(`${base}/api/me`, { method: 'DELETE', headers: { cookie: again } })).status, 200);
    assert.deepEqual(await chats.query('select 1 from chat_replies union all select 1 from users union all select 1 from sessions'), []);
    assert.deepEqual(await (await fetch(`${base}/api/me`, { headers: { cookie: again } })).json(), { email: null });
  });
});

test('a mailed code works once, for its address, within five tries', async () => {
  await signInApp(async (base, _chats, sent) => {
    assert.deepEqual(await (await post(base, '/api/signin/email', { email: 'not an email' })).json(), { error: 'bad_email' });
    assert.equal(sent.length, 0);
    await post(base, '/api/signin/email', { email: EMAIL });
    const code = sent[0] ?? '';
    assert.match(code, /^\d{6}$/);
    const wrong = code === '000000' ? '000001' : '000000';
    assert.deepEqual(await (await post(base, '/api/signin/code', { email: EMAIL, code: wrong })).json(), { error: 'bad_code' });
    assert.equal((await post(base, '/api/signin/code', { email: 'other@example.com', code })).status, 400);
    assert.equal((await post(base, '/api/signin/code', { email: EMAIL, code })).status, 200);
    assert.equal((await post(base, '/api/signin/code', { email: EMAIL, code })).status, 400);

    // Five wrong tries end a code, so the sixth try fails even when right.
    await post(base, '/api/signin/email', { email: EMAIL });
    const next = sent[1] ?? '';
    const miss = next === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i++) assert.equal((await post(base, '/api/signin/code', { email: EMAIL, code: miss })).status, 400);
    assert.equal((await post(base, '/api/signin/code', { email: EMAIL, code: next })).status, 400);

    // Three codes to one address in ten minutes, then no more.
    assert.equal((await post(base, '/api/signin/email', { email: EMAIL })).status, 200);
    assert.equal((await post(base, '/api/signin/email', { email: EMAIL })).status, 429);
    assert.equal(sent.length, 3);
  });
});

test('Google sign-in goes out with a state and signs in only the browser that comes back with it', async () => {
  const google: GoogleSignIn = {
    url: (state, redirectUri) => `https://accounts.example/auth?state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}`,
    email: async (code) => (code === 'good' ? EMAIL : null),
  };
  await signInApp(async (base) => {
    assert.deepEqual(((await (await fetch(`${base}/api/config`)).json()) as { signIn: string[] }).signIn, ['google', 'email']);
    const out = await fetch(`${base}/api/signin/google`, { redirect: 'manual' });
    assert.equal(out.status, 302);
    const to = new URL(out.headers.get('location') ?? '');
    const state = to.searchParams.get('state') ?? '';
    assert.equal(to.searchParams.get('redirect_uri'), `${base}/api/signin/google/back`);
    const cookie = (out.headers.getSetCookie()[0] ?? '').split(';')[0] ?? '';
    assert.equal(cookie, `state=${state}`);

    const back = (query: string, sent = cookie): Promise<Response> => fetch(`${base}/api/signin/google/back?${query}`, { redirect: 'manual', headers: { cookie: sent } });
    for (const res of [await back(`code=good&state=other`), await back(`code=good&state=${state}`, ''), await back(`code=bad&state=${state}`)]) {
      assert.equal(res.status, 302);
      assert.equal(res.headers.get('location'), '/');
      assert.equal(sid(res), '');
    }
    const home = await back(`code=good&state=${state}`);
    assert.equal(home.headers.get('location'), '/');
    assert.deepEqual(await (await fetch(`${base}/api/me`, { headers: { cookie: sid(home) } })).json(), { email: EMAIL });
  }, { signIn: { google, mail: async () => {} } });
});

test('with no way to sign in, or nowhere to keep accounts, nobody is asked', async () => {
  await signInApp(async (base, chats) => {
    assert.deepEqual(await (await fetch(`${base}/api/config`)).json(), { ai: true, kept: true, signIn: [], whatsapp: false });
    assert.equal((await fetch(`${base}/api/me`)).status, 404);
    for (let seq = 0; seq <= FREE_REPLIES; seq++) {
      assert.equal((await ask(base, seq)).status, 200);
      await saved(chats, seq + 1);
    }
  }, { signIn: {} });
  await signInApp(async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/config`)).json(), { ai: true, kept: false, signIn: [], whatsapp: false });
    assert.equal((await ask(base, 0, '', {})).status, 200);
  }, { recorder: undefined });
});

test('a signed-in person can list and open their saved chats, and nobody else can', async () => {
  await signInApp(async (base, chats, sent) => {
    assert.equal((await fetch(`${base}/api/chats`)).status, 401);
    const cookie = await signInByEmail(base, sent);
    const get = (path: string, as = cookie): Promise<Response> => fetch(`${base}${path}`, { headers: { cookie: as } });
    assert.deepEqual(await (await get('/api/chats')).json(), { chats: [] });

    for (const seq of [0, 1]) assert.equal((await ask(base, seq, cookie)).status, 200);
    await saved(chats, 2);
    await chats.query(`update chat_replies set cited = '["ACJA 2015 s.7", "no such section"]', rating = -1 where seq = 1`);
    assert.deepEqual(await (await get('/api/chats')).json(), { chats: [{ id: CHAT, title: 'Question 0' }] });

    const { exchanges } = (await (await get(`/api/chats/${CHAT}`)).json()) as { exchanges: { seq: number; q: string; reply: string; rating: number | null; law: Record<string, { heading: string }>; contacts: object }[] };
    assert.deepEqual(exchanges.map((e) => [e.seq, e.q, e.reply, e.rating, Object.keys(e.law)]), [
      [0, 'Question 0', 'A reply.', null, []],
      [1, 'Question 1', 'A reply.', -1, ['ACJA 2015 s.7']],
    ]);
    assert.ok(exchanges[1]?.law['ACJA 2015 s.7']?.heading);

    assert.equal((await get('/api/chats/not-a-chat')).status, 404);
    assert.equal((await get(`/api/chats/${VISITOR}`)).status, 404);
    await chats.query(`insert into users (email) values ('other@example.com')`);
    await chats.query(`update chat_replies set user_id = (select id from users where email = 'other@example.com')`);
    assert.equal((await get(`/api/chats/${CHAT}`)).status, 404, 'a chat of another account');
    assert.deepEqual(await (await get('/api/chats')).json(), { chats: [] });
  });
});
