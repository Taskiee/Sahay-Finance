begin;
-- Phase 5. Run once after Query 26. Raw files/full extracted text are not stored.
do $$declare d text;begin
 if to_regprocedure('sahay.ai_review_before_attachments(uuid,jsonb)') is not null then raise exception 'Query 27 is already applied. Refresh the website';end if;
 select pg_get_functiondef('sahay.ai_sale_review(uuid,jsonb)'::regprocedure) into d;execute replace(d,'sahay.ai_sale_review','sahay.ai_review_before_attachments');
 select pg_get_functiondef('public.sahay_ai_action(uuid,uuid,text,integer)'::regprocedure) into d;execute replace(d,'public.sahay_ai_action','sahay.ai_action_before_attachments');
 select pg_get_functiondef('public.sahay_finance_snapshot(uuid)'::regprocedure) into d;execute replace(d,'public.sahay_finance_snapshot','sahay.finance_before_attachments');
 select pg_get_functiondef('public.sahay_backup(uuid)'::regprocedure) into d;execute replace(d,'public.sahay_backup','sahay.backup_before_attachments');
end $$;
create table sahay.attachment_entries(
 entity_id uuid not null references sahay.entities,source_hash text not null,source jsonb not null,
 entry_kind text not null,party_id uuid,record_id uuid not null,document_key text,
 confirmed_by uuid not null,confirmed_at timestamptz not null default now(),
 primary key(entity_id,source_hash),unique(entity_id,document_key),
 foreign key(entity_id,party_id) references sahay.parties(entity_id,id)
);
alter table sahay.attachment_entries enable row level security;
create function sahay.ai_attachment_source(s jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare e jsonb;
begin
 if jsonb_typeof(s) is distinct from 'object' or octet_length(s::text)>16000 then raise exception 'Invalid attachment source';end if;
 if exists(select 1 from jsonb_object_keys(s) k where k not in ('name','sha256','text_hash','ocr','document_number','document_date','total','currency','tax','evidence','post_today_confirmed')) or jsonb_typeof(s->'ocr') is distinct from 'boolean' or jsonb_typeof(s->'post_today_confirmed') is distinct from 'boolean' then raise exception 'Invalid attachment metadata fields';end if;
 if coalesce(s->>'sha256','')!~'^[a-f0-9]{64}$' or coalesce(s->>'text_hash','')!~'^[a-f0-9]{64}$' or coalesce(s->>'name','')!~*'^.{1,200}\.(pdf|png|jpg|jpeg|xlsx|docx)$' then raise exception 'Invalid attachment identity';end if;
 if s->>'currency' is distinct from 'INR' or s->>'tax' is distinct from '0' then raise exception 'Only INR tax-free source documents are supported';end if;
 if coalesce(s->>'total','')!~'^[0-9]+$' or (s->>'total')::bigint not between 1 and 1000000000000 then raise exception 'Enter a positive printed source total';end if;
 if s->>'document_date' is null or length(s->>'document_date')<>10 or (s->>'document_date')::date is null then raise exception 'Enter the original source date';end if;
 if length(coalesce(s->>'document_number',''))>120 then raise exception 'Source reference is too long';end if;
 if jsonb_typeof(s->'evidence') is distinct from 'array' or jsonb_array_length(s->'evidence') not between 1 and 48 then raise exception 'Source excerpts are required';end if;
 for e in select value from jsonb_array_elements(s->'evidence') loop
  if jsonb_typeof(e) is distinct from 'object' or coalesce(e->>'origin','') not in ('file','user') or length(coalesce(e->>'field','')) not between 1 and 100 or length(coalesce(e->>'reference','')) not between 1 and 150 or length(coalesce(e->>'quote','')) not between 1 and 240 then raise exception 'Invalid source excerpt';end if;
 end loop;
 return s;
end $$;
create function sahay.ai_attachment_key(s jsonb,k text,p uuid) returns text language sql immutable set search_path='' as $$
 select case when k in ('sale','purchase','partial_sale','partial_purchase','settled_sale','settled_purchase') and p is not null and nullif(btrim(s->>'document_number'),'') is not null then case when k like '%purchase' then 'purchase' else 'sale' end||'/'||p::text||'/'||(s->>'document_date')||'/'||lower(regexp_replace(btrim(s->>'document_number'),'\s+',' ','g')) end
$$;
create function public.sahay_attachment_status(p_entity uuid,p_hash text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare row sahay.attachment_entries;
begin perform sahay.require_member(p_entity);if coalesce(p_hash,'')!~'^[a-f0-9]{64}$' then raise exception 'Invalid file hash';end if;select * into row from sahay.attachment_entries a where a.entity_id=p_entity and a.source_hash=p_hash;return jsonb_build_object('posted',found,'record_id',row.record_id);end $$;

create function public.sahay_attachment_sources(p_entity uuid,p_record uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return coalesce((select jsonb_agg(to_jsonb(a) order by confirmed_at,source_hash) from sahay.attachment_entries a where a.entity_id=p_entity and a.record_id=p_record),'[]');end $$;
create index on sahay.attachment_entries(entity_id,record_id);

create or replace function sahay.ai_sale_review(p_entity uuid,p_data jsonb) returns jsonb language plpgsql volatile set search_path='' as $$
declare s jsonb;r jsonb;entry jsonb:=p_data->'entry';key text;
begin
 if p_data->>'kind' is distinct from 'attachment_entry' then return sahay.ai_review_before_attachments(p_entity,p_data);end if;
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities e where e.id=p_entity for update;
 if (p_data->>'date')::date is distinct from (now() at time zone 'Asia/Kolkata')::date then raise exception 'Prepare attachment entries dated today';end if;
 s:=sahay.ai_attachment_source(p_data->'source');
 if (s->>'document_date')::date>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Future source dates cannot be posted today';end if;
 if (s->>'document_date')::date is distinct from (p_data->>'date')::date and s->>'post_today_confirmed' is distinct from 'true' then raise exception 'Explicitly confirm posting today while retaining the original source date';end if;
 if coalesce(entry->>'kind','') not in ('sale','purchase','partial_sale','partial_purchase','settled_sale','settled_purchase','expense','receipt','payment') then raise exception 'Unsupported attachment entry';end if;
 key:=sahay.ai_attachment_key(s,entry->>'kind',(entry->>'party_id')::uuid);
 if exists(select 1 from sahay.attachment_entries a where a.entity_id=p_entity and (a.source_hash=s->>'sha256' or key is not null and a.document_key=key)) then raise exception 'This file or source document has already been posted. Open its saved entry';end if;
 r:=sahay.ai_review_before_attachments(p_entity,entry);
 if (r->>'total')::bigint is distinct from (s->>'total')::bigint then raise exception 'Prepared total does not reconcile to the printed source total';end if;
 return jsonb_build_object('kind','attachment_entry','date',p_data->>'date','source',s,'entry',r||jsonb_build_object('kind',entry->>'kind'));
end $$;
create or replace function public.sahay_ai_action(p_entity uuid,p_request uuid,p_action text,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare draft sahay.ai_sale_drafts;r jsonb;result jsonb;s jsonb;entry jsonb;record_id uuid;step_request uuid;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities e where e.id=p_entity for update;
 select * into draft from sahay.ai_sale_drafts d where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request for update;
 if not found then raise exception 'Transaction draft unavailable for this account';end if;
 if draft.data->>'kind' is distinct from 'attachment_entry' or p_action='cancel' or draft.invoice_id is not null then return sahay.ai_action_before_attachments(p_entity,p_request,p_action,p_version);end if;
 if draft.cancelled then raise exception 'This draft was cancelled or replaced';end if;
 if draft.created_at<now()-interval '24 hours' then raise exception 'Transaction draft expired. Prepare it again';end if;
 r:=sahay.ai_sale_review(p_entity,draft.data);
 if p_action='review' then update sahay.ai_sale_drafts d set review=r,version=d.version+1 where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request returning d.version into draft.version;return jsonb_build_object('request_id',p_request,'version',draft.version,'review',r);end if;
 if p_action<>'confirm_attachment' then raise exception 'Check the attachment source and explicitly confirm the attachment entry';end if;
 if p_version is distinct from draft.version or r is distinct from draft.review then raise exception 'Source data or balances changed. Refresh the review before confirming';end if;
 s:=r->'source';entry:=draft.data->'entry';step_request:=md5(p_request::text||'/attachment-entry')::uuid;
 result:=sahay.ai_phase4_step(p_entity,step_request,entry,r->'entry');
 record_id:=case when entry->>'kind' in ('receipt','payment') then (entry->>'document_id')::uuid else (result->>'record_id')::uuid end;
 insert into sahay.attachment_entries(entity_id,source_hash,source,entry_kind,party_id,record_id,document_key,confirmed_by) values(p_entity,s->>'sha256',s,entry->>'kind',(entry->>'party_id')::uuid,record_id,sahay.ai_attachment_key(s,entry->>'kind',(entry->>'party_id')::uuid),auth.uid());
 result:=result||jsonb_build_object('kind','attachment_entry','record_id',record_id,'source_name',s->>'name','text','Reviewed attachment entry saved. Source excerpts and file identity were retained; the original file was not uploaded to the database.');
 update sahay.ai_sale_drafts d set invoice_id=p_request,action_result=result where d.entity_id=p_entity and d.user_id=auth.uid() and d.request_id=p_request;
 return jsonb_build_object('invoice_id',p_request,'result',result);
end $$;
create or replace function public.sahay_finance_snapshot(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return sahay.finance_before_attachments(p_entity)||jsonb_build_object('attachment_entries',coalesce((select jsonb_agg(to_jsonb(a)-'source'||jsonb_build_object('source',a.source-'evidence') order by confirmed_at,source_hash) from sahay.attachment_entries a where a.entity_id=p_entity),'[]'));end $$;
create or replace function public.sahay_assistant_capabilities(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return jsonb_build_object('version',7,'can_write',exists(select 1 from sahay.memberships m join sahay.entities e on e.organisation_id=m.organisation_id where e.id=p_entity and m.user_id=auth.uid() and m.role in ('Owner','Staff')),'phase1',true,'phase2',true,'phase4',true,'attachments',true);end $$;
create or replace function public.sahay_backup(p_entity uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin return sahay.backup_before_attachments(p_entity)||jsonb_build_object('attachment_entries',coalesce((select jsonb_agg(to_jsonb(a) order by confirmed_at,source_hash) from sahay.attachment_entries a where a.entity_id=p_entity),'[]'));end $$;
do $backup$declare definition text;addition text;begin
 select pg_get_functiondef('public.sahay_restore_backup(uuid,uuid,jsonb)'::regprocedure) into definition;
 if position('insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);' in definition)=0 then raise exception 'Unexpected restore definition';end if;
 addition:=$restore$
 if p_backup ? 'attachment_entries' then
  if jsonb_typeof(p_backup->'attachment_entries') is distinct from 'array' then raise exception 'Invalid attachment provenance';end if;
  for row in select value from jsonb_array_elements(p_backup->'attachment_entries') loop
   perform sahay.ai_attachment_source(row->'source');
   if coalesce(row->>'entry_kind','') not in ('sale','purchase','partial_sale','partial_purchase','settled_sale','settled_purchase','expense','receipt','payment') or not mapping ? (row->>'record_id') or row->>'party_id' is not null and not mapping ? (row->>'party_id') or row->>'source_hash' is distinct from row#>>'{source,sha256}' then raise exception 'Invalid attachment provenance reference';end if;
   if not exists(select 1 from sahay.postings p where p.entity_id=restored and p.id=(mapping->>(row->>'record_id'))::uuid and p.kind=case when row->>'entry_kind'='expense' then 'expense' when row->>'entry_kind' like '%purchase' or row->>'entry_kind'='payment' then 'purchase' else 'sale' end) and not exists(select 1 from sahay.document_bundles b where b.entity_id=restored and b.id=(mapping->>(row->>'record_id'))::uuid and b.kind=case when row->>'entry_kind' like '%purchase' or row->>'entry_kind'='payment' then 'purchase' else 'sale' end and row->>'entry_kind'<>'expense') then raise exception 'Invalid attachment record type';end if;
   insert into sahay.attachment_entries(entity_id,source_hash,source,entry_kind,party_id,record_id,document_key,confirmed_by,confirmed_at) values(restored,row->>'source_hash',row->'source',row->>'entry_kind',(mapping->>(row->>'party_id'))::uuid,(mapping->>(row->>'record_id'))::uuid,sahay.ai_attachment_key(row->'source',row->>'entry_kind',(mapping->>(row->>'party_id'))::uuid),(row->>'confirmed_by')::uuid,(row->>'confirmed_at')::timestamptz);
  end loop;
 end if;
 $restore$;
 definition:=replace(definition,'insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);',addition||'insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);');execute definition;
end $backup$;
revoke all on function sahay.ai_review_before_attachments(uuid,jsonb),sahay.ai_action_before_attachments(uuid,uuid,text,integer),sahay.finance_before_attachments(uuid),sahay.backup_before_attachments(uuid),sahay.ai_attachment_source(jsonb),sahay.ai_attachment_key(jsonb,text,uuid),sahay.ai_sale_review(uuid,jsonb) from public,anon,authenticated;
revoke all on function public.sahay_attachment_status(uuid,text),public.sahay_attachment_sources(uuid,uuid) from public,anon,authenticated;
grant execute on function public.sahay_attachment_status(uuid,text),public.sahay_attachment_sources(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
