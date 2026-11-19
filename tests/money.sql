begin;
insert into auth.users values('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now());
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.sahay_initial_setup('Money','Money','','Trading / Distribution','1 April');
do $$
declare e uuid; cash uuid; bank uuid; bank2 uuid; customer uuid;supplier uuid;item uuid;sale uuid;cheque uuid;loan uuid;schedule uuid;posting uuid;
 req uuid:=gen_random_uuid();r jsonb;payload jsonb;before_state jsonb;backup jsonb;restored uuid;
begin
 select id into e from sahay.entities where name='Money';select id into cash from sahay.money_accounts where entity_id=e and kind='cash';
 r:=public.sahay_money(e,req,'account','{"name":"Main bank","opening":100000}');bank:=(r->>'id')::uuid;
 if public.sahay_money(e,req,'account','{"name":"Main bank","opening":100000}')<>r then raise exception 'Account retry duplicated';end if;
 r:=public.sahay_money(e,gen_random_uuid(),'account','{"name":"Second bank"}');bank2:=(r->>'id')::uuid;
 r:=public.sahay_money(e,gen_random_uuid(),'transfer',jsonb_build_object('account_id',bank,'to_account_id',bank2,'amount',30000));posting:=(r->>'posting_id')::uuid;
 if (select sum(amount) from sahay.money_entries where account_id=bank)<>70000 or (select sum(amount) from sahay.money_entries where account_id=bank2)<>30000
  or (public.sahay_accounting_snapshot(e)#>>'{balances,bank}')::bigint<>100000 then raise exception 'Bank transfer did not preserve total';end if;
 before_state:=public.sahay_accounting_snapshot(e);
 begin perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','expense','account','bank','account_id',bank2,'amount',40000));raise exception 'Expected named account limit';exception when others then if sqlerrm<>'Insufficient funds in the selected account' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Rejected bank payment changed ledger';end if;
 perform public.sahay_money(e,gen_random_uuid(),'reconcile',jsonb_build_object('account_id',bank2,'posting_id',posting,'date','2026-11-19'));
 begin perform public.sahay_void_posting(e,posting,'Wrong transfer');raise exception 'Expected reconciliation protection';exception when others then if sqlerrm<>'Unmark reconciled entries before reversing this posting' then raise;end if;end;
 perform public.sahay_money(e,gen_random_uuid(),'reconcile',jsonb_build_object('account_id',bank2,'posting_id',posting,'date',''));
 perform public.sahay_money(e,gen_random_uuid(),'statement',jsonb_build_object('account_id',bank2,'date','2026-11-19','closing',30000));
 customer:=public.sahay_add_master(e,'party','Customer','customer');supplier:=public.sahay_add_master(e,'party','Supplier','supplier');item:=public.sahay_add_master(e,'item','Stock');
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',supplier,'item_id',item,'units',10,'amount',10000));
 sale:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','sale','party_id',customer,'item_id',item,'units',2,'amount',4000));
 r:=public.sahay_money(e,gen_random_uuid(),'cheque',jsonb_build_object('source_id',sale,'account_id',bank2,'direction','in','reference','CHQ001','date','2026-11-19','amount',2000));cheque:=(r->>'id')::uuid;
 if (select sum(amount) from sahay.money_entries where account_id=bank2)<>30000 then raise exception 'Pending cheque moved money';end if;
 perform public.sahay_money(e,gen_random_uuid(),'clear_cheque',jsonb_build_object('id',cheque));perform public.sahay_money(e,gen_random_uuid(),'clear_cheque',jsonb_build_object('id',cheque));
 if (select sum(amount) from sahay.money_entries where account_id=bank2)<>32000 then raise exception 'Cheque clear duplicated';end if;
 perform public.sahay_money(e,gen_random_uuid(),'bounce_cheque',jsonb_build_object('id',cheque));
 if (select sum(amount) from sahay.money_entries where account_id=bank2)<>30000 or (select status from sahay.cheques where id=cheque)<>'bounced' then raise exception 'Cheque bounce did not reverse';end if;
 r:=public.sahay_money(e,gen_random_uuid(),'loan',jsonb_build_object('account_id',bank,'name','Business loan','principal',50000));loan:=(r->>'id')::uuid;
 r:=public.sahay_money(e,gen_random_uuid(),'schedule',jsonb_build_object('loan_id',loan,'date','2026-12-01','principal',10000,'interest',1000));schedule:=(r->>'id')::uuid;
 r:=public.sahay_money(e,gen_random_uuid(),'repay',jsonb_build_object('loan_id',loan,'schedule_id',schedule,'account_id',bank,'principal',5000,'interest',500));posting:=(r->>'posting_id')::uuid;
 if (select sum(principal_delta) from sahay.loan_entries where loan_id=loan)<>45000 or (public.sahay_accounting_snapshot(e)#>>'{balances,expense}')::bigint<>500 then raise exception 'Principal/interest split failed';end if;
 before_state:=public.sahay_accounting_snapshot(e);
 begin perform public.sahay_money(e,gen_random_uuid(),'repay',jsonb_build_object('loan_id',loan,'schedule_id',schedule,'account_id',bank,'principal',6000,'interest',500));raise exception 'Expected instalment limit';exception when others then if sqlerrm<>'Repayment exceeds the selected instalment' then raise;end if;end;
 if public.sahay_accounting_snapshot(e)<>before_state then raise exception 'Rejected instalment changed loan';end if;
 backup:=public.sahay_backup(e);restored:=public.sahay_restore_backup(e,gen_random_uuid(),backup);
 if public.sahay_accounting_snapshot(e)->'balances'<>public.sahay_accounting_snapshot(restored)->'balances'
  or (select count(*) from sahay.money_accounts where entity_id=restored)<>4 or (select count(*) from sahay.loan_schedule where entity_id=restored)<>1 then raise exception 'Money backup restore lost links';end if;
 perform public.sahay_void_posting(e,posting,'Wrong repayment');
 if (select sum(principal_delta) from sahay.loan_entries where loan_id=loan)<>50000 then raise exception 'Loan reversal did not restore principal';end if;
 update sahay.memberships set role='Accountant';begin perform public.sahay_money(e,gen_random_uuid(),'account','{"name":"Forbidden"}');raise exception 'Accountant wrote account';exception when insufficient_privilege then null;end;
 raise notice 'Named accounts, transfers, funds, reconciliation, cheques, loans, restore, reversals and permissions passed';
end $$;
rollback;
