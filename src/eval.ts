import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { migrate, openDb, type Db } from './db.ts';
import { indexGuides, readGuides, type GuideIndex } from './guides.ts';
import { ingestCorpus } from './ingest.ts';
import { search } from './search.ts';

export const BASELINE_FILE = fileURLToPath(new URL('../evals/baseline.json', import.meta.url));
export const MATCHING_FILE = fileURLToPath(new URL('../evals/guide-matching.jsonl', import.meta.url));
export const EVAL_FILE = fileURLToPath(new URL('../evals/police-interaction.jsonl', import.meta.url));

export interface EvalItem {
  id: string;
  category: string;
  language: 'en' | 'pcm';
  question: string;
  expected_action: string;
  /** Corpus refs the answer must rest on. A section ref also accepts any of its subsections. */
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

export const cites = (ref: string, citation: string): boolean => ref === citation || ref.startsWith(`${citation}(`);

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

interface Baseline {
  recall_at_5: Record<string, number>;
  guides: { right: number; wrong: number };
  matching: Record<string, { right: number; wrong: number }>;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openDb();
  try {
    await migrate(db);
    await ingestCorpus(db);
    const k = 5;
    const items = await readItems();
    const results = await runRetrieval(db, items, k);
    for (const r of results) if (r.missing.length) console.log(`${r.id}: missing ${r.missing.join(', ')}`);
    const measured: Baseline = { recall_at_5: {}, guides: { right: 0, wrong: 0 }, matching: {} };
    for (const language of ['en', 'pcm']) {
      const subset = results.filter((r) => r.language === language);
      const complete = subset.filter((r) => !r.missing.length).length;
      measured.recall_at_5[language] = Math.round(recall(subset) * 100) / 100;
      console.log(`${language}: recall@${k} ${recall(subset).toFixed(2)}, ${complete}/${subset.length} items with every citation retrieved`);
    }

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

    if (process.argv.includes('--gate')) {
      const base = JSON.parse(await readFile(BASELINE_FILE, 'utf8')) as Baseline;
      const drops = [
        ...Object.entries(base.recall_at_5).filter(([l, v]) => (measured.recall_at_5[l] ?? 0) < v).map(([l, v]) => `${l} recall@${k} ${measured.recall_at_5[l]} is below ${v}`),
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
