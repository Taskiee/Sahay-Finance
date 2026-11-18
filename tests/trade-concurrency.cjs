// Run against the disposable migration-test container, never a production database.
const assert=require('node:assert/strict');
const {execFileSync,execFile}=require('node:child_process');
const container=process.env.SAHAY_TEST_CONTAINER;
if(!container)throw new Error('Set SAHAY_TEST_CONTAINER to a disposable PostgreSQL container.');
const args=sql=>['exec',container,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',sql];
const sync=sql=>execFileSync('docker',args(sql),{encoding:'utf8'}).trim();
const run=sql=>new Promise(resolve=>execFile('docker',args(sql),{encoding:'utf8'},(error,stdout,stderr)=>resolve({error,stdout,stderr})));
const user='00000000-0000-0000-0000-000000000099',doc='00000000-0000-0000-0000-00000000f001',second='00000000-0000-0000-0000-00000000f002';
const auth=`select set_config('request.jwt.claim.sub','${user}',false);`;
(async()=>{
 sync(`insert into auth.users values('${user}',now());${auth}select public.sahay_initial_setup('Concurrent','Concurrent','','Trading / Distribution','1 April');
 do $$declare e uuid;party uuid;item uuid;begin
 select id into e from sahay.entities where name='Concurrent';party:=public.sahay_add_master(e,'party','Supplier','supplier');item:=public.sahay_add_master(e,'item','Stock');
 perform public.sahay_save_document(e,jsonb_build_object('id','${doc}','version',0,'kind','purchase-order','party_id',party,'date','2026-11-18','lines',jsonb_build_array(jsonb_build_object('item_id',item,'units',5,'unit_price',1000))));
 perform public.sahay_save_document(e,jsonb_build_object('id','${second}','version',0,'kind','purchase-order','party_id',party,'date','2026-11-18','lines',jsonb_build_array(jsonb_build_object('item_id',item,'units',5,'unit_price',1000))));end $$;`);
 const call=(id,request)=>`${auth}select public.sahay_fulfil_document((select id from sahay.entities where name='Concurrent'),${request},'${id}','bill','[{"position":1,"units":5}]');`;
 const competing=await Promise.all([run(call(doc,'gen_random_uuid()')),run(call(doc,'gen_random_uuid()'))]);
 assert.equal(competing.filter(r=>!r.error).length,1);assert.match(competing.find(r=>r.error).stderr,/Quantity exceeds remaining units/);
 const shared="'00000000-0000-0000-0000-00000000f009'";
 const retries=await Promise.all([run(call(second,shared)),run(call(second,shared))]);
 assert.ok(retries.every(r=>!r.error));assert.equal(retries[0].stdout,retries[1].stdout);
 assert.equal(sync("select count(*) from sahay.trade_fulfilments f join sahay.entities e on e.id=f.entity_id where e.name='Concurrent'"),'2');
 assert.equal(sync("select units from sahay.items i join sahay.entities e on e.id=i.entity_id where e.name='Concurrent'"),'10');
 console.log('Concurrent conversion checks passed: competing requests cannot over-fulfil, and simultaneous retries create one bill.');
})().catch(e=>{console.error(e);process.exitCode=1;});
