begin;
insert into auth.users values ('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('First','First','','Trading / Distribution','1 April');
do $$
declare first_entity uuid; second_entity uuid; first_item uuid; second_item uuid; customer uuid; invoice uuid; plan uuid:=gen_random_uuid(); snapshot jsonb;
begin
 select id into first_entity from sahay.entities limit 1;
 first_item:=public.sahay_add_master(first_entity,'item','Oil');
 customer:=public.sahay_add_master(first_entity,'party','Customer','customer');
 perform public.sahay_post(first_entity,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',public.sahay_add_master(first_entity,'party','Supplier','supplier'),'item_id',first_item,'units',10,'amount',100000));
 invoice:=public.sahay_post(first_entity,gen_random_uuid(),jsonb_build_object('kind','sale','party_id',customer,'item_id',first_item,'units',3,'amount',60000));
 perform public.sahay_save_planning(first_entity,'dates',jsonb_build_object('id',invoice,'due','2026-11-20','expected','2026-11-21','note','Promise'));
 perform public.sahay_save_planning(first_entity,'stock',jsonb_build_object('id',first_item,'minimum',10,'reorder',20));
 perform public.sahay_save_planning(first_entity,'plan',jsonb_build_object('id',plan,'label','Rent','date','2026-11-25','amount',10000,'direction','out','scenario',false));
 perform public.sahay_save_planning(first_entity,'plan',jsonb_build_object('id',plan,'label','Rent','date','2026-11-26','amount',10000,'direction','out','scenario',false));
 snapshot:=public.sahay_dashboard_snapshot(first_entity);
 if jsonb_array_length(snapshot->'cash_plans')<>1 or snapshot#>>'{payment_dates,0,note}'<>'Promise' then raise exception 'Planning persistence mismatch'; end if;
 begin
  perform public.sahay_save_planning(first_entity,'plan',jsonb_build_object('id',plan,'label','Invalid','date','2026-11-26','amount',-100,'direction','out','scenario',false));
  raise exception 'Expected invalid amount rejection';
 exception when check_violation then null;
 end;
 if public.sahay_dashboard_snapshot(first_entity)<>snapshot then raise exception 'Failed save changed data'; end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 perform public.sahay_initial_setup('Second','Second','','Trading / Distribution','1 April');
 select id into second_entity from sahay.entities where name='Second';
 second_item:=public.sahay_add_master(second_entity,'item','Second Item');
 begin
  perform public.sahay_dashboard_snapshot(first_entity);raise exception 'Expected access denial';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.sahay_save_planning(second_entity,'stock',jsonb_build_object('id',first_item,'minimum',1,'reorder',1));raise exception 'Expected foreign item rejection';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.sahay_save_planning(second_entity,'plan',jsonb_build_object('id',plan,'label','Overwrite','date','2026-11-25','amount',100,'direction','out','scenario',false));raise exception 'Expected foreign plan rejection';
 exception when insufficient_privilege then null;
 end;
 perform public.sahay_save_planning(second_entity,'remove_plan',jsonb_build_object('id',plan));
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 if public.sahay_dashboard_snapshot(first_entity)<>snapshot then raise exception 'Cross-workspace mutation'; end if;
 raise notice 'Planning persistence, retry, rollback, and cross-workspace access passed';
end $$;
rollback;
