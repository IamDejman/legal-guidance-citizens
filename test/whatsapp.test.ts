import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { readContacts } from '../src/contacts.ts';
import { migrate, openPglite, type Db } from '../src/db.ts';
import { ingestCorpus } from '../src/ingest.ts';
import { RefusalError, type Llm, type Turn } from '../src/models.ts';
import type { ReplyRecord, Recorder } from '../src/record.ts';
import { createApp, type AppOptions } from '../src/server.ts';
import { SAY, forWhatsApp, graphSender, incoming, pieces, signed, whatsAppFromEnv, type Sender } from '../src/whatsapp.ts';

let db: Db;
before(async () => {
  db = await openPglite();
  await migrate(db);
  await ingestCorpus(db);
});
after(() => db.close());

const SECRET = 'app-secret';
const PHONE = '111222333';
const NUMBER = '2348012345678';

const sign = (raw: string, secret = SECRET): string => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
let next = 0;
const hook = (messages: object[], phone = PHONE): string =>
  JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: phone }, messages } }] }] });
const text = (body: string, from = NUMBER, id = `wamid.${next++}`): object => ({ from, id, type: 'text', text: { body } });

type Sent = { to: string; body: string };
/** A WhatsApp that keeps what it was asked to send and lets a test wait for the next message. */
function inbox(): { sender: Sender; sent: Sent[]; read: string[]; until(count: number): Promise<void> } {
  const sent: Sent[] = [];
  const read: string[] = [];
  return {
    sent,
    read,
    sender: { text: async (to, body) => void sent.push({ to, body }), read: async (id) => void read.push(id) },
    async until(count) {
      for (let i = 0; i < 400 && sent.length < count; i += 1) await new Promise((done) => setTimeout(done, 5));
      assert.ok(sent.length >= count, `expected ${count} messages, got ${sent.length}`);
    },
  };
}

type Model = (turns: Turn[], search: (input: unknown) => Promise<string>) => string[] | Promise<string[]>;
const model = (make: Model): Llm & { asked: Turn[][] } => {
  const asked: Turn[][] = [];
  return {
    model: 'fake',
    asked,
    async *stream(_system, turns, _signal, opts) {
      asked.push(turns);
      const tool = opts?.tools?.find((t) => t.name === 'search_law');
      for (const c of await make(turns, async (input) => (tool ? (await tool.run(input)).text : ''))) yield c;
    },
  };
};

async function serve(opts: AppOptions, work: (post: (raw: string, signature?: string) => Promise<Response>, base: string) => Promise<void>): Promise<void> {
  const app = createApp(db, [], opts);
  await new Promise<void>((done) => app.listen(0, done));
  const base = `http://localhost:${(app.address() as AddressInfo).port}`;
  try {
    await work((raw, signature = sign(raw)) => fetch(`${base}/api/whatsapp`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, body: raw }), base);
  } finally {
    await new Promise((done) => app.close(done));
  }
}

const channel = (box: ReturnType<typeof inbox>): AppOptions['whatsapp'] => ({ verifyToken: 'verify-me', appSecret: SECRET, phoneId: PHONE, sender: box.sender });

test('the channel is off unless all four settings are present', () => {
  const all = { WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '1', WHATSAPP_APP_SECRET: 's', WHATSAPP_VERIFY_TOKEN: 'v' };
  assert.ok(whatsAppFromEnv(all));
  for (const key of Object.keys(all)) assert.equal(whatsAppFromEnv({ ...all, [key]: '' }), undefined);
});

test('without the channel the webhook address does not exist', async () => {
  await serve({ llm: model(() => ['hello']) }, async (post, base) => {
    assert.equal((await post(hook([text('hi')]))).status, 404);
    assert.equal((await fetch(`${base}/api/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=7`)).status, 404);
  });
});

test('Meta can check the webhook address only with the verify token', async () => {
  await serve({ llm: model(() => ['hello']), whatsapp: channel(inbox()) }, async (_post, base) => {
    const good = await fetch(`${base}/api/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=1158201444`);
    assert.equal(good.status, 200);
    assert.equal(await good.text(), '1158201444');
    assert.match(good.headers.get('content-type') ?? '', /^text\/plain/);
    assert.equal((await fetch(`${base}/api/whatsapp?hub.mode=subscribe&hub.verify_token=guess&hub.challenge=1`)).status, 403);
    assert.equal((await fetch(`${base}/api/whatsapp?hub.challenge=1`)).status, 403);
    assert.equal(((await (await fetch(`${base}/api/config`)).json()) as { whatsapp: boolean }).whatsapp, true);
  });
});

test('a webhook call that Meta did not sign is refused and nothing is sent', async () => {
  const box = inbox();
  const llm = model(() => ['hello']);
  await serve({ llm, whatsapp: channel(box) }, async (post) => {
    const raw = hook([text('Can police arrest my brother for me?')]);
    assert.equal((await post(raw, sign(raw, 'someone-else'))).status, 401);
    assert.equal((await post(raw, 'sha256=')).status, 401);
    assert.equal((await post(raw, '')).status, 401);
    await new Promise((done) => setTimeout(done, 30));
    assert.deepEqual(box.sent, []);
    assert.equal(llm.asked.length, 0);
  });
});

test('a question is held until the person agrees, then answered with the law and the contact spelled out', async () => {
  const box = inbox();
  const saved: ReplyRecord[] = [];
  const recorder = { reply: async (r: ReplyRecord) => void saved.push(r), events: async () => {} } as unknown as Recorder;
  const contacts = readContacts();
  const lagos = contacts.find((c) => c.id === 'lac-lagos') ?? contacts[0]!;
  const llm = model(async (_turns, search) => {
    await search({ queries: ['arrest in place of a suspect'] });
    return ['**No.** Nobody may be arrested in place of a suspect [ACJA 2015 s.7]. Call 08031234567.\n', `[contact:${lagos.id}]\n`, 'Ask for a lawyer.'];
  });
  await serve({ llm, whatsapp: channel(box), recorder, contacts }, async (post) => {
    const question = 'Police arrested my brother because they cannot find me. My number is 08099998888';
    const raw = hook([text(question)]);
    assert.equal((await post(raw)).status, 200);
    await box.until(1);
    assert.equal(box.sent[0]?.to, NUMBER);
    assert.match(box.sent[0]?.body ?? '', /Reply 1 to agree/);
    assert.match(box.sent[0]?.body ?? '', /http:\/\/localhost:\d+\/privacy/);
    assert.equal(llm.asked.length, 0, 'nothing reaches the model before the person agrees');

    // Meta repeats a call it thinks was missed. The same message is not handled twice.
    assert.equal((await post(raw)).status, 200);
    assert.equal((await post(hook([text('1')]))).status, 200);
    await box.until(2);
    const reply = box.sent[1]?.body ?? '';
    assert.match(reply, /^\*No\.\* Nobody may be arrested in place of a suspect \(Section 7, Administration of Criminal Justice Act 2015\)/);
    assert.ok(reply.includes(`*${lagos.name}*`), 'the contact comes from the service\'s own list');
    assert.ok(!reply.includes('08031234567'), 'a number the model wrote is removed');
    assert.ok(!reply.includes('[contact:'));
    assert.equal(box.sent.length, 2);
    assert.equal(box.read.length, 2);

    assert.equal(llm.asked.length, 1);
    assert.ok(!JSON.stringify(llm.asked[0]).includes('08099998888'), 'the model does not get a phone number from the question');
    assert.equal(saved.length, 1);
    assert.equal(saved[0]?.visitor, null);
    assert.equal(saved[0]?.outcome, 'done');
    assert.deepEqual(saved[0]?.cited, ['ACJA 2015 s.7', `contact:${lagos.id}`]);
    assert.ok(!JSON.stringify(saved).includes(NUMBER) && !JSON.stringify(saved).includes('08099998888'), 'no phone number is saved');

    // A follow-up carries the conversation and needs no second agreement.
    await post(hook([text('What if they refuse?')]));
    await box.until(3);
    assert.deepEqual(llm.asked[1]?.map((t) => t.role), ['user', 'assistant', 'user']);
    assert.equal(saved[1]?.chat, saved[0]?.chat);
    assert.equal(saved[1]?.seq, 1);
  });
});

test('a voice note is asked for as text, and status reports and other numbers are ignored', async () => {
  const box = inbox();
  const llm = model(() => ['hello']);
  await serve({ llm, whatsapp: channel(box) }, async (post) => {
    await post(hook([{ from: NUMBER, id: 'wamid.voice', type: 'audio', audio: { id: 'x' } }]));
    await box.until(1);
    assert.equal(box.sent[0]?.body, SAY.textOnly);
    await post(hook([text('for another number')], '999'));
    await post(JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: PHONE }, statuses: [{ id: 'wamid.1', status: 'read' }] } }] }] }));
    await post(hook([{ id: 'wamid.nofrom', type: 'text', text: { body: 'hello' } }]));
    await new Promise((done) => setTimeout(done, 30));
    assert.equal(box.sent.length, 1);
    assert.equal(llm.asked.length, 0);
  });
});

test('the limits apply to a number, and a refusal is said once', async () => {
  const box = inbox();
  const llm = model(() => ['An answer.']);
  await serve({ llm, whatsapp: channel(box), chatLimit: 4, addressDaily: 1 }, async (post) => {
    await post(hook([text('Can my landlord lock me out?')]));
    await post(hook([text('1')]));
    await box.until(2);
    assert.equal(box.sent[1]?.body, 'An answer.');
    // One reply a day in this test: the next question is turned away without reaching the model.
    await post(hook([text('And my deposit?')]));
    await box.until(3);
    assert.equal(box.sent[2]?.body, SAY.spent);
    await post(hook([text('Hello?')]));
    // Five messages in the window is over the limit of four.
    await post(hook([text('Hello??')]));
    await box.until(4);
    assert.equal(box.sent[3]?.body, SAY.slow);
    await post(hook([text('Hello???')]));
    await new Promise((done) => setTimeout(done, 30));
    assert.equal(box.sent.length, 4);
    assert.equal(llm.asked.length, 1);
  });
});

test('a refusal or a failure is told to the person in plain words', async () => {
  const box = inbox();
  let fail: Error = new RefusalError();
  const llm = model(() => {
    throw fail;
  });
  await serve({ llm, whatsapp: channel(box) }, async (post) => {
    await post(hook([text('first')]));
    await post(hook([text('yes')]));
    await box.until(2);
    assert.equal(box.sent[1]?.body, SAY.refusal);
    fail = new Error('boom');
    await post(hook([text('second')]));
    await box.until(3);
    assert.equal(box.sent[2]?.body, SAY.failed);
  });
});

test('incoming reads only text sent to the service and tolerates anything else', () => {
  assert.deepEqual(incoming(JSON.parse(hook([text('hi', NUMBER, 'a')])), PHONE), [{ from: NUMBER, id: 'a', text: 'hi' }]);
  for (const junk of [null, 1, 'x', [], {}, { object: 'page' }, { object: 'whatsapp_business_account', entry: 'no' }, { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: null }] }] }]) {
    assert.deepEqual(incoming(junk, PHONE), []);
  }
  assert.deepEqual(incoming(JSON.parse(hook([text('hi', 'not-a-number')])), PHONE), []);
});

test('the signature is the HMAC of the raw body under the app secret', () => {
  assert.ok(signed(SECRET, '{"a":1}', sign('{"a":1}')));
  assert.ok(!signed(SECRET, '{"a":2}', sign('{"a":1}')));
  assert.ok(!signed(SECRET, '{"a":1}', undefined));
  assert.ok(!signed(SECRET, '{"a":1}', ['x']));
  assert.ok(!signed(SECRET, '{"a":1}', sign('{"a":1}').replace('sha256=', 'sha1=')));
});

test('a reply is put in WhatsApp form', () => {
  const law = new Map([['ACJA 2015 s.6(1)', { instrument: 'Administration of Criminal Justice Act 2015' }]]) as unknown as Parameters<typeof forWhatsApp>[1];
  const out = forWhatsApp('**Yes.** You must be told why [ACJA 2015 s.6(1)].\n\n\n\nSee [contact:none] also.', law, new Map());
  assert.equal(out, '*Yes.* You must be told why (Section 6(1), Administration of Criminal Justice Act 2015).\n\nSee also.');
});

test('a long text is cut into pieces WhatsApp takes, at a paragraph or line where it can be', () => {
  assert.deepEqual(pieces('short'), ['short']);
  assert.deepEqual(pieces('aaaa\n\nbbbb\n\ncccc', 11), ['aaaa\n\nbbbb', 'cccc']);
  assert.deepEqual(pieces('aaaa bbbb cccc', 9), ['aaaa bbbb', 'cccc']);
  assert.deepEqual(pieces('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
  for (const part of pieces('word '.repeat(3000))) assert.ok(part.length <= 4096);
});

test('sending posts to the Graph API with the token, and an error names only the status', async () => {
  const calls: { url: string; auth: string | null; body: unknown }[] = [];
  let status = 200;
  const call = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), auth: new Headers(init?.headers).get('authorization'), body: JSON.parse(String(init?.body)) });
    return new Response('{"error":{"message":"secret detail"}}', { status });
  }) as typeof fetch;
  const sender = graphSender('token-1', PHONE, call);
  await sender.text(NUMBER, 'Hello');
  await sender.read('wamid.9');
  assert.equal(calls[0]?.url, `https://graph.facebook.com/v27.0/${PHONE}/messages`);
  assert.equal(calls[0]?.auth, 'Bearer token-1');
  assert.deepEqual(calls[0]?.body, { messaging_product: 'whatsapp', recipient_type: 'individual', to: NUMBER, type: 'text', text: { preview_url: false, body: 'Hello' } });
  assert.deepEqual(calls[1]?.body, { messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.9' });
  status = 401;
  await assert.rejects(sender.text(NUMBER, 'Hello'), (err: Error) => err.message === 'WhatsApp answered 401');
});
