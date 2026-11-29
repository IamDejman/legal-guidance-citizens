import { fileURLToPath } from 'node:url';
import { migrate, openDb, type Db } from './db.ts';
import { readCorpus, type CorpusFile } from './corpus.ts';

export interface IngestResult {
  slug: string;
  status: 'created' | 'unchanged';
  versionNo: number;
  provisions: number;
  chunks: number;
  published: boolean;
}

/**
 * Which provisions of a file its `always_retrievable` line covers: `true` is the whole file, and a range of sections
 * such as `33-46` is those sections with their subsections, for a file that holds more than the part every reply may need.
 */
export function alwaysRetrievable(value: string | undefined): (ref: string) => boolean {
  if (value === 'true') return () => true;
  const range = /^(\d+)-(\d+)$/.exec(value ?? '');
  if (!range) return () => false;
  const [first, last] = [Number(range[1]), Number(range[2])];
  return (ref) => {
    const section = Number(/ s\.(\d+)/.exec(ref)?.[1]);
    return section >= first && section <= last;
  };
}

/** A section headed "Short title" or "Citation" and nothing else. */
const NAMING = / > s\.\S+ (?:short title|citation)$/i;

/**
 * Load one corpus file as a new immutable version of its instrument. A file whose checksum is
 * already stored is skipped. The version is published only when the file names a reviewer;
 * the database rejects a reviewer who is also the author.
 */
export async function ingestFile(db: Db, file: CorpusFile): Promise<IngestResult> {
  const m = file.meta;
  return db.tx(async (t) => {
    // A judgment has no norm tier; legislation must name one that exists.
    const [tier] = await t.query<{ jurisdiction_id: string; tier_id: string | null }>(
      `select j.id as jurisdiction_id, n.id as tier_id
       from jurisdictions j
       join jurisdictions c on c.slug = split_part(j.slug, '-', 1)
       left join norm_tiers n on n.country_jurisdiction_id = c.id and n.rank = $2
       where j.slug = $1`,
      [m.jurisdiction, m.kind === 'judgment' ? null : Number(m.norm_tier)],
    );
    if (!tier || (m.kind !== 'judgment' && !tier.tier_id)) {
      throw new Error(`${file.file}: unknown jurisdiction "${m.jurisdiction}" or norm tier ${m.norm_tier}`);
    }

    await t.query(
      `insert into instruments (slug, title, kind, jurisdiction_id, norm_tier_id, citation, status, law_as_at, source_url, ref_prefix, applies, collection)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       on conflict (slug) do update set title = excluded.title, citation = excluded.citation,
         status = excluded.status, law_as_at = excluded.law_as_at, source_url = excluded.source_url,
         ref_prefix = excluded.ref_prefix, applies = excluded.applies, collection = excluded.collection`,
      [m.slug, m.title, m.kind, tier.jurisdiction_id, tier.tier_id, m.citation, m.status || 'in_force', m.law_as_at || null, m.source_url || null,
        m.ref_prefix, m.applies || null, m.collection || null],
    );
    const [instrument] = await t.query<{ id: string }>('select id from instruments where slug = $1', [m.slug]);
    if (!instrument) throw new Error(`${file.file}: instrument was not stored`);

    const [existing] = await t.query<{ version_no: number }>(
      'select version_no from instrument_versions where instrument_id = $1 and checksum = $2',
      [instrument.id, file.checksum],
    );
    if (existing) {
      return { slug: m.slug ?? '', status: 'unchanged', versionNo: existing.version_no, provisions: 0, chunks: 0, published: false };
    }

    const note = [m.text_state, m.coverage, m.extraction && `extraction: ${m.extraction}`, m.licence && `licence: ${m.licence}, ${m.attribution ?? ''}`,
      m.source_sha256 && `source sha256 ${m.source_sha256}`]
      .filter(Boolean)
      .join('; ');
    const [version] = await t.query<{ id: string; version_no: number }>(
      `insert into instrument_versions (instrument_id, version_no, effective_date, change_note, author_id, reviewed_by_id, checksum)
       select $1::bigint, coalesce(max(version_no), 0) + 1, $2::date, $3::text, $4::text, $5::text, $6::text from instrument_versions where instrument_id = $1
       returning id, version_no`,
      [instrument.id, m.effective_date || null, note, m.extracted_by, m.reviewed_by || null, file.checksum],
    );
    if (!version) throw new Error(`${file.file}: version was not stored`);

    const always = alwaysRetrievable(m.always_retrievable);
    const rows = file.provisions.map((p, i) => ({
      level: p.level,
      num: p.number,
      heading: p.heading,
      body: p.text,
      ref: p.ref,
      parent_ref: p.parentRef,
      pos: i + 1,
      always: always(p.ref),
      // Only provisions that carry text are retrieved, and never the section that only gives the Act its name:
      // it shares every word of the title with a question that names the subject.
      heading_path: p.text && !NAMING.test(p.headingPath) ? p.headingPath : null,
      tokens: Math.ceil(p.text.split(/\s+/).length * 1.3),
    }));
    const json = JSON.stringify(rows);

    await t.query(
      `insert into provisions (version_id, level, number, heading, text, ref, position, always_retrievable)
       select $1::bigint, x.level, x.num, x.heading, x.body, x.ref, x.pos, x.always
       from jsonb_to_recordset($2::jsonb) as x (level text, num text, heading text, body text, ref text, pos int, always boolean)
       order by x.pos`,
      [version.id, json],
    );
    await t.query(
      `update provisions p set parent_id = q.id
       from jsonb_to_recordset($2::jsonb) as x (ref text, parent_ref text)
       join provisions q on q.version_id = $1 and q.ref = x.parent_ref
       where p.version_id = $1 and p.ref = x.ref`,
      [version.id, json],
    );
    await t.query(
      `insert into provision_texts (provision_id, language, text, status)
       select id, 'en', text, 'canonical' from provisions where version_id = $1`,
      [version.id],
    );
    // Chunk ids follow the order of the text: a section's provisions are read back in id order.
    const chunks = await t.query(
      `insert into chunks (source_type, source_id, version_id, heading_path, section_ref, content, token_count)
       select 'provision', p.id, $1::bigint, x.heading_path, p.ref, p.text, x.tokens
       from jsonb_to_recordset($2::jsonb) as x (ref text, heading_path text, tokens int)
       join provisions p on p.version_id = $1 and p.ref = x.ref
       where x.heading_path is not null
       order by p.position
       returning id`,
      [version.id, json],
    );

    const published = Boolean(m.reviewed_by);
    if (published) await t.query('update instruments set current_version_id = $1 where id = $2', [version.id, instrument.id]);
    return { slug: m.slug ?? '', status: 'created', versionNo: version.version_no, provisions: rows.length, chunks: chunks.length, published };
  });
}

export async function ingestCorpus(db: Db, dir?: string): Promise<IngestResult[]> {
  const results: IngestResult[] = [];
  for (const file of await readCorpus(dir)) results.push(await ingestFile(db, file));
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openDb();
  try {
    await migrate(db);
    for (const r of await ingestCorpus(db)) {
      const detail = r.status === 'created' ? `${r.provisions} provisions, ${r.chunks} chunks${r.published ? ', published' : ', unreviewed draft'}` : 'unchanged';
      console.log(`${r.slug} v${r.versionNo}: ${detail}`);
    }
  } finally {
    await db.close();
  }
}
