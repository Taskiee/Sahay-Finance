begin;

create or replace function public.sahay_workspaces()
returns table (id uuid, name text, organisation text)
language sql stable security definer
set search_path = ''
as $$
  select e.id, e.name, o.name
  from sahay.memberships m
  join sahay.organisations o on o.id = m.organisation_id
  join sahay.entities e on e.organisation_id = o.id
  where m.user_id = auth.uid()
  order by o.name, e.name, e.id;
$$;

create or replace function public.sahay_initial_setup(
  p_organisation text, p_entity text, p_gstin text, p_industry text, p_year text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  new_organisation_id uuid;
begin
  if current_user_id is null or not exists (
    select 1 from auth.users where id = current_user_id and email_confirmed_at is not null
  ) then
    raise exception 'Verified account required' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(current_user_id::text, 0));
  if exists (select 1 from sahay.memberships where user_id = current_user_id) then
    return;
  end if;
  insert into sahay.organisations (name) values (btrim(p_organisation)) returning id into new_organisation_id;
  insert into sahay.entities (organisation_id, name, gstin, industry, year_start)
    values (new_organisation_id, btrim(p_entity), nullif(upper(btrim(p_gstin)), ''), p_industry, p_year);
  insert into sahay.memberships values (current_user_id, new_organisation_id, 'Owner');
end;
$$;

revoke all on function public.sahay_workspaces() from public, anon, authenticated;
revoke all on function public.sahay_initial_setup(text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.sahay_workspaces() to authenticated;
grant execute on function public.sahay_initial_setup(text,text,text,text,text) to authenticated;

commit;
