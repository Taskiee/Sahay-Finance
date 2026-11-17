begin;
insert into auth.users values ('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Test Organisation','Test Shop','','Trading / Distribution','1 April');
select public.sahay_initial_setup('Retry Organisation','Retry Shop','','Trading / Distribution','1 April');
do $$
declare
 entity uuid; customer uuid; supplier uuid; item uuid; bill uuid; invoice uuid; receipt uuid;
 request uuid:=gen_random_uuid(); payload jsonb; snapshot jsonb; before_failure jsonb;
begin
 if (select count(*) from sahay.entities)<>1 then raise exception 'Setup retry duplicated workspace'; end if;
 select id into entity from sahay.entities limit 1;
 customer:=public.sahay_add_master(entity,'party','Customer','customer');
 supplier:=public.sahay_add_master(entity,'party','Supplier','supplier');
 item:=public.sahay_add_master(entity,'item','Item A');
 perform public.sahay_post(entity,gen_random_uuid(),'{"kind":"opening","amount":200000,"account":"cash"}');
 bill:=public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','purchase','amount',100000,'units',10,'party_id',supplier,'item_id',item));
 invoice:=public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','sale','amount',60000,'units',3,'party_id',customer,'item_id',item));
 payload:=jsonb_build_object('kind','receipt','amount',25000,'account','cash','source_id',invoice);
 receipt:=public.sahay_post(entity,request,payload);
 if public.sahay_post(entity,request,payload)<>receipt then raise exception 'Retry duplicated posting'; end if;
 perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','payment','amount',100000,'account','cash','source_id',bill));
 perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','sale_return','amount',20000,'units',1,'source_id',invoice));
 perform public.sahay_post(entity,gen_random_uuid(),'{"kind":"expense","amount":5000,"account":"cash"}');
 snapshot:=public.sahay_accounting_snapshot(entity);
 if (snapshot#>>'{balances,cash}')::bigint<>120000
 or (snapshot#>>'{balances,receivable}')::bigint<>15000
 or (snapshot#>>'{balances,payable}')::bigint<>0
 or (snapshot#>>'{items,0,units}')::bigint<>8
 or (snapshot#>>'{balances,inventory}')::bigint<>80000 then raise exception 'Balances do not reconcile'; end if;
 if exists(select 1 from sahay.journal group by posting_id having sum(debit_minus_credit)<>0) then raise exception 'Unbalanced journal'; end if;
 if -(snapshot#>>'{balances,sales}')::bigint-(snapshot#>>'{balances,cogs}')::bigint-(snapshot#>>'{balances,expense}')::bigint<>15000 then raise exception 'Profit mismatch'; end if;
 before_failure:=snapshot;
 begin
  perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','sale','amount',10000,'units',9,'party_id',customer,'item_id',item));
  raise exception 'Expected insufficient stock';
 exception when others then
  if sqlerrm<>'Insufficient stock' then raise; end if;
 end;
 begin
  perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','receipt','amount',15001,'account','cash','source_id',invoice));
  raise exception 'Expected overpayment rejection';
 exception when others then
  if sqlerrm<>'Amount exceeds outstanding balance' then raise; end if;
 end;
 begin
  perform public.sahay_post(entity,request,payload||'{"amount":26000}');
  raise exception 'Expected retry conflict';
 exception when others then
  if sqlerrm<>'Request already used for different data' then raise; end if;
 end;
 if public.sahay_accounting_snapshot(entity)<>before_failure then raise exception 'Rejected posting changed state'; end if;
 begin
  perform public.sahay_post(entity,gen_random_uuid(),'{"kind":"expense","amount":999999,"account":"cash"}');
  raise exception 'Expected insufficient funds';
 exception when others then
  if sqlerrm<>'Insufficient funds' then raise; end if;
 end;
 if public.sahay_accounting_snapshot(entity)<>before_failure then raise exception 'Rejected expense changed state'; end if;
 bill:=public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','purchase','amount',20000,'units',2,'party_id',supplier,'item_id',item));
 perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','purchase_return','amount',10000,'units',1,'source_id',bill));
 snapshot:=public.sahay_accounting_snapshot(entity);
 if (snapshot#>>'{items,0,units}')::bigint<>9 or (snapshot#>>'{balances,payable}')::bigint<>-10000 then raise exception 'Purchase return mismatch'; end if;
 perform public.sahay_post(entity,gen_random_uuid(),'{"kind":"transfer","amount":20000,"account":"cash"}');
 snapshot:=public.sahay_accounting_snapshot(entity);
 if (snapshot#>>'{balances,cash}')::bigint+(snapshot#>>'{balances,bank}')::bigint<>120000 then raise exception 'Transfer changed total funds'; end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 begin
  perform public.sahay_accounting_snapshot(entity);
  raise exception 'Expected access denial';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.sahay_post(entity,gen_random_uuid(),'{"kind":"opening","amount":100,"account":"cash"}');
  raise exception 'Expected posting access denial';
 exception when insufficient_privilege then null;
 end;
 raise notice 'Posting, retry, stock, allocation, profit, transfer and workspace access checks passed';
end $$;
rollback;
