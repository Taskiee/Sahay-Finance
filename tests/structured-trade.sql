begin;
insert into auth.users values('00000000-0000-0000-0000-000000000901',now()),('00000000-0000-0000-0000-000000000902',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000901',true);
select public.sahay_initial_setup('Dated tests','Dated shop','','Trading / Distribution','1 April');
create function pg_temp.prepare_dated(e uuid,data jsonb) returns uuid language plpgsql as $$
declare req uuid:=gen_random_uuid();claim uuid;begin
 update sahay.ai_attempts set created_at=now()-interval '2 minutes';
 claim:=(public.sahay_ai_request(e,req,repeat('f',64),'begin')->>'claim')::uuid;
 perform public.sahay_ai_request(e,req,repeat('f',64),'finish',claim,jsonb_build_object('text','Review','proposal',data));return req;
end $$;
do $$declare e uuid;c uuid;s uuid;i uuid;j uuid;k uuid;latebank uuid;cash uuid;bank uuid;opening uuid;stock uuid;req uuid;invoice uuid;restore uuid;payload jsonb;r jsonb;before_state jsonb;bk jsonb;today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 select id into e from sahay.entities where name='Dated shop';c:=public.sahay_add_master(e,'party','Hira Stores','customer');s:=public.sahay_add_master(e,'party','Supplier','supplier');i:=public.sahay_add_master(e,'item','Cooking Oil 1 L');j:=public.sahay_add_master(e,'item','Sugar');
 select id into cash from sahay.money_accounts where entity_id=e and kind='cash';select id into bank from sahay.money_accounts where entity_id=e and kind='bank';
 opening:=public.sahay_post(e,gen_random_uuid(),'{"kind":"opening","account":"cash","amount":100000}');update sahay.postings set created_at=(today-10+time '12:00') at time zone 'Asia/Kolkata' where id=opening;
 stock:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',i,'units',10,'amount',60000));update sahay.postings set created_at=(today-10+time '12:00') at time zone 'Asia/Kolkata' where id=stock;
 stock:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',j,'units',10,'amount',50000));update sahay.postings set created_at=(today-10+time '12:00') at time zone 'Asia/Kolkata' where id=stock;
 payload:=jsonb_build_object('kind','dated_trade','trade_kind','sale','date',today-2,'payment_date',today-2,'terms','cash','account','cash','account_id',cash,'party_id',c,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',2,'price',5000)));
 before_state:=public.sahay_accounting_snapshot(e);req:=pg_temp.prepare_dated(e,payload);
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Draft changed books';end if;
 r:=public.sahay_ai_action(e,req,'confirm',1);invoice:=(r->>'invoice_id')::uuid;
 if public.sahay_ai_action(e,req,'confirm',1)<>r then raise exception 'Retry changed or duplicated entry';end if;
 if (select units from sahay.items where id=i)<>8 or (public.sahay_accounting_snapshot(e)#>>'{balances,cash}')::bigint<>110000 then raise exception 'Stock or cash did not reconcile';end if;
 if exists(select 1 from sahay.postings p join sahay.bundle_lines l on l.posting_id=p.id where l.bundle_id=invoice and (p.created_at at time zone 'Asia/Kolkata')::date<>today-2) then raise exception 'Invoice line used wrong event date';end if;
 if exists(select 1 from sahay.payment_dates d join sahay.bundle_lines l on l.posting_id=d.posting_id where l.bundle_id=invoice) then raise exception 'Cash sale incorrectly has a due date';end if;
 if not exists(select 1 from sahay.postings p where p.kind='receipt' and p.source_id in(select posting_id from sahay.bundle_lines where bundle_id=invoice) and (p.created_at at time zone 'Asia/Kolkata')::date=today-2 and (p.recorded_at at time zone 'Asia/Kolkata')::date=today) then raise exception 'Payment date/audit timestamp lost';end if;
 if (select sum(jr.debit_minus_credit) from sahay.journal jr join sahay.postings p on p.id=jr.posting_id where p.entity_id=e and jr.account='sales' and (p.created_at at time zone 'Asia/Kolkata')::date=today-2)<>-10000 then raise exception 'Historical report sales date is wrong';end if;
 if exists(select 1 from sahay.journal where entity_id=e group by posting_id having sum(debit_minus_credit)<>0) then raise exception 'Unbalanced historical journal';end if;
 -- Review became unsafe after a newer inventory movement: no partial invoice may save.
 req:=pg_temp.prepare_dated(e,payload);perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',i,'units',1,'amount',6000));before_state:=public.sahay_accounting_snapshot(e);
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected later-stock rejection';exception when others then if sqlerrm not like 'Cannot backdate %' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state or exists(select 1 from sahay.document_bundles where id=req) then raise exception 'Unsafe historical entry left partial effects';end if;
 -- A separate payment date affects money in its own period, not the sale period.
 payload:=jsonb_build_object('kind','dated_trade','trade_kind','sale','date',today-4,'payment_date',today-1,'terms','bank','account','bank','account_id',bank,'party_id',c,'lines',jsonb_build_array(jsonb_build_object('item_id',j,'units',1,'price',10000)));
 req:=pg_temp.prepare_dated(e,payload);r:=public.sahay_ai_action(e,req,'confirm',1);invoice:=(r->>'invoice_id')::uuid;
 if not exists(select 1 from sahay.postings p where p.kind='receipt' and p.source_id in(select posting_id from sahay.bundle_lines where bundle_id=invoice) and (p.created_at at time zone 'Asia/Kolkata')::date=today-1) then raise exception 'Separate payment date was not used';end if;
 -- An already-overdue credit due date is legal relative to its historical transaction.
 payload:=jsonb_build_object('kind','dated_trade','trade_kind','sale','date',today-3,'due_date',today-1,'terms','credit','party_id',c,'lines',jsonb_build_array(jsonb_build_object('item_id',j,'units',1,'price',10000)));
 req:=pg_temp.prepare_dated(e,payload);r:=public.sahay_ai_action(e,req,'confirm',1);invoice:=(r->>'invoice_id')::uuid;
 if not exists(select 1 from sahay.payment_dates d join sahay.bundle_lines l on l.posting_id=d.posting_id where l.bundle_id=invoice and d.due_date=today-1) then raise exception 'Historical due date lost';end if;
 -- Future dates, invalid payment ordering and mixed cash/due data are rejected before saving.
 begin perform pg_temp.prepare_dated(e,payload||jsonb_build_object('date',today+1));raise exception 'Expected future date rejection';exception when others then if sqlerrm not like 'Select a valid transaction%' then raise;end if;end;
 begin perform pg_temp.prepare_dated(e,(payload-'due_date')||jsonb_build_object('terms','cash','account','cash','account_id',cash,'payment_date',today-4));raise exception 'Expected payment date rejection';exception when others then if sqlerrm not like 'Payment date%' then raise;end if;end;
 begin perform pg_temp.prepare_dated(e,payload||jsonb_build_object('terms','cash'));raise exception 'Expected cash due date rejection';exception when others then if sqlerrm not like 'A fully paid%' then raise;end if;end;
 -- Historical purchase and partial-sale accounting use the same dated protocol.
 k:=public.sahay_add_master(e,'item','Rice');
 payload:=jsonb_build_object('kind','dated_trade','trade_kind','purchase','date',today-3,'payment_date',today-2,'terms','cash','account','cash','account_id',cash,'party_id',s,'lines',jsonb_build_array(jsonb_build_object('item_id',k,'units',3,'price',1000)));
 req:=pg_temp.prepare_dated(e,payload);perform public.sahay_ai_action(e,req,'confirm',1);
 if (select units from sahay.items where id=k)<>3 then raise exception 'Dated purchase stock missing';end if;
 payload:=jsonb_build_object('kind','dated_trade','trade_kind','sale','date',today-2,'payment_date',today-1,'due_date',today+2,'terms','partial','paid_amount',500,'account','cash','account_id',cash,'party_id',c,'lines',jsonb_build_array(jsonb_build_object('item_id',k,'units',1,'price',2000)));
 req:=pg_temp.prepare_dated(e,payload);r:=public.sahay_ai_action(e,req,'confirm',1);invoice:=(r->>'invoice_id')::uuid;
 if (select sum(amount) from sahay.postings where kind='receipt' and source_id in(select posting_id from sahay.bundle_lines where bundle_id=invoice))<>500 then raise exception 'Partial payment became full settlement';end if;
 if not exists(select 1 from sahay.payment_dates d join sahay.bundle_lines l on l.posting_id=d.posting_id where l.bundle_id=invoice and d.due_date=today+2) then raise exception 'Partial balance lost its due date';end if;
 -- A positive current bank balance does not authorise a payment before the funds existed.
 latebank:=(public.sahay_money(e,gen_random_uuid(),'account','{"name":"Late funds","opening":10000}')->>'id')::uuid;
 payload:=jsonb_build_object('kind','dated_trade','trade_kind','purchase','date',today-1,'payment_date',today-1,'terms','bank','account','bank','account_id',latebank,'party_id',s,'lines',jsonb_build_array(jsonb_build_object('item_id',k,'units',1,'price',1000)));
 begin perform pg_temp.prepare_dated(e,payload);raise exception 'Expected historical funds rejection';exception when others then if sqlerrm<>'Insufficient funds on the requested payment date' then raise;end if;end;
 -- Even enough money on that date must not make a later account prefix negative.
 update sahay.postings p set created_at=(today-10+time '12:00') at time zone 'Asia/Kolkata' where p.id in(select posting_id from sahay.money_entries where account_id=latebank);
 stock:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','expense','amount',9000,'account','bank','account_id',latebank));update sahay.postings set created_at=(today-1+time '12:00') at time zone 'Asia/Kolkata' where id=stock;
 perform public.sahay_money(e,gen_random_uuid(),'opening',jsonb_build_object('account_id',latebank,'amount',10000));
 k:=public.sahay_add_master(e,'item','Funds check item');
 payload:=payload||jsonb_build_object('date',today-3,'payment_date',today-2,'lines',jsonb_build_array(jsonb_build_object('item_id',k,'units',1,'price',5000)));
 begin perform pg_temp.prepare_dated(e,payload);raise exception 'Expected future balance rejection';exception when others then if sqlerrm<>'Historical payment would make a later account balance negative' then raise;end if;end;
 -- Recording timestamps survive normal backup and remapped restore.
 bk:=public.sahay_backup(e);restore:=public.sahay_restore_backup(e,gen_random_uuid(),bk);
 if exists(select 1 from sahay.postings where entity_id=restore and recorded_at<created_at) then raise exception 'Restored recording audit is inconsistent';end if;
 if (select count(*) from sahay.postings where entity_id=restore and (created_at at time zone 'Asia/Kolkata')::date=today-2)<>(select count(*) from sahay.postings where entity_id=e and (created_at at time zone 'Asia/Kolkata')::date=today-2) then raise exception 'Historical dates changed on restore';end if;
 if has_function_privilege('authenticated','sahay.ai_review_before_dated(uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','sahay.ai_action_before_dated(uuid,uuid,text,integer)','EXECUTE') then raise exception 'Private dated helpers exposed';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000902',true);
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected outsider rejection';exception when insufficient_privilege then null;end;
 raise notice 'Structured SQL passed: historical sale/cash dates, separate payment, overdue credit, audit/restore, balance and stock, no draft writes, retries, unsafe-later-stock rollback, validation and isolation.';
end $$;
rollback;
