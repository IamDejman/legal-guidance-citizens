// Turns an Act published as a PDF with a text layer into the blocks html-act.ts reads: one to a printed line,
// with whether the line is bold, italic or centred. The input is what poppler writes for the file with
//   pdftohtml -xml -i -stdout <file.pdf>
// which gives every run of text its place on the page and its font. Nothing is added or reworded: runs on one
// line are joined in reading order, page numbers and running heads are left out, and the Act's title, when it
// runs over more than one line, becomes one block.

import { decode, type Block } from './html-blocks.ts';

interface Run { left: number; right: number; top: number; height: number; text: string; bold: boolean; italic: boolean }
interface Line { page: number; top: number; left: number; right: number; height: number; pageHeight: number; runs: Run[]; block: Block }

const plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');
/** One space between words, and the plain hyphen for the two hyphen characters a PDF can carry instead (U+2010, U+2011). */
const tidy = (text: string): string => text.replace(/[\u2010\u2011]/g, '-').replace(/\s+/g, ' ').trim();
const attr = (tag: string, name: string): number => Number(new RegExp(`\\b${name}="(-?[0-9.]+)"`).exec(tag)?.[1] ?? NaN);
const PAGE_NUMBER = /^(?:-\s*)?(?:page\s*)?\d{1,4}(?:\s*of\s*\d{1,4})?(?:\s*-)?(?:\s*\|\s*p\s*a\s*g\s*e)?$/i;
const TOP = 0.08;
const BOTTOM = 0.91;

function toBlock(runs: Run[]): Block {
  let text = '';
  let lead = '';
  let leadOpen = true;
  let chars = 0;
  let bold = 0;
  let italic = 0;
  let prev: Run | undefined;
  for (const r of runs) {
    // Runs that touch are one word; a gap is a space.
    const gap = prev && r.left - prev.right > 0.25 * r.height && !/\s$/.test(text) && !/^\s/.test(r.text) ? ' ' : '';
    text += gap + r.text;
    const n = r.text.replace(/\s/g, '').length;
    chars += n;
    if (r.bold) bold += n;
    if (r.italic) italic += n;
    if (leadOpen) {
      if (r.bold) lead += gap + r.text;
      else if (n > 0) leadOpen = false;
    }
    prev = r;
  }
  const all = chars > 0 && bold === chars;
  return {
    text: tidy(text),
    bold: all,
    boldLead: all ? '' : tidy(lead),
    italic: chars > 0 && italic === chars,
    center: false,
    item: null,
    table: false,
  };
}

/** The printed lines of the file, in reading order. `unknown` is told of any entity this reader does not know. */
export function pdfBlocks(xml: string, unknown: (name: string) => void = () => {}): Block[] {
  const lines: Line[] = [];
  let page = 0;
  let pageHeight = 0;
  let runs: Run[] = [];
  const endPage = () => {
    runs.sort((a, b) => a.top - b.top || a.left - b.left);
    const rows: Run[][] = [];
    for (const r of runs) {
      const row = rows[rows.length - 1];
      const first = row?.[0];
      if (row && first && Math.abs(r.top - first.top) <= 0.5 * Math.max(r.height, first.height)) row.push(r);
      else rows.push([r]);
    }
    for (const row of rows) {
      row.sort((a, b) => a.left - b.left);
      const block = toBlock(row);
      if (!block.text) continue;
      const inked = row.filter((r) => r.text.trim());
      lines.push({
        page,
        pageHeight,
        top: Math.min(...inked.map((r) => r.top)),
        left: Math.min(...inked.map((r) => r.left)),
        right: Math.max(...inked.map((r) => r.right)),
        height: Math.max(...inked.map((r) => r.height)),
        runs: row,
        block,
      });
    }
    runs = [];
  };
  for (const m of xml.matchAll(/<page\b[^>]*>|<\/page>|<text\b([^>]*)>([^]*?)<\/text>/g)) {
    if (m[0].startsWith('<page')) {
      page += 1;
      pageHeight = attr(m[0], 'height');
      continue;
    }
    if (m[0] === '</page>') {
      endPage();
      continue;
    }
    const [left, top, width, height] = [attr(m[1] ?? '', 'left'), attr(m[1] ?? '', 'top'), attr(m[1] ?? '', 'width'), attr(m[1] ?? '', 'height')];
    let bold = 0;
    let italic = 0;
    let x = left;
    const inner = m[2] ?? '';
    const total = inner.replace(/<[^>]*>/g, '').length || 1;
    for (const piece of inner.matchAll(/<(\/?)([a-zA-Z]+)\b[^>]*>|([^<]+)/g)) {
      if (piece[3] === undefined) {
        const tag = (piece[2] ?? '').toLowerCase();
        if (tag === 'b') bold = Math.max(0, bold + (piece[1] ? -1 : 1));
        if (tag === 'i') italic = Math.max(0, italic + (piece[1] ? -1 : 1));
        continue;
      }
      // A run in two styles is split where the style changes, each part taking its share of the width.
      const share = (piece[3].length / total) * width;
      runs.push({ left: x, right: x + share, top, height, text: decode(piece[3], unknown), bold: bold > 0, italic: italic > 0 });
      x += share;
    }
  }
  endPage();

  // Page numbers, and lines repeated at the head or foot of the pages.
  const pages = page;
  const zone = (l: Line): boolean => l.top < TOP * l.pageHeight || l.top > BOTTOM * l.pageHeight;
  const repeats = new Map<string, Set<number>>();
  for (const l of lines) {
    if (!zone(l)) continue;
    const key = plain(l.block.text).replace(/\d/g, '');
    if (key) repeats.set(key, (repeats.get(key) ?? new Set()).add(l.page));
  }
  const furniture = (l: Line): boolean => {
    if (!zone(l)) return false;
    if (PAGE_NUMBER.test(l.block.text)) return true;
    const on = repeats.get(plain(l.block.text).replace(/\d/g, ''))?.size ?? 0;
    return l.page > 1 && on >= Math.max(3, 0.3 * pages);
  };
  const kept = lines.filter((l) => !furniture(l));

  // Centred: set in from both edges of the page's text, about its middle. The edges are those of the full lines.
  const edges = new Map<number, { left: number; right: number }>();
  const full = kept.filter((l) => l.right - l.left > 0.55 * (l.pageHeight / 1.3));
  const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  const whole = { left: median(full.map((l) => l.left)), right: median(full.map((l) => l.right)) };
  for (const l of full) {
    const e = edges.get(l.page) ?? { left: Infinity, right: -Infinity };
    edges.set(l.page, { left: Math.min(e.left, l.left), right: Math.max(e.right, l.right) });
  }
  for (const l of kept) {
    const e = edges.get(l.page) ?? whole;
    const width = e.right - e.left;
    if (width <= 0) continue;
    const inset = Math.min(l.left - e.left, e.right - l.right);
    l.block.center = inset > 0.08 * width && Math.abs((l.left + l.right) / 2 - (e.left + e.right) / 2) < 0.03 * width;
  }

  // The title: the lines above "ARRANGEMENT OF SECTIONS", and the same words wherever they are printed again.
  const out = kept.map((l) => l.block);
  const toc = out.findIndex((b) => /^ARRANGEMENTS? OF SECTIONS?\.?$/i.test(b.text));
  if (toc > 1 && toc <= 4) {
    const head = out.slice(0, toc);
    const title: Block = { ...(head[0] as Block), text: head.map((b) => b.text).join(' '), bold: head.every((b) => b.bold), boldLead: '', italic: head.every((b) => b.italic) };
    out.splice(0, toc, title);
    for (let i = 2; i < out.length; i += 1) {
      for (let n = 2; n <= 4 && i + n <= out.length; n += 1) {
        const run = out.slice(i, i + n);
        if (plain(run.map((b) => b.text).join('')) !== plain(title.text)) continue;
        out.splice(i, n, { ...(run[0] as Block), text: run.map((b) => b.text).join(' '), bold: run.every((b) => b.bold), boldLead: '', italic: run.every((b) => b.italic) });
        break;
      }
    }
  }
  return out;
}
