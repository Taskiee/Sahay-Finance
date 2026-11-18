begin;
insert into auth.users values ('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Test','Test','','Trading / Distribution','1 April');
do $$
declare entity uuid; customer uuid; supplier uuid; item uuid; estimate uuid:=gen_random_uuid();
 payload jsonb; order_result jsonb; posted jsonb; purchase uuid:=gen_random_uuid(); other uuid;
begin
 select id into entity from sahay.entities limit 1;
 customer:=public.sahay_add_master(entity,'party','Customer','customer');
 supplier:=public.sahay_add_master(entity,'party','Supplier','supplier');
 item:=public.sahay_add_master(entity,'item','Item');
 payload:=jsonb_build_object('id',estimate,'kind','estimate','party_id',customer,'item_id',item,'units',2,'unit_price',20000,'date','2026-11-18','due','2026-11-25','notes','Test','version',0);
 perform public.sahay_save_document(entity,payload);
 perform public.sahay_save_document(entity,payload);
 if (select count(*) from sahay.trade_documents)<>1 or exists(select 1 from sahay.postings) then raise exception 'Save is not idempotent or posted prematurely'; end if;
 payload:=payload||'{"notes":"Updated","version":1}';
 perform public.sahay_save_document(entity,payload);
 begin
  perform public.sahay_save_document(entity,payload||'{"notes":"Stale","version":1}');
  raise exception 'Expected version conflict';
 exception when others then if sqlerrm<>'Document changed. Reload before editing' then raise;end if;
 end;
 order_result:=public.sahay_convert_document(entity,estimate);
 if public.sahay_convert_document(entity,estimate)<>order_result then raise exception 'Conversion retry mismatch'; end if;
 begin
  perform public.sahay_convert_document(entity,(order_result->>'id')::uuid);
  raise exception 'Expected stock rejection';
 exception when others then if sqlerrm<>'Insufficient stock' then raise;end if;
 end;
 if exists(select 1 from sahay.postings) or exists(select 1 from sahay.trade_documents where id=(order_result->>'id')::uuid and converted_posting_id is not null) then raise exception 'Failed conversion changed records';end if;
 perform public.sahay_save_document(entity,jsonb_build_object('id',purchase,'kind','purchase-order','party_id',supplier,'item_id',item,'units',10,'unit_price',10000,'date','2026-11-18','version',0));
 posted:=public.sahay_convert_document(entity,purchase);
 if public.sahay_convert_document(entity,purchase)<>posted then raise exception 'Purchase retry duplicated';end if;
 posted:=public.sahay_convert_document(entity,(order_result->>'id')::uuid);
 if public.sahay_convert_document(entity,(order_result->>'id')::uuid)<>posted then raise exception 'Invoice retry duplicated';end if;
 if (select count(*) from sahay.postings)<>2 or (select units from sahay.items where id=item)<>8 then raise exception 'Conversion posting mismatch';end if;
 if not exists(select 1 from sahay.payment_dates where posting_id=(posted->>'id')::uuid and due_date='2026-11-25') then raise exception 'Due date lost';end if;
 begin
  perform public.sahay_save_document(entity,payload||'{"version":2,"notes":"Changed after conversion"}');
  raise exception 'Expected converted edit rejection';
 exception when others then if sqlerrm<>'Converted document cannot be edited' then raise;end if;
 end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 perform public.sahay_initial_setup('Other','Other','','Trading / Distribution','1 April');
 select id into other from sahay.entities where name='Other';
 begin
  perform public.sahay_convert_document(other,estimate);
  raise exception 'Expected document rejection';
 exception when others then if sqlerrm<>'Document unavailable' then raise;end if;
 end;
 begin
  perform public.sahay_save_document(other,payload);
  raise exception 'Expected foreign edit denial';
 exception when insufficient_privilege then null;
 end;
 raise notice 'Document persistence, optimistic edits, conversions, retry, stock rollback, dates and workspace isolation passed';
end $$;
rollback;
