import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { migrate, openDb, type Db } from './db.ts';
import { ingestCorpus } from './ingest.ts';
import { search } from './search.ts';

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openDb();
  try {
    await migrate(db);
    await ingestCorpus(db);
    const k = 5;
    const results = await runRetrieval(db, await readItems(), k);
    for (const r of results) if (r.missing.length) console.log(`${r.id}: missing ${r.missing.join(', ')}`);
    for (const language of ['en', 'pcm']) {
      const subset = results.filter((r) => r.language === language);
      const complete = subset.filter((r) => !r.missing.length).length;
      console.log(`${language}: recall@${k} ${recall(subset).toFixed(2)}, ${complete}/${subset.length} items with every citation retrieved`);
    }
  } finally {
    await db.close();
  }
}
