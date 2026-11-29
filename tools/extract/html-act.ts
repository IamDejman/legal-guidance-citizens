// An Act published as a web page: its Arrangement of Sections, then the sections under numbered headings.
// The Arrangement is the check: the body must give every section it lists, in order, to its last number,
// or the Act is not extracted. Schedules and subsidiary legislation printed after the sections are left out.
//
// Many pages carry one <p> per printed line. Lines are regrouped into paragraphs by their own text: a label
// such as "(2)" or "(a)" opens a paragraph, and a line that follows an unfinished one continues it.

import { blocks, type Block } from './html-blocks.ts';
import { checkSubsections, join, type BuildOptions, type Item, type Section } from './lib.ts';

export interface ActText {
  /** The page's own title, as printed (capitals). */
  title: string;
  /** The short title in the words of the section that gives it, when that agrees with the page title. */
  shortTitle: string | null;
  /** The date printed with "[Commencement.]", as yyyy-mm-dd, when the page prints one whole date. */
  commencement: string | null;
  items: Item[];
  lastSection: number;
  /** The Arrangement lists schedules, or one follows the sections. */
  schedules: boolean;
  /** Labels read by their place in the sequence: see readLabels. */
  labelsRead: number;
  /** Subsidiary legislation follows the Act on the page, after its sections or its schedules. */
  subsidiary: boolean;
  /** What its Arrangement counts: "sections", or "regulations", "rules", "orders", "paragraphs", "articles". */
  unit: string;
  warnings: string[];
}

/** An instrument printed after an Act with an Arrangement of its own: a code or treaty in a Schedule, or a regulation. */
export interface Instrument {
  /** Its title as printed (capitals). */
  title: string;
  /** Printed after the heading "Subsidiary Legislation"; otherwise it comes with the Act's Schedules. */
  subsidiary: boolean;
  text: ActText | null;
  /** Why it is not extracted. */
  reason: string | null;
}

const ORDINALS = 'FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH';
const SCHEDULE = new RegExp(`^(?:THE )?(?:(?:${ORDINALS}) )?SCHEDULES?(?: [0-9IVX]+)?\\.?$`);
const SCHEDULE_LINE = /^(?:THE )?(?:[A-Z]+ )?SCHEDULES?\b/;
const END = /^SUBSIDIARY LEGISLATION\.?$/i;
const OWN = /^ARRANGEMENTS? OF SECTIONS?\.?$/i;
/** The note of an instrument's number under its title: "[L.N. 96 of 1957.]", "[S.I. 5 of 1990.]". */
const NUMBERED_AS = /^\[(?:L\.?\s?N\.?|S\.?\s?I\.?|G\.?\s?N\.?|E\.?\s?N\.?)\s*\d+[A-Za-z]? of \d{4}\.?\]$/i;

/** What an Arrangement line counts, in the plural and lower case, or null where the line is no Arrangement. */
export function arrangementOf(text: string): string | null {
  const m = /^ARRANGEMENTS?OF(SECTIONS?|REGULATIONS?|REGULANONS|REGULATONS|RULES?|ORDERS?|PARAGRAPHS?|ARTICLES?)\.?$/i.exec(text.replace(/\s+/g, ''));
  if (!m) return null;
  const word = (m[1] ?? '').toLowerCase();
  if (word.startsWith('regula')) return 'regulations';
  return word.endsWith('s') ? word : `${word}s`;
}

/** A line printed in capitals: a title. */
const capitals = (b: Block | undefined): b is Block => Boolean(b) && !b?.table && /[A-Z]{3}/.test(b?.text ?? '') && b?.text === b?.text.toUpperCase() && (b?.text.length ?? 0) < 200;
const DIVISION = /^(PART|CHAPTER)\s+([IVXLC]+|\d+)\b\.?\s*[-–—:.]?\s*(.*)$/;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const LABEL = /^\((?:\d+[A-Z]?|[a-z]{1,2}|[ivxlc]+|[A-Z]{1,2})\)/;
/** "(2) of this section", "(3), the Minister": a number that opens a wrapped line as part of a cross-reference. */
const RUN_ON = /^\(\d+[A-Z]?\)[,;.]?\s*(?:[a-z(]|$)/;
/** A line that stops at "... paragraph", "... subsections (1) and", "... section 12": the label on the next line belongs to it. */
const REF_TAIL = /\b(?:sub-?sections?|sections?|sub-?paragraphs?|paragraphs?|regulations?|rules?|articles?)(?: \(?[0-9a-zA-Z]{1,4}\)?,?)*(?: (?:and|or|to))?$/i;
const SAME = 0.8;

/** Letters and digits only, lower case: how a heading in the Arrangement is matched to the one over its section. */
const plain = (text: string): string => text.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

/** How alike two headings are, 0 to 1: one minus the share of letters that must change to turn one into the other. */
export function alike(a: string, b: string): number {
  const [x, y] = [plain(a), plain(b)];
  if (x === y) return 1;
  if (!x || !y) return 0;
  let row = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= y.length; j += 1) {
      next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (x[i - 1] === y[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return 1 - (row[y.length] ?? 0) / Math.max(x.length, y.length);
}

/** A paragraph that has reached a stop: ". ; :", a dash, or the "; and" / ", or" that closes a list item. */
export function finished(text: string): boolean {
  return /[.;:]["”'’)\]]*$/.test(text) || /[—–]$/.test(text) || /[^A-Za-z0-9]-$/.test(text) || /[;,] ?(?:and|or)$/.test(text);
}

/**
 * Regroups printed lines into paragraphs. A bracketed margin note that falls inside a sentence is moved to
 * the end of that paragraph; a table row is kept as one line.
 */
export function unwrap(lines: { text: string; table: boolean }[], dehyphenate: BuildOptions['dehyphenate']): string[] {
  const out: string[] = [];
  let notes: string[] = [];
  let note: string | null = null;
  let fresh = true; // the next line cannot continue the last one
  const flush = () => {
    out.push(...notes);
    notes = [];
  };
  for (const { text, table } of lines) {
    if (note !== null) {
      note = join(note, text, dehyphenate);
      if (!text.includes(']')) continue;
      const done = note;
      note = null;
      if (fresh) out.push(done);
      else notes.push(done);
      continue;
    }
    if (table) {
      flush();
      out.push(text);
      fresh = true;
      continue;
    }
    const prev = out[out.length - 1] ?? '';
    const open = !fresh && !finished(prev);
    if (text.startsWith('[')) {
      if (!open) {
        flush();
        fresh = true;
      }
      if (!text.includes(']')) note = text;
      else if (open) notes.push(text);
      else out.push(text);
      continue;
    }
    let continues: boolean;
    if (fresh) continues = false;
    // A hyphen before a label is the dash that opens a list, not a broken word.
    else if (LABEL.test(text)) continues = open && !/-$/.test(prev) && (RUN_ON.test(text) || REF_TAIL.test(prev));
    else if (/^["“‘]/.test(text) && /-$/.test(prev)) continues = false; // a dash before a definition, not a broken word
    else continues = open || !/^["“‘'A-Z]/.test(text);
    if (continues) out[out.length - 1] = join(prev, text, dehyphenate);
    else {
      flush();
      out.push(text);
    }
    fresh = false;
  }
  if (note !== null) notes.push(note);
  flush();
  return out;
}

interface Numbered { n: number; rest: string; lead: string; loose: boolean }

/** A subsection printed on the end of the paragraph before it ("... this Act. (2) The Registrar shall ...") gets its own line, where its number is the next due. */
export function splitRunOns(lines: string[]): string[] {
  const out: string[] = [];
  let sub = 0;
  for (const line of lines) {
    let rest = line;
    const own = /^\((\d+)\)/.exec(rest);
    if (own) sub = Number(own[1]);
    for (;;) {
      const m = new RegExp(`[.;:] (?=\\(${sub + 1}\\) [A-Z])`).exec(rest);
      if (!m) break;
      out.push(rest.slice(0, m.index + 1));
      rest = rest.slice(m.index + 2);
      sub += 1;
    }
    out.push(rest);
  }
  return out;
}

/**
 * Labels misread in transcription, read as what their place in the sequence gives: "(l)", "(I)" or "(1 )" where
 * subsection (1) is due and (2) follows; "(S)" where (5) is due; "(1)" between paragraphs (k) and (m), "(0)" after (n).
 * Returns how many labels were read this way.
 */
export function readLabels(lines: string[]): number {
  let read = 0;
  let sub = 0;
  let letter = '';
  const later = (from: number, n: number): boolean => lines.slice(from).some((l) => l.startsWith(`(${n})`));
  lines.forEach((line, i) => {
    const m = /^\(\s*([0-9A-Za-z]{1,2})\s*\)/.exec(line);
    if (!m) return;
    const tok = m[1] ?? '';
    const set = (label: string) => {
      if (m[0] === `(${label})`) return;
      lines[i] = `(${label})${line.slice(m[0].length)}`;
      read += 1;
    };
    if (letter === 'k' && /^[1Il]$/.test(tok)) {
      set('l');
      letter = 'l';
      return;
    }
    if (letter === 'n' && /^[0Oo]$/.test(tok)) {
      set('o');
      letter = 'o';
      return;
    }
    if (/^[0-9lISOZ]{1,2}$/.test(tok) && !/^[A-Z]$/.test(tok.replace(/[ISOZ]/, '')) ) {
      const n = Number(tok.replace(/S/g, '5').replace(/[lI]/g, '1').replace(/O/g, '0').replace(/Z/g, '2'));
      const digits = /^\d+$/.test(tok);
      if (n === sub + 1 && (digits || n > 1 || later(i + 1, 2))) {
        set(String(n));
        sub = n;
        letter = '';
        return;
      }
      if (digits) {
        set(tok);
        sub = n;
        letter = '';
        return;
      }
    }
    if (/^[a-z]$/.test(tok)) letter = tok;
  });
  return read;
}

/** A number with a letter at the start of a line, "12A. " or "l2 A. ": a section added between two others. */
const LETTERED = /^([0-9lI]{1,3})\s?([A-Z])\s?\.\s*(?=\S)/;
const misread = (digits: string): number => Number(digits.replace(/[lI]/g, '1'));

/** The number a block opens with: its list number, or "12." at its start. */
function numberOf(b: Block): Numbered | null {
  if (b.item !== null) return { n: b.item, rest: b.text, lead: b.boldLead, loose: false };
  // An asterisk before the number points to a footnote.
  const m = /^\*?(\d+)\s*\.(?!\d)\s*/.exec(b.text);
  if (!m) return null;
  const lead = b.boldLead.replace(/^\*/, '').startsWith(m[1] ?? '') ? b.boldLead.replace(/^\*?\d+\s*\.?\s*/, '') : '';
  return { n: Number(m[1]), rest: b.text.slice(m[0].length), lead, loose: false };
}

/** A number printed without its full stop or misread ("12 Heading", "32, Heading", "S. Heading" for 5, "l0." for 10), read as the number. */
function looseNumber(b: Block): Numbered | null {
  // A bold heading can carry its number in brackets: "(3) Establishment of the Agency".
  const m = /^([0-9SlIOoZ]{1,3})\s*[.,:;]?\s*(?=[A-Z])/.exec(b.text) ?? (b.bold ? /^\((\d{1,3})\)\s*(?=[A-Z])/.exec(b.text) : null);
  if (!m || b.item !== null) return null;
  const n = Number((m[1] ?? '').replace(/S/g, '5').replace(/[lI]/g, '1').replace(/[Oo]/g, '0').replace(/Z/g, '2'));
  const lead = b.boldLead.startsWith(m[1] ?? '') ? b.boldLead.slice(m[0].length).trim() : '';
  return { n, rest: b.text.slice(m[0].length), lead, loose: true };
}

export class NotExtracted extends Error {
  warnings: string[] = [];
  /** The Arrangement's own numbers run upwards and skip some. */
  gaps = false;
}

/** The printed lines of a page. A page with an entity this reader does not know is refused. */
export function pageBlocks(html: string): Block[] {
  const unknown = new Set<string>();
  const all = blocks(html, (name) => unknown.add(name));
  if (unknown.size) throw new NotExtracted(`unknown entities: ${[...unknown].join(', ')}`);
  return all;
}

export function extractAct(html: string, dehyphenate?: BuildOptions['dehyphenate']): ActText {
  return extractBlocks(pageBlocks(html), dehyphenate);
}

/**
 * The Act in `all`, the blocks of its page or the printed lines of its PDF. Sections are numbered by their place in
 * the Arrangement. Where that fails and the Arrangement's own numbers run upwards with gaps (sections repealed
 * and left out), the Act is read again with the numbers the Arrangement prints.
 */
export function extractBlocks(all: Block[], dehyphenate?: BuildOptions['dehyphenate']): ActText {
  return readEither(all, dehyphenate, false);
}

function readEither(all: Block[], dehyphenate: BuildOptions['dehyphenate'], inner: boolean): ActText {
  try {
    return read(all, dehyphenate, false, inner);
  } catch (first) {
    if (!(first instanceof NotExtracted) || !first.gaps) throw first;
    try {
      return read(all, dehyphenate, true, inner);
    } catch {
      throw first;
    }
  }
}

/** The number an Arrangement line opens with, read through its misprints: "I I.", "1 9.", "4l.", "S." for 5. */
function listedNumber(text: string, due: number): { n: number; rest: string } | null {
  const m = /^([0-9SlIOoZ|](?:\s?[0-9SlIOoZ|]){0,2})\s*[.,]\s*(\S.*)$/.exec(text) ?? /^(\d{1,3})\s+([A-Z].*)$/.exec(text);
  if (!m) {
    // "149Clipping.": the number due, run into its heading.
    const run = /^(\d{1,3})([A-Z][a-z].*)$/.exec(text);
    return run && Number(run[1]) === due ? { n: due, rest: run[2] ?? '' } : null;
  }
  const token = m[1] ?? '';
  const n = Number(token.replace(/\s/g, '').replace(/S/g, '5').replace(/[lI|]/g, '1').replace(/[Oo]/g, '0').replace(/Z/g, '2'));
  // A number printed with a gap inside it, or with a comma for its stop, is read only where it is the number due.
  if ((/[\s|]/.test(token) || /^\S+\s*,/.test(text)) && n !== due) return null;
  return { n, rest: m[2] ?? '' };
}

/**
 * The instruments printed after the Act that carry an Arrangement of their own, each read as the Act is and checked
 * against its own Arrangement. One with no Arrangement has nothing to be checked against and is not listed.
 */
export function extractInstruments(all: Block[], dehyphenate?: BuildOptions['dehyphenate']): Instrument[] {
  const own = all.findIndex((b) => OWN.test(b.text));
  if (own < 0) return [];
  const glue = (parts: string[]): string => parts.reduce((a, b) => join(a, b, dehyphenate));
  const found: { at: number; start: number; title: string; again: { at: number; lines: number } | null; misprint: string }[] = [];
  for (let at = own + 1; at < all.length; at += 1) {
    if (arrangementOf(all[at]?.text ?? '') === null) continue;
    // Its title is the lines in capitals above the Arrangement, as many of them as are printed again above its text.
    // The note of its number can stand between the two.
    let foot = at;
    while (at - foot < 2 && /^\[.*\]$/.test(all[foot - 1]?.text ?? '')) foot -= 1;
    let above = 0;
    while (above < 4) {
      const b = all[foot - above - 1];
      if (!capitals(b) || b.text.startsWith('[') || END.test(b.text) || SCHEDULE_LINE.test(b.text) || arrangementOf(b.text) !== null) break;
      above += 1;
    }
    let title = above ? glue(all.slice(foot - above, foot).map((b) => b.text)) : '';
    let start = foot - above;
    let again: { at: number; lines: number } | null = null;
    let misprint = '';
    for (let k = above; k >= 1 && !again; k -= 1) {
      const tried = glue(all.slice(foot - k, foot).map((b) => b.text));
      for (let j = at + 1; j < Math.min(all.length, at + 600) && !again; j += 1) {
        if (arrangementOf(all[j]?.text ?? '') !== null) break;
        for (let lines = 1; lines <= 4 && !again; lines += 1) {
          if (plain(glue(all.slice(j, j + lines).map((b) => b.text))) === plain(tried)) again = { at: j, lines };
        }
      }
      if (again) [title, start] = [tried, foot - k];
      // Fewer lines matched than stand above the Arrangement. Where as many lines in capitals stand above the match
      // too, and the whole of the one is the whole of the other but for a misprint, the title is all of them.
      if (again && k < above) {
        const from: number = again.at - (above - k);
        const whole = all.slice(from, again.at + again.lines);
        const full = glue(all.slice(foot - above, foot).map((x) => x.text));
        if (whole.every(capitals) && alike(glue(whole.map((x) => x.text)), full) >= 0.9) {
          misprint = glue(whole.map((x) => x.text));
          [title, start, again] = [full, foot - above, { at: from, lines: whole.length }];
        }
      }
    }
    found.push({ at, start, title, again, misprint });
  }
  const read1 = (title: string, subsidiary: boolean, slice: Block[]): Instrument => {
    try {
      return { title, subsidiary, text: readEither(slice, dehyphenate, true), reason: null };
    } catch (err) {
      if (!(err instanceof NotExtracted)) throw err;
      return { title, subsidiary, text: null, reason: err.message };
    }
  };
  // A code set out in the Schedule can have its sections listed in the Act's own Arrangement instead, under the
  // Schedule's heading and the code's title, numbered from 1 again. It is read against that part of the Arrangement.
  const code: Instrument[] = [];
  const actBegins = all.findIndex((b, i) => i > own && (plain(b.text) === plain(all[0]?.text ?? '') || /^An? (?:Act|Decree|Ordinance)\b/.test(b.text)));
  const listed = all.findIndex((b, i) => i > own && i < actBegins && !b.table && SCHEDULE_LINE.test(b.text));
  const name = listed > 0 ? all[listed + 1] : undefined;
  if (name && !name.table && !/^[[(\d]/.test(name.text) && all.slice(listed + 2, actBegins).filter((b) => /^\d+\.\s/.test(b.text)).length >= 5) {
    const inText = all.findIndex((b, i) => i > actBegins && SCHEDULE_LINE.test(b.text) && all.slice(i + 1, i + 4).some((x) => plain(x.text) === plain(name.text)));
    if (inText > 0) {
      const titled = all.findIndex((b, i) => i > inText && plain(b.text) === plain(name.text));
      const ends = [all.findIndex((b, i) => i > titled && END.test(b.text)), found[0]?.start ?? -1].filter((i) => i > titled);
      const head = (b: Block | undefined): Block => ({ ...(b as Block), text: name.text, italic: false });
      const arrangement: Block = { ...(all[own] as Block), text: 'ARRANGEMENT OF SECTIONS' };
      code.push(read1(name.text, false, [head(name), arrangement, ...all.slice(listed + 2, actBegins), head(name), ...all.slice(titled + 1, ends.length ? Math.min(...ends) : all.length)]));
    }
  }
  return code.concat(found.map((f, n) => {
    const subsidiary = all.slice(own, f.start).some((b) => END.test(b.text));
    const stop = (reason: string): Instrument => ({ title: f.title, subsidiary, text: null, reason });
    if (!f.title) return stop('no title above its Arrangement');
    // Where the title is not printed again above the text, nothing shows where a title of several lines begins.
    const open = (f.title.match(/\(/g) ?? []).length !== (f.title.match(/\)/g) ?? []).length;
    if (!f.again && open) return stop('its title is not printed whole');
    const next = found[n + 1]?.start ?? all.length;
    const ends = all.findIndex((b, i) => i > f.at && END.test(b.text));
    const to = ends > f.at && ends < next ? ends : next;
    const head = (b: Block | undefined): Block => ({ ...(b as Block), text: f.title });
    const slice = f.again
      ? [head(all[f.start]), ...all.slice(f.at, f.again.at), head(all[f.again.at]), ...all.slice(f.again.at + f.again.lines, to)]
      : [head(all[f.start]), ...all.slice(f.at, to)];
    const one = read1(f.title, subsidiary, slice);
    if (f.misprint) one.text?.warnings.unshift(`its title is printed above its text as "${f.misprint}"`);
    return one;
  }));
}

function read(given: Block[], dehyphenate: BuildOptions['dehyphenate'], printed: boolean, inner = false): ActText {
  const all = given.slice();
  const warnings: string[] = [];
  const warn = (msg: string) => warnings.push(msg);
  let gaps = false;
  const fail = (msg: string): never => {
    const err = new NotExtracted(msg);
    err.warnings = warnings;
    err.gaps = gaps;
    throw err;
  };
  // A file that opens on its Arrangement prints its title above the long title; where it prints none, the Act is
  // known by the name its own citation section gives it.
  let title = all[0]?.text ?? '';
  if (!inner && OWN.test(title)) {
    const long = all.findIndex((b) => /^An? (?:Act|Decree|Ordinance)\b/.test(b.text));
    const above = all[long - 1];
    const cited = all.map((b) => /may be cited as (?:the )?(.+? Act)\b/.exec(b.text)?.[1]).find(Boolean);
    if (capitals(above) && !OWN.test(above.text)) title = above.text;
    else if (cited) {
      title = cited.toUpperCase();
      warn('no title is printed: it is the name the citation section gives');
    } else title = '';
  }
  if (!title) fail('no title');
  const glue = (parts: string[]): string => parts.reduce((a, b) => join(a, b, dehyphenate));

  const tocAt = all.findIndex((b) => (inner ? arrangementOf(b.text) !== null : OWN.test(b.text)));
  if (tocAt < 0) fail('no Arrangement of Sections');
  const unit = arrangementOf(all[tocAt]?.text ?? '') ?? 'sections';
  const column = inner ? /^(?:SECTIONS?|REGULATIONS?|RULES?|ORDERS?|PARAGRAPHS?|ARTICLES?)\.?:?$/i : /^SECTIONS?\.?:?$/i;
  // The Arrangement ends where the Act begins: its title again, or its long title.
  const runningHead = (b: Block): boolean => b.italic && !b.bold && plain(b.text) === plain(title);
  let tocEnd = all.findIndex((b, i) => i > tocAt && !runningHead(b) && (plain(b.text) === plain(title) || /^An? (?:Act|Decree|Ordinance)\b/.test(b.text)));
  if (tocEnd < 0) {
    // Neither is printed: the sections start at the first bold heading numbered 1, or the second line numbered 1.
    const ones = all.flatMap((b, i) => (i > tocAt && !b.table && numberOf(b)?.n === 1 ? [i] : []));
    tocEnd = ones.find((i) => all[i]?.bold || all[i]?.boldLead) ?? ones[1] ?? -1;
    if (tocEnd < 0) fail('no section 1 after the Arrangement');
  }

  // One line per section, in order. A line that runs over continues on the next; which lines do is settled against the text.
  const toc: string[][] = [];
  /** The number the Arrangement prints on each line; a list's own counter is no evidence of it. */
  const numbers: (number | null)[] = [];
  /** The letter after the number, for a section added between two others: "12A." */
  const letters: string[] = [];
  const crossHeads = new Set<string>();
  let tocSchedules = false;
  for (const b of all.slice(tocAt + 1, tocEnd)) {
    if (b.table || runningHead(b)) continue;
    if (SCHEDULE_LINE.test(b.text)) {
      // Schedules are listed last: what follows is their titles.
      tocSchedules = true;
      break;
    }
    if (column.test(b.text)) continue;
    // A section's line opens with its number. A misprinted number ("S." for "5.", "l0.") still marks a line.
    const due = (numbers[numbers.length - 1] ?? toc.length) + 1;
    // "12A." is listed after 12, or after a 12 with an earlier letter.
    const added = b.item === null ? LETTERED.exec(b.text) : null;
    if (added && misread(added[1] ?? '') === numbers[numbers.length - 1] && (added[2] ?? '') > (letters[letters.length - 1] ?? '')) {
      toc.push([b.text.slice(added[0].length)]);
      numbers.push(due - 1);
      letters.push(added[2] ?? '');
      continue;
    }
    const m = b.item !== null ? { n: null, rest: b.text } : listedNumber(b.text, due);
    if (m) {
      const num = numberOf(b);
      if (!printed && num && num.n !== toc.length + 1) warn(`the Arrangement numbers its line ${toc.length + 1} as ${num.n}`);
      toc.push([m.rest]);
      numbers.push(m.n);
      // The same number a second time is a lettered section listed without its letter: the text gives the letter.
      letters.push(m.n !== null && m.n === numbers[numbers.length - 2] ? '?' : '');
      continue;
    }
    const last = toc[toc.length - 1];
    const lastDone = !last || /\.$/.test(last[last.length - 1] ?? '');
    if (lastDone || b.center || b.italic || DIVISION.test(b.text)) crossHeads.add(plain(b.text));
    else if (last && last.length < 3) last.push(b.text);
  }
  if (!toc.length) fail('the Arrangement lists no sections');
  // Lettered sections have no place in a count: the Act is read by the numbers its Arrangement prints.
  if (!printed && letters.some((l) => l && l !== '?')) return read(all, dehyphenate, true, inner);
  gaps = numbers[0] === 1 && numbers.every((n, i) => n !== null && n > (numbers[i - 1] ?? 0)) && numbers[numbers.length - 1] !== toc.length;
  if (printed) {
    const back = numbers.findIndex((n, i) => i > 0 && (n ?? 0) <= (numbers[i - 1] ?? 0) && !((n ?? 0) === numbers[i - 1] && letters[i]));
    if (back > 0) fail(`the Arrangement's numbers do not run upwards: ${numbers[back]} follows ${numbers[back - 1]}`);
    numbers.forEach((n, i) => {
      const before = numbers[i - 1] ?? 0;
      if (n !== null && n > before + 1) warn(`the Arrangement goes from section ${before} to section ${n}`);
    });
  }
  /** The number of the section at this place in the Arrangement. */
  const numberAt = (place: number): number => (printed ? numbers[place - 1] ?? place : place);
  const letterAt = (place: number): string => (printed ? letters[place - 1] ?? '' : '');
  const nameOf = (s: Section): string => `${s.number}${s.letter ?? ''}`;

  /** How well a heading (which may run over the next lines) matches what the Arrangement lists at this number. */
  const match = (n: number, parts: string[]): { score: number; used: number } => {
    const listed = toc[n - 1] ?? [];
    let best = { score: -1, used: 1 };
    for (let h = 1; h <= parts.length; h += 1) {
      for (let t = 1; t <= listed.length; t += 1) {
        const score = alike(glue(parts.slice(0, h)), glue(listed.slice(0, t)));
        if (score > best.score + 0.001) best = { score, used: h };
      }
    }
    return best;
  };
  const listedAs = (n: number): string => (toc[n - 1]?.[0] ?? '').replace(/\.$/, '');
  const plainLine = (b: Block | undefined): b is Block =>
    Boolean(b) && !b?.table && b?.item === null && !LABEL.test(b?.text ?? '') && !(b?.text ?? '').startsWith('[') && (b?.text ?? '').length < 120;

  interface Start { heading: string; rest: string; used: number; score: number; printedAs?: number; letter?: string }
  const isStart = (i: number, expected: number): Start | null => {
    const b = all[i];
    if (!b || b.table || expected > toc.length) return null;
    let num = numberOf(b) ?? looseNumber(b);
    const want = letterAt(expected);
    let letter = '';
    if (want) {
      const m = b.item === null ? LETTERED.exec(b.text) : null;
      if (!m || misread(m[1] ?? '') !== numberAt(expected) || (want !== '?' && m[2] !== want)) return null;
      letter = m[2] ?? '';
      const lead = LETTERED.test(b.boldLead) ? b.boldLead.replace(LETTERED, '') : '';
      num = { n: numberAt(expected), rest: b.text.slice(m[0].length), lead, loose: false };
    }
    if (!num && b.bold && plainLine(b) && plain(listedAs(expected)).length >= 8) {
      // A bold heading printed without its number is the section's where its words are the Arrangement's,
      // unless the numbered heading follows: then it is a cross-heading in the same words.
      const parts = [b.text];
      for (let j = i + 1; parts.length < 3 && all[j]?.bold && plainLine(all[j]) && !numberOf(all[j] as Block) && !DIVISION.test(all[j]?.text ?? ''); j += 1) {
        parts.push(all[j]?.text ?? '');
      }
      const m = match(expected, parts);
      if (m.score < 0.95) return null;
      for (let j = i + m.used; j < i + m.used + 4; j += 1) {
        const next = all[j];
        if (next && (numberOf(next) ?? looseNumber(next)) && isStart(j, expected)) return null;
      }
      return { heading: glue(parts.slice(0, m.used)), rest: '', used: m.used, score: m.score, printedAs: 0 };
    }
    // A list's own counter restarts with its markup, so a list number that differs is no evidence either way.
    const off = num?.n !== numberAt(expected);
    // A heading in bold under the wrong number is still the section's where its words are the Arrangement's.
    if (!num || (off && b.item === null && !b.bold)) return null;
    let found: Start | null = null;
    if (b.bold) {
      // A bold heading that runs over continues in bold.
      const parts = [num.rest];
      for (let j = i + 1; parts.length < 3 && all[j]?.bold && plainLine(all[j]) && !numberOf(all[j] as Block) && !DIVISION.test(all[j]?.text ?? ''); j += 1) {
        parts.push(all[j]?.text ?? '');
      }
      found = { heading: glue(parts), rest: '', used: parts.length, score: match(expected, [glue(parts)]).score };
    } else if (plain(num.lead)) {
      // Bold that covers only the number is no heading.
      const rest = num.rest.startsWith(num.lead) ? num.rest.slice(num.lead.length).trim() : '';
      found = { heading: num.lead, rest, used: 1, score: match(expected, [num.lead]).score };
    } else {
      // A heading not printed bold is a section's only where the Arrangement lists the same words at this number.
      const parts = [num.rest];
      for (let j = i + 1; parts.length < 3 && plainLine(all[j]) && !numberOf(all[j] as Block); j += 1) parts.push(all[j]?.text ?? '');
      const m = match(expected, parts);
      if (m.score >= SAME) found = { heading: glue(parts.slice(0, m.used)), rest: '', used: m.used, score: m.score };
      else {
        // The heading runs into the text on one line: the Arrangement's words, then the section.
        const listed = plain(listedAs(expected));
        let cut = 0;
        for (let seen = 0; cut < num.rest.length && seen < listed.length; cut += 1) if (plain(num.rest[cut] ?? '')) seen += 1;
        if (listed.length >= 8 && plain(num.rest.slice(0, cut)) === listed && /^\s*(?:[.—–-]|\(1\)|[A-Z])/.test(num.rest.slice(cut))) {
          found = { heading: num.rest.slice(0, cut), rest: num.rest.slice(cut).replace(/^\s*[.—–-]+\s*/, ''), used: 1, score: 1 };
        }
      }
    }
    // A number that is misprinted, or a list number that differs, is a section's only over the heading the Arrangement lists.
    if (found && (num.loose || off) && (found.score < SAME || !(b.bold || plain(num.lead) || !off))) return null;
    if (found && off && b.item === null) {
      if (found.score < 0.95) return null;
      found.printedAs = num.n;
    }
    if (found && letter) {
      if (want === '?' && found.score < 0.95) return null;
      found.letter = letter;
    }
    return found;
  };

  let at = -1;
  for (let i = tocEnd; i < all.length && at < 0; i += 1) if (isStart(i, 1)) at = i;
  if (at < 0) fail('no section 1 after the Arrangement');

  // Before section 1: the long title, the commencement date, the enacting words.
  let commencement: string | null = null;
  for (const b of all.slice(tocAt, at)) {
    const dates = [...b.text.matchAll(/\[\s*(\d{1,2})\s*(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})\s*\.?\s*\]/g)];
    if (dates.length === 1 && dates[0]) {
      const month = MONTHS.indexOf((dates[0][2] ?? '').toLowerCase());
      commencement = month >= 0 ? `${dates[0][3]}-${String(month + 1).padStart(2, '0')}-${(dates[0][1] ?? '').padStart(2, '0')}` : null;
    }
  }

  const items: Item[] = [];
  const raw = new Map<Section, { text: string; table: boolean }[]>();
  /** Each section's place in the Arrangement. */
  const place = new Map<Section, number>();
  const listedFor = (s: Section): string => listedAs(place.get(s) ?? s.number);
  let current: Section | null = null;
  let expected = 1;
  let schedules = tocSchedules;
  let subsidiary = false;
  let dropped = 0;
  let heads = 0;
  const differs = new Set<Section>();
  /** Headings a little off the Arrangement's: kept as printed, unless the rest of the heading is found on the next line. */
  const near = new Set<Section>();
  let ended = false;
  const unlisted: string[] = [];
  const open = (): boolean => {
    const lines = current ? raw.get(current) ?? [] : [];
    const last = lines[lines.length - 1];
    return Boolean(last) && !last?.table && !finished(last?.text ?? '') && !(last?.text ?? '').endsWith(']');
  };
  /** Subsidiary legislation is printed from block `from` on: its heading, with more under it than the Act's title, a rule line or "No Subsidiary Legislation". */
  const subsidiaryFrom = (from: number): boolean => {
    const head = all.findIndex((x, j) => j >= from && END.test(x.text));
    return head >= 0 && all.slice(head + 1).some((x) => !/^_+$/.test(x.text) && alike(x.text, title) < SAME && !/^N[o0O] Subsidiary Legislation\.?$/i.test(x.text));
  };
  /** Another instrument's title, known by what is printed under it: its Arrangement, its number, or the section it is made under. */
  const nextInstrument = (i: number): boolean =>
    capitals(all[i]) && Boolean(all[i]?.bold || all[i]?.center) &&
    all.slice(i + 1, i + 5).some((x) => arrangementOf(x.text) !== null || NUMBERED_AS.test(x.text) || /^under (?:sections?|the)\b/i.test(x.text));
  for (let i = at; i < all.length; i += 1) {
    const b = all[i];
    if (!b) break;
    if (END.test(b.text)) {
      ended = true;
      subsidiary = subsidiaryFrom(i);
      // The Act's title is printed again above its subsidiary legislation.
      const lines = current ? raw.get(current) ?? [] : [];
      while (lines.length > 1 && alike(lines[lines.length - 1]?.text ?? '', title) >= SAME) lines.pop();
      break;
    }
    if (expected > toc.length && !b.table && (SCHEDULE.test(b.text) || (SCHEDULE_LINE.test(b.text) && (b.center || b.bold)))) {
      schedules = ended = true;
      subsidiary = subsidiaryFrom(i);
      break;
    }
    if (expected > toc.length && nextInstrument(i)) {
      ended = subsidiary = true;
      break;
    }
    if (runningHead(b)) {
      heads += 1;
      continue;
    }
    let start = isStart(i, expected);
    if (!start && !b.table && b.item === null && expected <= toc.length) {
      // The next section's number and heading can be printed on the end of the line before it: "... by law. 307. When".
      const label = `${numberAt(expected)}${letterAt(expected) === '?' ? '' : letterAt(expected)}`;
      const cut = b.text.lastIndexOf(` ${label}. `);
      if (cut > 0 && /[.;:]$/.test(b.text.slice(0, cut))) {
        const tail: Block = { ...b, text: b.text.slice(cut + 1), bold: false, boldLead: '', center: false };
        all.splice(i, 1, { ...b, text: b.text.slice(0, cut) }, tail);
        start = isStart(i + 1, expected);
        if (start && start.score >= 0.95 && !start.rest) {
          raw.get(current as Section)?.push({ text: b.text.slice(0, cut), table: false });
          warn(`s.${label} opens on the last line of the section before`);
          i += 1;
        } else {
          all.splice(i, 2, b);
          start = null;
        }
      }
    }
    if (start) {
      const heading = start.heading.replace(/\s+/g, ' ').replace(/\.$/, '').trim();
      current = { number: numberAt(expected), ...(start.letter ? { letter: start.letter } : {}), heading, lines: [] };
      place.set(current, expected);
      if (letterAt(expected) === '?') warn(`the Arrangement lists s.${nameOf(current)} as ${current.number}`);
      if (b.text.startsWith('*')) warn(`s.${nameOf(current)} has an asterisk before its number`);
      if (start.printedAs === 0) warn(`s.${nameOf(current)} has no number over its heading`);
      else if (start.printedAs !== undefined) warn(`s.${nameOf(current)} is numbered ${start.printedAs} over its heading`);
      if (start.score < SAME) differs.add(current);
      else if (start.score < 1) near.add(current);
      raw.set(current, start.rest ? [{ text: start.rest, table: false }] : []);
      items.push({ kind: 'section', section: current });
      expected += 1;
      i += start.used - 1;
      continue;
    }
    if (!b.table && !open()) {
      // Headings between sections: a Part with its title is kept, a cross-heading is not. They run up to the next section.
      const division = DIVISION.exec(b.text);
      const heading = (x: Block | undefined): boolean => plainLine(x) && (Boolean(x?.center) || Boolean(x?.italic) || crossHeads.has(plain(x?.text ?? '')) || DIVISION.test(x?.text ?? ''));
      if (division || heading(b)) {
        let j = i + 1;
        while (j - i < 6 && !isStart(j, expected) && (heading(all[j]) || (division && j === i + 1 && !division[3] && plainLine(all[j]) && !numberOf(all[j] as Block)))) j += 1;
        if (isStart(j, expected)) {
          const run = all.slice(i, j).map((x) => x.text);
          const first = run.findIndex((t) => DIVISION.test(t));
          if (first >= 0) {
            const m = DIVISION.exec(run[first] ?? '');
            const name = `${m?.[1] ?? ''} ${m?.[2] ?? ''}`;
            const titled = m?.[3]?.trim() || run[first + 1]?.trim() || '';
            items.push({ kind: 'division', title: titled ? `${name} - ${titled.replace(/\.$/, '')}` : name });
            dropped += run.length - 1 - (m?.[3]?.trim() || !run[first + 1] ? 0 : 1);
          } else dropped += run.length;
          current = null;
          i = j - 1;
          continue;
        }
      }
    }
    if (!current) {
      if (items.length) warn(`text outside any section: "${b.text.slice(0, 60)}"`);
      continue;
    }
    if (b.bold && (numberOf(b) || LETTERED.test(b.text)) && b.text.length < 150) unlisted.push(b.text);
    // A rule printed under the text ("_________") is no part of it.
    const text = b.table ? b.text : b.text.replace(/\s*_{4,}\s*$/, '');
    if (text) raw.get(current)?.push({ text, table: b.table });
  }
  if (unlisted.length) {
    const next = expected > toc.length ? 'its last section' : `section ${numberAt(expected)}${letterAt(expected)} "${listedAs(expected)}" was found`;
    fail(`${unlisted.length} bold numbered headings do not follow the Arrangement, the first before ${next}: "${(unlisted[0] ?? '').slice(0, 60)}"`);
  }

  const sections = items.flatMap((x) => (x.kind === 'section' ? [x.section] : []));
  if (sections.length !== toc.length) {
    fail(`the Arrangement lists ${toc.length} sections, the text gives ${sections.length}: section ${numberAt(sections.length + 1)}${letterAt(sections.length + 1)} "${listedAs(sections.length + 1)}" not found`);
  }
  // A heading broken over two lines leaves its end as the section's first line, and one run into the text carries
  // the section's opening words: the Arrangement shows where such a heading ends.
  for (const s of [...differs, ...near]) {
    const lines = raw.get(s) ?? [];
    const listed = plain(listedFor(s));
    // The end of the heading is the next line or two, or opens the next line.
    const whole = [1, 2].find((n) => {
      const taken = lines.slice(0, n);
      if (taken.length < n || !plain(s.heading) || taken.some((x) => x.table || x.text.length >= 120 || LABEL.test(x.text))) return false;
      const joined = alike(glue([s.heading, ...taken.map((x) => x.text)]), listedFor(s));
      return joined >= 0.95 && joined > alike(s.heading, listedFor(s));
    });
    if (whole) {
      s.heading = glue([s.heading, ...lines.splice(0, whole).map((x) => x.text)]).replace(/\.$/, '');
      differs.delete(s);
      continue;
    }
    const first = lines[0];
    const left = listed.startsWith(plain(s.heading)) ? listed.slice(plain(s.heading).length) : '';
    if (first && !first.table && plain(s.heading) && left.length >= 8) {
      let end = 0;
      for (let seen = 0; end < first.text.length && seen < left.length; end += 1) if (plain(first.text[end] ?? '')) seen += 1;
      if (plain(first.text.slice(0, end)) === left && /^\s+(?:\(1\)|[A-Z])/.test(first.text.slice(end))) {
        s.heading = glue([s.heading, first.text.slice(0, end)]);
        first.text = first.text.slice(end).trim();
        differs.delete(s);
        continue;
      }
    }
    let cut = 0;
    for (let seen = 0; cut < s.heading.length && seen < listed.length; cut += 1) if (plain(s.heading[cut] ?? '')) seen += 1;
    const rest = s.heading.slice(cut).trim();
    if (listed.length >= 8 && plain(s.heading.slice(0, cut)) === listed && /[a-z][—–-]$/.test(rest)) {
      s.heading = s.heading.slice(0, cut).trim();
      lines.unshift({ text: rest, table: false });
      raw.set(s, lines);
      differs.delete(s);
    }
  }
  for (const s of differs) warn(`s.${nameOf(s)}: heading "${s.heading}" is "${listedFor(s)}" in the Arrangement`);
  if (differs.size > Math.max(1, toc.length * 0.1)) fail(`${differs.size} of ${toc.length} headings differ from the Arrangement`);
  let labelsRead = 0;
  for (const s of sections) {
    s.lines = unwrap(raw.get(s) ?? [], dehyphenate);
    labelsRead += readLabels(s.lines);
    s.lines = splitRunOns(s.lines);
  }
  if (labelsRead) warn(`${labelsRead} labels read by their place in the sequence`);
  // A section taken out of the Act is printed as its number and a note, "16. (Repealed by No. 43 of 1945)", with no text.
  const gone = (s: Section): boolean => /^\(.*\)$/.test(s.heading) && /\b(?:repealed|deleted|omitted|revoked)\b/i.test(s.heading);
  const empty = sections.filter((s) => !s.lines.length && !gone(s)).map(nameOf);
  if (empty.length) fail(`sections with no text: ${empty.join(', ')}`);
  const noted = sections.filter((s) => !s.lines.length).length;
  if (noted) warn(`${noted} sections printed as repealed or deleted, with no text`);
  if (!ended && tocSchedules) fail('the Arrangement lists a schedule and the text shows none: the last section may run into it');
  if (heads) warn(`${heads} running heads left out`);
  if (dropped) warn(`${dropped} cross-headings between sections left out`);
  checkSubsections(items, warn);

  let shortTitle: string | null = null;
  for (const s of sections) {
    for (const line of s.lines) {
      const m = /may be cited as the (.+?)(?:[.;,]? *$|\.| and shall| and applies| and extends)/.exec(line);
      if (m?.[1] && plain(m[1]) === plain(title)) shortTitle = m[1].trim();
    }
  }
  return { title, shortTitle, commencement, items, lastSection: numberAt(toc.length), schedules, labelsRead, subsidiary, unit, warnings };
}
