-- Run after Query 7. Adds planning inputs only to the fictional sample shop.
begin;
insert into sahay.payment_dates(entity_id,posting_id,due_date,expected_date,note)
select p.entity_id,p.id,(now() at time zone 'Asia/Kolkata')::date-2,
 (now() at time zone 'Asia/Kolkata')::date+3,'Fictional customer promise for the college demo'
from sahay.postings p join sahay.entities e on e.id=p.entity_id
where e.name='Sahay Sample Retail Shop' and p.kind='sale'
on conflict(posting_id) do nothing;

insert into sahay.item_rules(entity_id,item_id,minimum_units,reorder_units)
select i.entity_id,i.id,10,20 from sahay.items i join sahay.entities e on e.id=i.entity_id
where e.name='Sahay Sample Retail Shop'
on conflict(item_id) do nothing;

insert into sahay.cash_plans(id,entity_id,label,payment_date,amount,direction,scenario)
select md5(e.id::text||'/sample-rent')::uuid,e.id,'Demo rent commitment',
 (now() at time zone 'Asia/Kolkata')::date+5,200000,'out',false
from sahay.entities e where e.name='Sahay Sample Retail Shop'
on conflict(id) do nothing;
commit;
