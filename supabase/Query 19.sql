begin;
create table sahay.scenarios(id uuid primary key default gen_random_uuid(),entity_id uuid not null references sahay.entities,name text not null check(length(btrim(name)) between 1 and 120),version integer not null default 1 check(version>0),unique(entity_id,id));
create unique index on sahay.scenarios(entity_id,lower(btrim(name)));
create table sahay.scenario_changes(id uuid primary key default gen_random_uuid(),entity_id uuid not null,scenario_id uuid not null,origin jsonb not null,label text not null check(length(label)<=160),original_date date not null,original_amount bigint not null check(original_amount<>0 and abs(original_amount)<=1000000000000),revised_date date not null,revised_amount bigint not null check(abs(revised_amount)<=1000000000000),note text not null default '' check(length(note)<=300),
 check(original_amount>0 and revised_amount>=0 or original_amount<0 and revised_amount<=0),unique(scenario_id,origin),foreign key(entity_id,scenario_id) references sahay.scenarios(entity_id,id));
create table sahay.scenario_selection(entity_id uuid not null references sahay.entities,user_id uuid not null references auth.users,scenario_id uuid,mode text not null check(mode in ('saved','base','legacy')),primary key(entity_id,user_id),check(mode='saved' and scenario_id is not null or mode<>'saved' and scenario_id is null),foreign key(entity_id,scenario_id) references sahay.scenarios(entity_id,id));
create table sahay.scenario_requests(entity_id uuid not null references sahay.entities,request_id uuid not null,payload jsonb not null,result uuid,primary key(entity_id,request_id));
alter table sahay.scenarios enable row level security;alter table sahay.scenario_changes enable row level security;alter table sahay.scenario_selection enable row level security;alter table sahay.scenario_requests enable row level security;

-- Resolve a source's current dated amount without altering its transaction.
create function sahay.scenario_source(p_entity uuid,p_origin jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare k text:=p_origin->>'kind';target uuid;expected integer;actual integer;dates integer;types integer;source_day date;amount bigint;
begin
 if k='postings' then
  if jsonb_typeof(p_origin->'ids') is distinct from 'array' then return null;end if;
  expected:=jsonb_array_length(p_origin->'ids');if expected not between 1 and 100 then return null;end if;
  if (select count(distinct value::uuid) from jsonb_array_elements_text(p_origin->'ids'))<>expected then return null;end if;
  select count(*),count(distinct x.source_date),count(distinct x.kind),min(x.source_date),sum(case when x.kind='sale' then x.open else -x.open end)
  into actual,dates,types,source_day,amount from (
   select p.kind,coalesce(d.expected_date,d.due_date) as source_date,p.amount-(select coalesce(sum(a.amount-a.refund_amount),0) from sahay.postings a where a.entity_id=p_entity and a.source_id=p.id and not a.voided and a.kind<>'reversal') open
   from sahay.postings p left join sahay.payment_dates d on d.posting_id=p.id where p.entity_id=p_entity and not p.voided and p.kind in ('sale','purchase') and p.id in(select value::uuid from jsonb_array_elements_text(p_origin->'ids'))
  ) x where x.open>0 and x.source_date is not null;
  if actual<>expected or dates<>1 or types<>1 then return null;end if;
 elsif k='plan' then
  target:=(p_origin->>'id')::uuid;select payment_date,case when direction='in' then p.amount else -p.amount end into source_day,amount from sahay.cash_plans p where p.entity_id=p_entity and p.id=target and not scenario;
 elsif k='expense' then
  target:=(p_origin->>'id')::uuid;select due_date,-o.amount into source_day,amount from sahay.expense_occurrences o where o.entity_id=p_entity and o.id=target and status='pending';
 elsif k='loan' then
  target:=(p_origin->>'id')::uuid;select s.due_date,-(greatest(0,s.principal_due+(select coalesce(sum(principal_delta),0) from sahay.loan_entries where schedule_id=s.id))+greatest(0,s.interest_due-(select coalesce(sum(interest),0) from sahay.loan_entries where schedule_id=s.id)))
   into source_day,amount from sahay.loan_schedule s join sahay.loans l on l.id=s.loan_id join sahay.postings p on p.id=l.funding_posting_id where s.entity_id=p_entity and s.id=target and not s.cancelled and not p.voided;
 else return null;end if;
 if source_day is null or amount is null or amount=0 then return null;end if;
 return jsonb_build_object('date',source_day,'amount',amount);
end $$;

create function public.sahay_scenarios(p_entity uuid,p_request uuid,p_action text,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare saved sahay.scenario_requests;payload jsonb:=jsonb_build_object('action',p_action,'data',p_data,'user',auth.uid());record sahay.scenarios;target uuid;result uuid;source_origin jsonb;source jsonb;value bigint;future date;today date:=(now() at time zone 'Asia/Kolkata')::date;view_mode text;
begin
 if p_action='select' then perform sahay.require_member(p_entity);else perform sahay.require_editor(p_entity);end if;
 perform 1 from sahay.entities where id=p_entity for update;
 select * into saved from sahay.scenario_requests where entity_id=p_entity and request_id=p_request;
 if found then if saved.payload is distinct from payload then raise exception 'Request already used';end if;return saved.result;end if;
 if p_action='create' then
  if length(btrim(coalesce(p_data->>'name',''))) not between 1 and 120 then raise exception 'Enter a comparison name';end if;
  insert into sahay.scenarios(entity_id,name) values(p_entity,btrim(p_data->>'name')) returning id into result;
 elsif p_action='select' then
  view_mode:=p_data->>'mode';target:=nullif(p_data->>'id','')::uuid;
  if view_mode is null or view_mode not in ('saved','base','legacy') then raise exception 'Choose a comparison mode';end if;
  if view_mode='saved' then
   if not exists(select 1 from sahay.scenarios where entity_id=p_entity and id=target) then raise exception 'Comparison unavailable';end if;
   if exists(select 1 from sahay.scenario_changes c where c.entity_id=p_entity and c.scenario_id=target and (c.revised_date<today or sahay.scenario_source(p_entity,c.origin) is distinct from jsonb_build_object('date',c.original_date,'amount',c.original_amount))) then raise exception 'Source data changed or the revised date has passed. Review this comparison first';end if;
  else target:=null;end if;
  insert into sahay.scenario_selection values(p_entity,auth.uid(),target,view_mode) on conflict(entity_id,user_id) do update set scenario_id=excluded.scenario_id,mode=excluded.mode;result:=target;
 else
  select * into record from sahay.scenarios where entity_id=p_entity and id=(p_data->>'scenario_id')::uuid;
  if not found then raise exception 'Comparison unavailable';end if;
  if record.version is distinct from (p_data->>'version')::integer then raise exception 'Comparison changed. Reload before editing';end if;
  if p_action='rename' then
   if length(btrim(coalesce(p_data->>'name',''))) not between 1 and 120 then raise exception 'Enter a comparison name';end if;
   update sahay.scenarios set name=btrim(p_data->>'name') where id=record.id;result:=record.id;
  elsif p_action='remove_change' then
   delete from sahay.scenario_changes where entity_id=p_entity and scenario_id=record.id and id=(p_data->>'id')::uuid;
   if not found then raise exception 'Comparison change unavailable';end if;result:=record.id;
  elsif p_action='change' then
   source_origin:=p_data->'origin';
   if source_origin->>'kind'='postings' then select jsonb_build_object('kind','postings','ids',jsonb_agg(e.source_id::uuid order by e.source_id::uuid)) into source_origin from jsonb_array_elements_text(source_origin->'ids') as e(source_id);else source_origin:=jsonb_build_object('kind',source_origin->>'kind','id',(source_origin->>'id')::uuid);end if;
   source:=sahay.scenario_source(p_entity,source_origin);
   if source is null or source is distinct from jsonb_build_object('date',(p_data->>'original_date')::date,'amount',(p_data->>'original_amount')::bigint) then raise exception 'Source data changed. Reload the comparison editor';end if;
   value:=(p_data->>'amount')::bigint;future:=(p_data->>'date')::date;
   if value is null or value not between 0 and 1000000000000 or future is null or future<today then raise exception 'Choose a nonnegative amount and a current or future date';end if;
   if length(coalesce(p_data->>'label',''))>160 or length(coalesce(p_data->>'note',''))>300 then raise exception 'Comparison label or note is too long';end if;
   target:=coalesce(nullif(p_data->>'id','')::uuid,gen_random_uuid());
   if p_data->>'id' is not null and not exists(select 1 from sahay.scenario_changes where entity_id=p_entity and scenario_id=record.id and id=target) then raise exception 'Comparison change unavailable';end if;
   if exists(select 1 from sahay.scenario_changes where scenario_id=record.id and origin=source_origin and id<>target) then raise exception 'This source already has a change in this comparison';end if;
   if not exists(select 1 from sahay.scenario_changes where id=target) and (select count(*) from sahay.scenario_changes where scenario_id=record.id)>=50 then raise exception 'Use up to 50 changes per comparison';end if;
   insert into sahay.scenario_changes(id,entity_id,scenario_id,origin,label,original_date,original_amount,revised_date,revised_amount,note)
    values(target,p_entity,record.id,source_origin,coalesce(p_data->>'label','Source entry'),(source->>'date')::date,(source->>'amount')::bigint,future,case when (source->>'amount')::bigint<0 then -value else value end,coalesce(p_data->>'note',''))
    on conflict(id) do update set origin=excluded.origin,label=excluded.label,original_date=excluded.original_date,original_amount=excluded.original_amount,revised_date=excluded.revised_date,revised_amount=excluded.revised_amount,note=excluded.note;
   result:=target;
  else raise exception 'Unknown comparison action';end if;
  update sahay.scenarios set version=version+1 where id=record.id;
 end if;
 insert into sahay.scenario_requests values(p_entity,p_request,payload,result);return result;
end $$;
alter function public.sahay_dashboard_snapshot(uuid) set schema sahay;
alter function sahay.sahay_dashboard_snapshot(uuid) rename to dashboard_before_scenarios;
create function public.sahay_dashboard_snapshot(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 return sahay.dashboard_before_scenarios(p_entity)||jsonb_build_object('named_comparisons',true,
  'scenarios',coalesce((select jsonb_agg(to_jsonb(s) order by name) from sahay.scenarios s where entity_id=p_entity),'[]'),
  'scenario_changes',coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('stale',sahay.scenario_source(p_entity,c.origin) is distinct from jsonb_build_object('date',c.original_date,'amount',c.original_amount))) from sahay.scenario_changes c where entity_id=p_entity),'[]'),
  'comparison_selection',coalesce((select jsonb_build_object('id',scenario_id,'mode',mode) from sahay.scenario_selection where entity_id=p_entity and user_id=auth.uid()),'{"mode":"legacy"}'));
end $$;
alter function public.sahay_backup(uuid) set schema sahay;
alter function sahay.sahay_backup(uuid) rename to backup_before_scenarios;
create function public.sahay_backup(p_entity uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin return sahay.backup_before_scenarios(p_entity)||jsonb_build_object(
 'scenarios',coalesce((select jsonb_agg(to_jsonb(s)) from sahay.scenarios s where entity_id=p_entity),'[]'),
 'scenario_changes',coalesce((select jsonb_agg(to_jsonb(c)) from sahay.scenario_changes c where entity_id=p_entity),'[]'));
end $$;
revoke all on function sahay.scenario_source(uuid,jsonb),sahay.dashboard_before_scenarios(uuid),sahay.backup_before_scenarios(uuid) from public,anon,authenticated;
revoke all on function public.sahay_scenarios(uuid,uuid,text,jsonb),public.sahay_dashboard_snapshot(uuid),public.sahay_backup(uuid) from public,anon;
grant execute on function public.sahay_scenarios(uuid,uuid,text,jsonb),public.sahay_dashboard_snapshot(uuid),public.sahay_backup(uuid) to authenticated;

create or replace function public.sahay_restore_backup(p_entity uuid,p_request uuid,p_backup jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 organisation uuid; restored uuid; existing sahay.restore_requests;
 mapping jsonb:='{}'; row jsonb; original uuid; key text; reference_key text; scenario_origin jsonb; source_ids jsonb; origin_kind text;
begin
 perform sahay.require_editor(p_entity,true);
 select organisation_id into organisation from sahay.entities where sahay.entities.id=p_entity;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(organisation::text,91));
 select * into existing from sahay.restore_requests where organisation_id=organisation and request_id=p_request;
 if found then
  if existing.backup<>p_backup then raise exception 'Restore request already used';end if;
  return existing.entity_id;
 end if;
 if p_backup->>'format' is distinct from 'sahay-backup' or p_backup->>'version' is distinct from '1'
  or octet_length(p_backup::text)>5000000 then raise exception 'Invalid Sahay backup';end if;
 foreach key in array array['parties','items','postings','journal','payment_dates','item_rules','cash_plans','documents'] loop
  if jsonb_typeof(p_backup->key) is distinct from 'array' then raise exception 'Invalid backup collection: %',key;end if;
 end loop;
 insert into sahay.entities(organisation_id,name,gstin,industry,year_start)
 values(organisation,left(coalesce(p_backup#>>'{entity,name}','Restored business'),109)||' (restored)',
  nullif(p_backup#>>'{entity,gstin}',''),p_backup#>>'{entity,industry}',p_backup#>>'{entity,year_start}') returning id into restored;
 foreach key in array array['parties','items','postings','cash_plans','documents','bundles','fulfilments','return_documents','money_accounts','loans','loan_schedule','cheques','expense_categories','expense_plans','expense_occurrences','scenarios','scenario_changes'] loop
  for row in select value from jsonb_array_elements(coalesce(p_backup->key,'[]')) loop
   original:=(row->>'id')::uuid;
   if original is null then raise exception 'Missing record ID';end if;
   mapping:=mapping||jsonb_build_object(original::text,gen_random_uuid());
  end loop;
 end loop;
 foreach key in array array['postings','journal','payment_dates','item_rules','documents'] loop
  for row in select value from jsonb_array_elements(coalesce(p_backup->key,'[]')) loop
   foreach reference_key in array array['party_id','item_id','posting_id','source_id','converted_document_id','converted_posting_id','expense_category_id'] loop
    if row->>reference_key is not null and not (mapping ? (row->>reference_key)) then raise exception 'Backup contains a missing reference';end if;
   end loop;
  end loop;
 end loop;
 if p_backup ? 'expense_categories' then
  delete from sahay.expense_categories where entity_id=restored;
  for row in select value from jsonb_array_elements(p_backup->'expense_categories') loop
   insert into sahay.expense_categories values((mapping->>(row->>'id'))::uuid,restored,row->>'name',(row->>'is_default')::boolean);
  end loop;
 end if;
 for row in select value from jsonb_array_elements(p_backup->'parties') loop
  insert into sahay.parties(id,entity_id,name,kind,details) values((mapping->>(row->>'id'))::uuid,restored,row->>'name',row->>'kind',coalesce(row->'details','{}'));
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'items') loop
  insert into sahay.items(id,entity_id,name,units,value_paise,sale_price) values((mapping->>(row->>'id'))::uuid,restored,row->>'name',(row->>'units')::bigint,(row->>'value_paise')::bigint,(row->>'sale_price')::bigint);
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'postings') loop
  insert into sahay.postings(id,entity_id,request_id,payload,created_at,kind,party_id,item_id,units,amount,cost,voided,refund_amount,refund_account,return_note,stock_reason,expense_category_id,expense_note)
  values((mapping->>(row->>'id'))::uuid,restored,gen_random_uuid(),
   case when row->>'kind'='reversal' then jsonb_build_object('reason',row#>>'{payload,reason}') else '{}' end,
   (row->>'created_at')::timestamptz,row->>'kind',
   (mapping->>(row->>'party_id'))::uuid,(mapping->>(row->>'item_id'))::uuid,(row->>'units')::bigint,(row->>'amount')::bigint,(row->>'cost')::bigint,coalesce((row->>'voided')::boolean,false),coalesce((row->>'refund_amount')::bigint,0),row->>'refund_account',coalesce(row->>'return_note',''),coalesce(row->>'stock_reason',''),case when row->>'kind'='expense' then coalesce((mapping->>(row->>'expense_category_id'))::uuid,(select id from sahay.expense_categories where entity_id=restored and is_default)) end,coalesce(row->>'expense_note',''));
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'postings') loop
  if row->>'source_id' is not null and not mapping ? (row->>'source_id') then raise exception 'Missing source document';end if;
  update sahay.postings set source_id=(mapping->>(row->>'source_id'))::uuid where id=(mapping->>(row->>'id'))::uuid and entity_id=restored;
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'journal') loop
  if row->>'account' not in ('cash','bank','receivable','payable','inventory','sales','cogs','expense','equity','loan_liability') then raise exception 'Invalid ledger account';end if;
  insert into sahay.journal values(restored,(mapping->>(row->>'posting_id'))::uuid,row->>'account',(row->>'debit_minus_credit')::bigint);
 end loop;
 if exists(select 1 from sahay.postings p left join sahay.journal j on j.posting_id=p.id
  where p.entity_id=restored group by p.id having count(j.posting_id)<2 or sum(j.debit_minus_credit)<>0) then raise exception 'Backup journal does not balance';end if;
 if (select coalesce(sum(value_paise),0) from sahay.items where entity_id=restored)
  <> (select coalesce(sum(debit_minus_credit),0) from sahay.journal where entity_id=restored and account='inventory') then raise exception 'Backup stock value does not reconcile';end if;
 if exists(select 1 from sahay.items i where i.entity_id=restored and i.units<>(
  select coalesce(sum(case when kind in ('purchase','sale_return','stock_opening') then units else -units end),0)
  from sahay.postings where entity_id=restored and item_id=i.id and not voided and kind<>'reversal')) then raise exception 'Backup stock quantities do not reconcile';end if;
 if exists(select 1 from sahay.postings p join sahay.postings src on src.id=p.source_id where p.entity_id=restored and p.kind<>'reversal' and
  (p.kind not in ('receipt','payment','sale_return','purchase_return')
   or src.kind<>case when p.kind in ('receipt','sale_return') then 'sale' else 'purchase' end or p.party_id is distinct from src.party_id)) then raise exception 'Invalid payment or return links';end if;
 if exists(select 1 from sahay.postings src join sahay.postings p on p.source_id=src.id where src.entity_id=restored and not p.voided and p.kind<>'reversal' group by src.id,src.amount having sum(p.amount-p.refund_amount)>src.amount) then raise exception 'Backup allocation exceeds document total';end if;
 for row in select value from jsonb_array_elements(p_backup->'documents') loop
  insert into sahay.trade_documents(id,entity_id,kind,party_id,item_id,units,unit_price,document_date,due_date,notes,payload)
  values((mapping->>(row->>'id'))::uuid,restored,row->>'kind',(mapping->>(row->>'party_id'))::uuid,(mapping->>(row->>'item_id'))::uuid,
   (row->>'units')::bigint,(row->>'unit_price')::bigint,(row->>'document_date')::date,(row->>'due_date')::date,coalesce(row->>'notes',''),'{}');
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'documents') loop
  update sahay.trade_documents set source_id=(mapping->>(row->>'source_id'))::uuid,
   converted_document_id=(mapping->>(row->>'converted_document_id'))::uuid,
   converted_posting_id=(mapping->>(row->>'converted_posting_id'))::uuid
   where id=(mapping->>(row->>'id'))::uuid and entity_id=restored;
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'payment_dates') loop
  insert into sahay.payment_dates values(restored,(mapping->>(row->>'posting_id'))::uuid,(row->>'due_date')::date,(row->>'expected_date')::date,coalesce(row->>'note',''));
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'item_rules') loop
  insert into sahay.item_rules values(restored,(mapping->>(row->>'item_id'))::uuid,(row->>'minimum_units')::bigint,(row->>'reorder_units')::bigint);
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'cash_plans') loop
  insert into sahay.cash_plans values((mapping->>(row->>'id'))::uuid,restored,row->>'label',(row->>'payment_date')::date,(row->>'amount')::bigint,row->>'direction',(row->>'scenario')::boolean);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'bundles','[]')) loop
  insert into sahay.document_bundles(id,entity_id,kind,party_id,payload,created_at)
  values((mapping->>(row->>'id'))::uuid,restored,row->>'kind',(mapping->>(row->>'party_id'))::uuid,'{}',(row->>'created_at')::timestamptz);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'bundle_lines','[]')) loop
  insert into sahay.bundle_lines values(restored,(mapping->>(row->>'bundle_id'))::uuid,(mapping->>(row->>'posting_id'))::uuid,(row->>'position')::integer);
 end loop;
 if exists(select 1 from sahay.bundle_lines l join sahay.document_bundles b on b.id=l.bundle_id
  join sahay.postings p on p.id=l.posting_id where l.entity_id=restored and (b.kind<>p.kind or b.party_id<>p.party_id))
  or exists(select 1 from sahay.document_bundles b where b.entity_id=restored and not exists(select 1 from sahay.bundle_lines l where l.bundle_id=b.id)) then
  raise exception 'Invalid document grouping';end if;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'trade_lines','[]')) loop
  insert into sahay.trade_lines values(restored,(mapping->>(row->>'document_id'))::uuid,(row->>'position')::integer,
   (mapping->>(row->>'item_id'))::uuid,(row->>'units')::bigint,(row->>'unit_price')::bigint);
 end loop;
 if not (p_backup ? 'trade_lines') then
  insert into sahay.trade_lines select entity_id,id,1,item_id,units,unit_price from sahay.trade_documents where entity_id=restored;
 end if;
 if exists(select 1 from sahay.trade_lines where entity_id=restored group by document_id having min(position)<>1 or max(position)<>count(*))
  or exists(select 1 from sahay.trade_documents d where d.entity_id=restored and not exists(select 1 from sahay.trade_lines l where l.document_id=d.id))
  or exists(select 1 from sahay.trade_lines l join sahay.trade_documents d on d.id=l.document_id where l.entity_id=restored and l.position=1
   and (l.item_id<>d.item_id or l.units<>d.units or l.unit_price<>d.unit_price))
  or exists(select 1 from sahay.trade_lines where entity_id=restored group by document_id having sum(units::numeric*unit_price)>1000000000000)
 then raise exception 'Invalid document lines';end if;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'fulfilments','[]')) loop
  insert into sahay.trade_fulfilments(id,entity_id,document_id,target_document_id,target_bundle_id,payload,created_at)
  values((mapping->>(row->>'id'))::uuid,restored,(mapping->>(row->>'document_id'))::uuid,
   (mapping->>(row->>'target_document_id'))::uuid,(mapping->>(row->>'target_bundle_id'))::uuid,'{}',(row->>'created_at')::timestamptz);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'allocations','[]')) loop
  insert into sahay.trade_allocations values(restored,(mapping->>(row->>'fulfilment_id'))::uuid,
   (mapping->>(row->>'document_id'))::uuid,(row->>'position')::integer,(row->>'units')::bigint);
 end loop;
 perform sahay.validate_trade_links(restored);
 for row in select value from jsonb_array_elements(coalesce(p_backup->'return_documents','[]')) loop
  insert into sahay.return_documents(id,entity_id,kind,party_id,source_bundle_id,source_posting_id,payload,created_at)
  values((mapping->>(row->>'id'))::uuid,restored,row->>'kind',(mapping->>(row->>'party_id'))::uuid,
   (mapping->>(row->>'source_bundle_id'))::uuid,(mapping->>(row->>'source_posting_id'))::uuid,'{}',(row->>'created_at')::timestamptz);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'return_lines','[]')) loop
  insert into sahay.return_lines values(restored,(mapping->>(row->>'document_id'))::uuid,(mapping->>(row->>'posting_id'))::uuid,(row->>'position')::integer);
 end loop;
 if exists(select 1 from sahay.return_documents d where d.entity_id=restored and not exists(select 1 from sahay.return_lines l where l.document_id=d.id))
  or exists(select 1 from sahay.return_lines l join sahay.return_documents d on d.id=l.document_id join sahay.postings p on p.id=l.posting_id
   where l.entity_id=restored and (p.kind<>d.kind or p.party_id<>d.party_id or
    d.source_posting_id is not null and p.source_id<>d.source_posting_id or
    d.source_bundle_id is not null and not exists(select 1 from sahay.bundle_lines b where b.bundle_id=d.source_bundle_id and b.posting_id=p.source_id))) then raise exception 'Invalid return document grouping';end if;
 perform sahay.validate_returns(restored);
 perform sahay.validate_stock_adjustments(restored);
 if p_backup ? 'money_accounts' then
  delete from sahay.money_accounts where entity_id=restored;
  for row in select value from jsonb_array_elements(p_backup->'money_accounts') loop
   insert into sahay.money_accounts values((mapping->>(row->>'id'))::uuid,restored,row->>'name',row->>'kind',(row->>'is_default')::boolean);
  end loop;
  for row in select value from jsonb_array_elements(p_backup->'money_entries') loop
   insert into sahay.money_entries values(restored,(mapping->>(row->>'posting_id'))::uuid,(mapping->>(row->>'account_id'))::uuid,(row->>'amount')::bigint,(row->>'cleared_on')::date);
  end loop;
  for row in select value from jsonb_array_elements(p_backup->'money_statements') loop
   insert into sahay.money_statements values(restored,(mapping->>(row->>'account_id'))::uuid,(row->>'statement_date')::date,(row->>'closing_balance')::bigint);
  end loop;
 else
  insert into sahay.money_entries(entity_id,posting_id,account_id,amount)
   select j.entity_id,j.posting_id,a.id,j.debit_minus_credit from sahay.journal j join sahay.money_accounts a on a.entity_id=j.entity_id and a.kind=j.account and a.is_default
   where j.entity_id=restored and j.account in ('cash','bank') and j.debit_minus_credit<>0;
 end if;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'loans','[]')) loop
  insert into sahay.loans values((mapping->>(row->>'id'))::uuid,restored,row->>'name',(row->>'original_principal')::bigint,(mapping->>(row->>'funding_posting_id'))::uuid);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'loan_schedule','[]')) loop
  insert into sahay.loan_schedule(id,entity_id,loan_id,due_date,principal_due,interest_due,cancelled) values((mapping->>(row->>'id'))::uuid,restored,(mapping->>(row->>'loan_id'))::uuid,(row->>'due_date')::date,(row->>'principal_due')::bigint,(row->>'interest_due')::bigint,coalesce((row->>'cancelled')::boolean,false));
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'loan_entries','[]')) loop
  insert into sahay.loan_entries values(restored,(mapping->>(row->>'posting_id'))::uuid,(mapping->>(row->>'loan_id'))::uuid,(mapping->>(row->>'schedule_id'))::uuid,(row->>'principal_delta')::bigint,(row->>'interest')::bigint);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'cheques','[]')) loop
  insert into sahay.cheques values((mapping->>(row->>'id'))::uuid,restored,(mapping->>(row->>'source_id'))::uuid,(mapping->>(row->>'account_id'))::uuid,row->>'direction',row->>'reference',(row->>'cheque_date')::date,(row->>'amount')::bigint,row->>'status',(mapping->>(row->>'clearing_posting_id'))::uuid);
 end loop;
 perform sahay.validate_money(restored);
 for row in select value from jsonb_array_elements(coalesce(p_backup->'expense_plans','[]')) loop
  insert into sahay.expense_plans(id,entity_id,category_id,name,amount,start_date,frequency,occurrence_count,created_at)
  values((mapping->>(row->>'id'))::uuid,restored,(mapping->>(row->>'category_id'))::uuid,row->>'name',(row->>'amount')::bigint,(row->>'start_date')::date,row->>'frequency',(row->>'occurrence_count')::integer,(row->>'created_at')::timestamptz);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'expense_occurrences','[]')) loop
  insert into sahay.expense_occurrences values((mapping->>(row->>'id'))::uuid,restored,(mapping->>(row->>'plan_id'))::uuid,(row->>'original_due_date')::date,(row->>'due_date')::date,(row->>'amount')::bigint,row->>'status',(mapping->>(row->>'posting_id'))::uuid);
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'postings') loop
  if row->>'expense_occurrence_id' is not null then
   if not mapping ? (row->>'expense_occurrence_id') then raise exception 'Expense occurrence reference missing';end if;
   update sahay.postings set expense_occurrence_id=(mapping->>(row->>'expense_occurrence_id'))::uuid where entity_id=restored and id=(mapping->>(row->>'id'))::uuid;
  end if;
 end loop;
 perform sahay.validate_expense_plans(restored);
 for row in select value from jsonb_array_elements(coalesce(p_backup->'scenarios','[]')) loop
  insert into sahay.scenarios values((mapping->>(row->>'id'))::uuid,restored,row->>'name',coalesce((row->>'version')::integer,1));
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'scenario_changes','[]')) loop
  origin_kind:=row#>>'{origin,kind}';
  if origin_kind='postings' then
   if jsonb_typeof(row#>'{origin,ids}') is distinct from 'array' then raise exception 'Invalid scenario source';end if;
   source_ids:='[]';
   for reference_key in select jsonb_array_elements_text(row#>'{origin,ids}') loop
    original:=reference_key::uuid;
    if not mapping ? reference_key then mapping:=mapping||jsonb_build_object(reference_key,gen_random_uuid());end if;
    source_ids:=source_ids||jsonb_build_array(mapping->>reference_key);
   end loop;
   if jsonb_array_length(source_ids) not between 1 and 100 then raise exception 'Invalid scenario source lines';end if;
   select jsonb_build_object('kind','postings','ids',jsonb_agg(value order by value)) into scenario_origin from jsonb_array_elements_text(source_ids);
  elsif origin_kind in ('plan','loan','expense') then
   reference_key:=row#>>'{origin,id}';original:=reference_key::uuid;
   if original is null then raise exception 'Invalid scenario source ID';end if;
   if not mapping ? reference_key then mapping:=mapping||jsonb_build_object(reference_key,gen_random_uuid());end if;
   scenario_origin:=jsonb_build_object('kind',origin_kind,'id',mapping->>reference_key);
  else raise exception 'Invalid scenario source type';end if;
  insert into sahay.scenario_changes values((mapping->>(row->>'id'))::uuid,restored,(mapping->>(row->>'scenario_id'))::uuid,scenario_origin,row->>'label',(row->>'original_date')::date,(row->>'original_amount')::bigint,(row->>'revised_date')::date,(row->>'revised_amount')::bigint,coalesce(row->>'note',''));
 end loop;
 perform public.sahay_preferences(restored,coalesce(p_backup->'settings','{}') - 'businessName');
 insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);
 return restored;
end $$;







notify pgrst,'reload schema';
commit;
