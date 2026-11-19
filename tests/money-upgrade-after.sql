select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000096',false);
do $$declare e uuid;r uuid;b jsonb;begin select id into e from sahay.entities where name='Upgrade';
 if (select sum(m.amount) from sahay.money_entries m join sahay.money_accounts a on a.id=m.account_id where a.entity_id=e and a.kind='bank')<>7500
 or (select sum(m.amount) from sahay.money_entries m join sahay.money_accounts a on a.id=m.account_id where a.entity_id=e and a.kind='cash')<>500 then raise exception 'Upgrade changed old balances';end if;
 perform sahay.validate_money(e);select data into b from public.upgrade_backup;r:=public.sahay_restore_backup(e,gen_random_uuid(),b);
 if public.sahay_accounting_snapshot(e)->'balances'<>public.sahay_accounting_snapshot(r)->'balances' or (select count(*) from sahay.money_accounts where entity_id=r)<>2 then raise exception 'Old backup restore changed money';end if;
 raise notice 'Existing cash/bank movements and pre-Query-15 backup restore preserved';end $$;
