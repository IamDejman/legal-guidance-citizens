import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { actName, parseTurns } from './chat.ts';
import type { Contact } from './contacts.ts';
import type { Turn } from './models.ts';
import type { Hit } from './search.ts';

/** Meta's Graph API, at the version current when this was written (November 2026). */
const GRAPH = 'https://graph.facebook.com/v27.0';
/** The longest text WhatsApp takes in one message. */
export const MAX_TEXT = 4096;

/** Sends to WhatsApp. The server talks only to this, so tests need no network. */
export interface Sender {
  text(to: string, body: string): Promise<void>;
  /** Marks a message read, so the person sees it was received. */
  read(id: string): Promise<void>;
}

export interface WhatsApp {
  /** The word Meta repeats when it checks the webhook address. */
  verifyToken: string;
  /** Signs every webhook call. */
  appSecret: string;
  /** The service's own number. Messages for any other number are ignored. */
  phoneId: string;
  sender: Sender;
}

/** The channel is on only when all four settings are present. */
export function whatsAppFromEnv(env: NodeJS.ProcessEnv = process.env): WhatsApp | undefined {
  const { WHATSAPP_TOKEN: token, WHATSAPP_PHONE_ID: phoneId, WHATSAPP_APP_SECRET: appSecret, WHATSAPP_VERIFY_TOKEN: verifyToken } = env;
  if (!token || !phoneId || !appSecret || !verifyToken) return undefined;
  return { verifyToken, appSecret, phoneId, sender: graphSender(token, phoneId) };
}

/** A text in pieces WhatsApp will take, cut between paragraphs or lines where it can be. */
export function pieces(text: string, max = MAX_TEXT): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    // One character past the limit, so a break that falls exactly at the limit is used.
    const head = rest.slice(0, max + 1);
    const cut = Math.max(head.lastIndexOf('\n\n'), 0) || Math.max(head.lastIndexOf('\n'), 0) || Math.max(head.lastIndexOf(' '), 0) || max;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

export function graphSender(token: string, phoneId: string, call: typeof fetch = fetch): Sender {
  const post = async (body: object): Promise<void> => {
    const res = await call(`${GRAPH}/${phoneId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
      signal: AbortSignal.timeout(15_000),
    });
    // The status only: the body could repeat the number or the text.
    if (!res.ok) throw new Error(`WhatsApp answered ${res.status}`);
  };
  return {
    async text(to, body) {
      for (const part of pieces(body)) await post({ recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: part } });
    },
    read: (id) => post({ status: 'read', message_id: id }),
  };
}

/** True when `header` is Meta's signature of the body: "sha256=" and the HMAC-SHA256 of the raw body under the app secret. */
export function signed(appSecret: string, raw: string, header: unknown): boolean {
  if (typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const want = Buffer.from(createHmac('sha256', appSecret).update(raw).digest('hex'));
  const got = Buffer.from(header.slice(7));
  return want.length === got.length && timingSafeEqual(want, got);
}

/** A message someone sent the service. `text` is null for a voice note, picture or anything else that is not text. */
export interface Incoming { from: string; id: string; text: string | null }

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The messages in a webhook call that were sent to the service's number. Delivery and read reports are skipped. */
export function incoming(body: unknown, phoneId: string): Incoming[] {
  const out: Incoming[] = [];
  if (record(body).object !== 'whatsapp_business_account') return out;
  for (const entry of list(record(body).entry)) {
    for (const change of list(record(entry).changes)) {
      const value = record(record(change).value);
      if (record(change).field !== 'messages' || record(value.metadata).phone_number_id !== phoneId) continue;
      for (const item of list(value.messages)) {
        const { from, id, type, text } = record(item);
        if (typeof from !== 'string' || !/^\d{5,20}$/.test(from) || typeof id !== 'string' || !id) continue;
        const said = type === 'text' ? record(text).body : null;
        out.push({ from, id, text: typeof said === 'string' ? said : null });
      }
    }
  }
  return out;
}

const CASE_REF = /^(\d{4}) ([A-Z]+) (\d+) para (\S+)$/;
/** "ACJA 2015 s.6(1)" reads "Section 6(1), Administration of Criminal Justice Act 2015". */
function label(ref: string, law?: Hit): string {
  const act = law ? actName(law.instrument) : '';
  const c = CASE_REF.exec(ref);
  if (c) return [act, `[${c[1]}] ${c[2]} ${c[3]}, para ${c[4]}`].filter(Boolean).join(' ');
  const at = ref.lastIndexOf(' s.');
  return at < 0 || !act ? ref : `Section ${ref.slice(at + 3)}, ${act}`;
}

const dial = (n: string): string => (n.length === 11 ? `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}` : n);
const office = (c: Contact): string =>
  [`*${c.name}*`, c.address, c.phones.map(dial).join(', '), c.email, c.website, c.hours].filter(Boolean).join('\n');

/**
 * A reply as WhatsApp shows it: citations spelled out in round brackets, each contact marker replaced by the office's
 * details from the service's own list, and bold in WhatsApp's single asterisks.
 */
export function forWhatsApp(reply: string, law: Map<string, Hit>, contacts: Map<string, Contact>): string {
  return reply
    .replace(/[ \t]*\[(contact:[a-z0-9-]+)\]/g, (_, ref: string) => {
      const c = contacts.get(ref);
      return c ? `\n${office(c)}\n` : '';
    })
    .replace(/\[([^[\]]+ (?:s\.|para \d)[^[\]]*)\]/g, (_, ref: string) => `(${label(ref, law.get(ref))})`)
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** What the service says on WhatsApp besides its answers. English only for now. */
export const SAY = {
  notice: (privacy: string): string =>
    `Legal information, not legal advice. AI can make mistakes.\n\nBy continuing, you agree to the privacy notice: ${privacy}\nLeave out names and phone numbers.\n\nReply 1 to agree and get your answer.`,
  ask: 'Thank you. Send your question.',
  textOnly: 'Send your question as text.',
  tooLong: 'That message is too long. Ask in fewer words.',
  slow: 'Too many messages. Wait a minute, then ask again.',
  spent: 'You have reached today\'s limit. Try again tomorrow.',
  full: 'This service has reached today\'s limit. Try again tomorrow.',
  refusal: 'This can\'t be answered here. For help, contact the Legal Aid Council of Nigeria or a lawyer.',
  failed: 'Something went wrong. Send your question again.',
};

/** A conversation is forgotten after two hours of silence, and the person a day after their last message. */
const TALK_MS = 2 * 60 * 60_000;
const PERSON_MS = 24 * 60 * 60_000;
/** Earlier messages sent back to the model with a new question. */
const KEPT_TURNS = 12;
const MAX_PEOPLE = 20_000;
const MAX_SEEN = 5_000;
const AGREE = /^(1|yes|i agree|agree|ok|okay)[.!]?$/i;

interface Person {
  agreed: boolean;
  /** True once they have been sent the privacy notice. */
  noticed: boolean;
  /** The question asked before agreeing, answered once they agree. */
  held: string | null;
  turns: Turn[];
  /** Names the saved conversation in place of the phone number. */
  chat: string;
  seq: number;
  last: number;
  /** One message at a time, in the order they came. */
  queue: Promise<void>;
}

export interface Talk {
  sender: Sender;
  /** Writes the reply to a conversation. `reply` is what the model wrote and `text` is what to send. Null when it cannot be answered. */
  answer(turns: Turn[], chat: string, seq: number): Promise<{ reply: string; text: string } | null>;
  /** What to tell someone who may not ask now: empty to say nothing, undefined when they may ask. */
  refuse(from: string, asking: boolean): string | undefined;
  now?: () => number;
}

/**
 * Conversations by phone number, held in memory only: a number is never logged or saved, and a restart forgets every
 * conversation and who agreed. Nothing goes to the model until the person agrees to the privacy notice.
 */
export function conversations(talk: Talk): (message: Incoming, privacy: string) => Promise<void> {
  const people = new Map<string, Person>();
  const seen = new Set<string>();
  const now = talk.now ?? Date.now;

  const say = (to: string, body: string): Promise<void> =>
    talk.sender.text(to, body).catch((err: unknown) => console.error(`whatsapp: sending failed: ${err instanceof Error ? err.message : 'unknown'}`));

  async function handle(person: Person, { from, id, text }: Incoming, privacy: string): Promise<void> {
    void talk.sender.read(id).catch(() => {});
    const busy = talk.refuse(from, false);
    if (busy !== undefined) return busy ? say(from, busy) : undefined;
    if (text === null) return say(from, SAY.textOnly);
    let question = text.trim();
    if (!question) return;
    if (!person.agreed) {
      if (!person.noticed || !AGREE.test(question)) {
        if (!parseTurns([{ role: 'user', content: question }])) return say(from, SAY.tooLong);
        if (!AGREE.test(question)) person.held = question;
        person.noticed = true;
        return say(from, SAY.notice(privacy));
      }
      person.agreed = true;
      if (person.held === null) return say(from, SAY.ask);
      question = person.held;
      person.held = null;
    }
    const turns = parseTurns([...person.turns, { role: 'user', content: question }]) ?? parseTurns([{ role: 'user', content: question }]);
    if (!turns) return say(from, SAY.tooLong);
    const spent = talk.refuse(from, true);
    if (spent !== undefined) return spent ? say(from, spent) : undefined;
    const seq = person.seq;
    person.seq += 1;
    const answer = await talk.answer(turns, person.chat, seq).catch((err: unknown) => {
      // The error name only: its message could quote the question.
      console.error(`whatsapp: answering failed: ${err instanceof Error ? err.name : 'unknown'}`);
      return undefined;
    });
    if (!answer) return say(from, answer === null ? SAY.refusal : SAY.failed);
    person.turns = [...turns, { role: 'assistant' as const, content: answer.reply }].slice(-KEPT_TURNS);
    return say(from, answer.text);
  }

  return (message, privacy) => {
    if (seen.has(message.id)) return Promise.resolve();
    seen.add(message.id);
    if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value ?? '');
    const at = now();
    if (people.size >= MAX_PEOPLE) for (const [number, p] of people) if (at - p.last > PERSON_MS) people.delete(number);
    let person = people.get(message.from);
    if (!person || at - person.last > PERSON_MS) {
      if (people.size >= MAX_PEOPLE) return Promise.resolve();
      person = { agreed: false, noticed: false, held: null, turns: [], chat: randomUUID(), seq: 0, last: at, queue: Promise.resolve() };
      people.set(message.from, person);
    } else if (at - person.last > TALK_MS) {
      person.turns = [];
      person.chat = randomUUID();
      person.seq = 0;
    }
    person.last = at;
    const mine = person;
    mine.queue = mine.queue.then(() => handle(mine, message, privacy)).catch((err: unknown) => {
      console.error(`whatsapp: a message failed: ${err instanceof Error ? err.name : 'unknown'}`);
    });
    return mine.queue;
  };
}
