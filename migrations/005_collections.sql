-- Acts taken from a published collection of laws, held as that collection prints them.

-- The collection an instrument's text was taken from, such as "plac-laws-of-nigeria"; null for a text sourced on its own.
alter table instruments add column collection text;

-- "unverified": nobody has checked this text for later amendment or repeal. It is never presented as the law in force.
alter table instruments drop constraint instruments_status_check;
alter table instruments add constraint instruments_status_check
  check (status in ('in_force', 'amended', 'repealed', 'unverified'));

create or replace view live_chunks as
  select c.*, i.slug as instrument_slug, i.title as instrument_title, i.source_url, true as reviewed,
         i.status = 'unverified' as unchecked
  from chunks c
  join instruments i on i.current_version_id = c.version_id
  where c.source_type = 'provision';

-- The latest version of each instrument is found once, not once for every chunk: with hundreds of instruments the
-- earlier form of this view made each search many times slower.
create or replace view draft_chunks as
  select c.*, i.slug as instrument_slug, i.title as instrument_title, i.source_url,
         v.reviewed_by_id is not null as reviewed,
         i.status = 'unverified' as unchecked
  from (select instrument_id, max(version_no) as version_no from instrument_versions group by instrument_id) latest
  join instrument_versions v on v.instrument_id = latest.instrument_id and v.version_no = latest.version_no
  join instruments i on i.id = v.instrument_id
  join chunks c on c.version_id = v.id
  where c.source_type = 'provision';
