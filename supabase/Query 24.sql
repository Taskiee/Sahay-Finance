begin;
-- Phase 1: run once after Query 23. All actions remain unposted until confirmed.
do $$declare definition text;begin
 if to_regprocedure('sahay.ai_review_before_daily(uuid,jsonb)') is not null then raise exception 'Query 24 is already applied. Refresh the website';end if;
 select pg_get_functiondef('sahay.ai_sale_review(uuid,jsonb)'::regprocedure) into definition;execute replace(definition,'sahay.ai_sale_review','sahay.ai_review_before_daily');
 select pg_get_functiondef('public.sahay_ai_action(uuid,uuid,text,integer)'::regprocedure) into definition;execute replace(definition,'public.sahay_ai_action','sahay.ai_action_before_daily');
end $$;
alter table sahay.items add column unit_label text not null default 'pcs' check(length(btrim(unit_label)) between 1 and 30);
-- Snapshots/backups already include all item columns. Restore old backups as pcs.
do $$declare definition text;begin
 select pg_get_functiondef('public.sahay_restore_backup(uuid,uuid,jsonb)'::regprocedure) into definition;
 if position('insert into sahay.items(id,entity_id,name,units,value_paise,sale_price)' in definition)=0 then raise exception 'Unexpected restore definition; migration rolled back';end if;
 definition:=replace(definition,'insert into sahay.items(id,entity_id,name,units,value_paise,sale_price)','insert into sahay.items(id,entity_id,name,units,value_paise,sale_price,unit_label)');
 definition:=replace(definition,'(row->>''sale_price'')::bigint);','(row->>''sale_price'')::bigint,coalesce(row->>''unit_label'',''pcs''));');execute definition;
end $$;
create function sahay.ai_name(p_name text) returns text language sql immutable set search_path='' as $$select lower(regexp_replace(btrim(p_name),'\s+',' ','g'))$$;
create function sahay.ai_amount(p_value text,p_zero boolean default false) returns bigint language plpgsql immutable set search_path='' as $$
declare v bigint;begin
 if p_value is null or p_value!~'^[0-9]{1,13}$' then raise exception 'Enter a valid explicit amount in paise';end if;
 v:=p_value::bigint;if v>1000000000000 or v<(case when p_zero then 0 else 1 end) then raise exception 'Amount outside supported range';end if;return v;
end $$;
create function sahay.ai_account(p_entity uuid,p_id uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare a sahay.money_accounts;funds bigint;begin
 select * into a from sahay.money_accounts m where m.entity_id=p_entity and m.id=p_id;if not found then raise exception 'Select a saved account in this business';end if;
 select coalesce(sum(m.amount),0) into funds from sahay.money_entries m where m.entity_id=p_entity and m.account_id=a.id;
 return jsonb_build_object('id',a.id,'name',a.name,'kind',a.kind,'balance',funds);
end $$;
create or replace function sahay.ai_sale_review(p_entity uuid,p_data jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare k text:=p_data->>'kind';a jsonb;b jsonb;trade jsonb;value bigint;principal bigint;interest bigint;outstanding bigint;scheduled bigint;remaining_principal bigint;remaining_interest bigint;
 item sahay.items;loan sahay.loans;instalment sahay.loan_schedule;quantity bigint;cost bigint;v_name text;note text;unit text;today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if k is null or k not in ('partial_sale','partial_purchase','create_party','create_item','stock_opening','stock_loss','transfer','loan_fund','loan_schedule','loan_repay') then return sahay.ai_review_before_daily(p_entity,p_data);end if;
 if k in ('create_party','create_item') then
  v_name:=btrim(p_data->>'name');if v_name is null or length(v_name) not between 1 and 120 then raise exception 'Enter a name of 1 to 120 characters';end if;
  if k='create_party' then
   if coalesce(p_data->>'party_kind','') not in ('customer','supplier') then raise exception 'Choose customer or supplier';end if;
   if exists(select 1 from sahay.parties p where p.entity_id=p_entity and sahay.ai_name(p.name)=sahay.ai_name(v_name)) then raise exception 'Matching party already exists; use that record';end if;
   return jsonb_build_object('kind',k,'name',v_name,'party_kind',p_data->>'party_kind');
  end if;
  if exists(select 1 from sahay.items i where i.entity_id=p_entity and sahay.ai_name(i.name)=sahay.ai_name(v_name)) then raise exception 'Matching item already exists; use that record';end if;
  unit:=btrim(p_data->>'unit_label');if unit is null or length(unit) not between 1 and 30 then raise exception 'Enter a unit label of 1 to 30 characters';end if;
  value:=case when p_data->>'sale_price' is null then null else sahay.ai_amount(p_data->>'sale_price',true) end;
  return jsonb_build_object('kind',k,'name',v_name,'unit_label',unit,'sale_price',value,'opening_units',0);
 end if;
 if k='loan_schedule' then
  if (p_data->>'due_date')::date is null or (p_data->>'due_date')::date<today then raise exception 'Choose an exact current or future due date';end if;
 elsif (p_data->>'date')::date is distinct from today then raise exception 'Only entries dated today are supported';end if;
 if k in ('stock_opening','stock_loss') then
  select * into item from sahay.items i where i.entity_id=p_entity and i.id=(p_data->>'item_id')::uuid;if not found then raise exception 'Select a saved item';end if;
  if coalesce(p_data->>'units','')!~'^[0-9]{1,7}$' then raise exception 'Enter a whole quantity';end if;quantity:=(p_data->>'units')::bigint;
  if quantity not between 1 and 1000000 then raise exception 'Quantity outside supported range';end if;
  note:=btrim(p_data->>'reason');if note is null or length(note) not between 3 and 300 then raise exception 'Enter a reason of 3 to 300 characters';end if;
  if k='stock_opening' then
   if item.units<>0 or item.value_paise<>0 or exists(select 1 from sahay.postings p where p.entity_id=p_entity and p.item_id=item.id and not p.voided and p.kind<>'reversal') then raise exception 'Opening stock is available only before active stock transactions';end if;
   cost:=sahay.ai_amount(p_data->>'unit_cost',true);if cost::numeric*quantity>1000000000000 then raise exception 'Stock value too large';end if;value:=cost*quantity;
  else
   if quantity>item.units then raise exception 'Loss exceeds available stock';end if;value:=round(item.value_paise::numeric*quantity/item.units)::bigint;
  end if;
  return jsonb_build_object('kind',k,'item_id',item.id,'name',item.name,'unit_label',item.unit_label,'units',quantity,'unit_cost',cost,'total',value,'before_units',item.units,'before_value',item.value_paise,'after_units',item.units+case when k='stock_opening' then quantity else -quantity end,'reason',note,'date',today);
 end if;
 if k<>'loan_schedule' then a:=sahay.ai_account(p_entity,(p_data->>'account_id')::uuid);end if;
 if k in ('partial_sale','partial_purchase') then
  if p_data->>'terms' is distinct from 'partial' or p_data->>'account' is distinct from a->>'kind' then raise exception 'Select matching partial-settlement terms and account';end if;
  trade:=sahay.ai_trade_review(p_entity,p_data||jsonb_build_object('kind',case when k='partial_sale' then 'sale' else 'purchase' end,'terms','credit'));
  value:=sahay.ai_amount(p_data->>'initial_amount');if value>=(trade->>'total')::bigint then raise exception 'Initial settlement must be below document total';end if;
  if k='partial_purchase' and value>(a->>'balance')::bigint then raise exception 'Insufficient funds in the selected account';end if;
  return trade||jsonb_build_object('kind',k,'initial_amount',value,'remaining',(trade->>'total')::bigint-value,'money_account',a,'date',today);
 end if;
 if k='transfer' then
  b:=sahay.ai_account(p_entity,(p_data->>'to_account_id')::uuid);if a->>'id'=b->>'id' then raise exception 'Choose different accounts';end if;
  value:=sahay.ai_amount(p_data->>'amount');if value>(a->>'balance')::bigint then raise exception 'Insufficient funds in the selected account';end if;
  return jsonb_build_object('kind',k,'source_account',a,'destination_account',b,'total',value,'date',today);
 end if;
 principal:=sahay.ai_amount(p_data->>'principal',k<>'loan_fund');interest:=case when k='loan_fund' then 0 else sahay.ai_amount(p_data->>'interest',true) end;
 if principal::numeric+interest not between 1 and 1000000000000 then raise exception 'Enter a valid combined principal and interest';end if;
 if k='loan_fund' then
  v_name:=btrim(p_data->>'name');if v_name is null or length(v_name) not between 1 and 100 then raise exception 'Enter a loan name';end if;
  if exists(select 1 from sahay.loans l where l.entity_id=p_entity and sahay.ai_name(l.name)=sahay.ai_name(v_name)) then raise exception 'Matching loan already exists';end if;
  return jsonb_build_object('kind',k,'loan_name',v_name,'principal',principal,'interest',0,'total',principal,'money_account',a,'date',today);
 end if;
 select * into loan from sahay.loans l where l.entity_id=p_entity and l.id=(p_data->>'loan_id')::uuid;
 if not found or exists(select 1 from sahay.postings p where p.id=loan.funding_posting_id and p.voided) then raise exception 'Select an active saved loan';end if;
 select coalesce(sum(e.principal_delta),0) into outstanding from sahay.loan_entries e where e.entity_id=p_entity and e.loan_id=loan.id;
 select coalesce(sum(s.principal_due),0) into scheduled from sahay.loan_schedule s where s.entity_id=p_entity and s.loan_id=loan.id and not s.cancelled;
 if k='loan_schedule' then
  if scheduled+principal>loan.original_principal then raise exception 'Scheduled principal exceeds original loan';end if;
  if exists(select 1 from sahay.loan_schedule s where s.entity_id=p_entity and s.loan_id=loan.id and not s.cancelled and s.due_date=(p_data->>'due_date')::date) then raise exception 'Instalment already exists on that date; use or review it';end if;
  return jsonb_build_object('kind',k,'loan_name',loan.name,'principal',principal,'interest',interest,'total',principal+interest,'outstanding',outstanding,'already_scheduled_principal',scheduled,'due_date',p_data->>'due_date');
 end if;
 if principal>outstanding then raise exception 'Repayment exceeds outstanding principal';end if;
 if principal+interest>(a->>'balance')::bigint then raise exception 'Insufficient funds in the selected account';end if;
 if coalesce(p_data->>'mode','') not in ('scheduled','unscheduled') then raise exception 'Choose scheduled or explicitly unscheduled repayment';end if;
 if p_data->>'mode'='scheduled' then
  select * into instalment from sahay.loan_schedule s where s.entity_id=p_entity and s.id=(p_data->>'schedule_id')::uuid and s.loan_id=loan.id and not s.cancelled;
  if not found then raise exception 'Select an active instalment for this loan';end if;
  select instalment.principal_due+coalesce(sum(e.principal_delta),0),instalment.interest_due-coalesce(sum(e.interest),0) into remaining_principal,remaining_interest from sahay.loan_entries e where e.entity_id=p_entity and e.schedule_id=instalment.id;
  if principal>remaining_principal or interest>remaining_interest then raise exception 'Repayment exceeds instalment remaining amounts';end if;
 elsif p_data->>'schedule_id' is not null then raise exception 'Unscheduled repayment cannot select an instalment';end if;
 return jsonb_build_object('kind',k,'loan_name',loan.name,'principal',principal,'interest',interest,'total',principal+interest,'outstanding',outstanding,'remaining_principal',outstanding-principal,'money_account',a,'mode',p_data->>'mode','schedule_id',instalment.id,'instalment_due',instalment.due_date,'instalment_principal_remaining',remaining_principal,'instalment_interest_remaining',remaining_interest,'scheduled_principal',scheduled,'date',today);
end $$;

create or replace function public.sahay_ai_action(p_entity uuid,p_request uuid,p_action text,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare draft sahay.ai_sale_drafts;r jsonb;k text;record_id uuid;result jsonb;money jsonb;trade_kind text;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities en where en.id=p_entity for update;
 select * into draft from sahay.ai_sale_drafts d where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request for update;
 if not found then raise exception 'Transaction draft unavailable for this account';end if;k:=draft.data->>'kind';
 if k not in ('partial_sale','partial_purchase','create_party','create_item','stock_opening','stock_loss','transfer','loan_fund','loan_schedule','loan_repay') or p_action='cancel' or draft.invoice_id is not null then return sahay.ai_action_before_daily(p_entity,p_request,p_action,p_version);end if;
 if draft.cancelled then raise exception 'This draft was cancelled or replaced';end if;
 if draft.created_at<now()-interval '24 hours' then raise exception 'Transaction draft expired. Prepare it again';end if;
 r:=sahay.ai_sale_review(p_entity,draft.data);
 if p_action='review' then
  update sahay.ai_sale_drafts d set review=r,version=d.version+1 where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request returning d.version into draft.version;
  return jsonb_build_object('request_id',p_request,'version',draft.version,'review',r);
 elsif p_action<>'confirm' then raise exception 'Unknown action';end if;
 if p_version is distinct from draft.version then raise exception 'Transaction review changed. Refresh the review';end if;
 if r is distinct from draft.review then raise exception 'Source data or balance changed. Refresh the review before confirming';end if;
 if k in ('create_party','create_item') then
  record_id:=public.sahay_add_master(p_entity,case when k='create_party' then 'party' else 'item' end,draft.data->>'name',draft.data->>'party_kind');
  if k='create_item' then update sahay.items i set sale_price=(draft.data->>'sale_price')::bigint,unit_label=btrim(draft.data->>'unit_label') where i.entity_id=p_entity and i.id=record_id;end if;
  result:=jsonb_build_object('route',case when k='create_party' then 'parties' else 'items' end,'label','Open saved records','text',case when k='create_party' then 'Party created.' else 'Item created with zero opening stock. Use Opening stock to record initial quantity and cost.' end);
 elsif k in ('stock_opening','stock_loss') then
  record_id:=public.sahay_stock(p_entity,p_request,(draft.data-'date')||jsonb_build_object('expected_units',r->'before_units','expected_value',r->'before_value'));
  result:=jsonb_build_object('route','items/stock-view/'||record_id,'label','Open stock adjustment','text','Stock adjustment saved with its reason. No cash movement was created.');
 elsif k in ('partial_sale','partial_purchase') then
  trade_kind:=case when k='partial_sale' then 'sale' else 'purchase' end;
  record_id:=public.sahay_post_bundle(p_entity,p_request,jsonb_build_object('kind',trade_kind,'party_id',draft.data->>'party_id','due_date',draft.data->>'due_date','lines',draft.data->'lines'));
  perform public.sahay_pay_bundle(p_entity,md5(p_request::text||'/assistant-partial')::uuid,jsonb_build_object('id',record_id,'amount',draft.data->'initial_amount','account',draft.data->>'account','account_id',draft.data->>'account_id'));
  result:=jsonb_build_object('route',case when trade_kind='sale' then 'invoice' else 'bill' end||'/view/'||record_id,'label','Open partially paid document','text','Document and initial settlement saved together. The unpaid remainder stays outstanding with the reviewed due date.');
 else
  money:=public.sahay_money(p_entity,p_request,case k when 'transfer' then 'transfer' when 'loan_fund' then 'loan' when 'loan_schedule' then 'schedule' else 'repay' end,
    case k when 'transfer' then jsonb_build_object('account_id',draft.data->>'account_id','to_account_id',draft.data->>'to_account_id','amount',draft.data->'amount')
    when 'loan_fund' then jsonb_build_object('name',draft.data->>'name','principal',draft.data->'principal','account_id',draft.data->>'account_id')
    when 'loan_schedule' then jsonb_build_object('loan_id',draft.data->>'loan_id','principal',draft.data->'principal','interest',draft.data->'interest','date',draft.data->>'due_date')
    else jsonb_build_object('loan_id',draft.data->>'loan_id','schedule_id',draft.data->>'schedule_id','principal',draft.data->'principal','interest',draft.data->'interest','account_id',draft.data->>'account_id') end);
  record_id:=(money->>'id')::uuid;
  result:=jsonb_build_object('route',case when k='transfer' then case when r#>>'{source_account,kind}'='cash' then 'cash' else 'banks' end||'/view/'||(draft.data->>'account_id') else 'loans' end,'label',case when k='transfer' then 'Open account statement' else 'Open loan accounts' end,'text',case k when 'transfer' then 'Transfer saved. Combined cash and bank money is unchanged.' when 'loan_fund' then 'Loan funding saved as money received and principal liability, not income.' when 'loan_schedule' then 'Loan instalment saved. No money has moved.' else 'Loan repayment saved with principal and interest recorded separately.' end);
 end if;
 result:=result||jsonb_build_object('kind',k,'record_id',record_id);
 update sahay.ai_sale_drafts d set invoice_id=record_id,action_result=result where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request;
 return jsonb_build_object('invoice_id',record_id,'result',result);
end $$;
create or replace function public.sahay_assistant_capabilities(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return jsonb_build_object('version',4,'can_write',exists(select 1 from sahay.memberships m join sahay.entities e on e.organisation_id=m.organisation_id where e.id=p_entity and m.user_id=auth.uid() and m.role in ('Owner','Staff')),'phase1',true);end $$;
revoke all on function sahay.ai_review_before_daily(uuid,jsonb),sahay.ai_action_before_daily(uuid,uuid,text,integer),sahay.ai_name(text),sahay.ai_amount(text,boolean),sahay.ai_account(uuid,uuid),sahay.ai_sale_review(uuid,jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
