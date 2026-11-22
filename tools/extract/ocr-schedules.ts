// The Schedules of a scanned statute, written after the sections of its corpus file:
//   node tools/extract/ocr-schedules.ts schedules.tsv config.json corpus/ng/act.md
// The rows come from tools/extract/ocr.swift, read with --bands so that short lines and paragraph labels are kept.
// The corpus file's sections are left as they are; its front matter is written again from the config, and anything
// from its first Schedule heading on is replaced. As in ocr-layout.ts, no OCR mistake is corrected silently: every
// correction is an entry in the config's `schedules.fixes`, made after reading the page image, and must match once.
//
// A unit is a Schedule, a Part of it, or a lettered head inside a Part ("F. Independent National Electoral
// Commission"). Each unit that carries text becomes one heading, "## THIRD SCHEDULE PART I F. Title", whose title
// joins the titles of the Schedule, the Part and the head with " - ".

import { readFile, writeFile } from 'node:fs/promises';
import { applyAlterations, dictionaryJoiner, join, type Alteration } from './lib.ts';

interface Fix { find: string; replace: string; why: string }

interface Table {
  /** The row of column names that opens the table, as a pattern over the row's text. */
  header: string;
  /** Where the second and each later column starts, as a fraction of page width right of the body's left edge. */
  columns: number[];
}

interface Config {
  meta: Record<string, string>;
  yMin: number;
  yMax: number;
  schedules: {
    /** Text of the row after which the Schedules start, and of the row that ends them. */
    start: string;
    end: string;
    /** Rows matching one of these are dropped: bracketed source notes, "-continued" heads, column names of a list. */
    drop?: string[];
    tables?: Table[];
    /** Corrections to the OCR rows themselves, for a misread head that would break the structure. */
    preFixes?: Fix[];
    fixes: Fix[];
    /** Amending Acts applied to the corrected Schedules, each read from its own source file. */
    alterations?: Alteration[];
  };
}

interface Fragment { x: number; y: number; w: number; h: number; text: string }
interface Unit { schedule: string; part: string; head: string; titles: [string, string, string]; lines: string[] }

const ORDINALS = ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH', 'SEVENTH', 'EIGHTH', 'NINTH', 'TENTH'];
/**
 * Two lines of one paragraph lie closer than TIGHT, middle to middle, as a share of the page height; two paragraphs
 * lie further apart than GAP. Between the two the gap does not settle it, and the line's own shape does.
 */
const BLANK = '........';
const TIGHT = 0.016;
const GAP = 0.0185;
const LABEL = /^(\(?[0-9A-Za-z]{1,4}\)|\d{1,3}[A-Z]?\.)(\s|$)/;
const STOP = /([.;:,—–-]|[;,] (and|or))$/;
/** "7. Federal Character Commission": a numbered line with no stop is the heading of the paragraph under it. */
const PARAGRAPH_HEADING = /^\d+[A-Z]?\. [^.;:]*$/;
const HEAD = /^([A-Z]{1,2})\. (.+)$/;
const CROSS_REF_TAIL = /\b(sub-?paragraphs?|paragraphs?|sub-?sections?|sections?|items?)$/i;

const [tsvPath, configPath, corpusPath] = process.argv.slice(2);
if (!tsvPath || !configPath || !corpusPath) {
  console.error('usage: ocr-schedules.ts <schedules.tsv> <config.json> <corpus.md>');
  process.exit(2);
}
const config = JSON.parse(await readFile(configPath, 'utf8')) as Config;
const sc = config.schedules;
const warnings: string[] = [];
const warn = (msg: string) => warnings.push(msg);
const drop = (sc.drop ?? []).map((d) => new RegExp(d));
const tables = (sc.tables ?? []).map((t) => ({ header: new RegExp(t.header), columns: t.columns }));

let tsv = await readFile(tsvPath, 'utf8');
for (const fix of sc.preFixes ?? []) {
  const count = tsv.split(fix.find).length - 1;
  if (count !== 1) throw new Error(`preFix must match exactly once, matched ${count}: "${fix.find}"`);
  tsv = tsv.replace(fix.find, () => fix.replace);
}

const byPage = new Map<string, Fragment[]>();
for (const row of tsv.split('\n')) {
  const [page, x, y, w, h, , text] = row.split('\t');
  if (!page || text === undefined) continue;
  const f = { x: Number(x), y: Number(y), w: Number(w), h: Number(h), text };
  if (f.y < config.yMin || f.y > config.yMax) continue;
  byPage.set(page, [...(byPage.get(page) ?? []), f]);
}
const pages = [...byPage.keys()].sort();

// Odd and even pages sit at different offsets, and all the pages on one side of the sheet sit alike. Full lines mark
// the body's two edges; a page of table rows has none, so each side takes the middle value of its pages.
const median = (ns: number[]): number => [...ns].sort((a, b) => a - b)[Math.floor(ns.length / 2)] ?? 0;
const side = (page: string): number => Number(/(\d+)/.exec(page)?.[1] ?? 0) % 2;
const edges = [0, 1].map((s) => {
  const full = pages.filter((p) => side(p) === s).map((p) => (byPage.get(p) ?? []).filter((f) => f.w > 0.6)).filter((fs) => fs.length >= 3);
  return { left: median(full.map((fs) => Math.min(...fs.map((f) => f.x)))), right: median(full.map((fs) => median(fs.map((f) => f.x + f.w)))) };
});

let words = new Set<string>();
try {
  words = new Set((await readFile('/usr/share/dict/words', 'utf8')).toLowerCase().split('\n'));
} catch {
  warn('no system dictionary: words broken across lines keep their hyphen');
}
const dehyphenate = dictionaryJoiner(words);

const units: Unit[] = [];
let unit: Unit | null = null;
const open = (schedule: string, part: string, head: string, titles: [string, string, string]): Unit => {
  const opened: Unit = { schedule, part, head, titles, lines: [] };
  units.push(opened);
  return opened;
};

let started = false;
let ended = false;
/** The table being read, and its rows. */
let table: { columns: number[]; header: RegExp; rows: string[][] } | null = null;
/** The title a centred row may still add to: 0 the Schedule's, 1 the Part's, 2 the head's. */
let titleSlot = -1;
/** Lines joined to the paragraph before them although the gap or a short line said otherwise. */
let carried = 0;
let prev: { page: string; y: number; kind: 'head' | 'title' | 'centre' | 'body' | 'table'; short?: boolean } | null = null;

const closeTable = (): void => {
  if (table && unit) unit.lines.push(...table.rows.map((r) => r.join(' | ')));
  table = null;
};

for (const page of pages) {
  if (ended) break;
  const { left, right } = edges[side(page)] ?? { left: 0, right: 1 };
  const centre = (left + right) / 2;
  const rows: Fragment[][] = [];
  for (const f of (byPage.get(page) ?? []).sort((a, b) => a.y - b.y)) {
    if (f.x > right + 0.01) {
      if (started) warn(`${page}: dropped "${f.text}", read right of the body`);
      continue;
    }
    const row = rows.at(-1);
    if (row && Math.abs(f.y - (row[0]?.y ?? 0)) < 0.007) row.push(f);
    else rows.push([f]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    const first = row[0];
    const last = row.at(-1);
    if (!first || !last) continue;
    const text = row.map((f) => f.text).join(' ');
    if (!started) {
      started = text === sc.start;
      continue;
    }
    if (text === sc.end) {
      ended = true;
      break;
    }
    if (drop.some((d) => d.test(text))) continue;
    // A line is placed by the middle of its longest piece: the top of a line moves with its capitals.
    const longest = row.reduce((a, b) => (b.w > a.w ? b : a));
    const y = longest.y + longest.h / 2;
    const gap = prev && prev.page === page ? y - prev.y : Number.NaN;
    const mid = (first.x + last.x + last.w) / 2;
    // A heading stands clear of the paragraph above it: an indented last line that happens to sit in the middle of
    // the page lies close under its paragraph, or opens a page while the paragraph is still unfinished.
    const lastLine = unit?.lines.at(-1) ?? '';
    const inParagraph = prev?.kind === 'body' && (Number.isNaN(gap) ? !/[.;:—–]$/.test(lastLine) : gap < GAP);
    const centred = Math.abs(mid - centre) < 0.03 && first.x - left > 0.06 && right - (last.x + last.w) > 0.06 && !LABEL.test(text) && (!inParagraph || HEAD.test(text));
    const where = `${page} "${text.slice(0, 50)}"`;

    const schedule = /^([A-Z]+) SCHEDULE$/i.exec(text);
    if (schedule && ORDINALS.includes((schedule[1] ?? '').toUpperCase())) {
      closeTable();
      const name = (schedule[1] ?? '').toUpperCase();
      const expected = ORDINALS[unit ? ORDINALS.indexOf(unit.schedule) + 1 : 0];
      if (name !== expected) warn(`${where}: the ${expected} Schedule was expected`);
      unit = open(name, '', '', ['', '', '']);
      titleSlot = 0;
      prev = { page, y, kind: 'head' };
      continue;
    }
    if (!unit) throw new Error(`${where}: text before the first Schedule heading`);

    // "PARTI" and "PART !II" are the scan's "PART I" and "PART III".
    const part = /^PART ?([IVX!1l]+)$/.exec(text);
    if (part) {
      closeTable();
      unit = open(unit.schedule, (part[1] ?? '').replace(/[!1l]/g, 'I'), '', [unit.titles[0], '', '']);
      titleSlot = 1;
      prev = { page, y, kind: 'head' };
      continue;
    }

    const opens = tables.find((t) => t.header.test(text));
    if (opens) {
      // A table that runs over a page prints its column names again.
      if (table?.header !== opens.header) {
        closeTable();
        table = { ...opens, rows: [] };
        addToTable(table, row, left, true);
      }
      titleSlot = -1;
      prev = { page, y, kind: 'table' };
      continue;
    }
    // A table ends at the next Part or Schedule heading.
    if (table) {
      addToTable(table, row, left, false);
      prev = { page, y, kind: 'table' };
      continue;
    }

    // The row under a Schedule or Part heading is its title even when it fills the line.
    if (centred || (prev?.kind === 'head' && !LABEL.test(text))) {
      closeTable();
      const head = HEAD.exec(text);
      if (head) {
        const before = units.filter((u) => u.schedule === unit?.schedule && u.part === unit.part && u.head).at(-1)?.head;
        const expected = before ? next(before) : 'A';
        if (head[1] !== expected) warn(`${where}: head ${expected} was expected`);
        unit = open(unit.schedule, unit.part, head[1] ?? '', [unit.titles[0], unit.titles[1], head[2] ?? '']);
        titleSlot = 2;
        prev = { page, y, kind: 'head' };
        continue;
      }
      // The first centred row under a Schedule or Part heading is its title; a row close under a title carries it on.
      const slot = unit.titles[titleSlot];
      if (slot !== undefined && unit.lines.length === 0 && (slot === '' ? prev?.kind === 'head' : prev?.kind !== 'centre' && gap < GAP)) {
        unit.titles[titleSlot] = slot ? join(slot, text, dehyphenate) : text;
        prev = { page, y, kind: 'title' };
        continue;
      }
      // Any other centred row is a sub-heading inside the unit, on a line of its own; one close under it carries it on.
      titleSlot = -1;
      const above = unit.lines.at(-1);
      if (prev?.kind === 'centre' && gap < TIGHT && above !== undefined) unit.lines[unit.lines.length - 1] = join(above, text, dehyphenate);
      else unit.lines.push(text);
      prev = { page, y, kind: 'centre' };
      continue;
    }

    titleSlot = -1;
    const before = unit.lines.at(-1);
    const label = LABEL.test(text);
    let fresh: boolean;
    if (before === undefined || prev?.kind !== 'body') fresh = true;
    else if (Number.isNaN(gap)) {
      // The first row of a page carries on the paragraph the page before left open.
      fresh = label ? !CROSS_REF_TAIL.test(before) : prev.short === true;
      if (!label && fresh) warn(`${where}: taken as a new paragraph at the top of a page`);
    } else if (gap >= GAP) {
      fresh = true;
      if (!label && !prev.short) warn(`${where}: new paragraph after a full line, gap ${gap.toFixed(4)}`);
    } else if (gap < TIGHT) {
      fresh = label && STOP.test(before) && !CROSS_REF_TAIL.test(before);
      if (!fresh && (label || prev.short)) warn(`${where}: carries on the line before, gap ${gap.toFixed(4)}`);
    } else {
      // A paragraph ends on a line that stops short of the right edge, and a new one may open with a label.
      fresh = (label && !CROSS_REF_TAIL.test(before)) || prev.short === true;
      if (!label) warn(`${where}: gap ${gap.toFixed(4)} taken as ${fresh ? 'a new paragraph' : 'the same paragraph'}`);
    }
    // A paragraph does not end on a bare word or in the middle of one: the line after carries it on, whatever the
    // gap, unless the line before is a paragraph's heading.
    if (fresh && before !== undefined && prev?.kind === 'body' && !label && /^[A-Za-z]/.test(text)) {
      const bare = !STOP.test(before) && /[A-Za-z0-9]$/.test(before) && (/^[a-z]/.test(text) || !PARAGRAPH_HEADING.test(before));
      const broken = /[a-z]-$/.test(before) && /^[a-z]/.test(text);
      if (bare || broken) {
        fresh = false;
        carried += 1;
      }
    }
    if (fresh) unit.lines.push(text);
    else unit.lines[unit.lines.length - 1] = join(before ?? '', text, dehyphenate);
    prev = { page, y, kind: 'body', short: right - (last.x + last.w) > 0.03 };
  }
}
closeTable();
if (!started || !ended) throw new Error('start or end marker not found');

/** A table row starts where its first column has text; a row without it carries on the cells above. */
function addToTable(t: { columns: number[]; rows: string[][] }, row: Fragment[], left: number, header: boolean): void {
  const cells: string[] = t.columns.map(() => '').concat('');
  for (const f of row) {
    const col = t.columns.filter((c) => f.x - left >= c - 0.01).length;
    cells[col] = cells[col] ? `${cells[col]} ${f.text}` : f.text;
  }
  const above = t.rows.at(-1);
  if (cells[0] || header || !above || t.rows.length === 1) {
    t.rows.push(cells);
    return;
  }
  cells.forEach((cell, i) => {
    if (cell) above[i] = above[i] ? join(above[i] ?? '', cell, dehyphenate) : cell;
  });
}

/** The head after "A" is "B"; after "Z", "AA". */
function next(head: string): string {
  const last = head.charCodeAt(head.length - 1);
  return last < 90 ? head.slice(0, -1) + String.fromCharCode(last + 1) : 'A'.repeat(head.length + 1);
}

// A line that introduces paragraphs ends in a dash, which is read as one hyphen, two, or a hyphen and a dot: a
// paragraph never ends in a broken word.
let dashes = 0;
for (const u of units) {
  u.lines.forEach((line, i) => {
    const after = u.lines[i + 1];
    if (after === undefined) return;
    if (/[A-Za-z,](--|-\.)$/.test(line) || (/[A-Za-z,]-$/.test(line) && !/^[a-z]/.test(after))) {
      u.lines[i] = line.replace(/(--?|-\.)$/, '—');
      dashes += 1;
    }
  });
}

const kept = units.filter((u, i) => {
  if (u.lines.length) return true;
  const child = units[i + 1];
  if (!child || child.schedule !== u.schedule || (u.part && child.part !== u.part)) warn(`${u.schedule} SCHEDULE ${u.part} ${u.head}: no text`);
  return false;
});
const heading = (u: Unit): string =>
  `## ${u.schedule} SCHEDULE${u.part ? ` PART ${u.part}` : ''}${u.head ? ` ${u.head}` : ''}. ${u.titles.filter(Boolean).join(' - ')}`.trimEnd();
let out = kept.map((u) => `${heading(u)}\n\n${u.lines.join('\n')}\n`).join('\n');

// A blank to be filled in is printed as a row of dots and read with a different count each time: each is written as
// eight dots.
let blanks = 0;
out = out.replace(/[.…](?: ?[.…])+/g, () => {
  blanks += 1;
  return BLANK;
});

for (const fix of sc.fixes) {
  const count = out.split(fix.find).length - 1;
  if (count !== 1) throw new Error(`fix must match exactly once, matched ${count}: "${fix.find}"`);
  out = out.replace(fix.find, () => fix.replace);
}

// Numbered paragraphs run on from one head to the next inside a Part; lettered ones run (a), (b), (c) under each.
// The line above a labelled one ends in a stop or a dash, unless it is a paragraph's heading: a number and no stop.
let scope = '';
let number = 0;
let letter = '';
let above = '';
for (const line of out.split('\n')) {
  if (/^\(/.test(line) && above && !above.startsWith('## ') && !STOP.test(above) && !/^\d+[A-Z]?\. /.test(above)) {
    warn(`${scope}: no stop or dash before "${line.slice(0, 30)}": "${above.slice(-50)}"`);
  }
  above = line;
  const h = /^## ([A-Z]+ SCHEDULE(?: PART [IVX]+)?)/.exec(line);
  if (h) {
    if (h[1] !== scope) number = 0;
    scope = h[1] ?? '';
    letter = '';
    continue;
  }
  const n = /^(\d+)[A-Z]?\. /.exec(line);
  if (n) {
    if (Number(n[1]) !== number + 1 && Number(n[1]) !== 1) warn(`${scope}: paragraph ${n[1]} after ${number}: "${line.slice(0, 50)}"`);
    number = Number(n[1]);
    letter = '';
    continue;
  }
  if (/^\(\d+\)/.test(line)) letter = '';
  const l = /^\(([a-z])\)/.exec(line);
  // "(i)" after "(h)" is a letter; anywhere else it opens a roman list.
  if (l && (!/^[ivx]$/.test(l[1] ?? '') || l[1] === next(letter.toUpperCase()).toLowerCase())) {
    const expected = letter ? next(letter.toUpperCase()).toLowerCase() : 'a';
    if (l[1] !== expected && l[1] !== 'a') warn(`${scope}: paragraph (${l[1]}) where (${expected}) was expected: "${line.slice(0, 50)}"`);
    letter = l[1] ?? '';
  }
}

// Amending Acts are applied last, to the corrected text.
out = applyAlterations(out, sc.alterations ?? []);

const corpus = await readFile(corpusPath, 'utf8');
const bodyFrom = corpus.indexOf('\n---\n', 3);
const bodyTo = corpus.search(/^## [A-Z]+ SCHEDULE\b/m);
if (!corpus.startsWith('---\n') || bodyFrom < 0) throw new Error(`${corpusPath}: no front matter`);
const body = corpus.slice(bodyFrom + 5, bodyTo < 0 ? undefined : bodyTo).trim();
const front = ['---', ...Object.entries(config.meta).map(([key, value]) => `${key}: ${value}`), '---'].join('\n');
await writeFile(corpusPath, `${front}\n\n${body}\n\n${out}`);
console.log(`${kept.length} units in ${new Set(kept.map((u) => u.schedule)).size} Schedules, ${dashes} dashes restored, ${carried} lines carried on, ${blanks} blanks, ${sc.fixes.length} fixes, ${warnings.length} warnings`);
for (const w of warnings) console.log('  ' + w);
