// Statute with a real text layer: `pdftotext -layout act.pdf act.txt`, then
//   node tools/extract/text-layer-parts.ts act.txt config.json out.md
// Copy of text-layer.ts for Acts whose Part heading is two lines ("PART I" then "Jurisdiction").
// Extra option "partLine" (regex): a line that matches it is joined with the next non-blank
// line into "PART I - Jurisdiction"; set "division" to match the joined form.
// config.json: { "meta": {front matter}, "start": "ENACTED by", "end": "FIRST SCHEDULE",
//                "marginColumn": 94, "firstSection": 1, "lastSection": 495 }
// Optional: "division" (regex for Part headings), "drop" (regexes for running headers and
// footers), "headingInline", "dedentBelow", and "fixes" ({find, replace, why}), each of which
// must match the output exactly once. Without them the tool behaves as it always has.

import { readFile, writeFile } from 'node:fs/promises';
import { buildItems, checkSubsections, dictionaryJoiner, renderCorpus, type LayoutLine } from './lib.ts';

interface Config {
  meta: Record<string, string>;
  start: string;
  /** Omit when the Act runs to the end of the file. */
  end?: string;
  /** Text starting at or right of this column is a marginal note. Omit when headings are inline. */
  marginColumn?: number;
  firstSection: number;
  lastSection: number;
  division?: string;
  partLine?: string;
  /** Section lines print as "1.-(1)", "15-(1)" or "17.(1)": rewrite them as "N. (1)" when N is the next expected section. */
  sectionNormalize?: boolean;
  /** Section headings are only in a three-column arrangement of sections, between these two markers. */
  arrangement?: { after: string; before: string };
  /** A section line such as "154." printed indented up to this many columns still opens a section. */
  sectionIndentMax?: number;
  /** A line matching this right after the Part title is part of the title (a title that wraps). */
  partContinue?: string;
  /** A section heading wrapped onto the next line is joined back (dehyphenated across a trailing hyphen). */
  headingWrap?: boolean;
  /** Map U+2010 and U+2011 hyphens to "-" and join words broken across lines with the system dictionary. */
  normalizeHyphens?: boolean;
  drop?: string[];
  headingInline?: boolean;
  dedentBelow?: 'label' | 'text';
  fixes?: { find: string; replace: string; why: string }[];
}

const [txtPath, configPath, outPath] = process.argv.slice(2);
if (!txtPath || !configPath || !outPath) {
  console.error('usage: text-layer.ts <layout.txt> <config.json> <out.md>');
  process.exit(2);
}

const config = JSON.parse(await readFile(configPath, 'utf8')) as Config;
const drop = (config.drop ?? []).map((d) => new RegExp(d));
const partLine = config.partLine ? new RegExp(config.partLine) : null;
let joinNext = false;
let nextSection = config.firstSection;
let afterTitle = false;
let headingOpen = false;
const partContinue = config.partContinue ? new RegExp(config.partContinue) : null;
let rawText = (await readFile(txtPath, 'utf8')).replace(/\f/g, '\n');
if (config.normalizeHyphens) rawText = rawText.replace(/[\u2010\u2011]/g, '-');
const raw = rawText.split('\n');
let words = new Set<string>();
if (config.normalizeHyphens) {
  try {
    words = new Set((await readFile('/usr/share/dict/words', 'utf8')).toLowerCase().split('\n'));
  } catch {
    console.warn('no system dictionary: words broken across lines keep their hyphen');
  }
}
const from = raw.findIndex((l) => l.includes(config.start));
const to = config.end === undefined ? raw.length : raw.findIndex((l, i) => i > from && l.trimStart().startsWith(config.end ?? ''));
if (from < 0 || to < 0) throw new Error('start or end marker not found');

const lines: LayoutLine[] = [];
for (const full of raw.slice(from + 1, to)) {
  if (/^\s*\d{1,3}\s*$/.test(full)) continue; // page number
  if (partLine && joinNext && full.trim()) {
    const prev = lines.findLast((l) => l.text.trim());
    if (prev) prev.text += ' - ' + full.trim().replace(/\s+/g, ' ');
    joinNext = false;
    afterTitle = true;
    continue;
  }
  if (afterTitle && partContinue?.test(full)) {
    const prev = lines.findLast((l) => l.text.trim());
    if (prev) prev.text += ' ' + full.trim().replace(/\s+/g, ' ');
    afterTitle = false;
    continue;
  }
  if (full.trim()) afterTitle = false;
  if (drop.some((d) => d.test(full))) continue;
  if (partLine?.test(full.trim())) joinNext = true;
  let body = full;
  let margin: string | undefined;
  for (const gap of config.marginColumn === undefined ? [] : full.matchAll(/ {2,}(?=\S)/g)) {
    const at = gap.index + gap[0].length;
    if (at >= (config.marginColumn ?? 0)) {
      body = full.slice(0, gap.index);
      margin = full.slice(at).replace(/\s+/g, ' ');
      break;
    }
  }
  let indent = body.length - body.trimStart().length;
  if (config.sectionNormalize && indent <= 8) {
    const m = /^\s*(\d+)(?:\.-|\.|-)\s*(.*)$/.exec(body);
    if (m && Number(m[1]) === nextSection) {
      body = `${m[1]}. ${m[2]}`;
      indent = 0;
      nextSection += 1;
    }
  }
  if (config.sectionIndentMax !== undefined && indent <= config.sectionIndentMax && /^\d+\.\s/.test(body.trimStart())) indent = 0;
  const text = body.replace(/\s+/g, ' ');
  const prev = lines[lines.length - 1];
  if (config.headingWrap && headingOpen && prev && body.trim() && !/^\s*(\d+\.|\(\w+\))\s/.test(body)) {
    const next = body.trim();
    prev.text = prev.text.endsWith('-') ? prev.text.slice(0, -1) + next : prev.text + ' ' + next;
    headingOpen = false;
    continue;
  }
  headingOpen = Boolean(config.headingWrap) && indent === 0 && /^\d+\.\s/.test(text.trimStart());
  lines.push({ indent, text, margin });
}

const warnings: string[] = [];
const warn = (msg: string) => warnings.push(msg);
const items = buildItems(
  lines,
  {
    firstSection: config.firstSection,
    division: new RegExp(config.division ?? '^PART \\d+\\s*[-–]'),
    dedentBelow: config.dedentBelow ?? 'label',
    headingInline: config.headingInline,
    dehyphenate: config.normalizeHyphens ? dictionaryJoiner(words) : undefined,
  },
  warn,
);
checkSubsections(items, warn);
if (config.arrangement) {
  const a = raw.findIndex((l) => l.includes(config.arrangement?.after ?? ''));
  const b = raw.findIndex((l, i) => i > a && l.includes(config.arrangement?.before ?? ''));
  if (a < 0 || b < 0) throw new Error('arrangement markers not found');
  const rows = raw.slice(a + 1, b).filter((l) => l.trim());
  const TOKEN = /(?:^|(?<=\s{2}))(\d{1,3})\.\s+/g;
  const hist = new Map<number, number>();
  for (const r of rows) for (const m of r.matchAll(TOKEN)) hist.set(m.index, (hist.get(m.index) ?? 0) + 1);
  const cols = [...hist].filter(([, n]) => n >= 3).map(([i]) => i).sort((x, y) => x - y);
  const headings = new Map<number, string>();
  const lastIn: (number | undefined)[] = cols.map(() => undefined);
  const colOf = (idx: number) => cols.reduce((c, start, i) => (idx >= start ? i : c), 0);
  for (const r of rows) {
    const tokens = [...r.matchAll(TOKEN)].filter((m) => cols.includes(m.index));
    const cuts = tokens.map((m) => m.index);
    // text of each column on this row
    const parts: { col: number; text: string; num?: number }[] = [];
    if (tokens.length) {
      tokens.forEach((m, k) => {
        const end = cuts[k + 1] ?? r.length;
        parts.push({ col: colOf(m.index), num: Number(m[1]), text: r.slice(m.index + m[0].length, end).trim() });
      });
    }
    // continuation text on a row that also holds numbers sits at the column's text offset
    const used = new Set(tokens.map((m) => colOf(m.index)));
    for (const g of r.matchAll(/\S+(?: \S+)*/g)) {
      const col = colOf(g.index);
      if (tokens.some((m) => g.index >= m.index && g.index < (cuts[cuts.indexOf(m.index) + 1] ?? r.length))) continue;
      parts.push({ col, text: g[0].trim() });
    }
    for (const p of parts) {
      if (p.num !== undefined) {
        headings.set(p.num, p.text);
        lastIn[p.col] = p.num;
      } else {
        const n = lastIn[p.col];
        if (n === undefined) throw new Error(`arrangement: stray text "${p.text}"`);
        headings.set(n, `${headings.get(n)} ${p.text}`);
      }
    }
    void used;
  }
  for (const item of items) {
    if (item.kind === 'section') item.section.heading = (headings.get(item.section.number) ?? '').replace(/\s+/g, ' ').replace(/\.$/, '').trim();
  }
}

const sections = items.filter((i) => i.kind === 'section');
const last = sections.at(-1);
if (last?.kind !== 'section' || last.section.number !== config.lastSection) {
  for (const w of warnings.slice(0, 15)) console.error('  ' + w);
  throw new Error(`expected to end at section ${config.lastSection}, ended at ${last?.kind === 'section' ? last.section.number : 'none'}`);
}
for (const item of sections) {
  if (item.kind === 'section' && !item.section.heading) warn(`s.${item.section.number}: no marginal note`);
  if (item.kind === 'section' && !item.section.lines.length) warn(`s.${item.section.number}: empty`);
}

let out = renderCorpus(config.meta, items);
for (const fix of config.fixes ?? []) {
  const count = out.split(fix.find).length - 1;
  if (count !== 1) throw new Error(`fix must match exactly once, matched ${count}: "${fix.find}"`);
  out = out.replace(fix.find, fix.replace);
}
await writeFile(outPath, out);
console.log(`${sections.length} sections, ${config.fixes?.length ?? 0} fixes, ${warnings.length} warnings`);
for (const w of warnings) console.log('  ' + w);
