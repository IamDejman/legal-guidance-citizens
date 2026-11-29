// Acts published one to a page in a collection of HTML pages (PLAC's "Laws of Nigeria"):
//   node tools/extract/html-acts.ts <html-dir> <manifest.json> <out-dir>
// <html-dir> holds each page as <sn>.html, saved from the manifest's `source` address with {sn} filled in.
// manifest.json: { "collection", "source", "retrieved", "meta": { front matter every Act shares },
//   "acts": [{ "sn", "file", "title", "printed"?, "ref_prefix", "sha256", "lastSection", "notes"?, "fixes"? }],
//   "notExtracted": [{ "sn", "title", "reason" }], "leftOut": [{ "sn", "title", "reason" }] }
// Each page must be the one recorded (sha256), carry the title recorded (`printed` where the page misprints it), give
// sections 1 to lastSection, and show only the irregularities listed in `notes`. A page in notExtracted must still
// fail for the reason recorded. Anything else stops the run, so neither a changed page nor a changed reader can
// alter a text unseen. html-act.ts says how a page is read; the text is regrouped, never retyped.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractAct, NotExtracted } from './html-act.ts';
import { dictionaryJoiner, renderCorpus, type BuildOptions } from './lib.ts';

export interface ActEntry {
  /** The page's serial number in the collection. */
  sn: number;
  /** The corpus file's name without ".md"; the slug is the jurisdiction, a hyphen and this. */
  file: string;
  /** The Act's name, with its year where its own citation section gives one. */
  title: string;
  /** The title as the page prints it, where that is misprinted or differs from the citation section. */
  printed?: string;
  ref_prefix: string;
  sha256: string;
  lastSection: number;
  /** Irregularities of the page, kept as printed. */
  notes?: string[];
  fixes?: { find: string; replace: string; why: string }[];
}

export interface Manifest {
  collection: string;
  source: string;
  retrieved: string;
  meta: Record<string, string>;
  acts: ActEntry[];
  notExtracted: { sn: number; title: string; reason: string }[];
  leftOut: { sn: number; title: string; reason: string }[];
}

/** A citation is held back while it streams, so a prefix has to leave room for " s.123(4A)". */
export const MAX_PREFIX = 60;

const plain = (text: string): string => text.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** What is wrong with the manifest itself, before any page is read. */
export function checkManifest(m: Manifest): string[] {
  const errors: string[] = [];
  const seen = new Map<string, number>();
  const once = (kind: string, value: string, sn: number): void => {
    const key = `${kind} ${value.toLowerCase()}`;
    if (seen.has(key)) errors.push(`sn ${sn}: ${kind} "${value}" is also sn ${seen.get(key)}`);
    seen.set(key, sn);
  };
  for (const e of m.acts) {
    once('file', e.file, e.sn);
    once('title', e.title, e.sn);
    once('ref_prefix', e.ref_prefix, e.sn);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(e.file)) errors.push(`sn ${e.sn}: file "${e.file}" is not lower-case words joined by hyphens`);
    // A reference is cut at its first bracket to find its section, so a prefix cannot hold one.
    if (/[()[\]]/.test(e.ref_prefix)) errors.push(`sn ${e.sn}: ref_prefix "${e.ref_prefix}" holds a bracket`);
    if (e.ref_prefix.length > MAX_PREFIX) errors.push(`sn ${e.sn}: ref_prefix "${e.ref_prefix}" is over ${MAX_PREFIX} characters`);
  }
  const listed = [...m.acts, ...m.notExtracted, ...m.leftOut].map((e) => e.sn);
  for (const sn of new Set(listed.filter((sn, i) => listed.indexOf(sn) !== i))) errors.push(`sn ${sn} is listed twice`);
  return errors;
}

/** The corpus file for one Act, from its page. Throws when the page or its reading is not what the manifest records. */
export function buildAct(m: Manifest, e: ActEntry, page: Buffer, dehyphenate?: BuildOptions['dehyphenate']): string {
  const stop = (msg: string): never => {
    throw new Error(`sn ${e.sn} (${e.file}): ${msg}`);
  };
  const sha256 = createHash('sha256').update(page).digest('hex');
  if (sha256 !== e.sha256) stop(`the page's sha256 is ${sha256}, not the one recorded`);
  const act = extractAct(page.toString('utf8'), dehyphenate);
  if (plain(act.title) !== plain(e.printed ?? e.title.replace(/,\s*\d{4}$/, ''))) stop(`the page is titled "${act.title}"`);
  if (act.lastSection !== e.lastSection) stop(`the page gives sections 1 to ${act.lastSection}, the manifest ${e.lastSection}`);
  if (!same(act.warnings, e.notes ?? [])) stop(`the irregularities read are not the ones listed:\n  ${act.warnings.join('\n  ') || '(none)'}`);
  const coverage = [`sections 1 to ${act.lastSection}`, act.schedules && 'schedules omitted', act.subsidiary && 'subsidiary legislation omitted'];
  const { kind = '', jurisdiction = '', norm_tier = '', ...rest } = m.meta;
  let out = renderCorpus(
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
      source_url: m.source.replace('{sn}', String(e.sn)),
      source_sha256: sha256,
      retrieved: m.retrieved,
      ...rest,
    },
    act.items,
  );
  for (const fix of e.fixes ?? []) {
    const count = out.split(fix.find).length - 1;
    if (count !== 1) stop(`fix must match exactly once, matched ${count}: "${fix.find}"`);
    out = out.replace(fix.find, fix.replace);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [htmlDir, manifestPath, outDir] = process.argv.slice(2);
  if (!htmlDir || !manifestPath || !outDir) {
    console.error('usage: html-acts.ts <html-dir> <manifest.json> <out-dir>');
    process.exit(2);
  }
  const m = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest;
  const errors = checkManifest(m);
  let dehyphenate: BuildOptions['dehyphenate'];
  try {
    dehyphenate = dictionaryJoiner(new Set((await readFile('/usr/share/dict/words', 'utf8')).toLowerCase().split('\n')));
  } catch {
    errors.push('no system dictionary at /usr/share/dict/words: words broken across lines cannot be joined as recorded');
  }
  const page = (sn: number): Promise<Buffer> => readFile(path.join(htmlDir, `${sn}.html`));
  const files = new Map<string, string>();
  if (!errors.length) {
    for (const e of m.acts) {
      try {
        files.set(`${e.file}.md`, buildAct(m, e, await page(e.sn), dehyphenate));
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
    for (const e of m.notExtracted) {
      try {
        extractAct((await page(e.sn)).toString('utf8'), dehyphenate);
        errors.push(`sn ${e.sn} (${e.title}) is listed as not extracted and now reads cleanly`);
      } catch (err) {
        if (!(err instanceof NotExtracted)) throw err;
        if (err.message !== e.reason) errors.push(`sn ${e.sn} (${e.title}) now fails with: ${err.message}`);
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
  const notes = m.acts.reduce((n, e) => n + (e.notes?.length ?? 0), 0);
  console.log(`${files.size} Acts written, ${notes} irregularities kept as printed, ${m.notExtracted.length} pages not extracted, ${m.leftOut.length} left out`);
}
