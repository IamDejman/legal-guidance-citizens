-- Nigeria: country jurisdiction and its six normative tiers (PLAN.md 5.2).

insert into jurisdictions (slug, level, parent_id, name)
values ('ng', 'country', null, 'Nigeria');

insert into norm_tiers (country_jurisdiction_id, rank, name)
select j.id, t.rank, t.name
from jurisdictions j,
     (values (1, 'Constitution'),
             (2, 'Acts of the National Assembly'),
             (3, 'Federal subsidiary legislation'),
             (4, 'State laws'),
             (5, 'State subsidiary legislation'),
             (6, 'Local government bye-laws')) as t (rank, name)
where j.slug = 'ng';
