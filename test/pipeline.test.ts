import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { migrate, openPglite, type Db } from '../src/db.ts';
import { parseCorpus, readCorpus } from '../src/corpus.ts';
import { ingestCorpus, ingestFile } from '../src/ingest.ts';
import { queryTerms, search } from '../src/search.ts';
import { AREAS_FILE, COLLECTION_FILE, MULTILINGUAL_FILE, cites, readItems, recall, replaySearches, runRetrieval } from '../src/eval.ts';
import { createApp } from '../src/server.ts';
import { JUDGMENT, SAMPLE } from './sample.ts';

let db: Db;

before(async () => {
  db = await openPglite();
  await migrate(db);
});
after(() => db.close());

const count = async (sql: string): Promise<number> => Number((await db.query<{ n: string }>(sql))[0]?.n);

test('ingest stores the corpus once and leaves unreviewed text unpublished', async () => {
  const files = await readCorpus();
  const first = await ingestCorpus(db);
  assert.deepEqual(first.map((r) => [r.slug, r.status, r.published]), files.map((f) => [f.meta.slug, 'created', false]));
  const provisions = await count('select count(*) as n from provisions');
  assert.equal(provisions, first.reduce((n, r) => n + r.provisions, 0));

  const second = await ingestCorpus(db);
  assert.ok(second.every((r) => r.status === 'unchanged'));

  // The Constitution is held whole, and only Chapter IV of it is always retrievable.
  const always = await db.query<{ ref: string }>("select ref from provisions where always_retrievable and ref like 'CFRN 1999 %'");
  const sections = [...new Set(always.map((r) => Number(/ s\.(\d+)/.exec(r.ref)?.[1])))].sort((x, y) => x - y);
  assert.deepEqual(sections, Array.from({ length: 14 }, (_, i) => 33 + i));
  assert.equal(await count('select count(*) as n from provisions'), provisions);
  assert.equal(await count('select count(*) as n from instrument_versions'), files.length);

  assert.equal(await count('select count(*) as n from live_chunks'), 0);
  assert.ok((await count('select count(*) as n from draft_chunks')) > 1000);
  assert.equal(await count(`select count(*) as n from provisions p where not exists
    (select 1 from provision_texts t where t.provision_id = p.id and t.status = 'canonical' and t.text = p.text)`), 0);
});

test('a version is published only with a reviewer who is not its author', async () => {
  const sample = parseCorpus(SAMPLE, 'sample.md');
  await assert.rejects(ingestFile(db, { ...sample, meta: { ...sample.meta, reviewed_by: sample.meta.extracted_by ?? '' } }));
  assert.equal(await count(`select count(*) as n from instruments where slug = 'ng-sample-act'`), 0);

  const draft = await ingestFile(db, sample);
  assert.equal(draft.published, false);
  const [row] = await db.query<{ id: string; version_id: string }>(
    `select i.id, v.id as version_id from instruments i join instrument_versions v on v.instrument_id = i.id where i.slug = 'ng-sample-act'`,
  );
  await assert.rejects(db.query('update instruments set current_version_id = $1 where id = $2', [row?.version_id, row?.id]), /reviewed version/);
  await assert.rejects(db.query(`update instrument_versions set checksum = 'edited' where id = $1`, [row?.version_id]), /immutable/);
  await assert.rejects(db.query('delete from instrument_versions where id = $1', [row?.version_id]), /never deleted/);

  const reviewed = parseCorpus(SAMPLE.replace('extracted_by: extraction-pipeline', 'extracted_by: extraction-pipeline\nreviewed_by: second-reader'), 'sample.md');
  const published = await ingestFile(db, reviewed);
  assert.deepEqual([published.versionNo, published.published], [2, true]);
  const live = await search(db, 'zebra crossing', { scope: 'live' });
  assert.deepEqual(live.map((h) => [h.ref, h.reviewed]), [['SA 2020 s.3', true]]);
});

test('a judgment is stored outside the hierarchy of legislation and found by its paragraph', async () => {
  assert.equal((await ingestFile(db, parseCorpus(JUDGMENT, 'case.md'))).status, 'created');
  const [row] = await db.query<{ kind: string; norm_tier_id: string | null; ref_prefix: string }>(
    `select kind, norm_tier_id, ref_prefix from instruments where slug = 'ng-case-sample-v-state'`,
  );
  assert.deepEqual(row, { kind: 'judgment', norm_tier_id: null, ref_prefix: '2014 NGSC 15' });
  const hits = await search(db, 'confession made voluntarily', { limit: 1 });
  assert.deepEqual(hits.map((h) => [h.ref, h.heading]), [['2014 NGSC 15 para 37', 'Judge, JSC']]);
  await assert.rejects(db.query(`update instruments set norm_tier_id = null where slug = 'ng-acja-2015'`), /norm_tier/);
});

test('search ranks the provision that states a right first and ignores unusable input', async () => {
  const hits = await search(db, 'right to remain silent', { limit: 4 });
  assert.equal(hits[0]?.ref, 'CFRN 1999 s.35(2)');
  assert.ok(hits.some((h) => h.ref === 'NPA 2020 s.35(2)'));
  assert.equal(hits[0]?.reviewed, false);
  assert.ok(hits[0]?.sourceUrl?.startsWith('https://'));
  const rates = await search(db, 'income tax rates for individuals', { limit: 5 });
  const schedule = rates.find((h) => h.ref === 'NTA 2025 Fourth Schedule');
  assert.equal(schedule?.heading, "INDIVIDUALS' INCOME TAX RATES");
  assert.match(schedule?.content ?? '', /First ₦800,000 at 0%/);
  const council = await search(db, 'Fourth Schedule functions of a local government council', { limit: 50 });
  assert.equal(council.find((h) => h.ref === 'CFRN 1999 Fourth Schedule')?.heading, 'Functions of a local government council');
  const commission = await search(db, 'Police Service Commission members and power to appoint', { limit: 8 });
  assert.equal(commission.find((h) => h.ref === 'CFRN 1999 Third Schedule Part I M')?.heading, 'Federal executive bodies (established by section 153) - Police Service Commission');
  assert.deepEqual(await search(db, `'); drop table chunks; -- & | !`), await search(db, 'drop table chunks'));
  assert.deepEqual(await search(db, '?? !! a'), []);
  assert.deepEqual(queryTerms('Police, POLICE & police!'), ['police']);
});

test('a state law counts for less unless the person names the state', async () => {
  const question = 'Can I refuse to write a statement until my lawyer comes?';
  const rank = async (asked: string, about?: string): Promise<number> =>
    (await search(db, asked, { limit: 50, about })).find((h) => h.ref === 'Kaduna PCL 2017 s.108')?.rank ?? 0;
  const plain = await rank(question);
  assert.ok(plain > 0);
  const top = (await search(db, question, { limit: 5 })).map((h) => h.ref);
  assert.ok(top.includes('NPA 2020 s.35(2)') && !top.includes('Kaduna PCL 2017 s.108'), top.join(', '));

  // Named in the question, or in what the person wrote before a search made for them.
  assert.ok((await rank(`${question} I am in Kaduna.`)) >= plain / 0.8 - 1e-6);
  assert.ok(Math.abs((await rank(question, 'I live in Kaduna State.')) - plain / 0.8) < 1e-6);
  // Another state named does not count.
  assert.ok(Math.abs((await rank(question, 'I live in Lagos.')) - plain) < 1e-6);
});

// An invented Act on a subject no law in the corpus touches, checked or as a collection printed it.
const PRINTED = 'status: unverified\ncollection: Sample Laws of Nigeria\n';
const act = (slug: string, title: string, prefix: string, extra = ''): string => `---
slug: ${slug}
title: ${title}
ref_prefix: ${prefix}
kind: statute
jurisdiction: ng
norm_tier: 2
citation: ${title}
extracted_by: extraction-pipeline
${extra}---

## 1. Quarrying of marble

A person shall not quarry marble on a wharf without a quarrying permit.

## 2. Short title

This Act may be cited as the ${title}, on the quarrying of marble on a wharf.
`;

test('an Act held as a collection printed it is stored as unverified, marked unchecked and counts for less', async () => {
  await ingestFile(db, parseCorpus(act('ng-checked-quarry-act', 'Checked Quarry Act', 'CQA 2001'), 'checked.md'));
  await ingestFile(db, parseCorpus(act('ng-printed-quarry-act', 'Printed Quarry Act', 'PQA 2001', PRINTED), 'printed.md'));

  const stored = await db.query<{ slug: string; status: string; collection: string | null }>(
    "select slug, status, collection from instruments where slug like 'ng-%-quarry-act' order by slug",
  );
  assert.deepEqual(stored, [
    { slug: 'ng-checked-quarry-act', status: 'in_force', collection: null },
    { slug: 'ng-printed-quarry-act', status: 'unverified', collection: 'Sample Laws of Nigeria' },
  ]);

  const hits = await search(db, 'Do I need a permit to quarry marble on a wharf?', { limit: 50 });
  const checked = hits.find((h) => h.ref === 'CQA 2001 s.1');
  const printed = hits.find((h) => h.ref === 'PQA 2001 s.1');
  assert.ok(checked && printed, hits.map((h) => h.ref).join(', '));
  // The section that only names the Act is stored but never retrieved, though it holds every word asked.
  assert.ok(!hits.some((h) => /Quarry Act 2001 s\.2$/.test(h.ref)), 'a short title was retrieved');
  assert.equal(checked.unchecked, false);
  assert.equal(printed.unchecked, true);
  // The same words in both: the checked text comes first, and the other keeps six tenths of its rank.
  assert.ok(hits.indexOf(checked) < hits.indexOf(printed));
  assert.ok(Math.abs(printed.rank - checked.rank * 0.6) < 1e-6, `${printed.rank} against ${checked.rank}`);

  // Every Act of the collection in the corpus is held this way, and none of the checked laws is.
  const corpus = await readCorpus();
  const collected = corpus.filter((f) => f.meta.collection).map((f) => f.meta.slug).sort();
  const unverified = await db.query<{ slug: string }>(
    "select slug from instruments where status = 'unverified' and slug <> 'ng-printed-quarry-act' order by slug",
  );
  assert.ok(collected.length > 300);
  assert.deepEqual(unverified.map((r) => r.slug), collected);
});

test('a search of the checked law alone leaves the unchecked texts out and ranks the same whatever they hold', async () => {
  const question = 'Do I need a permit to quarry marble on a wharf?';
  const ranks = async (checked: boolean): Promise<[string, number][]> => (await search(db, question, { limit: 50, checked })).map((h) => [h.ref, h.rank]);
  const all = await search(db, question, { limit: 50 });
  const alone = await search(db, question, { limit: 50, checked: true });
  assert.ok(all.some((h) => h.ref === 'PQA 2001 s.1'));
  assert.equal(alone[0]?.ref, 'CQA 2001 s.1');
  assert.ok(alone.length > 0 && alone.every((h) => !h.unchecked), alone.filter((h) => h.unchecked).map((h) => h.ref).join(', '));

  // Another printing of the same words changes how rare they are among everything held, and nothing in the checked law.
  const [before, apart] = [await ranks(false), await ranks(true)];
  await ingestFile(db, parseCorpus(act('ng-reprinted-quarry-act', 'Reprinted Quarry Act', 'RQA 2001', PRINTED), 'reprinted.md'));
  assert.deepEqual(await ranks(true), apart);
  const after = new Map(await ranks(false));
  assert.ok(after.has('RQA 2001 s.1'));
  assert.notEqual(after.get('CQA 2001 s.1'), new Map(before).get('CQA 2001 s.1'));
});

test('every evaluation item is well formed and cites provisions that exist', async () => {
  const items = await readItems();
  const refs = new Set((await readCorpus()).flatMap((f) => f.provisions.map((p) => p.ref)));
  assert.ok(items.length >= 30 && items.length <= 50);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  for (const language of ['en', 'pcm']) assert.equal(items.filter((i) => i.language === language).length, items.length / 2);
  for (const item of items) {
    assert.ok(item.question && item.reference_answer && item.expected_action, item.id);
    assert.equal(item.approved, false, `${item.id}: approval is the founder's to give`);
    for (const c of item.required_citations.flatMap((r) => r.split(' | '))) assert.ok([...refs].some((r) => cites(r, c)), `${item.id}: ${c} is not in the corpus`);
  }
  const results = await runRetrieval(db, items);
  assert.ok(recall(results) > 0 && recall(results) <= 1);

  const others = await readItems(MULTILINGUAL_FILE);
  assert.deepEqual([...new Set(others.map((i) => i.language))], ['yo', 'ig', 'ha']);
  const areas = await readItems(AREAS_FILE);
  assert.deepEqual([...new Set(areas.map((i) => i.category))].sort(), ['business', 'citizenship', 'crime', 'employment', 'family', 'government', 'police', 'tax', 'tenancy']);
  for (const language of ['en', 'pcm']) assert.equal(areas.filter((i) => i.language === language).length, areas.length / 2);
  // Each collection item rests on an Act that nobody has checked, and its answer says so.
  const collection = await readItems(COLLECTION_FILE);
  const uncheckedRefs = new Set((await readCorpus()).filter((f) => f.meta.status === 'unverified').flatMap((f) => f.provisions.map((p) => p.ref)));
  for (const item of collection) {
    assert.equal(item.language, 'en', item.id);
    assert.match(item.reference_answer, /This is the Act as published; it may have been amended or repealed since\.$/, item.id);
    for (const c of item.required_citations) assert.ok([...uncheckedRefs].some((r) => cites(r, c)), `${item.id}: ${c} is not in the collection`);
  }
  const all = [...items, ...others, ...areas, ...collection];
  assert.equal(new Set(all.map((i) => i.id)).size, all.length);
  for (const item of [...others, ...areas, ...collection]) {
    assert.ok(item.question && item.reference_answer && item.expected_action && !item.approved, item.id);
    for (const c of item.required_citations.flatMap((r) => r.split(' | '))) assert.ok([...refs].some((r) => cites(r, c)), `${item.id}: ${c} is not in the corpus`);
  }
});

test('recorded searches replay through search_law and count the required citations they find', async () => {
  const items = await readItems();
  const [replayed] = await replaySearches(db, items, [{ id: 'detention-length-en', language: 'en', calls: [{ queries: ['brought before a court within a reasonable time'] }, { queries: ['x'], refs: ['CFRN 1999 s.35'] }] }]);
  assert.deepEqual(replayed, { id: 'detention-length-en', language: 'en', required: 2, found: 2, missing: [] });
  assert.deepEqual(await replaySearches(db, items, [{ id: 'nope', language: 'en', calls: [] }]), []);
});

test('the site serves the page and answers a search without taking the question in the URL', async () => {
  const server = createApp(db).listen(0);
  try {
    const base = `http://localhost:${(server.address() as AddressInfo).port}`;
    const post = (body: string) => fetch(`${base}/api/search`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });

    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<h1>Nigerian Law for Everyday Life<\/h1>/);

    const ok = await post(JSON.stringify({ q: 'arrested in place of a suspect' }));
    assert.equal(ok.status, 200);
    const { guide, suggestions, hits } = (await ok.json()) as { guide: unknown; suggestions: string[]; hits: { ref: string }[] };
    assert.deepEqual([guide, suggestions], [null, []]);
    assert.ok(hits.some((h) => h.ref === 'ACJA 2015 s.7'));

    assert.equal((await fetch(`${base}/api/search?q=bail`)).status, 405);
    assert.equal((await post('not json')).status, 400);
    assert.equal((await post(JSON.stringify({ q: 'x'.repeat(301) }))).status, 400);
    assert.equal((await post(JSON.stringify({ q: 'x', pad: 'y'.repeat(4000) }))).status, 413);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  } finally {
    server.close();
  }
});
