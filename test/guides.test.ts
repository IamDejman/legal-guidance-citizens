import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { migrate, openPglite, type Db } from '../src/db.ts';
import { readItems, readMatchItems, runGuides, scoreMatching } from '../src/eval.ts';
import { brokenCitations, indexGuides, parseGuide, type Guide } from '../src/guides.ts';
import { ingestCorpus } from '../src/ingest.ts';
import { byRefs } from '../src/search.ts';
import { createApp, loadGuides } from '../src/server.ts';

let db: Db;
let guides: Guide[];

before(async () => {
  db = await openPglite();
  await migrate(db);
  await ingestCorpus(db);
  guides = await loadGuides(db);
});
after(() => db.close());

const GUIDE = `---
slug: sample
title: Can I be arrested in place of a suspect?
topic: Arrest
cites: ACJA 2015 s.7
asks: they took my father because of my brother
drafted_by: ai-draft
---

## Answer

No.

## What to do now

- Tell the officer in charge.
`;

test('a guide file parses into an answer, its limits, steps and citations', () => {
  const guide = parseGuide(GUIDE, 'sample.md');
  assert.deepEqual([guide.slug, guide.answer, guide.conditions, guide.steps, guide.cites, guide.approvedBy],
    ['sample', 'No.', [], ['Tell the officer in charge.'], ['ACJA 2015 s.7'], null]);
  assert.throws(() => parseGuide(GUIDE.replace('drafted_by: ai-draft', 'drafted_by: ada\napproved_by: ada'), 'x'), /approved by the person who drafted/);
  assert.equal(parseGuide(GUIDE.replace('drafted_by: ai-draft', 'drafted_by: ada\napproved_by: bola'), 'x').approvedBy, 'bola');
  assert.throws(() => parseGuide(GUIDE.replace('cites: ACJA 2015 s.7\n', ''), 'x'), /missing "cites"/);
  assert.throws(() => parseGuide(GUIDE.replace('## What to do now', '## Opinion'), 'x'), /unknown part/);
  assert.throws(() => parseGuide(GUIDE.replace('## Answer\n\nNo.\n', ''), 'x'), /no answer/);
});

test('every guide rests on corpus text and keeps to the writing rules', async () => {
  assert.ok(guides.length >= 15);
  assert.deepEqual(brokenCitations(guides, new Set(['ACJA 2015 s.7'])).slice(0, 1), [`${guides[0]?.slug}: ${guides[0]?.cites[0]}`]);
  for (const guide of guides) {
    assert.equal((await byRefs(db, guide.cites)).length, guide.cites.length, guide.slug);
    assert.ok(guide.asks.length >= 4 && guide.steps.length >= 1, guide.slug);
    const prose = [guide.title, guide.answer, ...guide.conditions, ...guide.steps].join('\n');
    assert.doesNotMatch(prose, /—|–/, `${guide.slug}: no dashes in user-facing text`);
    assert.doesNotMatch(prose, /\bs\.\s?\d|\bsection \d/i, `${guide.slug}: section numbers belong in cites`);
  }
});

test('a question reaches its guide in English or Pidgin and an unrelated one reaches none', () => {
  const index = indexGuides(guides);
  const slug = (q: string): string | undefined => index.match(q)?.slug;
  assert.equal(slug('Can I be arrested in place of a suspect?'), 'arrest-in-place');
  assert.equal(slug('Is it true that a woman cannot be a surety?'), 'woman-surety');
  assert.equal(slug('Police dey beat my brother for station'), 'torture');
  assert.equal(slug('Can I sue for being detained illegally?'), 'compensation');
  assert.deepEqual(index.closest('Police picked up my wife because they are looking for me', 3).length, 3);
  assert.deepEqual(index.closest('How do I register a company?', 3), []);
  for (const q of ['How do I register a company?', 'My landlord wants to evict me', 'What is the punishment for stealing?', '???']) assert.equal(slug(q), undefined, q);
});

test('no evaluation question is given the wrong guide', async () => {
  const index = indexGuides(guides);
  const results = runGuides(index, await readItems());
  assert.deepEqual(results.filter((r) => r.outcome === 'wrong'), []);
  assert.ok(results.filter((r) => r.outcome === 'right').length >= 30);

  const matching = await readMatchItems();
  for (const item of matching) assert.ok(item.guide === null || guides.some((g) => g.slug === item.guide), `${item.question}: no guide ${item.guide}`);
  assert.equal(scoreMatching(index, matching.filter((m) => m.split === 'held_out')).wrong, 0);
});

test('the site returns a written answer with its law, lists the guides and limits each caller', async () => {
  const server = createApp(db, guides, { limit: 3 }).listen(0);
  try {
    const base = `http://localhost:${(server.address() as AddressInfo).port}`;
    const post = (q: string) => fetch(`${base}/api/search`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q }) });

    const page = await fetch(base);
    assert.doesNotMatch(page.headers.get('content-security-policy') ?? 'unsafe-inline', /unsafe-inline/);
    assert.doesNotMatch(await page.text(), /<style|style=|<script>/);
    for (const [file, type] of [['/app.css', 'text/css'], ['/app.js', 'text/javascript'], ['/strings.js', 'text/javascript'], ['/privacy', 'text/html'], ['/privacy.js', 'text/javascript']]) {
      const res = await fetch(base + file);
      assert.equal(res.status, 200);
      assert.ok(res.headers.get('content-type')?.startsWith(String(type)));
    }

    const list = (await (await fetch(`${base}/api/guides`)).json()) as { title: string; topic: string }[];
    assert.equal(list.length, guides.length);
    assert.ok(list.every((g) => g.title && g.topic));

    const res = await post('Can I be arrested in place of a suspect?');
    const { guide, hits } = (await res.json()) as { guide: { answer: string; reviewed: boolean; law: { ref: string }[] }; hits: { ref: string }[] };
    assert.match(guide.answer, /^No\./);
    assert.equal(guide.reviewed, false);
    assert.deepEqual(guide.law.map((l) => l.ref), ['ACJA 2015 s.7', 'CFRN 1999 s.46(1)']);
    assert.ok(!hits.some((h) => guide.law.some((l) => l.ref === h.ref)));

    const unrelated = (await (await post('How do I register a company?')).json()) as { guide: unknown; suggestions: string[] };
    assert.deepEqual([unrelated.guide, unrelated.suggestions], [null, []]);
    const unclear = (await (await post('The DPO is refusing bail for my friend')).json()) as { guide: unknown; suggestions: string[] };
    assert.equal(unclear.guide, null);
    assert.ok(unclear.suggestions.includes('The police refuse to grant bail. What can be done?'));
    const limited = await post('bail');
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
  } finally {
    server.close();
  }
});
