// Scanned statute: render pages (`pdftoppm -r 300 -gray -png`), OCR them with
// tools/extract/ocr.swift into a TSV, then
//   node tools/extract/ocr-layout.ts pages.tsv config.json out.md
// OCR mistakes are never corrected silently. Every correction is an entry in
// the config's "fixes" list, made after reading the page image, and must match
// the output exactly once.

import { readFile, writeFile } from 'node:fs/promises';
import { applyAlterations, buildItems, checkSubsections, dictionaryJoiner, renderCorpus, type Alteration, type LayoutLine } from './lib.ts';

interface Config {
  meta: Record<string, string>;
  /** Text of the row after which the body starts, and of the row that ends it. */
  start: string;
  end: string;
  /** Page header and footer bands, as fractions of page height. */
  yMin: number;
  yMax: number;
  /** Fragments starting right of this (fraction of page width, after the page offset) are marginal notes. */
  marginX: number;
  /** Labels indented at least this far are roman sub-paragraphs, where OCR reads "i" as "1". */
  romanX: number;
  headingInline: boolean;
  division: string;
  /** The line under a division heading is its title: "CHAPTER IV" over "Fundamental rights". */
  divisionTitle?: boolean;
  /** A section heading that runs over a line continues at the left edge, above an indented first paragraph. */
  headingWraps?: boolean;
  firstSection: number;
  lastSection: number;
  /** Character columns per page width for indents. Default 150; a gazette whose first-line indent is just over 6 columns needs 100. */
  columns?: number;
  /**
   * 'commonest' takes the page's left edge from the commonest full-width line, for scans with stray marks left of the margin.
   * A number is the left edge itself (fraction of page width), for a scan whose pages all sit alike and whose section
   * numbers hang left of the body.
   */
  leftEdge?: 'commonest' | number;
  /** A gazette prints the notes of its even pages left of the body: fragments that end before the body starts are notes too. */
  marginLeft?: boolean;
  /** The first row of every page is its running header (page number, Act number, short title) and is dropped. */
  headerRow?: boolean;
  /** Body rows matching one of these are dropped: sub-headings printed between sections. */
  drop?: string[];
  /** Corrections to the OCR rows themselves, for a misread section number that would stop the numbering check. */
  preFixes?: { find: string; replace: string; why: string }[];
  fixes: { find: string; replace: string; why: string }[];
  /** Amending Acts applied to the corrected text, each read from its own source file. */
  alterations?: Alteration[];
}

interface Fragment { page: string; x: number; y: number; w: number; text: string }

const [tsvPath, configPath, outPath] = process.argv.slice(2);
if (!tsvPath || !configPath || !outPath) {
  console.error('usage: ocr-layout.ts <pages.tsv> <config.json> <out.md>');
  process.exit(2);
}
const config = JSON.parse(await readFile(configPath, 'utf8')) as Config;
const warnings: string[] = [];
const warn = (msg: string) => warnings.push(msg);
const columns = config.columns ?? 150;
const drop = (config.drop ?? []).map((d) => new RegExp(d));

let tsv = await readFile(tsvPath, 'utf8');
for (const fix of config.preFixes ?? []) {
  const count = tsv.split(fix.find).length - 1;
  if (count !== 1) throw new Error(`preFix must match exactly once, matched ${count}: "${fix.find}"`);
  tsv = tsv.replace(fix.find, fix.replace);
}

const byPage = new Map<string, Fragment[]>();
for (const row of tsv.split('\n')) {
  const [page, x, y, w, , , text] = row.split('\t');
  if (!page || text === undefined) continue;
  const f = { page, x: Number(x), y: Number(y), w: Number(w), text };
  if (f.y < config.yMin || f.y > config.yMax) continue;
  byPage.set(page, [...(byPage.get(page) ?? []), f]);
}

const lines: LayoutLine[] = [];
for (const page of [...byPage.keys()].sort()) {
  let fragments = (byPage.get(page) ?? []).sort((a, b) => a.y - b.y);
  if (config.headerRow) {
    const top = fragments[0]?.y ?? 0;
    const header = fragments.filter((f) => f.y - top < 0.012);
    // A header is a few short pieces; a full line here means the header was not read and the body starts the page.
    if (header.every((f) => f.w < 0.35)) fragments = fragments.filter((f) => !header.includes(f));
    else warn(`${page}: first row is not a running header: "${header.map((f) => f.text).join(' ').slice(0, 60)}"`);
  }
  // Odd and even pages sit at different offsets; full-width lines mark the body's left edge.
  const wide = fragments.filter((f) => f.w > 0.5).map((f) => f.x);
  let offset = wide.length ? Math.min(...wide) : 0;
  if (typeof config.leftEdge === 'number') offset = config.leftEdge;
  if (config.leftEdge === 'commonest') {
    // Bins of 1% of page width; the fullest wins, the leftmost on a tie.
    const bins = new Map<number, number[]>();
    for (const x of wide) bins.set(Math.round(x * 100), [...(bins.get(Math.round(x * 100)) ?? []), x]);
    const best = [...bins.entries()].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0];
    offset = best ? Math.min(...best[1]) : 0;
  }
  const rows: Fragment[][] = [];
  for (const f of fragments) {
    const row = rows.at(-1);
    if (row && Math.abs(f.y - (row[0]?.y ?? 0)) < 0.007) row.push(f);
    else rows.push([f]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    const isNote = (f: Fragment) => f.x - offset >= config.marginX || (config.marginLeft === true && f.x + f.w < offset - 0.005);
    const body = row.filter((f) => !isNote(f));
    // Two lines of a note can fall in one row, since a note's lines are closer together than the body's: top to bottom.
    const margin = row.filter(isNote).sort((a, b) => (Math.abs(a.y - b.y) < 0.003 ? a.x - b.x : a.y - b.y)).map((f) => f.text).join(' ');
    const first = body[0];
    if (!first) {
      lines.push({ indent: 0, text: '', margin });
      continue;
    }
    const x = first.x - offset;
    let text = body.map((f) => f.text).join(' ');
    if (drop.some((d) => d.test(text))) continue;
    text = normaliseLabel(text, x, `${page}`);
    // A label and its text are separate OCR fragments; the second one marks the text's left edge.
    const second = /^[({\[]?[0-9A-Za-z¡!|]{1,4}\)$/.test(first.text) ? body[1] : undefined;
    const textX = second ? second.x - offset : x;
    lines.push({ indent: Math.round(x * columns), textIndent: Math.round(textX * columns), text, margin: margin || undefined });
  }
}

function normaliseLabel(text: string, x: number, where: string): string {
  const m = /^[({\[]?([0-9A-Za-z¡!|]{1,4})\)\s*/.exec(text);
  if (!m) return text;
  let label = m[1] ?? '';
  const rest = text.slice(m[0].length);
  if (x >= config.romanX) {
    const roman = label.replace(/[1lI¡!|]/g, 'i');
    if (/^[ivx]+$/.test(roman)) label = roman;
    else warn(`${where}: unreadable sub-paragraph label "${m[0].trim()}" before "${rest.slice(0, 40)}"`);
  }
  if (!text.startsWith('(')) warn(`${where}: restored "(" on label "${label})" before "${rest.slice(0, 40)}"`);
  return `(${label}) ${rest}`.trim();
}

const from = lines.findIndex((l) => l.text === config.start);
const to = lines.findIndex((l, i) => i > from && l.text === config.end);
if (from < 0 || to < 0) throw new Error('start or end marker not found');

let words = new Set<string>();
try {
  words = new Set((await readFile('/usr/share/dict/words', 'utf8')).toLowerCase().split('\n'));
} catch {
  warn('no system dictionary: words broken across lines keep their hyphen');
}

const items = buildItems(
  lines.slice(from + 1, to),
  {
    firstSection: config.firstSection,
    division: new RegExp(config.division),
    divisionTitle: config.divisionTitle,
    headingWraps: config.headingWraps,
    dedentBelow: 'text',
    headingInline: config.headingInline,
    dehyphenate: dictionaryJoiner(words),
  },
  warn,
);
checkSubsections(items, warn);

// Paragraph labels must run (a), (b), (c) ... within a subsection.
for (const item of items) {
  if (item.kind !== 'section') continue;
  let expected = 'a';
  for (const line of item.section.lines) {
    if (/^\(\d+\)/.test(line)) expected = 'a';
    const m = /^\(([a-z])\)/.exec(line);
    if (m && !/^\((i|v|x)\)/.test(line)) {
      if (m[1] !== expected) warn(`s.${item.section.number}: paragraph (${m[1]}) where (${expected}) was expected: "${line.slice(0, 50)}"`);
      expected = String.fromCharCode((m[1] ?? 'a').charCodeAt(0) + 1);
    } else if (!m && !/^\(/.test(line) && /[;:-] ?(or|and)?$/.test(item.section.lines[item.section.lines.indexOf(line) - 1] ?? '')) {
      warn(`s.${item.section.number}: line may have lost its label: "${line.slice(0, 50)}"`);
    }
  }
}

const sections = items.filter((i) => i.kind === 'section');
const last = sections.at(-1);
if (last?.kind !== 'section' || last.section.number !== config.lastSection) {
  for (const w of warnings) console.error('  ' + w);
  throw new Error(`expected to end at section ${config.lastSection}, ended at ${last?.kind === 'section' ? last.section.number : 'none'}`);
}

let out = renderCorpus(config.meta, items);
for (const fix of config.fixes) {
  const count = out.split(fix.find).length - 1;
  if (count !== 1) throw new Error(`fix must match exactly once, matched ${count}: "${fix.find}"`);
  out = out.replace(fix.find, fix.replace);
}
// Amending Acts are applied last, to the corrected text.
out = applyAlterations(out, config.alterations ?? []);
await writeFile(outPath, out);
console.log(`${sections.length} sections, ${config.fixes.length} fixes, ${warnings.length} warnings`);
for (const w of warnings) console.log('  ' + w);
