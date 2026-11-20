import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { standsFor } from './lexicon.ts';

export const GUIDES_DIR = fileURLToPath(new URL('../guides/', import.meta.url));

/** A written answer to one kind of situation. It informs, it does not advise on anyone's facts. */
export interface Guide {
  slug: string;
  /** The situation as a question. Shown in the list people browse. */
  title: string;
  topic: string;
  /** Corpus refs the answer rests on. Every one must exist in the corpus. */
  cites: string[];
  /** Other ways people ask this, in English and Pidgin. Used for matching only. */
  asks: string[];
  draftedBy: string;
  /** Null until a lawyer who did not draft the guide has approved it. */
  approvedBy: string | null;
  answer: string;
  conditions: string[];
  steps: string[];
}

const REQUIRED = ['slug', 'title', 'topic', 'cites', 'asks', 'drafted_by'];
const PARTS = ['Answer', 'Conditions', 'What to do now'];

/**
 * Guide file format: `key: value` front matter between `---` lines (`cites` and `asks` take
 * several values split by ` | `), then `## Answer` as prose and `## Conditions` and
 * `## What to do now` as `- ` lists.
 */
export function parseGuide(raw: string, file = ''): Guide {
  const lines = raw.split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end < 0) throw new Error(`${file}: missing front matter`);
  const meta: Record<string, string> = {};
  for (const line of lines.slice(1, end)) {
    const at = line.indexOf(':');
    if (at < 0) throw new Error(`${file}: bad front matter line "${line}"`);
    meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  for (const key of REQUIRED) if (!meta[key]) throw new Error(`${file}: front matter is missing "${key}"`);
  if (meta.approved_by && meta.approved_by === meta.drafted_by) throw new Error(`${file}: a guide cannot be approved by the person who drafted it`);

  const parts: Record<string, string[]> = {};
  let part = '';
  for (const line of lines.slice(end + 1)) {
    if (!line.trim()) continue;
    if (line.startsWith('## ')) {
      part = line.slice(3).trim();
      if (!PARTS.includes(part)) throw new Error(`${file}: unknown part "${part}"`);
      parts[part] = [];
      continue;
    }
    const open = parts[part];
    if (!open) throw new Error(`${file}: text outside any part: "${line.slice(0, 60)}"`);
    if (part !== 'Answer' && !line.startsWith('- ')) throw new Error(`${file}: "${part}" takes "- " list items`);
    open.push(part === 'Answer' ? line.trim() : line.slice(2).trim());
  }
  const answer = (parts.Answer ?? []).join(' ');
  if (!answer) throw new Error(`${file}: no answer`);

  const list = (value: string | undefined): string[] => (value ?? '').split('|').map((v) => v.trim()).filter(Boolean);
  return {
    slug: meta.slug ?? '',
    title: meta.title ?? '',
    topic: meta.topic ?? '',
    cites: list(meta.cites),
    asks: list(meta.asks),
    draftedBy: meta.drafted_by ?? '',
    approvedBy: meta.approved_by || null,
    answer,
    conditions: parts.Conditions ?? [],
    steps: parts['What to do now'] ?? [],
  };
}

/** Every guide under `dir`, in file order. Throws on a duplicate slug. */
export async function readGuides(dir: string = GUIDES_DIR): Promise<Guide[]> {
  const entries = await readdir(dir, { recursive: true });
  const files = entries.filter((f) => f.endsWith('.md') && path.basename(f) !== 'README.md').sort();
  const guides = await Promise.all(files.map(async (f) => parseGuide(await readFile(path.join(dir, f), 'utf8'), f)));
  const seen = new Set<string>();
  for (const g of guides) {
    if (seen.has(g.slug)) throw new Error(`duplicate guide slug ${g.slug}`);
    seen.add(g.slug);
  }
  return guides;
}

/** Citations that do not resolve to retrievable corpus text, as "slug: ref". Empty when all do. */
export function brokenCitations(guides: Guide[], refs: Set<string>): string[] {
  return guides.flatMap((g) => g.cites.filter((c) => !refs.has(c)).map((c) => `${g.slug}: ${c}`));
}

const STOP = new Set(
  ('a an the i me my we us our you your he she his her him they them their it its is are am was were be been being do does ' +
    'did can cannot could will would shall should may must have has had to of in on at by for with from and or but if so that ' +
    'this what when who how where which there here not no yes very just also then than any some into out about over after ' +
    'before because since still even though too only again now please true want get got put someone anyone anybody ' +
    'tell told talk said without never anything something nothing away need happen know allowed ' +
    'dem dey wetin fit na e am abi sey say wey don go make una abeg o sha come wan').split(' '),
);

function stem(word: string): string {
  const s = word.length > 4 ? word.replace(/(ing|ed|es|s)$/, '') : word.replace(/s$/, '');
  return s.length > 3 ? s.replace(/e$/, '') : s;
}

/**
 * The words of a sentence that carry meaning, as stems. An everyday or Pidgin word becomes the
 * statute word it stands for, so "lawyer" and "barrister" count as the same word.
 */
export function keywords(text: string): Set<string> {
  const words = (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w));
  // "telling" and "needs" are dropped like "tell" and "need".
  return new Set(words.map((w) => stem(standsFor(w) ?? w)).filter((w) => !STOP.has(w)));
}

export interface GuideIndex {
  guides: Guide[];
  /** The guide that answers the question, when the wording makes that clear enough. */
  match(question: string): Guide | null;
  /** The guides that share words with the question, closest first, for offering as choices. */
  closest(question: string, count: number): Guide[];
}

/** A short question matches on this much evidence when most of its words belong to the guide. */
const SOME = 2.5;
const MOSTLY = 0.6;
/** A long one matches on this much, whatever else it says. */
const PLENTY = 6;
/** Either way the guide must beat the next one by this factor. */
const LEAD = 1.3;
/** Below this a guide shares only words that nearly every guide uses. */
const WORTH_OFFERING = 1.5;

/**
 * Match a question to a guide by the words they share. Each guide is the bag of words in its
 * title and phrasings, and a shared word counts by how few guides use it. No match is the normal
 * result for a question outside the guides, and the caller then shows provisions without a
 * written answer.
 */
export function indexGuides(guides: Guide[]): GuideIndex {
  const bags = guides.map((guide) => ({ guide, words: new Set([guide.title, ...guide.asks].flatMap((p) => [...keywords(p)])) }));
  const uses = new Map<string, number>();
  for (const bag of bags) for (const w of bag.words) uses.set(w, (uses.get(w) ?? 0) + 1);
  const weight = (w: string): number => Math.log((guides.length + 1) / (uses.get(w) ?? 1));

  const rank = (asked: string[]): { guide: Guide; score: number }[] =>
    bags
      .map((bag) => ({ guide: bag.guide, score: asked.reduce((n, w) => n + (bag.words.has(w) ? weight(w) : 0), 0) }))
      .sort((a, b) => b.score - a.score);

  return {
    guides,
    match(question) {
      const asked = [...keywords(question)];
      const all = asked.reduce((n, w) => n + weight(w), 0);
      const [first, second] = rank(asked);
      if (!first || first.score < (second?.score ?? 0) * LEAD) return null;
      const enough = first.score >= PLENTY || (first.score >= SOME && first.score >= all * MOSTLY);
      return enough ? first.guide : null;
    },
    closest(question, count) {
      return rank([...keywords(question)]).filter((r) => r.score >= WORTH_OFFERING).slice(0, count).map((r) => r.guide);
    },
  };
}
