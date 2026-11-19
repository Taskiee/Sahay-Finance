begin;
insert into auth.users values('00000000-0000-0000-0000-000000000096',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000096',true);
select public.sahay_initial_setup('Operations','Operations Shop','','Trading / Distribution','1 April');
create function pg_temp.prepare(e uuid,data jsonb) returns uuid language plpgsql as $$declare req uuid:=gen_random_uuid();claim uuid;begin
 update sahay.ai_attempts set created_at=now()-interval '2 minutes';claim:=(public.sahay_ai_request(e,req,repeat('a',64),'begin')->>'claim')::uuid;
 perform public.sahay_ai_request(e,req,repeat('a',64),'finish',claim,jsonb_build_object('text','Review','proposal',data));return req;
end $$;
do $$declare e uuid;bank uuid;c uuid;s uuid;i uuid;category uuid;plan uuid;occ uuid;req uuid;bill uuid;data jsonb;r jsonb;before_state jsonb;today date:=(now() at time zone 'Asia/Kolkata')::date;v integer;
begin
 select id into e from sahay.entities where name='Operations Shop';bank:=(public.sahay_money(e,gen_random_uuid(),'account','{"name":"Main bank","opening":100000}') ->>'id')::uuid;
 c:=public.sahay_add_master(e,'party','Customer','customer');s:=public.sahay_add_master(e,'party','Supplier','supplier');i:=public.sahay_add_master(e,'item','Oil');select id into category from sahay.expense_categories where entity_id=e and is_default;
 data:=jsonb_build_object('kind','settled_purchase','party_id',s,'terms','bank','account','bank','account_id',bank,'date',today,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',10,'price',6000)));
 before_state:=public.sahay_accounting_snapshot(e);req:=pg_temp.prepare(e,data);if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Settled draft changed books';end if;
 r:=public.sahay_ai_action(e,req,'confirm',1);bill:=(r->>'invoice_id')::uuid;
 if public.sahay_ai_action(e,req,'confirm',1)<>r then raise exception 'Settlement retry duplicated';end if;
 if (public.sahay_accounting_snapshot(e)#>>'{balances,bank}')::bigint<>40000 or (public.sahay_accounting_snapshot(e)#>>'{balances,payable}')::bigint<>0 or (select units from sahay.items where id=i)<>10 then raise exception 'Purchase settlement failed';end if;
 data:=jsonb_build_object('kind','settled_sale','party_id',c,'terms','bank','account','bank','account_id',bank,'date',today,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',2,'price',10000)));
 req:=pg_temp.prepare(e,data);perform public.sahay_ai_action(e,req,'confirm',1);
 if (public.sahay_accounting_snapshot(e)#>>'{balances,bank}')::bigint<>60000 or (public.sahay_accounting_snapshot(e)#>>'{balances,receivable}')::bigint<>0 or (select units from sahay.items where id=i)<>8 then raise exception 'Sale settlement failed';end if;
 -- One receipt failure rolls back the document, stock and journal as one transaction.
 req:=pg_temp.prepare(e,data);insert into sahay.bundle_actions values(e,md5(req::text||'/assistant-settlement')::uuid,'{}');before_state:=public.sahay_accounting_snapshot(e);
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected conflicting settlement';exception when others then if sqlerrm<>'Request already used' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state or exists(select 1 from sahay.document_bundles where id=req) then raise exception 'Failed settlement left partial document';end if;
 bill:=public.sahay_post_bundle(e,gen_random_uuid(),jsonb_build_object('kind','sale','party_id',c,'due_date',today+2,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',1,'price',10000))));
 data:=jsonb_build_object('kind','expected_date','party_id',c,'document_kind','sale','document_id',bill,'bundled',true,'expected_date',today+5,'new_note','Customer promise');
 req:=pg_temp.prepare(e,data);before_state:=public.sahay_accounting_snapshot(e);perform public.sahay_ai_action(e,req,'confirm',1);perform public.sahay_ai_action(e,req,'confirm',1);
 if public.sahay_accounting_snapshot(e)->'balances'<>before_state->'balances' or public.sahay_accounting_snapshot(e)->'postings' is distinct from before_state->'postings' then raise exception 'Date update changed money';end if;
 if not exists(select 1 from sahay.payment_dates d join sahay.bundle_lines l on l.posting_id=d.posting_id where l.bundle_id=bill and d.due_date=today+2 and d.expected_date=today+5 and d.note='Customer promise') then raise exception 'Expected date did not preserve due date';end if;
 req:=pg_temp.prepare(e,data);perform public.sahay_save_planning(e,'dates',jsonb_build_object('id',(select posting_id from sahay.bundle_lines where bundle_id=bill),'due',today+2,'expected',today+6));
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected stale date rejection';exception when others then if sqlerrm<>'Source data or balance changed. Refresh the review before confirming' then raise;end if;end;
 plan:=public.sahay_expenses(e,gen_random_uuid(),'plan',jsonb_build_object('name','Monthly rent','category_id',category,'amount',5000,'date',today,'frequency','once','count',1));select id into occ from sahay.expense_occurrences where plan_id=plan;
 data:=jsonb_build_object('kind','recurring_expense','occurrence_id',occ,'account_id',bank,'account','bank','amount',4500,'date',today,'note','Rent paid');req:=pg_temp.prepare(e,data);r:=public.sahay_ai_action(e,req,'confirm',1);perform public.sahay_ai_action(e,req,'confirm',1);
 if not exists(select 1 from sahay.expense_occurrences where id=occ and status='paid' and posting_id=(r->>'invoice_id')::uuid) or not exists(select 1 from sahay.postings where id=(r->>'invoice_id')::uuid and expense_occurrence_id=occ and amount=4500) then raise exception 'Recurring payment was not linked';end if;
 begin perform pg_temp.prepare(e,data);raise exception 'Expected already paid rejection';exception when others then if sqlerrm<>'Occurrence is already paid, skipped or unavailable' then raise;end if;end;
 if has_function_privilege('authenticated','sahay.ai_action_before_operations(uuid,uuid,text,integer)','EXECUTE') then raise exception 'Private action helper exposed';end if;
 raise notice 'Operations SQL passed: full purchase/sale settlements, retries, atomic rollback, expected date preservation/staleness, recurring payment linkage and duplicate protection.';
end $$;
rollback;
