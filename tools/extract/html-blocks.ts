// Turns a law page's HTML into the paragraphs a reader sees, in order, with the few facts about
// each that tell a heading from text: whether it is bold, italic or centred, and its number in a list.
// Nothing is added or reworded: tags go, entities become their characters, runs of spaces become one.

export interface Block {
  text: string;
  /** Every character is bold. */
  bold: boolean;
  /** The leading bold run, when only the start is bold: "3. Heading" before the first words of a section. */
  boldLead: string;
  italic: boolean;
  center: boolean;
  /** The number an ordered list gives this item, shown by the browser but not in the text. */
  item: number | null;
  /** Inside a table: cells of a row are joined with " | ". */
  table: boolean;
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', hellip: '…', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', pound: '£', sect: '§',
  times: '×', divide: '÷', middot: '·', bull: '•', copy: '©', reg: '®', acute: '´', prime: '′', Prime: '″',
  shy: '', ensp: ' ', emsp: ' ', thinsp: ' ', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ouml: 'ö', uuml: 'ü',
  euro: '€', cent: '¢', yen: '¥', plusmn: '±', sup1: '¹', sup2: '²', sup3: '³', micro: 'µ', para: '¶', laquo: '«', raquo: '»',
  iexcl: '¡', iquest: '¿', ordm: 'º', ordf: 'ª', not: '¬', macr: '¯', cedil: '¸', uml: '¨', brvbar: '¦', curren: '¤',
  minus: '−', le: '≤', ge: '≥', ne: '≠', lsaquo: '‹', rsaquo: '›', sbquo: '‚', bdquo: '„', dagger: '†', Dagger: '‡',
  tilde: '˜', circ: 'ˆ', oline: '‾', frasl: '⁄', trade: '™', larr: '←', rarr: '→', Ntilde: 'Ñ', ntilde: 'ñ',
  aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú', Eacute: 'É', ecirc: 'ê', ocirc: 'ô', acirc: 'â', icirc: 'î', ucirc: 'û',
  auml: 'ä', euml: 'ë', iuml: 'ï', aring: 'å', oslash: 'ø', aelig: 'æ', szlig: 'ß', alpha: 'α', beta: 'β', gamma: 'γ', mu: 'μ', pi: 'π',
  Omega: 'Ω', omega: 'ω', delta: 'δ', Delta: 'Δ', sigma: 'σ', Sigma: 'Σ', theta: 'θ', lambda: 'λ', radic: '√', infin: '∞', asymp: '≈',
};

export function decode(text: string, unknown: (name: string) => void): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code === 160 ? ' ' : String.fromCodePoint(code);
    }
    const ch = ENTITIES[name];
    if (ch === undefined) {
      unknown(name);
      return whole;
    }
    return ch;
  });
}

const BREAKS = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'tr', 'table', 'ol', 'ul', 'br', 'blockquote', 'pre', 'hr', 'center', 'dd', 'dt', 'dl', 'tbody', 'thead', 'caption']);

/** The blocks of `html`. `unknown` is told of any entity this file does not know. */
export function blocks(html: string, unknown: (name: string) => void = () => {}): Block[] {
  const out: Block[] = [];
  let text = '';
  let boldChars = 0;
  let italicChars = 0;
  let chars = 0;
  let lead = '';
  let leadOpen = true;
  let bold = 0;
  let italic = 0;
  let item: number | null = null;
  /** Centring set by the open block tags, innermost last. */
  const centers: { tag: string; center: boolean }[] = [];
  /** The next number of each open ordered list; null for a bulleted one. */
  const lists: (number | null)[] = [];
  let table = 0;
  let cellOpen = false;

  const flush = () => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean) {
      out.push({
        text: clean,
        bold: chars > 0 && boldChars === chars,
        boldLead: boldChars === chars ? '' : lead.replace(/\s+/g, ' ').trim(),
        italic: chars > 0 && italicChars === chars,
        center: centers.some((c) => c.center),
        item,
        table: table > 0,
      });
    }
    text = '';
    boldChars = italicChars = chars = 0;
    lead = '';
    leadOpen = true;
    if (clean) item = null;
  };

  for (const m of html.replace(/<!--[^]*?-->/g, '').replace(/<(script|style)\b[^]*?<\/\1>/gi, '').matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)|</g)) {
    if (m[3] !== undefined || m[0] === '<') {
      const piece = decode(m[3] ?? '<', unknown);
      text += piece;
      const n = piece.replace(/\s/g, '').length;
      chars += n;
      if (bold > 0) boldChars += n;
      if (italic > 0) italicChars += n;
      if (leadOpen) {
        if (bold > 0) lead += piece;
        else if (n > 0) leadOpen = false;
      }
      continue;
    }
    const tag = (m[1] ?? '').toLowerCase();
    const closing = m[0][1] === '/';
    const attrs = m[2] ?? '';
    if (tag === 'strong' || tag === 'b') bold = Math.max(0, bold + (closing ? -1 : 1));
    else if (tag === 'em' || tag === 'i') italic = Math.max(0, italic + (closing ? -1 : 1));
    else if (tag === 'td' || tag === 'th') {
      if (!closing) {
        if (cellOpen && text.trim()) text += ' | ';
        cellOpen = true;
      }
    } else if (BREAKS.has(tag)) {
      // Inside a table only a row ends a block: the paragraphs of a cell stay in their row.
      if (table > 0 && tag !== 'tr' && tag !== 'table') {
        if (text && !/\s$/.test(text)) text += ' ';
      } else flush();
      if (tag === 'tr') cellOpen = false;
      if (tag === 'table') table = Math.max(0, table + (closing ? -1 : 1));
      if (tag === 'ol' || tag === 'ul') {
        if (closing) lists.pop();
        else lists.push(tag === 'ol' ? Number(/\bstart\s*=\s*["']?(\d+)/i.exec(attrs)?.[1] ?? 1) : null);
      }
      if (tag === 'li' && !closing) {
        const value = /\bvalue\s*=\s*["']?(\d+)/i.exec(attrs)?.[1];
        const next = lists.at(-1);
        item = value !== undefined ? Number(value) : next ?? null;
        if (lists.length && next !== null && next !== undefined) lists[lists.length - 1] = (item ?? next) + 1;
      }
      if (tag !== 'br' && tag !== 'hr') {
        if (closing) {
          const at = centers.map((c) => c.tag).lastIndexOf(tag);
          if (at >= 0) centers.length = at;
        } else {
          centers.push({ tag, center: tag === 'center' || /align\s*=\s*["']?center|text-align:\s*center|rtecenter/i.test(attrs) });
        }
      }
    }
  }
  flush();
  return out;
}
