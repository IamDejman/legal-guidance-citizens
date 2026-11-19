import { readFileSync } from 'node:fs';
import type { Db, Row } from './db.ts';

/** The analytics page: server-rendered HTML, no script, charts drawn as SVG so the content security policy holds. */

export const adminCss = readFileSync(new URL('./admin.css', import.meta.url), 'utf8');

export const RANGES = [1, 7, 30, 90, 365] as const;
const RANGE_NAMES: Record<number, string> = { 1: '24 hours', 7: '7 days', 30: '30 days', 90: '90 days', 365: '1 year' };
const PAGE = 50;

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value ?? 0) || 0);
const count = (value: unknown): string => Math.round(num(value)).toLocaleString('en-US');
const share = (part: number, whole: number): string => {
  if (!whole) return '-';
  const pct = (part / whole) * 100;
  return part > 0 && pct < 0.5 ? '<1%' : `${Math.round(pct)}%`;
};
const money = (value: unknown): string => {
  const n = num(value);
  return n === 0 ? '$0' : n < 1 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
};
/** Seconds as minutes and seconds once past a minute. */
const duration = (s: unknown): string => {
  if (s === null || s === undefined) return '-';
  const all = Math.round(num(s));
  return all < 60 ? `${all} s` : `${Math.floor(all / 60)} min ${all % 60} s`;
};
const LANG_NAMES: Record<string, string> = { en: 'English', pcm: 'Pidgin', yo: 'Yorùbá', ig: 'Igbo', ha: 'Hausa' };
const langName = (code: unknown): string => LANG_NAMES[String(code)] ?? text(code);
const yesNo = (label: string): string => (label === 'true' ? 'Yes' : label === 'false' ? 'No' : label);
const relabel = (rows: Row[], as: (label: string) => string): Row[] => rows.map((r) => ({ ...r, label: as(String(r.label)) }));
const seconds = (ms: unknown): string => (ms === null || ms === undefined ? '-' : `${(num(ms) / 1000).toFixed(1)} s`);
const text = (value: unknown): string => (value === null || value === undefined || value === '' ? '-' : String(value));

/** Rows since `days` ago. `$1` is the number of days in every query that uses it. */
const SINCE = 'now() - make_interval(days => cast($1 as int))';
/** Leaves out page views a crawler made. Only views carry the flag. */
const HUMAN = "coalesce(props->>'bot', '') <> 'true'";

type Bucket = { unit: 'hour' | 'day' | 'week'; label: string };
const bucket = (days: number): Bucket =>
  days <= 1 ? { unit: 'hour', label: 'Mon DD HH24:00' } : days <= 90 ? { unit: 'day', label: 'Mon DD' } : { unit: 'week', label: 'Mon DD' };

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="stylesheet" href="/admin.css"></head>
<body>${body}</body></html>`;
}

function tile(label: string, value: string, detail = ''): string {
  return `<div class="tile"><dt>${esc(label)}</dt><dd>${esc(value)}${detail ? `<small>${esc(detail)}</small>` : ''}</dd></div>`;
}

/** One measure over time as columns, with a tooltip per column and the numbers in a table beside it. */
function columns(title: string, rows: Row[], key: string, format: (v: unknown) => string, given?: number): string {
  const W = 600;
  const H = 120;
  const values = rows.map((r) => num(r[key]));
  const max = Math.max(0, ...values);
  const step = W / Math.max(1, rows.length);
  const gap = step > 6 ? 2 : 0;
  const bars = rows
    .map((r, i) => {
      const v = values[i] ?? 0;
      const h = max ? Math.max(v ? 2 : 0, (v / max) * (H - 4)) : 0;
      const x = i * step + gap / 2;
      const w = Math.max(1, step - gap);
      const y = H - h;
      const rad = Math.min(4, w / 2, h);
      const bar = h
        ? `<path class="bar" d="M${x.toFixed(2)} ${H}V${(y + rad).toFixed(2)}Q${x.toFixed(2)} ${y.toFixed(2)} ${(x + rad).toFixed(2)} ${y.toFixed(2)}H${(x + w - rad).toFixed(2)}Q${(x + w).toFixed(2)} ${y.toFixed(2)} ${(x + w).toFixed(2)} ${(y + rad).toFixed(2)}V${H}Z"/>`
        : '';
      return `<g class="col"><title>${esc(r.label)}: ${esc(format(v))}</title><rect class="hit" x="${(i * step).toFixed(2)}" y="0" width="${step.toFixed(2)}" height="${H}"/>${bar}</g>`;
    })
    .join('');
  // Visitors on different days can be the same person, so their total comes from the caller, not a sum.
  const total = given ?? values.reduce((a, b) => a + b, 0);
  const table = rows.map((r, i) => `<tr><th scope="row">${esc(r.label)}</th><td>${esc(format(values[i]))}</td></tr>`).join('');
  return `<figure class="card series">
<figcaption><h3>${esc(title)}</h3><span class="total">${esc(format(total))}</span></figcaption>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}, highest ${esc(format(max))}"><line class="axis" x1="0" x2="${W}" y1="${H - 0.5}" y2="${H - 0.5}"/>${bars}</svg>
<div class="ends"><span>${esc(rows[0]?.label)}</span><span>Peak ${esc(format(max))}</span><span>${esc(rows[rows.length - 1]?.label)}</span></div>
<details><summary>Table</summary><table class="numbers">${table}</table></details>
</figure>`;
}

/** A ranked list with a bar for each share of the largest value. */
function ranked(title: string, rows: Row[], options: { link?: (label: string) => string; total?: number } = {}): string {
  if (!rows.length) return `<section class="card"><h3>${esc(title)}</h3><p class="none">-</p></section>`;
  const max = Math.max(...rows.map((r) => num(r.n)));
  // A query cut to its top rows also returns the total of every row, so shares are of the whole.
  const whole = options.total ?? (rows[0] && 'total' in rows[0] ? num(rows[0].total) : rows.reduce((a, r) => a + num(r.n), 0));
  const body = rows
    .map((r) => {
      const label = String(r.label ?? '-');
      const shown = options.link ? `<a href="${esc(options.link(label))}">${esc(label)}</a>` : esc(label);
      const width = max ? Math.max(1, (num(r.n) / max) * 100) : 0;
      return `<tr><th scope="row">${shown}</th><td class="meter"><svg aria-hidden="true"><rect class="bar" width="${width.toFixed(1)}%" height="100%" rx="2"/></svg></td><td class="n">${count(r.n)}</td><td class="pct">${share(num(r.n), whole)}</td></tr>`;
    })
    .join('');
  return `<section class="card"><h3>${esc(title)}</h3><table class="ranked">${body}</table></section>`;
}

/** The dashboard for the last `days` days, with recent chats from `offset`. */
export async function dashboard(db: Db, days: number, offset = 0): Promise<string> {
  const b = bucket(days);
  const range = [days];
  // Each page event broken down by one property. Device rows count people; the rest count events.
  const by = (name: string, key: string, people = false, limit = 10): Promise<Row[]> =>
    db.query(
      `select coalesce(nullif(props->>$3, ''), '-') as label, ${people ? 'count(distinct coalesce(visitor::text, id::text))' : 'count(*)'}::int as n,
         (sum(${people ? 'count(distinct coalesce(visitor::text, id::text))' : 'count(*)'}) over ())::int as total
       from events where at >= ${SINCE} and name = $2 and ${HUMAN} group by 1 order by 2 desc, 1 limit ${limit}`,
      [days, name, key],
    );

  const [
    [chats = {}],
    [people = {}],
    [funnel = {}],
    series,
    languages,
    law,
    given,
    perChat,
    engaged,
    names,
    opened,
    contacts,
    ways,
    starters,
    switches,
    oses,
    browsers,
    widths,
    touch,
    installed,
    referrers,
    sources,
    mediums,
    campaigns,
    pageErrors,
    limits,
    guides,
    searches,
    lawSearches,
    models,
    disliked,
    problems,
    recent,
  ] = await Promise.all([
    db.query(
      `select count(*)::int as replies, count(distinct chat_id)::int as chats,
         count(*) filter (where outcome = 'done')::int as done, count(*) filter (where outcome = 'failed')::int as failed,
         count(*) filter (where outcome = 'refusal')::int as refusal, count(*) filter (where outcome = 'stopped')::int as stopped,
         count(*) filter (where rating = 1)::int as up, count(*) filter (where rating = -1)::int as down,
         coalesce(sum(removed), 0)::int as removed, count(*) filter (where removed > 0)::int as with_removed,
         coalesce(sum(jsonb_array_length(searches)), 0)::int as searches,
         count(*) filter (where outcome = 'done' and jsonb_array_length(searches) = 0)::int as unsearched,
         coalesce(sum(cost_usd), 0)::float8 as cost,
         coalesce(sum(input_tokens), 0)::float8 as input, coalesce(sum(output_tokens), 0)::float8 as output,
         coalesce(sum(cache_read_tokens), 0)::float8 as cache_read, coalesce(sum(cache_write_tokens), 0)::float8 as cache_write,
         (percentile_cont(0.5) within group (order by first_text_ms))::float8 as first_p50,
         (percentile_cont(0.95) within group (order by first_text_ms))::float8 as first_p95,
         (percentile_cont(0.5) within group (order by total_ms) filter (where outcome = 'done'))::float8 as total_p50,
         (percentile_cont(0.95) within group (order by total_ms) filter (where outcome = 'done'))::float8 as total_p95
       from chat_replies where created_at >= ${SINCE}`,
      range,
    ),
    db.query(
      `select count(distinct visitor)::int as visitors, count(distinct session)::int as sessions,
         count(*) filter (where name = 'view')::int as views,
         count(distinct visitor) filter (where name = 'view' and props->>'returning' = 'true')::int as returning,
         count(*) filter (where name = 'view' and props->>'bot' = 'true')::int as bots,
         count(*) filter (where name = 'limited')::int as limited,
         count(*) filter (where name = 'error')::int as errors,
         (select (percentile_cont(0.5) within group (order by s))::float8 from (
            select max((props->>'seconds')::float8) as s from events
            where name = 'leave' and jsonb_typeof(props->'seconds') = 'number' and at >= ${SINCE}
            group by coalesce(session::text, id::text)) l) as engaged_p50
       from events where at >= ${SINCE} and ${HUMAN}`,
      range,
    ),
    db.query(
      `select count(*)::int as asked, count(*) filter (where k >= 2)::int as followed, count(*) filter (where rated > 0)::int as rated,
         count(*) filter (where chats >= 2)::int as came_back
       from (select visitor, count(*) as k, count(rating) as rated, count(distinct chat_id) as chats
             from chat_replies where created_at >= ${SINCE} and visitor is not null group by visitor) v`,
      range,
    ),
    db.query(
      // The same window as every other number: the first column starts where the window does.
      `with b as (select t, greatest(t, ${SINCE}) as f, t + interval '1 ${b.unit}' as u
                 from generate_series(date_trunc('${b.unit}', ${SINCE}), date_trunc('${b.unit}', now()), interval '1 ${b.unit}') as t)
       select to_char(t, '${b.label}') as label,
         (select count(distinct visitor)::int from events e where e.at >= b.f and e.at < b.u and ${HUMAN}) as visitors,
         (select count(distinct chat_id)::int from chat_replies r where r.created_at >= b.f and r.created_at < b.u) as chats,
         (select count(*)::int from chat_replies r where r.created_at >= b.f and r.created_at < b.u) as replies,
         (select count(*)::int from chat_replies r where r.rating = -1 and r.created_at >= b.f and r.created_at < b.u) as down,
         (select coalesce(sum(cost_usd), 0)::float8 from chat_replies r where r.created_at >= b.f and r.created_at < b.u) as cost
       from b order by t`,
      range,
    ),
    db.query(`select coalesce(lang, '-') as label, count(*)::int as n from chat_replies where created_at >= ${SINCE} group by 1 order by 2 desc`, range),
    db.query(
      `select c as label, count(*)::int as n, (sum(count(*)) over ())::int as total from chat_replies, jsonb_array_elements_text(cited) as c
       where created_at >= ${SINCE} and c not like 'contact:%' group by 1 order by 2 desc, 1 limit 25`,
      range,
    ),
    db.query(
      `select substr(c, 9) as label, count(*)::int as n, (sum(count(*)) over ())::int as total from chat_replies, jsonb_array_elements_text(cited) as c
       where created_at >= ${SINCE} and c like 'contact:%' group by 1 order by 2 desc, 1 limit 25`,
      range,
    ),
    db.query(
      `select case when k >= 10 then '10 or more' when k >= 5 then '5 to 9' else k::text end as label, count(*)::int as n
       from (select count(*) as k from chat_replies where created_at >= ${SINCE} group by chat_id) c group by 1 order by min(k)`,
      range,
    ),
    db.query(
      `select case when s < 10 then 'Under 10 s' when s < 30 then '10 to 30 s' when s < 60 then '30 s to 1 min'
                   when s < 180 then '1 to 3 min' when s < 600 then '3 to 10 min' else '10 min or more' end as label, count(*)::int as n
       from (select max((props->>'seconds')::float8) as s from events
             where name = 'leave' and jsonb_typeof(props->'seconds') = 'number' and at >= ${SINCE}
             group by coalesce(session::text, id::text)) l group by 1 order by min(s)`,
      range,
    ),
    db.query(`select name as label, count(*)::int as n from events where at >= ${SINCE} and ${HUMAN} group by 1 order by 2 desc`, range),
    by('cite', 'ref', false, 15),
    by('contact', 'id'),
    by('contact', 'way'),
    by('starter', 'index'),
    by('language', 'to'),
    by('view', 'os', true),
    by('view', 'browser', true),
    by('view', 'width', true),
    by('view', 'touch', true),
    by('view', 'standalone', true),
    by('view', 'ref', true),
    by('view', 'utm_source', true),
    by('view', 'utm_medium', true),
    by('view', 'utm_campaign', true),
    by('error', 'kind'),
    db.query(
      `select concat(props->>'route', ', ', props->>'kind') as label, count(*)::int as n from events
       where name = 'limited' and at >= ${SINCE} group by 1 order by 2 desc`,
      range,
    ),
    by('search', 'guide'),
    db.query(
      `select lower(props->>'q') as label, count(*)::int as n, (sum(count(*)) over ())::int as total from events
       where name = 'search' and at >= ${SINCE} group by 1 order by 2 desc, 1 limit 15`,
      range,
    ),
    db.query(
      `select lower(q) as label, count(*)::int as n, (sum(count(*)) over ())::int as total from chat_replies, jsonb_array_elements_text(searches) as q
       where created_at >= ${SINCE} group by 1 order by 2 desc, 1 limit 25`,
      range,
    ),
    db.query(`select model as label, count(*)::int as n from chat_replies where created_at >= ${SINCE} group by 1 order by 2 desc`, range),
    db.query(
      `select chat_id::text as chat, seq, left(question, 300) as question, left(reply, 400) as reply, to_char(rated_at, 'YYYY-MM-DD HH24:MI') as at
       from chat_replies where rating = -1 and created_at >= ${SINCE} order by rated_at desc limit 20`,
      range,
    ),
    db.query(
      `select chat_id::text as chat, seq, outcome, left(question, 300) as question, to_char(created_at, 'YYYY-MM-DD HH24:MI') as at
       from chat_replies where outcome <> 'done' and created_at >= ${SINCE} order by created_at desc limit 20`,
      range,
    ),
    db.query(
      `select chat_id::text as chat, to_char(min(created_at), 'YYYY-MM-DD HH24:MI') as at, count(*)::int as n, max(lang) as lang,
         left((array_agg(question order by seq))[1], 160) as first, coalesce(sum(cost_usd), 0)::float8 as cost,
         count(*) filter (where rating = 1)::int as up, count(*) filter (where rating = -1)::int as down,
         count(*) filter (where outcome <> 'done')::int as problems
       from chat_replies where created_at >= ${SINCE} group by chat_id order by max(created_at) desc limit ${PAGE + 1} offset $2`,
      [days, offset],
    ),
  ]);

  const replies = num(chats.replies);
  const visitors = num(people.visitors);
  const more = recent.length > PAGE;

  const nav = RANGES.map((d) => `<a href="/admin?days=${d}"${d === days ? ' aria-current="page"' : ''}>${esc(RANGE_NAMES[d])}</a>`).join('');
  const chatRows = recent
    .slice(0, PAGE)
    .map(
      (r) => `<tr><td class="when"><a href="/admin/chats/${esc(r.chat)}">${esc(r.at)}</a></td><td>${esc(text(r.first))}</td><td>${esc(langName(r.lang))}</td>
<td class="n">${count(r.n)}</td><td class="n">${num(r.up) ? `+${count(r.up)}` : ''}${num(r.down) ? ` -${count(r.down)}` : ''}</td><td class="n">${num(r.problems) ? count(r.problems) : ''}</td><td class="n">${money(r.cost)}</td></tr>`,
    )
    .join('');
  const older = more ? `<a href="/admin?days=${days}&amp;from=${offset + PAGE}#chats">Older</a>` : '';
  const newer = offset ? `<a href="/admin?days=${days}&amp;from=${Math.max(0, offset - PAGE)}#chats">Newer</a>` : '';

  const body = `<header><h1>Analytics</h1><nav aria-label="Range">${nav}</nav>
<nav aria-label="Downloads" class="downloads"><a href="/admin/export/chats.jsonl?days=${days}">Chats</a><a href="/admin/export/events.jsonl?days=${days}">Events</a></nav></header>
<main>
<h2 class="sr">Summary</h2>
<dl class="tiles">
${tile('Visitors', count(visitors), num(people.returning) ? `${count(people.returning)} returning` : '')}
${tile('Sessions', count(people.sessions))}
${tile('Chats', count(chats.chats), `${count(funnel.asked)} people`)}
${tile('Replies', count(replies), num(chats.chats) ? `${(replies / num(chats.chats)).toFixed(1)} per chat` : '')}
${tile('Good replies', count(chats.up), share(num(chats.up), num(chats.up) + num(chats.down)))}
${tile('Bad replies', count(chats.down), share(num(chats.down), num(chats.up) + num(chats.down)))}
${tile('Cost', money(chats.cost), replies ? `${money(num(chats.cost) / replies)} per reply` : '')}
${tile('First words', seconds(chats.first_p50), `p95 ${seconds(chats.first_p95)}`)}
${tile('Full reply', seconds(chats.total_p50), `p95 ${seconds(chats.total_p95)}`)}
${tile('Time on page', duration(people.engaged_p50), 'median')}
${tile('Failed', count(chats.failed), share(num(chats.failed), replies))}
${tile('Refused', count(chats.refusal), share(num(chats.refusal), replies))}
${tile('Stopped', count(chats.stopped), share(num(chats.stopped), replies))}
${tile('Turned away', count(people.limited))}
${tile('Citations removed', count(chats.removed), `in ${count(chats.with_removed)} replies`)}
${tile('Law searches', count(chats.searches), replies ? `${(num(chats.searches) / replies).toFixed(1)} per reply, ${count(chats.unsearched)} replies with none` : '')}
${tile('Page errors', count(people.errors))}
</dl>

<h2>Over time</h2>
<div class="grid">
${columns('Visitors', series, 'visitors', count, visitors)}
${columns('Chats', series, 'chats', count, num(chats.chats))}
${columns('Replies', series, 'replies', count)}
${columns('Bad replies', series, 'down', count)}
${columns('Cost', series, 'cost', money)}
</div>

<h2>People</h2>
<div class="grid">
${ranked('Path', [
  { label: 'Visited', n: visitors },
  { label: 'Sent a message', n: funnel.asked },
  { label: 'Sent 2 or more', n: funnel.followed },
  { label: 'Rated a reply', n: funnel.rated },
  { label: 'Came back for another chat', n: funnel.came_back },
], { total: visitors })}
${ranked('Page language', relabel(languages, langName))}
${ranked('Language chosen', relabel(switches, langName))}
${ranked('Messages per chat', perChat)}
${ranked('Time on page', engaged)}
${ranked('Example used', relabel(starters, (i) => (/^\d+$/.test(i) ? `Example ${Number(i) + 1}` : i)))}
</div>

<h2>Law and help</h2>
<div class="grid">
${ranked('Law searched for', lawSearches)}
${ranked('Provisions cited', law)}
${ranked('Provisions opened', opened)}
${ranked('Contacts given', given)}
${ranked('Contacts used', contacts)}
${ranked('Contact by', relabel(ways, (w) => ({ phone: 'Phone', mail: 'Email', web: 'Website' })[w] ?? w))}
${ranked('Guide matched (AI off)', guides)}
${ranked('Searches (AI off)', searches)}
</div>

<h2>Devices and sources</h2>
<div class="grid">
${ranked('Operating system', oses)}
${ranked('Browser', browsers)}
${ranked('Screen width', widths)}
${ranked('Touch screen', relabel(touch, yesNo))}
${ranked('Installed app', relabel(installed, yesNo))}
${ranked('Referrer', referrers)}
${ranked('Campaign source', sources)}
${ranked('Campaign medium', mediums)}
${ranked('Campaign', campaigns)}
</div>

<h2>Health</h2>
<div class="grid">
${ranked('Page events', names)}
${ranked('Page errors', pageErrors)}
${ranked('Turned away', limits)}
${ranked('Model', models)}
${tokens(chats)}
</div>

<h2>Bad replies</h2>
${list(disliked, (r) => `<a href="/admin/chats/${esc(r.chat)}#r${esc(r.seq)}">${esc(r.at)}</a><p class="q">${esc(r.question)}</p><p class="a">${esc(r.reply)}</p>`)}

<h2>Failed, refused and stopped</h2>
${list(problems, (r) => `<a href="/admin/chats/${esc(r.chat)}#r${esc(r.seq)}">${esc(r.at)}</a> <span class="tag">${esc(r.outcome)}</span><p class="q">${esc(r.question)}</p>`)}

<h2 id="chats">Chats</h2>
${chatRows ? `<div class="scroll"><table class="chats"><thead><tr><th scope="col">Started</th><th scope="col">First message</th><th scope="col">Language</th><th scope="col" class="n">Replies</th><th scope="col" class="n">Rated</th><th scope="col" class="n">Problems</th><th scope="col" class="n">Cost</th></tr></thead><tbody>${chatRows}</tbody></table></div>` : '<p class="none">-</p>'}
<nav class="pages" aria-label="Chat pages">${newer}${older}</nav>
</main>`;
  return page('Analytics', body);
}

function tokens(chats: Row): string {
  const rows = [
    { label: 'Input', n: chats.input },
    { label: 'Cache read', n: chats.cache_read },
    { label: 'Cache write', n: chats.cache_write },
    { label: 'Output', n: chats.output },
  ];
  return ranked('Tokens', rows);
}

function list(rows: Row[], item: (r: Row) => string): string {
  return rows.length ? `<ol class="items">${rows.map((r) => `<li>${item(r)}</li>`).join('')}</ol>` : '<p class="none">-</p>';
}

const parseList = (value: unknown): string[] => {
  try {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

/** One saved conversation in full, with what the person did on the page during it. Null when there is no such chat. */
export async function chatPage(db: Db, id: string): Promise<string | null> {
  const [replies, events, others] = await Promise.all([
    db.query(
      `select seq, visitor::text as visitor, lang, question, reply, outcome, removed, cited::text as cited,
         searches::text as searches, jsonb_array_length(found)::int as found, model,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, first_text_ms, total_ms, rating,
         to_char(created_at, 'YYYY-MM-DD HH24:MI:SS') as at
       from chat_replies where chat_id = cast($1 as uuid) order by seq`,
      [id],
    ),
    db.query(
      `select name, props::text as props, to_char(at, 'YYYY-MM-DD HH24:MI:SS') as at from events
       where chat_id = cast($1 as uuid) order by at, id limit 500`,
      [id],
    ),
    db.query(
      `select chat_id::text as chat, to_char(min(created_at), 'YYYY-MM-DD HH24:MI') as at, count(*)::int as n,
         left((array_agg(question order by seq))[1], 160) as first
       from chat_replies
       where visitor = (select visitor from chat_replies where chat_id = cast($1 as uuid) and visitor is not null limit 1)
         and chat_id <> cast($1 as uuid)
       group by chat_id order by min(created_at) desc limit 20`,
      [id],
    ),
  ]);
  if (!replies.length) return null;

  const turns = replies
    .map((r) => {
      const cited = parseList(r.cited);
      const searched = parseList(r.searches);
      const meta = [
        r.outcome === 'done' ? '' : `<span class="tag">${esc(r.outcome)}</span>`,
        r.rating === 1 || r.rating === '1' ? '<span class="tag good">Good reply</span>' : '',
        r.rating === -1 || r.rating === '-1' ? '<span class="tag bad">Bad reply</span>' : '',
        esc(r.at),
        esc(langName(r.lang)),
        esc(text(r.model)),
        `first words ${seconds(r.first_text_ms)}`,
        `full ${seconds(r.total_ms)}`,
        `${count(r.input_tokens)} in, ${count(r.cache_read_tokens)} cached, ${count(r.output_tokens)} out`,
        money(r.cost_usd),
        num(r.removed) ? `${count(r.removed)} ${num(r.removed) === 1 ? 'citation' : 'citations'} removed` : '',
        searched.length ? `${count(r.found)} ${num(r.found) === 1 ? 'provision' : 'provisions'} found` : '',
      ].filter(Boolean);
      return `<li id="r${esc(r.seq)}"><p class="bubble">${esc(r.question)}</p>
<div class="answer">${esc(r.reply) || '-'}</div>
<p class="meta">${meta.join('<span aria-hidden="true"> · </span>')}</p>
${searched.length ? `<p class="meta">Searched ${searched.map((q) => `<q>${esc(q)}</q>`).join(', ')}</p>` : ''}
${cited.length ? `<p class="meta">${cited.map((c) => `<code>${esc(c)}</code>`).join(' ')}</p>` : ''}</li>`;
    })
    .join('');
  const done = events.map((e) => `<tr><td class="when">${esc(e.at)}</td><td>${esc(e.name)}</td><td><code>${esc(e.props)}</code></td></tr>`).join('');
  const before = others
    .map((o) => `<li><a href="/admin/chats/${esc(o.chat)}">${esc(o.at)}</a> ${esc(text(o.first))} <span class="tag">${count(o.n)}</span></li>`)
    .join('');
  const visitor = replies[0]?.visitor;

  const body = `<header><h1>Chat</h1><nav aria-label="Back"><a href="/admin">Analytics</a></nav></header>
<main class="narrow">
<p class="meta">${esc(id)}${visitor ? ` · visitor ${esc(visitor)}` : ''}</p>
<ol class="turns">${turns}</ol>
<h2>On the page</h2>
${done ? `<div class="scroll"><table class="events">${done}</table></div>` : '<p class="none">-</p>'}
<h2>Other chats by this visitor</h2>
${before ? `<ul class="items">${before}</ul>` : '<p class="none">-</p>'}
</main>`;
  return page('Chat', body);
}

/**
 * Every saved reply or event from the last `days` days as JSON lines, read in pages small enough for the Data API's
 * 1 MB response limit.
 */
export async function* exportRows(db: Db, what: 'chats' | 'events', days: number): AsyncGenerator<string> {
  if (what === 'events') {
    let after = 0;
    for (;;) {
      const rows = await db.query(
        `select id::text as id, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at, name, visitor::text as visitor,
           session::text as session, chat_id::text as chat, lang, props::text as props
         from events where at >= ${SINCE} and id > cast($2 as bigint) order by id limit 500`,
        [days, String(after)],
      );
      for (const r of rows) yield `${JSON.stringify({ ...r, id: Number(r.id), props: JSON.parse(String(r.props)) })}\n`;
      if (rows.length < 500) return;
      after = Number(rows[rows.length - 1]?.id);
    }
  }
  let cursor: [string, string, number] | null = null;
  for (;;) {
    const rows: Row[] = await db.query(
      `select created_at::text as cursor, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
         chat_id::text as chat, seq, visitor::text as visitor, lang, question, reply, outcome, removed, cited::text as cited,
         searches::text as searches, found::text as found, model,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, first_text_ms, total_ms, rating
       from chat_replies
       where created_at >= ${SINCE}
         and ($2::text is null or (created_at, chat_id, seq) > (cast($2 as timestamptz), cast($3 as uuid), cast($4 as int)))
       order by created_at, chat_id, seq limit 50`,
      [days, cursor?.[0] ?? null, cursor?.[1] ?? null, cursor?.[2] ?? null],
    );
    for (const { cursor: _cursor, ...r } of rows) yield `${JSON.stringify({ ...r, cited: parseList(r.cited), searches: parseList(r.searches), found: parseList(r.found) })}\n`;
    if (rows.length < 50) return;
    const last = rows[rows.length - 1];
    cursor = [String(last?.cursor), String(last?.chat), num(last?.seq)];
  }
}
