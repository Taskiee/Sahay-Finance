begin;
insert into auth.users values('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Reports','Reports','','Trading / Distribution','1 April');
do $$declare e uuid;c uuid;i uuid;order_id uuid:=gen_random_uuid();r jsonb;before_state jsonb;begin
 select id into e from sahay.entities where name='Reports';c:=public.sahay_add_master(e,'party','Customer','customer');i:=public.sahay_add_master(e,'item','Item');
 perform public.sahay_stock(e,gen_random_uuid(),jsonb_build_object('kind','stock_opening','item_id',i,'units',10,'unit_cost',1000,'reason','Initial stock count'));
 perform public.sahay_save_document(e,jsonb_build_object('id',order_id,'kind','sale-order','version',0,'party_id',c,'date','2026-11-19','lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',10,'unit_price',2000))));
 perform public.sahay_fulfil_document(e,gen_random_uuid(),order_id,'invoice','[{"position":1,"units":3}]');
 before_state:=public.sahay_accounting_snapshot(e);
 r:=public.sahay_finance_snapshot(e);
 if r->>'operational_reports'<>'true' or jsonb_array_length(r->'documents')<>1 or jsonb_array_length(r->'trade_lines')<>1 or jsonb_array_length(r->'allocations')<>1
  or (r#>>'{allocations,0,units}')::bigint<>3 or jsonb_array_length(r->'journal')<2 then raise exception 'Report snapshot lacks linked progress or journal';end if;
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Report read changed business data';end if;
 update sahay.memberships set role='Accountant';r:=public.sahay_finance_snapshot(e);if r->>'operational_reports'<>'true' then raise exception 'Accountant cannot read reports';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 begin perform public.sahay_finance_snapshot(e);raise exception 'Foreign report access';exception when insufficient_privilege then null;end;
 raise notice 'Report snapshot retains data, includes progress and enforces read access';end $$;
set local role anon;
do $$begin perform public.sahay_finance_snapshot(gen_random_uuid());raise exception 'Anonymous report read';exception when insufficient_privilege then null;end $$;
reset role;
rollback;
