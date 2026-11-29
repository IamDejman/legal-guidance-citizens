// Acts published one to a page in a collection of HTML pages (PLAC's "Laws of Nigeria"):
//   node tools/extract/html-acts.ts <html-dir> <manifest.json> <out-dir>
// <html-dir> holds each page as <sn>.html, saved from the manifest's `source` address with {sn} filled in.
// pdf-acts.ts runs the same manifest form over the Acts the collection publishes as PDF files, keyed by `pdf`.
// manifest.json: { "collection", "source", "retrieved", "meta": { front matter every Act shares },
//   "acts": [{ "sn" | "pdf", "file", "title", "printed"?, "ref_prefix", "sha256", "lastSection", "notes"?, "fixes"?,
//     "instruments"?: [{ "n", "file", "title", "printed"?, "ref_prefix", "lastSection", "citation"?, "notes"?, "fixes"? }],
//     "instrumentsNotExtracted"?: [{ "n", "title", "reason" }], "instrumentsLeftOut"?: [{ "n", "title", "reason" }] }],
//   "notExtracted": [{ "sn" | "pdf", "title", "reason" }], "leftOut": [{ "sn" | "pdf", "title", "reason" }] }
// Each source must be the one recorded (sha256), carry the title recorded (`printed` where the source misprints
// it), give sections 1 to lastSection, and show only the irregularities listed in `notes`. A source in notExtracted
// must still fail for the reason recorded. An instrument is a regulation, order or code printed after the Act with
// an Arrangement of its own; `n` is its place among them, and every one the source prints must be listed, read or
// not. Anything else stops the run, so neither a changed source nor a changed reader can alter a text unseen.
// html-act.ts says how a source is read; the text is regrouped, never retyped.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractBlocks, extractInstruments, NotExtracted, pageBlocks, type ActText } from './html-act.ts';
import type { Block } from './html-blocks.ts';
import { dictionaryJoiner, renderCorpus, type BuildOptions } from './lib.ts';

interface Fix { find: string; replace: string; why: string }

/** Where a source stands in the collection: a page's serial number, or a PDF file's path under the collection. */
interface Place { sn?: number; pdf?: string }

export interface InstrumentEntry {
  /** Its place among the instruments the source prints with an Arrangement of their own, from 1. */
  n: number;
  file: string;
  title: string;
  printed?: string;
  ref_prefix: string;
  /** The last regulation, rule, paragraph or article its Arrangement lists. */
  lastSection: number;
  /** How it is cited, where "<title>, subsidiary legislation under the <Act>" does not say it. */
  citation?: string;
  notes?: string[];
  fixes?: Fix[];
}

export interface ActEntry extends Place {
  /** The corpus file's name without ".md"; the slug is the jurisdiction, a hyphen and this. */
  file: string;
  /** The Act's name, with its year where its own citation section gives one. */
  title: string;
  /** The title as the source prints it, where that is misprinted or differs from the citation section. */
  printed?: string;
  ref_prefix: string;
  sha256: string;
  lastSection: number;
  /** Irregularities of the source, kept as printed. */
  notes?: string[];
  fixes?: Fix[];
  instruments?: InstrumentEntry[];
  /** Instruments the reader refuses, each for the reason recorded. */
  instrumentsNotExtracted?: { n: number; title: string; reason: string }[];
  /** Instruments that read and are kept out all the same. */
  instrumentsLeftOut?: { n: number; title: string; reason: string }[];
}

export interface Manifest {
  collection: string;
  source: string;
  retrieved: string;
  meta: Record<string, string>;
  acts: ActEntry[];
  notExtracted: (Place & { title: string; reason: string })[];
  leftOut: (Place & { title: string; reason: string })[];
}

/** A citation is held back while it streams, so a prefix has to leave room for " s.123(4A)". */
export const MAX_PREFIX = 60;

const plain = (text: string): string => text.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const place = (e: Place): string => e.pdf ?? `sn ${e.sn}`;

/** The address the source was fetched from. */
export const sourceUrl = (m: Manifest, e: Place): string => m.source.replace('{sn}', String(e.sn)).replace('{pdf}', encodeURI(e.pdf ?? ''));

/** What is wrong with the manifests themselves, before any source is read. Names are checked across all of them. */
export function checkManifest(...manifests: Manifest[]): string[] {
  const errors: string[] = [];
  const seen = new Map<string, string>();
  const once = (kind: string, value: string, at: string): void => {
    const key = `${kind} ${value.toLowerCase()}`;
    if (seen.has(key)) errors.push(`${at}: ${kind} "${value}" is also ${seen.get(key)}`);
    seen.set(key, at);
  };
  const named = (e: { file: string; title: string; ref_prefix: string }, at: string): void => {
    once('file', e.file, at);
    once('title', e.title, at);
    once('ref_prefix', e.ref_prefix, at);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(e.file)) errors.push(`${at}: file "${e.file}" is not lower-case words joined by hyphens`);
    // A reference is cut at its first bracket to find its section, so a prefix cannot hold one.
    if (/[()[\]]/.test(e.ref_prefix)) errors.push(`${at}: ref_prefix "${e.ref_prefix}" holds a bracket`);
    if (e.ref_prefix.length > MAX_PREFIX) errors.push(`${at}: ref_prefix "${e.ref_prefix}" is over ${MAX_PREFIX} characters`);
  };
  for (const m of manifests) {
    for (const e of m.acts) {
      named(e, place(e));
      for (const i of e.instruments ?? []) named(i, `${place(e)} instrument ${i.n}`);
      const ns = [...(e.instruments ?? []), ...(e.instrumentsNotExtracted ?? []), ...(e.instrumentsLeftOut ?? [])].map((i) => i.n);
      if (ns.some((n, i) => ns.indexOf(n) !== i)) errors.push(`${place(e)}: an instrument is listed twice`);
    }
    const listed = [...m.acts, ...m.notExtracted, ...m.leftOut].map(place);
    for (const at of new Set(listed.filter((at, i) => listed.indexOf(at) !== i))) errors.push(`${at} is listed twice`);
  }
  return errors;
}

/** An instrument's title says what it is: one made under an Act ranks below it. */
const MADE_UNDER = /\b(?:REGULATIONS?|RULES|ORDER|NOTICE|BYE-?LAWS|WARRANT|DIRECTIONS?)\b/i;

/**
 * The corpus files for one Act and the instruments held with it, by file name, the Act's first. `all` is the
 * source's printed lines. Throws when the source or its reading is not what the manifest records.
 */
export function buildFiles(m: Manifest, e: ActEntry, source: Buffer, all: Block[], dehyphenate?: BuildOptions['dehyphenate']): Map<string, string> {
  const stop = (msg: string): never => {
    throw new Error(`${place(e)} (${e.file}): ${msg}`);
  };
  const sha256 = createHash('sha256').update(source).digest('hex');
  if (sha256 !== e.sha256) stop(`the source's sha256 is ${sha256}, not the one recorded`);
  const { kind = '', jurisdiction = '', norm_tier = '', ...rest } = m.meta;
  const shared = { source_url: sourceUrl(m, e), source_sha256: sha256, retrieved: m.retrieved, ...rest };
  const fixed = (text: string, fixes: Fix[] | undefined): string => {
    let out = text;
    for (const fix of fixes ?? []) {
      const count = out.split(fix.find).length - 1;
      if (count !== 1) stop(`fix must match exactly once, matched ${count}: "${fix.find}"`);
      out = out.replace(fix.find, fix.replace);
    }
    return out;
  };
  /** Holds a reading to its entry: the title, the last unit and the irregularities recorded. */
  const check = (what: string, text: ActText, title: string, entry: { title: string; printed?: string; lastSection: number; notes?: string[] }): void => {
    if (plain(title) !== plain(entry.printed ?? entry.title.replace(/,\s*\d{4}$/, ''))) stop(`${what} is titled "${title}"`);
    if (text.lastSection !== entry.lastSection) stop(`${what} gives ${text.unit} 1 to ${text.lastSection}, the manifest ${entry.lastSection}`);
    if (!same(text.warnings, entry.notes ?? [])) stop(`the irregularities read in ${what} are not the ones listed:\n  ${text.warnings.join('\n  ') || '(none)'}`);
  };

  const act = extractBlocks(all, dehyphenate);
  check('the source', act, act.title, e);

  const printed = extractInstruments(all, dehyphenate);
  const held = e.instruments ?? [];
  const listed = [...held, ...(e.instrumentsNotExtracted ?? []), ...(e.instrumentsLeftOut ?? [])].map((i) => i.n).sort((a, b) => a - b);
  if (!same(listed.map(String), printed.map((_, i) => String(i + 1)))) {
    stop(`the source prints ${printed.length} instruments with an Arrangement of their own, the manifest lists ${listed.join(', ') || 'none'}`);
  }
  for (const out of e.instrumentsNotExtracted ?? []) {
    const got = printed[out.n - 1];
    if (got?.text) stop(`instrument ${out.n} (${out.title}) is listed as not extracted and now reads cleanly`);
    if (got?.reason !== out.reason) stop(`instrument ${out.n} (${out.title}) now fails with: ${got?.reason}`);
  }
  for (const out of e.instrumentsLeftOut ?? []) {
    if (plain(printed[out.n - 1]?.title ?? '') !== plain(out.title)) stop(`instrument ${out.n} is titled "${printed[out.n - 1]?.title}"`);
  }

  const files = new Map<string, string>();
  const own = (n: number): string => `${n} held on ${n === 1 ? 'its' : 'their'} own`;
  const under = held.filter((i) => printed[i.n - 1]?.subsidiary).length;
  const coverage = [
    `sections 1 to ${act.lastSection}`,
    (act.schedules || held.length > under) && `schedules omitted${held.length > under ? ` but for ${own(held.length - under)}` : ''}`,
    (act.subsidiary || under > 0) && `subsidiary legislation omitted${under ? ` but for ${own(under)}` : ''}`,
  ];
  files.set(`${e.file}.md`, fixed(renderCorpus(
    {
      slug: `${jurisdiction}-${e.file}`,
      title: e.title,
      ref_prefix: e.ref_prefix,
      kind,
      jurisdiction,
      norm_tier,
      citation: e.title,
      ...(act.commencement ? { effective_date: act.commencement } : {}),
      collection: m.collection,
      coverage: coverage.filter(Boolean).join(', '),
      ...shared,
    },
    act.items,
  ), e.fixes));

  for (const i of held) {
    const got = printed[i.n - 1];
    const text = got?.text ?? stop(`instrument ${i.n} (${i.title}) is not read: ${got?.reason}`);
    check(`instrument ${i.n}`, text, got?.title ?? '', i);
    const made = got?.subsidiary || MADE_UNDER.test(i.title);
    files.set(`${i.file}.md`, fixed(renderCorpus(
      {
        slug: `${jurisdiction}-${i.file}`,
        title: i.title,
        ref_prefix: i.ref_prefix,
        kind: made ? 'regulation' : kind,
        jurisdiction,
        norm_tier: made ? String(Number(norm_tier) + 1) : norm_tier,
        citation: i.citation ?? `${i.title}, ${got?.subsidiary ? 'subsidiary legislation under' : 'printed with'} the ${e.title}`,
        ...(text.commencement ? { effective_date: text.commencement } : {}),
        collection: m.collection,
        coverage: [`${text.unit} 1 to ${text.lastSection}`, text.schedules && 'schedules omitted'].filter(Boolean).join(', '),
        ...shared,
      },
      text.items,
    ), i.fixes));
  }
  return files;
}

/** The corpus file for one Act, from its page. */
export function buildAct(m: Manifest, e: ActEntry, page: Buffer, dehyphenate?: BuildOptions['dehyphenate']): string {
  return buildFiles(m, e, page, pageBlocks(page.toString('utf8')), dehyphenate).get(`${e.file}.md`) ?? '';
}

/**
 * Builds every file of a manifest and writes them, or writes nothing and says what is wrong. `load` gives a source's
 * bytes and its printed lines; the lines may be refused (NotExtracted) where the source cannot be read at all.
 */
export async function run(manifestPath: string, outDir: string, others: string[], load: (e: Place) => Promise<{ source: Buffer; lines: () => Block[] }>): Promise<void> {
  const read = async (file: string): Promise<Manifest> => JSON.parse(await readFile(file, 'utf8')) as Manifest;
  const m = await read(manifestPath);
  const errors = checkManifest(m, ...(await Promise.all(others.map(read))));
  let dehyphenate: BuildOptions['dehyphenate'];
  try {
    dehyphenate = dictionaryJoiner(new Set((await readFile('/usr/share/dict/words', 'utf8')).toLowerCase().split('\n')));
  } catch {
    errors.push('no system dictionary at /usr/share/dict/words: words broken across lines cannot be joined as recorded');
  }
  const files = new Map<string, string>();
  if (!errors.length) {
    for (const e of m.acts) {
      try {
        const { source, lines } = await load(e);
        for (const [name, text] of buildFiles(m, e, source, lines(), dehyphenate)) files.set(name, text);
      } catch (err) {
        errors.push(err instanceof NotExtracted ? `${place(e)} (${e.file}): ${err.message}` : err instanceof Error ? err.message : String(err));
      }
    }
    for (const e of m.notExtracted) {
      try {
        extractBlocks((await load(e)).lines(), dehyphenate);
        errors.push(`${place(e)} (${e.title}) is listed as not extracted and now reads cleanly`);
      } catch (err) {
        if (!(err instanceof NotExtracted)) throw err;
        if (err.message !== e.reason) errors.push(`${place(e)} (${e.title}) now fails with: ${err.message}`);
      }
    }
  }
  if (errors.length) {
    for (const e of errors) console.error(e);
    console.error(`${errors.length} problems, nothing written`);
    process.exit(1);
  }
  await mkdir(outDir, { recursive: true });
  for (const [name, text] of files) await writeFile(path.join(outDir, name), text);
  const notes = m.acts.reduce((n, e) => n + (e.notes?.length ?? 0) + (e.instruments ?? []).reduce((k, i) => k + (i.notes?.length ?? 0), 0), 0);
  const instruments = m.acts.reduce((n, e) => n + (e.instruments?.length ?? 0), 0);
  console.log(`${m.acts.length} Acts and ${instruments} instruments written, ${notes} irregularities kept as printed, ${m.notExtracted.length} sources not extracted, ${m.leftOut.length} left out`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [htmlDir, manifestPath, outDir, ...others] = process.argv.slice(2);
  if (!htmlDir || !manifestPath || !outDir) {
    console.error('usage: html-acts.ts <html-dir> <manifest.json> <out-dir> [other manifests whose names must not be reused]');
    process.exit(2);
  }
  await run(manifestPath, outDir, others, async (e) => {
    const source = await readFile(path.join(htmlDir, `${e.sn}.html`));
    return { source, lines: () => pageBlocks(source.toString('utf8')) };
  });
}
