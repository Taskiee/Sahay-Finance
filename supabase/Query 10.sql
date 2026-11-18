begin;
alter table sahay.memberships drop constraint memberships_role_check;
alter table sahay.memberships add constraint memberships_role_check check(role in ('Owner','Staff','Accountant'));
create table sahay.access_invitations (
 organisation_id uuid not null references sahay.organisations,
 email text not null, role text not null check(role in ('Staff','Accountant')),
 invited_by uuid not null references auth.users,
 expires_at timestamptz not null default now()+interval '7 days',
 accepted_at timestamptz,
 primary key(organisation_id,email)
);
alter table sahay.access_invitations enable row level security;

create function sahay.require_editor(p_entity uuid,p_owner_only boolean default false) returns void
language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from sahay.entities e join sahay.memberships m on m.organisation_id=e.organisation_id
  where e.id=p_entity and m.user_id=auth.uid() and (m.role='Owner' or not p_owner_only and m.role='Staff')) then
  raise exception 'Your role does not permit this action' using errcode='42501';
 end if;
end $$;

-- Upgrade existing mutations while retaining their validations and access grants.
do $upgrade$
declare fn record; definition text; owner_only boolean;
begin
 for fn in
  select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in
   ('sahay_post','sahay_add_master','sahay_edit_master','sahay_import_masters','sahay_bulk_prices',
    'sahay_save_planning','sahay_save_document','sahay_convert_document','sahay_void_posting',
    'sahay_create_sample','sahay_restore_backup')
 loop
  owner_only:=fn.proname in ('sahay_create_sample','sahay_restore_backup');
  definition:=pg_get_functiondef(fn.oid);
  definition:=replace(definition,'perform sahay.require_member(p_entity);',
   'perform sahay.require_editor(p_entity,'||case when owner_only then 'true' else 'false' end||');');
  execute definition;
 end loop;
 select pg_get_functiondef('public.sahay_preferences(uuid,jsonb)'::regprocedure) into definition;
 definition:=replace(definition,'if p_settings is not null then','if p_settings is not null then
 perform sahay.require_editor(p_entity,true);');
 execute definition;
end $upgrade$;

drop function public.sahay_workspaces();
create function public.sahay_workspaces()
returns table(id uuid,name text,organisation text,role text)
language plpgsql security definer set search_path='' as $$
declare current_email text; invitation record;
begin
 select lower(email) into current_email from auth.users where auth.users.id=auth.uid() and email_confirmed_at is not null;
 if current_email is not null then
  -- Serialise invitation acceptance with access changes in each organisation.
  for invitation in select i.organisation_id from sahay.access_invitations i
    where i.email=current_email and i.accepted_at is null and i.expires_at>now() order by i.organisation_id
  loop
   perform 1 from sahay.organisations o where o.id=invitation.organisation_id for update;
   insert into sahay.memberships(user_id,organisation_id,role)
    select auth.uid(),i.organisation_id,i.role from sahay.access_invitations i
     where i.organisation_id=invitation.organisation_id and i.email=current_email and i.accepted_at is null and i.expires_at>now()
    on conflict(user_id,organisation_id) do nothing;
   update sahay.access_invitations i set accepted_at=now()
    where i.organisation_id=invitation.organisation_id and i.email=current_email and i.expires_at>now();
  end loop;
 end if;
 return query
  select e.id,e.name,o.name,m.role from sahay.memberships m
   join sahay.organisations o on o.id=m.organisation_id join sahay.entities e on e.organisation_id=o.id
   where m.user_id=auth.uid() order by o.name,e.name,e.id;
end $$;

create function public.sahay_access_list(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare organisation uuid;
begin
 perform sahay.require_editor(p_entity,true);
 select organisation_id into organisation from sahay.entities where id=p_entity;
 return jsonb_build_object(
  'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email,'role',m.role))
   from sahay.memberships m join auth.users u on u.id=m.user_id where m.organisation_id=organisation),'[]'),
  'invitations',coalesce((select jsonb_agg(jsonb_build_object('email',i.email,'role',i.role,'expires_at',i.expires_at))
   from sahay.access_invitations i where i.organisation_id=organisation and i.accepted_at is null),'[]'));
end $$;

create function public.sahay_manage_access(p_entity uuid,p_action text,p_email text,p_role text default null)
returns void language plpgsql security definer set search_path='' as $$
declare organisation uuid; target_email text:=lower(btrim(p_email)); target_user uuid;
begin
 perform sahay.require_editor(p_entity,true);
 select organisation_id into organisation from sahay.entities where id=p_entity;
 perform 1 from sahay.organisations where id=organisation for update;
 if target_email is null or target_email!~'^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' or length(target_email)>254 then raise exception 'Enter a valid email';end if;
 select u.id into target_user from auth.users u where lower(u.email)=target_email;
 if exists(select 1 from sahay.memberships where organisation_id=organisation and user_id=target_user and role='Owner') then
  raise exception 'Owner access cannot be changed here';
 end if;
 if p_action='invite' then
  if p_role is null or p_role not in ('Staff','Accountant') then raise exception 'Choose Staff or Accountant';end if;
  if exists(select 1 from sahay.memberships where organisation_id=organisation and user_id=target_user) then
   update sahay.memberships set role=p_role where organisation_id=organisation and user_id=target_user;
  else
   insert into sahay.access_invitations(organisation_id,email,role,invited_by)
    values(organisation,target_email,p_role,auth.uid())
    on conflict(organisation_id,email) do update set role=excluded.role,invited_by=excluded.invited_by,
      expires_at=now()+interval '7 days',accepted_at=null;
  end if;
 elsif p_action='revoke' then
  delete from sahay.access_invitations where organisation_id=organisation and email=target_email;
  delete from sahay.memberships where organisation_id=organisation and user_id=target_user and role<>'Owner';
 else raise exception 'Unknown access action';end if;
end $$;
revoke all on function public.sahay_workspaces(),public.sahay_access_list(uuid),public.sahay_manage_access(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.sahay_workspaces(),public.sahay_access_list(uuid),public.sahay_manage_access(uuid,text,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
