-- Correct 5. Run instead of Query 5. Enter your verified Sahay sign-in email.
begin;
do $seed$
declare
  target_email text := 'REPLACE_WITH_YOUR_SIGN_IN_EMAIL';
  owner_id uuid;
  org_id uuid;
  entity uuid;
  customer uuid;
  supplier uuid;
  item uuid;
  bill uuid;
  invoice uuid;
  snapshot jsonb;
begin
  if target_email = 'REPLACE_WITH_YOUR_SIGN_IN_EMAIL' then
    raise exception 'Replace the email placeholder with your Sahay sign-in email.';
  end if;
  select id into owner_id from auth.users where lower(email)=lower(btrim(target_email));
  if owner_id is null then
    raise exception 'No Auth user with that email in this Supabase project.';
  end if;
  if not exists (select 1 from auth.users where id=owner_id and email_confirmed_at is not null) then
    raise exception 'Confirm the email address in Sahay before running Correct 5.';
  end if;
  select organisation_id into org_id from sahay.memberships where user_id=owner_id and role='Owner' order by organisation_id limit 1;
  if org_id is null then
    raise exception 'No owned organisation found. Sign in and complete both business setup steps first.';
  end if;
  if (select count(*) from sahay.memberships where user_id=owner_id and role='Owner') > 1 then
    raise exception 'Multiple owned organisations found. Correct 5 needs an explicit organisation ID.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(org_id::text, 5));
  if exists (select 1 from sahay.entities where organisation_id=org_id and name='Sahay Sample Retail Shop') then
    raise notice 'Sample business already exists.';
    return;
  end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  insert into sahay.entities(organisation_id,name,industry,year_start)
    values(org_id,'Sahay Sample Retail Shop','Trading / Distribution','1 April') returning id into entity;
  customer := public.sahay_add_master(entity,'party','Meera Stores','customer');
  supplier := public.sahay_add_master(entity,'party','Gupta Traders','supplier');
  item := public.sahay_add_master(entity,'item','Cooking Oil 1 L');
  perform public.sahay_post(entity,gen_random_uuid(),'{"kind":"opening","amount":200000,"account":"cash"}');
  bill := public.sahay_post(entity,gen_random_uuid(),jsonb_build_object(
    'kind','purchase','amount',100000,'units',10,'party_id',supplier,'item_id',item));
  invoice := public.sahay_post(entity,gen_random_uuid(),jsonb_build_object(
    'kind','sale','amount',60000,'units',3,'party_id',customer,'item_id',item));
  perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object(
    'kind','receipt','amount',25000,'account','cash','source_id',invoice));
  perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object(
    'kind','payment','amount',100000,'account','cash','source_id',bill));
  perform public.sahay_post(entity,gen_random_uuid(),jsonb_build_object(
    'kind','sale_return','amount',20000,'units',1,'source_id',invoice));
  perform public.sahay_post(entity,gen_random_uuid(),'{"kind":"expense","amount":5000,"account":"cash"}');
  snapshot := public.sahay_accounting_snapshot(entity);
  if (snapshot #>> '{balances,cash}')::bigint is distinct from 120000
     or (snapshot #>> '{balances,receivable}')::bigint is distinct from 15000
     or (snapshot #>> '{balances,payable}')::bigint is distinct from 0
     or (snapshot #>> '{items,0,units}')::bigint is distinct from 8
     or (snapshot #>> '{balances,inventory}')::bigint is distinct from 80000 then
    raise exception 'Sample balances did not reconcile';
  end if;
  raise notice 'Sahay Sample Retail Shop is ready.';
end;
$seed$;
commit;

