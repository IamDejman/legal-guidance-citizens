const $ = (id) => document.getElementById(id);
const form = $('form'), input = $('q'), send = $('send'), log = $('log');
const starters = $('starters'), reset = $('reset'), status = $('status');
const CLIP = 700;
const FIRST = 3;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let pending = null;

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
const count = (n) => `${n} ${n === 1 ? 'provision' : 'provisions'}`;
// "ACJA 2015 s.8(2)" reads as "Section 8(2)" beside the name of the Act.
const section = (ref) => {
  const at = ref.lastIndexOf(' s.');
  return at < 0 ? ref : `Section ${ref.slice(at + 3)}`;
};

function provision(hit, level) {
  const item = el('article', 'prov');
  const margin = el('div');
  const ref = el(level, '', section(hit.ref));
  ref.translate = false;
  margin.append(ref);
  if (hit.heading) margin.append(el('p', 'note', hit.heading));
  margin.append(el('p', 'act', hit.instrument));
  if (!hit.reviewed) margin.append(el('p', 'flag', 'Unreviewed'));

  const body = el('div');
  const long = hit.content.length > CLIP * 1.25;
  const cut = hit.content.lastIndexOf('\n', CLIP);
  const short = long ? hit.content.slice(0, cut > 200 ? cut : CLIP) + ' …' : hit.content;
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
  if (hit.sourceUrl && /^https?:\/\//.test(hit.sourceUrl)) {
    const link = el('a', 'link', 'Source');
    link.href = hit.sourceUrl;
    link.rel = 'noopener noreferrer';
    acts.append(link);
  }
  body.append(text, acts);
  item.append(margin, body);
  return item;
}

// The first few provisions, with the rest behind one button.
function provisions(hits, level) {
  const nodes = hits.slice(0, FIRST).map((hit) => provision(hit, level));
  const rest = hits.slice(FIRST);
  if (rest.length) {
    const more = button('btn rest', `Show ${rest.length} More`, () => {
      const added = rest.map((hit) => provision(hit, level));
      more.replaceWith(...added);
      reach(added[0].querySelector(level));
    });
    nodes.push(more);
  }
  return nodes;
}

const reach = (heading) => {
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
};

function points(items) {
  const list = el('ul', 'points');
  list.append(...items.map((item) => el('li', '', item)));
  return list;
}

function written(slot, guide, hits, q) {
  status.textContent = `Answer to: ${guide.title}`;
  const nodes = [];
  if (guide.title.toLowerCase() !== q.toLowerCase()) nodes.push(el('p', 'lead', `Answering: ${guide.title}`));
  nodes.push(el('p', 'answer', guide.answer));
  if (!guide.reviewed) nodes.push(el('p', 'flag', 'Unreviewed'));
  if (guide.conditions.length) nodes.push(el('h2', 'part', 'Conditions and Exceptions'), points(guide.conditions));
  if (guide.steps.length) nodes.push(el('h2', 'part', 'What to Do Now'), points(guide.steps));
  nodes.push(el('h2', 'part', 'The Law'), ...provisions(guide.law, 'h3'));
  if (hits.length) {
    const related = button('link rest', 'Show Related Provisions', () => {
      const heading = el('h2', 'part', 'Related Provisions');
      related.replaceWith(heading, ...provisions(hits, 'h3'));
      reach(heading);
    });
    nodes.push(related);
  }
  slot.replaceChildren(...nodes);
}

// The wording did not settle on one written answer, so the person picks.
function choices(slot, suggestions, hits) {
  status.textContent = `${suggestions.length} written ${suggestions.length === 1 ? 'answer' : 'answers'} may fit.`;
  const list = el('ul', 'choices');
  list.append(...suggestions.map((title) => {
    const item = el('li');
    item.append(button('link', title, () => ask(title)));
    return item;
  }));
  slot.replaceChildren(el('p', 'lead', 'Which of these is your question?'), list, el('h2', 'part', 'Closest Provisions'), ...provisions(hits, 'h3'));
}

function show(slot, { guide, suggestions, hits }, q) {
  if (guide) return written(slot, guide, hits, q);
  if (suggestions.length) return choices(slot, suggestions, hits);
  if (!hits.length) {
    status.textContent = 'No matching provision.';
    slot.replaceChildren(el('p', 'lead', 'Nothing here matches. Try the plain words for what happened, such as arrest, bail or statement.'));
    return;
  }
  status.textContent = `No written answer. ${count(hits.length)}.`;
  const lead = el('p', 'lead', `No written answer for this yet. ${hits.length > 1 ? `${count(hits.length)} on arrest and custody, closest first` : `${count(1)} on arrest and custody`}.`);
  slot.replaceChildren(lead, ...provisions(hits, 'h2'));
}

async function answer(q, slot) {
  const mine = new AbortController();
  pending = mine;
  send.disabled = true;
  slot.replaceChildren(el('p', 'lead', 'Searching…'));
  status.textContent = 'Searching…';
  slot.parentElement.previousElementSibling.scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
  try {
    const res = await fetch('/api/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ q }),
      signal: mine.signal,
    });
    if (!res.ok) throw new Error(String(res.status));
    show(slot, await res.json(), q);
  } catch (err) {
    if (mine.signal.aborted) return;
    const busy = err instanceof Error && err.message === '429';
    const lead = el('p', 'lead', busy ? 'Too many questions. Wait a minute and try again.' : 'Search failed. Check your connection and try again.');
    status.textContent = lead.textContent;
    lead.append(button('link', 'Try Again', () => answer(q, slot)));
    slot.replaceChildren(lead);
  } finally {
    if (pending === mine) {
      pending = null;
      send.disabled = false;
    }
  }
}

function ask(q) {
  if (pending) return;
  document.body.classList.add('started');
  starters.hidden = true;
  reset.hidden = false;
  const asked = el('li', 'msg q');
  asked.append(el('span', 'mark', 'Q.'), el('p', 'asked', q));
  const reply = el('li', 'msg a');
  const slot = el('div');
  reply.append(el('span', 'mark', 'A.'), slot);
  log.append(asked, reply);
  answer(q, slot);
}

const fit = () => {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight + 4, 160)}px`;
};

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const q = input.value.trim();
  if (!q || pending) return input.focus();
  input.value = '';
  fit();
  ask(q);
});
input.addEventListener('input', fit);
input.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  form.requestSubmit();
});
reset.addEventListener('click', () => {
  if (pending) pending.abort();
  pending = null;
  send.disabled = false;
  log.replaceChildren();
  status.textContent = '';
  document.body.classList.remove('started');
  starters.hidden = false;
  reset.hidden = true;
  input.focus();
});

// Home lists every written answer by the problem it covers. Asking still works if this fails.
fetch('/api/guides')
  .then((res) => (res.ok ? res.json() : []))
  .then((guides) => {
    const topics = new Map();
    for (const guide of guides) topics.set(guide.topic, [...(topics.get(guide.topic) ?? []), guide.title]);
    starters.replaceChildren(...[...topics].map(([topic, titles]) => {
      const group = el('section', 'topic');
      const questions = el('ul');
      questions.append(...titles.map((title) => {
        const item = el('li');
        item.append(button('link', title, () => ask(title)));
        return item;
      }));
      group.append(el('h2', '', topic), questions);
      return group;
    }));
  })
  .catch(() => {});
