begin;
-- Header fields retain the first line for older clients and backups.
create table sahay.trade_lines (
 entity_id uuid not null, document_id uuid not null, position integer not null check(position between 1 and 100),
 item_id uuid not null, units bigint not null check(units between 1 and 1000000),
 unit_price bigint not null check(unit_price>0 and unit_price<=1000000000000),
 primary key(document_id,position), unique(entity_id,document_id,position),
 check(units::numeric*unit_price<=1000000000000),
 foreign key(entity_id,document_id) references sahay.trade_documents(entity_id,id),
 foreign key(entity_id,item_id) references sahay.items(entity_id,id)
);
create table sahay.trade_fulfilments (
 id uuid primary key, entity_id uuid not null, document_id uuid not null,
 target_document_id uuid, target_bundle_id uuid, payload jsonb not null,
 created_at timestamptz not null default now(), unique(entity_id,id), unique(target_document_id), unique(target_bundle_id),
 check(num_nonnulls(target_document_id,target_bundle_id)=1),
 foreign key(entity_id,document_id) references sahay.trade_documents(entity_id,id),
 foreign key(entity_id,target_document_id) references sahay.trade_documents(entity_id,id),
 foreign key(entity_id,target_bundle_id) references sahay.document_bundles(entity_id,id)
);
create table sahay.trade_allocations (
 entity_id uuid not null, fulfilment_id uuid not null, document_id uuid not null,
 position integer not null, units bigint not null check(units>0),
 primary key(fulfilment_id,position),
 foreign key(entity_id,fulfilment_id) references sahay.trade_fulfilments(entity_id,id),
 foreign key(entity_id,document_id,position) references sahay.trade_lines(entity_id,document_id,position)
);
alter table sahay.trade_lines enable row level security;
alter table sahay.trade_fulfilments enable row level security;
alter table sahay.trade_allocations enable row level security;
insert into sahay.trade_lines select entity_id,id,1,item_id,units,unit_price from sahay.trade_documents;

alter function public.sahay_save_document(uuid,jsonb) set schema sahay;
alter function sahay.sahay_save_document(uuid,jsonb) rename to save_document_core;
revoke all on function sahay.save_document_core(uuid,jsonb) from public,anon,authenticated;
create function public.sahay_save_document(p_entity uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare target uuid:=(p_data->>'id')::uuid; row jsonb; lines jsonb; idx integer:=0; amount numeric:=0; header jsonb;
begin
 perform sahay.require_editor(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 if exists(select 1 from sahay.trade_documents where id=target and entity_id<>p_entity) then
  raise exception 'Document access denied' using errcode='42501';end if;
 if exists(select 1 from sahay.trade_documents where entity_id=p_entity and id=target and source_id is not null) then
  raise exception 'Linked document cannot be edited';end if;
 if exists(select 1 from sahay.trade_fulfilments where entity_id=p_entity and document_id=target) then
  raise exception 'Converted document cannot be edited';end if;
 lines:=coalesce(p_data->'lines',jsonb_build_array(jsonb_build_object('item_id',p_data->>'item_id','units',p_data->'units','unit_price',p_data->'unit_price')));
 if jsonb_typeof(lines) is distinct from 'array' then raise exception 'Add document lines';end if;
 if jsonb_array_length(lines) not between 1 and 100 then raise exception 'Use 1 to 100 lines';end if;
 for row in select value from jsonb_array_elements(lines) loop
  if (row->>'units')::bigint is null or (row->>'units')::bigint not between 1 and 1000000
   or (row->>'unit_price')::bigint is null or (row->>'unit_price')::bigint<=0 then raise exception 'Invalid quantity or price';end if;
  if not exists(select 1 from sahay.items where entity_id=p_entity and id=(row->>'item_id')::uuid) then raise exception 'Select an item';end if;
  amount:=amount+(row->>'units')::numeric*(row->>'unit_price')::numeric;
  if amount>1000000000000 then raise exception 'Document total too large';end if;
 end loop;
 header:=p_data||jsonb_build_object('item_id',lines->0->>'item_id','units',lines->0->'units','unit_price',lines->0->'unit_price');
 perform sahay.save_document_core(p_entity,header);
 delete from sahay.trade_lines where entity_id=p_entity and document_id=target;
 for row in select value from jsonb_array_elements(lines) loop
  idx:=idx+1;
  insert into sahay.trade_lines values(p_entity,target,idx,(row->>'item_id')::uuid,(row->>'units')::bigint,(row->>'unit_price')::bigint);
 end loop;
 return target;
end $$;

create function public.sahay_fulfil_document(p_entity uuid,p_request uuid,p_document uuid,p_target text,p_lines jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare doc sahay.trade_documents; saved sahay.trade_fulfilments; row jsonb; source sahay.trade_lines;
 target uuid:=gen_random_uuid(); requested bigint; used bigint; count_lines integer;
 output_lines jsonb:='[]'; payload jsonb; result jsonb;
begin
 perform sahay.require_editor(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 payload:=jsonb_build_object('document',p_document,'target',p_target,'lines',p_lines);
 select * into saved from sahay.trade_fulfilments where id=p_request;
 if found then
  if saved.entity_id<>p_entity or saved.payload is distinct from payload then raise exception 'Conversion request already used';end if;
  return jsonb_build_object('route',p_target,'id',coalesce(saved.target_document_id,saved.target_bundle_id));
 end if;
 select * into doc from sahay.trade_documents where id=p_document and entity_id=p_entity;
 if not found then raise exception 'Document unavailable';end if;
 if doc.converted_document_id is not null or doc.converted_posting_id is not null then raise exception 'This document was already converted';end if;
 if p_target is null or not (doc.kind='estimate' and p_target='sale-order'
  or doc.kind='sale-order' and p_target in ('invoice','challan')
  or doc.kind in ('proforma','challan') and p_target='invoice'
  or doc.kind='purchase-order' and p_target='bill') then raise exception 'Invalid conversion destination';end if;
 if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Choose quantities to convert';end if;
 if jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Choose 1 to 100 lines';end if;
 if (select count(distinct (value->>'position')::integer) from jsonb_array_elements(p_lines))<>jsonb_array_length(p_lines) then raise exception 'Duplicate or missing line';end if;
 for row in select value from jsonb_array_elements(p_lines) loop
  select * into source from sahay.trade_lines where entity_id=p_entity and document_id=p_document and position=(row->>'position')::integer;
  if not found then raise exception 'Select a source line';end if;
  requested:=(row->>'units')::bigint;
  select coalesce(sum(units),0) into used from sahay.trade_allocations where entity_id=p_entity and document_id=p_document and position=source.position;
  if requested is null or requested<=0 or requested>source.units-used then raise exception 'Quantity exceeds remaining units';end if;
  if doc.kind='estimate' and requested<>source.units then raise exception 'Convert the complete quotation to an order';end if;
  output_lines:=output_lines||jsonb_build_array(jsonb_build_object('item_id',source.item_id,'units',requested,'unit_price',source.unit_price));
 end loop;
 if doc.kind='estimate' and jsonb_array_length(p_lines)<>(select count(*) from sahay.trade_lines where entity_id=p_entity and document_id=p_document) then raise exception 'Convert the complete quotation to an order';end if;
 if p_target in ('sale-order','challan') then
  perform public.sahay_save_document(p_entity,jsonb_build_object('id',target,'version',0,'kind',p_target,'party_id',doc.party_id,
   'date',doc.document_date,'due',doc.due_date,'notes',doc.notes,'lines',output_lines));
  update sahay.trade_documents set source_id=p_document where id=target and entity_id=p_entity;
 else
  select jsonb_agg(jsonb_build_object('item_id',value->>'item_id','units',value->'units','price',value->'unit_price') order by ord)
   into output_lines from jsonb_array_elements(output_lines) with ordinality as entries(value,ord);
  perform public.sahay_post_bundle(p_entity,target,jsonb_build_object('kind',case when p_target='bill' then 'purchase' else 'sale' end,
   'party_id',doc.party_id,'due_date',doc.due_date,'lines',output_lines));
 end if;
 insert into sahay.trade_fulfilments(id,entity_id,document_id,target_document_id,target_bundle_id,payload)
 values(p_request,p_entity,p_document,case when p_target in ('sale-order','challan') then target end,
  case when p_target in ('invoice','bill') then target end,payload);
 for row in select value from jsonb_array_elements(p_lines) loop
  insert into sahay.trade_allocations values(p_entity,p_request,p_document,(row->>'position')::integer,(row->>'units')::bigint);
 end loop;
 return jsonb_build_object('route',p_target,'id',target);
end $$;

-- Older single-item conversions still work, but cannot bypass a quantity conversion.
alter function public.sahay_convert_document(uuid,uuid) set schema sahay;
alter function sahay.sahay_convert_document(uuid,uuid) rename to convert_document_core;
revoke all on function sahay.convert_document_core(uuid,uuid) from public,anon,authenticated;
create function public.sahay_convert_document(p_entity uuid,p_document uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform sahay.require_editor(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 if (select count(*) from sahay.trade_lines where entity_id=p_entity and document_id=p_document)>1
  or exists(select 1 from sahay.trade_documents where entity_id=p_entity and id=p_document and payload ? 'lines')
  or exists(select 1 from sahay.trade_fulfilments where entity_id=p_entity and document_id=p_document) then
  raise exception 'Open the document and choose quantities to convert';end if;
 result:=sahay.convert_document_core(p_entity,p_document);
 insert into sahay.trade_lines select entity_id,id,1,item_id,units,unit_price from sahay.trade_documents
  where entity_id=p_entity and id=(result->>'id')::uuid on conflict do nothing;
 return result;
end $$;

create or replace function public.sahay_document_snapshot(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 return public.sahay_accounting_snapshot(p_entity)||jsonb_build_object(
 'documents',coalesce((select jsonb_agg(to_jsonb(d)-'payload' order by created_at desc) from sahay.trade_documents d where entity_id=p_entity),'[]'),
 'trade_lines',coalesce((select jsonb_agg(to_jsonb(l) order by position) from sahay.trade_lines l where entity_id=p_entity),'[]'),
 'fulfilments',coalesce((select jsonb_agg(to_jsonb(f)-'payload' order by created_at) from sahay.trade_fulfilments f where entity_id=p_entity),'[]'),
 'allocations',coalesce((select jsonb_agg(to_jsonb(a)) from sahay.trade_allocations a where entity_id=p_entity),'[]'));
end $$;

alter function public.sahay_backup(uuid) set schema sahay;
alter function sahay.sahay_backup(uuid) rename to backup_before_trade;
revoke all on function sahay.backup_before_trade(uuid) from public,anon,authenticated;
create function public.sahay_backup(p_entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 return sahay.backup_before_trade(p_entity)||jsonb_build_object(
 'trade_lines',coalesce((select jsonb_agg(to_jsonb(l)) from sahay.trade_lines l where entity_id=p_entity),'[]'),
 'fulfilments',coalesce((select jsonb_agg(to_jsonb(f)) from sahay.trade_fulfilments f where entity_id=p_entity),'[]'),
 'allocations',coalesce((select jsonb_agg(to_jsonb(a)) from sahay.trade_allocations a where entity_id=p_entity),'[]'));
end $$;
revoke all on function public.sahay_save_document(uuid,jsonb),public.sahay_convert_document(uuid,uuid),public.sahay_fulfil_document(uuid,uuid,uuid,text,jsonb),public.sahay_backup(uuid) from public,anon;
grant execute on function public.sahay_save_document(uuid,jsonb),public.sahay_convert_document(uuid,uuid),public.sahay_fulfil_document(uuid,uuid,uuid,text,jsonb),public.sahay_backup(uuid) to authenticated;
-- Posted document details link back to the order or challan that created them.
alter function public.sahay_accounting_snapshot(uuid) set schema sahay;
alter function sahay.sahay_accounting_snapshot(uuid) rename to accounting_before_trade;
revoke all on function sahay.accounting_before_trade(uuid) from public,anon,authenticated;
create function public.sahay_accounting_snapshot(p_entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 return sahay.accounting_before_trade(p_entity)||jsonb_build_object('trade_origins',coalesce((
  select jsonb_agg(jsonb_build_object('bundle_id',f.target_bundle_id,'document_id',d.id,'kind',d.kind))
  from sahay.trade_fulfilments f join sahay.trade_documents d on d.id=f.document_id
  where f.entity_id=p_entity and f.target_bundle_id is not null),'[]'));
end $$;
revoke all on function public.sahay_accounting_snapshot(uuid) from public,anon;
grant execute on function public.sahay_accounting_snapshot(uuid) to authenticated;
-- Restore all document lines and their links in the same checked transaction.
create function sahay.validate_trade_links(p_entity uuid) returns void
language plpgsql set search_path='' as $$
declare f record; source sahay.trade_documents; destination sahay.trade_documents; bundle sahay.document_bundles; expected jsonb; actual jsonb;
begin
 if exists(select 1 from sahay.trade_allocations a join sahay.trade_lines l on l.document_id=a.document_id and l.position=a.position
  where a.entity_id=p_entity group by l.document_id,l.position,l.units having sum(a.units)>l.units)
  or exists(select 1 from sahay.trade_allocations a join sahay.trade_fulfilments linked on linked.id=a.fulfilment_id
   where a.entity_id=p_entity and a.document_id<>linked.document_id) then raise exception 'Invalid fulfilled quantities';end if;
 for f in select * from sahay.trade_fulfilments where entity_id=p_entity loop
  select * into source from sahay.trade_documents where id=f.document_id;
  if source.converted_document_id is not null or source.converted_posting_id is not null then raise exception 'Duplicate conversion history';end if;
  select jsonb_agg(to_jsonb(v) order by v.item_id,v.unit_price) into expected from
   (select l.item_id,l.unit_price,sum(a.units) units from sahay.trade_allocations a join sahay.trade_lines l
    on l.document_id=a.document_id and l.position=a.position where a.fulfilment_id=f.id group by l.item_id,l.unit_price) v;
  if expected is null then raise exception 'Missing conversion quantities';end if;
  if f.target_document_id is not null then
   select * into destination from sahay.trade_documents where id=f.target_document_id;
   if destination.source_id is distinct from source.id or destination.party_id<>source.party_id
    or not(source.kind='estimate' and destination.kind='sale-order' or source.kind='sale-order' and destination.kind='challan') then raise exception 'Invalid converted document link';end if;
   select jsonb_agg(to_jsonb(v) order by v.item_id,v.unit_price) into actual from
    (select item_id,unit_price,sum(units) units from sahay.trade_lines where document_id=f.target_document_id group by item_id,unit_price) v;
  else
   select * into bundle from sahay.document_bundles where id=f.target_bundle_id;
   if bundle.party_id<>source.party_id or not (source.kind='purchase-order' and bundle.kind='purchase'
     or source.kind in ('sale-order','proforma','challan') and bundle.kind='sale') then raise exception 'Invalid converted invoice link';end if;
   if exists(select 1 from sahay.bundle_lines l join sahay.postings p on p.id=l.posting_id where l.bundle_id=f.target_bundle_id and p.amount%p.units<>0) then raise exception 'Invalid converted price';end if;
   select jsonb_agg(to_jsonb(v) order by v.item_id,v.unit_price) into actual from
    (select p.item_id,p.amount/p.units unit_price,sum(p.units) units from sahay.bundle_lines l join sahay.postings p on p.id=l.posting_id
     where l.bundle_id=f.target_bundle_id group by p.item_id,p.amount/p.units) v;
  end if;
  if expected is distinct from actual then raise exception 'Converted lines do not match source quantities and prices';end if;
 end loop;
end $$;
revoke all on function sahay.validate_trade_links(uuid) from public,anon,authenticated;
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
 foreach key in array array['parties','items','postings','cash_plans','documents','bundles','fulfilments'] loop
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
 perform public.sahay_preferences(restored,coalesce(p_backup->'settings','{}') - 'businessName');
 insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);
 return restored;
end $$;


notify pgrst,'reload schema';
commit;
