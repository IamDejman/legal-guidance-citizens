// Statute with a real text layer: `pdftotext -layout act.pdf act.txt`, then
//   node tools/extract/text-layer.ts act.txt meta.json out.md
// meta.json: { "meta": {front matter}, "start": "ENACTED by", "end": "FIRST SCHEDULE",
//              "marginColumn": 94, "firstSection": 1, "lastSection": 495 }

import { readFile, writeFile } from 'node:fs/promises';
import { buildItems, checkSubsections, renderCorpus, type LayoutLine } from './lib.ts';

interface Config {
  meta: Record<string, string>;
  start: string;
  end: string;
  marginColumn: number;
  firstSection: number;
  lastSection: number;
}

const [txtPath, configPath, outPath] = process.argv.slice(2);
if (!txtPath || !configPath || !outPath) {
  console.error('usage: text-layer.ts <layout.txt> <config.json> <out.md>');
  process.exit(2);
}

const config = JSON.parse(await readFile(configPath, 'utf8')) as Config;
const raw = (await readFile(txtPath, 'utf8')).replace(/\f/g, '\n').split('\n');
const from = raw.findIndex((l) => l.includes(config.start));
const to = raw.findIndex((l, i) => i > from && l.trimStart().startsWith(config.end));
if (from < 0 || to < 0) throw new Error('start or end marker not found');

const lines: LayoutLine[] = [];
for (const full of raw.slice(from + 1, to)) {
  if (/^\s*\d{1,3}\s*$/.test(full)) continue; // page number
  let body = full;
  let margin: string | undefined;
  for (const gap of full.matchAll(/ {2,}(?=\S)/g)) {
    const at = gap.index + gap[0].length;
    if (at >= config.marginColumn) {
      body = full.slice(0, gap.index);
      margin = full.slice(at).replace(/\s+/g, ' ');
      break;
    }
  }
  lines.push({ indent: body.length - body.trimStart().length, text: body.replace(/\s+/g, ' '), margin });
}

const warnings: string[] = [];
const warn = (msg: string) => warnings.push(msg);
const items = buildItems(lines, { firstSection: config.firstSection, division: /^PART \d+\s*[-–]/, dedentBelow: 'label' }, warn);
checkSubsections(items, warn);

const sections = items.filter((i) => i.kind === 'section');
const last = sections.at(-1);
if (last?.kind !== 'section' || last.section.number !== config.lastSection) {
  throw new Error(`expected to end at section ${config.lastSection}, ended at ${last?.kind === 'section' ? last.section.number : 'none'}`);
}
for (const item of sections) {
  if (item.kind === 'section' && !item.section.heading) warn(`s.${item.section.number}: no marginal note`);
  if (item.kind === 'section' && !item.section.lines.length) warn(`s.${item.section.number}: empty`);
}

await writeFile(outPath, renderCorpus(config.meta, items));
console.log(`${sections.length} sections, ${warnings.length} warnings`);
for (const w of warnings) console.log('  ' + w);
