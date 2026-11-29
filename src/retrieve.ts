import { renderLaw } from './chat.ts';
import type { Db } from './db.ts';
import type { Tool } from './models.ts';
import { alwaysRetrievable, bySections, search, sectionOf, type Hit } from './search.ts';

const MAX_QUERIES = 4;
const MAX_QUERY = 200;
const MAX_REFS = 6;
/** Provisions each query ranks across all the law. */
const PER_QUERY = 10;
/** Provisions each query reads to find the best of the Constitution's fundamental rights. */
const DEPTH = 50;
/** Fundamental rights sections that also rank among themselves, per query. */
const ACT_BEST = 1;
/** Sections one call returns. */
const SECTIONS = 8;
/** A section up to this many characters is returned whole; a longer one, only the provisions that matched. */
const WHOLE = 5000;
/** Provisions read to find the one that states a sentence. */
const LOOKUP = 8;
/** Reciprocal rank fusion constant: a provision's weight in a query is 1 / (RRF + rank). */
const RRF = 60;

export interface LawSearch {
  tool: Tool;
  /** Every provision the model has been given in this reply, by citation. */
  found: Map<string, Hit>;
  /** What the model searched for, in order. */
  queries: string[];
  /** Provisions anywhere in the law that may state a sentence of the reply, to check a citation against. */
  lookup(sentence: string): Promise<Hit[]>;
}

const strings = (value: unknown, max: number, longest: number): string[] | null =>
  Array.isArray(value) && value.every((v) => typeof v === 'string')
    ? [...new Set(value.map((v: string) => v.trim().slice(0, longest)).filter(Boolean))].slice(0, max)
    : null;

/**
 * The search_law tool for one reply. Each query is searched on its own and the results are merged by rank, so a
 * section that several queries find comes first. A matched section is returned whole when it is short enough, so the
 * model reads a provision with the subsections around it. Provisions already given in this reply are named by section,
 * not repeated, and a long section given in part can still give its other provisions. `about` is what the person
 * wrote: a state they name counts as named in every search, whatever words the model searches with.
 */
export function lawSearch(db: Db, about = ''): LawSearch {
  const found = new Map<string, Hit>();
  const queries: string[] = [];
  /** Sections sent whole in this reply. */
  const given = new Set<string>();
  /** The sections marked always retrievable: Chapter IV of the Constitution. */
  let rights: Promise<Set<string>> | null = null;

  const tool: Tool = {
    name: 'search_law',
    description:
      'Searches the Nigerian law and court judgments this service holds and returns the provisions and passages that match, each under its exact citation. ' +
      'Write queries in English, in the words a statute would use, whatever language the person writes in. ' +
      'Several short queries in one call find more than one long one. Use refs to read a section you know by its citation.',
    schema: {
      type: 'object',
      properties: {
        queries: {
          type: 'array',
          items: { type: 'string', maxLength: MAX_QUERY },
          minItems: 1,
          maxItems: MAX_QUERIES,
          description: 'Short searches such as "arrest without warrant", "notice to quit", "termination of employment", "share of estate".',
        },
        refs: {
          type: 'array',
          items: { type: 'string' },
          maxItems: MAX_REFS,
          description: 'Citations of sections to read in full, such as "CFRN 1999 s.35".',
        },
      },
      required: ['queries'],
      additionalProperties: false,
    },
    async run(input) {
      const fields = typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
      const asked = strings(fields?.queries, MAX_QUERIES, MAX_QUERY);
      const refs = fields?.refs === undefined ? [] : strings(fields.refs, MAX_REFS, MAX_QUERY);
      if (!asked?.length || !refs) return { text: 'Send {"queries": ["..."]} with one to four short English searches.', error: true };
      queries.push(...asked);

      // Sections asked for by citation come first, then sections by fused rank across the queries.
      const score = new Map<string, number>(refs.map((r) => [sectionOf(r), Infinity]));
      const matched = new Set<string>(refs);
      rights ??= alwaysRetrievable(db);
      const always = await rights;
      for (const q of asked) {
        // Sections are ranked by section, so one with several matching provisions does not push the next one down.
        // The fundamental rights in Chapter IV of the Constitution are also ranked among themselves, as their general
        // words rarely match a question as closely as a long Act's do. Everything else, the rest of the Constitution
        // included, competes on rank alone: a bonus for each of many Acts would fill the reply with law the question
        // is not about.
        const seen = new Map<string, boolean>();
        let own = 0;
        const hits = await search(db, q, { limit: DEPTH, about });
        for (const [i, hit] of hits.entries()) {
          const s = sectionOf(hit.ref);
          if (!seen.has(s)) {
            const best = always.has(s) && own++ < ACT_BEST ? 1 / (RRF + own - 1) : 0;
            const add = (i < PER_QUERY ? 1 / (RRF + seen.size) : 0) + best;
            seen.set(s, add > 0);
            if (add) score.set(s, (score.get(s) ?? 0) + add);
          }
          if (i < PER_QUERY || seen.get(s)) matched.add(hit.ref);
        }
        // Where none is among them, the rights are looked for in the checked law alone, ranked against itself:
        // a collection nobody has checked, however many Acts it holds, neither crowds them out nor shifts their place.
        if (!own) {
          const checked = await search(db, q, { limit: DEPTH, about, checked: true });
          const right = checked.map((h) => sectionOf(h.ref)).find((s) => always.has(s));
          if (right) {
            score.set(right, (score.get(right) ?? 0) + 1 / RRF);
            for (const h of checked) if (sectionOf(h.ref) === right) matched.add(h.ref);
          }
        }
      }
      const ranked = [...score].sort((a, b) => b[1] - a[1]).map(([s]) => s);
      const repeat = ranked.filter((s) => given.has(s));
      const fresh = ranked.filter((s) => !given.has(s)).slice(0, SECTIONS);

      const rows = await bySections(db, fresh);
      const bySection = new Map<string, Hit[]>();
      for (const row of rows) bySection.set(sectionOf(row.ref), [...(bySection.get(sectionOf(row.ref)) ?? []), row]);
      const sent: Hit[] = [];
      const byRef = new Set(refs.map(sectionOf));
      for (const s of fresh) {
        const all = bySection.get(s);
        if (!all) continue;
        const unsent = all.filter((p) => !found.has(p.ref));
        const size = all.reduce((n, p) => n + p.content.length, 0);
        let keep = size <= WHOLE ? unsent : unsent.filter((p) => matched.has(p.ref));
        if (!keep.length && byRef.has(s)) {
          // A long section asked for by citation: its next provisions not yet sent, up to the size limit.
          let room = WHOLE;
          keep = unsent.filter((p) => (room -= p.content.length) >= 0 || p === unsent[0]);
        }
        for (const p of keep) found.set(p.ref, p);
        sent.push(...keep);
        if (all.every((p) => found.has(p.ref))) given.add(s);
        if (!keep.length) repeat.push(s);
      }

      const parts: string[] = [];
      const extra = Array.isArray(fields?.queries) ? fields.queries.length - MAX_QUERIES : 0;
      if (extra > 0) parts.push(`Only the first ${MAX_QUERIES} queries were searched.`);
      if (sent.length) parts.push(renderLaw(sent));
      if (repeat.length) parts.push(`Also matched, given earlier in this reply: ${repeat.join(', ')}.`);
      if (!parts.length) parts.push('Nothing in the law held here matched. Try other words, or tell the person this law does not cover it.');
      return { text: parts.join('\n\n') };
    },
  };
  return { tool, found, queries, lookup: (sentence) => search(db, sentence, { limit: LOOKUP, about }) };
}
