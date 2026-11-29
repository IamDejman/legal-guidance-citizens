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
  warnings: string[];
}

const ORDINALS = 'FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH';
const SCHEDULE = new RegExp(`^(?:THE )?(?:(?:${ORDINALS}) )?SCHEDULES?(?: [0-9IVX]+)?\\.?$`);
const SCHEDULE_LINE = /^(?:THE )?(?:[A-Z]+ )?SCHEDULES?\b/;
const END = /^SUBSIDIARY LEGISLATION\.?$/i;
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
    else if (LABEL.test(text)) continues = open && (RUN_ON.test(text) || REF_TAIL.test(prev));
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

/** The number a block opens with: its list number, or "12." at its start. */
function numberOf(b: Block): Numbered | null {
  if (b.item !== null) return { n: b.item, rest: b.text, lead: b.boldLead, loose: false };
  const m = /^(\d+)\s*\.(?!\d)\s*/.exec(b.text);
  if (!m) return null;
  const lead = b.boldLead.startsWith(m[1] ?? '') ? b.boldLead.replace(/^\d+\s*\.?\s*/, '') : '';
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
}

export function extractAct(html: string, dehyphenate?: BuildOptions['dehyphenate']): ActText {
  const warnings: string[] = [];
  const warn = (msg: string) => warnings.push(msg);
  const fail = (msg: string): never => {
    const err = new NotExtracted(msg);
    err.warnings = warnings;
    throw err;
  };
  const unknown = new Set<string>();
  const all = blocks(html, (name) => unknown.add(name));
  if (unknown.size) fail(`unknown entities: ${[...unknown].join(', ')}`);
  const title = all[0]?.text ?? '';
  if (!title) fail('no title');
  const glue = (parts: string[]): string => parts.reduce((a, b) => join(a, b, dehyphenate));

  const tocAt = all.findIndex((b) => /^ARRANGEMENTS? OF SECTIONS?\.?$/i.test(b.text));
  if (tocAt < 0) fail('no Arrangement of Sections');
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
  const crossHeads = new Set<string>();
  let tocSchedules = false;
  for (const b of all.slice(tocAt + 1, tocEnd)) {
    if (b.table || runningHead(b)) continue;
    if (SCHEDULE_LINE.test(b.text)) {
      // Schedules are listed last: what follows is their titles.
      tocSchedules = true;
      break;
    }
    if (/^SECTIONS?\.?:?$/i.test(b.text)) continue;
    // A section's line opens with its number. A misprinted number ("S." for "5.", "l0.") still marks a line.
    const m = b.item !== null ? ['', b.text] : /^(?:\d{1,3}|[SlIOoZ0-9]{1,3})\s*\.\s*(\S.*)$/.exec(b.text) ?? /^\d{1,3}\s+([A-Z].*)$/.exec(b.text);
    if (m) {
      const num = numberOf(b);
      if (num && num.n !== toc.length + 1) warn(`the Arrangement numbers its line ${toc.length + 1} as ${num.n}`);
      toc.push([m[1] ?? '']);
      continue;
    }
    const last = toc[toc.length - 1];
    const lastDone = !last || /\.$/.test(last[last.length - 1] ?? '');
    if (lastDone || b.center || b.italic || DIVISION.test(b.text)) crossHeads.add(plain(b.text));
    else if (last && last.length < 3) last.push(b.text);
  }
  if (!toc.length) fail('the Arrangement lists no sections');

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

  interface Start { heading: string; rest: string; used: number; score: number }
  const isStart = (i: number, expected: number): Start | null => {
    const b = all[i];
    if (!b || b.table || expected > toc.length) return null;
    const num = numberOf(b) ?? looseNumber(b);
    // A list's own counter restarts with its markup, so a list number that differs is no evidence either way.
    const off = num?.n !== expected;
    if (!num || (off && b.item === null)) return null;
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
    if (runningHead(b)) {
      heads += 1;
      continue;
    }
    const start = isStart(i, expected);
    if (start) {
      const heading = start.heading.replace(/\s+/g, ' ').replace(/\.$/, '').trim();
      current = { number: expected, heading, lines: [] };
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
    if (b.bold && numberOf(b) && b.text.length < 150) unlisted.push(b.text);
    // A rule printed under the text ("_________") is no part of it.
    const text = b.table ? b.text : b.text.replace(/\s*_{4,}\s*$/, '');
    if (text) raw.get(current)?.push({ text, table: b.table });
  }
  if (unlisted.length) {
    const next = expected > toc.length ? 'its last section' : `section ${expected} "${listedAs(expected)}" was found`;
    fail(`${unlisted.length} bold numbered headings do not follow the Arrangement, the first before ${next}: "${(unlisted[0] ?? '').slice(0, 60)}"`);
  }

  const sections = items.flatMap((x) => (x.kind === 'section' ? [x.section] : []));
  if (sections.length !== toc.length) {
    fail(`the Arrangement lists ${toc.length} sections, the text gives ${sections.length}: section ${sections.length + 1} "${listedAs(sections.length + 1)}" not found`);
  }
  // A heading broken over two lines leaves its end as the section's first line, and one run into the text carries
  // the section's opening words: the Arrangement shows where such a heading ends.
  for (const s of [...differs, ...near]) {
    const lines = raw.get(s) ?? [];
    const listed = plain(listedAs(s.number));
    // The end of the heading is the next line or two, or opens the next line.
    const whole = [1, 2].find((n) => {
      const taken = lines.slice(0, n);
      if (taken.length < n || !plain(s.heading) || taken.some((x) => x.table || x.text.length >= 120 || LABEL.test(x.text))) return false;
      const joined = alike(glue([s.heading, ...taken.map((x) => x.text)]), listedAs(s.number));
      return joined >= 0.95 && joined > alike(s.heading, listedAs(s.number));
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
  for (const s of differs) warn(`s.${s.number}: heading "${s.heading}" is "${listedAs(s.number)}" in the Arrangement`);
  if (differs.size > Math.max(1, toc.length * 0.1)) fail(`${differs.size} of ${toc.length} headings differ from the Arrangement`);
  let labelsRead = 0;
  for (const s of sections) {
    s.lines = unwrap(raw.get(s) ?? [], dehyphenate);
    labelsRead += readLabels(s.lines);
    s.lines = splitRunOns(s.lines);
  }
  if (labelsRead) warn(`${labelsRead} labels read by their place in the sequence`);
  const empty = sections.filter((s) => !s.lines.length).map((s) => s.number);
  if (empty.length) fail(`sections with no text: ${empty.join(', ')}`);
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
  return { title, shortTitle, commencement, items, lastSection: toc.length, schedules, labelsRead, subsidiary, warnings };
}
