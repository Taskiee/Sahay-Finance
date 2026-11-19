begin;
alter table sahay.ai_sale_drafts add column cancelled boolean not null default false,add column action_result jsonb;
do $$declare definition text;begin
 select pg_get_functiondef('sahay.ai_sale_review(uuid,jsonb)'::regprocedure) into definition;execute replace(definition,'sahay.ai_sale_review','sahay.ai_trade_review');
 select pg_get_functiondef('public.sahay_ai_request(uuid,uuid,text,text,uuid,jsonb)'::regprocedure) into definition;execute replace(definition,'public.sahay_ai_request','sahay.ai_request_before_assistant');
end $$;
revoke all on function sahay.ai_trade_review(uuid,jsonb),sahay.ai_request_before_assistant(uuid,uuid,text,text,uuid,jsonb) from public,anon,authenticated;

create or replace function sahay.ai_sale_review(p_entity uuid,p_data jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare k text:=p_data->>'kind';acct sahay.money_accounts;category sahay.expense_categories;party sahay.parties;amount bigint;balance bigint;outstanding bigint;source_rows jsonb;source_document uuid;expected_kind text;is_bundle boolean;
begin
 if k in ('sale','purchase') then return sahay.ai_trade_review(p_entity,p_data);end if;
 if k is null or k not in ('expense','receipt','payment') then raise exception 'Unsupported bookkeeping action';end if;
 if (p_data->>'date')::date is distinct from (now() at time zone 'Asia/Kolkata')::date then raise exception 'Only entries dated today are supported for expenses and payments';end if;
 if (p_data->>'amount') is null or (p_data->>'amount')!~'^[0-9]+$' then raise exception 'Enter a positive amount in paise';end if;
 amount:=(p_data->>'amount')::bigint;if amount not between 1 and 1000000000000 then raise exception 'Amount is outside the supported range';end if;
 if length(coalesce(p_data->>'note',''))>300 then raise exception 'Note is too long';end if;
 select * into acct from sahay.money_accounts where entity_id=p_entity and id=(p_data->>'account_id')::uuid and kind=p_data->>'account';if not found then raise exception 'Select a saved money account';end if;
 select coalesce(sum(m.amount),0) into balance from sahay.money_entries m where m.entity_id=p_entity and account_id=acct.id;
 if k<>'receipt' and amount>balance then raise exception 'Insufficient funds in the selected account';end if;
 if k='expense' then
  select * into category from sahay.expense_categories where entity_id=p_entity and id=(p_data->>'category_id')::uuid;if not found then raise exception 'Select a saved expense category';end if;
  return jsonb_build_object('kind',k,'amount',amount,'total',amount,'category_name',category.name,'account_name',acct.name,'account_id',acct.id,'balance_before',balance,'date',p_data->>'date','note',coalesce(p_data->>'note',''));
 end if;
 expected_kind:=case when k='receipt' then 'sale' else 'purchase' end;source_document:=(p_data->>'document_id')::uuid;is_bundle:=coalesce((p_data->>'bundled')::boolean,false);
 select * into party from sahay.parties where entity_id=p_entity and id=(p_data->>'party_id')::uuid and kind=case when k='receipt' then 'customer' else 'supplier' end;if not found then raise exception 'Select a matching party';end if;
 if is_bundle then
  if not exists(select 1 from sahay.document_bundles where entity_id=p_entity and id=source_document and party_id=party.id and kind=expected_kind) then raise exception 'Select a matching document';end if;
 else
  if not exists(select 1 from sahay.postings where entity_id=p_entity and id=source_document and party_id=party.id and kind=expected_kind and not voided) or exists(select 1 from sahay.bundle_lines where posting_id=source_document) then raise exception 'Select the whole matching document';end if;
 end if;
 select coalesce(sum(x.remaining),0),coalesce(jsonb_agg(jsonb_build_object('id',x.id,'remaining',x.remaining) order by x.id),'[]') into outstanding,source_rows from (
  select p.id,p.amount-(select coalesce(sum(a.amount-a.refund_amount),0) from sahay.postings a where a.entity_id=p_entity and a.source_id=p.id and not a.voided and a.kind<>'reversal') remaining
  from sahay.postings p where p.entity_id=p_entity and p.kind=expected_kind and not p.voided and (is_bundle and p.id in(select posting_id from sahay.bundle_lines where entity_id=p_entity and bundle_id=source_document) or not is_bundle and p.id=source_document)
 ) x;
 if amount>outstanding or outstanding<=0 then raise exception 'Amount exceeds the outstanding balance';end if;
 return jsonb_build_object('kind',k,'amount',amount,'total',amount,'party_name',party.name,'document_id',source_document,'outstanding',outstanding,'source_rows',source_rows,'account_name',acct.name,'account_id',acct.id,'balance_before',balance,'date',p_data->>'date','note',coalesce(p_data->>'note',''));
end $$;

create or replace function public.sahay_ai_request(p_entity uuid,p_request uuid,p_fingerprint text,p_action text,p_claim uuid default null,p_result jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare response jsonb;old_id uuid;old_draft sahay.ai_sale_drafts;posted jsonb;
begin
 perform sahay.require_editor(p_entity);perform pg_advisory_xact_lock(2026111920);
 if p_action='finish' and p_result?'supersedes' then
  old_id:=(p_result->>'supersedes')::uuid;
  if old_id=p_request then raise exception 'A replacement needs a new request';end if;
  perform 1 from sahay.entities en where en.id=p_entity for update;
  select * into old_draft from sahay.ai_sale_drafts where entity_id=p_entity and user_id=auth.uid() and request_id=old_id for update;
  if not found then raise exception 'Previous draft is unavailable';end if;
  if old_draft.invoice_id is not null then raise exception 'The previous entry was already saved. Open it before preparing a replacement';end if;
  p_result:=(p_result-'supersedes')||jsonb_build_object('superseded_request',old_id);
 end if;
 response:=sahay.ai_request_before_assistant(p_entity,p_request,p_fingerprint,p_action,p_claim,p_result);
 if old_id is not null then update sahay.ai_sale_drafts set cancelled=true where entity_id=p_entity and user_id=auth.uid() and request_id=old_id;end if;
 if p_action='begin' and response?'cached' then
  select action_result into posted from sahay.ai_sale_drafts where entity_id=p_entity and user_id=auth.uid() and request_id=p_request;
  if exists(select 1 from sahay.ai_sale_drafts where entity_id=p_entity and user_id=auth.uid() and request_id=p_request and cancelled) then response:=jsonb_build_object('cached',(response->'cached')||'{"cancelled":true}'::jsonb);end if;
  if posted is not null then response:=jsonb_build_object('cached',(response->'cached')||jsonb_build_object('text',posted->>'text','result',posted));end if;
 end if;
 return response;
end $$;

create function public.sahay_ai_action(p_entity uuid,p_request uuid,p_action text,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare draft sahay.ai_sale_drafts;current_review jsonb;id uuid;k text;result jsonb;payload jsonb;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities en where en.id=p_entity for update;
 select * into draft from sahay.ai_sale_drafts where entity_id=p_entity and user_id=auth.uid() and request_id=p_request for update;
 if not found then raise exception 'Transaction draft unavailable for this account';end if;
 k:=draft.data->>'kind';
 if p_action='cancel' then
  if draft.invoice_id is not null then raise exception 'A saved entry cannot be cancelled here';end if;
  update sahay.ai_sale_drafts set cancelled=true where entity_id=p_entity and user_id=auth.uid() and request_id=p_request;return '{"cancelled":true}';
 end if;
 if draft.cancelled then raise exception 'This draft was cancelled or replaced';end if;
 if draft.invoice_id is not null then return jsonb_build_object('invoice_id',draft.invoice_id,'result',draft.action_result);end if;
 if draft.created_at<now()-interval '24 hours' then raise exception 'Transaction draft expired. Prepare it again';end if;
 current_review:=sahay.ai_sale_review(p_entity,draft.data);
 if p_action='review' then
  update sahay.ai_sale_drafts d set review=current_review,version=d.version+1 where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request returning d.version into draft.version;
  return jsonb_build_object('request_id',p_request,'version',draft.version,'review',current_review);
 elsif p_action<>'confirm' then raise exception 'Unknown action';end if;
 if p_version is distinct from draft.version then raise exception 'Transaction review changed. Refresh the review';end if;
 if current_review is distinct from draft.review then raise exception '%',case when k in ('sale','purchase') then 'Source data or stock changed. Refresh the review before confirming' else 'Source data or balance changed. Refresh the review before confirming' end;end if;
 if k in ('sale','purchase') then
  id:=public.sahay_post_bundle(p_entity,p_request,draft.data-'terms');result:=jsonb_build_object('kind',k,'record_id',id,'route',case when k='sale' then 'invoice' else 'bill' end||'/view/'||id,'label',case when k='sale' then 'Open saved invoice' else 'Open saved purchase bill' end,'text',case when k='sale' then 'Credit sale saved.' else 'Credit purchase saved.' end);
 elsif k='expense' then
  id:=public.sahay_post(p_entity,p_request,jsonb_build_object('kind','expense','amount',draft.data->'amount','account',draft.data->>'account','account_id',draft.data->>'account_id','category_id',draft.data->>'category_id','note',draft.data->>'note'));
  result:=jsonb_build_object('kind',k,'record_id',id,'route','expense/view/'||id,'label','Open expense','text','Expense recorded.');
 else
  payload:=jsonb_build_object('amount',draft.data->'amount','account',draft.data->>'account','account_id',draft.data->>'account_id','note',draft.data->>'note');
  if (draft.data->>'bundled')::boolean then perform public.sahay_pay_bundle(p_entity,p_request,payload||jsonb_build_object('id',draft.data->>'document_id'));id:=p_request;
  else id:=public.sahay_post(p_entity,p_request,payload||jsonb_build_object('kind',k,'source_id',draft.data->>'document_id'));end if;
  result:=jsonb_build_object('kind',k,'record_id',id,'route',case when k='receipt' then 'invoice' else 'bill' end||'/view/'||(draft.data->>'document_id'),'label',case when k='receipt' then 'Open updated invoice' else 'Open updated purchase bill' end,'text',case when k='receipt' then 'Customer collection recorded.' else 'Supplier payment recorded.' end);
 end if;
 update sahay.ai_sale_drafts set invoice_id=id,action_result=result where entity_id=p_entity and user_id=auth.uid() and request_id=p_request;
 return jsonb_build_object('invoice_id',id,'result',result);
end $$;
create or replace function public.sahay_ai_sale(p_entity uuid,p_request uuid,p_action text,p_version integer default null) returns jsonb language sql security definer set search_path='' as $$select public.sahay_ai_action(p_entity,p_request,p_action,p_version)$$;
create function public.sahay_assistant_capabilities(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return jsonb_build_object('version',2,'can_write',exists(select 1 from sahay.memberships m join sahay.entities e on e.organisation_id=m.organisation_id where e.id=p_entity and m.user_id=auth.uid() and m.role in ('Owner','Staff')),'actions',jsonb_build_array('sale','purchase','expense','receipt','payment'));end $$;
revoke all on function sahay.ai_sale_review(uuid,jsonb),public.sahay_ai_action(uuid,uuid,text,integer),public.sahay_assistant_capabilities(uuid) from public,anon,authenticated;
grant execute on function public.sahay_ai_action(uuid,uuid,text,integer),public.sahay_assistant_capabilities(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
