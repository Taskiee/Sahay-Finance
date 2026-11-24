begin;
-- Run once after Query 28. Adds reviewed dated trades; existing entries remain unchanged.
do $$begin
 if to_regprocedure('public.sahay_conversation_draft(uuid,uuid)') is null then raise exception 'Apply Query 28 first';end if;
 if to_regprocedure('sahay.ai_review_before_dated(uuid,jsonb)') is not null then raise exception 'Query 29 is already applied';end if;
end $$;
alter table sahay.postings add column recorded_at timestamptz not null default now();
update sahay.postings set recorded_at=created_at;
alter table sahay.document_bundles add column recorded_at timestamptz not null default now();
update sahay.document_bundles set recorded_at=created_at;
do $$declare d text;begin
 select pg_get_functiondef('sahay.ai_sale_review(uuid,jsonb)'::regprocedure) into d;execute replace(d,'sahay.ai_sale_review','sahay.ai_review_before_dated');
 select pg_get_functiondef('public.sahay_ai_action(uuid,uuid,text,integer)'::regprocedure) into d;execute replace(d,'public.sahay_ai_action','sahay.ai_action_before_dated');
end $$;

create function sahay.dated_stamp(d date) returns timestamptz language sql stable set search_path='' as $$
 select case when d=(now() at time zone 'Asia/Kolkata')::date then now() else (d+time '23:59:59') at time zone 'Asia/Kolkata' end;
$$;
create or replace function sahay.ai_sale_review(p_entity uuid,p_data jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare d date;pd date;due date;k text:=p_data->>'trade_kind';terms text:=p_data->>'terms';r jsonb;line jsonb;acct sahay.money_accounts;paid bigint:=0;funds bigint:=0;lowest numeric;
begin
 if p_data->>'kind' is distinct from 'dated_trade' then return sahay.ai_review_before_dated(p_entity,p_data);end if;
 perform sahay.require_editor(p_entity);
 if exists(select 1 from jsonb_object_keys(p_data) key where key not in ('kind','trade_kind','date','payment_date','due_date','terms','party_id','lines','account','account_id','paid_amount')) then raise exception 'Unsupported transaction fields; no tax or extra amounts are discarded';end if;
 if terms<>'partial' and p_data->>'paid_amount' is not null then raise exception 'A paid amount is supplied only for partial settlement';end if;
 d:=(p_data->>'date')::date;pd:=nullif(p_data->>'payment_date','')::date;due:=nullif(p_data->>'due_date','')::date;
 if k is null or k not in ('sale','purchase') or terms is null or terms not in ('cash','bank','credit','partial') or d is null or d>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Select a valid transaction type, settlement and date no later than today';end if;
 if terms in ('credit','partial') and (due is null or due<d) then raise exception 'The unpaid amount needs a due date on or after the transaction date';end if;
 if terms in ('cash','bank') and due is not null then raise exception 'A fully paid transaction must not have a payment due date';end if;
 if terms='credit' and (pd is not null or p_data->>'account_id' is not null) then raise exception 'An unpaid credit transaction must not include a payment';end if;
 -- Reuse all party/item/quantity/price/stock validation, then restore the actual historical due date.
 r:=sahay.ai_trade_review(p_entity,(p_data-'kind'-'terms')||jsonb_build_object('kind',k,'terms','credit','due_date',greatest(coalesce(due,d),(now() at time zone 'Asia/Kolkata')::date)));
 if d<(now() at time zone 'Asia/Kolkata')::date then
  for line in select value from jsonb_array_elements(r->'lines') loop
   if exists(select 1 from sahay.postings p where p.entity_id=p_entity and p.item_id=(line->>'item_id')::uuid and p.created_at>sahay.dated_stamp(d)) then
    raise exception 'Cannot backdate %: later stock movements exist. Chronological inventory recosting is required; no dates or costs were changed',line->>'name';
   end if;
  end loop;
 end if;
 if terms<>'credit' then
  if pd is null or pd<d or pd>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Payment date must be on or after the transaction date and no later than today';end if;
  select * into acct from sahay.money_accounts where entity_id=p_entity and id=(p_data->>'account_id')::uuid and kind=p_data->>'account';
  if not found or terms in ('cash','bank') and terms<>acct.kind then raise exception 'Select a matching saved cash/bank account';end if;
  paid:=case when terms='partial' then (p_data->>'paid_amount')::bigint else (r->>'total')::bigint end;
  if paid is null or paid<=0 or paid>(r->>'total')::bigint or terms='partial' and paid>=(r->>'total')::bigint then raise exception 'Enter a valid paid amount below the total for partial settlement';end if;
  if pd<(now() at time zone 'Asia/Kolkata')::date and exists(select 1 from sahay.money_statements where entity_id=p_entity and account_id=acct.id and statement_date>=pd) then raise exception 'Historical payment affects a saved reconciliation statement. Review reconciliation before adding this entry';end if;
  select coalesce(sum(m.amount),0) into funds from sahay.money_entries m join sahay.postings p on p.id=m.posting_id where m.entity_id=p_entity and m.account_id=acct.id and p.created_at<=sahay.dated_stamp(pd);
  if k='purchase' then
   if funds<paid then raise exception 'Insufficient funds on the requested payment date';end if;
   select min(balance) into lowest from (select sum(m.amount) over(order by p.created_at,p.id) balance,p.created_at from sahay.money_entries m join sahay.postings p on p.id=m.posting_id where m.entity_id=p_entity and m.account_id=acct.id) t where created_at>sahay.dated_stamp(pd);
   if lowest is not null and lowest<paid then raise exception 'Historical payment would make a later account balance negative';end if;
  end if;
 end if;
 return (r-'kind'-'terms'-'due_date')||jsonb_build_object('kind','dated_trade','trade_kind',k,'terms',terms,'date',d,'payment_date',pd,'due_date',case when terms in ('credit','partial') then due else null end,'paid_amount',paid,'account_id',acct.id,'account_name',acct.name,'account',acct.kind,'balance_on_payment_date',funds);
end $$;

create or replace function public.sahay_ai_action(p_entity uuid,p_request uuid,p_action text,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare draft sahay.ai_sale_drafts;r jsonb;result jsonb;record_id uuid;settlement uuid;line record;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities e where e.id=p_entity for update;
 select * into draft from sahay.ai_sale_drafts a where a.entity_id=p_entity and a.user_id=auth.uid() and a.request_id=p_request for update;
 if not found then raise exception 'Transaction draft unavailable for this account';end if;
 if draft.data->>'kind' is distinct from 'dated_trade' then return sahay.ai_action_before_dated(p_entity,p_request,p_action,p_version);end if;
 if draft.invoice_id is not null then return jsonb_build_object('invoice_id',draft.invoice_id,'result',draft.action_result);end if;
 if p_action='cancel' then update sahay.ai_sale_drafts set cancelled=true where entity_id=p_entity and user_id=auth.uid() and request_id=p_request;return '{"cancelled":true}';end if;
 if draft.cancelled then raise exception 'This draft was cancelled or replaced';end if;
 if draft.created_at<now()-interval '24 hours' then raise exception 'Transaction draft expired. Prepare it again';end if;
 r:=sahay.ai_sale_review(p_entity,draft.data);
 if p_action='review' then update sahay.ai_sale_drafts set review=r,version=version+1 where entity_id=p_entity and user_id=auth.uid() and request_id=p_request returning version into draft.version;return jsonb_build_object('request_id',p_request,'version',draft.version,'review',r);end if;
 if p_action<>'confirm' or p_version is distinct from draft.version then raise exception 'Refresh the review and explicitly confirm the entry';end if;
 if r is distinct from draft.review then raise exception 'Stock, balances or source data changed. Refresh the review before confirming';end if;
 record_id:=public.sahay_post_bundle(p_entity,p_request,jsonb_build_object('kind',r->>'trade_kind','party_id',r->>'party_id','lines',draft.data->'lines'));
 update sahay.document_bundles set created_at=sahay.dated_stamp((r->>'date')::date) where entity_id=p_entity and id=record_id;
 update sahay.postings set created_at=sahay.dated_stamp((r->>'date')::date) where entity_id=p_entity and id in(select posting_id from sahay.bundle_lines where entity_id=p_entity and bundle_id=record_id);
 if r->>'terms' in ('credit','partial') then
  insert into sahay.payment_dates(entity_id,posting_id,due_date) select p_entity,posting_id,(r->>'due_date')::date from sahay.bundle_lines where entity_id=p_entity and bundle_id=record_id;
 end if;
 if (r->>'paid_amount')::bigint>0 then
  settlement:=md5(p_request::text||'/dated-payment')::uuid;
  perform public.sahay_pay_bundle(p_entity,settlement,jsonb_build_object('id',record_id,'amount',r->'paid_amount','account',r->>'account','account_id',r->>'account_id'));
  for line in select position from sahay.bundle_lines where entity_id=p_entity and bundle_id=record_id loop
   update sahay.postings set created_at=sahay.dated_stamp((r->>'payment_date')::date) where entity_id=p_entity and request_id=md5(settlement::text||'/'||line.position)::uuid;
  end loop;
 end if;
 perform sahay.validate_money(p_entity);
 result:=jsonb_build_object('kind',r->>'trade_kind','record_id',record_id,'route',case when r->>'trade_kind'='sale' then 'invoice' else 'bill' end||'/view/'||record_id,'label','Open saved document','text','Document saved on the reviewed transaction date. Payment, if any, uses its separately reviewed date.');
 update sahay.ai_sale_drafts set invoice_id=record_id,action_result=result where entity_id=p_entity and user_id=auth.uid() and request_id=p_request;
 return jsonb_build_object('invoice_id',record_id,'result',result);
end $$;

-- Preserve actual recording timestamps in backups, including after IDs are remapped on restore.
do $restore_patch$declare d text;addition text;begin
 select pg_get_functiondef('public.sahay_restore_backup(uuid,uuid,jsonb)'::regprocedure) into d;
 if position('insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);' in d)=0 then raise exception 'Unexpected restore definition';end if;
 addition:=$code$
 for row in select value from jsonb_array_elements(p_backup->'postings') loop
  update sahay.postings set recorded_at=coalesce((row->>'recorded_at')::timestamptz,(row->>'created_at')::timestamptz) where entity_id=restored and id=(mapping->>(row->>'id'))::uuid;
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'bundles','[]')) loop
  update sahay.document_bundles set recorded_at=coalesce((row->>'recorded_at')::timestamptz,(row->>'created_at')::timestamptz) where entity_id=restored and id=(mapping->>(row->>'id'))::uuid;
 end loop;
 $code$;
 execute replace(d,'insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);',addition||'insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);');
end $restore_patch$;
-- A short multi-turn clarification must fit inside the app burst allowance.
-- Daily 100-attempt allowance, shared locking/cache, and Groq's own limits are unchanged.
do $$declare d text;signature text;begin
 foreach signature in array array['sahay.ai_request_before_assistant(uuid,uuid,text,text,uuid,jsonb)','sahay.ai_read_request_base(uuid,uuid,text,text,uuid,jsonb)'] loop
  select pg_get_functiondef(signature::regprocedure) into d;
  if position(')>=3 then raise exception' in d)=0 then raise exception 'Unexpected request limit definition';end if;
  execute replace(d,')>=3 then raise exception',')>=12 then raise exception');
 end loop;
end $$;
create or replace function public.sahay_assistant_capabilities(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return jsonb_build_object('version',9,'business_name',(select name from sahay.entities where id=p_entity),'can_write',exists(select 1 from sahay.memberships m join sahay.entities e on e.organisation_id=m.organisation_id where e.id=p_entity and m.user_id=auth.uid() and m.role in ('Owner','Staff')),'phase1',true,'phase2',true,'phase4',true,'attachments',true,'conversation',true,'historical_trade',true,'burst_per_minute',12);end $$;
revoke all on function sahay.ai_review_before_dated(uuid,jsonb),sahay.ai_action_before_dated(uuid,uuid,text,integer),sahay.dated_stamp(date),sahay.ai_sale_review(uuid,jsonb) from public,anon,authenticated;
revoke all on function public.sahay_ai_action(uuid,uuid,text,integer) from public,anon;
grant execute on function public.sahay_ai_action(uuid,uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
