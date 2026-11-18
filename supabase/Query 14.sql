begin;
alter table sahay.postings add column refund_amount bigint not null default 0,
 add column refund_account text, add column return_note text not null default '';
alter table sahay.postings add constraint posting_refund_valid check(
 refund_amount between 0 and amount and length(return_note)<=300 and
 (refund_amount=0 and refund_account is null or refund_amount>0 and kind in ('sale_return','purchase_return') and refund_account is not null and refund_account in ('cash','bank')));

create table sahay.return_documents (
 id uuid primary key, entity_id uuid not null references sahay.entities,
 kind text not null check(kind in ('sale_return','purchase_return')), party_id uuid not null,
 source_bundle_id uuid, source_posting_id uuid, payload jsonb not null,
 created_at timestamptz not null default now(),unique(entity_id,id),
 check(num_nonnulls(source_bundle_id,source_posting_id)=1),
 foreign key(entity_id,party_id) references sahay.parties(entity_id,id),
 foreign key(entity_id,source_bundle_id) references sahay.document_bundles(entity_id,id),
 foreign key(entity_id,source_posting_id) references sahay.postings(entity_id,id)
);
create table sahay.return_lines (
 entity_id uuid not null, document_id uuid not null, posting_id uuid not null unique,
 position integer not null check(position between 1 and 100),primary key(document_id,position),
 foreign key(entity_id,document_id) references sahay.return_documents(entity_id,id),
 foreign key(entity_id,posting_id) references sahay.postings(entity_id,id)
);
alter table sahay.return_documents enable row level security;
alter table sahay.return_lines enable row level security;

-- Allocations consume only the part of a return credited against dues.
do $upgrade$
declare fn regprocedure; definition text;
begin
 foreach fn in array array['sahay.post_core(uuid,uuid,jsonb)'::regprocedure,'public.sahay_pay_bundle(uuid,uuid,jsonb)'::regprocedure,
  'public.sahay_save_document_dates(uuid,uuid,date,text,date)'::regprocedure] loop
  definition:=pg_get_functiondef(fn);
  definition:=replace(definition,'sum(amount)','sum(amount-refund_amount)');
  definition:=replace(definition,'sum(a.amount)','sum(a.amount-a.refund_amount)');
  execute definition;
 end loop;
end $upgrade$;

create function public.sahay_post_return(p_entity uuid,p_request uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare original sahay.postings; saved sahay.postings; stock sahay.items; result uuid;
 k text:=p_data->>'kind'; q bigint:=(p_data->>'units')::bigint; acct text:=p_data->>'refund_account';
 returned bigint; returned_cost bigint; outstanding bigint; value bigint; cost bigint; credit bigint; refund bigint;
begin
 perform sahay.require_editor(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select * into saved from sahay.postings where entity_id=p_entity and request_id=p_request;
 if found then
  if saved.payload is distinct from p_data then raise exception 'Request already used for different data';end if;
  return saved.id;
 end if;
 if k is null or k not in ('sale_return','purchase_return') then raise exception 'Choose a return type';end if;
 select * into original from sahay.postings where entity_id=p_entity and id=(p_data->>'source_id')::uuid and not voided;
 if not found or original.kind<>(case when k='sale_return' then 'sale' else 'purchase' end) then raise exception 'Select a matching original invoice or bill';end if;
 select coalesce(sum(units) filter(where kind in ('sale_return','purchase_return')),0),
  coalesce(sum(sahay.postings.cost) filter(where kind in ('sale_return','purchase_return')),0),original.amount-coalesce(sum(amount-refund_amount),0)
 into returned,returned_cost,outstanding from sahay.postings where entity_id=p_entity and source_id=original.id and not voided and kind<>'reversal';
 if q is null or q<=0 or q>original.units-returned then raise exception 'Quantity exceeds remaining returnable units';end if;
 value:=round(original.amount::numeric*(returned+q)/original.units)::bigint-round(original.amount::numeric*returned/original.units)::bigint;
 cost:=round(original.cost::numeric*(returned+q)/original.units)::bigint-returned_cost;
 if value<=0 then raise exception 'Choose a quantity with a return value of at least one paisa';end if;
 if p_data ? 'amount' and (p_data->>'amount')::bigint is distinct from value then raise exception 'Return amount must use the original price';end if;
 credit:=least(value,greatest(outstanding,0));refund:=value-credit;
 if refund>0 and (acct is null or acct not in ('cash','bank')) then raise exception 'Choose Cash or Bank for the refund';end if;
 if length(coalesce(p_data->>'note',''))>300 then raise exception 'Use a return note of up to 300 characters';end if;
 select * into stock from sahay.items where id=original.item_id and entity_id=p_entity;
 if k='purchase_return' then
  if q>stock.units then raise exception 'Insufficient stock for purchase return';end if;
  if cost<>round(stock.value_paise::numeric*q/nullif(stock.units,0))::bigint then raise exception 'Purchase return requires original cost to match current carrying cost';end if;
 end if;
 if k='sale_return' and refund>0 and refund>(select coalesce(sum(debit_minus_credit),0) from sahay.journal where entity_id=p_entity and account=acct) then raise exception 'Insufficient funds for refund';end if;
 update sahay.items set units=units+case when k='sale_return' then q else -q end,
  value_paise=value_paise+case when k='sale_return' then cost else -cost end where id=original.item_id and entity_id=p_entity;
 insert into sahay.postings(entity_id,request_id,payload,kind,party_id,item_id,source_id,units,amount,cost,refund_amount,refund_account,return_note)
 values(p_entity,p_request,p_data,k,original.party_id,original.item_id,original.id,q,value,cost,refund,case when refund>0 then acct end,coalesce(p_data->>'note','')) returning id into result;
 if k='sale_return' then
  insert into sahay.journal values(p_entity,result,'sales',value);
  if credit>0 then insert into sahay.journal values(p_entity,result,'receivable',-credit);end if;
  if refund>0 then insert into sahay.journal values(p_entity,result,acct,-refund);end if;
  if cost>0 then insert into sahay.journal values(p_entity,result,'cogs',-cost),(p_entity,result,'inventory',cost);end if;
 else
  insert into sahay.journal values(p_entity,result,'inventory',-value);
  if credit>0 then insert into sahay.journal values(p_entity,result,'payable',credit);end if;
  if refund>0 then insert into sahay.journal values(p_entity,result,acct,refund);end if;
 end if;
 return result;
end $$;

create function public.sahay_post_returns(p_entity uuid,p_request uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare saved sahay.return_documents; header sahay.document_bundles; source sahay.postings;
 row jsonb; idx integer:=0; posted uuid; bundled boolean; source_kind text;
begin
 perform sahay.require_editor(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select * into saved from sahay.return_documents where id=p_request;
 if found then
  if saved.entity_id<>p_entity or saved.payload is distinct from p_data then raise exception 'Return request already used';end if;
  return saved.id;
 end if;
 if p_data->>'kind' is null or p_data->>'kind' not in ('sale_return','purchase_return') then raise exception 'Choose a return type';end if;
 source_kind:=case when p_data->>'kind'='sale_return' then 'sale' else 'purchase' end;
 select * into header from sahay.document_bundles where entity_id=p_entity and id=(p_data->>'source_id')::uuid and kind=source_kind;
 bundled:=found;
 if not bundled then
  select * into source from sahay.postings where entity_id=p_entity and id=(p_data->>'source_id')::uuid and kind=source_kind and not voided;
  if not found then raise exception 'Select an original invoice or bill';end if;
 end if;
 if jsonb_typeof(p_data->'lines') is distinct from 'array' then raise exception 'Choose return quantities';end if;
 if jsonb_array_length(p_data->'lines') not between 1 and 100 then raise exception 'Choose 1 to 100 return lines';end if;
 if (select count(distinct value->>'source_id') from jsonb_array_elements(p_data->'lines'))<>jsonb_array_length(p_data->'lines') then raise exception 'Duplicate or missing source line';end if;
 insert into sahay.return_documents(id,entity_id,kind,party_id,source_bundle_id,source_posting_id,payload)
 values(p_request,p_entity,p_data->>'kind',case when bundled then header.party_id else source.party_id end,
  case when bundled then header.id end,case when not bundled then source.id end,p_data);
 for row in select value from jsonb_array_elements(p_data->'lines') loop
  if bundled then
   if not exists(select 1 from sahay.bundle_lines where entity_id=p_entity and bundle_id=header.id and posting_id=(row->>'source_id')::uuid) then raise exception 'Return line is outside the selected document';end if;
  elsif (row->>'source_id')::uuid is distinct from source.id then raise exception 'Return line is outside the selected document';end if;
  idx:=idx+1;
  posted:=public.sahay_post_return(p_entity,md5(p_request::text||'/'||idx)::uuid,jsonb_build_object('kind',p_data->>'kind','source_id',row->>'source_id',
   'units',row->'units','refund_account',p_data->>'refund_account','note',coalesce(p_data->>'note','')));
  insert into sahay.return_lines values(p_entity,p_request,posted,idx);
 end loop;
 return p_request;
end $$;

alter function public.sahay_accounting_snapshot(uuid) set schema sahay;
alter function sahay.sahay_accounting_snapshot(uuid) rename to accounting_before_refunds;
revoke all on function sahay.accounting_before_refunds(uuid) from public,anon,authenticated;
create function public.sahay_accounting_snapshot(p_entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 return sahay.accounting_before_refunds(p_entity)||jsonb_build_object('refund_returns',true,
  'return_documents',coalesce((select jsonb_agg(to_jsonb(d)-'payload' order by created_at desc) from sahay.return_documents d where entity_id=p_entity),'[]'),
  'return_lines',coalesce((select jsonb_agg(to_jsonb(l) order by position) from sahay.return_lines l where entity_id=p_entity),'[]'));
end $$;
alter function public.sahay_backup(uuid) set schema sahay;
alter function sahay.sahay_backup(uuid) rename to backup_before_refunds;
revoke all on function sahay.backup_before_refunds(uuid) from public,anon,authenticated;
create function public.sahay_backup(p_entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 return sahay.backup_before_refunds(p_entity)||jsonb_build_object(
  'return_documents',coalesce((select jsonb_agg(to_jsonb(d)) from sahay.return_documents d where entity_id=p_entity),'[]'),
  'return_lines',coalesce((select jsonb_agg(to_jsonb(l)) from sahay.return_lines l where entity_id=p_entity),'[]'));
end $$;
revoke all on function public.sahay_post_return(uuid,uuid,jsonb),public.sahay_post_returns(uuid,uuid,jsonb),public.sahay_accounting_snapshot(uuid),public.sahay_backup(uuid) from public,anon;
grant execute on function public.sahay_post_return(uuid,uuid,jsonb),public.sahay_post_returns(uuid,uuid,jsonb),public.sahay_accounting_snapshot(uuid),public.sahay_backup(uuid) to authenticated;
create function sahay.validate_returns(p_entity uuid) returns void
language plpgsql set search_path='' as $$
declare original record; r record; paid bigint; returned bigint; refunded bigint; quantity bigint; total_cost bigint;
 actual jsonb; expected jsonb;
begin
 for original in select * from sahay.postings where entity_id=p_entity and kind in ('sale','purchase') loop
  select coalesce(sum(amount) filter(where kind in ('receipt','payment')),0),
   coalesce(sum(amount) filter(where kind in ('sale_return','purchase_return')),0),coalesce(sum(refund_amount),0),
   coalesce(sum(units) filter(where kind in ('sale_return','purchase_return')),0),coalesce(sum(sahay.postings.cost) filter(where kind in ('sale_return','purchase_return')),0)
  into paid,returned,refunded,quantity,total_cost from sahay.postings where entity_id=p_entity and source_id=original.id and not voided and kind<>'reversal';
  if paid+returned-refunded>original.amount or refunded>paid then raise exception 'Reverse refunded returns before reversing their source payments';end if;
  if quantity>original.units or returned<>round(original.amount::numeric*quantity/nullif(original.units,0))::bigint
   or total_cost<>round(original.cost::numeric*quantity/nullif(original.units,0))::bigint then raise exception 'Return totals differ from original quantities. Reverse later returns first';end if;
 end loop;
 for r in select p.* from sahay.postings p where p.entity_id=p_entity and p.kind in ('sale_return','purchase_return') loop
  if not exists(select 1 from sahay.postings src where src.entity_id=p_entity and src.id=r.source_id and src.item_id=r.item_id and src.party_id=r.party_id
   and src.kind=case when r.kind='sale_return' then 'sale' else 'purchase' end) then raise exception 'Invalid return source';end if;
  select jsonb_object_agg(account,debit_minus_credit) into actual from sahay.journal where posting_id=r.id and debit_minus_credit<>0;
  if r.kind='sale_return' then
   select jsonb_object_agg(account,value) into expected from (values('sales',r.amount),('receivable',-(r.amount-r.refund_amount)),
    (r.refund_account,-r.refund_amount),('cogs',-r.cost),('inventory',r.cost)) as entries(account,value) where value<>0;
  else
   select jsonb_object_agg(account,value) into expected from (values('payable',r.amount-r.refund_amount),(r.refund_account,r.refund_amount),('inventory',-r.amount)) as entries(account,value) where value<>0;
  end if;
  if actual is distinct from expected then raise exception 'Return refund metadata does not match the journal';end if;
 end loop;
end $$;
revoke all on function sahay.validate_returns(uuid) from public,anon,authenticated;

alter function public.sahay_void_posting(uuid,uuid,text) set schema sahay;
alter function sahay.sahay_void_posting(uuid,uuid,text) rename to void_before_refunds;
revoke all on function sahay.void_before_refunds(uuid,uuid,text) from public,anon,authenticated;
create function public.sahay_void_posting(p_entity uuid,p_posting uuid,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 perform sahay.require_editor(p_entity);
 result:=sahay.void_before_refunds(p_entity,p_posting,p_reason);
 perform sahay.validate_returns(p_entity);
 return result;
end $$;
revoke all on function public.sahay_void_posting(uuid,uuid,text) from public,anon;
grant execute on function public.sahay_void_posting(uuid,uuid,text) to authenticated;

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
 foreach key in array array['parties','items','postings','cash_plans','documents','bundles','fulfilments','return_documents'] loop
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
  insert into sahay.postings(id,entity_id,request_id,payload,created_at,kind,party_id,item_id,units,amount,cost,voided,refund_amount,refund_account,return_note)
  values((mapping->>(row->>'id'))::uuid,restored,gen_random_uuid(),
   case when row->>'kind'='reversal' then jsonb_build_object('reason',row#>>'{payload,reason}') else '{}' end,
   (row->>'created_at')::timestamptz,row->>'kind',
   (mapping->>(row->>'party_id'))::uuid,(mapping->>(row->>'item_id'))::uuid,(row->>'units')::bigint,(row->>'amount')::bigint,(row->>'cost')::bigint,coalesce((row->>'voided')::boolean,false),coalesce((row->>'refund_amount')::bigint,0),row->>'refund_account',coalesce(row->>'return_note',''));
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
 perform public.sahay_preferences(restored,coalesce(p_backup->'settings','{}') - 'businessName');
 insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);
 return restored;
end $$;



notify pgrst,'reload schema';
commit;
