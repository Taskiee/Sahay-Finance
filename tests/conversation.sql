begin;
insert into auth.users values('00000000-0000-0000-0000-000000000191',now()),('00000000-0000-0000-0000-000000000192',now()),('00000000-0000-0000-0000-000000000193',now()),('00000000-0000-0000-0000-000000000194',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000191',true);
select public.sahay_initial_setup('Conversation','Conversation Shop','','Trading / Distribution','1 April');
do $$declare e uuid;org uuid;req uuid:=gen_random_uuid();read_req uuid:=gen_random_uuid();claim uuid;r jsonb;before_state jsonb;cash uuid;category uuid;foreign_entity uuid;key text;post_id uuid;
begin
 select id,organisation_id into e,org from sahay.entities where name='Conversation Shop';select id into cash from sahay.money_accounts where entity_id=e and kind='cash';select id into category from sahay.expense_categories where entity_id=e limit 1;
 perform public.sahay_money(e,gen_random_uuid(),'opening',jsonb_build_object('account_id',cash,'amount',10000));
 insert into sahay.memberships(organisation_id,user_id,role) values(org,'00000000-0000-0000-0000-000000000192','Accountant'),(org,'00000000-0000-0000-0000-000000000193','Staff');
 before_state:=public.sahay_finance_snapshot(e);
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000192',true);
 if (public.sahay_assistant_capabilities(e)->>'version')::int<>8 or (public.sahay_assistant_capabilities(e)->>'can_write')::boolean then raise exception 'Read capability incorrect';end if;
 claim:=(public.sahay_conversation_request(e,read_req,repeat('b',64),'begin')->>'claim')::uuid;
 r:=public.sahay_conversation_request(e,read_req,repeat('b',64),'finish',claim,'{"text":"Cash available from posted records.","links":[],"conversation_version":1}');
 if public.sahay_conversation_request(e,read_req,repeat('b',64),'begin')->'cached'<>r then raise exception 'Read retry not cached';end if;
 if public.sahay_finance_snapshot(e)<>before_state or exists(select 1 from sahay.ai_sale_drafts where entity_id=e) then raise exception 'Read conversation changed books or created a draft';end if;
 -- Read-only finish cannot smuggle a proposal, task or superseding write.
 foreach key in array array['proposal','draft','task','supersedes','cancel','invoice_id','result'] loop
  update sahay.ai_attempts set created_at=now()-interval '2 minutes';req:=gen_random_uuid();claim:=(public.sahay_conversation_request(e,req,repeat('c',64),'begin')->>'claim')::uuid;
  begin perform public.sahay_conversation_request(e,req,repeat('c',64),'finish',claim,jsonb_build_object('text','Read',key,'{}'::jsonb));raise exception 'Expected read-only write rejection';exception when insufficient_privilege then null;end;
  perform public.sahay_conversation_request(e,req,repeat('c',64),'fail',claim);
 end loop;
 -- Editor preparations use the original production validators and still need confirm.
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000191',true);update sahay.ai_attempts set created_at=now()-interval '2 minutes';req:=gen_random_uuid();claim:=(public.sahay_conversation_request(e,req,repeat('d',64),'begin')->>'claim')::uuid;
 r:=public.sahay_conversation_request(e,req,repeat('d',64),'finish',claim,jsonb_build_object('text','Review','assistant_version',2,'proposal',jsonb_build_object('kind','expense','amount',1000,'category_id',category,'account','cash','account_id',cash,'date',(now() at time zone 'Asia/Kolkata')::date)));
 if public.sahay_finance_snapshot(e)<>before_state then raise exception 'Preparing a conversation draft posted an entry';end if;
 if public.sahay_conversation_draft(e,req)->>'status'<>'awaiting confirmation' then raise exception 'Pending status incorrect';end if;
 post_id:=(public.sahay_ai_action(e,req,'confirm',1)->'result'->>'record_id')::uuid;
 if public.sahay_conversation_draft(e,req)->>'status'<>'saved' or not exists(select 1 from sahay.postings where id=post_id and kind='expense') then raise exception 'Saved draft status incorrect';end if;
 r:=public.sahay_conversation_request(e,req,repeat('d',64),'begin');if r#>>'{cached,result,record_id}' is distinct from post_id::text then raise exception 'Saved conversation retry not linked to actual record';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000193',true);if (public.sahay_conversation_draft(e,req)->>'found')::boolean then raise exception 'Another user draft exposed';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000194',true);
 begin perform public.sahay_conversation_request(e,gen_random_uuid(),repeat('f',64),'begin');raise exception 'Expected non-member rejection';exception when insufficient_privilege then null;end;
 begin perform public.sahay_conversation_draft(e,req);raise exception 'Expected non-member draft rejection';exception when insufficient_privilege then null;end;
 if has_function_privilege('authenticated','sahay.ai_read_request_base(uuid,uuid,text,text,uuid,jsonb)','execute') or has_function_privilege('anon','public.sahay_conversation_draft(uuid,uuid)','execute') then raise exception 'Private conversation helper exposed';end if;
 raise notice 'Conversation SQL passed: read-only cached answers/no postings, proposal smuggling rejected, real editor review/confirm/status, role and own-draft isolation.';
end $$;
rollback;
