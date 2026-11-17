begin;

create schema if not exists sahay;
revoke all on schema sahay from public, anon, authenticated;

create table sahay.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120)
);
create table sahay.entities (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references sahay.organisations(id),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  industry text not null check (industry in ('Trading / Distribution','Manufacturing','Services','Other')),
  year_start text not null check (year_start in ('1 April','1 January','1 July','1 October')),
  timezone text not null default 'Asia/Kolkata' check (timezone = 'Asia/Kolkata'),
  currency text not null default 'INR' check (currency = 'INR')
);
create index on sahay.entities (organisation_id);
create table sahay.memberships (
  user_id uuid references auth.users(id) on delete cascade,
  organisation_id uuid references sahay.organisations(id),
  role text not null check (role = 'Owner'),
  primary key (user_id, organisation_id)
);
alter table sahay.organisations enable row level security;
alter table sahay.entities enable row level security;
alter table sahay.memberships enable row level security;

commit;
