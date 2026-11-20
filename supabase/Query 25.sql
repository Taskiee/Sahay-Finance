begin;
-- Phase 2: run once after Query 24. Existing documents/accounting remain authoritative.
do $$declare definition text;begin
 if to_regprocedure('sahay.ai_review_before_documents(uuid,jsonb)') is not null then raise exception 'Query 25 is already applied. Refresh the website';end if;
 select pg_get_functiondef('sahay.ai_sale_review(uuid,jsonb)'::regprocedure) into definition;execute replace(definition,'sahay.ai_sale_review','sahay.ai_review_before_documents');
 select pg_get_functiondef('public.sahay_ai_action(uuid,uuid,text,integer)'::regprocedure) into definition;execute replace(definition,'public.sahay_ai_action','sahay.ai_action_before_documents');
end $$;

-- Avoid planner-dependent division on unrelated zero-quantity money postings during restore.
do $$declare definition text;begin
 select pg_get_functiondef('sahay.validate_trade_links(uuid)'::regprocedure) into definition;
 definition:=replace(definition,'p.amount%p.units<>0','(p.units<=0 or p.amount%nullif(p.units,0)<>0)');
 definition:=replace(definition,'p.amount/p.units','p.amount/nullif(p.units,0)');execute definition;
end $$;

create or replace function sahay.ai_sale_review(p_entity uuid,p_data jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare k text:=p_data->>'kind';doc sahay.trade_documents;bundle sahay.document_bundles;original sahay.postings;source sahay.trade_lines;party sahay.parties;item sahay.items;
 row jsonb;lines jsonb:='[]';stocks jsonb:='{}';stock jsonb;account jsonb;seen text[]:=array[]::text[];
 q bigint;price bigint;used bigint;returned bigint;returned_cost bigint;open_amount bigint;v_amount bigint;cost bigint;credit bigint;refund bigint;
 total bigint:=0;total_credit bigint:=0;total_refund bigint:=0;source_document uuid;expected_kind text;target_kind text;is_bundle boolean;note text;v_kind text;
begin
 if k is null or k not in ('trade_document','convert_document','return_document') then return sahay.ai_review_before_documents(p_entity,p_data);end if;
 if (p_data->>'date')::date is distinct from (now() at time zone 'Asia/Kolkata')::date then raise exception 'Confirm documents and postings dated today only';end if;
 if jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines') not between 1 and 10 then raise exception 'Choose 1 to 10 lines';end if;
 if k='trade_document' then
  v_kind:=p_data->>'trade_kind';if coalesce(v_kind,'') not in ('estimate','proforma','sale-order','purchase-order','challan') then raise exception 'Choose a supported document type';end if;
  select * into party from sahay.parties p where p.entity_id=p_entity and p.id=(p_data->>'party_id')::uuid and p.kind=case when v_kind='purchase-order' then 'supplier' else 'customer' end;if not found then raise exception 'Select a matching saved party';end if;
  if p_data->>'due_date' is not null and (p_data->>'due_date')::date<(now() at time zone 'Asia/Kolkata')::date then raise exception 'Choose a current/future due date or leave it unspecified';end if;
  note:=coalesce(p_data->>'note','');if length(note)>300 then raise exception 'Note is too long';end if;
  for row in select value from jsonb_array_elements(p_data->'lines') loop
   select * into item from sahay.items i where i.entity_id=p_entity and i.id=(row->>'item_id')::uuid;if not found then raise exception 'Select a saved item';end if;
   if item.id::text=any(seen) then raise exception 'Use one combined quantity per item';end if;seen:=array_append(seen,item.id::text);
   if coalesce(row->>'units','')!~'^[0-9]{1,7}$' then raise exception 'Enter a whole quantity';end if;q:=(row->>'units')::bigint;if q not between 1 and 1000000 then raise exception 'Quantity outside supported range';end if;
   price:=sahay.ai_amount(row->>'unit_price');if q::numeric*price+total>1000000000000 then raise exception 'Document total too large';end if;total:=total+q*price;
   lines:=lines||jsonb_build_array(jsonb_build_object('item_id',item.id,'name',item.name,'units',q,'unit_price',price,'saved_sale_price',item.sale_price));
  end loop;
  return jsonb_build_object('kind',k,'trade_kind',v_kind,'party_name',party.name,'date',p_data->>'date','due_date',p_data->'due_date','note',note,'lines',lines,'total',total);
 end if;
 source_document:=(p_data->>'document_id')::uuid;
 if k='convert_document' then
  select * into doc from sahay.trade_documents d where d.entity_id=p_entity and d.id=source_document;if not found then raise exception 'Source document unavailable';end if;
  if doc.converted_document_id is not null or doc.converted_posting_id is not null then raise exception 'This document was already converted';end if;
  target_kind:=p_data->>'target_kind';
  if target_kind is null or not(doc.kind='estimate' and target_kind='sale-order' or doc.kind='sale-order' and target_kind in ('invoice','challan') or doc.kind in ('proforma','challan') and target_kind='invoice' or doc.kind='purchase-order' and target_kind='bill') then raise exception 'Invalid conversion destination';end if;
  select * into party from sahay.parties p where p.entity_id=p_entity and p.id=doc.party_id;
  for row in select value from jsonb_array_elements(p_data->'lines') loop
   if coalesce(row->>'position','')!~'^[0-9]{1,3}$' then raise exception 'Choose a source line position';end if;
   if row->>'position'=any(seen) then raise exception 'Duplicate source line';end if;seen:=array_append(seen,row->>'position');
   select * into source from sahay.trade_lines l where l.entity_id=p_entity and l.document_id=doc.id and l.position=(row->>'position')::integer;if not found then raise exception 'Select a source line';end if;
   if coalesce(row->>'units','')!~'^[0-9]{1,7}$' then raise exception 'Enter a whole quantity';end if;q:=(row->>'units')::bigint;
   select coalesce(sum(a.units),0) into used from sahay.trade_allocations a where a.entity_id=p_entity and a.document_id=doc.id and a.position=source.position;
   if q<=0 or q>source.units-used then raise exception 'Quantity exceeds remaining units';end if;
   if doc.kind='estimate' and q<>source.units then raise exception 'Convert the complete quotation to an order';end if;
   select * into item from sahay.items i where i.entity_id=p_entity and i.id=source.item_id;
   stock:=coalesce(stocks->(item.id::text),jsonb_build_object('units',item.units,'value',item.value_paise));
   if target_kind='invoice' and q>(stock->>'units')::bigint then raise exception 'Insufficient stock for invoice conversion';end if;
   if target_kind='invoice' then stocks:=jsonb_set(stocks,array[item.id::text],jsonb_build_object('units',(stock->>'units')::bigint-q,'value',stock->'value'));end if;
   total:=total+q*source.unit_price;if total>1000000000000 then raise exception 'Document total too large';end if;
   lines:=lines||jsonb_build_array(jsonb_build_object('position',source.position,'item_id',item.id,'name',item.name,'units',q,'unit_price',source.unit_price,'remaining_before',source.units-used,'stock_units',item.units,'stock_value',item.value_paise));
  end loop;
  if doc.kind='estimate' and jsonb_array_length(p_data->'lines')<>(select count(*) from sahay.trade_lines l where l.entity_id=p_entity and l.document_id=doc.id) then raise exception 'Convert the complete quotation to an order';end if;
  return jsonb_build_object('kind',k,'document_id',doc.id,'source_kind',doc.kind,'source_version',doc.version,'party_name',party.name,'target_kind',target_kind,'document_date',doc.document_date,'due_date',doc.due_date,'note',doc.notes,'lines',lines,'total',total,'date',p_data->>'date');
 end if;
 v_kind:=p_data->>'return_kind';if coalesce(v_kind,'') not in ('sale_return','purchase_return') then raise exception 'Choose sale or purchase return';end if;
 expected_kind:=case when v_kind='sale_return' then 'sale' else 'purchase' end;
 select * into bundle from sahay.document_bundles b where b.entity_id=p_entity and b.id=source_document and b.kind=expected_kind;is_bundle:=found;
 if is_bundle then select * into party from sahay.parties p where p.entity_id=p_entity and p.id=bundle.party_id;
 else
  select * into original from sahay.postings p where p.entity_id=p_entity and p.id=source_document and p.kind=expected_kind and not p.voided;if not found then raise exception 'Select an original invoice or bill';end if;
  if exists(select 1 from sahay.bundle_lines l where l.entity_id=p_entity and l.posting_id=original.id) then raise exception 'Select the whole source document';end if;
  select * into party from sahay.parties p where p.entity_id=p_entity and p.id=original.party_id;
 end if;
 note:=btrim(p_data->>'reason');if note is null or length(note) not between 3 and 300 then raise exception 'Enter a return reason of 3 to 300 characters';end if;
 for row in select value from jsonb_array_elements(p_data->'lines') loop
  if row->>'source_id'=any(seen) then raise exception 'Duplicate source return line';end if;seen:=array_append(seen,row->>'source_id');
  select * into original from sahay.postings p where p.entity_id=p_entity and p.id=(row->>'source_id')::uuid and p.kind=expected_kind and not p.voided;
  if not found or (is_bundle and not exists(select 1 from sahay.bundle_lines l where l.entity_id=p_entity and l.bundle_id=bundle.id and l.posting_id=original.id)) or (not is_bundle and original.id<>source_document) then raise exception 'Return line is outside the selected document';end if;
  if coalesce(row->>'units','')!~'^[0-9]{1,7}$' then raise exception 'Enter a whole return quantity';end if;q:=(row->>'units')::bigint;
  select coalesce(sum(p.units) filter(where p.kind in ('sale_return','purchase_return')),0),coalesce(sum(p.cost) filter(where p.kind in ('sale_return','purchase_return')),0),original.amount-coalesce(sum(p.amount-p.refund_amount),0) into returned,returned_cost,open_amount from sahay.postings p where p.entity_id=p_entity and p.source_id=original.id and not p.voided and p.kind<>'reversal';
  if q<=0 or q>original.units-returned then raise exception 'Quantity exceeds remaining returnable units';end if;
  v_amount:=round(original.amount::numeric*(returned+q)/original.units)::bigint-round(original.amount::numeric*returned/original.units)::bigint;
  cost:=round(original.cost::numeric*(returned+q)/original.units)::bigint-returned_cost;
  if v_amount<1 then raise exception 'Choose a return value of at least one paisa';end if;credit:=least(v_amount,greatest(open_amount,0));refund:=v_amount-credit;
  select * into item from sahay.items i where i.entity_id=p_entity and i.id=original.item_id;stock:=coalesce(stocks->(item.id::text),jsonb_build_object('units',item.units,'value',item.value_paise));
  if v_kind='purchase_return' then
   if q>(stock->>'units')::bigint then raise exception 'Insufficient stock for purchase return';end if;
   if cost<>round((stock->>'value')::numeric*q/nullif((stock->>'units')::bigint,0))::bigint then raise exception 'Purchase return requires original cost to match current carrying cost';end if;
  end if;
  stocks:=jsonb_set(stocks,array[item.id::text],jsonb_build_object('units',(stock->>'units')::bigint+case when v_kind='sale_return' then q else -q end,'value',(stock->>'value')::bigint+case when v_kind='sale_return' then cost else -cost end));
  total:=total+v_amount;total_credit:=total_credit+credit;total_refund:=total_refund+refund;
  lines:=lines||jsonb_build_array(jsonb_build_object('source_id',original.id,'item_id',item.id,'name',item.name,'units',q,'returnable_before',original.units-returned,'previous_returned',returned,'previous_returned_cost',returned_cost,'amount',v_amount,'cost',cost,'credit',credit,'refund',refund,'unpaid_before',open_amount,'stock_units_before',stock->'units','stock_value_before',stock->'value'));
 end loop;
 if total_refund>0 then
  account:=sahay.ai_account(p_entity,(p_data->>'account_id')::uuid);if p_data->>'account' is distinct from account->>'kind' then raise exception 'Select a matching refund account';end if;
  if v_kind='sale_return' and total_refund>(account->>'balance')::bigint then raise exception 'Insufficient funds in the selected refund account';end if;
 end if;
 return jsonb_build_object('kind',k,'return_kind',v_kind,'document_id',source_document,'party_name',party.name,'lines',lines,'total',total,'credit',total_credit,'refund',total_refund,'money_account',account,'reason',note,'date',p_data->>'date');
end $$;

create or replace function public.sahay_ai_action(p_entity uuid,p_request uuid,p_action text,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare draft sahay.ai_sale_drafts;r jsonb;k text;record_id uuid;result jsonb;conversion jsonb;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities en where en.id=p_entity for update;
 select * into draft from sahay.ai_sale_drafts d where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request for update;
 if not found then raise exception 'Transaction draft unavailable for this account';end if;k:=draft.data->>'kind';
 if k not in ('trade_document','convert_document','return_document') or p_action='cancel' or draft.invoice_id is not null then return sahay.ai_action_before_documents(p_entity,p_request,p_action,p_version);end if;
 if draft.cancelled then raise exception 'This draft was cancelled or replaced';end if;if draft.created_at<now()-interval '24 hours' then raise exception 'Transaction draft expired. Prepare it again';end if;
 r:=sahay.ai_sale_review(p_entity,draft.data);
 if p_action='review' then
  update sahay.ai_sale_drafts d set review=r,version=d.version+1 where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request returning d.version into draft.version;
  return jsonb_build_object('request_id',p_request,'version',draft.version,'review',r);
 elsif p_action<>'confirm' then raise exception 'Unknown action';end if;
 if p_version is distinct from draft.version then raise exception 'Transaction review changed. Refresh the review';end if;if r is distinct from draft.review then raise exception 'Source data or balance changed. Refresh the review before confirming';end if;
 if k='trade_document' then
  record_id:=public.sahay_save_document(p_entity,jsonb_build_object('id',p_request,'version',0,'kind',draft.data->>'trade_kind','party_id',draft.data->>'party_id','date',draft.data->>'date','due',draft.data->>'due_date','notes',draft.data->>'note','lines',draft.data->'lines'));
  result:=jsonb_build_object('route',(draft.data->>'trade_kind')||'/view/'||record_id,'label','Open saved document','text','Document saved. Stock and accounting balances are unchanged.');
 elsif k='convert_document' then
  conversion:=public.sahay_fulfil_document(p_entity,p_request,(draft.data->>'document_id')::uuid,draft.data->>'target_kind',draft.data->'lines');record_id:=(conversion->>'id')::uuid;
  result:=jsonb_build_object('route',(conversion->>'route')||'/view/'||record_id,'label','Open linked document','text',case when draft.data->>'target_kind' in ('invoice','bill') then 'Linked invoice/bill created on credit. Stock and dues updated; no cash receipt/payment was recorded.' else 'Linked document created and source quantities allocated. Stock and accounting balances are unchanged.' end);
 else
  record_id:=public.sahay_post_returns(p_entity,p_request,jsonb_build_object('kind',draft.data->>'return_kind','source_id',draft.data->>'document_id','refund_account',draft.data->>'account','refund_account_id',draft.data->>'account_id','note',draft.data->>'reason','lines',draft.data->'lines'));
  result:=jsonb_build_object('route',case when draft.data->>'return_kind'='sale_return' then 'sale-return' else 'purchase-return' end||'/view/'||record_id,'label','Open saved return','text','Return saved using original prices. Stock, credit against dues and any reviewed refund were recorded together.');
 end if;
 result:=result||jsonb_build_object('kind',k,'record_id',record_id);update sahay.ai_sale_drafts d set invoice_id=record_id,action_result=result where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request;
 return jsonb_build_object('invoice_id',record_id,'result',result);
end $$;
create or replace function public.sahay_assistant_capabilities(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return jsonb_build_object('version',5,'can_write',exists(select 1 from sahay.memberships m join sahay.entities e on e.organisation_id=m.organisation_id where e.id=p_entity and m.user_id=auth.uid() and m.role in ('Owner','Staff')),'phase1',true,'phase2',true);end $$;
revoke all on function sahay.ai_review_before_documents(uuid,jsonb),sahay.ai_action_before_documents(uuid,uuid,text,integer),sahay.ai_sale_review(uuid,jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
