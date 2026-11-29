import { STRINGS } from './strings.js';

const $ = (id) => document.getElementById(id);
const form = $('form'), input = $('q'), send = $('send'), log = $('log'), thread = $('thread');
const reset = $('reset'), past = $('past'), status = $('status'), notice = $('notice');
const hello = $('hello'), langs = $('langs'), title = document.querySelector('h1');
const signin = $('signin'), viaGoogle = $('signin-google'), emailForm = $('signin-email'), codeForm = $('signin-code');
const emailBox = $('email'), codeBox = $('code'), otherEmail = $('signin-other'), signinError = $('signin-error');
const sheet = $('sheet'), sheetTitle = $('sheet-title'), sheetAct = $('sheet-act'), sheetBody = $('sheet-body');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const fine = matchMedia('(pointer: fine)');

// The server takes 40 turns: the last 19 exchanges and the new message.
const KEEP = 19, MAX_USER = 2000, MAX_SEARCH = 300, MAX_REPLY = 8000, CLIP = 700;
const SAVED = 'chat-2', AGREED = 'ai-consent-2', LANG = 'lang-1', VISITOR = 'visitor-1', SESSION = 'session-1', ENGAGED = 'engaged-1';
const GATE = 'gate-1', PENDING = 'pending-1', SENT_TO = 'code-email-1', WAY = 'signin-way-1';
const ACTS = {
  'ACJA 2015': 'Administration of Criminal Justice Act 2015',
  'CFRN 1999': 'Constitution of the Federal Republic of Nigeria 1999',
};
const ICONS = {
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  retry: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  up: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  down: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>',
  web: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z"/>',
};

let ai = false;
// Whether the server keeps chats and page events: unknown until it says.
let kept = null;
// The page's words, in the language the person picked. Search works only in English.
let t = STRINGS.en;
let lang = 'en';
let busy = null;
let exchanges = [];
// The ways to sign in that the server offers, the email signed in, and whether the next message needs an account.
let ways = [];
let me = null;
let gate = false;
const nodes = new WeakMap();

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (cls, text, onClick) => {
  const node = el('button', cls, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
};
const icon = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name];
  return svg;
};
const name = (node, text) => {
  node.setAttribute('aria-label', text);
  node.title = text;
};
const iconButton = (kind, text, onClick) => {
  const node = button('icon', undefined, onClick);
  name(node, text);
  node.append(icon(kind));
  return node;
};
const remember = (area, key, value) => {
  try {
    if (value === null) area.removeItem(key);
    else area.setItem(key, value);
  } catch {}
};
const recall = (area, key) => {
  try {
    return area.getItem(key);
  } catch {
    return null;
  }
};
const uuid = () => {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
// Random ids, never tied to a name: one per browser, one per tab, and one per conversation.
const returning = Boolean(recall(localStorage, VISITOR));
const visitor = recall(localStorage, VISITOR) ?? uuid();
remember(localStorage, VISITOR, visitor);
const session = recall(sessionStorage, SESSION) ?? uuid();
remember(sessionStorage, SESSION, session);
let chatId = uuid();

// Page events wait in a queue and go in small batches, and only once the server says it keeps them.
// A batch that fails to arrive goes back in the queue and is tried again later. A batch the server refuses is dropped.
let outbox = [];
let flushing = 0;
let retryAt = 0;
function flush() {
  clearTimeout(flushing);
  flushing = 0;
  if (kept !== true) return;
  while (outbox.length) {
    const events = outbox.splice(0, 25);
    fetch('/api/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visitor, session, lang, events }),
      keepalive: true,
    })
      .then((res) => {
        if (res.status === 429 || res.status >= 500) throw new Error('later');
      })
      .catch(() => {
        outbox = [...events, ...outbox].slice(0, 200);
        retryAt = Date.now() + 30000;
        flushing ||= setTimeout(flush, 30000);
      });
  }
}
function track(name, props = {}, chat = null) {
  if (kept === false) return;
  outbox.push(chat ? { name, props, chat } : { name, props });
  if (outbox.length >= 20 && Date.now() >= retryAt) flush();
  else flushing ||= setTimeout(flush, 4000);
}
// Seconds the page was on screen in this tab, kept across reloads.
let engaged = Number(recall(sessionStorage, ENGAGED)) || 0;
let shownAt = document.visibilityState === 'visible' ? performance.now() : null;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    shownAt = performance.now();
    return;
  }
  if (shownAt !== null) engaged += (performance.now() - shownAt) / 1000;
  shownAt = null;
  remember(sessionStorage, ENGAGED, String(Math.round(engaged)));
  track('leave', { seconds: Math.round(engaged), exchanges: exchanges.length });
  flush();
});
addEventListener('pagehide', flush);
const widthBand = (w) => (w < 360 ? 'Under 360' : w < 480 ? '360 to 479' : w < 768 ? '480 to 767' : w < 1024 ? '768 to 1023' : w < 1440 ? '1024 to 1439' : '1440 or more');
function viewed() {
  const query = new URLSearchParams(location.search);
  const props = {
    ai,
    returning,
    width: widthBand(innerWidth),
    touch: matchMedia('(pointer: coarse)').matches,
    standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  };
  try {
    const from = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
    if (from && from !== location.hostname) props.ref = from;
  } catch {}
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
    const value = query.get(key);
    if (value) props[key] = value.slice(0, 100);
  }
  track('view', props);
}

const motion = () => (calm.matches ? 'auto' : 'smooth');
// The status region speaks only when its text changes, so it is emptied first and refilled a moment later.
let saying = 0;
const say = (text) => {
  clearTimeout(saying);
  status.textContent = '';
  if (text) saying = setTimeout(() => (status.textContent = text), 100);
};
const http = (url) => typeof url === 'string' && /^https?:\/\//.test(url);
const outside = (link) => {
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
};

// "ACJA 2015 s.8(2)" reads as "Section 8(2), Administration of Criminal Justice Act 2015".
// A judgment passage, "2014 NGSC 15 para 37", reads "[2014] NGSC 15, para 37" after the case name.
// A schedule, "NTA 2025 Fourth Schedule", reads "Fourth Schedule, Nigeria Tax Act 2025"; one kept in parts is
// "CFRN 1999 Third Schedule Part I F".
const CASE_REF = /^(\d{4}) ([A-Z]+) (\d+) para (\S+)$/;
const section = (ref) => {
  const c = CASE_REF.exec(ref);
  if (c) return `[${c[1]}] ${c[2]} ${c[3]}, para ${c[4]}`;
  const at = ref.lastIndexOf(' s.');
  return at < 0 ? / ([A-Z][a-z]+ Schedule(?: Part [IVX]+)?(?: [A-Z]{1,2})?)$/.exec(ref)?.[1] ?? ref : `Section ${ref.slice(at + 3)}`;
};
const actName = (title) => title.replace(/,\s*(\d{4})$/, ' $1');
const actOf = (ref, law) => (law ? actName(law.instrument) : ACTS[ref.slice(0, ref.lastIndexOf(' s.'))] ?? '');
const label = (ref, law) =>
  CASE_REF.test(ref) ? [actOf(ref, law), section(ref)].filter(Boolean).join(' ') : [section(ref), actOf(ref, law)].filter(Boolean).join(', ');
const dial = (n) => (n.length === 11 ? `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}` : n);
const host = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};
const CONTACT = /\[(contact:[a-z0-9-]+)\]/g;
const CITE = /\[([^[\]]+ (?:s\.|para \d|[A-Z][a-z]+ Schedule)[^[\]]*)\]/g;

// The provision behind a citation, in a sheet over the conversation.
let opener = null;
const chipsIn = (ex) => [...(nodes.get(ex)?.body.querySelectorAll('.cite') ?? [])];
function openLaw(ref, ex, from) {
  const law = ex.law[ref];
  if (!law) return;
  track('cite', { ref, seq: ex.seq ?? 0 }, ex.chat);
  opener = { from, ex, at: chipsIn(ex).indexOf(from) };
  sheetTitle.lang = 'en';
  sheetTitle.textContent = section(ref);
  sheetAct.textContent = actName(law.instrument);
  const body = [];
  if (law.heading) body.push(el('p', 'note', law.heading));
  body.push(el('p', 'text', law.content));
  for (const node of body) node.lang = 'en';
  if (law.unchecked) body.push(el('p', 'caveat', t.unchecked));
  if (http(law.sourceUrl)) {
    const acts = el('div', 'acts');
    const link = outside(el('a', 'link', t.source));
    link.href = law.sourceUrl;
    link.addEventListener('click', () => track('source', { ref }, ex.chat));
    acts.append(link);
    body.push(acts);
  }
  sheetBody.replaceChildren(...body);
  sheet.showModal();
  sheetBody.scrollTop = 0;
}
$('sheet-close').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', (event) => {
  if (event.target === sheet) sheet.close();
});
// The chip may have been redrawn while the sheet was open, so the same chip in the reply takes focus back.
sheet.addEventListener('close', () => {
  const back = opener?.from.isConnected ? opener.from : opener && chipsIn(opener.ex)[opener.at];
  back?.focus({ preventScroll: true });
  opener = null;
});
sheetAct.lang = 'en';

// A span, not a button, so a long name wraps with the sentence instead of breaking out as a block.
function chip(ref, ex) {
  const node = el('span', 'cite', label(ref, ex.law[ref]));
  node.setAttribute('role', 'button');
  node.setAttribute('aria-haspopup', 'dialog');
  node.tabIndex = 0;
  node.lang = 'en';
  node.translate = false;
  node.addEventListener('click', () => openLaw(ref, ex, node));
  node.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openLaw(ref, ex, node);
  });
  return node;
}

function contactCard(c, id, ex) {
  const box = el('div', 'contact');
  const english = (cls, text) => Object.assign(el('p', cls, text), { lang: 'en' });
  box.append(english('name', c.name));
  if (c.address) box.append(english('', c.address));
  if (c.hours) box.append(english('', c.hours));
  const ways = el('div', 'ways');
  const way = (href, name, text, aria) => {
    const link = el('a', 'way');
    link.href = href;
    if (aria) link.setAttribute('aria-label', aria);
    if (http(href)) outside(link);
    link.addEventListener('click', () => track('contact', { id, way: name, seq: ex.seq ?? 0 }, ex.chat));
    link.append(icon(name), text);
    ways.append(link);
  };
  for (const n of c.phones) way(`tel:${n}`, 'phone', dial(n), t.call.replace('{number}', dial(n)));
  if (c.email) way(`mailto:${c.email}`, 'mail', c.email);
  if (http(c.website)) way(c.website, 'web', host(c.website));
  if (ways.children.length) box.append(ways);
  return box;
}

// Text with **bold** and [REF] citations. An unclosed ** while streaming bolds to the end, as it will once closed.
function inline(parent, text, ex) {
  text.split('**').forEach((part, i) => {
    if (!part) return;
    const into = i % 2 ? parent.appendChild(el('strong')) : parent;
    let at = 0;
    for (const m of part.matchAll(CITE)) {
      if (m.index > at) into.append(part.slice(at, m.index));
      into.append(chip(m[1], ex));
      at = m.index + m[0].length;
    }
    if (at < part.length) into.append(part.slice(at));
  });
}

// The small Markdown the model is asked to write: paragraphs, lists, bold, citations and contact markers.
function render(container, raw, ex) {
  const out = [];
  let list = null;
  for (const line of raw.split('\n')) {
    const cards = [...line.matchAll(CONTACT)].flatMap((m) => (ex.contacts[m[1]] ? [contactCard(ex.contacts[m[1]], m[1].slice(8), ex)] : []));
    const text = line.replace(CONTACT, '').replace(/^#{1,6}\s+/, '').trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(text);
    const numbered = /^(\d+)[.)]\s+(.*)$/.exec(text);
    if (bullet || numbered) {
      const kind = bullet ? 'UL' : 'OL';
      if (list?.tagName !== kind) {
        list = el(kind.toLowerCase());
        if (numbered && numbered[1] !== '1') list.start = Number(numbered[1]);
        out.push(list);
      }
      const item = el('li');
      inline(item, bullet ? bullet[1] : numbered[2], ex);
      list.append(item);
    } else if (text) {
      list = null;
      const p = el('p');
      inline(p, text, ex);
      out.push(p);
    } else if (!cards.length) {
      list = null;
    }
    if (cards.length) {
      list = null;
      out.push(...cards);
    }
  }
  container.replaceChildren(...out);
}

// What Copy puts on the clipboard: citations as names, contacts as their numbers.
function plain(ex) {
  return ex.reply
    .replace(CONTACT, (_, ref) => {
      const c = ex.contacts[ref];
      return c ? [c.name, ...c.phones.map(dial), c.email, c.website].filter(Boolean).join(', ') : '';
    })
    .replace(CITE, (_, ref) => `(${label(ref, ex.law[ref])})`)
    .replaceAll('**', '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Search replies, used when the server has no model.
function provision(hit) {
  const item = el('article', 'prov');
  const ref = el('h3', '', section(hit.ref));
  ref.translate = false;
  item.append(ref);
  if (hit.heading) item.append(el('p', 'note', hit.heading));
  item.append(el('p', 'act', actName(hit.instrument)));
  const long = hit.content.length > CLIP * 1.25;
  const cut = hit.content.lastIndexOf('\n', CLIP);
  const short = long ? `${hit.content.slice(0, cut > 200 ? cut : CLIP)} …` : hit.content;
  const text = el('p', 'text', short);
  const acts = el('div', 'acts');
  if (long) {
    const more = button('link', 'Show Full Text', () => {
      const open = more.getAttribute('aria-expanded') === 'true';
      text.textContent = open ? short : hit.content;
      more.textContent = open ? 'Show Full Text' : 'Show Less';
      more.setAttribute('aria-expanded', String(!open));
    });
    more.setAttribute('aria-expanded', 'false');
    acts.append(more);
  }
  if (http(hit.sourceUrl)) {
    const link = outside(el('a', 'link', t.source));
    link.href = hit.sourceUrl;
    acts.append(link);
  }
  item.append(text);
  if (hit.unchecked) item.append(el('p', 'caveat', t.unchecked));
  if (acts.children.length) item.append(acts);
  return item;
}

function points(items) {
  const list = el('ul');
  list.append(...items.map((item) => el('li', '', item)));
  return list;
}

function found(slot, { guide, suggestions, hits }, q) {
  if (guide) {
    const out = [];
    if (guide.title.toLowerCase() !== q.toLowerCase()) out.push(el('p', 'lead', guide.title));
    out.push(el('p', 'answer', guide.answer));
    if (guide.conditions.length) out.push(el('h3', 'part', 'Conditions and Exceptions'), points(guide.conditions));
    if (guide.steps.length) out.push(el('h3', 'part', 'What to Do Now'), points(guide.steps));
    out.push(el('h3', 'part', 'The Law'), ...guide.law.map(provision));
    return slot.replaceChildren(...out);
  }
  if (suggestions.length) {
    const list = el('ul', 'choices');
    list.append(...suggestions.map((title) => {
      const item = el('li');
      item.append(button('link', title, () => start(title)));
      return item;
    }));
    return slot.replaceChildren(el('p', '', 'Which of these is your question?'), list, el('h3', 'part', 'Closest Provisions'), ...hits.map(provision));
  }
  if (!hits.length) return slot.replaceChildren(el('p', '', 'Nothing here matches. Try the plain words for what happened, such as arrest, bail or statement.'));
  slot.replaceChildren(el('p', '', 'There is no written answer for this yet. These provisions are the closest.'), ...hits.map(provision));
}

const FINAL = ['refusal', 'too_large', 'daily_limit', 'address_limit'];

// Each exchange is the person's message and the reply, drawn from its state.
function view(ex) {
  const you = el('li', 'you');
  you.append(el('p', 'bubble', ex.q));
  const bot = el('li', 'bot');
  const body = el('div', 'reply');
  body.tabIndex = -1;
  const row = el('div', 'tools');
  bot.append(body, row);
  nodes.set(ex, { you, bot, body, row });
  return [you, bot];
}

function paint(ex) {
  const parts = nodes.get(ex);
  if (!parts) return;
  const { body } = parts;
  if (ex.search) found(body, ex.search, ex.q);
  else if (ex.reply || ex.error) {
    if (ex.reply) redraw(ex);
    else body.replaceChildren();
    if (ex.error) {
      const lead = el('p', 'lead', t.failed[ex.error] ?? t.failed.failed);
      if (ex.error === 'too_large') lead.append(button('link', t.newChat, clear));
      body.append(lead);
    }
  } else {
    const dots = el('div', 'thinking');
    dots.setAttribute('aria-hidden', 'true');
    dots.append(el('span'), el('span'), el('span'));
    body.replaceChildren(dots);
  }
  tools(ex);
}

// Redraws a reply, keeping focus on the citation that had it.
function redraw(ex) {
  const at = chipsIn(ex).indexOf(document.activeElement);
  render(nodes.get(ex).body, ex.reply, ex);
  if (at >= 0) chipsIn(ex)[at]?.focus({ preventScroll: true });
}

// Streamed text is drawn at most once a frame.
let frame = 0;
const queued = new Set();
const later = (ex) => {
  queued.add(ex);
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    for (const each of queued) if (nodes.has(each)) redraw(each);
    queued.clear();
  });
};

function tools(ex) {
  const { row, body } = nodes.get(ex);
  const had = row.contains(document.activeElement);
  const out = [];
  if (ex.reply && busy?.ex !== ex) {
    const copy = iconButton('copy', t.copy, async () => {
      try {
        await navigator.clipboard.writeText(plain(ex));
        track('copy', { seq: ex.seq ?? 0 }, ex.chat);
        copy.replaceChildren(icon('check'));
        say(t.copied);
        setTimeout(() => copy.replaceChildren(icon('copy')), 1500);
      } catch {
        say(t.copyFailed);
      }
    });
    out.push(copy);
    if (kept && ex.chat && !ex.error && !ex.search) out.push(thumb(ex, 1), thumb(ex, -1));
  }
  const last = ex === exchanges[exchanges.length - 1];
  const retryable = ex.error ? !FINAL.includes(ex.error) : Boolean(ex.reply || ex.search);
  // A retry is a new reply, so it waits for sign-in like the next message does.
  if (last && !busy && retryable && signin.hidden) {
    out.push(iconButton('retry', t.retry, () => {
      track('retry', { seq: ex.seq ?? 0 }, ex.chat);
      run(ex);
    }));
  }
  row.replaceChildren(...out);
  row.hidden = !out.length;
  if (had && !row.contains(document.activeElement)) body.focus({ preventScroll: true });
}
// A thumbs up or down on a reply. Pressing the same one again takes it back.
function thumb(ex, value) {
  const node = iconButton(value > 0 ? 'up' : 'down', value > 0 ? t.good : t.bad, async () => {
    const before = ex.rating ?? null;
    const rating = before === value ? null : value;
    ex.rating = rating;
    retools();
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat: ex.chat, seq: ex.seq, rating, visitor }),
      });
      if (!res.ok) throw new Error('failed');
      save();
    } catch {
      ex.rating = before;
      retools();
    }
  });
  node.setAttribute('aria-pressed', String(ex.rating === value));
  return node;
}
const retools = () => exchanges.forEach((ex) => nodes.has(ex) && tools(ex));

function save() {
  const done = exchanges
    .filter((ex) => (ex.reply || ex.search) && !ex.error)
    .map(({ q, reply, law, contacts, search, chat, seq, rating }) => ({ q, reply, law, contacts, search, chat, seq, rating }));
  remember(sessionStorage, SAVED, done.length ? JSON.stringify({ chat: chatId, exchanges: done }) : null);
}

// The message scrolls to the top with room beneath for the reply to grow into.
function pin(ex) {
  const { you, bot } = nodes.get(ex);
  for (const other of log.querySelectorAll('.bot')) other.style.minHeight = '';
  bot.style.minHeight = `${Math.max(0, thread.clientHeight - you.offsetHeight - 76)}px`;
  you.scrollIntoView({ block: 'start', behavior: motion() });
}

const ready = () => {
  send.disabled = !busy && !input.value.trim();
};
function setBusy() {
  const on = Boolean(busy);
  send.classList.toggle('busy', on);
  name(send, on ? t.stop : t.send);
  past.disabled = on;
  ready();
  retools();
}
function empty() {
  const none = !exchanges.length;
  document.body.classList.toggle('empty', none);
  reset.hidden = none;
  if (ai) input.placeholder = none ? t.describe : t.reply;
}
const fit = () => {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 192)}px`;
  ready();
};

function take(ex) {
  const parts = nodes.get(ex);
  parts?.you.remove();
  parts?.bot.remove();
  exchanges = exchanges.filter((each) => each !== ex);
}

// A message stopped before any reply is taken back, so it can be edited and sent again.
function drop(ex) {
  take(ex);
  input.value = ex.q;
  fit();
  empty();
  retools();
  input.focus();
}

function start(q) {
  if (busy) return;
  // Each message has its place in the chat. A retry keeps it, so the saved reply is replaced, not added.
  const seq = exchanges.reduce((most, e) => Math.max(most, e.seq ?? -1), -1) + 1;
  const ex = { q, reply: '', law: {}, contacts: {}, chat: chatId, seq };
  exchanges.push(ex);
  log.append(...view(ex));
  empty();
  pin(ex);
  if (!fine.matches) input.blur();
  run(ex);
}

async function run(ex) {
  if (busy) return;
  const controller = new AbortController();
  busy = { controller, ex };
  Object.assign(ex, { reply: '', error: '', law: {}, contacts: {}, search: undefined, rating: null });
  paint(ex);
  setBusy();
  say(t.writing);
  let off = false, turned = false;
  try {
    if (ai) {
      remember(localStorage, AGREED, 'yes');
      showNotice();
      await chat(ex, controller.signal);
    } else {
      await search(ex, controller.signal);
    }
    say(t.ready);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'failed';
    if (controller.signal.aborted) say(t.stopped);
    else if (reason === 'ai_off') off = true;
    else if (reason === 'signin_required') turned = true;
    else {
      ex.error = Object.hasOwn(t.failed, reason) ? reason : 'failed';
      // A refused reply is withdrawn, not left half written.
      if (ex.error === 'refusal') ex.reply = '';
      track('error', { kind: ex.error }, ex.chat);
      say(t.failed[ex.error]);
    }
  } finally {
    busy = null;
  }
  setBusy();
  if (!exchanges.includes(ex)) return;
  if (off) {
    useSearch();
    return run(ex);
  }
  // A message turned away for sign-in waits, and is sent once the person has signed in.
  if (turned) {
    take(ex);
    save();
    empty();
    remember(sessionStorage, PENDING, ex.q);
    say(t.signIn);
    return wall(true);
  }
  if (controller.signal.aborted && !ex.reply.trim()) return drop(ex);
  paint(ex);
  save();
  if (gate) wall();
}

// The sign-in panel stands in for the message box when the next message needs an account.
let asked = false;
function wall(on = gate) {
  gate = on;
  remember(sessionStorage, GATE, on ? 'yes' : null);
  const up = ai && on && !me && ways.length > 0;
  form.hidden = up;
  signin.hidden = !up;
  const last = exchanges[exchanges.length - 1];
  if (last && !busy) paint(last);
  if (!up) return;
  const sentTo = recall(sessionStorage, SENT_TO);
  viaGoogle.hidden = Boolean(sentTo) || !ways.includes('google');
  emailForm.hidden = Boolean(sentTo) || !ways.includes('email');
  codeForm.hidden = otherEmail.hidden = !sentTo;
  if (!asked) track('signin_asked');
  asked = true;
}

function signedIn(email, way) {
  me = email;
  past.hidden = false;
  if (way) track('signin', { way });
  for (const key of [SENT_TO, WAY]) remember(sessionStorage, key, null);
  wall(false);
  showNotice();
  const q = recall(sessionStorage, PENDING);
  remember(sessionStorage, PENDING, null);
  if (q) start(q);
  else if (fine.matches) input.focus();
}

async function signOut() {
  await fetch('/api/signout', { method: 'POST' }).catch(() => {});
  me = null;
  past.hidden = true;
  showNotice();
}

// One step of signing in by email. Says why when it fails.
async function step(button, url, body) {
  signinError.hidden = true;
  button.disabled = true;
  let reason = 'failed';
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (res.ok) return out;
    if (typeof out.error === 'string' && Object.hasOwn(t.failed, out.error)) reason = out.error;
  } catch {
    // The network failed. The general message says so.
  } finally {
    button.disabled = false;
  }
  signinError.textContent = t.failed[reason];
  signinError.hidden = false;
  return null;
}
viaGoogle.addEventListener('click', () => remember(sessionStorage, WAY, 'google'));
emailForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = emailBox.value.trim();
  if (!(await step($('send-code'), '/api/signin/email', { email }))) return;
  remember(sessionStorage, SENT_TO, email);
  codeBox.value = '';
  wall();
  codeBox.focus();
});
codeForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const out = await step($('enter'), '/api/signin/code', { email: recall(sessionStorage, SENT_TO), code: codeBox.value.trim() });
  if (out) signedIn(out.email, 'email');
});
otherEmail.addEventListener('click', () => {
  remember(sessionStorage, SENT_TO, null);
  signinError.hidden = true;
  wall();
  emailBox.focus();
});

const turns = (ex) => {
  const before = exchanges.slice(0, exchanges.indexOf(ex)).filter((e) => e.reply.trim() && !e.search && !e.error).slice(-KEEP);
  return [
    ...before.flatMap((e) => [{ role: 'user', content: e.q }, { role: 'assistant', content: e.reply.slice(0, MAX_REPLY) }]),
    { role: 'user', content: ex.q },
  ];
};

async function chat(ex, signal) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ consent: true, chat: ex.chat, seq: ex.seq, visitor, lang, messages: turns(ex) }),
    signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body.error === 'string' ? body.error : 'failed');
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '', finished = false;
  const handle = (event) => {
    if (event.type === 'law') ex.law[event.provision.ref] = event.provision;
    else if (event.type === 'contact') ex.contacts[event.ref] = event.contact;
    else if (event.type === 'text') {
      ex.reply += event.text;
      later(ex);
    } else if (event.type === 'done') {
      finished = true;
      // The reply just written was the last one before sign-in.
      if (event.signIn) gate = true;
    }
    else if (event.type === 'error') throw new Error(event.error === 'refusal' ? 'refusal' : 'failed');
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) if (line) handle(JSON.parse(line));
  }
  if (!finished || !ex.reply.trim()) throw new Error('failed');
}

async function search(ex, signal) {
  const res = await fetch('/api/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ q: ex.q.slice(0, MAX_SEARCH), visitor, session }),
    signal,
  });
  if (!res.ok) throw new Error(res.status === 429 ? 'too_many_requests' : 'failed');
  ex.search = await res.json();
}

function clear() {
  busy?.controller.abort();
  if (exchanges.length) track('new_chat', { exchanges: exchanges.length }, chatId);
  chatId = uuid();
  exchanges = [];
  log.replaceChildren();
  remember(sessionStorage, SAVED, null);
  say('');
  empty();
  input.focus();
}

// A chat saved to the account takes the place of the one on the page, and the next message carries it on.
async function openChat(id) {
  const res = await fetch(`/api/chats/${id}`);
  if (!res.ok) throw new Error('failed');
  const { exchanges: rows } = await res.json();
  chatId = id;
  exchanges = rows.map((ex) => ({ ...ex, chat: id }));
  log.replaceChildren();
  for (const ex of exchanges) log.append(...view(ex));
  exchanges.forEach(paint);
  save();
  empty();
  thread.scrollTop = thread.scrollHeight;
}

// The chats saved to the account, in the sheet, newest first.
async function openPast() {
  if (busy) return;
  opener = { from: past };
  sheetTitle.lang = lang;
  sheetTitle.textContent = t.pastChats;
  sheetAct.textContent = '';
  const fail = () => sheetBody.replaceChildren(el('p', 'text', t.failed.failed));
  try {
    const res = await fetch('/api/chats');
    if (!res.ok) throw new Error('failed');
    const { chats } = await res.json();
    const list = el('ul', 'past');
    for (const each of chats) {
      const item = el('li');
      item.append(button('', each.title, () => {
        openChat(each.id).then(() => {
          opener = null;
          sheet.close();
          if (fine.matches) input.focus();
        }, fail);
      }));
      list.append(item);
    }
    sheetBody.replaceChildren(chats.length ? list : el('p', 'text', t.noChats));
  } catch {
    fail();
  }
  sheet.showModal();
  sheetBody.scrollTop = 0;
}
past.addEventListener('click', openPast);

// The person's saved pick, else their device's language, else English.
function chosen() {
  const saved = recall(localStorage, LANG);
  if (saved && Object.hasOwn(STRINGS, saved)) return saved;
  for (const tag of navigator.languages ?? []) {
    const code = tag.split('-')[0].toLowerCase();
    if (Object.hasOwn(STRINGS, code)) return code;
  }
  return 'en';
}

// The notice under the message box. Before the first message it asks for agreement to the privacy page,
// which says who writes the replies and what is kept. After that it only links to it.
function showNotice() {
  const page = (words) => Object.assign(document.createElement('a'), { className: 'link', href: '/privacy', target: '_blank', rel: 'noopener', textContent: words });
  if (ai && recall(localStorage, AGREED) !== 'yes') {
    const [before, after] = t.noticeFirst.split('{privacy}');
    notice.replaceChildren(before, page(t.privacyNotice), after);
  } else if (ai || kept) {
    notice.replaceChildren(`${ai ? t.noticeAi : 'Legal information, not legal advice.'} `, page(ai ? t.privacy : STRINGS.en.privacy));
  } else {
    notice.textContent = 'Legal information, not legal advice.';
  }
  if (me) notice.append(' ', button('link', t.signOut, signOut));
}

function speak(code) {
  t = STRINGS[code];
  lang = code;
  document.documentElement.lang = code;
  document.title = t.title;
  title.textContent = t.title;
  hello.textContent = t.hello;
  $('q-label').textContent = t.message;
  name(reset, t.newChat);
  name(past, t.pastChats);
  name($('sheet-close'), t.close);
  log.setAttribute('aria-label', t.conversation);
  langs.setAttribute('aria-label', t.language);
  $('signin-title').textContent = t.signIn;
  $('google-label').textContent = t.withGoogle;
  $('email-label').textContent = emailBox.placeholder = t.email;
  $('send-code').textContent = t.sendCode;
  $('code-label').textContent = codeBox.placeholder = t.code;
  $('enter').textContent = t.enter;
  otherEmail.textContent = t.otherEmail;
  signinError.hidden = true;
  for (const each of langs.querySelectorAll('button')) each.setAttribute('aria-pressed', String(each.value === code));
  if (ai) showNotice();
  empty();
  setBusy();
  exchanges.forEach(paint);
}
langs.append(...Object.entries(STRINGS).map(([code, words]) => {
  const pick = button('', words.name, () => {
    if (code !== lang) track('language', { from: lang, to: code });
    remember(localStorage, LANG, code);
    speak(code);
  });
  pick.lang = code;
  pick.value = code;
  return pick;
}));

function useSearch() {
  ai = false;
  wall();
  langs.hidden = true;
  speak('en');
  input.maxLength = MAX_SEARCH;
  input.placeholder = 'Ask about arrest or bail…';
  showNotice();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy) {
    track('stop', { seq: busy.ex.seq ?? 0 }, busy.ex.chat);
    return busy.controller.abort();
  }
  const q = input.value.trim();
  if (!q) return input.focus();
  input.value = '';
  fit();
  start(q);
});
input.addEventListener('input', fit);
input.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !fine.matches) return;
  event.preventDefault();
  if (!busy) form.requestSubmit();
});
const keys = () => {
  input.enterKeyHint = fine.matches ? 'send' : 'enter';
};
fine.addEventListener('change', keys);
keys();
reset.addEventListener('click', clear);

// A chat from earlier in this tab comes back after a reload.
try {
  const saved = JSON.parse(recall(sessionStorage, SAVED) ?? '{}');
  if (saved && typeof saved.chat === 'string' && Array.isArray(saved.exchanges)) {
    chatId = saved.chat;
    exchanges = saved.exchanges
      .filter((ex) => ex && typeof ex.q === 'string' && typeof ex.reply === 'string')
      .map((ex, i) => ({ ...ex, law: ex.law ?? {}, contacts: ex.contacts ?? {}, chat: ex.chat ?? chatId, seq: ex.seq ?? i }));
    for (const ex of exchanges) log.append(...view(ex));
    exchanges.forEach(paint);
    empty();
    thread.scrollTop = thread.scrollHeight;
  }
} catch {
  remember(sessionStorage, SAVED, null);
}
speak(chosen());

// With a model key on the server the page chats. Without it, or if this fails, it searches.
fetch('/api/config')
  .then((res) => (res.ok ? res.json() : { ai: false }))
  .then((config) => {
    kept = config.kept === true;
    if (!kept) outbox = [];
    if (config.ai) {
      ai = true;
      input.maxLength = MAX_USER;
      langs.hidden = false;
      speak(chosen());
      ways = Array.isArray(config.signIn) ? config.signIn : [];
      // Someone back from signing in with Google is signed in by now, and a message that waited is sent.
      if (ways.length) {
        fetch('/api/me')
          .then((res) => (res.ok ? res.json() : {}))
          .then((who) => {
            if (typeof who.email === 'string') signedIn(who.email, recall(sessionStorage, WAY));
            else wall(recall(sessionStorage, GATE) === 'yes');
          })
          .catch(() => wall(recall(sessionStorage, GATE) === 'yes'));
      }
    } else useSearch();
    viewed();
  })
  .catch(() => {
    kept = false;
    outbox = [];
    useSearch();
  });
