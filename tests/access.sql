begin;
alter table auth.users add column if not exists email text;
insert into auth.users(id,email_confirmed_at,email) values
 ('00000000-0000-0000-0000-000000000001',now(),'owner@example.com'),
 ('00000000-0000-0000-0000-000000000002',now(),'staff@example.com'),
 ('00000000-0000-0000-0000-000000000003',now(),'accountant@example.com'),
 ('00000000-0000-0000-0000-000000000004',now(),'outsider@example.com'),
 ('00000000-0000-0000-0000-000000000005',null,'unverified@example.com');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Team','Team Shop','','Trading / Distribution','1 April');
do $$
declare entity uuid; posting uuid; listing jsonb;
begin
 select id into entity from sahay.entities limit 1;
 perform set_config('test.entity',entity::text,true);
 perform public.sahay_manage_access(entity,'invite','staff@example.com','Staff');
 perform public.sahay_manage_access(entity,'invite','accountant@example.com','Accountant');
 perform public.sahay_manage_access(entity,'invite','unverified@example.com','Staff');
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',true);
 if exists(select 1 from public.sahay_workspaces()) then raise exception 'Unverified invitation accepted';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 if not exists(select 1 from public.sahay_workspaces() where id=entity and role='Staff') then raise exception 'Staff invitation missing';end if;
 posting:=public.sahay_post(entity,gen_random_uuid(),'{"kind":"opening","amount":100000,"account":"cash"}');
 perform public.sahay_add_master(entity,'party','Staff customer','customer');
 begin
  perform public.sahay_manage_access(entity,'invite','outsider@example.com','Staff');
  raise exception 'Expected access administration denial';
 exception when insufficient_privilege then null;end;
 begin
  perform public.sahay_preferences(entity,'{"businessName":"Changed by staff"}');
  raise exception 'Expected settings denial';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
 if not exists(select 1 from public.sahay_workspaces() where id=entity and role='Accountant') then raise exception 'Accountant invitation missing';end if;
 listing:=public.sahay_finance_snapshot(entity);
 if listing#>>'{balances,cash}'<>'100000' then raise exception 'Accountant cannot read balances';end if;
 perform public.sahay_preferences(entity);
 begin
  perform public.sahay_post(entity,gen_random_uuid(),'{"kind":"opening","amount":1,"account":"cash"}');
  raise exception 'Expected read-only posting denial';
 exception when insufficient_privilege then null;end;
 begin
  perform public.sahay_add_master(entity,'item','Read-only attempt');
  raise exception 'Expected master denial';
 exception when insufficient_privilege then null;end;
 begin
  perform public.sahay_save_planning(entity,'plan',jsonb_build_object('id',gen_random_uuid(),'label','Attempt','date','2026-12-01','amount',100,'direction','out','scenario',false));
  raise exception 'Expected planning denial';
 exception when insufficient_privilege then null;end;
 begin
  perform public.sahay_void_posting(entity,posting,'Attempt');
  raise exception 'Expected reversal denial';
 exception when insufficient_privilege then null;end;
 begin
  perform public.sahay_create_sample(entity);
  raise exception 'Expected sample creation denial';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform public.sahay_manage_access(entity,'invite','accountant@example.com','Staff');
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
 perform public.sahay_post(entity,gen_random_uuid(),'{"kind":"expense","amount":100,"account":"cash"}');
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 perform public.sahay_manage_access(entity,'revoke','accountant@example.com');
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
 if exists(select 1 from public.sahay_workspaces()) then raise exception 'Revoked member still listed';end if;
 begin
  perform public.sahay_finance_snapshot(entity);
  raise exception 'Expected revoked read denial';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 begin
  perform public.sahay_manage_access(entity,'revoke','owner@example.com');
  raise exception 'Expected owner protection';
 exception when others then if sqlerrm<>'Owner access cannot be changed here' then raise;end if;end;
 perform public.sahay_manage_access(entity,'invite','outsider@example.com','Accountant');
 update sahay.access_invitations set expires_at=now()-interval '1 day' where email='outsider@example.com';
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
 if exists(select 1 from public.sahay_workspaces()) then raise exception 'Expired invitation accepted';end if;
 raise notice 'Role acceptance, verified email, staff writes, accountant reads, mutation denial, role changes and revocation passed';
end $$;
set local role authenticated;
do $$
begin
 begin
  perform public.sahay_post(current_setting('test.entity')::uuid,gen_random_uuid(),'{"kind":"opening","amount":100,"account":"cash"}');
  raise exception 'Authenticated outsider wrote to another workspace';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
