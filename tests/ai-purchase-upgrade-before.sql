insert into auth.users values('00000000-0000-0000-0000-000000000080',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000080',false);
select public.sahay_initial_setup('AI upgrade','AI upgrade','','Trading / Distribution','1 April');
do $$declare e uuid;c uuid;s uuid;i uuid;r uuid:='00000000-0000-0000-0000-000000008001';claim uuid;begin
 select id into e from sahay.entities where name='AI upgrade';c:=public.sahay_add_master(e,'party','Customer','customer');s:=public.sahay_add_master(e,'party','Supplier','supplier');i:=public.sahay_add_master(e,'item','Oil','item');perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',i,'units',1,'amount',6000));
 claim:=(public.sahay_ai_request(e,r,repeat('a',64),'begin')->>'claim')::uuid;
 perform public.sahay_ai_request(e,r,repeat('a',64),'finish',claim,jsonb_build_object('text','Review sale','proposal',jsonb_build_object('kind','sale','terms','credit','party_id',c,'due_date','2099-01-01','lines',jsonb_build_array(jsonb_build_object('item_id',i,'units',1,'price',10000)))));
end $$;
