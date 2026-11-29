import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { parseCorpus, readCorpus } from '../src/corpus.ts';
import { blocks } from '../tools/extract/html-blocks.ts';
import { alike, extractAct, extractInstruments, finished, NotExtracted, pageBlocks, readLabels, splitRunOns, unwrap } from '../tools/extract/html-act.ts';
import { buildAct, buildFiles, checkManifest, MAX_PREFIX, sourceUrl, type ActEntry, type InstrumentEntry, type Manifest } from '../tools/extract/html-acts.ts';

// An invented Act in the form of a page of the collection: one <p> to a printed line, headings in bold.
const p = (text: string, attrs = ''): string => `<p${attrs}>${text}</p>`;
const head = (text: string): string => p(`<strong>${text}</strong>`);
const PAGE = [
  p('SAMPLE MARKETS ACT'),
  p('ARRANGEMENT OF SECTIONS', ' align="center"'),
  p('SECTION'),
  p('1. Establishment of the Board.'),
  p('2. Licence to keep a market stall.'),
  p('3. Short title.'),
  p('SCHEDULE'),
  p('SAMPLE MARKETS ACT', ' align="center"'),
  p('<strong>An Act to make provision for markets.</strong>', ' align="center"'),
  p('[1st April, 1990]'),
  p('[Commencement.]', ' align="center"'),
  head('1. Establishment of the Board'),
  p('(l) There is established a Board which shall keep a register of&nbsp;markets and'),
  p('of stall holders.'),
  p('(2) The Board may, subject to subsection'),
  p('(1) of this section, appoint an inspector.'),
  head('2. Licence to keep a market'),
  p('stall'),
  p('(1) No person shall keep a stall without a licence. (2) A licence lasts one year.'),
  p('____________'),
  head('3. Short title'),
  p('This Act may be cited as the Sample Markets Act.'),
  p('SCHEDULE', ' align="center"'),
  p('Fees payable for a licence.'),
  head('SUBSIDIARY LEGISLATION'),
  p('Sample Markets Regulations'),
].join('\n');

test('a page becomes its paragraphs, with what tells a heading from text', () => {
  const unknown: string[] = [];
  const out = blocks(
    '<p align="center"><b>PART I</b></p><p><strong>3. Bail</strong> A suspect &amp; a surety&nbsp;&mdash; both.</p><ol start="4"><li>Four</li><li>Five</li></ol>'
      + '<table><tr><td>Fee</td><td><p>N50</p></td></tr></table><p><i>note</i> &bogus;</p><script>x()</script><!-- gone -->',
    (name) => unknown.push(name),
  );
  assert.deepEqual(out.map((b) => b.text), ['PART I', '3. Bail A suspect & a surety — both.', 'Four', 'Five', 'Fee | N50', 'note &bogus;']);
  assert.deepEqual([out[0]?.bold, out[0]?.center, out[1]?.bold, out[1]?.boldLead], [true, true, false, '3. Bail']);
  assert.deepEqual(out.map((b) => b.item), [null, null, 4, 5, null, null]);
  assert.equal(out[4]?.table, true);
  assert.deepEqual(unknown, ['bogus']);
});

test('headings are compared by their letters, and a paragraph is finished at a stop', () => {
  assert.equal(alike('Short title.', 'SHORT TITLE'), 1);
  assert.ok(alike('Power to make regulations', 'Power to make regulation') > 0.9);
  assert.ok(alike('Short title', 'Interpretation') < 0.5);
  for (const text of ['It ends here.', 'the following \u2013', 'that is to say:', '(a) one; and', '"stall" means a stall;']) assert.equal(finished(text), true, text);
  // A hyphen after a letter may be a word broken at the end of a line.
  for (const text of ['It runs on', 'subject to subsection', 'unless the context otherwise re-']) assert.equal(finished(text), false, text);
});

test('printed lines are regrouped into paragraphs', () => {
  const lines = (...text: string[]): { text: string; table: boolean }[] => text.map((t) => ({ text: t, table: false }));
  // A label opens a paragraph, except a number that a cross-reference carried onto the next line.
  assert.deepEqual(unwrap(lines('(1) The Board may, subject to subsection', '(2) of this section, act.', '(2) It shall report.'), undefined), [
    '(1) The Board may, subject to subsection (2) of this section, act.',
    '(2) It shall report.',
  ]);
  // A margin note printed inside a sentence is moved to after it; nothing is dropped.
  assert.deepEqual(unwrap(lines('The Minister may make', '[1990 No. 4.]', 'regulations.', 'They bind all.'), undefined), [
    'The Minister may make regulations.',
    '[1990 No. 4.]',
    'They bind all.',
  ]);
  assert.deepEqual(unwrap([{ text: 'Fee | N50', table: true }, { text: 'and more', table: false }], undefined), ['Fee | N50', 'and more']);
});

test('a subsection printed on the end of the one before it gets its own line', () => {
  assert.deepEqual(splitRunOns(['(1) It lasts a year. (2) It may be renewed; (3) A fee is due.', 'See rule 4. (9) Not next.']), [
    '(1) It lasts a year.',
    '(2) It may be renewed;',
    '(3) A fee is due.',
    'See rule 4. (9) Not next.',
  ]);
});

test('a label misread in transcription is read by its place in the sequence', () => {
  const subs = ['(l) First.', '(2) Second.', '(3) Third.', '(4) Fourth.', '(S) Fifth.'];
  assert.equal(readLabels(subs), 2);
  assert.deepEqual(subs.map((l) => l.slice(0, 3)), ['(1)', '(2)', '(3)', '(4)', '(5)']);
  const letters = ['(j) ten;', '(k) eleven;', '(1) twelve;', '(m) thirteen;', '(n) fourteen;', '(0) fifteen.'];
  assert.equal(readLabels(letters), 2);
  assert.deepEqual([letters[2], letters[5]], ['(l) twelve;', '(o) fifteen.']);
  // "(l)" with no "(2)" after it is a lettered paragraph, and stays one.
  const alone = ['(l) twelve.'];
  assert.equal(readLabels(alone), 0);
  assert.deepEqual(alone, ['(l) twelve.']);
});

test('an Act is read from its page: every section the Arrangement lists, in order, and no more', () => {
  const act = extractAct(PAGE);
  assert.equal(act.title, 'SAMPLE MARKETS ACT');
  assert.equal(act.commencement, '1990-04-01');
  assert.deepEqual([act.lastSection, act.schedules, act.subsidiary], [3, true, true]);
  const text = JSON.stringify(act.items);
  // The heading broken over two lines is whole again, as the Arrangement gives it.
  assert.match(text, /Licence to keep a market stall/);
  assert.match(text, /\(1\) There is established a Board which shall keep a register of markets and of stall holders\./);
  assert.match(text, /\(2\) The Board may, subject to subsection \(1\) of this section, appoint an inspector\./);
  assert.match(text, /"\(1\) No person shall keep a stall without a licence\."/);
  assert.match(text, /"\(2\) A licence lasts one year\."/);
  // The schedule, the subsidiary legislation, the long title and the rule line are not part of any section.
  assert.doesNotMatch(text, /Fees payable|Regulations|An Act to make|____/);
  assert.ok(act.labelsRead >= 1);
});

test('a page that does not give every listed section is not extracted', () => {
  const missing = PAGE.replace(/<p><strong>3\. Short title<\/strong><\/p>\n<p>This Act may be cited as the Sample Markets Act\.<\/p>\n/, '');
  assert.notEqual(missing, PAGE);
  assert.throws(() => extractAct(missing), NotExtracted);
  assert.throws(() => extractAct(PAGE.replace('ARRANGEMENT OF SECTIONS', 'CONTENTS')), /no Arrangement of Sections/);
  assert.throws(() => extractAct(PAGE.replace('a stall without', 'a stall &bogus; without')), /unknown entities: bogus/);
  // "No Subsidiary Legislation" under the heading is not subsidiary legislation left out.
  assert.equal(extractAct(PAGE.replace('Sample Markets Regulations', 'No Subsidiary Legislation')).subsidiary, false);
});

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const ENTRY: ActEntry = { sn: 7, file: 'sample-markets-act', title: 'Sample Markets Act', ref_prefix: 'Sample Markets Act', sha256: sha(PAGE), lastSection: 3, notes: extractAct(PAGE).warnings };
const MANIFEST: Manifest = {
  collection: 'sample-collection',
  source: 'https://laws.example/print.php?sn={sn}',
  retrieved: '2026-01-01',
  meta: { kind: 'statute', jurisdiction: 'ng', norm_tier: '2', status: 'unverified', extracted_by: 'extraction-pipeline' },
  acts: [ENTRY],
  notExtracted: [],
  leftOut: [],
};

test('a corpus file is written only from the page the manifest records', () => {
  const file = parseCorpus(buildAct(MANIFEST, ENTRY, Buffer.from(PAGE)), 'sample-markets-act.md');
  assert.deepEqual(
    [file.meta.slug, file.meta.collection, file.meta.status, file.meta.source_url, file.meta.coverage, file.meta.effective_date],
    ['ng-sample-markets-act', 'sample-collection', 'unverified', 'https://laws.example/print.php?sn=7', 'sections 1 to 3, schedules omitted, subsidiary legislation omitted', '1990-04-01'],
  );
  assert.deepEqual(file.provisions.map((x) => x.ref), [
    'Sample Markets Act s.1', 'Sample Markets Act s.1(1)', 'Sample Markets Act s.1(2)',
    'Sample Markets Act s.2', 'Sample Markets Act s.2(1)', 'Sample Markets Act s.2(2)', 'Sample Markets Act s.3',
  ]);
  const build = (change: Partial<ActEntry>, page = PAGE): string => buildAct(MANIFEST, { ...ENTRY, ...change }, Buffer.from(page));
  assert.throws(() => build({}, `${PAGE}\n`), /sha256 is [0-9a-f]{64}, not the one recorded/);
  assert.throws(() => build({ title: 'Sample Fairs Act' }), /the source is titled "SAMPLE MARKETS ACT"/);
  assert.throws(() => build({ lastSection: 4 }), /gives sections 1 to 3, the manifest 4/);
  assert.throws(() => build({ notes: [...(ENTRY.notes ?? []), 'an irregularity the page does not show'] }), /irregularities read in the source are not the ones listed/);
  // A correction is a recorded replacement that must match once.
  assert.match(build({ fixes: [{ find: 'one year', replace: 'one year only', why: 'test' }] }), /A licence lasts one year only\./);
  assert.throws(() => build({ fixes: [{ find: 'licence', replace: 'permit', why: 'test' }] }), /fix must match exactly once, matched \d+/);
});

test('a manifest is refused when two Acts share a name, or a prefix cannot be cited', () => {
  assert.deepEqual(checkManifest(MANIFEST), []);
  const errors = checkManifest({
    ...MANIFEST,
    acts: [ENTRY, { ...ENTRY, sn: 8 }, { ...ENTRY, sn: 9, file: 'Other Act', title: 'Other Act', ref_prefix: `Other (Act) ${'x'.repeat(MAX_PREFIX)}` }],
    leftOut: [{ sn: 7, title: 'Sample Markets Act', reason: 'test' }],
  });
  for (const want of [/sn 8: file "sample-markets-act" is also sn 7/, /sn 8: title/, /sn 8: ref_prefix/, /sn 9: file "Other Act" is not lower-case/, /holds a bracket/, /is over 60 characters/, /sn 7 is listed twice/]) {
    assert.ok(errors.some((e) => want.test(e)), String(want));
  }
});

// An invented Act with what the harder sources print: a lettered section, an asterisk before a number, a section
// printed as repealed, and two instruments after it, the second with its title cut short.
const FAIRS = [
  p('SAMPLE FAIRS ACT'),
  p('ARRANGEMENT OF SECTIONS', ' align="center"'),
  p('SECTION'),
  p('1. Establishment of the Fair.'),
  p('2. Fees.'),
  p('2A. Refund of fees.'),
  p('3. (Repealed by 1972 No. 9)'),
  p('4. Short title.'),
  p('SAMPLE FAIRS ACT', ' align="center"'),
  p('<strong>An Act to make provision for fairs.</strong>', ' align="center"'),
  p('[1st April, 1990]'),
  p('[Commencement.]', ' align="center"'),
  head('1. Establishment of the Fair'),
  p('There is established a Fair, which shall be held-'),
  p('(a) at a place the Board names; and'),
  p('(b) on a day it names.'),
  head('*2. Fees'),
  p('(1) A fee is payable.'),
  p('(2) The fee is set by the Board.'),
  head('2A. Refund of fees'),
  p('A fee paid in error is refunded.'),
  head('3. (Repealed by 1972 No. 9)'),
  head('4. Short title'),
  p('This Act may be cited as the Sample Fairs Act.'),
  head('SUBSIDIARY LEGISLATION'),
  p('SAMPLE FAIRS REGULATIONS'),
  p('[L.N. 5 of 1991.]'),
  p('ARRANGEMENT OF REGULATIONS', ' align="center"'),
  p('REGULATION'),
  p('1. Opening hours.'),
  p('2. Citation.'),
  p('SAMPLE FAIRS REGULATIONS', ' align="center"'),
  p('[1st May, 1991]'),
  p('[Commencement.]', ' align="center"'),
  head('1. Opening hours'),
  p('A fair opens at dawn.'),
  head('2. Citation'),
  p('These Regulations may be cited as the Sample Fairs Regulations.'),
  p('SAMPLE FAIRS (CLOSING'),
  p('ARRANGEMENT OF PARAGRAPHS', ' align="center"'),
  p('1. Closing.'),
  p('2. Citation.'),
  head('1. Closing'),
  p('A fair closes at dusk.'),
  head('2. Citation'),
  p('This Order may be cited as the Sample Fairs (Closing) Order.'),
].join('\n');

const sections = (page: string) => extractAct(page).items.flatMap((i) => (i.kind === 'section' ? [i.section] : []));

test('a lettered section, a starred number and a repealed section are read as the Arrangement lists them', () => {
  const act = extractAct(FAIRS);
  const read = sections(FAIRS);
  assert.deepEqual(read.map((s) => `${s.number}${s.letter ?? ''}`), ['1', '2', '2A', '3', '4']);
  assert.deepEqual([act.lastSection, act.subsidiary], [4, true]);
  assert.deepEqual(act.warnings, ['s.2 has an asterisk before its number', '1 sections printed as repealed or deleted, with no text']);
  // A dash that opens a list is not a word broken at the end of its line: the items stay apart.
  assert.deepEqual(read[0]?.lines, ['There is established a Fair, which shall be held-', '(a) at a place the Board names; and', '(b) on a day it names.']);
  // A repealed section keeps its place and the note printed for it, and has no text.
  assert.deepEqual([read[3]?.heading, read[3]?.lines], ['(Repealed by 1972 No. 9)', []]);
});

// An invented Act whose file opens on its Arrangement, as the collection's PDFs do.
const fund = (o: { title?: string; list: string[]; refunds: string[]; last: number }): string => [
  p('ARRANGEMENT OF SECTIONS', ' align="center"'),
  p('SECTION'),
  ...o.list.map((line) => p(line)),
  ...(o.title ? [p(o.title, ' align="center"')] : []),
  p('<strong>An Act to establish a fund.</strong>', ' align="center"'),
  head('1. Establishment of the Fund'),
  p('There is established a Fund.'),
  head('2. Payments'),
  ...o.refunds,
  p('A payment made in error is refunded.'),
  head(`${o.last}. Short title`),
  p('This Act may be cited as the Sample Fund Act.'),
].join('\n');
const LISTED = ['1. Establishment of the Fund.', '2. Payments.', '3. Refunds.', '4. Short title.'];
const REFUNDS = [p('Payments are made as prescribed by law.'), head('3. Refunds')];

test('a file that opens on its Arrangement is titled by the line above its long title, or by its citation section', () => {
  const titled = extractAct(fund({ title: 'SAMPLE FUND ACT', list: LISTED, refunds: REFUNDS, last: 4 }));
  assert.deepEqual([titled.title, titled.lastSection, titled.warnings], ['SAMPLE FUND ACT', 4, []]);
  const untitled = extractAct(fund({ list: LISTED, refunds: REFUNDS, last: 4 }));
  assert.deepEqual([untitled.title, untitled.warnings], ['SAMPLE FUND ACT', ['no title is printed: it is the name the citation section gives']]);
});

test('what the source prints against its own Arrangement is kept and recorded', () => {
  // The Arrangement skips numbers, and a heading is printed on the end of the section before it.
  const page = fund({
    title: 'SAMPLE FUND ACT',
    list: ['1. Establishment of the Fund.', '2. Payments.', '2A. Refunds.', '5. Short title.'],
    refunds: [p('Payments are made as prescribed by law. 2A. Refunds')],
    last: 5,
  });
  assert.deepEqual(extractAct(page).warnings, ['the Arrangement goes from section 2 to section 5', 's.2A opens on the last line of the section before']);
  assert.deepEqual(sections(page).map((s) => `${s.number}${s.letter ?? ''} ${s.heading}: ${s.lines.join(' ')}`), [
    '1 Establishment of the Fund: There is established a Fund.',
    '2 Payments: Payments are made as prescribed by law.',
    '2A Refunds: A payment made in error is refunded.',
    '5 Short title: This Act may be cited as the Sample Fund Act.',
  ]);
  // A number misprinted over a heading the Arrangement lists is read as the Arrangement numbers it.
  const misnumbered = extractAct(fund({ title: 'SAMPLE FUND ACT', list: LISTED, refunds: [p('Payments are made as prescribed by law.'), head('8. Refunds')], last: 4 }));
  assert.deepEqual([misnumbered.lastSection, misnumbered.warnings], [4, ['s.3 is numbered 8 over its heading']]);
  // A heading the Arrangement does not list is not taken for one it does.
  assert.throws(
    () => extractAct(fund({ title: 'SAMPLE FUND ACT', list: ['1. Establishment of the Fund.', '2. Payments.', '2. Refunds.', '3. Short title.'], refunds: [p('Payments are made as prescribed by law.'), head('2A. Refunds')], last: 3 })),
    /bold numbered headings do not follow the Arrangement/,
  );
});

test('an instrument printed after an Act is read against its own Arrangement', () => {
  const [regulations, order, ...more] = extractInstruments(pageBlocks(FAIRS));
  assert.deepEqual(more, []);
  assert.deepEqual([regulations?.title, regulations?.subsidiary, regulations?.reason], ['SAMPLE FAIRS REGULATIONS', true, null]);
  const text = regulations?.text;
  assert.deepEqual([text?.unit, text?.lastSection, text?.commencement, text?.warnings], ['regulations', 2, '1991-05-01', []]);
  assert.match(JSON.stringify(text?.items), /A fair opens at dawn\./);
  assert.doesNotMatch(JSON.stringify(text?.items), /L\.N\. 5|closes at dusk/);
  // A title cut short, and not printed again above the text, is not guessed at.
  assert.deepEqual([order?.title, order?.text, order?.reason], ['SAMPLE FAIRS (CLOSING', null, 'its title is not printed whole']);
});

// An invented Act that enacts a code in its Schedule, which its own Arrangement lists, with rules made under it.
const CODE = [
  p('SAMPLE CODE ACT'),
  p('ARRANGEMENT OF SECTIONS', ' align="center"'),
  p('SECTION'),
  p('1. Establishment of the Code.'),
  p('2. Short title.'),
  p('SCHEDULE'),
  p('Sample Code'),
  p('1. Interpretation.'), p('2. Stealing.'), p('3. Punishment.'), p('4. Attempts.'), p('5. Saving.'),
  p('SAMPLE CODE ACT', ' align="center"'),
  p('<strong>An Act to establish a code.</strong>', ' align="center"'),
  head('1. Establishment of the Code'),
  p('The Code in the Schedule is established.'),
  head('2. Short title'),
  p('This Act may be cited as the Sample Code Act.'),
  p('SCHEDULE', ' align="center"'),
  p('Sample Code', ' align="center"'),
  head('1. Interpretation'), p('In this Code, "thing" means a thing.'),
  head('2. Stealing'), p('A person who takes a thing steals it.'),
  head('3. Punishment'), p('Stealing is punished with a fine.'),
  head('4. Attempts'), p('An attempt is punished as the offence.'),
  head('5. Saving'), p('Nothing in this Code affects any other law.'),
  head('SUBSIDIARY LEGISLATION'),
  p('SAMPLE CODE (FEES AND'),
  p('FORMS) RULES'),
  p('ARRANGEMENT OF RULES', ' align="center"'),
  p('RULE'),
  p('1. Fees.'), p('2. Citation.'),
  p('SAMPLE CODE (FEES ADN'),
  p('FORMS) RULES'),
  head('1. Fees'), p('A fee is due on filing.'),
  head('2. Citation'), p('These Rules may be cited as the Sample Code (Fees and Forms) Rules.'),
].join('\n');
const MISPRINT = 'its title is printed above its text as "SAMPLE CODE (FEES ADN FORMS) RULES"';

test('a code the Act lists under its Schedule is read with it, and a title over two lines is one title', () => {
  const act = extractAct(CODE);
  assert.deepEqual([act.title, act.lastSection, act.schedules, act.subsidiary, act.warnings], ['SAMPLE CODE ACT', 2, true, true, []]);
  assert.doesNotMatch(JSON.stringify(act.items), /steals it|fee is due/);
  const [code, rules, ...more] = extractInstruments(pageBlocks(CODE));
  assert.deepEqual(more, []);
  assert.deepEqual([code?.title, code?.subsidiary, code?.text?.unit, code?.text?.lastSection, code?.text?.warnings], ['Sample Code', false, 'sections', 5, []]);
  assert.match(JSON.stringify(code?.text?.items), /A person who takes a thing steals it\./);
  // The title is misprinted above the text: it is the one printed above the Arrangement, and the other is recorded.
  assert.deepEqual([rules?.title, rules?.subsidiary, rules?.text?.unit, rules?.text?.lastSection], ['SAMPLE CODE (FEES AND FORMS) RULES', true, 'rules', 2]);
  assert.deepEqual(rules?.text?.warnings, [MISPRINT]);
});

const REGULATIONS: InstrumentEntry = { n: 1, file: 'sample-fairs-regulations', title: 'Sample Fairs Regulations', ref_prefix: 'Sample Fairs Regulations', lastSection: 2 };
const CLOSING = { n: 2, title: 'Sample Fairs (Closing', reason: 'its title is not printed whole' };
const FAIRS_ENTRY: ActEntry = {
  sn: 9,
  file: 'sample-fairs-act',
  title: 'Sample Fairs Act',
  ref_prefix: 'Sample Fairs Act',
  sha256: sha(FAIRS),
  lastSection: 4,
  notes: ['s.2 has an asterisk before its number', '1 sections printed as repealed or deleted, with no text'],
  instruments: [REGULATIONS],
  instrumentsNotExtracted: [CLOSING],
};

test('an instrument is written to a file of its own, a regulation a tier below its Act', () => {
  const files = buildFiles(MANIFEST, FAIRS_ENTRY, Buffer.from(FAIRS), pageBlocks(FAIRS));
  assert.deepEqual([...files.keys()], ['sample-fairs-act.md', 'sample-fairs-regulations.md']);
  const act = parseCorpus(files.get('sample-fairs-act.md') ?? '', 'sample-fairs-act.md');
  assert.deepEqual([act.meta.kind, act.meta.norm_tier, act.meta.coverage], ['statute', '2', 'sections 1 to 4, subsidiary legislation omitted but for 1 held on its own']);
  // The lettered section is cited by its letter, and the repealed one is held without text.
  assert.deepEqual(act.provisions.map((x) => x.ref), [
    'Sample Fairs Act s.1', 'Sample Fairs Act s.2', 'Sample Fairs Act s.2(1)', 'Sample Fairs Act s.2(2)',
    'Sample Fairs Act s.2A', 'Sample Fairs Act s.3', 'Sample Fairs Act s.4',
  ]);
  assert.deepEqual([act.provisions[5]?.heading, act.provisions[5]?.text], ['(Repealed by 1972 No. 9)', '']);
  const made = parseCorpus(files.get('sample-fairs-regulations.md') ?? '', 'sample-fairs-regulations.md');
  assert.deepEqual(
    [made.meta.slug, made.meta.kind, made.meta.norm_tier, made.meta.citation, made.meta.coverage, made.meta.effective_date],
    ['ng-sample-fairs-regulations', 'regulation', '3', 'Sample Fairs Regulations, subsidiary legislation under the Sample Fairs Act', 'regulations 1 to 2', '1991-05-01'],
  );
  // It is the same source as its Act, and held the same way.
  assert.deepEqual(
    [made.meta.source_url, made.meta.source_sha256, made.meta.collection, made.meta.status],
    ['https://laws.example/print.php?sn=9', sha(FAIRS), 'sample-collection', 'unverified'],
  );
  assert.deepEqual(made.provisions.map((x) => x.ref), ['Sample Fairs Regulations s.1', 'Sample Fairs Regulations s.2']);

  // Every instrument the source prints is accounted for, and each as the manifest records it.
  const build = (change: Partial<ActEntry>): Map<string, string> => buildFiles(MANIFEST, { ...FAIRS_ENTRY, ...change }, Buffer.from(FAIRS), pageBlocks(FAIRS));
  assert.throws(() => build({ instruments: [] }), /the source prints 2 instruments with an Arrangement of their own, the manifest lists 2/);
  assert.throws(() => build({ instruments: [], instrumentsNotExtracted: [{ ...REGULATIONS, reason: 'test' }, CLOSING] }), /instrument 1 \(Sample Fairs Regulations\) is listed as not extracted and now reads cleanly/);
  assert.throws(() => build({ instrumentsNotExtracted: [{ ...CLOSING, reason: 'no title above its Arrangement' }] }), /instrument 2 \(Sample Fairs \(Closing\) now fails with: its title is not printed whole/);
  assert.throws(() => build({ instruments: [], instrumentsLeftOut: [{ n: 1, title: 'Sample Fairs Rules', reason: 'test' }] }), /instrument 1 is titled "SAMPLE FAIRS REGULATIONS"/);
  assert.throws(() => build({ instruments: [{ ...REGULATIONS, title: 'Sample Fairs Rules' }] }), /instrument 1 is titled "SAMPLE FAIRS REGULATIONS"/);
  assert.throws(() => build({ instruments: [{ ...REGULATIONS, lastSection: 3 }] }), /instrument 1 gives regulations 1 to 2, the manifest 3/);
  assert.throws(
    () => build({ instruments: [REGULATIONS, { ...REGULATIONS, n: 2, file: 'sample-fairs-closing-order', title: 'Sample Fairs (Closing) Order' }], instrumentsNotExtracted: [] }),
    /instrument 2 \(Sample Fairs \(Closing\) Order\) is not read: its title is not printed whole/,
  );
});

test('a code printed with its Act stays a statute, and the Act says what is held on its own', () => {
  const entry: ActEntry = {
    sn: 11,
    file: 'sample-code-act',
    title: 'Sample Code Act',
    ref_prefix: 'Sample Code Act',
    sha256: sha(CODE),
    lastSection: 2,
    instruments: [
      { n: 1, file: 'sample-code', title: 'Sample Code', ref_prefix: 'Sample Code', lastSection: 5 },
      { n: 2, file: 'sample-code-fees-and-forms-rules', title: 'Sample Code (Fees and Forms) Rules', ref_prefix: 'Sample Code Fees and Forms Rules', lastSection: 2, notes: [MISPRINT] },
    ],
  };
  const files = buildFiles(MANIFEST, entry, Buffer.from(CODE), pageBlocks(CODE));
  const meta = (name: string): Record<string, string | undefined> => parseCorpus(files.get(name) ?? '', name).meta;
  assert.equal(meta('sample-code-act.md').coverage, 'sections 1 to 2, schedules omitted but for 1 held on its own, subsidiary legislation omitted but for 1 held on its own');
  const code = meta('sample-code.md');
  assert.deepEqual([code.kind, code.norm_tier, code.citation, code.coverage], ['statute', '2', 'Sample Code, printed with the Sample Code Act', 'sections 1 to 5']);
  const rules = meta('sample-code-fees-and-forms-rules.md');
  assert.deepEqual([rules.kind, rules.norm_tier, rules.coverage], ['regulation', '3', 'rules 1 to 2']);
});

test('names are checked across manifests, and an instrument is named by its place in its source', () => {
  const { sn, ...fairs } = FAIRS_ENTRY;
  assert.equal(sn, 9);
  const entry: ActEntry = { ...fairs, pdf: 'laws/Sample Fairs.pdf' };
  const pdfs: Manifest = { ...MANIFEST, source: 'https://laws.example/{pdf}', acts: [entry] };
  assert.equal(sourceUrl(pdfs, entry), 'https://laws.example/laws/Sample%20Fairs.pdf');
  assert.deepEqual(checkManifest(MANIFEST, pdfs), []);
  const errors = checkManifest(MANIFEST, {
    ...pdfs,
    acts: [{ ...entry, instruments: [{ ...REGULATIONS, ref_prefix: 'Sample Markets Act' }], instrumentsLeftOut: [{ n: 1, title: 'Sample Fairs Regulations', reason: 'test' }] }],
    notExtracted: [{ pdf: 'laws/Sample Fairs.pdf', title: 'Sample Fairs Act', reason: 'test' }],
  });
  for (const want of [
    /^laws\/Sample Fairs\.pdf instrument 1: ref_prefix "Sample Markets Act" is also sn 7$/,
    /^laws\/Sample Fairs\.pdf: an instrument is listed twice$/,
    /^laws\/Sample Fairs\.pdf is listed twice$/,
  ]) {
    assert.ok(errors.some((e) => want.test(e)), `${want}: ${errors.join(' | ')}`);
  }
});

test('the collection in the corpus is the one its manifests record', async () => {
  const read = async (name: string): Promise<Manifest> => JSON.parse(await readFile(new URL(`../tools/extract/sources/${name}.json`, import.meta.url), 'utf8')) as Manifest;
  const manifests = [await read('plac-laws-of-nigeria'), await read('plac-laws-of-nigeria-pdf')];
  assert.deepEqual(checkManifest(...manifests), []);
  const collection = manifests[0]?.collection;
  const held = new Map((await readCorpus()).filter((f) => f.meta.collection === collection).map((f) => [f.meta.slug, f]));
  let listed = 0;
  for (const m of manifests) {
    assert.equal(m.collection, collection);
    for (const e of m.acts) {
      for (const entry of [e, ...(e.instruments ?? [])]) {
        listed += 1;
        const file = held.get(`ng-${entry.file}`);
        assert.ok(file, entry.file);
        const where = file.file;
        assert.equal(where, `ng/plac/${entry.file}.md`);
        assert.deepEqual([file.meta.title, file.meta.ref_prefix, file.meta.source_sha256, file.meta.status], [entry.title, entry.ref_prefix, e.sha256, 'unverified'], where);
        assert.equal(file.meta.source_url, sourceUrl(m, e), where);
        assert.equal(file.meta.reviewed_by, undefined, where);
        // An Act is a statute; what is printed with it is one too, or a regulation a tier below.
        const made = [file.meta.kind, file.meta.norm_tier].join(' ');
        assert.ok(made === 'statute 2' || (entry !== e && made === 'regulation 3'), where);
        // Sections run from 1 to the last the Arrangement lists, in order. A number is skipped only where the entry
        // records that the Arrangement skips it, and repeated only for a lettered section.
        const numbers = file.provisions.filter((x) => x.level === 'section').map((x) => Number.parseInt(x.number ?? '', 10));
        assert.equal(numbers[0], 1, where);
        assert.equal(numbers.at(-1), entry.lastSection, where);
        for (const [i, n] of numbers.entries()) {
          const before = numbers[i - 1] ?? 0;
          assert.ok(n === before || n === before + 1 || entry.notes?.includes(`the Arrangement goes from section ${before} to section ${n}`), `${where} s.${n}`);
        }
        assert.ok(file.provisions.every((x) => x.level === 'part' || x.level === 'chapter' || x.heading !== null || x.text), where);
      }
      // Every instrument set aside says why.
      assert.ok([...(e.instrumentsNotExtracted ?? []), ...(e.instrumentsLeftOut ?? [])].every((i) => i.reason.length > 10), e.file);
    }
    // No source is both extracted and set aside.
    const out = new Set([...m.notExtracted, ...m.leftOut].map((e) => e.sn ?? e.pdf));
    assert.ok(m.acts.every((e) => !out.has(e.sn ?? e.pdf)));
    assert.ok([...m.notExtracted, ...m.leftOut].every((e) => e.reason.length > 10));
  }
  assert.equal(held.size, listed);
});
