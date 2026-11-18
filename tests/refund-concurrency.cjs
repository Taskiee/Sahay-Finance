// Only run with a disposable PostgreSQL migration-test container.
const assert=require('node:assert/strict'),{execFileSync,execFile}=require('node:child_process');
const container=process.env.SAHAY_TEST_CONTAINER;if(!container)throw new Error('Set SAHAY_TEST_CONTAINER to a disposable container.');
const args=sql=>['exec',container,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',sql];
const sync=sql=>execFileSync('docker',args(sql),{encoding:'utf8'}).trim();
const run=sql=>new Promise(resolve=>execFile('docker',args(sql),{encoding:'utf8'},(error,stdout,stderr)=>resolve({error,stdout,stderr})));
const user='00000000-0000-0000-0000-000000000098',auth=`select set_config('request.jwt.claim.sub','${user}',false);`;
(async()=>{
 sync(`insert into auth.users values('${user}',now());${auth}select public.sahay_initial_setup('Concurrent Refunds','Concurrent Refunds','','Trading / Distribution','1 April');
 do $$declare e uuid;c uuid;s uuid;i uuid;sale uuid;begin select id into e from sahay.entities where name='Concurrent Refunds';
 c:=public.sahay_add_master(e,'party','Customer','customer');s:=public.sahay_add_master(e,'party','Supplier','supplier');i:=public.sahay_add_master(e,'item','Stock');
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','purchase','party_id',s,'item_id',i,'units',4,'amount',4000));
 sale:=public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','sale','party_id',c,'item_id',i,'units',4,'amount',8000));
 perform public.sahay_post(e,gen_random_uuid(),jsonb_build_object('kind','receipt','source_id',sale,'amount',8000,'account','cash'));end $$;`);
 const entity="(select id from sahay.entities where name='Concurrent Refunds')";
 const call=(request,units)=>`${auth}select public.sahay_post_return(${entity},${request},jsonb_build_object('kind','sale_return','source_id',(select id from sahay.postings where entity_id=${entity} and kind='sale'),'units',${units},'refund_account','cash'));`;
 const racing=await Promise.all([run(call('gen_random_uuid()',3)),run(call('gen_random_uuid()',3))]);assert.equal(racing.filter(r=>!r.error).length,1);assert.match(racing.find(r=>r.error).stderr,/Quantity exceeds remaining returnable units/);
 const retries=await Promise.all([run(call("'00000000-0000-0000-0000-00000000ff01'",1)),run(call("'00000000-0000-0000-0000-00000000ff01'",1))]);assert.ok(retries.every(r=>!r.error));assert.equal(retries[0].stdout,retries[1].stdout);
 assert.equal(sync(`select count(*) from sahay.postings where entity_id=${entity} and kind='sale_return'`),'2');
 assert.equal(sync(`select sum(refund_amount) from sahay.postings where entity_id=${entity}`),'8000');
 assert.equal(sync(`select sum(debit_minus_credit) from sahay.journal where entity_id=${entity} and account='cash'`),'0');
 console.log('Concurrent refund checks passed: excess racing returns are blocked and simultaneous retries issue one refund.');
})().catch(e=>{console.error(e);process.exitCode=1;});
