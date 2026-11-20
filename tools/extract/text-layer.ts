// Statute with a real text layer: `pdftotext -layout act.pdf act.txt`, then
//   node tools/extract/text-layer.ts act.txt config.json out.md
// config.json: { "meta": {front matter}, "start": "ENACTED by", "end": "FIRST SCHEDULE",
//                "marginColumn": 94, "firstSection": 1, "lastSection": 495 }
// Optional: "division" (regex for Part headings), "drop" (regexes for running headers and
// footers), "headingInline", "dedentBelow", and "fixes" ({find, replace, why}), each of which
// must match the output exactly once. Without them the tool behaves as it always has.

import { readFile, writeFile } from 'node:fs/promises';
import { buildItems, checkSubsections, renderCorpus, type LayoutLine } from './lib.ts';

interface Config {
  meta: Record<string, string>;
  start: string;
  end: string;
  /** Text starting at or right of this column is a marginal note. Omit when headings are inline. */
  marginColumn?: number;
  firstSection: number;
  lastSection: number;
  division?: string;
  drop?: string[];
  headingInline?: boolean;
  dedentBelow?: 'label' | 'text';
  fixes?: { find: string; replace: string; why: string }[];
}

const [txtPath, configPath, outPath] = process.argv.slice(2);
if (!txtPath || !configPath || !outPath) {
  console.error('usage: text-layer.ts <layout.txt> <config.json> <out.md>');
  process.exit(2);
}

const config = JSON.parse(await readFile(configPath, 'utf8')) as Config;
const drop = (config.drop ?? []).map((d) => new RegExp(d));
const raw = (await readFile(txtPath, 'utf8')).replace(/\f/g, '\n').split('\n');
const from = raw.findIndex((l) => l.includes(config.start));
const to = raw.findIndex((l, i) => i > from && l.trimStart().startsWith(config.end));
if (from < 0 || to < 0) throw new Error('start or end marker not found');

const lines: LayoutLine[] = [];
for (const full of raw.slice(from + 1, to)) {
  if (/^\s*\d{1,3}\s*$/.test(full)) continue; // page number
  if (drop.some((d) => d.test(full))) continue;
  let body = full;
  let margin: string | undefined;
  for (const gap of config.marginColumn === undefined ? [] : full.matchAll(/ {2,}(?=\S)/g)) {
    const at = gap.index + gap[0].length;
    if (at >= (config.marginColumn ?? 0)) {
      body = full.slice(0, gap.index);
      margin = full.slice(at).replace(/\s+/g, ' ');
      break;
    }
  }
  lines.push({ indent: body.length - body.trimStart().length, text: body.replace(/\s+/g, ' '), margin });
}

const warnings: string[] = [];
const warn = (msg: string) => warnings.push(msg);
const items = buildItems(
  lines,
  {
    firstSection: config.firstSection,
    division: new RegExp(config.division ?? '^PART \\d+\\s*[-–]'),
    dedentBelow: config.dedentBelow ?? 'label',
    headingInline: config.headingInline,
  },
  warn,
);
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

let out = renderCorpus(config.meta, items);
for (const fix of config.fixes ?? []) {
  const count = out.split(fix.find).length - 1;
  if (count !== 1) throw new Error(`fix must match exactly once, matched ${count}: "${fix.find}"`);
  out = out.replace(fix.find, fix.replace);
}
await writeFile(outPath, out);
console.log(`${sections.length} sections, ${config.fixes?.length ?? 0} fixes, ${warnings.length} warnings`);
for (const w of warnings) console.log('  ' + w);
