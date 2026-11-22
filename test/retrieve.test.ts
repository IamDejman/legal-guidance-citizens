import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { migrate, openPglite, type Db } from '../src/db.ts';
import { ingestCorpus } from '../src/ingest.ts';
import { lawSearch } from '../src/retrieve.ts';
import { bySections, sectionOf } from '../src/search.ts';

let db: Db;

before(async () => {
  db = await openPglite();
  await migrate(db);
  await ingestCorpus(db);
});
after(() => db.close());

const refs = (text: string): string[] => [...text.matchAll(/^\[([^\]]+)\]/gm)].map((m) => m[1] ?? '');

test('search_law rejects input without queries and keeps no search', async () => {
  const law = lawSearch(db);
  for (const input of [null, 'arrest', {}, { queries: [] }, { queries: [' '] }, { queries: [1] }, { queries: ['bail'], refs: 'CFRN 1999 s.35' }]) {
    const out = await law.tool.run(input);
    assert.equal(out.error, true, JSON.stringify(input));
  }
  assert.deepEqual(law.queries, []);
  assert.equal(law.found.size, 0);
});

test('search_law gives whole sections under their citations and remembers what it gave', async () => {
  const law = lawSearch(db);
  const out = await law.tool.run({ queries: ['right to remain silent', 'arrest without warrant'] });
  assert.equal(out.error, undefined);
  assert.match(out.text, /^<act name="/);
  const given = refs(out.text);
  assert.ok(given.includes('CFRN 1999 s.35(2)') && given.includes('NPA 2020 s.35(2)'));
  assert.deepEqual([...law.found.keys()].sort(), [...given].sort(), 'every provision sent is allowed');
  assert.deepEqual(law.queries, ['right to remain silent', 'arrest without warrant']);
  const sections = [...new Set(given.map(sectionOf))];
  assert.ok(sections.length <= 8);
  // A short section comes whole, with the subsections around the one that matched.
  const s35 = await bySections(db, ['NPA 2020 s.35']);
  assert.ok(s35.length > 1 && s35.reduce((n, h) => n + h.content.length, 0) <= 5000);
  assert.deepEqual(given.filter((r) => sectionOf(r) === 'NPA 2020 s.35'), s35.map((h) => h.ref));

  const again = await law.tool.run({ queries: ['right to remain silent'] });
  assert.doesNotMatch(again.text, /^\[CFRN 1999 s\.35\(2\)\]/m, 'a section is not sent twice in one reply');
  assert.match(again.text, /Also matched, given earlier in this reply: .*CFRN 1999 s\.35/);
});

test('search_law reads a section by citation first, and a long one only up to its opening provisions', async () => {
  const law = lawSearch(db);
  const out = await law.tool.run({ queries: ['bail'], refs: ['CFRN 1999 s.36(1)'] });
  assert.equal(sectionOf(refs(out.text)[0] ?? ''), 'CFRN 1999 s.36', 'the asked-for section comes first');

  const [long] = await db.query<{ section: string }>(
    `select regexp_replace(section_ref, '\\(.*$', '') as section from draft_chunks
     group by 1 having sum(length(content)) > 5000 and count(*) > 1 order by sum(length(content)) desc limit 1`,
  );
  assert.ok(long, 'the corpus has a section of several provisions longer than the limit');
  const fresh = lawSearch(db);
  const read = await fresh.tool.run({ queries: ['zzzz qqqq'], refs: [long.section] });
  const sent = refs(read.text);
  assert.ok(sent.length > 0 && sent.every((r) => sectionOf(r) === long.section));
  const all = await bySections(db, [long.section]);
  assert.ok(sent.length < all.length, 'only part of a long section');
  assert.deepEqual(sent, all.slice(0, sent.length).map((h) => h.ref), 'its opening provisions, in order');
  const next = refs((await fresh.tool.run({ queries: ['zzzz qqqq'], refs: [long.section] })).text);
  assert.deepEqual(next, all.slice(sent.length, sent.length + next.length).map((h) => h.ref), 'asked again, its next provisions');
  assert.ok(next.length > 0 && [...fresh.found.keys()].length === sent.length + next.length);
});

test('search_law reads a Schedule by its name, whole even when it is long', async () => {
  const law = lawSearch(db);
  const out = await law.tool.run({ queries: ['zzzz qqqq'], refs: ['CFRN 1999 Fifth Schedule Part I', 'CFRN 1999 Third Schedule Part I M'] });
  assert.deepEqual(refs(out.text), ['CFRN 1999 Fifth Schedule Part I', 'CFRN 1999 Third Schedule Part I M']);
  assert.ok((law.found.get('CFRN 1999 Fifth Schedule Part I')?.content.length ?? 0) > 5000);
  assert.match(out.text, /^6\. Gifts or benefits in kind$/m);
});

test('search_law says when nothing matched', async () => {
  const law = lawSearch(db);
  const out = await law.tool.run({ queries: ['zzzz qqqq'] });
  assert.match(out.text, /^Nothing in the law held here matched/);
  assert.deepEqual(law.queries, ['zzzz qqqq']);
});

test('search_law gives the Constitution its best match, so a long Act does not bury it', async () => {
  const law = lawSearch(db);
  const out = await law.tool.run({ queries: ['time limit to bring arrested person before court', 'bail at police station'] });
  const given = refs(out.text);
  assert.ok(given.includes('CFRN 1999 s.35(4)') && given.includes('CFRN 1999 s.35(5)'), 'the Constitution');
  assert.ok(given.some((r) => sectionOf(r) === 'ACJA 2015 s.34'), 'and the ACJA');
});

test('search_law searches the first four queries and says it dropped the rest', async () => {
  const law = lawSearch(db);
  const out = await law.tool.run({ queries: ['bail', 'arrest', 'search', 'lawyer', 'torture'] });
  assert.match(out.text, /^Only the first 4 queries were searched\./);
  assert.deepEqual(law.queries, ['bail', 'arrest', 'search', 'lawyer']);
});
