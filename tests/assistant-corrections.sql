begin;
insert into auth.users values('00000000-0000-0000-0000-000000000151',now()),('00000000-0000-0000-0000-000000000152',now()),('00000000-0000-0000-0000-000000000153',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000151',true);
select public.sahay_initial_setup('Phase 4','Phase 4 Shop','','Trading / Distribution','1 April');
create function pg_temp.prepare(e uuid,data jsonb) returns uuid language plpgsql as $$declare req uuid:=gen_random_uuid();claim uuid;begin
 update sahay.ai_attempts set created_at=now()-interval '2 minutes';claim:=(public.sahay_ai_request(e,req,repeat('a',64),'begin')->>'claim')::uuid;
 perform public.sahay_ai_request(e,req,repeat('a',64),'finish',claim,jsonb_build_object('text','Review','proposal',data));return req;
end $$;
create function pg_temp.save(e uuid,data jsonb) returns jsonb language plpgsql as $$declare req uuid;r jsonb;begin req:=pg_temp.prepare(e,data);r:=public.sahay_ai_action(e,req,'confirm',1);if public.sahay_ai_action(e,req,'confirm',1)<>r then raise exception 'Retry changed result';end if;return r;end $$;
do $$<<checks>>declare e uuid;org uuid;cash uuid;bank uuid;c uuid;s uuid;i uuid;cat uuid;invoice uuid;paid uuid;receipt uuid;expense uuid;req uuid;req2 uuid;data jsonb;r jsonb;before_state jsonb;review jsonb;today date:=(now() at time zone 'Asia/Kolkata')::date;doc uuid;claim uuid;j uuid;e2 uuid;linked uuid;backup jsonb;restored uuid;
begin
 select id,organisation_id into e,org from sahay.entities where name='Phase 4 Shop';select id into cash from sahay.money_accounts where entity_id=e and kind='cash';
 bank:=(public.sahay_money(e,gen_random_uuid(),'account','{"name":"Main bank","opening":100000}') ->>'id')::uuid;
 perform public.sahay_money(e,gen_random_uuid(),'opening',jsonb_build_object('account_id',cash,'amount',50000));
 c:=public.sahay_add_master(e,'party','Customer','customer');s:=public.sahay_add_master(e,'party','Supplier','supplier');i:=public.sahay_add_master(e,'item','Oil');select id into cat from sahay.expense_categories where entity_id=e limit 1;
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',i,'units',20,'amount',120000));
 invoice:=public.sahay_post_bundle(e,gen_random_uuid(),jsonb_build_object('kind','sale','party_id',c,'due_date',today+4,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',2,'price',10000))));
 perform public.sahay_save_document_dates(e,invoice,today+5,'Customer promise');
 data:=jsonb_build_object('kind','issued_due_date','document_id',invoice,'bundled',true,'reason','Correct agreed terms','date',today,'due_date',today+10);
 before_state:=public.sahay_finance_snapshot(e);req:=pg_temp.prepare(e,data);
 if public.sahay_finance_snapshot(e)<>before_state then raise exception 'Date rehearsal changed records';end if;
 perform public.sahay_ai_action(e,req,'confirm',1);perform public.sahay_ai_action(e,req,'confirm',1);
 if (select count(*) from sahay.due_date_corrections where entity_id=e)<>1 then raise exception 'Date correction duplicated or missing';end if;
 if not exists(select 1 from sahay.payment_dates d join sahay.bundle_lines l on l.posting_id=d.posting_id where l.bundle_id=invoice and d.due_date=today+10 and d.expected_date=today+5 and d.note='Customer promise') then raise exception 'Date update lost expected date/note';end if;
 -- A second edit makes an old review stale, including edits on a different day.
 req:=pg_temp.prepare(e,data||jsonb_build_object('due_date',today-1));perform public.sahay_save_document_dates(e,invoice,today+6,'New promise');
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected stale date rejection';exception when others then if sqlerrm not like '%Refresh the review%' then raise;end if;end;
 r:=public.sahay_ai_action(e,req,'review');perform public.sahay_ai_action(e,req,'confirm',(r->>'version')::integer);
 -- Whole bundle reversal, linked payment guard and cancellation.
 receipt:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','receipt','source_id',(select posting_id from sahay.bundle_lines where bundle_id=invoice),'amount',5000,'account','cash','account_id',cash));
 data:=jsonb_build_object('kind','reverse_entry','document_id',invoice,'bundled',true,'reason','Incorrect quantity','date',today);
 begin perform pg_temp.prepare(e,data);raise exception 'Expected linked activity rejection';exception when others then if sqlerrm not like '%Reverse linked payments and returns first%' then raise;end if;end;
 before_state:=public.sahay_finance_snapshot(e);req:=pg_temp.prepare(e,jsonb_build_object('kind','reverse_entry','document_id',receipt,'bundled',false,'reason','Wrong collection','date',today));
 if public.sahay_finance_snapshot(e)<>before_state then raise exception 'Reversal rehearsal persisted';end if;
 perform public.sahay_ai_action(e,req,'cancel');begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected cancelled rejection';exception when others then if sqlerrm not like '%cancelled%' then raise;end if;end;
 -- Dependent three-step correction: reverse receipt, reverse invoice, rebook it.
 data:=jsonb_build_object('kind','workflow','date',today,'steps',jsonb_build_array(
 jsonb_build_object('request_id',gen_random_uuid(),'data',jsonb_build_object('kind','reverse_entry','document_id',receipt,'bundled',false,'reason','Wrong collection','date',today)),
 jsonb_build_object('request_id',gen_random_uuid(),'data',jsonb_build_object('kind','reverse_entry','document_id',invoice,'bundled',true,'reason','Wrong quantity','date',today)),
 jsonb_build_object('request_id',gen_random_uuid(),'data',jsonb_build_object('kind','sale','terms','credit','party_id',c,'due_date',today+7,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',3,'price',10000))))));
 before_state:=public.sahay_finance_snapshot(e);req:=pg_temp.prepare(e,data);
 if public.sahay_finance_snapshot(e)<>before_state then raise exception 'Workflow rehearsal persisted';end if;
 if exists(select 1 from sahay.ai_sale_drafts d where d.request_id in(select (x->>'request_id')::uuid from jsonb_array_elements(checks.data->'steps') x)) then raise exception 'Step drafts leaked from rehearsal';end if;
 r:=public.sahay_ai_action(e,req,'confirm',1);if public.sahay_ai_action(e,req,'confirm',1)<>r then raise exception 'Workflow retry changed results';end if;
 if jsonb_array_length(r#>'{result,steps}')<>3 or not exists(select 1 from sahay.postings where id=receipt and voided) or (select units from sahay.items where id=i)<>17 then raise exception 'Dependent correction did not complete';end if;
 backup:=public.sahay_backup(e);restored:=public.sahay_restore_backup(e,gen_random_uuid(),backup);
 if (select count(*) from sahay.due_date_corrections where entity_id=restored)<>2 or (public.sahay_finance_snapshot(restored)->'balances') is distinct from (public.sahay_finance_snapshot(e)->'balances') then raise exception 'Correction history/balances lost on restore';end if;
 -- An invalid last step rolls back the earlier expense during review and during confirm.
 data:=jsonb_build_object('kind','workflow','date',today,'steps',jsonb_build_array(
 jsonb_build_object('request_id',gen_random_uuid(),'data',jsonb_build_object('kind','expense','category_id',cat,'amount',1000,'account','cash','account_id',cash,'date',today)),
 jsonb_build_object('request_id',gen_random_uuid(),'data',jsonb_build_object('kind','transfer','amount',999999,'account_id',cash,'to_account_id',bank,'date',today))));
 before_state:=public.sahay_finance_snapshot(e);begin perform pg_temp.prepare(e,data);raise exception 'Expected workflow funds rejection';exception when others then if sqlerrm not like 'Step 2:%' then raise;end if;end;
 if public.sahay_finance_snapshot(e)<>before_state then raise exception 'Failed workflow saved a prefix';end if;
 data:=jsonb_set(data,'{steps,1,data,amount}','1000');req:=pg_temp.prepare(e,data);
 perform public.sahay_money(e,gen_random_uuid(),'transfer',jsonb_build_object('account_id',cash,'to_account_id',bank,'amount',49000));
 before_state:=public.sahay_finance_snapshot(e);begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected confirm funds rejection';exception when others then if sqlerrm not like 'Step 2:%' then raise;end if;end;
 if public.sahay_finance_snapshot(e)<>before_state then raise exception 'Failed confirm saved a prefix';end if;
 -- Reconciled entries remain protected.
 expense:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','expense','category_id',cat,'amount',500,'account','bank','account_id',bank));update sahay.money_entries set cleared_on=today where posting_id=expense;
 begin perform pg_temp.prepare(e,jsonb_build_object('kind','reverse_entry','document_id',expense,'bundled',false,'reason','Incorrect expense','date',today));raise exception 'Expected reconciliation rejection';exception when others then if sqlerrm not like '%Unmark reconciled%' then raise;end if;end;
 -- An error on a later line must not leave the first line reversed.
 j:=public.sahay_add_master(e,'item','Rice');perform public.sahay_stock(e,gen_random_uuid(),jsonb_build_object('kind','stock_opening','item_id',j,'units',5,'unit_cost',1000,'reason','Opening Rice'));
 doc:=public.sahay_post_bundle(e,gen_random_uuid(),jsonb_build_object('kind','sale','party_id',c,'due_date',today+4,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',1,'price',10000),jsonb_build_object('item_id',j,'units',1,'price',2000))));
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','receipt','source_id',(select posting_id from sahay.bundle_lines where bundle_id=doc and position=2),'amount',2000,'account','bank','account_id',bank));
 before_state:=public.sahay_finance_snapshot(e);
 begin perform pg_temp.prepare(e,jsonb_build_object('kind','reverse_entry','document_id',doc,'bundled',true,'reason','Wrong document','date',today));raise exception 'Expected second-line dependency rejection';exception when others then if sqlerrm not like '%Reverse linked%' then raise;end if;end;
 if public.sahay_finance_snapshot(e)<>before_state then raise exception 'Whole-document preview reversed a prefix';end if;
 -- Fulfilment-linked invoices use returns, rather than losing source allocations.
 linked:=public.sahay_save_document(e,jsonb_build_object('id',gen_random_uuid(),'version',0,'kind','sale-order','party_id',c,'date',today,'due',today+5,'notes','','lines',jsonb_build_array(jsonb_build_object('item_id',j,'units',1,'unit_price',2000))));
 r:=public.sahay_fulfil_document(e,gen_random_uuid(),linked,'invoice','[{"position":1,"units":1}]');doc:=(r->>'id')::uuid;
 begin perform pg_temp.prepare(e,jsonb_build_object('kind','reverse_entry','document_id',doc,'bundled',true,'reason','Wrong converted invoice','date',today));raise exception 'Expected fulfilment guard';exception when others then if sqlerrm not like '%original-document return%' then raise;end if;end;
 e2:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','expense','category_id',cat,'amount',100,'account','bank','account_id',bank));req2:=pg_temp.prepare(e,jsonb_build_object('kind','reverse_entry','document_id',e2,'bundled',false,'reason','Wrong expense','date',today));update sahay.ai_sale_drafts set created_at=now()-interval '25 hours' where request_id=req2;
 begin perform public.sahay_ai_action(e,req2,'confirm',1);raise exception 'Expected expiry rejection';exception when others then if sqlerrm not like '%expired%' then raise;end if;end;
 -- Role and ownership checks, private helper grants, no hidden capability bypass.
 insert into sahay.memberships(organisation_id,user_id,role) values(org,'00000000-0000-0000-0000-000000000152','Accountant');
 insert into sahay.memberships(organisation_id,user_id,role) values(org,'00000000-0000-0000-0000-000000000153','Staff');
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000152',true);
 if (public.sahay_assistant_capabilities(e)->>'version')::integer<6 or jsonb_array_length(public.sahay_finance_snapshot(e)->'due_date_corrections')<>2 then raise exception 'Read access/capability wrong';end if;
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected read-only rejection';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000153',true);
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected ownership rejection';exception when others then if sqlerrm not like '%unavailable for this account%' then raise;end if;end;
 if has_function_privilege('authenticated','sahay.ai_correction_apply(uuid,jsonb)','execute') or has_function_privilege('authenticated','sahay.ai_phase4_step(uuid,uuid,jsonb,jsonb)','execute') then raise exception 'Private helper exposed';end if;
 raise notice 'Phase 4 database checks passed';
end $$;
rollback;
