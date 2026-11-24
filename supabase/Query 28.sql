begin;
-- Phase 6 conversational reads share the existing limits/cache. No financial
-- write is enabled for Accountant members; editor proposals use existing checks.
do $$declare d text;begin
 if to_regprocedure('sahay.ai_review_before_attachments(uuid,jsonb)') is null then raise exception 'Apply Query 27 before Query 28';end if;
 if to_regprocedure('sahay.ai_read_request_base(uuid,uuid,text,text,uuid,jsonb)') is not null then raise exception 'Query 28 is already applied. Refresh the website';end if;
 select pg_get_functiondef('sahay.ai_request_before_assistant(uuid,uuid,text,text,uuid,jsonb)'::regprocedure) into d;
 if position('sahay.require_editor(p_entity)' in d)=0 then raise exception 'Unexpected assistant request definition';end if;
 d:=replace(d,'sahay.ai_request_before_assistant','sahay.ai_read_request_base');
 d:=replace(d,'sahay.require_editor(p_entity)','sahay.require_member(p_entity)');execute d;
end $$;
create function public.sahay_conversation_request(p_entity uuid,p_request uuid,p_fingerprint text,p_action text,p_claim uuid default null,p_result jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare editor boolean;
begin
 perform sahay.require_member(p_entity);
 select exists(select 1 from sahay.memberships m join sahay.entities e on e.organisation_id=m.organisation_id where e.id=p_entity and m.user_id=auth.uid() and m.role in ('Owner','Staff')) into editor;
 if editor then return public.sahay_ai_request(p_entity,p_request,p_fingerprint,p_action,p_claim,p_result);end if;
 if p_action='finish' and (jsonb_typeof(p_result) is distinct from 'object' or p_result ?| array['proposal','draft','task','supersedes','cancel','invoice_id','result','superseded_request','transaction_kind']) then raise exception 'This account can ask questions but cannot prepare bookkeeping entries' using errcode='42501';end if;
 return sahay.ai_read_request_base(p_entity,p_request,p_fingerprint,p_action,p_claim,p_result);
end $$;
create function public.sahay_conversation_draft(p_entity uuid,p_request uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d sahay.ai_sale_drafts;
begin perform sahay.require_member(p_entity);select * into d from sahay.ai_sale_drafts a where a.entity_id=p_entity and a.user_id=auth.uid() and a.request_id=p_request;if not found then return '{"found":false}'::jsonb;end if;
 return jsonb_build_object('found',true,'request_id',p_request,'status',case when d.invoice_id is not null then 'saved' when d.cancelled then 'cancelled' when d.created_at<now()-interval '24 hours' then 'expired' else 'awaiting confirmation' end,'kind',d.data->>'kind','party',coalesce(d.review->>'party_name',d.review#>>'{entry,party_name}'),'total_paise',coalesce(d.review->'total',d.review#>'{source,total}'),'review_summary',case when d.review->>'kind'='attachment_entry' then d.review->'entry' else d.review-'source' end,'result',d.action_result);
end $$;
create or replace function public.sahay_assistant_capabilities(p_entity uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform sahay.require_member(p_entity);return jsonb_build_object('version',8,'business_name',(select name from sahay.entities where id=p_entity),'can_write',exists(select 1 from sahay.memberships m join sahay.entities e on e.organisation_id=m.organisation_id where e.id=p_entity and m.user_id=auth.uid() and m.role in ('Owner','Staff')),'phase1',true,'phase2',true,'phase4',true,'attachments',true,'conversation',true);end $$;
revoke all on function sahay.ai_read_request_base(uuid,uuid,text,text,uuid,jsonb),public.sahay_conversation_request(uuid,uuid,text,text,uuid,jsonb),public.sahay_conversation_draft(uuid,uuid) from public,anon,authenticated;
grant execute on function public.sahay_conversation_request(uuid,uuid,text,text,uuid,jsonb),public.sahay_conversation_draft(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
