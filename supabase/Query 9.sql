begin;
alter table sahay.postings add column voided boolean not null default false;
alter table sahay.postings drop constraint postings_kind_check;
alter table sahay.postings add constraint postings_kind_check check(kind in
 ('purchase','sale','receipt','payment','sale_return','purchase_return','expense','transfer','opening','reversal'));

alter function public.sahay_post(uuid,uuid,jsonb) set schema sahay;
alter function sahay.sahay_post(uuid,uuid,jsonb) rename to post_core;
revoke all on function sahay.post_core(uuid,uuid,jsonb) from public,anon,authenticated;
create or replace function sahay.post_core(p_entity uuid,p_request uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 k text:=p_data->>'kind'; a bigint:=(p_data->>'amount')::bigint;
 q bigint:=coalesce((p_data->>'units')::bigint,0);
 party uuid:=(p_data->>'party_id')::uuid; item uuid:=(p_data->>'item_id')::uuid;
 src uuid:=(p_data->>'source_id')::uuid; acct text:=p_data->>'account';
 old sahay.postings; original sahay.postings; stock sahay.items;
 c bigint:=0; remaining bigint; returned bigint; returned_cost bigint; result uuid;
 debit text; credit text; delta bigint:=0;
begin
 perform sahay.require_member(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select * into old from sahay.postings where entity_id=p_entity and request_id=p_request;
 if found then
  if old.payload is distinct from p_data then raise exception 'Request already used for different data'; end if;
  return old.id;
 end if;
 if a is null or a<=0 or a>1000000000000 or q<0 or q>1000000 then raise exception 'Invalid amount or quantity'; end if;
 if k in ('receipt','payment','sale_return','purchase_return') then
  select * into original from sahay.postings where entity_id=p_entity and id=src;
  if not found or original.kind<>(case when k in ('receipt','sale_return') then 'sale' else 'purchase' end) then
   raise exception 'Select a matching source document';
  end if;
  select original.amount-coalesce(sum(amount),0),
   coalesce(sum(units) filter(where kind in ('sale_return','purchase_return')),0),
   coalesce(sum(cost) filter(where kind in ('sale_return','purchase_return')),0)
  into remaining,returned,returned_cost from sahay.postings where entity_id=p_entity and source_id=src and not voided and kind<>'reversal';
  if a>remaining then raise exception 'Amount exceeds outstanding balance'; end if;
  party:=original.party_id;
  if k in ('sale_return','purchase_return') then
   if q<=0 or q>original.units-returned then raise exception 'Quantity exceeds returnable stock'; end if;
   item:=original.item_id;
   c:=round(original.cost::numeric*(returned+q)/original.units)::bigint-returned_cost;
   if a<>round(original.amount::numeric*(returned+q)/original.units)::bigint-
    round(original.amount::numeric*returned/original.units)::bigint then raise exception 'Use the prorated original document amount'; end if;
  else item:=null; q:=0;
  end if;
 else src:=null;
 end if;
 if k in ('purchase','sale') then
  if q<=0 or not exists(select 1 from sahay.parties p where p.entity_id=p_entity and p.id=party
       and p.kind=case when k='sale' then 'customer' else 'supplier' end) then
   raise exception 'Select a matching party and positive quantity';
  end if;
 end if;
 if k in ('purchase','sale','sale_return','purchase_return') then
  select * into stock from sahay.items where entity_id=p_entity and id=item;
  if not found then raise exception 'Select an item'; end if;
  delta:=case when k in ('purchase','sale_return') then q else -q end;
  if stock.units+delta<0 then raise exception 'Insufficient stock'; end if;
  if k='purchase' then c:=a;
  elsif k='sale' then c:=round(stock.value_paise::numeric*q/stock.units)::bigint;
  elsif k='purchase_return' and c<>round(stock.value_paise::numeric*q/stock.units)::bigint then
   raise exception 'Purchase return requires original cost to match current carrying cost';
  end if;
  update sahay.items set units=units+delta,value_paise=value_paise+case when delta>0 then c else -c end
   where entity_id=p_entity and id=item;
 elsif k in ('expense','opening','transfer') then party:=null; item:=null; q:=0;
 end if;
 if k in ('receipt','payment','expense','opening','transfer') and (acct is null or acct not in ('cash','bank')) then
  raise exception 'Choose Cash or Bank';
 end if;
 case k
  when 'purchase' then debit:='inventory'; credit:='payable';
  when 'sale' then debit:='receivable'; credit:='sales';
  when 'receipt' then debit:=acct; credit:='receivable';
  when 'payment' then debit:='payable'; credit:=acct;
  when 'sale_return' then debit:='sales'; credit:='receivable';
  when 'purchase_return' then debit:='payable'; credit:='inventory';
  when 'expense' then debit:='expense'; credit:=acct;
  when 'opening' then debit:=acct; credit:='equity';
  when 'transfer' then debit:=case when acct='cash' then 'bank' else 'cash' end; credit:=acct;
  else raise exception 'Unknown transaction type';
 end case;
 if credit in ('cash','bank') and a>(select coalesce(sum(debit_minus_credit),0) from sahay.journal where entity_id=p_entity and account=credit) then
  raise exception 'Insufficient funds';
 end if;
 insert into sahay.postings(entity_id,request_id,payload,kind,party_id,item_id,source_id,units,amount,cost)
 values(p_entity,p_request,p_data,k,party,item,src,q,a,c) returning id into result;
 insert into sahay.journal values(p_entity,result,debit,a),(p_entity,result,credit,-a);
 if k in ('sale','sale_return') and c>0 then
  insert into sahay.journal values(p_entity,result,'cogs',case when k='sale' then c else -c end),
   (p_entity,result,'inventory',case when k='sale' then -c else c end);
 end if;
 return result;
end $$;


create function public.sahay_post(p_entity uuid,p_request uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 if not exists(select 1 from sahay.postings where entity_id=p_entity and request_id=p_request)
 and exists(select 1 from sahay.postings where entity_id=p_entity and id=nullif(p_data->>'source_id','')::uuid and voided) then
  raise exception 'The source document has been reversed';
 end if;
 return sahay.post_core(p_entity,p_request,p_data);
end $$;
revoke all on function public.sahay_post(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sahay_post(uuid,uuid,jsonb) to authenticated;

create function public.sahay_void_posting(p_entity uuid,p_posting uuid,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare original sahay.postings; result uuid; stock sahay.items; delta bigint;
begin
 perform sahay.require_member(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select * into original from sahay.postings where entity_id=p_entity and id=p_posting;
 if not found or original.kind='reversal' then raise exception 'Select a posted transaction';end if;
 if original.voided then return (select id from sahay.postings where entity_id=p_entity and source_id=p_posting and kind='reversal');end if;
 if char_length(btrim(coalesce(p_reason,''))) not between 3 and 300 then raise exception 'Enter a correction reason of 3–300 characters';end if;
 if exists(select 1 from sahay.postings where entity_id=p_entity and source_id=p_posting and not voided and kind<>'reversal') then
  raise exception 'Reverse linked payments and returns first';
 end if;
 if original.item_id is not null then
  select * into stock from sahay.items where entity_id=p_entity and id=original.item_id;
  delta:=case when original.kind in ('purchase','sale_return') then -original.units else original.units end;
  if stock.units+delta<0 then raise exception 'Reversal would make stock negative';end if;
  if original.kind in ('purchase','sale_return') and original.cost<>round(stock.value_paise::numeric*original.units/nullif(stock.units,0))::bigint then
   raise exception 'Current carrying cost differs. Reverse later stock activity first';
  end if;
  update sahay.items set units=units+delta,value_paise=value_paise+case when delta>0 then original.cost else -original.cost end
   where entity_id=p_entity and id=original.item_id;
 end if;
 insert into sahay.postings(entity_id,request_id,payload,kind,source_id,amount,cost)
  values(p_entity,gen_random_uuid(),jsonb_build_object('reason',btrim(p_reason),'original',p_posting),'reversal',p_posting,original.amount,0)
  returning id into result;
 insert into sahay.journal(entity_id,posting_id,account,debit_minus_credit)
  select p_entity,result,account,-debit_minus_credit from sahay.journal where entity_id=p_entity and posting_id=p_posting;
 if exists(select 1 from sahay.journal where entity_id=p_entity and account in ('cash','bank') group by account having sum(debit_minus_credit)<0) then
  raise exception 'Reversal would make a money account negative';
 end if;
 update sahay.postings set voided=true where id=p_posting and entity_id=p_entity;
 return result;
end $$;
revoke all on function public.sahay_void_posting(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.sahay_void_posting(uuid,uuid,text) to authenticated;

create or replace function public.sahay_accounting_snapshot(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 return jsonb_build_object(
 'parties',coalesce((select jsonb_agg(to_jsonb(p) order by name) from sahay.parties p where entity_id=p_entity),'[]'),
 'items',coalesce((select jsonb_agg(to_jsonb(i) order by name) from sahay.items i where entity_id=p_entity),'[]'),
 'postings',coalesce((select jsonb_agg(to_jsonb(p)-'payload'-'request_id' order by created_at desc) from sahay.postings p where entity_id=p_entity and not voided and kind<>'reversal'),'[]'),
 'ledger_postings',coalesce((select jsonb_agg(to_jsonb(p)-'payload'-'request_id' order by created_at desc) from sahay.postings p where entity_id=p_entity),'[]'),
 'balances',coalesce((select jsonb_object_agg(account,total) from
  (select account,sum(debit_minus_credit) total from sahay.journal where entity_id=p_entity group by account) totals),'{}'));
end $$;

alter table sahay.items add column sale_price bigint check(sale_price>=0);
alter table sahay.parties add column details jsonb not null default '{}';
create table sahay.entity_preferences (
 entity_id uuid primary key references sahay.entities,
 settings jsonb not null default '{}'
);
alter table sahay.entity_preferences enable row level security;
create table sahay.import_batches (
 entity_id uuid not null references sahay.entities, request_id uuid not null,
 payload jsonb not null, primary key(entity_id,request_id)
);
alter table sahay.import_batches enable row level security;

create function public.sahay_preferences(p_entity uuid,p_settings jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 if p_settings is not null then
  if jsonb_typeof(p_settings)<>'object' or octet_length(p_settings::text)>20000 then raise exception 'Invalid settings';end if;
  if p_settings ? 'businessName' then
   update sahay.entities set name=btrim(p_settings->>'businessName') where id=p_entity;
  end if;
  insert into sahay.entity_preferences values(p_entity,p_settings) on conflict(entity_id) do update set settings=excluded.settings;
 end if;
 return coalesce((select settings from sahay.entity_preferences where entity_id=p_entity),'{}');
end $$;

create function public.sahay_bulk_prices(p_entity uuid,p_percent numeric) returns integer
language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
 perform sahay.require_member(p_entity);
 if p_percent is null or p_percent not between -100 and 1000 then raise exception 'Enter a percentage between -100 and 1000';end if;
 update sahay.items set sale_price=round(sale_price*(1+p_percent/100))
  where entity_id=p_entity and sale_price is not null;
 get diagnostics changed=row_count;
 return changed;
end $$;

create function public.sahay_import_masters(p_entity uuid,p_request uuid,p_rows jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare row jsonb; saved jsonb; result integer:=0; kind text; master uuid;
begin
 perform sahay.require_member(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select payload into saved from sahay.import_batches where entity_id=p_entity and request_id=p_request;
 if found then
  if saved<>p_rows then raise exception 'Import request already used';end if;
  return jsonb_array_length(p_rows);
 end if;
 if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Import 1–500 rows at a time';end if;
 for row in select value from jsonb_array_elements(p_rows) loop
  kind:=row->>'type';
  if kind not in ('item','customer','supplier') or length(btrim(coalesce(row->>'name',''))) not between 1 and 120 then raise exception 'Invalid import row';end if;
  if kind='item' and exists(select 1 from sahay.items where entity_id=p_entity and lower(name)=lower(btrim(row->>'name'))) then raise exception 'Item already exists: %',row->>'name';end if;
  if kind<>'item' and exists(select 1 from sahay.parties p where p.entity_id=p_entity and lower(p.name)=lower(btrim(row->>'name')) and p.kind=row->>'type') then raise exception 'Party already exists: %',row->>'name';end if;
  master:=public.sahay_add_master(p_entity,case when kind='item' then 'item' else 'party' end,row->>'name',case when kind='item' then null else kind end);
  result:=result+1;
 end loop;
 insert into sahay.import_batches values(p_entity,p_request,p_rows);
 return result;
end $$;

create function public.sahay_edit_master(p_entity uuid,p_type text,p_id uuid,p_name text,p_fields jsonb default '{}') returns void
language plpgsql security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 if jsonb_typeof(p_fields)<>'object' or octet_length(p_fields::text)>5000 then raise exception 'Invalid details';end if;
 if p_type='item' then
  update sahay.items set name=btrim(p_name),sale_price=nullif(p_fields->>'sale_price','')::bigint where id=p_id and entity_id=p_entity;
 elsif p_type='party' then
  update sahay.parties set name=btrim(p_name),details=p_fields where id=p_id and entity_id=p_entity;
 else raise exception 'Invalid record type';end if;
 if not found then raise exception 'Record unavailable';end if;
end $$;

create function public.sahay_finance_snapshot(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 return public.sahay_dashboard_snapshot(p_entity)||jsonb_build_object(
 'journal',coalesce((select jsonb_agg(to_jsonb(j)) from sahay.journal j where entity_id=p_entity),'[]'),
 'corrections',coalesce((select jsonb_agg(jsonb_build_object('id',id,'source_id',source_id,'reason',payload->>'reason','created_at',created_at)) from sahay.postings where entity_id=p_entity and kind='reversal'),'[]'));
end $$;

create function public.sahay_backup(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 return jsonb_build_object('format','sahay-backup','version',1,'exported_at',now(),
  'entity',(select to_jsonb(e) from sahay.entities e where id=p_entity),
  'parties',coalesce((select jsonb_agg(to_jsonb(p)) from sahay.parties p where entity_id=p_entity),'[]'),
  'items',coalesce((select jsonb_agg(to_jsonb(i)) from sahay.items i where entity_id=p_entity),'[]'),
  'postings',coalesce((select jsonb_agg(to_jsonb(p)) from sahay.postings p where entity_id=p_entity),'[]'),
  'journal',coalesce((select jsonb_agg(to_jsonb(j)) from sahay.journal j where entity_id=p_entity),'[]'),
  'payment_dates',coalesce((select jsonb_agg(to_jsonb(d)) from sahay.payment_dates d where entity_id=p_entity),'[]'),
  'item_rules',coalesce((select jsonb_agg(to_jsonb(r)) from sahay.item_rules r where entity_id=p_entity),'[]'),
  'cash_plans',coalesce((select jsonb_agg(to_jsonb(p)) from sahay.cash_plans p where entity_id=p_entity),'[]'),
  'documents',coalesce((select jsonb_agg(to_jsonb(d)) from sahay.trade_documents d where entity_id=p_entity),'[]'),
  'settings',coalesce((select settings from sahay.entity_preferences where entity_id=p_entity),'{}'));
end $$;
revoke all on function public.sahay_preferences(uuid,jsonb),public.sahay_bulk_prices(uuid,numeric), public.sahay_import_masters(uuid,uuid,jsonb),
 public.sahay_edit_master(uuid,text,uuid,text,jsonb), public.sahay_finance_snapshot(uuid), public.sahay_backup(uuid) from public,anon,authenticated;
grant execute on function public.sahay_preferences(uuid,jsonb),public.sahay_bulk_prices(uuid,numeric), public.sahay_import_masters(uuid,uuid,jsonb),
 public.sahay_edit_master(uuid,text,uuid,text,jsonb), public.sahay_finance_snapshot(uuid), public.sahay_backup(uuid) to authenticated;
commit;
