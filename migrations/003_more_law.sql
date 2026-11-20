-- Wider corpus: state-level jurisdictions, where an instrument applies, and court judgments.

insert into jurisdictions (slug, level, parent_id, name)
select s.slug, 'state', j.id, s.name
from jurisdictions j,
     (values ('ng-la', 'Lagos State'),
             ('ng-fc', 'Federal Capital Territory')) as s (slug, name)
where j.slug = 'ng';

-- A judgment is cited by its neutral citation and sits outside the hierarchy of legislation.
alter table instruments drop constraint instruments_kind_check;
alter table instruments add constraint instruments_kind_check check (kind in
  ('constitution', 'statute', 'subsidiary_legislation', 'rule', 'regulation', 'judgment'));
alter table instruments alter column norm_tier_id drop not null;
alter table instruments add constraint instruments_norm_tier_check check ((kind = 'judgment') = (norm_tier_id is null));

-- What citations start with ("ACJA 2015", "2014 NGSC 15"), and where the instrument itself says it applies.
alter table instruments add column ref_prefix text;
alter table instruments add column applies text;
