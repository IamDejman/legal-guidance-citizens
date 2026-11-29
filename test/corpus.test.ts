import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { parseCorpus, readCorpus } from '../src/corpus.ts';
import { applyAlterations, type Alteration } from '../tools/extract/lib.ts';
import { JUDGMENT, SAMPLE } from './sample.ts';

test('parses front matter, divisions, sections and subsections', () => {
  const file = parseCorpus(SAMPLE, 'sample.md');
  assert.equal(file.meta.slug, 'ng-sample-act');
  assert.deepEqual(file.provisions.map((p) => p.ref), [
    'SA 2020 Part 1', 'SA 2020 s.1', 'SA 2020 s.2', 'SA 2020 s.2(1)', 'SA 2020 s.2(2)', 'SA 2020 Part 1 [2]', 'SA 2020 s.3',
  ]);
  const sub = file.provisions.find((p) => p.ref === 'SA 2020 s.2(1)');
  assert.equal(sub?.parentRef, 'SA 2020 s.2');
  assert.equal(sub?.headingPath, 'SA 2020 > s.2 Arrest');
  assert.match(sub?.text ?? '', /\(a\) in writing; and\n\(b\) in a language/);
  assert.equal(file.provisions.find((p) => p.ref === 'SA 2020 s.2')?.text, 'A suspect shall be told the reason:');
  assert.equal(file.provisions.find((p) => p.ref === 'SA 2020 s.3')?.parentRef, 'SA 2020 Part 1 [2]');
});

test('rejects a file without required front matter or with a repeated section', () => {
  assert.throws(() => parseCorpus(SAMPLE.replace('slug: ng-sample-act\n', ''), 'x.md'), /missing "slug"/);
  assert.throws(() => parseCorpus(SAMPLE.replace('## 3. Zebra', '## 2. Zebra'), 'x.md'), /duplicate reference SA 2020 s\.2/);
  assert.throws(() => parseCorpus('no front matter', 'x.md'), /missing front matter/);
});

test('a judgment holds paragraphs under their published numbers and never splits them into subsections', () => {
  const file = parseCorpus(JUDGMENT, 'case.md');
  assert.deepEqual(file.provisions.map((p) => [p.ref, p.level, p.headingPath]), [
    ['2014 NGSC 15 para 37', 'paragraph', '2014 NGSC 15 > para 37 Judge, JSC'],
    ['2014 NGSC 15 para 38', 'paragraph', '2014 NGSC 15 > para 38 Judge, JSC'],
  ]);
  assert.match(file.provisions[1]?.text ?? '', /^\(1\) The first condition[^]*\n\(2\) The second/);
  assert.throws(() => parseCorpus(JUDGMENT.replace('kind: judgment', 'kind: statute'), 'case.md'), /missing "norm_tier"/);
});

test('a schedule kept with its Act is cited by name and never split into subsections', () => {
  const file = parseCorpus(`${SAMPLE}\n## FOURTH SCHEDULE. RATES OF TAX\n\nIncome is taxed at these rates:\n(1) First 100 at 0%.\n(2) The rest at 10%.\n`, 'sample.md');
  const schedule = file.provisions.at(-1);
  assert.deepEqual([schedule?.ref, schedule?.level, schedule?.number, schedule?.parentRef, schedule?.heading], ['SA 2020 Fourth Schedule', 'part', null, null, 'RATES OF TAX']);
  assert.equal(schedule?.headingPath, 'SA 2020 > Fourth Schedule RATES OF TAX');
  assert.equal(schedule?.text, 'Income is taxed at these rates:\n(1) First 100 at 0%.\n(2) The rest at 10%.');
  assert.ok(!file.provisions.some((p) => p.ref.startsWith('SA 2020 Fourth Schedule(')));
});

test('a schedule kept in parts is cited by its Part and lettered head', () => {
  const file = parseCorpus(`${SAMPLE}\n## THIRD SCHEDULE PART I F. Bodies - Council\n\n1. The Council shall comprise—\n(a) a Chairman.\n\n## THIRD SCHEDULE PART II AA. Bodies - Commission\n\n1A. As prescribed.\n\n## THIRD SCHEDULE PART III.\n\n2. No title is printed.\n\n## SIXTH SCHEDULE B. Tribunals\n\n3. A tribunal.\n`, 'sample.md');
  assert.deepEqual(file.provisions.slice(-4).map((p) => [p.ref, p.level, p.heading, p.headingPath]), [
    ['SA 2020 Third Schedule Part I F', 'part', 'Bodies - Council', 'SA 2020 > Third Schedule Part I F Bodies - Council'],
    ['SA 2020 Third Schedule Part II AA', 'part', 'Bodies - Commission', 'SA 2020 > Third Schedule Part II AA Bodies - Commission'],
    ['SA 2020 Third Schedule Part III', 'part', null, 'SA 2020 > Third Schedule Part III'],
    ['SA 2020 Sixth Schedule B', 'part', 'Tribunals', 'SA 2020 > Sixth Schedule B Tribunals'],
  ]);
  assert.equal(file.provisions.at(-4)?.text, '1. The Council shall comprise—\n(a) a Chairman.');
});

test('the published corpus parses and its sections run in sequence', async () => {
  const files = await readCorpus();
  const expected: Record<string, [number, number]> = {
    'ng-acja-2015': [1, 495],
    'ng-anti-torture-act-2017': [1, 14],
    'ng-cama-2020': [1, 870],
    'ng-childs-rights-act-2003': [1, 278],
    'ng-employees-compensation-act-2010': [1, 74],
    'ng-kd-penal-code-law-2017': [1, 400],
    'ng-constitution-1999': [1, 320],
    'ng-la-tenancy-law-2011': [1, 49],
    'ng-labour-act': [1, 92],
    'ng-land-use-act': [1, 52],
    'ng-matrimonial-causes-act': [1, 115],
    'ng-nigeria-tax-act-2025': [1, 202],
    'ng-nigeria-tax-administration-act-2025': [1, 148],
    'ng-consumer-lending-regulations-2025': [1, 32],
    'ng-pension-reform-act-2014': [1, 121],
    'ng-police-act-2020': [1, 142],
  };
  // The Laws of Nigeria collection is held to its manifests in html-act.test.ts. Here its sections must still run upwards
  // from 1, a lettered section (12A) after its number, and none is empty but one its source prints as repealed.
  assert.deepEqual(files.filter((f) => !f.meta.collection).map((f) => f.meta.slug).sort(), Object.keys(expected).sort());
  const repealed = /^\(.*\b(?:repealed|deleted|omitted|revoked)\b.*\)$/i;
  for (const file of files) {
    const sections = file.provisions.filter((p) => p.level === 'section');
    const range = expected[file.meta.slug ?? ''];
    if (range) {
      assert.deepEqual(sections.map((p) => Number(p.number)), Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i), file.file);
    } else {
      const numbers = sections.map((p) => Number.parseInt(p.number ?? '', 10));
      assert.equal(numbers[0], 1, file.file);
      assert.ok(numbers.every((n, i) => i === 0 || n >= (numbers[i - 1] ?? 0)), file.file);
    }
    const parents = new Set(file.provisions.map((p) => p.parentRef));
    for (const p of file.provisions) {
      if (p.level === 'section' || p.level === 'subsection') {
        const gone = !range && p.level === 'section' && repealed.test(p.heading ?? '');
        assert.ok(p.text || parents.has(p.ref) || gone, `${p.ref} is empty`);
      }
    }
  }
});

test('an amending Act is applied whole, once, from a source the file names', async () => {
  const text = 'A\n(3) old\n(4) kept\n';
  const alteration: Alteration = { act: 'Amending Act', source_url: 'https://example.org/a.pdf', source_sha256: 'ab', assent: '2023-03-03', changes: [
    { find: '(3) old\n', replace: '(3) new\n', why: 's.2(a)' },
    { find: '\n(4) kept\n', replace: '\n(3A) added\n(4) kept\n', why: 's.2(b)' },
  ] };
  assert.equal(applyAlterations(text, [alteration]), 'A\n(3) new\n(3A) added\n(4) kept\n');
  assert.throws(() => applyAlterations(text + '(3) old\n', [alteration]), /Amending Act: change must match exactly once, matched 2/);
  assert.throws(() => applyAlterations('A\n', [alteration]), /matched 0/);

  // The Constitution carries its alterations: every replacement stands in the file, and every source is named in it.
  const config = JSON.parse(await readFile(new URL('../tools/extract/sources/constitution-1999.json', import.meta.url), 'utf8')) as { alterations: Alteration[]; schedules: { alterations: Alteration[] } };
  const raw = await readFile(new URL('../corpus/ng/constitution-1999.md', import.meta.url), 'utf8');
  const file = parseCorpus(raw, 'constitution-1999.md');
  assert.deepEqual(config.alterations.map((a) => a.assent), ['2023-03-03', '2023-03-03', '2023-06-08']);
  assert.deepEqual(config.schedules.alterations.map((a) => a.assent), Array<string>(6).fill('2023-03-03'));
  for (const a of [...config.alterations, ...config.schedules.alterations]) {
    assert.ok(file.meta.alteration_sources?.includes(`${a.source_url} sha256 ${a.source_sha256}`), a.act);
    for (const change of a.changes) {
      assert.ok(change.why && raw.includes(change.replace), `${a.act}: ${change.why}`);
      if (change.replace.length > 1) assert.equal(raw.split(change.replace).length - 1, 1, change.why);
    }
  }
  const refs = new Set(file.provisions.map((p) => p.ref));
  for (const ref of ['s.54(1A)', 's.96(1A)', 's.121(3A)', 's.121(3H)', 's.291(4)', 's.311(5)']) assert.ok(refs.has(`CFRN 1999 ${ref}`), ref);
  assert.ok(!refs.has('CFRN 1999 s.311(6)'));
  assert.match(file.provisions.find((p) => p.ref === 'CFRN 1999 s.291(1)')?.text ?? '', /any of the superior courts of record specified in section 6 \(5\)/);

  // The Schedules are held as their printed Parts and heads, with the 2023 names and the new head AA.
  assert.equal(file.provisions.filter((p) => / Schedule/.test(p.ref)).length, 41);
  const states = file.provisions.find((p) => p.ref === 'CFRN 1999 First Schedule Part I')?.text ?? '';
  for (const name of ['Afikpo, Edda', 'Ghari', 'Yewa North, Yewa South', 'Atisbo', 'Obio/Akpor']) assert.ok(states.includes(name), name);
  for (const name of ['Afikpo North', 'Kunchi', 'Egbado', 'Atigbo', 'Obia/Akpor']) assert.ok(!states.includes(name), name);
  assert.match(file.provisions.find((p) => p.ref === 'CFRN 1999 Third Schedule Part II AA')?.text ?? '', /^1A\. The composition, tenure/);
});
