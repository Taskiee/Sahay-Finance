begin;
insert into auth.users values('00000000-0000-0000-0000-000000000121',now()),('00000000-0000-0000-0000-000000000122',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000121',true);
select public.sahay_initial_setup('Phase 2','Phase 2 Shop','','Trading / Distribution','1 April');
create function pg_temp.prepare(e uuid,data jsonb) returns uuid language plpgsql as $$declare req uuid:=gen_random_uuid();claim uuid;begin
 update sahay.ai_attempts set created_at=now()-interval '2 minutes';claim:=(public.sahay_ai_request(e,req,repeat('a',64),'begin')->>'claim')::uuid;
 perform public.sahay_ai_request(e,req,repeat('a',64),'finish',claim,jsonb_build_object('text','Review','proposal',data));return req;
end $$;
create function pg_temp.save(e uuid,data jsonb) returns uuid language plpgsql as $$declare req uuid;r jsonb;begin req:=pg_temp.prepare(e,data);r:=public.sahay_ai_action(e,req,'confirm',1);if public.sahay_ai_action(e,req,'confirm',1)<>r then raise exception 'Retry changed result';end if;return (r->>'invoice_id')::uuid;end $$;
do $$declare e uuid;org uuid;bank uuid;cash uuid;c uuid;s uuid;i uuid;j uuid;quote uuid;ord uuid;challan uuid;invoice uuid;po uuid;bill uuid;req uuid;doc uuid;ret uuid;original_buy uuid;restored uuid;backup jsonb;data jsonb;r jsonb;before_state jsonb;today date:=(now() at time zone 'Asia/Kolkata')::date;k text;
begin
 select id,organisation_id into e,org from sahay.entities where name='Phase 2 Shop';bank:=(public.sahay_money(e,gen_random_uuid(),'account','{"name":"Main bank","opening":100000}') ->>'id')::uuid;select id into cash from sahay.money_accounts where entity_id=e and kind='cash';
 c:=public.sahay_add_master(e,'party','Customer','customer');s:=public.sahay_add_master(e,'party','Supplier','supplier');i:=public.sahay_add_master(e,'item','Oil');j:=public.sahay_add_master(e,'item','Rice');
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',i,'units',20,'amount',120000));original_buy:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',j,'units',10,'amount',20000));
 data:=jsonb_build_object('kind','trade_document','trade_kind','estimate','party_id',c,'date',today,'due_date',today+7,'note','Quotation','lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',2,'unit_price',10000),jsonb_build_object('item_id',j,'units',1,'unit_price',5000)));
 before_state:=public.sahay_accounting_snapshot(e);req:=pg_temp.prepare(e,data);if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Draft changed books';end if;quote:=(public.sahay_ai_action(e,req,'confirm',1)->>'invoice_id')::uuid;
 if public.sahay_accounting_snapshot(e)->'balances'<>before_state->'balances' or (select units from sahay.items where id=i)<>20 then raise exception 'Quotation moved stock/money';end if;
 begin perform pg_temp.prepare(e,jsonb_build_object('kind','convert_document','document_id',quote,'target_kind','sale-order','date',today,'lines',jsonb_build_array(jsonb_build_object('position',1,'units',1))));raise exception 'Expected partial quotation rejection';exception when others then if sqlerrm<>'Convert the complete quotation to an order' then raise;end if;end;
 ord:=pg_temp.save(e,jsonb_build_object('kind','convert_document','document_id',quote,'target_kind','sale-order','date',today,'lines','[{"position":1,"units":2},{"position":2,"units":1}]'::jsonb));
 challan:=pg_temp.save(e,jsonb_build_object('kind','convert_document','document_id',ord,'target_kind','challan','date',today,'lines','[{"position":1,"units":1}]'::jsonb));
 if (select units from sahay.items where id=i)<>20 then raise exception 'Challan moved stock';end if;
 invoice:=pg_temp.save(e,jsonb_build_object('kind','convert_document','document_id',challan,'target_kind','invoice','date',today,'lines','[{"position":1,"units":1}]'::jsonb));
 if (select units from sahay.items where id=i)<>19 or (public.sahay_accounting_snapshot(e)#>>'{balances,receivable}')::bigint<>10000 then raise exception 'Invoice conversion failed';end if;
 perform pg_temp.save(e,jsonb_build_object('kind','convert_document','document_id',ord,'target_kind','invoice','date',today,'lines','[{"position":1,"units":1},{"position":2,"units":1}]'::jsonb));
 if (public.sahay_accounting_snapshot(e)#>>'{balances,receivable}')::bigint<>25000 then raise exception 'Remaining order conversion failed';end if;
 foreach k in array array['proforma','sale-order','challan','purchase-order'] loop
  before_state:=public.sahay_accounting_snapshot(e);
  doc:=pg_temp.save(e,jsonb_build_object('kind','trade_document','trade_kind',k,'party_id',case when k='purchase-order' then s else c end,'date',today,'due_date',today+9,'note','','lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',1,'unit_price',case when k='purchase-order' then 6000 else 10000 end))));
  if public.sahay_accounting_snapshot(e)->'balances'<>before_state->'balances' then raise exception 'Document % moved balances',k;end if;
  perform pg_temp.save(e,jsonb_build_object('kind','convert_document','document_id',doc,'target_kind',case when k='purchase-order' then 'bill' else 'invoice' end,'date',today,'lines','[{"position":1,"units":1}]'::jsonb));
 end loop;
 -- A credit-only return needs no money account.
 ret:=pg_temp.save(e,jsonb_build_object('kind','return_document','return_kind','sale_return','document_id',invoice,'date',today,'reason','Wrong item','lines',jsonb_build_array(jsonb_build_object('source_id',(select posting_id from sahay.bundle_lines where bundle_id=invoice),'units',1))));
 if exists(select 1 from sahay.postings p join sahay.return_lines l on l.posting_id=p.id where l.document_id=ret and (p.refund_amount<>0 or p.amount<>10000)) then raise exception 'Credit return allocation failed';end if;
 -- Fully paid documents remain returnable and produce a named-account refund.
 bill:=public.sahay_post_bundle(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',1,'price',6000))));perform public.sahay_pay_bundle(e,gen_random_uuid(),jsonb_build_object('id',bill,'amount',6000,'account','bank','account_id',bank));
 before_state:=public.sahay_accounting_snapshot(e);ret:=pg_temp.save(e,jsonb_build_object('kind','return_document','return_kind','purchase_return','document_id',bill,'date',today,'reason','Supplier return','account_id',bank,'account','bank','lines',jsonb_build_array(jsonb_build_object('source_id',(select posting_id from sahay.bundle_lines where bundle_id=bill),'units',1))));
 if (public.sahay_accounting_snapshot(e)#>>'{balances,bank}')::bigint<>(before_state#>>'{balances,bank}')::bigint+6000 then raise exception 'Purchase refund did not reach named account';end if;
 invoice:=public.sahay_post_bundle(e,gen_random_uuid(),jsonb_build_object('kind','sale','party_id',c,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',2,'price',10000),jsonb_build_object('item_id',j,'units',2,'price',5000))));perform public.sahay_pay_bundle(e,gen_random_uuid(),jsonb_build_object('id',invoice,'amount',15000,'account','bank','account_id',bank));
 data:=jsonb_build_object('kind','return_document','return_kind','sale_return','document_id',invoice,'date',today,'reason','Mixed return','account_id',bank,'account','bank','lines',(select jsonb_agg(jsonb_build_object('source_id',l.posting_id,'units',1) order by l.position) from sahay.bundle_lines l where l.bundle_id=invoice));
 req:=pg_temp.prepare(e,data);select review into r from sahay.ai_sale_drafts where entity_id=e and request_id=req;
 if (r->>'total')::bigint<>15000 or (r->>'credit')::bigint<>10000 or (r->>'refund')::bigint<>5000 then raise exception 'Mixed credit/refund preview failed';end if;
 begin perform pg_temp.prepare(e,jsonb_set(data,'{account_id}',to_jsonb(cash))||'{"account":"cash"}');raise exception 'Expected refund funds guard';exception when others then if sqlerrm<>'Insufficient funds in the selected refund account' then raise;end if;end;
 perform public.sahay_pay_bundle(e,gen_random_uuid(),jsonb_build_object('id',invoice,'amount',4000,'account','bank','account_id',bank));
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected stale return review';exception when others then if sqlerrm<>'Source data or balance changed. Refresh the review before confirming' then raise;end if;end;
 perform public.sahay_ai_action(e,req,'review');before_state:=public.sahay_accounting_snapshot(e);ret:=(public.sahay_ai_action(e,req,'confirm',2)->>'invoice_id')::uuid;perform public.sahay_ai_action(e,req,'confirm',2);
 if (public.sahay_accounting_snapshot(e)#>>'{balances,bank}')::bigint<>(before_state#>>'{balances,bank}')::bigint-9000 then raise exception 'Stale refreshed refund incorrect';end if;
 -- Saving more return units than originally available is rejected before posting.
 begin perform pg_temp.prepare(e,jsonb_set(data,'{lines,0,units}','3'));raise exception 'Expected return quantity guard';exception when others then if sqlerrm<>'Quantity exceeds remaining returnable units' then raise;end if;end;
 doc:=pg_temp.save(e,jsonb_build_object('kind','trade_document','trade_kind','sale-order','party_id',c,'date',today,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',2,'unit_price',10000))));req:=pg_temp.prepare(e,jsonb_build_object('kind','convert_document','document_id',doc,'target_kind','invoice','date',today,'lines','[{"position":1,"units":1}]'::jsonb));
 perform public.sahay_save_document(e,jsonb_build_object('id',doc,'version',1,'kind','sale-order','party_id',c,'date',today,'lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',2,'unit_price',11000))));
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected source revision guard';exception when others then if sqlerrm<>'Source data or balance changed. Refresh the review before confirming' then raise;end if;end;
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',j,'units',1,'amount',9000));
 begin perform pg_temp.prepare(e,jsonb_build_object('kind','return_document','return_kind','purchase_return','document_id',original_buy,'date',today,'reason','Cost mismatch check','lines',jsonb_build_array(jsonb_build_object('source_id',original_buy,'units',1))));raise exception 'Expected carrying-cost guard';exception when others then if sqlerrm<>'Purchase return requires original cost to match current carrying cost' then raise;end if;end;
 begin update sahay.postings set units=0 where id=(select l.posting_id from sahay.bundle_lines l join sahay.trade_fulfilments f on f.target_bundle_id=l.bundle_id where f.entity_id=e limit 1);perform sahay.validate_trade_links(e);raise exception 'Expected invalid converted quantity rejection';exception when others then if sqlerrm<>'Invalid converted price' then raise;end if;end;
 backup:=public.sahay_backup(e);restored:=public.sahay_restore_backup(e,gen_random_uuid(),backup);
 if (select count(*) from sahay.trade_documents where entity_id=e)<>(select count(*) from sahay.trade_documents where entity_id=restored) or (select count(*) from sahay.return_documents where entity_id=e)<>(select count(*) from sahay.return_documents where entity_id=restored) then raise exception 'Document/return backup restoration failed';end if;
 insert into sahay.memberships values('00000000-0000-0000-0000-000000000122',org,'Accountant');perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000122',true);
 begin perform public.sahay_ai_action(e,req,'confirm',1);raise exception 'Expected read-only denial';exception when insufficient_privilege then null;end;
 if has_function_privilege('authenticated','sahay.ai_action_before_documents(uuid,uuid,text,integer)','EXECUTE') then raise exception 'Private helper exposed';end if;
 raise notice 'Phase2 SQL passed: five document kinds, all conversion routes, partial allocations, credit/paid/mixed returns, named refunds, retries, source staleness, quantity/funds guards and roles.';
end $$;
rollback;
