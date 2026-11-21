-- Kaduna State, for the state's own criminal laws.

insert into jurisdictions (slug, level, parent_id, name)
select 'ng-kd', 'state', j.id, 'Kaduna State'
from jurisdictions j
where j.slug = 'ng';
