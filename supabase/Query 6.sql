begin;
create function public.sahay_create_sample(p_entity uuid)
returns void language plpgsql security definer set search_path='' as $seed$
declare
  org_id uuid;
  entity uuid;
  customer uuid;
  supplier uuid;
  item uuid;
  bill uuid;
  invoice uuid;
  snapshot jsonb;
begin
  perform sahay.require_member(p_entity);
  select organisation_id into strict org_id from sahay.entities where id=p_entity;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(org_id::text, 5));
  if exists (select 1 from sahay.entities where organisation_id=org_id and name='Sahay Sample Retail Shop') then
    return;
  end if;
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
end;
$seed$;
revoke all on function public.sahay_create_sample(uuid) from public,anon,authenticated;
grant execute on function public.sahay_create_sample(uuid) to authenticated;
commit;
