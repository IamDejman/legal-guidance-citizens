import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { parseCorpus, readCorpus } from '../src/corpus.ts';
import { blocks } from '../tools/extract/html-blocks.ts';
import { alike, extractAct, finished, NotExtracted, readLabels, splitRunOns, unwrap } from '../tools/extract/html-act.ts';
import { buildAct, checkManifest, MAX_PREFIX, sourceUrl, type ActEntry, type Manifest } from '../tools/extract/html-acts.ts';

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
