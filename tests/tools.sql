begin;
insert into auth.users values('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Test','Original','','Trading / Distribution','1 April');
do $$
declare original uuid; restored uuid; backup jsonb; restored_backup jsonb; request uuid:=gen_random_uuid(); item uuid; estimate uuid:=gen_random_uuid(); customer uuid;
begin
 select id into original from sahay.entities where name='Original';
 perform public.sahay_create_sample(original);
 select id into original from sahay.entities where name='Sahay Sample Retail Shop';
 perform public.sahay_preferences(original,'{"defaultAccount":"bank","options":{"general/zoom":"100%"}}');
 perform public.sahay_import_masters(original,request,'[{"name":"Rice","type":"item"},{"name":"Second Customer","type":"customer"}]');
 perform public.sahay_import_masters(original,request,'[{"name":"Rice","type":"item"},{"name":"Second Customer","type":"customer"}]');
 if (select count(*) from sahay.items where entity_id=original)<>2 then raise exception 'Import retry duplicated items';end if;
 begin
  perform public.sahay_import_masters(original,gen_random_uuid(),'[{"name":"New item","type":"item"},{"name":"Rice","type":"item"}]');
  raise exception 'Expected duplicate rejection';
 exception when others then if sqlerrm<>'Item already exists: Rice' then raise;end if;
 end;
 if exists(select 1 from sahay.items where entity_id=original and name='New item') then raise exception 'Failed import left partial data';end if;
 select id into item from sahay.items where entity_id=original and name='Cooking Oil 1 L';
 select id into customer from sahay.parties where entity_id=original and kind='customer' limit 1;
 perform public.sahay_save_document(original,jsonb_build_object('id',estimate,'kind','estimate','party_id',customer,'item_id',item,'units',1,'unit_price',20000,'date','2026-11-18','version',0));
 perform public.sahay_convert_document(original,estimate);
 backup:=public.sahay_backup(original);
 request:=gen_random_uuid();
 restored:=public.sahay_restore_backup(original,request,backup);
 if public.sahay_restore_backup(original,request,backup)<>restored then raise exception 'Restore retry duplicated business';end if;
 restored_backup:=public.sahay_backup(restored);
 if public.sahay_accounting_snapshot(original)->'balances' <> public.sahay_accounting_snapshot(restored)->'balances'
  or jsonb_array_length(restored_backup->'documents')<>2 or jsonb_array_length(restored_backup->'postings')<>7 then raise exception 'Restore differs from backup';end if;
 begin
  perform public.sahay_restore_backup(original,gen_random_uuid(),backup||'{"journal":[]}');
  raise exception 'Expected corrupt backup rejection';
 exception when others then if sqlerrm<>'Backup journal does not balance' then raise;end if;
 end;
 if (select count(*) from sahay.entities where name like '%(restored)')<>1 then raise exception 'Failed restore left business';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 begin perform public.sahay_backup(original);raise exception 'Expected access denial';
 exception when insufficient_privilege then null;end;
 begin perform public.sahay_restore_backup(original,gen_random_uuid(),backup);raise exception 'Expected restore denial';
 exception when insufficient_privilege then null;end;
 raise notice 'Imports, rollback, preferences, backup round-trip, restore retries and workspace isolation passed';
end $$;
rollback;
