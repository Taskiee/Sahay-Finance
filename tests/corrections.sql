begin;
insert into auth.users values('00000000-0000-0000-0000-000000000001',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Test','Test','','Trading / Distribution','1 April');
do $$
declare entity uuid; invoice uuid; returned uuid; receipt uuid; opening uuid; result uuid; restored uuid; backup jsonb; snapshot jsonb;
begin
 select id into entity from sahay.entities limit 1;
 perform public.sahay_create_sample(entity);
 select id into entity from sahay.entities where name='Sahay Sample Retail Shop';
 select id into invoice from sahay.postings where entity_id=entity and kind='sale';
 select id into returned from sahay.postings where entity_id=entity and kind='sale_return';
 select id into receipt from sahay.postings where entity_id=entity and kind='receipt';
 select id into opening from sahay.postings where entity_id=entity and kind='opening';
 begin
  perform public.sahay_void_posting(entity,invoice,'Wrong sale');
  raise exception 'Expected linked record rejection';
 exception when others then if sqlerrm<>'Reverse linked payments and returns first' then raise;end if;end;
 result:=public.sahay_void_posting(entity,receipt,'Receipt error');
 if public.sahay_void_posting(entity,receipt,'Receipt error')<>result then raise exception 'Reversal retry duplicated';end if;
 perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','receipt','source_id',invoice,'amount',10000,'account','cash'));
 if (public.sahay_accounting_snapshot(entity)#>>'{balances,receivable}')::bigint<>30000 then raise exception 'Reversed receipt allocation remained active';end if;
 select id into receipt from sahay.postings where entity_id=entity and kind='receipt' and not voided;
 perform public.sahay_void_posting(entity,receipt,'Second receipt error');
 perform public.sahay_void_posting(entity,returned,'Return error');
 perform public.sahay_void_posting(entity,invoice,'Invoice error');
 snapshot:=public.sahay_finance_snapshot(entity);
 if (snapshot#>>'{balances,receivable}')::bigint<>0 or (snapshot#>>'{items,0,units}')::bigint<>10 then raise exception 'Reversal balances mismatch';end if;
 begin
  perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object('kind','receipt','source_id',invoice,'amount',10000,'account','cash'));
  raise exception 'Expected reversed source rejection';
 exception when others then if sqlerrm<>'The source document has been reversed' then raise;end if;end;
 begin
  perform public.sahay_void_posting(entity,opening,'Opening error');
  raise exception 'Expected negative cash rejection';
 exception when others then if sqlerrm<>'Reversal would make a money account negative' then raise;end if;end;
 backup:=public.sahay_backup(entity);
 restored:=public.sahay_restore_backup(entity,gen_random_uuid(),backup);
 if public.sahay_accounting_snapshot(entity)->'balances'<>public.sahay_accounting_snapshot(restored)->'balances'
  or jsonb_array_length(public.sahay_finance_snapshot(restored)->'corrections')<>4 then raise exception 'Correction backup mismatch';end if;
 raise notice 'Reversals, retries, allocation recovery, blocked links, negative cash and backup passed';
end $$;
rollback;
