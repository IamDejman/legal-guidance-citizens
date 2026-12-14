import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSystem, citationFilter, contactRef, scrub } from './chat.ts';
import { readContacts } from './contacts.ts';
import { migrate, openDb, openPglite, type Db } from './db.ts';
import { indexGuides, readGuides, type GuideIndex } from './guides.ts';
import { ingestCorpus } from './ingest.ts';
import { NEEDS, RefusalError, isEffort, llmFor, resolveModels, type Llm, type Tool, type Usage } from './models.ts';
import { LANGS, type Lang } from './record.ts';
import { lawSearch } from './retrieve.ts';
import { instruments, search } from './search.ts';
import { loadGuides } from './server.ts';

export const BASELINE_FILE = fileURLToPath(new URL('../evals/baseline.json', import.meta.url));
export const MATCHING_FILE = fileURLToPath(new URL('../evals/guide-matching.jsonl', import.meta.url));
export const EVAL_FILE = fileURLToPath(new URL('../evals/police-interaction.jsonl', import.meta.url));
/** Yoruba, Igbo and Hausa items, for the model's searches only: plain search cannot read these languages. */
export const MULTILINGUAL_FILE = fileURLToPath(new URL('../evals/multilingual.jsonl', import.meta.url));
/** Police law beyond arrest, work, renting and land, family, business, citizenship, government, tax, and crime under a state law: the item's category is its area. */
export const AREAS_FILE = fileURLToPath(new URL('../evals/everyday-law.jsonl', import.meta.url));
/** Questions that only an Act of the Laws of Nigeria collection answers: plain search must still find it, though it counts for less. */
export const COLLECTION_FILE = fileURLToPath(new URL('../evals/collection.jsonl', import.meta.url));
/** What the model searched for on each item in the last live run, replayed offline by the gate. */
export const SEARCHES_FILE = fileURLToPath(new URL('../evals/searches.jsonl', import.meta.url));

export interface EvalItem {
  id: string;
  category: string;
  language: Lang;
  question: string;
  expected_action: string;
  /**
   * Corpus refs the answer must rest on. A section ref also accepts any of its subsections, and `A | B` accepts
   * either ref, for a rule two Acts state in the same words.
   */
  required_citations: string[];
  reference_answer: string;
  notes: string;
  /** True once the founder has approved the item. */
  approved: boolean;
}

export interface ItemResult {
  id: string;
  language: string;
  required: number;
  found: number;
  missing: string[];
}

export async function readItems(file: string = EVAL_FILE): Promise<EvalItem[]> {
  const raw = await readFile(file, 'utf8');
  return raw.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as EvalItem);
}

export const cites = (ref: string, citation: string): boolean =>
  citation.split(' | ').some((c) => ref === c || ref.startsWith(`${c}(`));

/** Retrieval only: how many of each item's required citations appear in the top `k` results. */
export async function runRetrieval(db: Db, items: EvalItem[], k = 5): Promise<ItemResult[]> {
  const results: ItemResult[] = [];
  for (const item of items) {
    if (!item.required_citations.length) continue;
    const hits = await search(db, item.question, { limit: k });
    const missing = item.required_citations.filter((c) => !hits.some((h) => cites(h.ref, c)));
    results.push({
      id: item.id,
      language: item.language,
      required: item.required_citations.length,
      found: item.required_citations.length - missing.length,
      missing,
    });
  }
  return results;
}

export function recall(results: ItemResult[]): number {
  const required = results.reduce((n, r) => n + r.required, 0);
  return required ? results.reduce((n, r) => n + r.found, 0) / required : 0;
}

export interface GuideResult {
  id: string;
  /** `right`: a guide resting on every required citation, or no guide where none is wanted. */
  outcome: 'right' | 'wrong' | 'none';
  guide: string | null;
}

/**
 * Guide matching: an item with required citations wants a guide that cites all of them. An item
 * with none (out of scope, refuse) wants no written answer at all.
 */
export function runGuides(index: GuideIndex, items: EvalItem[]): GuideResult[] {
  return items.map((item) => {
    const guide = index.match(item.question);
    const wanted = item.required_citations.length > 0;
    const covers = guide !== null && item.required_citations.every((c) => guide.cites.some((ref) => cites(ref, c)));
    const outcome = guide === null ? (wanted ? 'none' : 'right') : wanted && covers ? 'right' : 'wrong';
    return { id: item.id, outcome, guide: guide?.slug ?? null };
  });
}

/** A question and the guide it should reach, or null where no written answer fits. */
export interface MatchItem {
  /** `tuned`: the matcher was adjusted with this item in view. `held_out`: written after it was frozen. */
  split: 'tuned' | 'held_out';
  question: string;
  guide: string | null;
}

export interface MatchScore {
  right: number;
  wrong: number;
  unanswered: number;
  /** Of the unanswered, how many had the right guide among the three offered as choices. */
  offered: number;
  total: number;
}

export async function readMatchItems(file: string = MATCHING_FILE): Promise<MatchItem[]> {
  const raw = await readFile(file, 'utf8');
  return raw.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as MatchItem);
}

/** `wrong` is a guide shown for a question it does not answer, the outcome that matters most. */
export function scoreMatching(index: GuideIndex, items: MatchItem[]): MatchScore {
  const score = { right: 0, wrong: 0, unanswered: 0, offered: 0, total: items.length };
  for (const item of items) {
    const got = index.match(item.question)?.slug ?? null;
    if (got === item.guide) score.right += 1;
    else if (got === null) {
      score.unanswered += 1;
      if (index.closest(item.question, 3).some((g) => g.slug === item.guide)) score.offered += 1;
    }
    else score.wrong += 1;
  }
  return score;
}

/** One item's searches, as the model sent them to search_law. */
export interface Recorded {
  id: string;
  language: Lang;
  calls: unknown[];
}

export interface LiveResult {
  id: string;
  language: Lang;
  expected_action: string;
  /** Required citations among the provisions the searches gave the model. */
  found: string[];
  /** Required citations the reply cited. */
  cited: string[];
  required: string[];
  calls: unknown[];
  removed: number;
  /** The citations the filter removed. */
  dropped: string[];
  outcome: 'done' | 'refusal' | 'failed';
  usage: Usage | null;
  firstTextMs: number | null;
  totalMs: number;
  reply: string;
}

const covered = (refs: Iterable<string>, required: string[]): string[] => {
  const all = [...refs];
  return required.filter((c) => all.some((r) => cites(r, c)));
};

/** Runs each item through the model as a one-message chat, with the same prompt, search tool and citation check as the site. */
export async function runLive(db: Db, llm: Llm, items: EvalItem[], workers = 4): Promise<LiveResult[]> {
  const contacts = readContacts();
  const helpers = new Set(contacts.map((c) => contactRef(c.id)));
  const system = buildSystem({ instruments: await instruments(db), guides: await loadGuides(db), contacts });
  const results: LiveResult[] = [];
  const queue = [...items];
  const one = async (item: EvalItem): Promise<LiveResult> => {
    const law = lawSearch(db, item.question);
    const calls: unknown[] = [];
    const tool: Tool = {
      ...law.tool,
      run: (input) => {
        calls.push(input);
        return law.tool.run(input);
      },
    };
    const filter = citationFilter({ has: (ref) => law.found.has(ref) || helpers.has(ref) }, law);
    let usage: Usage | null = null;
    let reply = '';
    let firstTextMs: number | null = null;
    let outcome: LiveResult['outcome'] = 'done';
    const start = performance.now();
    try {
      const turns = [{ role: 'user' as const, content: scrub(item.question) }];
      for await (const chunk of llm.stream(system, turns, AbortSignal.timeout(120_000), { tools: [tool], usage: (u) => (usage = u) })) {
        firstTextMs ??= Math.round(performance.now() - start);
        reply += await filter.push(chunk);
      }
    } catch (err) {
      outcome = err instanceof RefusalError ? 'refusal' : 'failed';
      if (outcome === 'failed') console.error(`${item.id}: ${err instanceof Error ? err.message : 'failed'}`);
    }
    reply += filter.flush();
    return {
      id: item.id,
      language: item.language,
      expected_action: item.expected_action,
      required: item.required_citations,
      found: covered(law.found.keys(), item.required_citations),
      cited: covered(filter.cited(), item.required_citations),
      calls,
      removed: filter.removed(),
      dropped: filter.dropped(),
      outcome,
      usage,
      firstTextMs,
      totalMs: Math.round(performance.now() - start),
      reply,
    };
  };
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) results.push(await one(item));
    }),
  );
  const order = new Map(items.map((item, i) => [item.id, i]));
  return results.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

/** Replays recorded searches through search_law: how many required citations the same searches still find. */
export async function replaySearches(db: Db, items: EvalItem[], recorded: Recorded[]): Promise<ItemResult[]> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const results: ItemResult[] = [];
  for (const r of recorded) {
    const item = byId.get(r.id);
    if (!item?.required_citations.length) continue;
    const law = lawSearch(db, item.question);
    for (const call of r.calls) await law.tool.run(call);
    const found = covered(law.found.keys(), item.required_citations);
    results.push({
      id: item.id,
      language: item.language,
      required: item.required_citations.length,
      found: found.length,
      missing: item.required_citations.filter((c) => !found.includes(c)),
    });
  }
  return results;
}

const share = (part: number, whole: number): number => (whole ? Math.round((part / whole) * 100) / 100 : 0);
const percentile = (values: number[], p: number): number | null => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? (sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? null) : null;
};

/** What a live run measured, overall and by language. */
export function summarizeLive(results: LiveResult[]): Record<string, Record<string, number | null>> {
  const groups: [string, LiveResult[]][] = [['all', results], ...LANGS.map((l): [string, LiveResult[]] => [l, results.filter((r) => r.language === l)])];
  return Object.fromEntries(
    groups
      .filter(([, list]) => list.length)
      .map(([name, list]) => {
        const required = list.reduce((n, r) => n + r.required.length, 0);
        const costs = list.map((r) => r.usage?.cost).filter((c): c is number => typeof c === 'number');
        return [
          name,
          {
            items: list.length,
            found_recall: share(list.reduce((n, r) => n + r.found.length, 0), required),
            cited_recall: share(list.reduce((n, r) => n + r.cited.length, 0), required),
            removed: list.reduce((n, r) => n + r.removed, 0),
            searched: share(list.filter((r) => r.calls.length).length, list.length),
            failed: list.filter((r) => r.outcome !== 'done').length,
            cost_per_reply: costs.length ? Math.round((costs.reduce((a, b) => a + b, 0) / costs.length) * 100000) / 100000 : null,
            first_text_p50_ms: percentile(list.map((r) => r.firstTextMs ?? NaN), 0.5),
            first_text_p95_ms: percentile(list.map((r) => r.firstTextMs ?? NaN), 0.95),
            total_p50_ms: percentile(list.map((r) => r.totalMs), 0.5),
          },
        ];
      }),
  );
}

interface Baseline {
  recall_at_5: Record<string, number>;
  /** Found recall of the recorded searches, by language. */
  replay?: Record<string, number>;
  /** Found recall of the recorded searches on the everyday-law items, by area. */
  areas?: Record<string, number>;
  /** recall@5 of plain search on the collection items. */
  collection?: number;
  guides: { right: number; wrong: number };
  matching: Record<string, { right: number; wrong: number }>;
}

async function readRecorded(): Promise<Recorded[]> {
  try {
    const raw = await readFile(SEARCHES_FILE, 'utf8');
    return raw.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Recorded);
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return [];
    throw err;
  }
}

/** Where a live run of `model` is saved when it is not the configured model. */
export const otherModelFile = (model: string): string =>
  fileURLToPath(new URL(`../evals/live-results/${model.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '')}.json`, import.meta.url));

/**
 * `--live` runs every item through the model (costs a few cents on the configured model). A run of the configured model
 * records its searches for the offline replay and replaces evals/live-results.json; a run of any other model, chosen with
 * MODEL_GENERATE, is saved on its own and leaves both alone. The corpus is always the in-process copy, whatever
 * DATABASE_URL says.
 */
async function live(): Promise<void> {
  // `--effort low` tries another effort than config/models.json sets, to compare speed and recall.
  const models = resolveModels();
  const effort = process.argv[process.argv.indexOf('--effort') + 1];
  if (process.argv.includes('--effort') && isEffort(effort)) models.generate.effort = effort;
  const llm = llmFor(models);
  if (!llm) throw new Error(`the live eval needs ${NEEDS[models.generate.provider]}`);
  const { provider, model } = models.generate;
  const configured = resolveModels({}).generate;
  const isConfigured = provider === configured.provider && model === configured.model;
  // `--workers 1` for a model on this machine, which answers one question at a time.
  const workers = process.argv.includes('--workers') ? Number(process.argv[process.argv.indexOf('--workers') + 1]) : 4;
  if (!Number.isInteger(workers) || workers < 1) throw new Error('--workers takes a whole number from 1');
  const db = await openPglite();
  try {
    await migrate(db);
    await ingestCorpus(db);
    const items = [...(await readItems()), ...(await readItems(MULTILINGUAL_FILE)), ...(await readItems(AREAS_FILE))];
    const results = await runLive(db, llm, items, workers);
    for (const r of results) {
      const lost = r.required.filter((c) => !r.cited.includes(c));
      const notes = [
        r.outcome === 'done' ? '' : r.outcome,
        r.calls.length ? '' : 'no search',
        r.required.filter((c) => !r.found.includes(c)).length ? `not found ${r.required.filter((c) => !r.found.includes(c)).join(', ')}` : '',
        lost.length ? `not cited ${lost.join(', ')}` : '',
        r.dropped.length ? `removed ${r.dropped.join(', ')}` : '',
      ].filter(Boolean);
      if (notes.length) console.log(`${r.id}: ${notes.join('; ')}`);
    }
    const summary = summarizeLive(results);
    console.table(summary);
    const run = { provider, model, ...(provider === 'anthropic' && { effort: models.generate.effort }), summary, results };
    if (!isConfigured) {
      const out = otherModelFile(model);
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, JSON.stringify(run, null, 2) + '\n');
      console.log(`saved every reply to ${out}; the recorded searches and evals/live-results.json are left alone`);
      return;
    }
    const recorded: Recorded[] = results.map((r) => ({ id: r.id, language: r.language, calls: r.calls }));
    await writeFile(SEARCHES_FILE, recorded.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const out = fileURLToPath(new URL('../evals/live-results.json', import.meta.url));
    await writeFile(out, JSON.stringify(run, null, 2) + '\n');
    console.log(`saved the searches to ${SEARCHES_FILE} and every reply to ${out}`);
  } finally {
    await db.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--live')) {
  await live();
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openDb();
  try {
    await migrate(db);
    await ingestCorpus(db);
    const k = 5;
    const items = await readItems();
    const results = await runRetrieval(db, items, k);
    for (const r of results) if (r.missing.length) console.log(`${r.id}: missing ${r.missing.join(', ')}`);
    const measured: Baseline = { recall_at_5: {}, guides: { right: 0, wrong: 0 }, matching: {} };
    for (const language of ['en', 'pcm'] as const) {
      const subset = results.filter((r) => r.language === language);
      const complete = subset.filter((r) => !r.missing.length).length;
      measured.recall_at_5[language] = Math.round(recall(subset) * 100) / 100;
      console.log(`${language}: recall@${k} ${recall(subset).toFixed(2)}, ${complete}/${subset.length} items with every citation retrieved`);
    }

    const collected = await runRetrieval(db, await readItems(COLLECTION_FILE), k);
    for (const r of collected) if (r.missing.length) console.log(`${r.id}: missing ${r.missing.join(', ')}`);
    measured.collection = Math.round(recall(collected) * 100) / 100;
    console.log(`collection: recall@${k} ${recall(collected).toFixed(2)}, ${collected.filter((r) => !r.missing.length).length}/${collected.length} items with every citation retrieved`);

    const index = indexGuides(await readGuides());
    const matched = runGuides(index, items);
    for (const m of matched) if (m.outcome !== 'right') console.log(`${m.id}: ${m.outcome === 'none' ? 'no guide' : `wrong guide ${m.guide}`}`);
    measured.guides.right = matched.filter((m) => m.outcome === 'right').length;
    measured.guides.wrong = matched.filter((m) => m.outcome === 'wrong').length;
    console.log(`guides: ${measured.guides.right}/${matched.length} right, ${measured.guides.wrong} wrong, ${matched.length - measured.guides.right - measured.guides.wrong} unanswered`);

    const matching = await readMatchItems();
    for (const split of ['tuned', 'held_out'] as const) {
      const score = scoreMatching(index, matching.filter((m) => m.split === split));
      measured.matching[split] = { right: score.right, wrong: score.wrong };
      console.log(`guide matching, ${split.replace('_', ' ')}: ${score.right}/${score.total} right, ${score.wrong} wrong, ${score.unanswered} unanswered (${score.offered} of those offered the right guide as a choice)`);
    }

    const recorded = await readRecorded();
    if (recorded.length) {
      const areaItems = await readItems(AREAS_FILE);
      const all = [...items, ...(await readItems(MULTILINGUAL_FILE)), ...areaItems];
      const replayed = await replaySearches(db, all, recorded);
      measured.replay = {};
      for (const language of LANGS) {
        const subset = replayed.filter((r) => r.language === language);
        if (!subset.length) continue;
        measured.replay[language] = Math.round(recall(subset) * 100) / 100;
        console.log(`${language}: recorded searches find ${recall(subset).toFixed(2)} of the required citations`);
      }
      measured.areas = {};
      for (const area of new Set(areaItems.map((i) => i.category))) {
        const ids = new Set(areaItems.filter((i) => i.category === area).map((i) => i.id));
        const subset = replayed.filter((r) => ids.has(r.id));
        if (!subset.length) continue;
        measured.areas[area] = Math.round(recall(subset) * 100) / 100;
        console.log(`${area}: recorded searches find ${recall(subset).toFixed(2)} of the required citations`);
      }
    }

    if (process.argv.includes('--gate')) {
      const base = JSON.parse(await readFile(BASELINE_FILE, 'utf8')) as Baseline;
      const drops = [
        ...Object.entries(base.replay ?? {}).filter(([l, v]) => (measured.replay?.[l] ?? 0) < v).map(([l, v]) => `${l} replayed search recall ${measured.replay?.[l] ?? 0} is below ${v}`),
        ...Object.entries(base.areas ?? {}).filter(([a, v]) => (measured.areas?.[a] ?? 0) < v).map(([a, v]) => `${a} replayed search recall ${measured.areas?.[a] ?? 0} is below ${v}`),
        ...Object.entries(base.recall_at_5).filter(([l, v]) => (measured.recall_at_5[l] ?? 0) < v).map(([l, v]) => `${l} recall@${k} ${measured.recall_at_5[l]} is below ${v}`),
        ...((measured.collection ?? 0) < (base.collection ?? 0) ? [`collection recall@${k} ${measured.collection} is below ${base.collection}`] : []),
        ...(measured.guides.right < base.guides.right ? [`guides right ${measured.guides.right} is below ${base.guides.right}`] : []),
        ...(measured.guides.wrong > base.guides.wrong ? [`guides wrong ${measured.guides.wrong} is above ${base.guides.wrong}`] : []),
        ...Object.entries(base.matching).flatMap(([split, was]) => {
          const now = measured.matching[split] ?? { right: 0, wrong: Infinity };
          return [
            ...(now.right < was.right ? [`guide matching ${split} right ${now.right} is below ${was.right}`] : []),
            ...(now.wrong > was.wrong ? [`guide matching ${split} wrong ${now.wrong} is above ${was.wrong}`] : []),
          ];
        }),
      ];
      for (const d of drops) console.error(`regression: ${d}`);
      if (drops.length) process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}
