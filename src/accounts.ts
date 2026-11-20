import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Recorder } from './record.ts';

/** Replies a visitor gets before the page asks them to sign in. */
export const FREE_REPLIES = 2;
/** A browser stays signed in this long. */
export const SESSION_DAYS = 90;
const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const CACHE_MS = 5 * 60_000;

export type Account = { id: string; email: string };
/** A saved chat, named by its first message. */
export type PastChat = { id: string; title: string };
export type PastReply = { seq: number; question: string; reply: string; cited: string[]; rating: 1 | -1 | null };
/** How many of an account's chats the page lists, newest first. */
export const PAST_CHATS = 30;

/** Sends a sign-in code to an address. */
export type Mailer = (to: string, code: string) => Promise<void>;

/** Sign-in with Google: where to send the person, and the email address Google vouches for when they come back. */
export interface GoogleSignIn {
  url(state: string, redirectUri: string): string;
  /** The verified email for a returned code, or null when Google gives none. */
  email(code: string, redirectUri: string): Promise<string | null>;
}

export interface Accounts {
  /** A new code for the address, replacing any before it. */
  code(email: string): Promise<string>;
  /** True once, for the right code, within its time and tries. */
  redeem(email: string, code: string): Promise<boolean>;
  /** Signs the address in, making its account on first use. Returns the session token for the cookie. */
  signIn(email: string): Promise<string>;
  who(token: string): Promise<Account | null>;
  signOut(token: string): Promise<void>;
  /** Deletes the account, its sessions and its chats. */
  remove(account: Account): Promise<void>;
  /** Complete replies a browser has had. Signing out does not start the count again. */
  answered(visitor: string): Promise<number>;
  /** Gives the account the chats its browser had before it signed in. */
  claim(account: Account, visitor: string): Promise<void>;
  /** The account's chats that have a reply, newest first, so they can be opened on another device. */
  chats(account: Account): Promise<PastChat[]>;
  /** The replies of one of the account's chats, in order. None when the chat is not theirs. */
  chat(account: Account, id: string): Promise<PastReply[]>;
}

/** A reply the page showed: finished, or stopped part way with some text. */
const SHOWN = "outcome in ('done', 'stopped') and reply <> ''";
const refs = (json: string): string[] => {
  const parsed: unknown = JSON.parse(json);
  return Array.isArray(parsed) ? parsed.filter((ref): ref is string => typeof ref === 'string') : [];
};

const hash = (text: string): string => createHash('sha256').update(text).digest('hex');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The address in the one form it is kept in, or null when it is not an email address. */
export const emailOf = (value: unknown): string | null => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && EMAIL.test(email) ? email : null;
};

/** Accounts in the chats database. */
export function dbAccounts(recorder: Recorder): Accounts {
  const { db } = recorder;
  // A session is read from the database once in a while, not on every message.
  const known = new Map<string, { account: Account; until: number }>();
  const claimed = new Set<string>();
  return {
    async code(email) {
      await recorder.ready();
      const code = String(randomInt(1_000_000)).padStart(6, '0');
      await db.query(
        `insert into login_codes (email, code_hash, expires_at) values ($1, $2, now() + make_interval(mins => ${CODE_MINUTES}))
         on conflict (email) do update set code_hash = excluded.code_hash, attempts = 0, expires_at = excluded.expires_at`,
        [email, hash(`${email} ${code}`)],
      );
      return code;
    },
    async redeem(email, code) {
      await recorder.ready();
      const [row] = await db.query<{ code_hash: string }>(
        `update login_codes set attempts = attempts + 1 where email = $1 and expires_at > now() and attempts < ${CODE_TRIES} returning code_hash`,
        [email],
      );
      if (!row || !timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hash(`${email} ${code}`)))) return false;
      await db.query('delete from login_codes where email = $1', [email]);
      return true;
    },
    async signIn(email) {
      await recorder.ready();
      const [user] = await db.query<{ id: string }>(
        'insert into users (email) values ($1) on conflict (email) do update set email = excluded.email returning cast(id as text) as id',
        [email],
      );
      if (!user) throw new Error('no account');
      const token = randomBytes(32).toString('base64url');
      await db.query(`insert into sessions (token_hash, user_id, expires_at) values ($1, cast($2 as uuid), now() + make_interval(days => ${SESSION_DAYS}))`, [
        hash(token),
        user.id,
      ]);
      return token;
    },
    async who(token) {
      const key = hash(token);
      const held = known.get(key);
      if (held && held.until > Date.now()) return held.account;
      known.delete(key);
      await recorder.ready();
      const [account] = await db.query<Account>(
        `select cast(u.id as text) as id, u.email from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()`,
        [key],
      );
      if (!account) return null;
      if (known.size > 10_000) known.clear();
      known.set(key, { account, until: Date.now() + CACHE_MS });
      return account;
    },
    async signOut(token) {
      known.delete(hash(token));
      await recorder.ready();
      await db.query('delete from sessions where token_hash = $1', [hash(token)]);
    },
    async remove(account) {
      for (const [key, held] of known) if (held.account.id === account.id) known.delete(key);
      await recorder.ready();
      await db.query('delete from users where id = cast($1 as uuid)', [account.id]);
    },
    async answered(visitor) {
      await recorder.ready();
      const [row] = await db.query<{ n: number }>(
        `select cast(count(*) as int) as n from chat_replies where visitor = cast($1 as uuid) and outcome = 'done'`,
        [visitor],
      );
      return row?.n ?? 0;
    },
    async claim(account, visitor) {
      const key = `${account.id} ${visitor}`;
      if (claimed.has(key)) return;
      await recorder.ready();
      await db.query('update chat_replies set user_id = cast($1 as uuid) where visitor = cast($2 as uuid) and user_id is null', [account.id, visitor]);
      if (claimed.size > 10_000) claimed.clear();
      claimed.add(key);
    },
    async chats(account) {
      await recorder.ready();
      return db.query<PastChat>(
        `select cast(chat_id as text) as id, left((array_agg(question order by seq))[1], 80) as title
         from chat_replies where user_id = cast($1 as uuid) and ${SHOWN} group by chat_id order by max(created_at) desc limit ${PAST_CHATS}`,
        [account.id],
      );
    },
    async chat(account, id) {
      await recorder.ready();
      const rows = await db.query<{ seq: number; question: string; reply: string; cited: string; rating: number | null }>(
        `select seq, question, reply, cast(cited as text) as cited, rating
         from chat_replies where user_id = cast($1 as uuid) and chat_id = cast($2 as uuid) and ${SHOWN} order by seq`,
        [account.id, id],
      );
      return rows.map((r) => ({ seq: r.seq, question: r.question, reply: r.reply, cited: refs(r.cited), rating: r.rating === 1 || r.rating === -1 ? r.rating : null }));
    },
  };
}

const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/**
 * Google's sign-in by redirect. The person is sent to Google and comes back with a code, which this server trades
 * with Google for an ID token. The token comes straight from Google over TLS, so its claims are read as they are.
 */
export function googleSignIn(clientId: string, clientSecret: string): GoogleSignIn {
  return {
    url: (state, redirectUri) =>
      `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email',
        state,
        prompt: 'select_account',
      })}`,
    async email(code, redirectUri) {
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      const body: unknown = await res.json();
      const token = typeof body === 'object' && body !== null && 'id_token' in body ? body.id_token : null;
      const payload = typeof token === 'string' ? token.split('.')[1] : undefined;
      if (!payload) return null;
      const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (typeof claims !== 'object' || claims === null) return null;
      const c = claims as Record<string, unknown>;
      const fresh = typeof c.exp === 'number' && c.exp * 1000 > Date.now();
      if (c.aud !== clientId || !GOOGLE_ISSUERS.includes(String(c.iss)) || !fresh || c.email_verified !== true) return null;
      return emailOf(c.email);
    },
  };
}
