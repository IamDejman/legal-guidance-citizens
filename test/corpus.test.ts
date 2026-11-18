import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCorpus, readCorpus } from '../src/corpus.ts';
import { SAMPLE } from './sample.ts';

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

test('the published corpus parses and its sections run in sequence', async () => {
  const files = await readCorpus();
  const expected: Record<string, [number, number]> = { 'ng-acja-2015': [1, 495], 'ng-constitution-1999': [33, 46] };
  assert.deepEqual(files.map((f) => f.meta.slug).sort(), Object.keys(expected).sort());
  for (const file of files) {
    const [first, last] = expected[file.meta.slug ?? ''] ?? [0, 0];
    const numbers = file.provisions.filter((p) => p.level === 'section').map((p) => Number(p.number));
    assert.deepEqual(numbers, Array.from({ length: last - first + 1 }, (_, i) => first + i), file.file);
    for (const p of file.provisions) {
      if (p.level === 'section' || p.level === 'subsection') {
        const hasChild = file.provisions.some((c) => c.parentRef === p.ref);
        assert.ok(p.text || hasChild, `${p.ref} is empty`);
      }
    }
  }
});
