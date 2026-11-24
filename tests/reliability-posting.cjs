const assert=require('node:assert/strict'),{randomUUID,createHash}=require('node:crypto');
const {raw,rpc}=require('./reliability-db-rpc.cjs'),{runConversation}=require('../conversation-engine.cjs');
const user=randomUUID(),name='Reliability Posting Shop '+user.slice(-8);
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
raw(`insert into auth.users values('${user}',now());`);
rpc(user,'sahay_initial_setup',{p_organisation:'Reliability Posting',p_entity:name,p_gstin:'',p_industry:'Trading / Distribution',p_year:'1 April'});
const entity=raw(`select id from sahay.entities where name='${name}'`),call=(name,args)=>rpc(user,name,{p_entity:entity,...args});
const customer=call('sahay_add_master',{p_type:'party',p_name:'Hira Stores',p_kind:'customer'}),supplier=call('sahay_add_master',{p_type:'party',p_name:'Heera Stores',p_kind:'supplier'}),item=call('sahay_add_master',{p_type:'item',p_name:'Cooking Oil 1 L'});
const cash=raw(`select id from sahay.money_accounts where entity_id='${entity}' and kind='cash'`);
call('sahay_money',{p_request:randomUUID(),p_action:'opening',p_data:{account_id:cash,amount:2000000}});
const bank=call('sahay_money',{p_request:randomUUID(),p_action:'account',p_data:{name:'Main bank',opening:1500000}}).id;
call('sahay_stock',{p_request:randomUUID(),p_data:{kind:'stock_opening',item_id:item,units:20,unit_cost:6000,reason:'Fictional test opening inventory',expected_units:0,expected_value:0}});
const category=raw(`select id from sahay.expense_categories where entity_id='${entity}' and is_default limit 1`),categoryName=raw(`select name from sahay.expense_categories where id='${category}'`);
const before=()=>call('sahay_accounting_snapshot',{}),count=()=>Number(raw(`select count(*) from sahay.postings where entity_id='${entity}'`));
function thawQuota(){raw(`update sahay.ai_attempts set created_at=now()-interval '2 minutes' where entity_id='${entity}';`);}
function reply(name,args){return new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));}
async function prepare(question,tool,args){thawQuota();const request=randomUUID(),prior=before();let n=0;
 const r=await runConversation({entity,request,question,mode:'unified',conversation_version:1},{rpc:(name,a)=>rpc(user,name,a),env:{GROQ_API_KEY:'local-test'},fetchImpl:async()=>n++===0?reply('prepare_bookkeeping',{instruction:question}):reply(tool,args)});
 assert.ok(r.draft,JSON.stringify(r));assert.deepEqual(before(),prior,'Preparation must not change books');return {request,result:r};
}
function confirm(draft,version=draft.result.draft.version){const r=call('sahay_ai_action',{p_request:draft.request,p_action:'confirm',p_version:version});assert.deepEqual(call('sahay_ai_action',{p_request:draft.request,p_action:'confirm',p_version:version}),r,'Confirmation retry must be idempotent');return r;}
(async()=>{
 for(const direction of ['purchase','sale'])for(const terms of ['credit','cash','bank','partial']){
  const party=direction==='sale'?'Hira Stores':'Heera Stores',price=direction==='sale'?'75':'60',account=terms==='bank'?'Main bank':'Cash';
  const question=`Book a ${direction} to ${party} for 2 Cooking Oil 1 L at ${price} each today, ${terms==='partial'?'partially paid 40 from Cash today':terms==='credit'?'credit due 2099-11-30':`fully paid through ${terms} using ${account} today`}${terms==='partial'?', remainder due 2099-11-30':''}`;
  const updates=[{field:'direction',value:direction,quote:direction},{field:'party_name',value:party,quote:party},{field:'item_name',value:'Cooking Oil 1 L',quote:'Cooking Oil 1 L'},{field:'units',value:'2',quote:'2'},{field:'unit_price_inr',value:price,quote:price+' each'},{field:'transaction_date',value:today,quote:'today'},{field:'settlement',value:terms,quote:terms==='partial'?'partially paid 40':terms}];
  if(terms!=='credit')updates.push({field:'account_name',value:account,quote:account},{field:'payment_date',value:today,quote:'today'});
  if(terms==='credit'||terms==='partial')updates.push({field:'due_date',value:'2099-11-30',quote:'2099-11-30'});
  if(terms==='partial')updates.push({field:'paid_amount_inr',value:'40',quote:'paid 40'},{field:'payment_method',value:'cash',quote:'Cash'});
  const d=await prepare(question,'patch_transaction',{updates}),n=count();const posted=confirm(d);assert.ok(posted.invoice_id);assert.ok(count()>n);console.log('Saved once: '+direction+' '+terms);
 }
 for(const account of ['Cash','Main bank']){const d=await prepare(`Record a ${categoryName} expense of 250 from ${account} today`,'bookkeeping_assistant',{action:'expense',amount_inr:'250',category_name:categoryName,account_name:account,posting_date:today});confirm(d);console.log('Saved once: expense '+account);}
 const finance=call('sahay_finance_snapshot',{}),b=finance.balances;assert.equal(Number(b.cash)+Number(b.bank),3456000);assert.equal(Number(b.receivable),26000);assert.equal(Number(b.payable),-20000);assert.equal(Number(b.inventory),120000);assert.equal(Number(b.sales),-60000);assert.equal(Number(b.cogs),48000);assert.equal(Number(b.expense),50000);assert.equal(finance.items.find(i=>i.id===item).units,20);
 assert.equal(raw(`select coalesce(sum(debit_minus_credit),0) from sahay.journal where entity_id='${entity}'`),'0');
 console.log('Ledger reconciled: available money INR 34,560; receivable 260; payable 200; inventory 1,200; sales 600; COGS 480; expenses 500; net loss 380.');
 const stale=await prepare(`Record a ${categoryName} expense of 50 from Cash today`,'bookkeeping_assistant',{action:'expense',amount_inr:'50',category_name:categoryName,account_name:'Cash',posting_date:today});
 call('sahay_post',{p_request:randomUUID(),p_data:{kind:'expense',amount:1000,account:'cash',account_id:cash,category_id:category}});const changed=before();assert.throws(()=>confirm(stale),/changed|balance|review/i);assert.deepEqual(before(),changed,'Failed stale confirmation must roll back');
 const refreshed=call('sahay_ai_action',{p_request:stale.request,p_action:'review',p_version:stale.result.draft.version});assert.ok(refreshed.version>stale.result.draft.version);confirm(stale,refreshed.version);
 const cancelled=await prepare(`Record a ${categoryName} expense of 10 from Cash today`,'bookkeeping_assistant',{action:'expense',amount_inr:'10',category_name:categoryName,account_name:'Cash',posting_date:today});const unchanged=before();call('sahay_ai_action',{p_request:cancelled.request,p_action:'cancel',p_version:cancelled.result.draft.version});assert.throws(()=>confirm(cancelled),/cancel/i);assert.deepEqual(before(),unchanged);
 console.log('Stale review rollback/refresh, cancellation and confirmation retry verified with actual PostgreSQL functions and authenticated role.');
})().catch(e=>{console.error(e.stderr||e);process.exitCode=1;});
