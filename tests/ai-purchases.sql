begin;
insert into auth.users values('00000000-0000-0000-0000-000000000081',now()),('00000000-0000-0000-0000-000000000082',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000081',true);
select public.sahay_initial_setup('AI Purchase','AI Purchase','','Trading / Distribution','1 April');
do $$
declare e uuid;org uuid;s uuid;c uuid;i uuid;req uuid:=gen_random_uuid();claim uuid;payload jsonb;result jsonb;bill uuid;snapshot jsonb;
begin
 select id,organisation_id into e,org from sahay.entities where name='AI Purchase';s:=public.sahay_add_master(e,'party','Heera Stores','supplier');c:=public.sahay_add_master(e,'party','Heera Stores customer','customer');i:=public.sahay_add_master(e,'item','Cooking Oil 1 L','item');
 update sahay.ai_attempts set created_at=now()-interval '2 minutes';
 claim:=(public.sahay_ai_request(e,req,repeat('a',64),'begin')->>'claim')::uuid;
 payload:=jsonb_build_object('kind','purchase','terms','credit','party_id',s,'due_date','2099-11-30','lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',2,'price',6000)));
 result:=public.sahay_ai_request(e,req,repeat('a',64),'finish',claim,jsonb_build_object('text','Review purchase','proposal',payload));
 if result#>>'{draft,review,kind}'<>'purchase' or (result#>>'{draft,review,total}')::bigint<>12000 or (select units from sahay.items where id=i)<>0 or exists(select 1 from sahay.postings where entity_id=e) then raise exception 'Purchase draft changed books or wrong review';end if;
 result:=public.sahay_ai_sale(e,req,'confirm',1);bill:=(result->>'invoice_id')::uuid;
 if public.sahay_ai_sale(e,req,'confirm',1)<>result then raise exception 'Purchase retry changed bill';end if;
 snapshot:=public.sahay_accounting_snapshot(e);
 if (snapshot#>>'{balances,inventory}')::bigint<>12000 or (snapshot#>>'{balances,payable}')::bigint<>-12000 or (snapshot#>>'{balances,cash}')::bigint<>0 or (snapshot#>>'{balances,bank}')::bigint<>0 then raise exception 'Purchase accounting did not reconcile';end if;
 if (select units from sahay.items where id=i)<>2 or (select kind from sahay.document_bundles where id=bill)<>'purchase' or (select count(*) from sahay.postings where entity_id=e and kind='purchase')<>1 then raise exception 'Purchase did not add stock once';end if;
 if (select count(*) from sahay.payment_dates d join sahay.bundle_lines l on l.posting_id=d.posting_id where l.bundle_id=bill and d.due_date='2099-11-30')<>1 then raise exception 'Purchase due date missing';end if;
 result:=public.sahay_ai_request(e,req,repeat('a',64),'begin');if result#>>'{cached,invoice_id}'<>bill::text or result#>>'{cached,text}' not in ('This credit purchase has already been saved.','Credit purchase saved.') then raise exception 'Cached purchase mislabeled';end if;
 begin perform sahay.ai_sale_review(e,jsonb_set(payload,'{party_id}',to_jsonb(c)));raise exception 'Expected supplier role rejection';exception when others then if sqlerrm<>'Select a saved supplier' then raise;end if;end;
 -- A separate stock receipt requires the existing draft to be reviewed again.
 req:=gen_random_uuid();claim:=(public.sahay_ai_request(e,req,repeat('b',64),'begin')->>'claim')::uuid;perform public.sahay_ai_request(e,req,repeat('b',64),'finish',claim,jsonb_build_object('text','Review purchase','proposal',payload));
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',i,'units',1,'amount',7000));
 begin perform public.sahay_ai_sale(e,req,'confirm',1);raise exception 'Expected stale purchase rejection';exception when others then if sqlerrm<>'Source data or stock changed. Refresh the review before confirming' then raise;end if;end;
 perform public.sahay_ai_sale(e,req,'review');perform public.sahay_ai_sale(e,req,'confirm',2);
 insert into sahay.memberships values('00000000-0000-0000-0000-000000000082',org,'Accountant');perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000082',true);
 begin perform public.sahay_ai_sale(e,req,'confirm',2);raise exception 'Expected accountant denial';exception when insufficient_privilege then null;end;
 raise notice 'AI purchase checks passed: supplier role, explicit cost, unposted draft, stock/payables/dates, retry, stale review and read-only denial';
end $$;
rollback;
