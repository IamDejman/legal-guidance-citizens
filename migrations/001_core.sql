-- PLAN.md sections 5.1 to 5.5 and 5.8: jurisdictions, normative hierarchy,
-- laws directory, amendments, multi-language text, retrieval chunks.

create extension if not exists vector;

-- 5.1 Jurisdictions ---------------------------------------------------------

create table jurisdictions (
  id        bigint generated always as identity primary key,
  slug      text not null unique,
  level     text not null check (level in ('country', 'state', 'lga')),
  parent_id bigint references jurisdictions (id),
  name      text not null,
  check ((level = 'country') = (parent_id is null))
);

-- 5.2 Normative hierarchy ---------------------------------------------------

create table norm_tiers (
  id                      bigint generated always as identity primary key,
  country_jurisdiction_id bigint not null references jurisdictions (id),
  rank                    int not null check (rank > 0),
  name                    text not null,
  unique (country_jurisdiction_id, rank)
);

-- 5.3 Laws directory --------------------------------------------------------

create table instruments (
  id                   bigint generated always as identity primary key,
  slug                 text not null unique,
  title                text not null,
  kind                 text not null check (kind in
                         ('constitution', 'statute', 'subsidiary_legislation', 'rule', 'regulation')),
  jurisdiction_id      bigint not null references jurisdictions (id),
  norm_tier_id         bigint not null references norm_tiers (id),
  citation             text not null,
  parent_instrument_id bigint references instruments (id),
  status               text not null default 'in_force'
                         check (status in ('in_force', 'amended', 'repealed')),
  repealed_by_id       bigint references instruments (id),
  law_as_at            date,
  source_url           text,
  current_version_id   bigint
);

-- Immutable consolidations. A version is published by pointing
-- instruments.current_version_id at it, which requires a reviewer who is not
-- the author (two-person rule).
create table instrument_versions (
  id             bigint generated always as identity primary key,
  instrument_id  bigint not null references instruments (id),
  version_no     int not null check (version_no > 0),
  effective_date date,
  change_note    text,
  author_id      text not null,
  reviewed_by_id text,
  checksum       text not null,
  created_at     timestamptz not null default now(),
  unique (instrument_id, version_no),
  unique (instrument_id, checksum),
  check (reviewed_by_id is null or reviewed_by_id <> author_id)
);

alter table instruments
  add constraint instruments_current_version_fk
  foreign key (current_version_id) references instrument_versions (id);

create function guard_publish() returns trigger language plpgsql as $$
begin
  if new.current_version_id is not null and not exists (
    select 1 from instrument_versions v
    where v.id = new.current_version_id
      and v.instrument_id = new.id
      and v.reviewed_by_id is not null
  ) then
    raise exception 'instrument %: only a reviewed version of this instrument can be published', new.slug;
  end if;
  return new;
end $$;

create trigger instruments_guard_publish
  before insert or update of current_version_id on instruments
  for each row execute function guard_publish();

create function guard_version_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'instrument versions are never deleted';
  end if;
  if new.instrument_id <> old.instrument_id
     or new.version_no <> old.version_no
     or new.checksum <> old.checksum
     or new.author_id <> old.author_id
     or (old.reviewed_by_id is not null and new.reviewed_by_id is distinct from old.reviewed_by_id) then
    raise exception 'instrument versions are immutable; only an unset reviewer may be recorded';
  end if;
  return new;
end $$;

create trigger instrument_versions_immutable
  before update or delete on instrument_versions
  for each row execute function guard_version_immutable();

create table provisions (
  id                  bigint generated always as identity primary key,
  version_id          bigint not null references instrument_versions (id),
  parent_id           bigint references provisions (id),
  level               text not null check (level in
                        ('part', 'chapter', 'section', 'subsection', 'paragraph')),
  number              text,
  heading             text,
  text                text not null default '',
  ref                 text not null,
  position            int not null,
  -- 5.2: Chapter IV of the Constitution is the citizen's floor in any state.
  always_retrievable  boolean not null default false,
  unique (version_id, ref),
  unique (version_id, position)
);

create index provisions_parent_idx on provisions (parent_id);

-- Curated by lawyers or courts only, never inferred. case_id will reference
-- the precedents table from section 5.6 when that lands.
create table norm_conflicts (
  id                    bigint generated always as identity primary key,
  superior_provision_id bigint not null references provisions (id),
  inferior_provision_id bigint not null references provisions (id),
  doctrine              text not null check (doctrine in
                          ('inconsistency_void', 'covered_the_field', 'ultra_vires')),
  note                  text,
  case_id               bigint,
  check (superior_provision_id <> inferior_provision_id)
);

-- 5.4 Amendments ------------------------------------------------------------

create table amendments (
  id                     bigint generated always as identity primary key,
  amending_instrument_id bigint not null references instruments (id),
  target_instrument_id   bigint not null references instruments (id),
  target_provision_ref   text,
  change_kind            text not null check (change_kind in
                           ('inserted', 'substituted', 'deleted', 'renumbered')),
  effective_date         date,
  produced_version_id    bigint references instrument_versions (id),
  note                   text
);

create index amendments_target_idx on amendments (target_instrument_id);

-- 5.5 Multi-language text ---------------------------------------------------

create table provision_texts (
  id            bigint generated always as identity primary key,
  provision_id  bigint not null references provisions (id),
  language      text not null check (language in ('en', 'pcm', 'ha', 'yo', 'ig')),
  text          text not null,
  status        text not null check (status in ('canonical', 'team_translation', 'machine_draft')),
  translated_by text,
  reviewed_by   text,
  check (status <> 'canonical' or language = 'en'),
  check (status <> 'team_translation' or reviewed_by is not null),
  unique (provision_id, language, status)
);

create unique index provision_texts_one_canonical
  on provision_texts (provision_id) where status = 'canonical';

-- Exactly one canonical English row per provision, equal to provisions.text.
-- Deferred so a provision and its canonical text can be written in one transaction.
create function guard_canonical_text() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from provision_texts t
    where t.provision_id = new.id and t.status = 'canonical' and t.text = new.text
  ) then
    raise exception 'provision % has no matching canonical English text', new.ref;
  end if;
  return null;
end $$;

create constraint trigger provisions_canonical_text
  after insert or update of text on provisions
  deferrable initially deferred
  for each row execute function guard_canonical_text();

-- 5.8 Retrieval chunks ------------------------------------------------------

create table chunks (
  id              bigint generated always as identity primary key,
  source_type     text not null check (source_type in ('provision', 'case_principle', 'explainer')),
  source_id       bigint not null,
  version_id      bigint references instrument_versions (id),
  heading_path    text not null default '',
  section_ref     text not null,
  content         text not null,
  language        text not null default 'en' check (language in ('en', 'pcm', 'ha', 'yo', 'ig')),
  token_count     int not null,
  embedding       vector(1024),
  embedding_model text,
  tsv             tsvector generated always as (
                    setweight(to_tsvector('english', heading_path), 'A') ||
                    setweight(to_tsvector('english', content), 'B')
                  ) stored,
  check ((embedding is null) = (embedding_model is null)),
  check (source_type <> 'provision' or version_id is not null)
);

create index chunks_tsv_idx on chunks using gin (tsv);
create index chunks_embedding_idx on chunks using hnsw (embedding vector_cosine_ops);
create index chunks_version_idx on chunks (version_id);

-- Published, current-version content only. This is what production retrieves.
create view live_chunks as
  select c.*, i.slug as instrument_slug, i.title as instrument_title, i.source_url, true as reviewed
  from chunks c
  join instruments i on i.current_version_id = c.version_id
  where c.source_type = 'provision';

-- Latest version of every instrument whether or not it has been reviewed.
-- For the public demo and review tooling; every row says if it was reviewed.
create view draft_chunks as
  select c.*, i.slug as instrument_slug, i.title as instrument_title, i.source_url,
         v.reviewed_by_id is not null as reviewed
  from chunks c
  join instrument_versions v on v.id = c.version_id
  join instruments i on i.id = v.instrument_id
  where c.source_type = 'provision'
    and v.version_no = (select max(version_no) from instrument_versions x
                        where x.instrument_id = v.instrument_id);
