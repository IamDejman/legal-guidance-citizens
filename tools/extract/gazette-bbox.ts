// Gazette PDF with a text layer whose marginal notes alternate sides (right on recto pages,
// left on verso pages), so a single margin column cannot separate them. Page geometry comes
// from `pdftotext -bbox-layout act.pdf act.html`, then
//   node tools/extract/gazette-bbox.ts act.html config.json out.md
// A page is verso when its running head carries the page number ("A 202") at the left.
// config.json: { "meta": {...}, "start": "ENACTED by", "end": "SCHEDULES", "firstSection": 1,
//   "lastSection": 870, "division": regex, "geometry": { "headerY", "rectoBodyX", "versoBodyX",
//   "rectoMarginX", "versoMarginMaxX", "indentUnit" }, "dropMargin": [regex...], "fixes": [...] }
// Text is only regrouped. Citation notes in the margin ("Cap. I 24, LFN, 2004.") are dropped from
// the section heading when they match a dropMargin pattern; nothing is added or retyped.

import { readFile, writeFile } from 'node:fs/promises';
import { buildItems, checkSubsections, dictionaryJoiner, renderCorpus, type LayoutLine } from './lib.ts';

interface Config {
  meta: Record<string, string>;
  start: string;
  end: string;
  firstSection: number;
  lastSection: number;
  division: string;
  /** 1-based PDF pages whose body text is printed mirrored; their glyphs are read right to left. */
  mirroredPages?: number[];
  geometry: { headerY: number; rectoBodyX: number; versoBodyX: number; rectoMarginX: number; versoMarginMaxX: number; indentUnit: number; mirrorRightX?: number; mirrorMarginMaxX?: number; spaceGap?: number };
  /** A margin line matching one of these starts a citation note, dropped with its wrapped lines. */
  dropMargin?: string[];
  /** A whole marginal note matching one of these ("Second Schedule.") is a cross-reference, not a heading. */
  dropNotes?: string[];
  /** Words that are prefixes of hyphenated compounds, so a hyphen after them at a note's line end is real. */
  hyphenPrefixes?: string[];
  /** Text artefacts of the PDF's text layer replaced before parsing (italic letters printed with a gap). */
  textFixes?: { find: string; replace: string; why: string }[];
  fixes?: { find: string; replace: string; why: string }[];
}

const [htmlPath, configPath, outPath] = process.argv.slice(2);
if (!htmlPath || !configPath || !outPath) {
  console.error('usage: gazette-bbox.ts <bbox.html> <config.json> <out.md>');
  process.exit(2);
}
const config = JSON.parse(await readFile(configPath, 'utf8')) as Config;
const g = config.geometry;
const warnings: string[] = [];
const warn = (msg: string) => warnings.push(msg);
let words = new Set<string>();
try {
  words = new Set((await readFile('/usr/share/dict/words', 'utf8')).toLowerCase().split('\n'));
} catch {
  warn('no system dictionary: words broken across lines keep their hyphen');
}
const dehyphenate = dictionaryJoiner(words);
// Joins marginal-note lines; a hyphen at a line end is dropped only when the halves form one word.
const joinNote = (left: string, right: string): string => {
  const broken = /([A-Za-z]+)-$/.exec(left);
  const next = /^([a-z]+)/.exec(right);
  if (broken && next) {
    // Real hyphens ("re-registration", "non-voting") also fall at a line end; prefixes listed in the config keep theirs.
    const keep = (config.hyphenPrefixes ?? []).includes((broken[1] ?? '').toLowerCase());
    const joined = keep ? null : dehyphenate(broken[1] ?? '', next[1] ?? '');
    return joined === null ? left + right : left.slice(0, -1 - (broken[1] ?? '').length) + joined + right.slice((next[1] ?? '').length);
  }
  return /-$/.test(left) ? left + right : left + ' ' + right;
};
const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');

interface Frag { x0: number; x1: number; y: number; text: string; words: { x0: number; x1: number; t: string }[]; /** Points from the body's left edge, when not simply x0 minus the page's body edge. */ ind?: number }
const html = await readFile(htmlPath, 'utf8');
const pages = html.split('<page ').slice(1);
const lines: LayoutLine[] = [];
const dropRes = (config.dropMargin ?? []).map((r) => new RegExp(r));
const dropNoteRes = (config.dropNotes ?? []).map((r) => new RegExp(r));

pages.forEach((page, pageIndex) => {
  const frags: Frag[] = [];
  for (const m of page.matchAll(/<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([\s\S]*?)<\/line>/g)) {
    const words = [...(m[4] ?? '').matchAll(/xMin="([\d.]+)"[^>]*xMax="([\d.]+)"[^>]*>([^<]*)<\/word>/g)].map((w) => ({ x0: Number(w[1]), x1: Number(w[2]), t: decode(w[3] ?? '') }));
    frags.push({ x0: Number(m[1]), x1: Number(m[3]), y: Number(m[2]), text: words.map((w) => w.t).join(' ').replace(/\s+/g, ' ').trim(), words });
  }
  const head = frags.filter((f) => f.y < g.headerY);
  const mirrored = config.mirroredPages?.includes(pageIndex + 1) ?? false;
  const verso = mirrored || head.some((f) => /^A ?\d+$/.test(f.text) && f.x0 < 200);
  const recto = head.some((f) => /^A ?\d+$/.test(f.text) && f.x0 >= 200);
  if (!mirrored && verso === recto) {
    warn(`page ${pageIndex + 1}: cannot tell recto from verso`);
    return;
  }
  const inMargin = (w: { x0: number; x1: number }) => (verso ? w.x1 <= (mirrored ? g.mirrorMarginMaxX ?? g.versoMarginMaxX : g.versoMarginMaxX) : w.x0 >= g.rectoMarginX);
  // A text line can run from the body into the margin note beside it: split it by word position.
  const rest: Frag[] = [];
  for (const f of frags) {
    if (f.y < g.headerY) continue;
    for (const side of [true, false]) {
      const words = f.words.filter((w) => inMargin(w) === side);
      if (!words.length) continue;
      const text = words.map((w) => w.t).join(' ').replace(/\s+/g, ' ').trim();
      if (text) rest.push({ x0: Math.min(...words.map((w) => w.x0)), x1: Math.max(...words.map((w) => w.x1)), y: f.y, text, words });
    }
  }
  const isMargin = (f: Frag) => inMargin(f);
  if (mirrored) {
    // Glyphs come in reverse order, one per word entry: read them right to left and put a space
    // where the gap between neighbours is wider than a letter gap.
    for (const f of rest) {
      if (isMargin(f)) continue;
      const glyphs = [...f.words].sort((a, b) => b.x0 - a.x0);
      let text = '';
      glyphs.forEach((w, i) => {
        const prev = glyphs[i - 1];
        if (prev && prev.x0 - w.x1 > (g.spaceGap ?? 1)) text += ' ';
        text += w.t;
      });
      f.text = text.replace(/\s+/g, ' ').trim();
      f.ind = (g.mirrorRightX ?? 492.3) - f.x1;
    }
  }
  const body = rest.filter((f) => !isMargin(f)).sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const margin = rest.filter(isMargin).sort((a, b) => a.y - b.y);
  const bodyX = verso ? g.versoBodyX : g.rectoBodyX;

  const rows: { y: number; parts: Frag[]; note: string[] }[] = [];
  for (const f of body) {
    const row = rows.at(-1);
    if (row && Math.abs(f.y - row.y) < 3) row.parts.push(f);
    else rows.push({ y: f.y, parts: [f], note: [] });
  }
  if (!rows.length) return;

  // Group margin lines into notes, then attach each note whole to the row nearest its first line.
  const notes: Frag[][] = [];
  for (const f of margin) {
    const last = notes.at(-1)?.at(-1);
    // A note ends at a full stop or at a gap wider than the note's own line spacing.
    if (last && f.y - last.y < 12.4 && !/\.$/.test(last.text)) notes.at(-1)?.push(f);
    else notes.push([f]);
  }
  for (const note of notes) {
    // Citation notes: from a matching line to the line that closes it, never into a following heading note.
    const kept: string[] = [];
    let dropping = false;
    for (const f of note) {
      if (dropRes.some((r) => r.test(f.text))) dropping = true;
      if (dropping) {
        if (/\d{4}\.$/.test(f.text)) dropping = false;
        continue;
      }
      kept.push(f.text);
    }
    if (!kept.length || dropNoteRes.some((r) => r.test(kept.join(' ')))) continue;
    const first = note[0] as Frag;
    let best = rows[0] as (typeof rows)[number];
    for (const r of rows) if (Math.abs(r.y - first.y) < Math.abs(best.y - first.y)) best = r;
    best.note.push(kept.reduce(joinNote));
  }

  for (const r of rows) {
    const parts = r.parts.sort((a, b) => a.x0 - b.x0);
    let text = parts.map((p) => p.text).join(' ').replace(/\s+/g, ' ');
    // Small capitals come out as "P ART A—C ORPORATE": a lone capital and the rest of its word.
    if (!/[a-z]/.test(text)) text = text.replace(/(^|[ —])([A-Z]) (?=[A-Z]{2})/g, '$1$2');
    for (const fix of config.textFixes ?? []) text = text.split(fix.find).join(fix.replace);
    const first = parts[0] as Frag;
    const indent = Math.round((first.ind ?? first.x0 - bodyX) / g.indentUnit);
    lines.push({ indent, text, margin: r.note.join(' ') || undefined });
  }
});

const from = lines.findIndex((l) => l.text.includes(config.start));
const to = lines.findIndex((l, i) => i > from && l.text.startsWith(config.end));
if (from < 0 || to < 0) throw new Error('start or end marker not found');
const crossHeadings: string[] = [];
const body = lines.slice(from + 1, to).filter((l) => {
  // Centred small-capital cross-headings sit between sections and belong to none of them.
  if (/[a-z]/.test(l.text) || new RegExp(config.division).test(l.text) || !/[A-Z]/.test(l.text)) return true;
  crossHeadings.push(l.text);
  return false;
}).map((l) => ({
  ...l,
  // "1.—(1)" opens a section whose first subsection follows; the dash only joins the two labels.
  text: l.text.replace(/^(\d+)\.\s?[—–-]\s?\(/, '$1. ('),
}));

// A subsection label opens a line indented like the other first lines; a "(3)" at the left edge
// or one step in is a cross-reference that happened to wrap ("sections 388 (1) and / (3) of this Act").
const merged: LayoutLine[] = [];
const wraps: string[] = [];
for (const l of body) {
  const prev = merged.at(-1);
  if (prev && /^\(\d+[A-Z]?\)/.test(l.text) && l.indent < 3 && prev.text && !/[.;:—]$/.test(prev.text)) {
    wraps.push(`${prev.text.slice(-30)} | ${l.text.slice(0, 30)}`);
    prev.text += ' ' + l.text;
    if (l.margin) prev.margin = [prev.margin, l.margin].filter(Boolean).join(' ');
    continue;
  }
  merged.push({ ...l });
}
const items = buildItems(
  merged,
  { firstSection: config.firstSection, division: new RegExp(config.division), dedentBelow: 'label' },
  warn,
);
checkSubsections(items, warn);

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
console.log(`${crossHeadings.length} cross-headings dropped, ${wraps.length} wrapped cross-references rejoined`);
if (process.env.GAZETTE_DEBUG) {
  for (const w of wraps) console.log('  wrap: ' + w);
  for (const c of crossHeadings) console.log('  cross-heading: ' + c);
}
console.log(`${sections.length} sections, ${config.fixes?.length ?? 0} fixes, ${warnings.length} warnings`);
for (const w of warnings) console.log('  ' + w);
