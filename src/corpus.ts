import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const CORPUS_DIR = fileURLToPath(new URL('../corpus/', import.meta.url));

export interface CorpusProvision {
  level: 'part' | 'chapter' | 'section' | 'subsection' | 'paragraph';
  number: string | null;
  heading: string | null;
  text: string;
  /** Citable reference, unique within the instrument: "ACJA 2015 s.6(2)", or "2014 NGSC 15 para 37" in a judgment. */
  ref: string;
  parentRef: string | null;
  /** Context shown with a retrieved chunk. Empty for provisions that are never retrieved on their own. */
  headingPath: string;
}

export interface CorpusFile {
  file: string;
  meta: Record<string, string>;
  /** sha256 of the file. One instrument version per distinct checksum. */
  checksum: string;
  provisions: CorpusProvision[];
}

const REQUIRED = ['slug', 'title', 'ref_prefix', 'kind', 'jurisdiction', 'citation', 'extracted_by'];

/**
 * Corpus file format: `key: value` front matter between `---` lines, `# Part or Chapter`,
 * `## 12. Section heading`, then one paragraph per line. A line opening "(3)" starts
 * subsection 3; lettered paragraphs "(a)" stay inside the provision they belong to.
 *
 * A judgment (`kind: judgment`) holds selected passages instead: `## 37. Speaker` is paragraph 37
 * of the published judgment, cited "<prefix> para 37", and its lines are never split into subsections.
 *
 * A schedule kept with its Act is `## FOURTH SCHEDULE. Title`, cited "<prefix> Fourth Schedule". It is stored at
 * level `part`, holds its own text, and its lines are never split into subsections either. A long schedule is kept
 * as its printed Parts and lettered heads, `## THIRD SCHEDULE PART I F. Title`, cited "<prefix> Third Schedule Part I F".
 */
export function parseCorpus(raw: string, file = ''): CorpusFile {
  const lines = raw.split('\n');
  if (lines[0] !== '---') throw new Error(`${file}: missing front matter`);
  const end = lines.indexOf('---', 1);
  if (end < 0) throw new Error(`${file}: unterminated front matter`);

  const meta: Record<string, string> = {};
  for (const line of lines.slice(1, end)) {
    const at = line.indexOf(':');
    if (at < 0) throw new Error(`${file}: bad front matter line "${line}"`);
    meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  const judgment = meta.kind === 'judgment';
  for (const key of judgment ? REQUIRED : [...REQUIRED, 'norm_tier']) {
    if (!meta[key]) throw new Error(`${file}: front matter is missing "${key}"`);
  }
  const prefix = meta.ref_prefix ?? '';

  const provisions: CorpusProvision[] = [];
  const refs = new Set<string>();
  const add = (p: CorpusProvision): CorpusProvision => {
    if (refs.has(p.ref)) throw new Error(`${file}: duplicate reference ${p.ref}`);
    refs.add(p.ref);
    provisions.push(p);
    return p;
  };

  let division: CorpusProvision | null = null;
  let section: CorpusProvision | null = null;
  let block: CorpusProvision | null = null;

  for (const line of lines.slice(end + 1)) {
    if (!line.trim()) continue;

    if (line.startsWith('# ')) {
      const title = line.slice(2).trim();
      const m = /^(PART|CHAPTER)\s+([0-9IVXLC]+)\s*[-–—:]?\s*(.*)$/i.exec(title);
      const kind = m?.[1]?.toLowerCase() === 'chapter' ? 'chapter' : 'part';
      const label = kind === 'chapter' ? 'Chapter' : 'Part';
      // A source can print the same Part number twice (ACJA 2015 has two "PART 48"): keep both.
      let ref = m ? `${prefix} ${label} ${m[2]}` : `${prefix} ${title}`;
      for (let n = 2; refs.has(ref); n += 1) ref = `${ref.replace(/ \[\d+\]$/, '')} [${n}]`;
      division = add({
        level: kind,
        number: m?.[2] ?? null,
        heading: m?.[3] || title,
        text: '',
        ref,
        parentRef: null,
        headingPath: '',
      });
      section = block = null;
      continue;
    }

    if (line.startsWith('## ')) {
      const schedule = judgment ? null : /^## ([A-Z])([A-Z]+) SCHEDULE(?: PART ([IVX]+))?(?: ([A-Z]{1,2}))?\.\s*(.*)$/.exec(line);
      if (schedule) {
        const name = `${schedule[1]}${schedule[2]?.toLowerCase()} Schedule${schedule[3] ? ` Part ${schedule[3]}` : ''}${schedule[4] ? ` ${schedule[4]}` : ''}`;
        division = null;
        section = block = add({
          level: 'part',
          number: null,
          heading: schedule[5] || null,
          text: '',
          ref: `${prefix} ${name}`,
          parentRef: null,
          headingPath: `${prefix} > ${name} ${schedule[5] ?? ''}`.trim(),
        });
        continue;
      }
      const m = /^## (\d+[A-Z]?)\.\s*(.*)$/.exec(line);
      if (!m) throw new Error(`${file}: bad section heading "${line}"`);
      const at = judgment ? `para ${m[1]}` : `s.${m[1]}`;
      section = block = add({
        level: judgment ? 'paragraph' : 'section',
        number: m[1] ?? '',
        heading: m[2] || null,
        text: '',
        ref: `${prefix} ${at}`,
        parentRef: division?.ref ?? null,
        headingPath: `${prefix} > ${at} ${m[2] ?? ''}`.trim(),
      });
      continue;
    }

    if (!section || !block) throw new Error(`${file}: text outside any section: "${line.slice(0, 60)}"`);
    const sub = section.level === 'section' ? /^\((\d+[A-Z]?)\)/.exec(line) : null;
    const ref = sub ? `${section.ref}(${sub[1]})` : '';
    // A repeated number is a source irregularity, not a new subsection: keep it in the open block.
    if (sub && !refs.has(ref)) {
      block = add({
        level: 'subsection',
        number: sub[1] ?? '',
        heading: null,
        text: line,
        ref,
        parentRef: section.ref,
        headingPath: section.headingPath,
      });
      continue;
    }
    block.text = block.text ? `${block.text}\n${line}` : line;
  }

  return { file, meta, checksum: createHash('sha256').update(raw).digest('hex'), provisions };
}

/** Every `*.md` corpus file under `dir`, except READMEs, in a stable order. */
export async function readCorpus(dir: string = CORPUS_DIR): Promise<CorpusFile[]> {
  const entries = await readdir(dir, { recursive: true });
  const files = entries.filter((f) => f.endsWith('.md') && path.basename(f) !== 'README.md').sort();
  return Promise.all(files.map(async (f) => parseCorpus(await readFile(path.join(dir, f), 'utf8'), f)));
}
