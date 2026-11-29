// Shared pieces for turning a statute's page layout into a corpus file.
// Extraction never invents text: it only regroups what the source gives it,
// and reports anything that breaks the expected numbering.

export interface LayoutLine {
  /** Left edge of the body text, in character columns. */
  indent: number;
  text: string;
  /** Left edge of the text that follows a leading label such as "(a)". Defaults to `indent`. */
  textIndent?: number;
  /** Marginal note printed beside this line, if any. */
  margin?: string;
}

export interface Section {
  number: number;
  /** The letter of a section added between two others: "A" in section 12A. */
  letter?: string;
  heading: string;
  /** One logical paragraph per entry, already unwrapped. */
  lines: string[];
}

export type Item = { kind: 'division'; title: string } | { kind: 'section'; section: Section };

export interface BuildOptions {
  /** Number the first section must carry. */
  firstSection: number;
  /** Matches a Part or Chapter heading line. */
  division: RegExp;
  /**
   * How an unlabelled line closes a lettered paragraph and starts a new one (a proviso, or the
   * closing words of a subsection): by sitting left of the paragraph's label, or left of its text.
   */
  dedentBelow: 'label' | 'text';
  /** The section heading is printed after the number ("33. Right to life") rather than in the margin. */
  headingInline?: boolean;
  /**
   * Some paragraphs wrap back to the body's left edge, like closing words: a dedent then closes a
   * paragraph only where its text has reached a stop (". ; :" or a dash).
   */
  dedentAfterStop?: boolean;
  /** Joins a word broken across lines; returns null to keep the hyphen. */
  dehyphenate?: (left: string, right: string) => string | null;
  /** The title is printed on the line under "CHAPTER IV": that line joins the heading after " - ". */
  divisionTitle?: boolean;
  /** An inline heading that runs over a line continues at the left edge; the section's first paragraph is indented. */
  headingWraps?: boolean;
}

// The full stop after a section number is sometimes missing in the source.
// "60-(1)" is a gazette section whose full stop was not printed or not read.
const SECTION_START = /^(\d+)(\.|\s|(?=[—–-]+\())\s*(.*)$/;
const CROSS_REF_TAIL = /\b(sub-?sections?|sections?|sub-?paragraphs?|paragraphs?)$/i;
const CROSS_REF_LIST_TAIL = /\bsub-?sections? \(\d+\)(, \(\d+\))* (and|or|to)$/i;
const LABEL = /^\(([0-9]+[A-Z]?|[a-z]{1,2}|[ivxlc]+)\)/;

export function buildItems(lines: LayoutLine[], opts: BuildOptions, warn: (msg: string) => void): Item[] {
  const items: Item[] = [];
  let current: Section | null = null;
  let margin: string[] = [];
  let labelIndent = -1;
  let expected = opts.firstSection;
  let untitled = false;

  const close = () => {
    if (!current) return;
    if (margin.length) current.heading = margin.join(' ').replace(/\s+/g, ' ').replace(/\.$/, '').trim();
    items.push({ kind: 'section', section: current });
    current = null;
    margin = [];
  };

  for (const line of lines) {
    const text = line.text.trim();
    if (!text) {
      if (line.margin && current) margin.push(line.margin.trim());
      continue;
    }

    if (opts.division.test(text)) {
      close();
      items.push({ kind: 'division', title: text.replace(/\s+/g, ' ') });
      labelIndent = -1;
      untitled = opts.divisionTitle === true;
      continue;
    }

    const prev = items.at(-1);
    if (untitled && !current && prev?.kind === 'division' && !SECTION_START.test(text)) {
      prev.title += ' - ' + text.replace(/\s+/g, ' ');
      untitled = false;
      continue;
    }
    // An all-caps line straight after a division heading continues that heading.
    if (!current && prev?.kind === 'division' && /^[A-Z][A-Z ,\-'()]+$/.test(text)) {
      prev.title += ' ' + text;
      continue;
    }

    const start = SECTION_START.exec(text);
    // "51 of this Act he shall" is a cross-reference carried onto a new line, not section 51.
    const carried = start !== null && start[2] !== '.' && /^[a-z]/.test(start[3] ?? '');
    if (start && !carried && Number(start[1]) === expected && line.indent <= 6) {
      if (start[2] !== '.') warn(`s.${expected}: no full stop after the section number in the source`);
      close();
      current = { number: expected, heading: '', lines: [] };
      expected += 1;
      labelIndent = -1;
      if (line.margin) margin.push(line.margin.trim());
      // A gazette prints "9.—(1) The powers ...": the dash belongs to the section number.
      const rest = (start[3] ?? '').replace(/^[—–-]+\s*(?=\()/, '').trim();
      if (opts.headingInline) {
        current.heading = rest.replace(/\.$/, '');
      } else if (rest) {
        current.lines.push(rest);
      }
      continue;
    }
    if (start && !carried && Math.abs(Number(start[1]) - expected) <= 3 && line.indent <= 6) {
      warn(`possible section ${start[1]} where ${expected} was expected: "${text.slice(0, 60)}"`);
    }

    if (!current) {
      warn(`text outside any section: "${text.slice(0, 60)}"`);
      continue;
    }
    if (opts.headingWraps && current.lines.length === 0 && line.indent <= 1 && !LABEL.test(text)) {
      current.heading = join(current.heading, text, opts.dehyphenate).replace(/\.$/, '');
      continue;
    }
    if (line.margin) margin.push(line.margin.trim());

    const last = current.lines.at(-1);
    // "(3)" opening a wrapped line is a cross-reference when the line before ends "... subsection".
    const crossRef = last !== undefined && (CROSS_REF_TAIL.test(last) || CROSS_REF_LIST_TAIL.test(last));
    const startsLabel = LABEL.test(text) && !crossRef;
    const dedent = labelIndent >= 0 && line.indent <= labelIndent - 3 && (!opts.dedentAfterStop || /([.;:—–]|[^A-Za-z]-)$/.test(last ?? ''));
    const lettered = startsLabel && !/^\(\d/.test(text);
    // Definitions in an interpretation section are unlabelled paragraphs that open with a quote mark
    // ("“", '"', or two single quotes in OCR). The one before ends in punctuation, "; and" or "; or",
    // or the lead-in "requires-"; a quoted term inside running text follows a word.
    const definition = /^([“"]|‘‘|'')/.test(text) && last !== undefined && /([;:.\-—–]|; (and|or))$/.test(last);
    if (startsLabel || dedent || definition || last === undefined) {
      current.lines.push(text);
      // Only lettered paragraphs can be closed by a dedent; a numbered subsection wraps freely.
      labelIndent = lettered ? (opts.dedentBelow === 'text' ? (line.textIndent ?? line.indent) : line.indent) : -1;
      continue;
    }
    current.lines[current.lines.length - 1] = join(last, text, opts.dehyphenate);
  }
  close();
  return items;
}

/** Two lines of one paragraph as one: a word broken at the line end is joined, any other line end is a space. */
export function join(left: string, right: string, dehyphenate?: BuildOptions['dehyphenate']): string {
  const broken = /([A-Za-z]+)-$/.exec(left);
  const next = /^([a-z]+)/.exec(right);
  if (broken && next && dehyphenate) {
    const joined = dehyphenate(broken[1] ?? '', next[1] ?? '');
    if (joined !== null) return left.slice(0, -1 - (broken[1] ?? '').length) + joined + right.slice((next[1] ?? '').length);
    return left + right;
  }
  // A hyphen at a line end with no dictionary to consult is kept as printed ("Attorney-" + "General").
  if (/[A-Za-z]-$/.test(left)) return left + right;
  return left + ' ' + right;
}

/** Subsection numbers inside one section must run 1, 2, 3 ... */
export function checkSubsections(items: Item[], warn: (msg: string) => void): void {
  for (const item of items) {
    if (item.kind !== 'section') continue;
    let n = 0;
    for (const line of item.section.lines) {
      const m = /^\((\d+)\)/.exec(line);
      if (!m) continue;
      const got = Number(m[1]);
      if (got !== n + 1) warn(`s.${item.section.number}${item.section.letter ?? ''}: subsection (${got}) follows (${n})`);
      n = got;
    }
  }
}

export function renderCorpus(meta: Record<string, string>, items: Item[]): string {
  const out: string[] = ['---'];
  for (const [key, value] of Object.entries(meta)) out.push(`${key}: ${value}`);
  out.push('---', '');
  for (const item of items) {
    if (item.kind === 'division') {
      out.push(`# ${item.title}`, '');
      continue;
    }
    const s = item.section;
    // A regulation printed without a marginal note has no heading.
    out.push(`## ${s.number}${s.letter ?? ''}. ${s.heading}`.trimEnd(), '', ...s.lines, '');
  }
  return out.join('\n');
}

export interface Alteration {
  /** Short title of the amending Act. */
  act: string;
  source_url: string;
  source_sha256: string;
  /** Date of assent shown on the copy. */
  assent: string;
  /** Each change swaps one whole unit (a section, a subsection, a paragraph) for the amending Act's own words. */
  changes: { find: string; replace: string; why: string }[];
}

/** Applies amending Acts to a rendered corpus file, in order. Each `find` must match exactly once. */
export function applyAlterations(text: string, alterations: Alteration[]): string {
  let out = text;
  for (const alteration of alterations) {
    for (const change of alteration.changes) {
      const count = out.split(change.find).length - 1;
      if (count !== 1) throw new Error(`${alteration.act}: change must match exactly once, matched ${count}: "${change.find.slice(0, 60)}"`);
      out = out.replace(change.find, () => change.replace);
    }
  }
  return out;
}

/**
 * Dictionary-backed joiner for words broken across lines. "consti-" + "tuted" joins;
 * "twenty-" + "four" keeps its hyphen because both halves are words and the whole is not.
 */
export function dictionaryJoiner(words: Set<string>): NonNullable<BuildOptions['dehyphenate']> {
  const stems = (w: string) => [w, w.replace(/ies$/, 'y'), w.replace(/ied$/, 'y'), w.replace(/(es|ed|ly|s|d)$/, ''),
    w.replace(/ing$/, ''), w.replace(/ing$/, 'e'), w.replace(/ed$/, 'e')];
  const isWord = (w: string) => stems(w.toLowerCase()).some((stem) => stem.length > 1 && words.has(stem));
  return (left, right) => (isWord(left + right) || !(isWord(left) && isWord(right)) ? left + right : null);
}
