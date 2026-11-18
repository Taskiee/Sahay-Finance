begin;
create table sahay.payment_dates (
 entity_id uuid not null, posting_id uuid primary key,
 due_date date, expected_date date, note text not null default '' check(length(note)<=300),
 foreign key(entity_id,posting_id) references sahay.postings(entity_id,id)
);
create table sahay.item_rules (
 entity_id uuid not null, item_id uuid primary key, minimum_units bigint not null default 0 check(minimum_units>=0),
 reorder_units bigint not null default 0 check(reorder_units>=0),
 foreign key(entity_id,item_id) references sahay.items(entity_id,id)
);
create table sahay.cash_plans (
 id uuid primary key, entity_id uuid not null references sahay.entities,
 label text not null check(length(btrim(label)) between 1 and 120),
 payment_date date not null, amount bigint not null check(amount>0 and amount<=1000000000000),
 direction text not null check(direction in ('in','out')),
 scenario boolean not null default false
);
alter table sahay.payment_dates enable row level security;
alter table sahay.item_rules enable row level security;
alter table sahay.cash_plans enable row level security;

create function public.sahay_dashboard_snapshot(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 return public.sahay_accounting_snapshot(p_entity) || jsonb_build_object(
  'payment_dates',coalesce((select jsonb_agg(to_jsonb(d)) from sahay.payment_dates d where entity_id=p_entity),'[]'),
  'item_rules',coalesce((select jsonb_agg(to_jsonb(r)) from sahay.item_rules r where entity_id=p_entity),'[]'),
  'cash_plans',coalesce((select jsonb_agg(to_jsonb(p) order by payment_date,id) from sahay.cash_plans p where entity_id=p_entity),'[]'));
end $$;

create function public.sahay_save_planning(p_entity uuid,p_action text,p_data jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare target uuid:=(p_data->>'id')::uuid;
begin
 perform sahay.require_member(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 if p_action='dates' then
  if not exists(select 1 from sahay.postings where id=target and entity_id=p_entity and kind in ('sale','purchase')) then
   raise exception 'Choose an invoice or purchase bill in this business';
  end if;
  insert into sahay.payment_dates(entity_id,posting_id,due_date,expected_date,note)
   values(p_entity,target,nullif(p_data->>'due','')::date,nullif(p_data->>'expected','')::date,coalesce(p_data->>'note',''))
   on conflict(posting_id) do update set due_date=excluded.due_date,expected_date=excluded.expected_date,note=excluded.note;
 elsif p_action='stock' then
  if not exists(select 1 from sahay.items where id=target and entity_id=p_entity) then
   raise exception 'Choose an item in this business' using errcode='42501';
  end if;
  insert into sahay.item_rules(entity_id,item_id,minimum_units,reorder_units)
   values(p_entity,target,(p_data->>'minimum')::bigint,(p_data->>'reorder')::bigint)
   on conflict(item_id) do update set minimum_units=excluded.minimum_units,reorder_units=excluded.reorder_units;
 elsif p_action='plan' then
  if exists(select 1 from sahay.cash_plans where id=target and entity_id<>p_entity) then
   raise exception 'Plan belongs to another business' using errcode='42501';
  end if;
  insert into sahay.cash_plans(id,entity_id,label,payment_date,amount,direction,scenario)
   values(target,p_entity,btrim(p_data->>'label'),(p_data->>'date')::date,(p_data->>'amount')::bigint,p_data->>'direction',(p_data->>'scenario')::boolean)
   on conflict(id) do update set label=excluded.label,payment_date=excluded.payment_date,
     amount=excluded.amount,direction=excluded.direction,scenario=excluded.scenario;
 elsif p_action='remove_plan' then
  delete from sahay.cash_plans where id=target and entity_id=p_entity;
 else raise exception 'Unknown planning action';
 end if;
end $$;
revoke all on function public.sahay_dashboard_snapshot(uuid),public.sahay_save_planning(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.sahay_dashboard_snapshot(uuid),public.sahay_save_planning(uuid,text,jsonb) to authenticated;
commit;
