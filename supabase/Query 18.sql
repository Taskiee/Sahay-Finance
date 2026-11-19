begin;
create table sahay.expense_categories(id uuid primary key default gen_random_uuid(),entity_id uuid not null references sahay.entities,name text not null check(length(btrim(name)) between 1 and 100),is_default boolean not null default false,unique(entity_id,id));
create unique index on sahay.expense_categories(entity_id,lower(btrim(name)));
create unique index on sahay.expense_categories(entity_id) where is_default;
create function sahay.create_expense_default() returns trigger language plpgsql set search_path='' as $$
begin insert into sahay.expense_categories(entity_id,name,is_default) values(new.id,'Uncategorised',true);return new;end $$;
create trigger entity_expense_default after insert on sahay.entities for each row execute function sahay.create_expense_default();
insert into sahay.expense_categories(entity_id,name,is_default) select id,'Uncategorised',true from sahay.entities;
alter table sahay.postings add column expense_category_id uuid,add column expense_note text not null default '' check(length(expense_note)<=300),
 add foreign key(entity_id,expense_category_id) references sahay.expense_categories(entity_id,id);
update sahay.postings p set expense_category_id=c.id from sahay.expense_categories c where p.entity_id=c.entity_id and c.is_default and p.kind='expense';
create table sahay.expense_plans(id uuid primary key default gen_random_uuid(),entity_id uuid not null,category_id uuid not null,name text not null check(length(btrim(name)) between 1 and 120),amount bigint not null check(amount between 1 and 1000000000000),start_date date not null,frequency text not null check(frequency in ('once','weekly','monthly')),occurrence_count integer not null check(occurrence_count between 1 and 24),created_at timestamptz not null default now(),unique(entity_id,id),foreign key(entity_id,category_id) references sahay.expense_categories(entity_id,id));
create table sahay.expense_occurrences(id uuid primary key default gen_random_uuid(),entity_id uuid not null,plan_id uuid not null,original_due_date date not null,due_date date not null,amount bigint not null check(amount between 1 and 1000000000000),status text not null default 'pending' check(status in ('pending','paid','skipped')),posting_id uuid,
 unique(entity_id,id),unique(plan_id,original_due_date),check(status='paid' and posting_id is not null or status<>'paid' and posting_id is null),foreign key(entity_id,plan_id) references sahay.expense_plans(entity_id,id),foreign key(entity_id,posting_id) references sahay.postings(entity_id,id));
alter table sahay.postings add column expense_occurrence_id uuid,add foreign key(entity_id,expense_occurrence_id) references sahay.expense_occurrences(entity_id,id);
create unique index on sahay.postings(expense_occurrence_id) where expense_occurrence_id is not null and not voided and kind='expense';
create table sahay.expense_requests(entity_id uuid not null references sahay.entities,request_id uuid not null,payload jsonb not null,result uuid not null,primary key(entity_id,request_id));
alter table sahay.expense_categories enable row level security;
alter table sahay.expense_plans enable row level security;
alter table sahay.expense_occurrences enable row level security;
alter table sahay.expense_requests enable row level security;

alter function public.sahay_post(uuid,uuid,jsonb) set schema sahay;
alter function sahay.sahay_post(uuid,uuid,jsonb) rename to post_before_expenses;
create function public.sahay_post(p_entity uuid,p_request uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;category uuid;occurrence sahay.expense_occurrences;occurrence_id uuid:=nullif(p_data->>'occurrence_id','')::uuid;existing sahay.postings;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities where id=p_entity for update;
 select * into existing from sahay.postings where entity_id=p_entity and request_id=p_request;
 if found then return sahay.post_before_expenses(p_entity,p_request,p_data);end if;
 if p_data->>'kind'='expense' then
  category:=coalesce(nullif(p_data->>'category_id','')::uuid,(select id from sahay.expense_categories where entity_id=p_entity and is_default));
  if not exists(select 1 from sahay.expense_categories where entity_id=p_entity and id=category) then raise exception 'Select an expense category in this business';end if;
  if length(coalesce(p_data->>'note',''))>300 then raise exception 'Use an expense note of up to 300 characters';end if;
  if occurrence_id is not null then
   select * into occurrence from sahay.expense_occurrences where entity_id=p_entity and id=occurrence_id;
   if not found or occurrence.status<>'pending' then raise exception 'Occurrence is already paid, skipped or unavailable';end if;
   if not exists(select 1 from sahay.expense_plans where entity_id=p_entity and id=occurrence.plan_id and category_id=category) then raise exception 'Use the category saved on the expense plan';end if;
  end if;
 end if;
 result:=sahay.post_before_expenses(p_entity,p_request,p_data);
 if p_data->>'kind'='expense' then
  update sahay.postings set expense_category_id=category,expense_note=coalesce(p_data->>'note',''),expense_occurrence_id=occurrence_id where id=result and entity_id=p_entity;
  if occurrence_id is not null then update sahay.expense_occurrences set status='paid',posting_id=result where id=occurrence_id and entity_id=p_entity;end if;
 end if;return result;
end $$;

create function public.sahay_expenses(p_entity uuid,p_request uuid,p_action text,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare saved sahay.expense_requests;payload jsonb:=jsonb_build_object('action',p_action,'data',p_data);result uuid;plan sahay.expense_plans;occurrence sahay.expense_occurrences;
 category uuid;quantity integer;index integer;date date;acct sahay.money_accounts;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities where id=p_entity for update;
 select * into saved from sahay.expense_requests where entity_id=p_entity and request_id=p_request;
 if found then if saved.payload is distinct from payload then raise exception 'Request already used';end if;return saved.result;end if;
 if p_action='category' then
  if length(btrim(coalesce(p_data->>'name',''))) not between 1 and 100 then raise exception 'Enter a category name';end if;
  insert into sahay.expense_categories(entity_id,name) values(p_entity,btrim(p_data->>'name')) returning id into result;
 elsif p_action='plan' then
  quantity:=(p_data->>'count')::integer;
  if quantity is null or quantity not between 1 and 24 or p_data->>'frequency'='once' and quantity<>1 then raise exception 'Choose 1 to 24 occurrences, or one for a one-time plan';end if;
  category:=(p_data->>'category_id')::uuid;
  if not exists(select 1 from sahay.expense_categories where entity_id=p_entity and id=category) then raise exception 'Select an expense category in this business';end if;
  insert into sahay.expense_plans(entity_id,category_id,name,amount,start_date,frequency,occurrence_count) values(p_entity,category,btrim(p_data->>'name'),(p_data->>'amount')::bigint,(p_data->>'date')::date,p_data->>'frequency',quantity) returning * into plan;
  for index in 0..quantity-1 loop
   date:=case plan.frequency when 'monthly' then (plan.start_date+make_interval(months=>index))::date when 'weekly' then plan.start_date+7*index else plan.start_date end;
   insert into sahay.expense_occurrences(entity_id,plan_id,original_due_date,due_date,amount) values(p_entity,plan.id,date,date,plan.amount);
  end loop;result:=plan.id;
 elsif p_action in ('skip','resume','reschedule','pay') then
  select * into occurrence from sahay.expense_occurrences where entity_id=p_entity and id=(p_data->>'id')::uuid;
  if not found then raise exception 'Expense occurrence unavailable';end if;
  if occurrence.status='paid' then raise exception 'Occurrence is already paid';end if;
  if p_action='pay' then
   if occurrence.status<>'pending' then raise exception 'Resume this occurrence before recording a payment';end if;
   select * into plan from sahay.expense_plans where entity_id=p_entity and id=occurrence.plan_id;
   select * into acct from sahay.money_accounts where entity_id=p_entity and id=(p_data->>'account_id')::uuid;
   if not found then raise exception 'Select a money account';end if;
   result:=public.sahay_post(p_entity,p_request,jsonb_build_object('kind','expense','amount',(p_data->>'amount')::bigint,'account',acct.kind,'account_id',acct.id,'category_id',plan.category_id,'occurrence_id',occurrence.id,'note',coalesce(p_data->>'note','')));
  elsif p_action='reschedule' then
   if occurrence.status<>'pending' then raise exception 'Resume this occurrence before changing its date';end if;
   update sahay.expense_occurrences set due_date=(p_data->>'date')::date where id=occurrence.id;result:=occurrence.id;
  else
   update sahay.expense_occurrences set status=case when p_action='skip' then 'skipped' else 'pending' end where id=occurrence.id;result:=occurrence.id;
  end if;
 else raise exception 'Unknown expense action';end if;
 insert into sahay.expense_requests values(p_entity,p_request,payload,result);return result;
end $$;

alter function public.sahay_void_posting(uuid,uuid,text) set schema sahay;
alter function sahay.sahay_void_posting(uuid,uuid,text) rename to void_before_expenses;
create function public.sahay_void_posting(p_entity uuid,p_posting uuid,p_reason text) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities where id=p_entity for update;
 result:=sahay.void_before_expenses(p_entity,p_posting,p_reason);
 update sahay.expense_occurrences set status='pending',posting_id=null where entity_id=p_entity and posting_id=p_posting;
 return result;
end $$;
alter function public.sahay_accounting_snapshot(uuid) set schema sahay;
alter function sahay.sahay_accounting_snapshot(uuid) rename to accounting_before_expenses;
create function public.sahay_accounting_snapshot(p_entity uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 return sahay.accounting_before_expenses(p_entity)||jsonb_build_object('expense_management',true,
  'expense_categories',coalesce((select jsonb_agg(to_jsonb(c) order by name) from sahay.expense_categories c where entity_id=p_entity),'[]'),
  'expense_plans',coalesce((select jsonb_agg(to_jsonb(p) order by created_at) from sahay.expense_plans p where entity_id=p_entity),'[]'),
  'expense_occurrences',coalesce((select jsonb_agg(to_jsonb(o) order by due_date,id) from sahay.expense_occurrences o where entity_id=p_entity),'[]'));
end $$;
alter function public.sahay_backup(uuid) set schema sahay;
alter function sahay.sahay_backup(uuid) rename to backup_before_expenses;
create function public.sahay_backup(p_entity uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin return sahay.backup_before_expenses(p_entity)||jsonb_build_object(
 'expense_categories',coalesce((select jsonb_agg(to_jsonb(c)) from sahay.expense_categories c where entity_id=p_entity),'[]'),
 'expense_plans',coalesce((select jsonb_agg(to_jsonb(p)) from sahay.expense_plans p where entity_id=p_entity),'[]'),
 'expense_occurrences',coalesce((select jsonb_agg(to_jsonb(o)) from sahay.expense_occurrences o where entity_id=p_entity),'[]'));
end $$;
revoke all on function sahay.create_expense_default(),sahay.post_before_expenses(uuid,uuid,jsonb),sahay.void_before_expenses(uuid,uuid,text),sahay.accounting_before_expenses(uuid),sahay.backup_before_expenses(uuid) from public,anon,authenticated;
revoke all on function public.sahay_expenses(uuid,uuid,text,jsonb),public.sahay_post(uuid,uuid,jsonb),public.sahay_void_posting(uuid,uuid,text),public.sahay_accounting_snapshot(uuid),public.sahay_backup(uuid) from public,anon;
grant execute on function public.sahay_expenses(uuid,uuid,text,jsonb),public.sahay_post(uuid,uuid,jsonb),public.sahay_void_posting(uuid,uuid,text),public.sahay_accounting_snapshot(uuid),public.sahay_backup(uuid) to authenticated;
create function sahay.validate_expense_plans(p_entity uuid) returns void language plpgsql set search_path='' as $$
begin
 if (select count(*) from sahay.expense_categories where entity_id=p_entity and is_default)<>1 then raise exception 'Default expense category is required';end if;
 if exists(select 1 from sahay.postings where entity_id=p_entity and kind='expense' and expense_category_id is null) then raise exception 'Expense category is missing';end if;
 if exists(select 1 from sahay.expense_plans p where p.entity_id=p_entity and
  (select count(*) from sahay.expense_occurrences where plan_id=p.id)<>p.occurrence_count) then raise exception 'Expense plan occurrence count differs';end if;
 if exists(select 1 from sahay.expense_occurrences o join sahay.expense_plans p on p.id=o.plan_id left join sahay.postings x on x.id=o.posting_id
  where o.entity_id=p_entity and (o.amount<>p.amount or not exists(select 1 from generate_series(0,p.occurrence_count-1) n where o.original_due_date=case p.frequency when 'monthly' then (p.start_date+make_interval(months=>n))::date when 'weekly' then p.start_date+7*n else p.start_date end)
   or o.status='paid' and (x.id is null or x.voided or x.kind<>'expense' or x.expense_occurrence_id is distinct from o.id or x.expense_category_id<>p.category_id))) then raise exception 'Expense plan links or dates are invalid';end if;
 if exists(select 1 from sahay.postings x join sahay.expense_occurrences o on o.id=x.expense_occurrence_id join sahay.expense_plans p on p.id=o.plan_id
  where x.entity_id=p_entity and (x.kind<>'expense' or x.expense_category_id<>p.category_id or not x.voided and (o.status<>'paid' or o.posting_id is distinct from x.id))) then raise exception 'Expense occurrence does not match its payment';end if;
end $$;
revoke all on function sahay.validate_expense_plans(uuid) from public,anon,authenticated;

create or replace function public.sahay_restore_backup(p_entity uuid,p_request uuid,p_backup jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 organisation uuid; restored uuid; existing sahay.restore_requests;
 mapping jsonb:='{}'; row jsonb; original uuid; key text; reference_key text;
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
 foreach key in array array['parties','items','postings','cash_plans','documents','bundles','fulfilments','return_documents','money_accounts','loans','loan_schedule','cheques','expense_categories','expense_plans','expense_occurrences'] loop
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
 perform public.sahay_preferences(restored,coalesce(p_backup->'settings','{}') - 'businessName');
 insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);
 return restored;
end $$;






notify pgrst,'reload schema';
commit;
