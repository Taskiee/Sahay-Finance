begin;
create table sahay.money_accounts(
 id uuid primary key default gen_random_uuid(),entity_id uuid not null references sahay.entities,
 name text not null check(length(btrim(name)) between 1 and 100),kind text not null check(kind in ('cash','bank')),
 is_default boolean not null default false,unique(entity_id,id),check(kind<>'cash' or is_default)
);
create unique index on sahay.money_accounts(entity_id,lower(btrim(name)));
create unique index on sahay.money_accounts(entity_id,kind) where is_default;
create table sahay.money_entries(
 entity_id uuid not null,posting_id uuid not null,account_id uuid not null,amount bigint not null,cleared_on date,
 primary key(posting_id,account_id),foreign key(entity_id,posting_id) references sahay.postings(entity_id,id),
 foreign key(entity_id,account_id) references sahay.money_accounts(entity_id,id)
);
create table sahay.money_statements(
 entity_id uuid not null,account_id uuid not null,statement_date date not null,closing_balance bigint not null,
 primary key(account_id,statement_date),foreign key(entity_id,account_id) references sahay.money_accounts(entity_id,id)
);
create table sahay.loans(
 id uuid primary key default gen_random_uuid(),entity_id uuid not null references sahay.entities,
 name text not null check(length(btrim(name)) between 1 and 100),original_principal bigint not null check(original_principal between 1 and 1000000000000),
 funding_posting_id uuid,unique(entity_id,id),foreign key(entity_id,funding_posting_id) references sahay.postings(entity_id,id)
);
create table sahay.loan_schedule(
 id uuid primary key default gen_random_uuid(),entity_id uuid not null,loan_id uuid not null,due_date date not null,
 principal_due bigint not null check(principal_due>=0),interest_due bigint not null check(interest_due>=0),cancelled boolean not null default false,
 check(principal_due::numeric+interest_due between 1 and 1000000000000),unique(entity_id,id),
 foreign key(entity_id,loan_id) references sahay.loans(entity_id,id)
);
create table sahay.loan_entries(
 entity_id uuid not null,posting_id uuid primary key,loan_id uuid not null,schedule_id uuid,
 principal_delta bigint not null,interest bigint not null,
 foreign key(entity_id,posting_id) references sahay.postings(entity_id,id),foreign key(entity_id,loan_id) references sahay.loans(entity_id,id),
 foreign key(entity_id,schedule_id) references sahay.loan_schedule(entity_id,id)
);
create table sahay.cheques(
 id uuid primary key default gen_random_uuid(),entity_id uuid not null,source_id uuid not null,account_id uuid not null,
 direction text not null check(direction in ('in','out')),reference text not null check(length(btrim(reference)) between 1 and 80),
 cheque_date date not null,amount bigint not null check(amount between 1 and 1000000000000),
 status text not null default 'pending' check(status in ('pending','cleared','bounced')),clearing_posting_id uuid,
 unique(entity_id,id),unique(entity_id,account_id,direction,reference),
 foreign key(entity_id,source_id) references sahay.postings(entity_id,id),foreign key(entity_id,account_id) references sahay.money_accounts(entity_id,id),
 foreign key(entity_id,clearing_posting_id) references sahay.postings(entity_id,id)
);
create table sahay.money_requests(entity_id uuid not null references sahay.entities,request_id uuid not null,payload jsonb not null,result jsonb not null,primary key(entity_id,request_id));
create index on sahay.money_entries(entity_id,account_id);
create index on sahay.loan_entries(loan_id);
create index on sahay.loan_entries(schedule_id);
do $$declare name text;begin foreach name in array array['money_accounts','money_entries','money_statements','loans','loan_schedule','loan_entries','cheques','money_requests'] loop execute format('alter table sahay.%I enable row level security',name);end loop;end $$;
create function sahay.create_money_defaults() returns trigger language plpgsql set search_path='' as $$
begin
 insert into sahay.money_accounts(entity_id,name,kind,is_default) values(new.id,'Cash','cash',true),(new.id,'Bank (existing)','bank',true);return new;
end $$;
create trigger entity_money_defaults after insert on sahay.entities for each row execute function sahay.create_money_defaults();
insert into sahay.money_accounts(entity_id,name,kind,is_default) select id,'Cash','cash',true from sahay.entities;
insert into sahay.money_accounts(entity_id,name,kind,is_default) select id,'Bank (existing)','bank',true from sahay.entities;
insert into sahay.money_entries(entity_id,posting_id,account_id,amount)
 select j.entity_id,j.posting_id,a.id,j.debit_minus_credit from sahay.journal j join sahay.money_accounts a on a.entity_id=j.entity_id and a.kind=j.account and a.is_default where j.account in ('cash','bank') and j.debit_minus_credit<>0;
alter table sahay.postings drop constraint postings_kind_check;
alter table sahay.postings add constraint postings_kind_check check(kind in ('purchase','sale','receipt','payment','sale_return','purchase_return','expense','transfer','opening','reversal','account_transfer','loan_draw','loan_repayment'));

create function sahay.validate_money(p_entity uuid) returns void language plpgsql set search_path='' as $$
begin
 if exists(select 1 from sahay.money_accounts a left join sahay.money_entries m on m.account_id=a.id where a.entity_id=p_entity group by a.id having coalesce(sum(m.amount),0)<0) then raise exception 'Insufficient funds in the selected account';end if;
 if exists(select 1 from sahay.postings p cross join (values('cash'),('bank')) k(kind) where p.entity_id=p_entity and
  (select coalesce(sum(j.debit_minus_credit),0) from sahay.journal j where j.posting_id=p.id and j.account=k.kind)<>
  (select coalesce(sum(m.amount),0) from sahay.money_entries m join sahay.money_accounts a on a.id=m.account_id where m.posting_id=p.id and a.kind=k.kind)) then raise exception 'Account movements do not match the money ledger';end if;
 if exists(select 1 from sahay.loans l where l.entity_id=p_entity and (select coalesce(sum(principal_delta),0) from sahay.loan_entries where loan_id=l.id)<0) then raise exception 'Repayment exceeds outstanding principal';end if;
 if (select coalesce(sum(principal_delta),0) from sahay.loan_entries where entity_id=p_entity)<>(select -coalesce(sum(debit_minus_credit),0) from sahay.journal where entity_id=p_entity and account='loan_liability') then raise exception 'Loan principal does not match the ledger';end if;
 if exists(select 1 from sahay.loan_schedule s where s.entity_id=p_entity and
  ((select coalesce(sum(-principal_delta),0) from sahay.loan_entries where schedule_id=s.id)>s.principal_due or
   (select coalesce(sum(sahay.loan_entries.interest),0) from sahay.loan_entries where schedule_id=s.id)>s.interest_due)) then raise exception 'Repayment exceeds the selected instalment';end if;
 if (select count(*) from sahay.money_accounts where entity_id=p_entity and is_default)<>2 then raise exception 'Default Cash and Bank accounts are required';end if;
 if exists(select 1 from sahay.loan_entries le join sahay.postings p on p.id=le.posting_id where le.entity_id=p_entity and
  (le.principal_delta<>(select -coalesce(sum(debit_minus_credit),0) from sahay.journal where posting_id=p.id and account='loan_liability') or
   le.interest<>(select coalesce(sum(debit_minus_credit),0) from sahay.journal where posting_id=p.id and account='expense') or
   le.schedule_id is not null and not exists(select 1 from sahay.loan_schedule s where s.id=le.schedule_id and s.loan_id=le.loan_id))) then raise exception 'Loan movement metadata does not match its journal';end if;
 if exists(select 1 from sahay.loans l where l.entity_id=p_entity and
  (select coalesce(sum(s.principal_due+(select coalesce(sum(principal_delta),0) from sahay.loan_entries where schedule_id=s.id)),0) from sahay.loan_schedule s where s.loan_id=l.id and not s.cancelled)>
  (select coalesce(sum(principal_delta),0) from sahay.loan_entries where loan_id=l.id)) then raise exception 'Scheduled principal exceeds remaining loan principal';end if;
 if exists(select 1 from sahay.loans l left join sahay.postings p on p.id=l.funding_posting_id
  where l.entity_id=p_entity and (p.id is null or p.kind<>'loan_draw' or p.amount<>l.original_principal or not exists(select 1 from sahay.loan_entries e where e.posting_id=p.id and e.loan_id=l.id and e.principal_delta=l.original_principal))) then raise exception 'Invalid loan funding link';end if;
 if exists(select 1 from sahay.cheques c join sahay.money_accounts a on a.id=c.account_id join sahay.postings src on src.id=c.source_id
  left join sahay.postings p on p.id=c.clearing_posting_id where c.entity_id=p_entity and
  (a.kind<>'bank' or src.kind<>case when c.direction='in' then 'sale' else 'purchase' end or
   c.status='pending' and c.clearing_posting_id is not null or c.status='cleared' and (p.id is null or p.voided) or
   p.id is not null and (p.kind<>case when c.direction='in' then 'receipt' else 'payment' end or p.source_id<>c.source_id or p.amount<>c.amount or
    not exists(select 1 from sahay.money_entries m where m.posting_id=p.id and m.account_id=c.account_id and m.amount=case when c.direction='in' then c.amount else -c.amount end)) or
   c.status='bounced' and p.id is not null and not p.voided)) then raise exception 'Cheque status does not match its payment';end if;
end $$;
create function sahay.attach_money(p_entity uuid,p_posting uuid,p_account uuid,p_to uuid default null) returns void language plpgsql set search_path='' as $$
declare line record; selected sahay.money_accounts; posting_kind text;
begin
 if exists(select 1 from sahay.money_entries where posting_id=p_posting) then return;end if;
 select p.kind into posting_kind from sahay.postings p where p.id=p_posting;
 for line in select * from sahay.journal where posting_id=p_posting and account in ('cash','bank') and debit_minus_credit<>0 loop
  select * into selected from sahay.money_accounts where entity_id=p_entity and id=coalesce(case when posting_kind='transfer' and line.debit_minus_credit>0 then p_to else p_account end,
   (select id from sahay.money_accounts where entity_id=p_entity and kind=line.account and is_default));
  if not found or selected.kind<>line.account then raise exception 'Select an account matching Cash or Bank';end if;
  insert into sahay.money_entries values(p_entity,p_posting,selected.id,line.debit_minus_credit,null);
 end loop;
 perform sahay.validate_money(p_entity);
end $$;

alter function public.sahay_post(uuid,uuid,jsonb) set schema sahay;
alter function sahay.sahay_post(uuid,uuid,jsonb) rename to post_before_banking;
create function public.sahay_post(p_entity uuid,p_request uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities where sahay.entities.id=p_entity for update;
 result:=sahay.post_before_banking(p_entity,p_request,p_data);
 perform sahay.attach_money(p_entity,result,nullif(p_data->>'account_id','')::uuid,nullif(p_data->>'to_account_id','')::uuid);return result;
end $$;
alter function public.sahay_post_return(uuid,uuid,jsonb) set schema sahay;
alter function sahay.sahay_post_return(uuid,uuid,jsonb) rename to return_before_banking;
create function public.sahay_post_return(p_entity uuid,p_request uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities where sahay.entities.id=p_entity for update;
 result:=sahay.return_before_banking(p_entity,p_request,p_data);
 perform sahay.attach_money(p_entity,result,nullif(p_data->>'refund_account_id','')::uuid);return result;
end $$;
-- Preserve named-account choices in multi-line allocations.
do $$declare definition text;begin
 select pg_get_functiondef('public.sahay_pay_bundle(uuid,uuid,jsonb)'::regprocedure) into definition;
 definition:=replace(definition,'''account'',p_data->>''account''','''account'',p_data->>''account'',''account_id'',p_data->>''account_id''');execute definition;
 select pg_get_functiondef('public.sahay_post_returns(uuid,uuid,jsonb)'::regprocedure) into definition;
 definition:=replace(definition,'''refund_account'',p_data->>''refund_account''','''refund_account'',p_data->>''refund_account'',''refund_account_id'',p_data->>''refund_account_id''');execute definition;
end $$;
alter function public.sahay_void_posting(uuid,uuid,text) set schema sahay;
alter function sahay.sahay_void_posting(uuid,uuid,text) rename to void_before_banking;
create function public.sahay_void_posting(p_entity uuid,p_posting uuid,p_reason text) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities where sahay.entities.id=p_entity for update;
 if exists(select 1 from sahay.money_entries where posting_id=p_posting and cleared_on is not null) then raise exception 'Unmark reconciled entries before reversing this posting';end if;
 if exists(select 1 from sahay.loans l join sahay.loan_schedule s on s.loan_id=l.id where l.funding_posting_id=p_posting and not s.cancelled) then raise exception 'Remove unpaid instalments and reverse repayments before reversing loan funding';end if;
 result:=sahay.void_before_banking(p_entity,p_posting,p_reason);
 insert into sahay.money_entries select entity_id,result,account_id,-amount,null from sahay.money_entries where posting_id=p_posting on conflict do nothing;
 insert into sahay.loan_entries select entity_id,result,loan_id,schedule_id,-principal_delta,-interest from sahay.loan_entries where posting_id=p_posting on conflict do nothing;
 update sahay.cheques set status='bounced' where entity_id=p_entity and clearing_posting_id=p_posting and status='cleared';
 perform sahay.validate_money(p_entity);return result;
end $$;
create function public.sahay_money(p_entity uuid,p_request uuid,p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare saved sahay.money_requests; payload jsonb:=jsonb_build_object('action',p_action,'data',p_data); result jsonb;
 account sahay.money_accounts; target sahay.money_accounts; cheque sahay.cheques; loan sahay.loans; instalment sahay.loan_schedule;
 object_id uuid; posted uuid; amount bigint; principal bigint; interest bigint; outstanding bigint; direction_kind text;
begin
 perform sahay.require_editor(p_entity);perform 1 from sahay.entities where sahay.entities.id=p_entity for update;
 select * into saved from sahay.money_requests where entity_id=p_entity and request_id=p_request;
 if found then if saved.payload is distinct from payload then raise exception 'Request already used';end if;return saved.result;end if;
 if p_action='account' then
  insert into sahay.money_accounts(entity_id,name,kind) values(p_entity,btrim(p_data->>'name'),'bank') returning * into account;
  amount:=coalesce((p_data->>'opening')::bigint,0);if amount<0 or amount>1000000000000 then raise exception 'Invalid opening balance';end if;
  if amount>0 then perform public.sahay_post(p_entity,p_request,jsonb_build_object('kind','opening','amount',amount,'account','bank','account_id',account.id));end if;
  result:=jsonb_build_object('id',account.id);
 elsif p_action in ('opening','transfer','loan','repay') then
  select * into account from sahay.money_accounts where entity_id=p_entity and sahay.money_accounts.id=(p_data->>'account_id')::uuid;
  if not found then raise exception 'Select a money account';end if;
  if p_action='opening' then
   amount:=(p_data->>'amount')::bigint;
   posted:=public.sahay_post(p_entity,p_request,jsonb_build_object('kind','opening','account',account.kind,'account_id',account.id,'amount',amount));
  elsif p_action='transfer' then
   select * into target from sahay.money_accounts where entity_id=p_entity and sahay.money_accounts.id=(p_data->>'to_account_id')::uuid;
   amount:=(p_data->>'amount')::bigint;
   if not found or target.id=account.id or amount is null or amount not between 1 and 1000000000000 then raise exception 'Choose different accounts and a positive transfer';end if;
   insert into sahay.postings(entity_id,request_id,payload,kind,amount) values(p_entity,p_request,payload,'account_transfer',amount) returning sahay.postings.id into posted;
   insert into sahay.journal values(p_entity,posted,'cash',case when target.kind='cash' then amount when account.kind='cash' then -amount else 0 end),
    (p_entity,posted,'bank',case when target.kind='bank' and account.kind<>'bank' then amount when account.kind='bank' and target.kind<>'bank' then -amount else 0 end);
   insert into sahay.money_entries values(p_entity,posted,account.id,-amount,null),(p_entity,posted,target.id,amount,null);
  elsif p_action='loan' then
   principal:=(p_data->>'principal')::bigint;if principal is null or principal not between 1 and 1000000000000 then raise exception 'Enter valid loan principal';end if;
   insert into sahay.loans(entity_id,name,original_principal) values(p_entity,btrim(p_data->>'name'),principal) returning * into loan;
   insert into sahay.postings(entity_id,request_id,payload,kind,amount) values(p_entity,p_request,payload,'loan_draw',principal) returning sahay.postings.id into posted;
   insert into sahay.journal values(p_entity,posted,account.kind,principal),(p_entity,posted,'loan_liability',-principal);
   insert into sahay.loan_entries values(p_entity,posted,loan.id,null,principal,0);
   update sahay.loans set funding_posting_id=posted where sahay.loans.id=loan.id;
   perform sahay.attach_money(p_entity,posted,account.id);
  else
   select * into loan from sahay.loans where entity_id=p_entity and sahay.loans.id=(p_data->>'loan_id')::uuid;
   if not found then raise exception 'Select a loan';end if;
   principal:=coalesce((p_data->>'principal')::bigint,0);interest:=coalesce((p_data->>'interest')::bigint,0);
   if principal<0 or interest<0 or principal::numeric+interest not between 1 and 1000000000000 then raise exception 'Enter valid principal and interest';end if;
   select coalesce(sum(principal_delta),0) into outstanding from sahay.loan_entries where loan_id=loan.id;
   if principal>outstanding then raise exception 'Repayment exceeds outstanding principal';end if;
   object_id:=nullif(p_data->>'schedule_id','')::uuid;
   if object_id is not null then select * into instalment from sahay.loan_schedule where entity_id=p_entity and sahay.loan_schedule.id=object_id and loan_id=loan.id and not cancelled;
    if not found then raise exception 'Select an instalment for this loan';end if;end if;
   insert into sahay.postings(entity_id,request_id,payload,kind,amount) values(p_entity,p_request,payload,'loan_repayment',principal+interest) returning sahay.postings.id into posted;
   if principal>0 then insert into sahay.journal values(p_entity,posted,'loan_liability',principal);end if;
   if interest>0 then insert into sahay.journal values(p_entity,posted,'expense',interest);end if;
   insert into sahay.journal values(p_entity,posted,account.kind,-principal-interest);
   insert into sahay.loan_entries values(p_entity,posted,loan.id,object_id,-principal,interest);
   perform sahay.attach_money(p_entity,posted,account.id);
  end if;
  result:=jsonb_build_object('id',coalesce(loan.id,posted),'posting_id',posted);
 elsif p_action='schedule' then
  select * into loan from sahay.loans where entity_id=p_entity and sahay.loans.id=(p_data->>'loan_id')::uuid;
  if not found or exists(select 1 from sahay.postings where sahay.postings.id=loan.funding_posting_id and voided) then raise exception 'Select an active loan';end if;
  principal:=coalesce((p_data->>'principal')::bigint,0);interest:=coalesce((p_data->>'interest')::bigint,0);
  if principal<0 or interest<0 or principal::numeric+interest not between 1 and 1000000000000 then raise exception 'Enter valid scheduled principal and interest';end if;
  if principal+(select coalesce(sum(principal_due),0) from sahay.loan_schedule where loan_id=loan.id and not cancelled)>loan.original_principal then raise exception 'Scheduled principal exceeds original loan';end if;
  insert into sahay.loan_schedule(entity_id,loan_id,due_date,principal_due,interest_due) values(p_entity,loan.id,(p_data->>'date')::date,principal,interest) returning sahay.loan_schedule.id into object_id;
  result:=jsonb_build_object('id',object_id);
 elsif p_action='remove_schedule' then
  object_id:=(p_data->>'id')::uuid;
  if exists(select 1 from sahay.loan_entries where entity_id=p_entity and schedule_id=object_id group by schedule_id having sum(principal_delta)<>0 or sum(sahay.loan_entries.interest)<>0) then raise exception 'Reverse instalment payments before cancelling it';end if;
  update sahay.loan_schedule set cancelled=true where entity_id=p_entity and sahay.loan_schedule.id=object_id;
  if not found then raise exception 'Instalment unavailable';end if;result:=jsonb_build_object('id',object_id);
 elsif p_action='cheque' then
  select * into account from sahay.money_accounts where entity_id=p_entity and sahay.money_accounts.id=(p_data->>'account_id')::uuid and sahay.money_accounts.kind='bank';
  if not found then raise exception 'Select a bank account';end if;
  direction_kind:=p_data->>'direction';amount:=(p_data->>'amount')::bigint;object_id:=(p_data->>'source_id')::uuid;
  if direction_kind is null or direction_kind not in ('in','out') or not exists(select 1 from sahay.postings p where p.id=object_id and p.entity_id=p_entity and not p.voided and p.kind=case when direction_kind='in' then 'sale' else 'purchase' end
   and p.amount-(select coalesce(sum(a.amount-a.refund_amount),0) from sahay.postings a where a.source_id=p.id and not a.voided and a.kind<>'reversal')>=(p_data->>'amount')::bigint) then raise exception 'Select a source with sufficient outstanding balance';end if;
  insert into sahay.cheques(entity_id,source_id,account_id,direction,reference,cheque_date,amount)
   values(p_entity,object_id,account.id,direction_kind,btrim(p_data->>'reference'),(p_data->>'date')::date,amount) returning sahay.cheques.id into object_id;
  result:=jsonb_build_object('id',object_id);
 elsif p_action in ('clear_cheque','bounce_cheque') then
  select * into cheque from sahay.cheques where entity_id=p_entity and sahay.cheques.id=(p_data->>'id')::uuid;
  if not found then raise exception 'Cheque unavailable';end if;
  if p_action='clear_cheque' then
   if cheque.status='bounced' then raise exception 'Record a new cheque after a bounce';end if;
   if cheque.status='pending' then
    posted:=public.sahay_post(p_entity,cheque.id,jsonb_build_object('kind',case when cheque.direction='in' then 'receipt' else 'payment' end,'source_id',cheque.source_id,'amount',cheque.amount,'account','bank','account_id',cheque.account_id));
    update sahay.cheques set status='cleared',clearing_posting_id=posted where sahay.cheques.id=cheque.id;
   end if;
  else
   if cheque.status='cleared' then perform public.sahay_void_posting(p_entity,cheque.clearing_posting_id,'Cheque bounced: '||cheque.reference);end if;
   update sahay.cheques set status='bounced' where sahay.cheques.id=cheque.id;
  end if;
  result:=jsonb_build_object('id',cheque.id);
 elsif p_action='reconcile' then
  object_id:=(p_data->>'account_id')::uuid;
  if not exists(select 1 from sahay.money_accounts where entity_id=p_entity and sahay.money_accounts.id=object_id and sahay.money_accounts.kind='bank') then raise exception 'Select a bank account';end if;
  update sahay.money_entries set cleared_on=nullif(p_data->>'date','')::date where entity_id=p_entity and account_id=object_id and posting_id=(p_data->>'posting_id')::uuid;
  if not found then raise exception 'Account entry unavailable';end if;result:=jsonb_build_object('id',object_id);
 elsif p_action='statement' then
  object_id:=(p_data->>'account_id')::uuid;
  if not exists(select 1 from sahay.money_accounts where entity_id=p_entity and sahay.money_accounts.id=object_id and sahay.money_accounts.kind='bank') then raise exception 'Select a bank account';end if;
  insert into sahay.money_statements values(p_entity,object_id,(p_data->>'date')::date,(p_data->>'closing')::bigint)
   on conflict(account_id,statement_date) do update set closing_balance=excluded.closing_balance;
  result:=jsonb_build_object('id',object_id);
 else raise exception 'Unknown money action';end if;
 perform sahay.validate_money(p_entity);
 insert into sahay.money_requests values(p_entity,p_request,payload,result);return result;
end $$;

alter function public.sahay_accounting_snapshot(uuid) set schema sahay;
alter function sahay.sahay_accounting_snapshot(uuid) rename to accounting_before_money;
create function public.sahay_accounting_snapshot(p_entity uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 return sahay.accounting_before_money(p_entity)||jsonb_build_object(
 'money_accounts',coalesce((select jsonb_agg(to_jsonb(a)||jsonb_build_object('balance',(select coalesce(sum(amount),0) from sahay.money_entries where account_id=a.id)) order by kind,name) from sahay.money_accounts a where entity_id=p_entity),'[]'),
 'money_entries',coalesce((select jsonb_agg(to_jsonb(m)) from sahay.money_entries m where entity_id=p_entity),'[]'),
 'money_statements',coalesce((select jsonb_agg(to_jsonb(m)) from sahay.money_statements m where entity_id=p_entity),'[]'),
 'loans',coalesce((select jsonb_agg(to_jsonb(l)) from sahay.loans l where entity_id=p_entity),'[]'),
 'loan_entries',coalesce((select jsonb_agg(to_jsonb(l)) from sahay.loan_entries l where entity_id=p_entity),'[]'),
 'loan_schedule',coalesce((select jsonb_agg(to_jsonb(l) order by due_date,id) from sahay.loan_schedule l where entity_id=p_entity),'[]'),
 'cheques',coalesce((select jsonb_agg(to_jsonb(c)) from sahay.cheques c where entity_id=p_entity),'[]'));
end $$;
alter function public.sahay_backup(uuid) set schema sahay;
alter function sahay.sahay_backup(uuid) rename to backup_before_money;
create function public.sahay_backup(p_entity uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;key text;rows jsonb;
begin
 result:=sahay.backup_before_money(p_entity);
 foreach key in array array['money_accounts','money_entries','money_statements','loans','loan_entries','loan_schedule','cheques'] loop
  execute format('select coalesce(jsonb_agg(to_jsonb(t)),''[]'') from sahay.%I t where entity_id=$1',key) into rows using p_entity;result:=result||jsonb_build_object(key,rows);
 end loop;return result;
end $$;
revoke all on function sahay.create_money_defaults(),sahay.validate_money(uuid),sahay.attach_money(uuid,uuid,uuid,uuid),sahay.post_before_banking(uuid,uuid,jsonb),sahay.return_before_banking(uuid,uuid,jsonb),sahay.void_before_banking(uuid,uuid,text),sahay.accounting_before_money(uuid),sahay.backup_before_money(uuid) from public,anon,authenticated;
revoke all on function public.sahay_money(uuid,uuid,text,jsonb),public.sahay_post(uuid,uuid,jsonb),public.sahay_post_return(uuid,uuid,jsonb),public.sahay_void_posting(uuid,uuid,text),public.sahay_accounting_snapshot(uuid),public.sahay_backup(uuid) from public,anon;
grant execute on function public.sahay_money(uuid,uuid,text,jsonb),public.sahay_post(uuid,uuid,jsonb),public.sahay_post_return(uuid,uuid,jsonb),public.sahay_void_posting(uuid,uuid,text),public.sahay_accounting_snapshot(uuid),public.sahay_backup(uuid) to authenticated;

create or replace function public.sahay_restore_backup(p_entity uuid,p_request uuid,p_backup jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 organisation uuid; restored uuid; existing sahay.restore_requests;
 mapping jsonb:='{}'; row jsonb; original uuid; key text; reference_key text;
begin
 perform sahay.require_editor(p_entity,true);
 select organisation_id into organisation from sahay.entities where sahay.entities.id=p_entity;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(organisation::text,91));
 select * into existing from sahay.restore_requests where organisation_id=organisation and request_id=p_request;
 if found then
  if existing.backup<>p_backup then raise exception 'Restore request already used';end if;
  return existing.entity_id;
 end if;
 if p_backup->>'format' is distinct from 'sahay-backup' or p_backup->>'version' is distinct from '1'
  or octet_length(p_backup::text)>5000000 then raise exception 'Invalid Sahay backup';end if;
 foreach key in array array['parties','items','postings','journal','payment_dates','item_rules','cash_plans','documents'] loop
  if jsonb_typeof(p_backup->key) is distinct from 'array' then raise exception 'Invalid backup collection: %',key;end if;
 end loop;
 insert into sahay.entities(organisation_id,name,gstin,industry,year_start)
 values(organisation,left(coalesce(p_backup#>>'{entity,name}','Restored business'),109)||' (restored)',
  nullif(p_backup#>>'{entity,gstin}',''),p_backup#>>'{entity,industry}',p_backup#>>'{entity,year_start}') returning id into restored;
 foreach key in array array['parties','items','postings','cash_plans','documents','bundles','fulfilments','return_documents','money_accounts','loans','loan_schedule','cheques'] loop
  for row in select value from jsonb_array_elements(coalesce(p_backup->key,'[]')) loop
   original:=(row->>'id')::uuid;
   if original is null then raise exception 'Missing record ID';end if;
   mapping:=mapping||jsonb_build_object(original::text,gen_random_uuid());
  end loop;
 end loop;
 foreach key in array array['postings','journal','payment_dates','item_rules','documents'] loop
  for row in select value from jsonb_array_elements(coalesce(p_backup->key,'[]')) loop
   foreach reference_key in array array['party_id','item_id','posting_id','source_id','converted_document_id','converted_posting_id'] loop
    if row->>reference_key is not null and not (mapping ? (row->>reference_key)) then raise exception 'Backup contains a missing reference';end if;
   end loop;
  end loop;
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'parties') loop
  insert into sahay.parties(id,entity_id,name,kind,details) values((mapping->>(row->>'id'))::uuid,restored,row->>'name',row->>'kind',coalesce(row->'details','{}'));
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'items') loop
  insert into sahay.items(id,entity_id,name,units,value_paise,sale_price) values((mapping->>(row->>'id'))::uuid,restored,row->>'name',(row->>'units')::bigint,(row->>'value_paise')::bigint,(row->>'sale_price')::bigint);
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'postings') loop
  insert into sahay.postings(id,entity_id,request_id,payload,created_at,kind,party_id,item_id,units,amount,cost,voided,refund_amount,refund_account,return_note)
  values((mapping->>(row->>'id'))::uuid,restored,gen_random_uuid(),
   case when row->>'kind'='reversal' then jsonb_build_object('reason',row#>>'{payload,reason}') else '{}' end,
   (row->>'created_at')::timestamptz,row->>'kind',
   (mapping->>(row->>'party_id'))::uuid,(mapping->>(row->>'item_id'))::uuid,(row->>'units')::bigint,(row->>'amount')::bigint,(row->>'cost')::bigint,coalesce((row->>'voided')::boolean,false),coalesce((row->>'refund_amount')::bigint,0),row->>'refund_account',coalesce(row->>'return_note',''));
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'postings') loop
  if row->>'source_id' is not null and not mapping ? (row->>'source_id') then raise exception 'Missing source document';end if;
  update sahay.postings set source_id=(mapping->>(row->>'source_id'))::uuid where id=(mapping->>(row->>'id'))::uuid and entity_id=restored;
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'journal') loop
  if row->>'account' not in ('cash','bank','receivable','payable','inventory','sales','cogs','expense','equity','loan_liability') then raise exception 'Invalid ledger account';end if;
  insert into sahay.journal values(restored,(mapping->>(row->>'posting_id'))::uuid,row->>'account',(row->>'debit_minus_credit')::bigint);
 end loop;
 if exists(select 1 from sahay.postings p left join sahay.journal j on j.posting_id=p.id
  where p.entity_id=restored group by p.id having count(j.posting_id)<2 or sum(j.debit_minus_credit)<>0) then raise exception 'Backup journal does not balance';end if;
 if (select coalesce(sum(value_paise),0) from sahay.items where entity_id=restored)
  <> (select coalesce(sum(debit_minus_credit),0) from sahay.journal where entity_id=restored and account='inventory') then raise exception 'Backup stock value does not reconcile';end if;
 if exists(select 1 from sahay.items i where i.entity_id=restored and i.units<>(
  select coalesce(sum(case when kind in ('purchase','sale_return') then units else -units end),0)
  from sahay.postings where entity_id=restored and item_id=i.id and not voided and kind<>'reversal')) then raise exception 'Backup stock quantities do not reconcile';end if;
 if exists(select 1 from sahay.postings p join sahay.postings src on src.id=p.source_id where p.entity_id=restored and p.kind<>'reversal' and
  (p.kind not in ('receipt','payment','sale_return','purchase_return')
   or src.kind<>case when p.kind in ('receipt','sale_return') then 'sale' else 'purchase' end or p.party_id is distinct from src.party_id)) then raise exception 'Invalid payment or return links';end if;
 if exists(select 1 from sahay.postings src join sahay.postings p on p.source_id=src.id where src.entity_id=restored and not p.voided and p.kind<>'reversal' group by src.id,src.amount having sum(p.amount-p.refund_amount)>src.amount) then raise exception 'Backup allocation exceeds document total';end if;
 for row in select value from jsonb_array_elements(p_backup->'documents') loop
  insert into sahay.trade_documents(id,entity_id,kind,party_id,item_id,units,unit_price,document_date,due_date,notes,payload)
  values((mapping->>(row->>'id'))::uuid,restored,row->>'kind',(mapping->>(row->>'party_id'))::uuid,(mapping->>(row->>'item_id'))::uuid,
   (row->>'units')::bigint,(row->>'unit_price')::bigint,(row->>'document_date')::date,(row->>'due_date')::date,coalesce(row->>'notes',''),'{}');
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'documents') loop
  update sahay.trade_documents set source_id=(mapping->>(row->>'source_id'))::uuid,
   converted_document_id=(mapping->>(row->>'converted_document_id'))::uuid,
   converted_posting_id=(mapping->>(row->>'converted_posting_id'))::uuid
   where id=(mapping->>(row->>'id'))::uuid and entity_id=restored;
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'payment_dates') loop
  insert into sahay.payment_dates values(restored,(mapping->>(row->>'posting_id'))::uuid,(row->>'due_date')::date,(row->>'expected_date')::date,coalesce(row->>'note',''));
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'item_rules') loop
  insert into sahay.item_rules values(restored,(mapping->>(row->>'item_id'))::uuid,(row->>'minimum_units')::bigint,(row->>'reorder_units')::bigint);
 end loop;
 for row in select value from jsonb_array_elements(p_backup->'cash_plans') loop
  insert into sahay.cash_plans values((mapping->>(row->>'id'))::uuid,restored,row->>'label',(row->>'payment_date')::date,(row->>'amount')::bigint,row->>'direction',(row->>'scenario')::boolean);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'bundles','[]')) loop
  insert into sahay.document_bundles(id,entity_id,kind,party_id,payload,created_at)
  values((mapping->>(row->>'id'))::uuid,restored,row->>'kind',(mapping->>(row->>'party_id'))::uuid,'{}',(row->>'created_at')::timestamptz);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'bundle_lines','[]')) loop
  insert into sahay.bundle_lines values(restored,(mapping->>(row->>'bundle_id'))::uuid,(mapping->>(row->>'posting_id'))::uuid,(row->>'position')::integer);
 end loop;
 if exists(select 1 from sahay.bundle_lines l join sahay.document_bundles b on b.id=l.bundle_id
  join sahay.postings p on p.id=l.posting_id where l.entity_id=restored and (b.kind<>p.kind or b.party_id<>p.party_id))
  or exists(select 1 from sahay.document_bundles b where b.entity_id=restored and not exists(select 1 from sahay.bundle_lines l where l.bundle_id=b.id)) then
  raise exception 'Invalid document grouping';end if;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'trade_lines','[]')) loop
  insert into sahay.trade_lines values(restored,(mapping->>(row->>'document_id'))::uuid,(row->>'position')::integer,
   (mapping->>(row->>'item_id'))::uuid,(row->>'units')::bigint,(row->>'unit_price')::bigint);
 end loop;
 if not (p_backup ? 'trade_lines') then
  insert into sahay.trade_lines select entity_id,id,1,item_id,units,unit_price from sahay.trade_documents where entity_id=restored;
 end if;
 if exists(select 1 from sahay.trade_lines where entity_id=restored group by document_id having min(position)<>1 or max(position)<>count(*))
  or exists(select 1 from sahay.trade_documents d where d.entity_id=restored and not exists(select 1 from sahay.trade_lines l where l.document_id=d.id))
  or exists(select 1 from sahay.trade_lines l join sahay.trade_documents d on d.id=l.document_id where l.entity_id=restored and l.position=1
   and (l.item_id<>d.item_id or l.units<>d.units or l.unit_price<>d.unit_price))
  or exists(select 1 from sahay.trade_lines where entity_id=restored group by document_id having sum(units::numeric*unit_price)>1000000000000)
 then raise exception 'Invalid document lines';end if;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'fulfilments','[]')) loop
  insert into sahay.trade_fulfilments(id,entity_id,document_id,target_document_id,target_bundle_id,payload,created_at)
  values((mapping->>(row->>'id'))::uuid,restored,(mapping->>(row->>'document_id'))::uuid,
   (mapping->>(row->>'target_document_id'))::uuid,(mapping->>(row->>'target_bundle_id'))::uuid,'{}',(row->>'created_at')::timestamptz);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'allocations','[]')) loop
  insert into sahay.trade_allocations values(restored,(mapping->>(row->>'fulfilment_id'))::uuid,
   (mapping->>(row->>'document_id'))::uuid,(row->>'position')::integer,(row->>'units')::bigint);
 end loop;
 perform sahay.validate_trade_links(restored);
 for row in select value from jsonb_array_elements(coalesce(p_backup->'return_documents','[]')) loop
  insert into sahay.return_documents(id,entity_id,kind,party_id,source_bundle_id,source_posting_id,payload,created_at)
  values((mapping->>(row->>'id'))::uuid,restored,row->>'kind',(mapping->>(row->>'party_id'))::uuid,
   (mapping->>(row->>'source_bundle_id'))::uuid,(mapping->>(row->>'source_posting_id'))::uuid,'{}',(row->>'created_at')::timestamptz);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'return_lines','[]')) loop
  insert into sahay.return_lines values(restored,(mapping->>(row->>'document_id'))::uuid,(mapping->>(row->>'posting_id'))::uuid,(row->>'position')::integer);
 end loop;
 if exists(select 1 from sahay.return_documents d where d.entity_id=restored and not exists(select 1 from sahay.return_lines l where l.document_id=d.id))
  or exists(select 1 from sahay.return_lines l join sahay.return_documents d on d.id=l.document_id join sahay.postings p on p.id=l.posting_id
   where l.entity_id=restored and (p.kind<>d.kind or p.party_id<>d.party_id or
    d.source_posting_id is not null and p.source_id<>d.source_posting_id or
    d.source_bundle_id is not null and not exists(select 1 from sahay.bundle_lines b where b.bundle_id=d.source_bundle_id and b.posting_id=p.source_id))) then raise exception 'Invalid return document grouping';end if;
 perform sahay.validate_returns(restored);
 if p_backup ? 'money_accounts' then
  delete from sahay.money_accounts where entity_id=restored;
  for row in select value from jsonb_array_elements(p_backup->'money_accounts') loop
   insert into sahay.money_accounts values((mapping->>(row->>'id'))::uuid,restored,row->>'name',row->>'kind',(row->>'is_default')::boolean);
  end loop;
  for row in select value from jsonb_array_elements(p_backup->'money_entries') loop
   insert into sahay.money_entries values(restored,(mapping->>(row->>'posting_id'))::uuid,(mapping->>(row->>'account_id'))::uuid,(row->>'amount')::bigint,(row->>'cleared_on')::date);
  end loop;
  for row in select value from jsonb_array_elements(p_backup->'money_statements') loop
   insert into sahay.money_statements values(restored,(mapping->>(row->>'account_id'))::uuid,(row->>'statement_date')::date,(row->>'closing_balance')::bigint);
  end loop;
 else
  insert into sahay.money_entries(entity_id,posting_id,account_id,amount)
   select j.entity_id,j.posting_id,a.id,j.debit_minus_credit from sahay.journal j join sahay.money_accounts a on a.entity_id=j.entity_id and a.kind=j.account and a.is_default
   where j.entity_id=restored and j.account in ('cash','bank') and j.debit_minus_credit<>0;
 end if;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'loans','[]')) loop
  insert into sahay.loans values((mapping->>(row->>'id'))::uuid,restored,row->>'name',(row->>'original_principal')::bigint,(mapping->>(row->>'funding_posting_id'))::uuid);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'loan_schedule','[]')) loop
  insert into sahay.loan_schedule(id,entity_id,loan_id,due_date,principal_due,interest_due,cancelled) values((mapping->>(row->>'id'))::uuid,restored,(mapping->>(row->>'loan_id'))::uuid,(row->>'due_date')::date,(row->>'principal_due')::bigint,(row->>'interest_due')::bigint,coalesce((row->>'cancelled')::boolean,false));
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'loan_entries','[]')) loop
  insert into sahay.loan_entries values(restored,(mapping->>(row->>'posting_id'))::uuid,(mapping->>(row->>'loan_id'))::uuid,(mapping->>(row->>'schedule_id'))::uuid,(row->>'principal_delta')::bigint,(row->>'interest')::bigint);
 end loop;
 for row in select value from jsonb_array_elements(coalesce(p_backup->'cheques','[]')) loop
  insert into sahay.cheques values((mapping->>(row->>'id'))::uuid,restored,(mapping->>(row->>'source_id'))::uuid,(mapping->>(row->>'account_id'))::uuid,row->>'direction',row->>'reference',(row->>'cheque_date')::date,(row->>'amount')::bigint,row->>'status',(mapping->>(row->>'clearing_posting_id'))::uuid);
 end loop;
 perform sahay.validate_money(restored);
 perform public.sahay_preferences(restored,coalesce(p_backup->'settings','{}') - 'businessName');
 insert into sahay.restore_requests values(organisation,p_request,restored,p_backup);
 return restored;
end $$;




notify pgrst,'reload schema';
commit;
