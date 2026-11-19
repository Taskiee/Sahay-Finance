const assert=require('node:assert/strict'),{execFileSync,execFile}=require('node:child_process');
const container=process.env.SAHAY_TEST_CONTAINER,db=process.env.SAHAY_TEST_DB||'postgres';if(!container)throw new Error('Use a disposable PostgreSQL container.');
const args=sql=>['exec',container,'psql','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-At','-c',sql];const sync=sql=>execFileSync('docker',args(sql),{encoding:'utf8'}).trim();const run=sql=>new Promise(resolve=>execFile('docker',args(sql),{encoding:'utf8'},(error,stdout,stderr)=>resolve({error,stdout,stderr})));
const auth="select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000097',false);";
(async()=>{
 sync(`insert into auth.users values('00000000-0000-0000-0000-000000000097',now());${auth}select public.sahay_initial_setup('Concurrent Money','Concurrent Money','','Trading / Distribution','1 April');
 do $$declare e uuid;begin select id into e from sahay.entities where name='Concurrent Money';perform public.sahay_money(e,gen_random_uuid(),'account','{"name":"A","opening":10000}');perform public.sahay_money(e,gen_random_uuid(),'account','{"name":"B"}');perform public.sahay_money(e,gen_random_uuid(),'account','{"name":"C"}');end $$;`);
 const e="(select id from sahay.entities where name='Concurrent Money')",account=name=>`(select id from sahay.money_accounts where entity_id=${e} and name='${name}')`;
 const call=(target,amount,req)=>`${auth}select public.sahay_money(${e},${req},'transfer',jsonb_build_object('account_id',${account('A')},'to_account_id',${account(target)},'amount',${amount}));`;
 const race=await Promise.all([run(call('B',8000,'gen_random_uuid()')),run(call('C',8000,'gen_random_uuid()'))]);assert.equal(race.filter(r=>!r.error).length,1);assert.match(race.find(r=>r.error).stderr,/Insufficient funds in the selected account/);
 const shared="'00000000-0000-0000-0000-00000000aa15'",retries=await Promise.all([run(call('B',1000,shared)),run(call('B',1000,shared))]);assert.ok(retries.every(r=>!r.error));assert.equal(retries[0].stdout,retries[1].stdout);
 assert.equal(sync(`select sum(amount) from sahay.money_entries where account_id=${account('A')}`),'1000');assert.equal(sync(`select sum(amount) from sahay.money_entries where entity_id=${e}`),'10000');
 console.log('Concurrent money checks passed: competing transfers cannot overdraw a named bank and simultaneous retries transfer once.');
})().catch(e=>{console.error(e);process.exitCode=1;});
