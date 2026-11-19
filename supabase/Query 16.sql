begin;
alter table sahay.postings add column stock_reason text not null default '' check(length(stock_reason)<=300);
alter table sahay.postings drop constraint postings_kind_check;
alter table sahay.postings add constraint postings_kind_check check(kind in ('purchase','sale','receipt','payment','sale_return','purchase_return','expense','transfer','opening','reversal','account_transfer','loan_draw','loan_repayment','stock_opening','stock_loss'));
alter table sahay.postings drop constraint postings_amount_check;
alter table sahay.postings add constraint postings_amount_check check(amount>=0 and (amount>0 or kind in ('stock_opening','stock_loss','reversal')));
create function public.sahay_stock(p_entity uuid,p_request uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare saved sahay.postings; item sahay.items; k text:=p_data->>'kind';quantity bigint:=(p_data->>'units')::bigint;
 unit_cost bigint; value bigint; note text:=btrim(coalesce(p_data->>'reason',''));result uuid;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities where id=p_entity for update;
 select * into saved from sahay.postings where entity_id=p_entity and request_id=p_request;
 if found then if saved.payload is distinct from p_data then raise exception 'Request already used for different data';end if;return saved.id;end if;
 if k is null or k not in ('stock_opening','stock_loss') or quantity is null or quantity not between 1 and 1000000 then raise exception 'Choose a stock action and a positive whole quantity';end if;
 if length(note) not between 3 and 300 then raise exception 'Enter a reason of 3 to 300 characters';end if;
 select * into item from sahay.items where entity_id=p_entity and id=(p_data->>'item_id')::uuid;
 if not found then raise exception 'Select an item in this business';end if;
 if p_data ? 'expected_units' and (p_data->>'expected_units')::bigint is distinct from item.units or p_data ? 'expected_value' and (p_data->>'expected_value')::bigint is distinct from item.value_paise then raise exception 'Stock changed. Reopen the stock screen and review the current balance';end if;
 if k='stock_opening' then
  if item.units<>0 or item.value_paise<>0 or exists(select 1 from sahay.postings where entity_id=p_entity and item_id=item.id and not voided and kind<>'reversal') then raise exception 'Opening stock is available only before active stock transactions';end if;
  unit_cost:=(p_data->>'unit_cost')::bigint;
  if unit_cost is null or unit_cost<0 or unit_cost::numeric*quantity>1000000000000 then raise exception 'Enter a valid opening unit cost';end if;
  value:=unit_cost*quantity;
 else
  if quantity>item.units then raise exception 'Loss exceeds available stock';end if;
  value:=round(item.value_paise::numeric*quantity/item.units)::bigint;
 end if;
 update sahay.items set units=units+case when k='stock_opening' then quantity else -quantity end,
  value_paise=value_paise+case when k='stock_opening' then value else -value end where id=item.id and entity_id=p_entity;
 insert into sahay.postings(entity_id,request_id,payload,kind,item_id,units,amount,cost,stock_reason)
 values(p_entity,p_request,p_data,k,item.id,quantity,value,value,note) returning id into result;
 if k='stock_opening' then insert into sahay.journal values(p_entity,result,'inventory',value),(p_entity,result,'equity',-value);
 else insert into sahay.journal values(p_entity,result,'expense',value),(p_entity,result,'inventory',-value);end if;
 return result;
end $$;
-- The original reversal function owns the physical stock movement.
do $$declare definition text;begin
 select pg_get_functiondef('sahay.void_before_refunds(uuid,uuid,text)'::regprocedure) into definition;
 definition:=replace(definition,'original.kind in (''purchase'',''sale_return'')','original.kind in (''purchase'',''sale_return'',''stock_opening'')');
 execute definition;
end $$;
create function sahay.validate_stock_adjustments(p_entity uuid) returns void language plpgsql set search_path='' as $$
declare row record; actual jsonb;expected jsonb;
begin
 if exists(select 1 from sahay.postings where entity_id=p_entity and kind='stock_opening' and not voided group by item_id having count(*)>1) then raise exception 'Duplicate active opening stock';end if;
 for row in select * from sahay.postings where entity_id=p_entity and kind in ('stock_opening','stock_loss') loop
  if row.item_id is null or row.party_id is not null or row.source_id is not null or row.units not between 1 and 1000000 or row.cost<>row.amount or length(btrim(row.stock_reason)) not between 3 and 300 then raise exception 'Invalid stock adjustment metadata';end if;
  select jsonb_object_agg(account,debit_minus_credit) into actual from sahay.journal where posting_id=row.id and debit_minus_credit<>0;
  if row.kind='stock_opening' then select jsonb_object_agg(account,value) into expected from (values('inventory',row.amount),('equity',-row.amount)) v(account,value) where value<>0;
  else select jsonb_object_agg(account,value) into expected from (values('expense',row.amount),('inventory',-row.amount)) v(account,value) where value<>0;end if;
  if actual is distinct from expected then raise exception 'Stock adjustment does not match its journal';end if;
 end loop;
end $$;
alter function public.sahay_accounting_snapshot(uuid) set schema sahay;
alter function sahay.sahay_accounting_snapshot(uuid) rename to accounting_before_stock;
revoke all on function sahay.accounting_before_stock(uuid),sahay.validate_stock_adjustments(uuid) from public,anon,authenticated;
create function public.sahay_accounting_snapshot(p_entity uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin return sahay.accounting_before_stock(p_entity)||jsonb_build_object('stock_adjustments',true,'stock_requests',coalesce((select jsonb_agg(jsonb_build_object('request_id',request_id,'id',id)) from sahay.postings where entity_id=p_entity and kind in ('stock_opening','stock_loss')),'[]'));end $$;
revoke all on function public.sahay_stock(uuid,uuid,jsonb),public.sahay_accounting_snapshot(uuid) from public,anon;
grant execute on function public.sahay_stock(uuid,uuid,jsonb),public.sahay_accounting_snapshot(uuid) to authenticated;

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
 foreach key in array array['parties','items','postings','cash_plans','documents','bundles','fulfilments','return_documents','money_accounts','loans','loan_schedule','cheques'] loop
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
  insert into sahay.postings(id,entity_id,request_id,payload,created_at,kind,party_id,item_id,units,amount,cost,voided,refund_amount,refund_account,return_note,stock_reason)
  values((mapping->>(row->>'id'))::uuid,restored,gen_random_uuid(),
   case when row->>'kind'='reversal' then jsonb_build_object('reason',row#>>'{payload,reason}') else '{}' end,
   (row->>'created_at')::timestamptz,row->>'kind',
   (mapping->>(row->>'party_id'))::uuid,(mapping->>(row->>'item_id'))::uuid,(row->>'units')::bigint,(row->>'amount')::bigint,(row->>'cost')::bigint,coalesce((row->>'voided')::boolean,false),coalesce((row->>'refund_amount')::bigint,0),row->>'refund_account',coalesce(row->>'return_note',''),coalesce(row->>'stock_reason',''));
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
 perform public.sahay_preferences(restored,coalesce(p_backup->'settings','{}') - 'businessName');
 insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);
 return restored;
end $$;





notify pgrst,'reload schema';
commit;
