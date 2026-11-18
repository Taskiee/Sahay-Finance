begin;
create table sahay.document_bundles (
 id uuid primary key, entity_id uuid not null references sahay.entities,
 kind text not null check(kind in ('sale','purchase')), party_id uuid not null,
 payload jsonb not null, created_at timestamptz not null default now(),
 unique(entity_id,id), foreign key(entity_id,party_id) references sahay.parties(entity_id,id)
);
create table sahay.bundle_lines (
 entity_id uuid not null, bundle_id uuid not null, posting_id uuid not null unique,
 position integer not null check(position>0), primary key(bundle_id,position),
 foreign key(entity_id,bundle_id) references sahay.document_bundles(entity_id,id),
 foreign key(entity_id,posting_id) references sahay.postings(entity_id,id)
);
create table sahay.bundle_actions (
 entity_id uuid not null references sahay.entities, request_id uuid not null, payload jsonb not null,
 primary key(entity_id,request_id)
);
alter table sahay.document_bundles enable row level security;
alter table sahay.bundle_lines enable row level security;
alter table sahay.bundle_actions enable row level security;
create function public.sahay_post_bundle(p_entity uuid,p_request uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare saved sahay.document_bundles; row jsonb; idx integer:=0; posted uuid; price bigint; quantity bigint; total numeric:=0;
begin
 perform sahay.require_editor(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select * into saved from sahay.document_bundles where id=p_request;
 if found then
  if saved.entity_id<>p_entity or saved.payload is distinct from p_data then raise exception 'Request already used';end if;
  return saved.id;
 end if;
 if jsonb_typeof(p_data->'lines') is distinct from 'array' then raise exception 'Add invoice lines';end if;
 if jsonb_array_length(p_data->'lines') not between 1 and 100 then raise exception 'Use 1 to 100 lines';end if;
 insert into sahay.document_bundles(id,entity_id,kind,party_id,payload)
 values(p_request,p_entity,p_data->>'kind',(p_data->>'party_id')::uuid,p_data);
 for row in select value from jsonb_array_elements(p_data->'lines') loop
  idx:=idx+1; price:=(row->>'price')::bigint; quantity:=(row->>'units')::bigint;
  if price is null or price<=0 or quantity is null or quantity not between 1 and 1000000 then raise exception 'Invalid price or quantity';end if;
  total:=total+price::numeric*quantity;
  if total>1000000000000 then raise exception 'Document total too large';end if;
  posted:=public.sahay_post(p_entity,md5(p_request::text||'/'||idx)::uuid,
   jsonb_build_object('kind',p_data->>'kind','party_id',p_data->>'party_id','item_id',row->>'item_id','units',quantity,'amount',price*quantity));
  insert into sahay.bundle_lines values(p_entity,p_request,posted,idx);
  if nullif(p_data->>'due_date','') is not null then
   perform public.sahay_save_planning(p_entity,'dates',jsonb_build_object('id',posted,'due',p_data->>'due_date'));
  end if;
 end loop;
 return p_request;
end $$;
create function public.sahay_pay_bundle(p_entity uuid,p_request uuid,p_data jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare saved jsonb; header sahay.document_bundles; row record; remaining bigint:=(p_data->>'amount')::bigint; available bigint; allocated bigint;
begin
 perform sahay.require_editor(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select payload into saved from sahay.bundle_actions where entity_id=p_entity and request_id=p_request;
 if found then
  if saved is distinct from p_data then raise exception 'Request already used';end if;
  return;
 end if;
 select * into header from sahay.document_bundles where entity_id=p_entity and id=(p_data->>'id')::uuid;
 if not found then raise exception 'Select a document';end if;
 if remaining is null or remaining<=0 or remaining>1000000000000 then raise exception 'Enter a positive payment';end if;
 for row in select p.*,l.position from sahay.bundle_lines l join sahay.postings p on p.id=l.posting_id
  where l.entity_id=p_entity and l.bundle_id=header.id and not p.voided order by l.position loop
  select row.amount-coalesce(sum(amount),0) into available from sahay.postings
   where entity_id=p_entity and source_id=row.id and not voided and kind<>'reversal';
  allocated:=least(remaining,available);
  if allocated>0 then
   perform public.sahay_post(p_entity,md5(p_request::text||'/'||row.position)::uuid,
    jsonb_build_object('kind',case when header.kind='sale' then 'receipt' else 'payment' end,
     'source_id',row.id,'amount',allocated,'account',p_data->>'account'));
   remaining:=remaining-allocated;
  end if;
  exit when remaining=0;
 end loop;
 if remaining<>0 then raise exception 'Amount exceeds outstanding balance';end if;
 insert into sahay.bundle_actions values(p_entity,p_request,p_data);
end $$;
alter function public.sahay_accounting_snapshot(uuid) set schema sahay;
alter function sahay.sahay_accounting_snapshot(uuid) rename to accounting_snapshot_core;
revoke all on function sahay.accounting_snapshot_core(uuid) from public,anon,authenticated;
create function public.sahay_accounting_snapshot(p_entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 return sahay.accounting_snapshot_core(p_entity)||jsonb_build_object(
  'bundles',coalesce((select jsonb_agg(to_jsonb(b)-'payload' order by created_at desc) from sahay.document_bundles b where entity_id=p_entity),'[]'),
  'bundle_lines',coalesce((select jsonb_agg(to_jsonb(l) order by position) from sahay.bundle_lines l where entity_id=p_entity),'[]'));
end $$;
alter function public.sahay_backup(uuid) set schema sahay;
alter function sahay.sahay_backup(uuid) rename to backup_core;
revoke all on function sahay.backup_core(uuid) from public,anon,authenticated;
create function public.sahay_backup(p_entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 return sahay.backup_core(p_entity)||jsonb_build_object(
  'bundles',coalesce((select jsonb_agg(to_jsonb(b)) from sahay.document_bundles b where entity_id=p_entity),'[]'),
  'bundle_lines',coalesce((select jsonb_agg(to_jsonb(l)) from sahay.bundle_lines l where entity_id=p_entity),'[]'));
end $$;
revoke all on function public.sahay_post_bundle(uuid,uuid,jsonb),public.sahay_pay_bundle(uuid,uuid,jsonb),public.sahay_accounting_snapshot(uuid),public.sahay_backup(uuid) from public,anon;
grant execute on function public.sahay_post_bundle(uuid,uuid,jsonb),public.sahay_pay_bundle(uuid,uuid,jsonb),public.sahay_accounting_snapshot(uuid),public.sahay_backup(uuid) to authenticated;
create or replace function public.sahay_restore_backup(p_entity uuid,p_request uuid,p_backup jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 organisation uuid; restored uuid; existing sahay.restore_requests;
 mapping jsonb:='{}'; row jsonb; original uuid; key text; reference_key text;
begin
 perform sahay.require_editor(p_entity,true);
 select organisation_id into organisation from sahay.entities where id=p_entity;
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
 foreach key in array array['parties','items','postings','cash_plans','documents','bundles'] loop
  for row in select value from jsonb_array_elements(coalesce(p_backup->key,'[]')) loop
   original:=(row->>'id')::uuid;
   if original is null then raise exception 'Missing record ID';end if;
   mapping:=mapping||jsonb_build_object(original::text,gen_random_uuid());
  end loop;
 end loop;
 foreach key in array array['postings','journal','payment_dates','item_rules','documents'] loop
  for row in select value from jsonb_array_elements(coalesce(p_backup->key,'[]')) loop
   foreach reference_key in array array['party_id','item_id','posting_id','source_id','converted_document_id','converted_posting_id'] loop
    if row->>reference_key is not null and not (mapping ? (row->>reference_key)) then raise exception 'Backup contains a missing reference';end if;
   end loop;
  end loop;
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'parties') loop
  insert into sahay.parties(id,entity_id,name,kind,details) values((mapping->>(row->>'id'))::uuid,restored,row->>'name',row->>'kind',coalesce(row->'details','{}'));
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'items') loop
  insert into sahay.items(id,entity_id,name,units,value_paise,sale_price) values((mapping->>(row->>'id'))::uuid,restored,row->>'name',(row->>'units')::bigint,(row->>'value_paise')::bigint,(row->>'sale_price')::bigint);
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'postings') loop
  insert into sahay.postings(id,entity_id,request_id,payload,created_at,kind,party_id,item_id,units,amount,cost,voided)
  values((mapping->>(row->>'id'))::uuid,restored,gen_random_uuid(),
   case when row->>'kind'='reversal' then jsonb_build_object('reason',row#>>'{payload,reason}') else '{}' end,
   (row->>'created_at')::timestamptz,row->>'kind',
   (mapping->>(row->>'party_id'))::uuid,(mapping->>(row->>'item_id'))::uuid,(row->>'units')::bigint,(row->>'amount')::bigint,(row->>'cost')::bigint,coalesce((row->>'voided')::boolean,false));
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'postings') loop
  if row->>'source_id' is not null and not mapping ? (row->>'source_id') then raise exception 'Missing source document';end if;
  update sahay.postings set source_id=(mapping->>(row->>'source_id'))::uuid where id=(mapping->>(row->>'id'))::uuid and entity_id=restored;
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'journal') loop
  if row->>'account' not in ('cash','bank','receivable','payable','inventory','sales','cogs','expense','equity') then raise exception 'Invalid ledger account';end if;
  insert into sahay.journal values(restored,(mapping->>(row->>'posting_id'))::uuid,row->>'account',(row->>'debit_minus_credit')::bigint);
 end loop;
 if exists(select 1 from sahay.postings p left join sahay.journal j on j.posting_id=p.id
  where p.entity_id=restored group by p.id having count(j.posting_id)<2 or sum(j.debit_minus_credit)<>0) then raise exception 'Backup journal does not balance';end if;
 if (select coalesce(sum(value_paise),0) from sahay.items where entity_id=restored)
  <> (select coalesce(sum(debit_minus_credit),0) from sahay.journal where entity_id=restored and account='inventory') then raise exception 'Backup stock value does not reconcile';end if;
 if exists(select 1 from sahay.items i where i.entity_id=restored and i.units<>(
  select coalesce(sum(case when kind in ('purchase','sale_return') then units else -units end),0)
  from sahay.postings where entity_id=restored and item_id=i.id and not voided and kind<>'reversal')) then raise exception 'Backup stock quantities do not reconcile';end if;
 if exists(select 1 from sahay.postings p join sahay.postings src on src.id=p.source_id where p.entity_id=restored and p.kind<>'reversal' and
  (p.kind not in ('receipt','payment','sale_return','purchase_return')
   or src.kind<>case when p.kind in ('receipt','sale_return') then 'sale' else 'purchase' end or p.party_id is distinct from src.party_id)) then raise exception 'Invalid payment or return links';end if;
 if exists(select 1 from sahay.postings src join sahay.postings p on p.source_id=src.id where src.entity_id=restored and not p.voided and p.kind<>'reversal' group by src.id,src.amount having sum(p.amount)>src.amount) then raise exception 'Backup allocation exceeds document total';end if;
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
 perform public.sahay_preferences(restored,coalesce(p_backup->'settings','{}') - 'businessName');
 insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);
 return restored;
end $$;

notify pgrst,'reload schema';
commit;
