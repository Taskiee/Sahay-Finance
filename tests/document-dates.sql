begin;
insert into auth.users values('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Dates','Dates','','Trading / Distribution','1 April');
do $$
declare e uuid; other uuid; customer uuid; supplier uuid; item uuid; bundle uuid:=gen_random_uuid(); line_a uuid; line_b uuid; before_state jsonb;
begin
 select id into e from sahay.entities where name='Dates';customer:=public.sahay_add_master(e,'party','Customer','customer');supplier:=public.sahay_add_master(e,'party','Supplier','supplier');item:=public.sahay_add_master(e,'item','Item');
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',supplier,'item_id',item,'units',10,'amount',10000));
 perform public.sahay_post_bundle(e,bundle,jsonb_build_object('kind','sale','party_id',customer,'lines',jsonb_build_array(jsonb_build_object('item_id',item,'units',2,'price',2000),jsonb_build_object('item_id',item,'units',3,'price',2000))));
 select posting_id into line_a from sahay.bundle_lines where bundle_id=bundle and position=1;
 select posting_id into line_b from sahay.bundle_lines where bundle_id=bundle and position=2;
 perform public.sahay_save_planning(e,'dates',jsonb_build_object('id',line_a,'due','2026-11-20'));
 perform public.sahay_save_document_dates(e,bundle,'2026-11-25','Customer promise','2026-11-22');
 perform public.sahay_save_document_dates(e,bundle,'2026-11-25','Customer promise','2026-11-23');
 if (select count(*) from sahay.payment_dates where entity_id=e)<>2
  or (select due_date from sahay.payment_dates where posting_id=line_a)<>'2026-11-20'
  or (select due_date from sahay.payment_dates where posting_id=line_b)<>'2026-11-22'
  or (select count(*) from sahay.payment_dates where entity_id=e and expected_date='2026-11-25')<>2 then raise exception 'Grouped dates or original due preservation failed';end if;
 if public.sahay_dashboard_snapshot(e)->>'document_date_editing'<>'true' then raise exception 'Capability missing';end if;
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','receipt','source_id',line_a,'amount',4000,'account','cash'));
 perform public.sahay_save_document_dates(e,bundle,'2026-11-28','Updated promise',null);
 if (select expected_date from sahay.payment_dates where posting_id=line_a)<>'2026-11-25' or (select expected_date from sahay.payment_dates where posting_id=line_b)<>'2026-11-28' then raise exception 'Settled line was changed or open line missed';end if;
 before_state:=public.sahay_dashboard_snapshot(e);
 begin perform public.sahay_save_document_dates(e,bundle,'2026-12-01',repeat('x',301),null);raise exception 'Expected bad note';exception when others then if sqlerrm<>'Use a note of up to 300 characters' then raise;end if;end;
 if public.sahay_dashboard_snapshot(e)<>before_state then raise exception 'Failed save changed dates';end if;
 update sahay.memberships set role='Accountant';
 begin perform public.sahay_save_document_dates(e,bundle,'2026-12-01','',null);raise exception 'Accountant changed dates';exception when insufficient_privilege then null;end;
 update sahay.memberships set role='Staff';perform public.sahay_save_document_dates(e,bundle,null,'Unconfirmed',null);
 if (select expected_date from sahay.payment_dates where posting_id=line_b) is not null then raise exception 'Expected date did not clear';end if;
 update sahay.memberships set role='Owner';
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','sale_return','source_id',line_b,'units',3,'amount',6000));
 begin perform public.sahay_save_document_dates(e,bundle,'2026-12-01','',null);raise exception 'Expected settled rejection';exception when others then if sqlerrm<>'No open invoice or bill found in this business' then raise;end if;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 perform public.sahay_initial_setup('Other','Other','','Trading / Distribution','1 April');select id into other from sahay.entities where name='Other';
 begin perform public.sahay_save_document_dates(other,bundle,'2026-12-01','',null);raise exception 'Cross-workspace date write';exception when others then if sqlerrm<>'No open invoice or bill found in this business' then raise;end if;end;
 raise notice 'Document dates: atomic updates, retries, due preservation, settled lines, clearing and access checks passed';
end $$;
rollback;
