begin;
-- Run once after Query 22. Preserve its guarded actions and extend their reviews.
do $$declare definition text;begin
 if to_regprocedure('sahay.ai_review_before_operations(uuid,jsonb)') is not null then raise exception 'Query 23 is already applied. Refresh the website; do not rerun this migration';end if;
 select pg_get_functiondef('sahay.ai_sale_review(uuid,jsonb)'::regprocedure) into definition;execute replace(definition,'sahay.ai_sale_review','sahay.ai_review_before_operations');
 select pg_get_functiondef('public.sahay_ai_action(uuid,uuid,text,integer)'::regprocedure) into definition;execute replace(definition,'public.sahay_ai_action','sahay.ai_action_before_operations');
end $$;
revoke all on function sahay.ai_review_before_operations(uuid,jsonb),sahay.ai_action_before_operations(uuid,uuid,text,integer) from public,anon,authenticated;

create or replace function sahay.ai_sale_review(p_entity uuid,p_data jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare k text:=p_data->>'kind';acct sahay.money_accounts;funds bigint;trade jsonb;occ sahay.expense_occurrences;plan sahay.expense_plans;party sahay.parties;
 source_document uuid;is_bundle boolean;expected_kind text;rows jsonb;total bigint;new_date date;value bigint;
begin
 if k is null or k not in ('settled_sale','settled_purchase','expected_date','recurring_expense') then return sahay.ai_review_before_operations(p_entity,p_data);end if;
 if k='expected_date' then
  expected_kind:=p_data->>'document_kind';if expected_kind is null or expected_kind not in ('sale','purchase') then raise exception 'Choose customer collection or supplier payment';end if;
  new_date:=(p_data->>'expected_date')::date;if new_date is null or new_date<(now() at time zone 'Asia/Kolkata')::date then raise exception 'Choose an exact expected date today or later';end if;
  if length(coalesce(p_data->>'new_note',''))>300 then raise exception 'Note is too long';end if;
  source_document:=(p_data->>'document_id')::uuid;is_bundle:=coalesce((p_data->>'bundled')::boolean,false);
  select * into party from sahay.parties p where p.entity_id=p_entity and p.id=(p_data->>'party_id')::uuid and p.kind=case when expected_kind='sale' then 'customer' else 'supplier' end;
  if not found then raise exception 'Select a matching saved party';end if;
  if is_bundle then
   if not exists(select 1 from sahay.document_bundles b where b.entity_id=p_entity and b.id=source_document and b.party_id=party.id and b.kind=expected_kind) then raise exception 'Select a matching document';end if;
  else
   if not exists(select 1 from sahay.postings p where p.entity_id=p_entity and p.id=source_document and p.party_id=party.id and p.kind=expected_kind and not p.voided) or exists(select 1 from sahay.bundle_lines l where l.posting_id=source_document) then raise exception 'Select the whole matching document';end if;
  end if;
  select coalesce(sum(x.remaining),0),coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') into total,rows from (
   select p.id,p.amount-(select coalesce(sum(a.amount-a.refund_amount),0) from sahay.postings a where a.entity_id=p_entity and a.source_id=p.id and not a.voided and a.kind<>'reversal') remaining,d.due_date,d.expected_date,coalesce(d.note,'') note
   from sahay.postings p left join sahay.payment_dates d on d.posting_id=p.id and d.entity_id=p_entity
   where p.entity_id=p_entity and p.kind=expected_kind and not p.voided and (is_bundle and p.id in(select l.posting_id from sahay.bundle_lines l where l.entity_id=p_entity and l.bundle_id=source_document) or not is_bundle and p.id=source_document)
  ) x where x.remaining>0;
  if total<=0 then raise exception 'Document has no outstanding balance';end if;
  return jsonb_build_object('kind',k,'document_kind',expected_kind,'party_name',party.name,'document_id',source_document,'source_rows',rows,'outstanding',total,'total',total,'expected_date',new_date,'new_note',p_data->'new_note');
 end if;
 if (p_data->>'date')::date is distinct from (now() at time zone 'Asia/Kolkata')::date then raise exception 'Only settlement dated today is supported';end if;
 select * into acct from sahay.money_accounts a where a.entity_id=p_entity and a.id=(p_data->>'account_id')::uuid and a.kind=p_data->>'account';
 if not found then raise exception 'Select a saved matching money account';end if;
 select coalesce(sum(m.amount),0) into funds from sahay.money_entries m where m.entity_id=p_entity and m.account_id=acct.id;
 if k in ('settled_sale','settled_purchase') then
  if p_data->>'terms' is distinct from acct.kind then raise exception 'Settlement terms must match the selected account';end if;
  trade:=sahay.ai_trade_review(p_entity,p_data||jsonb_build_object('kind',case when k='settled_sale' then 'sale' else 'purchase' end,'terms','credit','due_date',p_data->>'date'));
  if k='settled_purchase' and (trade->>'total')::bigint>funds then raise exception 'Insufficient funds in the selected account';end if;
  return trade||jsonb_build_object('kind',k,'terms',acct.kind,'date',p_data->>'date','account_id',acct.id,'account_name',acct.name,'balance_before',funds);
 end if;
 select * into occ from sahay.expense_occurrences o where o.entity_id=p_entity and o.id=(p_data->>'occurrence_id')::uuid;
 if not found or occ.status<>'pending' then raise exception 'Occurrence is already paid, skipped or unavailable';end if;
 select * into plan from sahay.expense_plans p where p.entity_id=p_entity and p.id=occ.plan_id;
 if (p_data->>'amount') is null or (p_data->>'amount')!~'^[0-9]+$' then raise exception 'Enter an actual positive amount';end if;
 value:=(p_data->>'amount')::bigint;if value not between 1 and 1000000000000 then raise exception 'Amount outside supported range';end if;
 if value>funds then raise exception 'Insufficient funds in the selected account';end if;
 if length(coalesce(p_data->>'note',''))>300 then raise exception 'Note is too long';end if;
 return jsonb_build_object('kind',k,'occurrence_id',occ.id,'plan_name',plan.name,'category_id',plan.category_id,'category_name',(select c.name from sahay.expense_categories c where c.id=plan.category_id and c.entity_id=p_entity),'due_date',occ.due_date,'original_due_date',occ.original_due_date,'planned_amount',occ.amount,'total',value,'amount',value,'date',p_data->>'date','account_id',acct.id,'account_name',acct.name,'balance_before',funds,'note',coalesce(p_data->>'note',''));
end $$;

create or replace function public.sahay_ai_action(p_entity uuid,p_request uuid,p_action text,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare draft sahay.ai_sale_drafts;current_review jsonb;k text;result jsonb;record_id uuid;settlement uuid;row jsonb;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities en where en.id=p_entity for update;
 select * into draft from sahay.ai_sale_drafts d where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request for update;
 if not found then raise exception 'Transaction draft unavailable for this account';end if;
 k:=draft.data->>'kind';
 if k not in ('settled_sale','settled_purchase','expected_date','recurring_expense') or p_action='cancel' or draft.invoice_id is not null then return sahay.ai_action_before_operations(p_entity,p_request,p_action,p_version);end if;
 if draft.cancelled then raise exception 'This draft was cancelled or replaced';end if;
 if draft.created_at<now()-interval '24 hours' then raise exception 'Transaction draft expired. Prepare it again';end if;
 current_review:=sahay.ai_sale_review(p_entity,draft.data);
 if p_action='review' then
  update sahay.ai_sale_drafts d set review=current_review,version=d.version+1 where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request returning d.version into draft.version;
  return jsonb_build_object('request_id',p_request,'version',draft.version,'review',current_review);
 elsif p_action<>'confirm' then raise exception 'Unknown action';end if;
 if p_version is distinct from draft.version then raise exception 'Transaction review changed. Refresh the review';end if;
 if current_review is distinct from draft.review then raise exception 'Source data or balance changed. Refresh the review before confirming';end if;
 if k in ('settled_sale','settled_purchase') then
  record_id:=public.sahay_post_bundle(p_entity,p_request,(draft.data-'terms'-'account'-'account_id'-'date'-'due_date')||jsonb_build_object('kind',case when k='settled_sale' then 'sale' else 'purchase' end));
  settlement:=md5(p_request::text||'/assistant-settlement')::uuid;
  perform public.sahay_pay_bundle(p_entity,settlement,jsonb_build_object('id',record_id,'amount',current_review->'total','account',draft.data->>'account','account_id',draft.data->>'account_id'));
  result:=jsonb_build_object('kind',k,'record_id',record_id,'route',case when k='settled_sale' then 'invoice' else 'bill' end||'/view/'||record_id,'label',case when k='settled_sale' then 'Open paid invoice' else 'Open paid purchase bill' end,'text',case when k='settled_sale' then 'Sale and full receipt saved together.' else 'Purchase and full payment saved together.' end);
 elsif k='recurring_expense' then
  record_id:=public.sahay_expenses(p_entity,p_request,'pay',jsonb_build_object('id',draft.data->>'occurrence_id','amount',draft.data->'amount','account_id',draft.data->>'account_id','note',draft.data->>'note'));
  result:=jsonb_build_object('kind',k,'record_id',record_id,'route','expense/view/'||record_id,'label','Open paid recurring expense','text','Recurring expense paid. The occurrence is marked Paid and removed from pending forecast commitments.');
 else
  for row in select value from jsonb_array_elements(current_review->'source_rows') loop
   perform public.sahay_save_planning(p_entity,'dates',jsonb_build_object('id',row->>'id','due',row->>'due_date','expected',draft.data->>'expected_date','note',coalesce(draft.data->>'new_note',row->>'note','')));
  end loop;
  record_id:=p_request;
  result:=jsonb_build_object('kind',k,'record_id',draft.data->>'document_id','route',case when draft.data->>'document_kind'='sale' then 'invoice' else 'bill' end||'/view/'||(draft.data->>'document_id'),'label','Open source document','text','Expected payment date updated for the outstanding lines. The original due dates are unchanged; no receipt or payment was posted.');
 end if;
 update sahay.ai_sale_drafts d set invoice_id=record_id,action_result=result where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request;
 return jsonb_build_object('invoice_id',record_id,'result',result);
end $$;
create or replace function public.sahay_assistant_capabilities(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return jsonb_build_object('version',3,'can_write',exists(select 1 from sahay.memberships m join sahay.entities e on e.organisation_id=m.organisation_id where e.id=p_entity and m.user_id=auth.uid() and m.role in ('Owner','Staff')),'actions',jsonb_build_array('sale','purchase','expense','receipt','payment','recurring_expense','expected_date'));end $$;
revoke all on function sahay.ai_sale_review(uuid,jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
