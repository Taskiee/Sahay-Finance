begin;
insert into auth.users values('00000000-0000-0000-0000-000000000001',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Return Cart','Return Cart','','Trading / Distribution','1 April');
do $$
declare e uuid; c uuid; s uuid; a uuid; b uuid; bill uuid:=gen_random_uuid(); sale uuid:=gen_random_uuid(); req uuid:=gen_random_uuid();
 x uuid; y uuid; payload jsonb; before_state jsonb; backup jsonb; restored uuid; account_before bigint;
begin
 select id into e from sahay.entities where name='Return Cart';c:=public.sahay_add_master(e,'party','Customer','customer');s:=public.sahay_add_master(e,'party','Supplier','supplier');a:=public.sahay_add_master(e,'item','A');b:=public.sahay_add_master(e,'item','B');
 perform public.sahay_post_bundle(e,bill,jsonb_build_object('kind','purchase','party_id',s,'lines',jsonb_build_array(jsonb_build_object('item_id',a,'units',10,'price',1000),jsonb_build_object('item_id',b,'units',10,'price',1000))));
 perform public.sahay_post_bundle(e,sale,jsonb_build_object('kind','sale','party_id',c,'lines',jsonb_build_array(jsonb_build_object('item_id',a,'units',2,'price',2000),jsonb_build_object('item_id',b,'units',2,'price',2000))));
 perform public.sahay_pay_bundle(e,gen_random_uuid(),jsonb_build_object('id',sale,'amount',8000,'account','cash'));
 perform public.sahay_post(e,gen_random_uuid(),'{"kind":"expense","amount":5000,"account":"cash"}');
 select posting_id into x from sahay.bundle_lines where bundle_id=sale and position=1;select posting_id into y from sahay.bundle_lines where bundle_id=sale and position=2;
 payload:=jsonb_build_object('kind','sale_return','source_id',sale,'refund_account','cash','note','Two-item paid return','lines',jsonb_build_array(jsonb_build_object('source_id',x,'units',1),jsonb_build_object('source_id',y,'units',1)));
 before_state:=public.sahay_accounting_snapshot(e);
 begin perform public.sahay_post_returns(e,req,payload);raise exception 'Expected insufficient refund funds';exception when others then if sqlerrm<>'Insufficient funds for refund' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Failed cart left partial stock or refund';end if;
 begin perform public.sahay_post_returns(e,req,jsonb_set(payload,'{lines,1,source_id}',to_jsonb(x::text)));raise exception 'Expected duplicate source rejection';exception when others then if sqlerrm<>'Duplicate or missing source line' then raise;end if;end;
 perform public.sahay_post(e,gen_random_uuid(),'{"kind":"opening","amount":1000,"account":"cash"}');
 update sahay.memberships set role='Staff';
 perform public.sahay_post_returns(e,req,payload);perform public.sahay_post_returns(e,req,payload);
 update sahay.memberships set role='Owner';
 if (select count(*) from sahay.return_documents where entity_id=e)<>1 or (select count(*) from sahay.return_lines where document_id=req)<>2
  or (select units from sahay.items where id=a)<>9 or (select units from sahay.items where id=b)<>9
  or (public.sahay_accounting_snapshot(e)#>>'{balances,cash}')::bigint<>0 then raise exception 'Cart retry, stock or refund total failed';end if;
 begin perform public.sahay_post_returns(e,req,payload||'{"note":"Different request"}');raise exception 'Expected changed retry rejection';exception when others then if sqlerrm<>'Return request already used' then raise;end if;end;
 before_state:=public.sahay_accounting_snapshot(e);
 begin perform public.sahay_pay_bundle(e,gen_random_uuid(),jsonb_build_object('id',sale,'amount',1,'account','cash'));raise exception 'Expected zero due protection';exception when others then if sqlerrm<>'Amount exceeds outstanding balance' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Post-refund payment changed data';end if;
 backup:=public.sahay_backup(e);restored:=public.sahay_restore_backup(e,gen_random_uuid(),backup);
 if (select count(*) from sahay.return_documents where entity_id=restored)<>1 or (select count(*) from sahay.return_lines where entity_id=restored)<>2
  or public.sahay_accounting_snapshot(e)->'balances'<>public.sahay_accounting_snapshot(restored)->'balances' then raise exception 'Cart backup links lost';end if;
 -- Different current carrying cost must reject a purchase return without changing stock.
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',a,'units',1,'amount',3000));
 select posting_id into x from sahay.bundle_lines where bundle_id=bill and position=1;
 before_state:=public.sahay_accounting_snapshot(e);
 begin perform public.sahay_post_return(e,gen_random_uuid(),jsonb_build_object('kind','purchase_return','source_id',x,'units',1,'refund_account','cash'));raise exception 'Expected carrying cost check';exception when others then if sqlerrm<>'Purchase return requires original cost to match current carrying cost' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Cost rejection changed data';end if;
 raise notice 'Return cart: atomic cash rollback, duplicate protection, staff entry, settled dues, backup and cost checks passed';
end $$;
rollback;
