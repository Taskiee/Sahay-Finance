begin;
create table sahay.parties (
 id uuid primary key default gen_random_uuid(), entity_id uuid not null references sahay.entities,
 name text not null check (length(btrim(name)) between 1 and 120),
 kind text not null check (kind in ('customer','supplier')), unique(entity_id,id)
);
create table sahay.items (
 id uuid primary key default gen_random_uuid(), entity_id uuid not null references sahay.entities,
 name text not null check (length(btrim(name)) between 1 and 120),
 units bigint not null default 0 check (units>=0),
 value_paise bigint not null default 0 check (value_paise>=0), unique(entity_id,id)
);
create table sahay.postings (
 id uuid primary key default gen_random_uuid(), entity_id uuid not null references sahay.entities,
 request_id uuid not null, payload jsonb not null, created_at timestamptz not null default now(),
 kind text not null check (kind in ('purchase','sale','receipt','payment','sale_return','purchase_return','expense','transfer','opening')),
 party_id uuid, item_id uuid, source_id uuid, units bigint not null default 0,
 amount bigint not null check (amount>0), cost bigint not null default 0 check(cost>=0),
 unique(entity_id,request_id), unique(entity_id,id),
 foreign key(entity_id,party_id) references sahay.parties(entity_id,id),
 foreign key(entity_id,item_id) references sahay.items(entity_id,id),
 foreign key(entity_id,source_id) references sahay.postings(entity_id,id)
);
create index on sahay.postings(entity_id,source_id);
create table sahay.journal (
 entity_id uuid not null, posting_id uuid not null, account text not null, debit_minus_credit bigint not null,
 primary key(posting_id,account), foreign key(entity_id,posting_id) references sahay.postings(entity_id,id)
);
alter table sahay.parties enable row level security;
alter table sahay.items enable row level security;
alter table sahay.postings enable row level security;
alter table sahay.journal enable row level security;

create function sahay.require_member(p_entity uuid) returns void
language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from sahay.entities e join sahay.memberships m on m.organisation_id=e.organisation_id
               where e.id=p_entity and m.user_id=auth.uid()) then
  raise exception 'Workspace access denied' using errcode='42501';
 end if;
end $$;

create function public.sahay_accounting_snapshot(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 return jsonb_build_object(
 'parties', coalesce((select jsonb_agg(to_jsonb(p) order by name) from sahay.parties p where entity_id=p_entity),'[]'),
 'items', coalesce((select jsonb_agg(to_jsonb(i) order by name) from sahay.items i where entity_id=p_entity),'[]'),
 'postings', coalesce((select jsonb_agg(to_jsonb(p)-'payload'-'request_id' order by created_at desc) from sahay.postings p where entity_id=p_entity),'[]'),
 'balances', coalesce((select jsonb_object_agg(account,total) from
   (select account,sum(debit_minus_credit) total from sahay.journal where entity_id=p_entity group by account) totals),'{}'));
end $$;

create function public.sahay_add_master(p_entity uuid,p_type text,p_name text,p_kind text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 perform sahay.require_member(p_entity);
 if p_type='party' then
  insert into sahay.parties(entity_id,name,kind) values(p_entity,btrim(p_name),p_kind) returning id into result;
 elsif p_type='item' then
  insert into sahay.items(entity_id,name) values(p_entity,btrim(p_name)) returning id into result;
 else raise exception 'Unknown record type';
 end if;
 return result;
end $$;
revoke all on function public.sahay_accounting_snapshot(uuid), public.sahay_add_master(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.sahay_accounting_snapshot(uuid), public.sahay_add_master(uuid,text,text,text) to authenticated;
commit;
