import type { Db } from './db.ts';
import { expand } from './lexicon.ts';

export interface Hit {
  ref: string;
  heading: string;
  content: string;
  instrument: string;
  sourceUrl: string | null;
  /** False until a second person has reviewed the instrument version this text comes from. */
  reviewed: boolean;
  /** True for a text held as a collection published it, not checked for later amendment or repeal. */
  unchecked: boolean;
  rank: number;
}

export interface SearchOptions {
  limit?: number;
  /** `live` reads published versions only. `draft` reads the latest version of every instrument. */
  scope?: 'live' | 'draft';
  /** What the person wrote, when the question is a search made for them. A state named here counts as named. */
  about?: string;
  /** Searches the checked law alone, leaving out the texts nobody has checked for later amendment or repeal. */
  checked?: boolean;
}

type Row = {
  section_ref: string; heading_path: string; content: string; instrument_title: string;
  source_url: string | null; reviewed: boolean; unchecked: boolean; rank: number;
};

/** The heading without the provision's own name: "s.8", "para 37", or a schedule's, which is its reference after the prefix. */
const headingOf = (r: Row): string => {
  const [prefix = '', ...rest] = r.heading_path.split(' > ');
  const path = rest.join(' > ');
  const name = r.section_ref.slice(prefix.length + 1);
  return (/ Schedule\b/.test(name) && path.startsWith(name) ? path.slice(name.length) : path.replace(/^(?:s\.|para )\S+/, '')).trimStart();
};

const toHit = (r: Row): Hit => ({
  ref: r.section_ref,
  heading: headingOf(r),
  content: r.content,
  instrument: r.instrument_title,
  sourceUrl: r.source_url,
  reviewed: r.reviewed,
  unchecked: r.unchecked,
  rank: Number(r.rank),
});

const MAX_TERMS = 24;
const MAX_EXPANDED = 40;
/** What a state's own law counts for when the question does not name the state. */
const OTHER_STATE = 0.8;
/**
 * A text nobody has checked for later amendment or repeal ranks below a checked one that matches as well: it answers
 * only where the checked laws say little.
 */
const UNCHECKED = 0.6;

/** Words a tsquery can take verbatim. Anything else in the question is dropped, never interpolated. */
export function queryTerms(question: string): string[] {
  const words = question.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return [...new Set(words.filter((w) => w.length > 1))].slice(0, MAX_TERMS);
}

/**
 * Lexical retrieval over statute chunks. The question is widened with the statute words its
 * everyday and Pidgin words stand for, then any query word may match. Each matched word counts by
 * how rare it is in the corpus and is normalised for provision length (BM25 with binary term
 * frequency, k1 1.2, b 0.75), with a bonus when the word is in the section heading. A state's own law
 * counts for less unless the question names the state, so that it does not push out law that applies
 * everywhere. Rarity and length are measured over the texts searched, so a search of the checked law alone ranks
 * the same however many unchecked Acts are held. This is the baseline the embedding retriever has to beat, and
 * what the site serves.
 */
export async function search(db: Db, question: string, opts: SearchOptions = {}): Promise<Hit[]> {
  const asked = queryTerms(question);
  const named = [...asked, ...(opts.about?.toLowerCase().match(/[a-z]+/g) ?? [])];
  const terms = expand(asked).slice(0, MAX_EXPANDED);
  if (!terms.length) return [];
  const view = opts.scope === 'live' ? 'live_chunks' : 'draft_chunks';
  const limit = Math.min(Math.max(opts.limit ?? 8, 1), 50);
  const rows = await db.query<Row>(
    `with term as materialized (
       select distinct plainto_tsquery('english', t) as q from unnest($1::text[]) as t
     ), pool as materialized (
       select count(*) as n, avg(length(tsv)) as len from ${view} where not ($6::boolean and unchecked)
     ), hit as materialized (
       select d.id, d.tsv, d.version_id, term.q
       from term join chunks d on d.tsv @@ term.q
       where numnode(term.q) > 0 and d.id in (select id from ${view} where not ($6::boolean and unchecked))
     ), df as (
       select q, count(*) as n from hit group by q
     ), elsewhere as materialized (
       select v.id
       from instrument_versions v
       join instruments i on i.id = v.instrument_id
       join jurisdictions j on j.id = i.jurisdiction_id
       where j.level <> 'country'
         and not string_to_array(regexp_replace(lower(j.name), ' state$', ''), ' ') <@ $3::text[]
     ), aside as materialized (
       select v.id
       from instrument_versions v
       join instruments i on i.id = v.instrument_id
       where i.status = 'unverified'
     ), scored as (
       select hit.id,
              sum(ln(1 + (pool.n - df.n + 0.5) / (df.n + 0.5)) * 2.2 / (1 + 1.2 * (0.25 + 0.75 * length(hit.tsv) / pool.len))
                  * (1 + ts_rank('{0, 0, 0, 1}', hit.tsv, hit.q, 32)))
                * (case when bool_or(elsewhere.id is not null) then $4::float8 else 1 end)
                * (case when bool_or(aside.id is not null) then $5::float8 else 1 end) as rank
       from hit join df on df.q = hit.q cross join pool left join elsewhere on elsewhere.id = hit.version_id
       left join aside on aside.id = hit.version_id
       group by hit.id
       order by rank desc, hit.id
       limit $2
     )
     select c.section_ref, c.heading_path, c.content, c.instrument_title, c.source_url, c.reviewed, c.unchecked, scored.rank
     from scored join ${view} c on c.id = scored.id
     order by scored.rank desc, c.id`,
    [terms, limit, named, OTHER_STATE, UNCHECKED, opts.checked ?? false],
  );
  return rows.map(toHit);
}

/** The provisions with these refs, in the order given. A ref with no text in scope is left out. */
export async function byRefs(db: Db, refs: string[], scope: SearchOptions['scope'] = 'draft'): Promise<Hit[]> {
  const view = scope === 'live' ? 'live_chunks' : 'draft_chunks';
  const rows = await db.query<Row>(
    `select section_ref, heading_path, content, instrument_title, source_url, reviewed, unchecked, 0 as rank
     from ${view} where section_ref = any($1::text[])`,
    [refs],
  );
  const hits = new Map(rows.map((r) => [r.section_ref, toHit(r)]));
  return [...new Set(refs)].flatMap((ref) => hits.get(ref) ?? []);
}

/** Every provision in scope, in corpus order. */
export async function allProvisions(db: Db, scope: SearchOptions['scope'] = 'draft'): Promise<Hit[]> {
  const view = scope === 'live' ? 'live_chunks' : 'draft_chunks';
  const rows = await db.query<Row>(
    `select section_ref, heading_path, content, instrument_title, source_url, reviewed, unchecked, 0 as rank from ${view} order by id`,
  );
  return rows.map(toHit);
}

/** "ACJA 2015 s.6(1)" is part of section "ACJA 2015 s.6". */
export const sectionOf = (ref: string): string => ref.replace(/\(.*$/, '');

/** Sections whose corpus file marks them always retrievable: Chapter IV of the Constitution, the fundamental rights. */
export async function alwaysRetrievable(db: Db, scope: SearchOptions['scope'] = 'draft'): Promise<Set<string>> {
  const view = scope === 'live' ? 'live_chunks' : 'draft_chunks';
  const rows = await db.query<{ section_ref: string }>(
    `select c.section_ref from ${view} c join provisions p on p.id = c.source_id where p.always_retrievable`,
  );
  return new Set(rows.map((r) => sectionOf(r.section_ref)));
}

/** Every provision of these sections, in corpus order. A section with no text in scope is left out. */
export async function bySections(db: Db, sections: string[], scope: SearchOptions['scope'] = 'draft'): Promise<Hit[]> {
  if (!sections.length) return [];
  const view = scope === 'live' ? 'live_chunks' : 'draft_chunks';
  const rows = await db.query<Row>(
    `select section_ref, heading_path, content, instrument_title, source_url, reviewed, unchecked, 0 as rank
     from ${view} where regexp_replace(section_ref, '\\(.*$', '') = any($1::text[]) order by id`,
    [sections],
  );
  return rows.map(toHit);
}

export type Instrument = {
  title: string;
  /** What its citations start with, such as "ACJA 2015" or "2014 NGSC 15". */
  prefix: string;
  /** Where the instrument itself says it applies, if it limits that. */
  applies: string | null;
  judgment: boolean;
  /** The rank of its tier in the hierarchy of norms, 1 for the Constitution; null for a judgment. */
  tier: number | null;
  /** True for a text held as a collection published it, not checked for later amendment or repeal. */
  unchecked: boolean;
};

/** Each instrument in scope, in the order it was loaded. */
export async function instruments(db: Db, scope: SearchOptions['scope'] = 'draft'): Promise<Instrument[]> {
  const view = scope === 'live' ? 'live_chunks' : 'draft_chunks';
  return db.query<Instrument>(
    `select i.title, i.ref_prefix as prefix, i.applies, i.kind = 'judgment' as judgment, t.rank as tier, i.status = 'unverified' as unchecked
     from instruments i
     left join norm_tiers t on t.id = i.norm_tier_id
     where exists (select 1 from ${view} c where c.instrument_slug = i.slug)
     order by i.id`,
  );
}
