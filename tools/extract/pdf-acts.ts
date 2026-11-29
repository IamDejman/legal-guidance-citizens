// Acts a collection publishes as PDF files with a text layer (PLAC's "Laws of Nigeria"):
//   node tools/extract/pdf-acts.ts <pdf-dir> <manifest.json> <out-dir> [other manifests]
// <pdf-dir> holds each file at its `pdf` path, saved from the manifest's `source` address with {pdf} filled in.
// The manifest and its checks are html-acts.ts's; pdf-blocks.ts says how a file's printed lines are found.
// The lines come from poppler's pdftohtml, in the version the manifest's `extraction` names: another version can
// place a run of text differently, so it is refused until the manifest is read again with it.

import { execFileSync, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NotExtracted } from './html-act.ts';
import { run, type Manifest } from './html-acts.ts';
import type { Block } from './html-blocks.ts';
import { pdfBlocks } from './pdf-blocks.ts';

/** The printed lines of a PDF file. A file whose pages are pictures of the print has none and is refused. */
export function pdfLines(file: string): Block[] {
  const xml = execFileSync('pdftohtml', ['-xml', '-i', '-stdout', file], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8');
  const unknown = new Set<string>();
  const all = pdfBlocks(xml, (name) => unknown.add(name));
  if (unknown.size) throw new NotExtracted(`unknown entities: ${[...unknown].join(', ')}`);
  if (all.length < 5) throw new NotExtracted('no text layer: the pages are scans');
  return all;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [pdfDir, manifestPath, outDir, ...others] = process.argv.slice(2);
  if (!pdfDir || !manifestPath || !outDir) {
    console.error('usage: pdf-acts.ts <pdf-dir> <manifest.json> <out-dir> [other manifests whose names must not be reused]');
    process.exit(2);
  }
  const m = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest;
  const recorded = /pdftohtml ([\d.]+)/.exec(m.meta.extraction ?? '')?.[1];
  const here = /version ([\d.]+)/.exec(spawnSync('pdftohtml', ['-v'], { encoding: 'utf8' }).stderr ?? '')?.[1];
  if (!recorded || recorded !== here) {
    console.error(`the manifest was read with pdftohtml ${recorded ?? '(not named)'}, this is ${here ?? 'not installed'}: nothing written`);
    process.exit(1);
  }
  await run(manifestPath, outDir, others, async (e) => {
    const file = path.join(pdfDir, e.pdf ?? '');
    return { source: await readFile(file), lines: () => pdfLines(file) };
  });
}
