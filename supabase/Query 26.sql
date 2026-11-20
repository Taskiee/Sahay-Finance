begin;
-- Phase 4. Run after Query 25. Reviews rehearse production actions in a rolled-back
-- subtransaction. Confirm rechecks under the business lock and commits all steps together.
do $$declare d text;begin
 if to_regprocedure('sahay.ai_review_before_corrections(uuid,jsonb)') is not null then raise exception 'Query 26 is already applied. Refresh the website';end if;
 select pg_get_functiondef('sahay.ai_sale_review(uuid,jsonb)'::regprocedure) into d;execute replace(d,'sahay.ai_sale_review','sahay.ai_review_before_corrections');
 select pg_get_functiondef('public.sahay_ai_action(uuid,uuid,text,integer)'::regprocedure) into d;execute replace(d,'public.sahay_ai_action','sahay.ai_action_before_corrections');
 select pg_get_functiondef('public.sahay_finance_snapshot(uuid)'::regprocedure) into d;execute replace(d,'public.sahay_finance_snapshot','sahay.finance_before_corrections');
end $$;
create table sahay.due_date_corrections(
 id uuid primary key default gen_random_uuid(),entity_id uuid not null references sahay.entities,
 document_id uuid not null,posting_id uuid not null,user_id uuid not null,
 old_due date,new_due date not null,reason text not null,created_at timestamptz not null default now(),
 foreign key(entity_id,posting_id) references sahay.postings(entity_id,id)
);
alter table sahay.due_date_corrections enable row level security;

create function sahay.ai_correction_apply(p_entity uuid,p_data jsonb) returns jsonb language plpgsql volatile set search_path='' as $$
declare p sahay.postings;d sahay.payment_dates;ids uuid[];doc uuid:=(p_data->>'document_id')::uuid;reason text:=btrim(p_data->>'reason');result uuid;kind text;route text;
begin
 if (p_data->>'date')::date is distinct from (now() at time zone 'Asia/Kolkata')::date then raise exception 'Prepare a correction dated today';end if;
 if reason is null or length(reason) not between 3 and 300 then raise exception 'Enter a correction reason of 3–300 characters';end if;
 if exists(select 1 from sahay.document_bundles b where b.entity_id=p_entity and b.id=doc) then
  if (p_data->>'bundled')::boolean is distinct from true then raise exception 'Select the whole invoice/bill';end if;
  select array_agg(l.posting_id order by l.position) into ids from sahay.bundle_lines l where l.entity_id=p_entity and l.bundle_id=doc;
 else
  if (p_data->>'bundled')::boolean is distinct from false or exists(select 1 from sahay.bundle_lines l where l.entity_id=p_entity and l.posting_id=doc) then raise exception 'Select the whole invoice/bill';end if;ids:=array[doc];
 end if;
 if coalesce(cardinality(ids),0)=0 then raise exception 'Source document unavailable';end if;
 foreach result in array ids loop
  select * into p from sahay.postings x where x.entity_id=p_entity and x.id=result and not x.voided and x.kind<>'reversal';
  if not found then raise exception 'Source is unavailable or already reversed';end if;kind:=p.kind;
  if p_data->>'kind'='reverse_entry' then
   -- Reversing a converted invoice would otherwise leave fulfilled source quantities
   -- consumed. Keep the existing conversion allocation intact; use an original return.
   if exists(select 1 from sahay.trade_fulfilments f where f.entity_id=p_entity and (f.target_bundle_id=doc)) then raise exception 'Linked converted documents require an original-document return; their fulfilment cannot be reversed here';end if;
   perform public.sahay_void_posting(p_entity,p.id,reason);
  elsif p_data->>'kind'='issued_due_date' then
   if p.kind not in ('sale','purchase') then raise exception 'Choose an invoice or bill';end if;
   if p.amount<=(select coalesce(sum(a.amount-a.refund_amount),0) from sahay.postings a where a.entity_id=p_entity and a.source_id=p.id and not a.voided and a.kind<>'reversal') then raise exception 'Issued due dates can change only on wholly outstanding document lines; choose an open document';end if;
   if nullif(p_data->>'due_date','') is null then raise exception 'Provide an exact new due date';end if;
   select * into d from sahay.payment_dates x where x.entity_id=p_entity and x.posting_id=p.id;
   if d.due_date is not distinct from (p_data->>'due_date')::date then raise exception 'The issued due date is already set to that date';end if;
   insert into sahay.due_date_corrections(entity_id,document_id,posting_id,user_id,old_due,new_due,reason) values(p_entity,doc,p.id,auth.uid(),d.due_date,(p_data->>'due_date')::date,reason);
   perform public.sahay_save_planning(p_entity,'dates',jsonb_build_object('id',p.id,'due',p_data->>'due_date','expected',d.expected_date,'note',coalesce(d.note,'')));
  else raise exception 'Unsupported correction';end if;
 end loop;
 route:=case kind when 'sale' then 'invoice' when 'purchase' then 'bill' when 'expense' then 'expense' else null end;
 return jsonb_build_object('kind',p_data->>'kind','record_id',doc,'route',case when route is null then 'reports/Correction%20History' else route||'/view/'||doc end,'label','Open corrected record','text',case when p_data->>'kind'='reverse_entry' then 'Entry reversed with a reason. Original records remain in correction history.' else 'Issued due date changed with an audit trail. Expected dates, money and original posting amounts are unchanged.' end);
end $$;

create function sahay.ai_phase4_step(p_entity uuid,p_request uuid,p_data jsonb,p_review jsonb) returns jsonb language plpgsql volatile set search_path='' as $$
declare result jsonb;current_review jsonb;
begin
 if p_data->>'kind' in ('reverse_entry','issued_due_date') then return sahay.ai_correction_apply(p_entity,p_data);end if;
 if coalesce(p_data->>'kind','') not in ('sale','purchase','partial_sale','partial_purchase','settled_sale','settled_purchase','expense','receipt','payment','transfer') then raise exception 'Unsupported combined-task step';end if;
 current_review:=sahay.ai_sale_review(p_entity,p_data);
 if (current_review||jsonb_build_object('kind',p_data->>'kind')) is distinct from (p_review||jsonb_build_object('kind',p_data->>'kind')) then raise exception 'Step review changed';end if;
 insert into sahay.ai_requests(entity_id,user_id,request_id,fingerprint,status,result) values(p_entity,auth.uid(),p_request,repeat('0',64),'complete','{}');
 insert into sahay.ai_sale_drafts(entity_id,user_id,request_id,data,review) values(p_entity,auth.uid(),p_request,p_data,current_review);
 result:=sahay.ai_action_before_corrections(p_entity,p_request,'confirm',1);
 return result->'result';
end $$;

create or replace function sahay.ai_sale_review(p_entity uuid,p_data jsonb) returns jsonb language plpgsql volatile set search_path='' as $$
declare k text:=p_data->>'kind';r jsonb;row jsonb;step jsonb;reviews jsonb:='[]';before_state jsonb;after_state jsonb;source_rows jsonb;parties jsonb;doc uuid;idx integer:=0;seen uuid[]:=array[]::uuid[];req uuid;message text;
begin
 if k is null or k not in ('workflow','reverse_entry','issued_due_date') then return sahay.ai_review_before_corrections(p_entity,p_data);end if;
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities e where e.id=p_entity for update;
 if k='workflow' then
  if (p_data->>'date')::date is distinct from (now() at time zone 'Asia/Kolkata')::date then raise exception 'Prepare a combined task dated today';end if;
  if jsonb_typeof(p_data->'steps') is distinct from 'array' or jsonb_array_length(p_data->'steps') not between 2 and 5 then raise exception 'Use 2–5 ordered steps';end if;
  begin
   for row in select value from jsonb_array_elements(p_data->'steps') loop
    idx:=idx+1;step:=row->'data';req:=(row->>'request_id')::uuid;
    if req is null or req=any(seen) then raise exception 'Use distinct valid step requests';end if;seen:=array_append(seen,req);
    if coalesce(step->>'kind','') not in ('sale','purchase','partial_sale','partial_purchase','settled_sale','settled_purchase','expense','receipt','payment','transfer','reverse_entry','issued_due_date') then raise exception 'Unsupported combined-task step';end if;
    r:=sahay.ai_sale_review(p_entity,step);reviews:=reviews||jsonb_build_array(r||jsonb_build_object('kind',step->>'kind'));
    perform sahay.ai_phase4_step(p_entity,req,step,r);
   end loop;
   raise exception using errcode='P4004',message='rollback rehearsal';
  exception when sqlstate 'P4004' then null;
   when others then get stacked diagnostics message=message_text;raise exception 'Step %: %. No steps saved',idx,message;
  end;
  return jsonb_build_object('kind',k,'date',p_data->>'date','steps',reviews);
 end if;
 doc:=(p_data->>'document_id')::uuid;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'kind',p.kind,'party_id',p.party_id,'item_id',p.item_id,'units',p.units,'amount',p.amount,'cost',p.cost,'created_at',p.created_at,'due_date',d.due_date,'expected_date',d.expected_date,'note',d.note) order by p.id),'[]') into source_rows from sahay.postings p left join sahay.payment_dates d on d.posting_id=p.id and d.entity_id=p_entity where p.entity_id=p_entity and (p.id=doc or exists(select 1 from sahay.bundle_lines l where l.entity_id=p_entity and l.bundle_id=doc and l.posting_id=p.id));
 before_state:=jsonb_build_object('balances',public.sahay_accounting_snapshot(p_entity)->'balances','accounts',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'balance',(select coalesce(sum(m.amount),0) from sahay.money_entries m where m.entity_id=p_entity and m.account_id=a.id)) order by a.id),'[]') from sahay.money_accounts a where a.entity_id=p_entity),'stock',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'units',i.units,'value',i.value_paise) order by i.id),'[]') from sahay.items i where i.entity_id=p_entity and i.id in(select (x->>'item_id')::uuid from jsonb_array_elements(source_rows) x)));
 begin
  perform sahay.ai_correction_apply(p_entity,p_data);
  after_state:=jsonb_build_object('balances',public.sahay_accounting_snapshot(p_entity)->'balances','accounts',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'balance',(select coalesce(sum(m.amount),0) from sahay.money_entries m where m.entity_id=p_entity and m.account_id=a.id)) order by a.id),'[]') from sahay.money_accounts a where a.entity_id=p_entity),'stock',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'units',i.units,'value',i.value_paise) order by i.id),'[]') from sahay.items i where i.entity_id=p_entity and i.id in(select (x->>'item_id')::uuid from jsonb_array_elements(source_rows) x)));
  raise exception using errcode='P4004',message='rollback rehearsal';
 exception when sqlstate 'P4004' then null;end;
 return jsonb_build_object('kind',k,'document_id',doc,'date',p_data->>'date','reason',p_data->>'reason','new_due',p_data->>'due_date','source_rows',source_rows,'before',before_state,'after',after_state);
end $$;

create or replace function public.sahay_ai_action(p_entity uuid,p_request uuid,p_action text,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare draft sahay.ai_sale_drafts;r jsonb;k text;result jsonb;results jsonb:='[]';row jsonb;idx integer:=0;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities e where e.id=p_entity for update;
 select * into draft from sahay.ai_sale_drafts d where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request for update;
 if not found then raise exception 'Transaction draft unavailable for this account';end if;k:=draft.data->>'kind';
 if k not in ('workflow','reverse_entry','issued_due_date') or p_action='cancel' or draft.invoice_id is not null then return sahay.ai_action_before_corrections(p_entity,p_request,p_action,p_version);end if;
 if draft.cancelled then raise exception 'This draft was cancelled or replaced';end if;
 if draft.created_at<now()-interval '24 hours' then raise exception 'Transaction draft expired. Prepare it again';end if;
 r:=sahay.ai_sale_review(p_entity,draft.data);
 if p_action='review' then update sahay.ai_sale_drafts d set review=r,version=d.version+1 where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request returning d.version into draft.version;return jsonb_build_object('request_id',p_request,'version',draft.version,'review',r);end if;
 if p_action<>'confirm' then raise exception 'Unknown action';end if;
 if p_version is distinct from draft.version or r is distinct from draft.review then raise exception 'Source data or balances changed. Refresh the review before confirming';end if;
 if k='workflow' then
  for row in select value from jsonb_array_elements(draft.data->'steps') loop
   results:=results||jsonb_build_array(sahay.ai_phase4_step(p_entity,(row->>'request_id')::uuid,row->'data',r->'steps'->idx));idx:=idx+1;
  end loop;
  result:=jsonb_build_object('kind',k,'record_id',p_request,'route','reports/All%20Transactions','label','Open transactions','steps',results,'text','All reviewed steps saved together. Retry returns these same results without reposting.');
 else result:=sahay.ai_correction_apply(p_entity,draft.data);end if;
 update sahay.ai_sale_drafts d set invoice_id=p_request,action_result=result where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request;
 return jsonb_build_object('invoice_id',p_request,'result',result);
end $$;
create or replace function public.sahay_finance_snapshot(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return sahay.finance_before_corrections(p_entity)||jsonb_build_object('due_date_corrections',coalesce((select jsonb_agg(to_jsonb(d) order by created_at,id) from sahay.due_date_corrections d where d.entity_id=p_entity),'[]'));end $$;
create or replace function public.sahay_assistant_capabilities(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return jsonb_build_object('version',6,'can_write',exists(select 1 from sahay.memberships m join sahay.entities e on e.organisation_id=m.organisation_id where e.id=p_entity and m.user_id=auth.uid() and m.role in ('Owner','Staff')),'phase1',true,'phase2',true,'phase4',true);end $$;
-- Preserve the date-change audit in portable backups. Existing backups without it remain valid.
do $backup$declare definition text;addition text;begin
 select pg_get_functiondef('public.sahay_backup(uuid)'::regprocedure) into definition;execute replace(definition,'public.sahay_backup','sahay.backup_before_corrections');
 select pg_get_functiondef('public.sahay_restore_backup(uuid,uuid,jsonb)'::regprocedure) into definition;
 if position('insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);' in definition)=0 then raise exception 'Unexpected backup restore definition';end if;
 addition:=$restore$
 if p_backup ? 'due_date_corrections' then
  if jsonb_typeof(p_backup->'due_date_corrections') is distinct from 'array' then raise exception 'Invalid date correction history';end if;
  for row in select value from jsonb_array_elements(p_backup->'due_date_corrections') loop
   if not mapping ? (row->>'posting_id') or not mapping ? (row->>'document_id') or length(btrim(coalesce(row->>'reason',''))) not between 3 and 300 then raise exception 'Invalid date correction reference/reason';end if;
   if not exists(select 1 from sahay.postings p where p.entity_id=restored and p.id=(mapping->>(row->>'posting_id'))::uuid and p.kind in ('sale','purchase') and ((mapping->>(row->>'document_id'))::uuid=p.id or exists(select 1 from sahay.bundle_lines l where l.entity_id=restored and l.bundle_id=(mapping->>(row->>'document_id'))::uuid and l.posting_id=p.id))) then raise exception 'Invalid dated invoice/bill';end if;
   insert into sahay.due_date_corrections(entity_id,document_id,posting_id,user_id,old_due,new_due,reason,created_at) values(restored,(mapping->>(row->>'document_id'))::uuid,(mapping->>(row->>'posting_id'))::uuid,(row->>'user_id')::uuid,(row->>'old_due')::date,(row->>'new_due')::date,row->>'reason',(row->>'created_at')::timestamptz);
  end loop;
 end if;
 $restore$;
 definition:=replace(definition,'insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);',addition||'insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);');execute definition;
end $backup$;
create or replace function public.sahay_backup(p_entity uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin return sahay.backup_before_corrections(p_entity)||jsonb_build_object('due_date_corrections',coalesce((select jsonb_agg(to_jsonb(d) order by created_at,id) from sahay.due_date_corrections d where d.entity_id=p_entity),'[]'));end $$;
revoke all on function sahay.backup_before_corrections(uuid) from public,anon,authenticated;
revoke all on function sahay.ai_review_before_corrections(uuid,jsonb),sahay.ai_action_before_corrections(uuid,uuid,text,integer),sahay.finance_before_corrections(uuid),sahay.ai_correction_apply(uuid,jsonb),sahay.ai_phase4_step(uuid,uuid,jsonb,jsonb),sahay.ai_sale_review(uuid,jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
