begin;
insert into auth.users values('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Refund','Refund','','Trading / Distribution','1 April');
do $$
declare e uuid; other uuid; customer uuid; supplier uuid; item uuid; bill uuid; sale uuid; receipt uuid; payment uuid;
 sr uuid; sr2 uuid; pr uuid; pr2 uuid; req uuid:=gen_random_uuid(); payload jsonb; before_state jsonb; backup jsonb; restored uuid; result uuid;
begin
 select id into e from sahay.entities where name='Refund';customer:=public.sahay_add_master(e,'party','Customer','customer');supplier:=public.sahay_add_master(e,'party','Supplier','supplier');item:=public.sahay_add_master(e,'item','Item');
 perform public.sahay_post(e,gen_random_uuid(),'{"kind":"opening","amount":10000,"account":"cash"}');
 bill:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',supplier,'item_id',item,'units',10,'amount',5000));
 sale:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','sale','party_id',customer,'item_id',item,'units',10,'amount',10000));
 receipt:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','receipt','source_id',sale,'amount',4000,'account','cash'));
 payload:=jsonb_build_object('kind','sale_return','source_id',sale,'units',8,'refund_account','cash','note','Customer return');
 sr:=public.sahay_post_return(e,req,payload);if public.sahay_post_return(e,req,payload)<>sr then raise exception 'Return retry duplicated';end if;
 if (select refund_amount from sahay.postings where id=sr)<>2000 or (select units from sahay.items where id=item)<>8
  or (public.sahay_accounting_snapshot(e)#>>'{balances,receivable}')::bigint<>0 then raise exception 'Partial return/refund split failed';end if;
 sr2:=public.sahay_post_return(e,gen_random_uuid(),jsonb_build_object('kind','sale_return','source_id',sale,'units',2,'refund_account','cash'));
 if (select refund_amount from sahay.postings where id=sr2)<>2000 then raise exception 'Settled balance return failed';end if;
 before_state:=public.sahay_accounting_snapshot(e);
 begin perform public.sahay_post_return(e,gen_random_uuid(),payload);raise exception 'Expected excess return rejection';exception when others then if sqlerrm<>'Quantity exceeds remaining returnable units' then raise;end if;end;
 begin perform public.sahay_void_posting(e,receipt,'Incorrect receipt');raise exception 'Expected refund dependency protection';exception when others then if sqlerrm<>'Reverse refunded returns before reversing their source payments' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Rejected correction changed balances';end if;
 payment:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','payment','source_id',bill,'amount',2000,'account','cash'));
 pr:=public.sahay_post_return(e,gen_random_uuid(),jsonb_build_object('kind','purchase_return','source_id',bill,'units',8,'refund_account','bank'));
 pr2:=public.sahay_post_return(e,gen_random_uuid(),jsonb_build_object('kind','purchase_return','source_id',bill,'units',2,'refund_account','bank'));
 if (select refund_amount from sahay.postings where id=pr)<>1000 or (select refund_amount from sahay.postings where id=pr2)<>1000
  or (public.sahay_accounting_snapshot(e)#>>'{balances,payable}')::bigint<>0 or (select units from sahay.items where id=item)<>0 then raise exception 'Supplier refund failed';end if;
 perform sahay.validate_returns(e);backup:=public.sahay_backup(e);restored:=public.sahay_restore_backup(e,gen_random_uuid(),backup);
 if public.sahay_accounting_snapshot(e)->'balances'<>public.sahay_accounting_snapshot(restored)->'balances'
  or (select sum(refund_amount) from sahay.postings where entity_id=restored)<>6000 then raise exception 'Refund backup restoration failed';end if;
 begin perform public.sahay_restore_backup(e,gen_random_uuid(),jsonb_set(backup,ARRAY['postings',(select (ord-1)::text from jsonb_array_elements(backup->'postings') with ordinality v(row,ord) where row->>'id'=sr::text),'refund_amount'],'1000'));raise exception 'Expected refund metadata rejection';exception when others then if sqlerrm='Expected refund metadata rejection' then raise;end if;end;
 perform public.sahay_void_posting(e,pr2,'Reverse latest supplier return');perform public.sahay_void_posting(e,pr,'Reverse supplier return');perform public.sahay_void_posting(e,payment,'Reverse payment after refunds');
 perform public.sahay_void_posting(e,sr2,'Reverse latest customer return');perform public.sahay_void_posting(e,sr,'Reverse customer return');perform public.sahay_void_posting(e,receipt,'Reverse receipt after refunds');
 perform sahay.validate_returns(e);
 if (public.sahay_accounting_snapshot(e)#>>'{balances,cash}')::bigint<>10000 then raise exception 'Refund correction cash did not reconcile';end if;
 update sahay.memberships set role='Accountant';begin perform public.sahay_post_return(e,gen_random_uuid(),payload);raise exception 'Accountant returned stock';exception when insufficient_privilege then null;end;
 update sahay.memberships set role='Owner';
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);perform public.sahay_initial_setup('Other','Other','','Trading / Distribution','1 April');select id into other from sahay.entities where name='Other';
 begin perform public.sahay_post_return(other,gen_random_uuid(),payload);raise exception 'Foreign return allowed';exception when others then if sqlerrm<>'Select a matching original invoice or bill' then raise;end if;end;
 raise notice 'Refund splits, paid returns, excess prevention, correction dependencies, cash, stock, restore and access passed';
end $$;
rollback;
