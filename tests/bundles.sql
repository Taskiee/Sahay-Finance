begin;
insert into auth.users values('00000000-0000-0000-0000-000000000001',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Bundle Org','Bundle Shop','','Trading / Distribution','1 April');
do $$
declare e uuid; customer uuid; supplier uuid; a uuid; b uuid; bill uuid:=gen_random_uuid(); sale uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); payload jsonb; before_state jsonb; snap jsonb; backup jsonb; restored uuid; line uuid;
begin
 select id into e from sahay.entities limit 1;
 customer:=public.sahay_add_master(e,'party','Customer','customer');
 supplier:=public.sahay_add_master(e,'party','Supplier','supplier');
 a:=public.sahay_add_master(e,'item','A'); b:=public.sahay_add_master(e,'item','B');
 perform public.sahay_post(e,gen_random_uuid(),'{"kind":"opening","amount":100000,"account":"cash"}');
 payload:=jsonb_build_object('kind','purchase','party_id',supplier,'due_date','2026-11-30','lines',jsonb_build_array(jsonb_build_object('item_id',a,'units',10,'price',1000),jsonb_build_object('item_id',b,'units',10,'price',2000)));
 perform public.sahay_post_bundle(e,bill,payload);
 perform public.sahay_post_bundle(e,bill,payload);
 if (select count(*) from sahay.bundle_lines where bundle_id=bill)<>2 or (select count(*) from sahay.payment_dates where entity_id=e and due_date='2026-11-30')<>2 then raise exception 'Bill retry or dates failed';end if;
 payload:=jsonb_build_object('kind','sale','party_id',customer,'lines',jsonb_build_array(jsonb_build_object('item_id',a,'units',2,'price',2000),jsonb_build_object('item_id',b,'units',3,'price',3000)));
 perform public.sahay_post_bundle(e,sale,payload);
 if (select units from sahay.items where id=a)<>8 or (select units from sahay.items where id=b)<>7 then raise exception 'Stock failed';end if;
 before_state:=public.sahay_accounting_snapshot(e);
 begin
  perform public.sahay_post_bundle(e,gen_random_uuid(),jsonb_set(payload,'{lines,1,units}','999'));
  raise exception 'Expected stock rejection';
 exception when others then if sqlerrm='Expected stock rejection' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Partial posting persisted';end if;
 payload:=jsonb_build_object('id',sale,'amount',5000,'account','cash');
 perform public.sahay_pay_bundle(e,req,payload);perform public.sahay_pay_bundle(e,req,payload);
 if (public.sahay_accounting_snapshot(e)#>>'{balances,receivable}')::bigint<>8000 then raise exception 'Partial collection or retry failed';end if;
 before_state:=public.sahay_accounting_snapshot(e);
 begin
  perform public.sahay_pay_bundle(e,gen_random_uuid(),jsonb_build_object('id',sale,'amount',9000,'account','cash'));
  raise exception 'Expected overpayment rejection';
 exception when others then if sqlerrm='Expected overpayment rejection' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Partial payment persisted';end if;
 select posting_id into line from sahay.bundle_lines where bundle_id=sale and position=2;
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','sale_return','source_id',line,'units',1,'amount',3000));
 if (select units from sahay.items where id=b)<>8 then raise exception 'Line return failed';end if;
 perform public.sahay_pay_bundle(e,gen_random_uuid(),jsonb_build_object('id',bill,'amount',10000,'account','cash'));
 backup:=public.sahay_backup(e); restored:=public.sahay_restore_backup(e,gen_random_uuid(),backup);
 snap:=public.sahay_accounting_snapshot(restored);
 if jsonb_array_length(snap->'bundles')<>2 or jsonb_array_length(snap->'bundle_lines')<>4 or snap->'balances'<>public.sahay_accounting_snapshot(e)->'balances' then raise exception 'Backup grouping failed';end if;
 update sahay.memberships set role='Accountant';
 begin
  perform public.sahay_pay_bundle(e,gen_random_uuid(),payload);
  raise exception 'Accountant wrote data';
 exception when insufficient_privilege then null;end;
 raise notice 'Bundle stock, retry, atomic rollback, payment, return, restore and permissions passed';
end $$;
rollback;
