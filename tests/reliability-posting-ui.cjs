const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT),{createServer}=require('../server');
const {pdf}=require('./attachment-fixtures.cjs'),{runConversation}=require('../conversation-engine.cjs');
const {randomUUID}=require('node:crypto'),{raw,rpc:databaseRPC}=require('./reliability-db-rpc.cjs');
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sahay-pdf-recovery-')),server=createServer(path.join(temp,'db.sqlite'));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(60000);
  const user=randomUUID(),business='Reliability Browser '+user.slice(-8);
  raw("insert into auth.users values('"+user+"',now());");databaseRPC(user,'sahay_initial_setup',{p_organisation:business,p_entity:business,p_gstin:'',p_industry:'Trading / Distribution',p_year:'1 April'});
  const entity=raw("select id from sahay.entities where name='"+business+"'");
  const db=(name,args={})=>databaseRPC(user,name,{p_entity:entity,...args});
  const supplier=db('sahay_add_master',{p_type:'party',p_name:'Heera Stores',p_kind:'supplier'}),item=db('sahay_add_master',{p_type:'item',p_name:'Cooking Oil 1 L'}),cash=raw("select id from sahay.money_accounts where entity_id='"+entity+"' and kind='cash'");
  db('sahay_money',{p_request:randomUUID(),p_action:'opening',p_data:{account_id:cash,amount:50000}});
  db('sahay_stock',{p_request:randomUUID(),p_data:{kind:'stock_opening',item_id:item,units:20,unit_cost:6000,reason:'Fictional test stock',expected_units:0,expected_value:0}});
  db('sahay_expenses',{p_request:randomUUID(),p_action:'category',p_data:{name:'Rent'}});
  const snapshot=db('sahay_finance_snapshot');
  const postingCount=()=>Number(raw("select count(*) from sahay.postings where entity_id='"+entity+"'"));const initialCount=postingCount();

  const samples=[
   {name:'Sample Sale Invoice.pdf',action:'sale',party:'Hira Stores',units:2,rate:'75',total:'150',due:'2026-11-30',ref:'TEST-SAL-2411-01',quote:'Credit - unpaid'},
   {name:'Sample Purchase Bill.pdf',action:'purchase',party:'Heera Stores',units:5,rate:'60',total:'300',due:'2026-12-01',ref:'TEST-PUR-2411-02',quote:'Credit - unpaid'},
   {name:'Sample Expense Receipt.pdf',action:'expense',total:'250',ref:'TEST-EXP-2411-03',quote:'Paid in full - Cash'}
  ];
  let sample=samples[0],mode='review',phaseCalls=0;const calls=[],requests=[];let loseConfirmationOnce=true;
  const response=(name,args)=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));
  const bad=()=>new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Invalid JSON arguments',failed_generation:'private source details not logged'}}),{status:400});
  const rpc=async(name,args)=>{calls.push({name,args});return databaseRPC(user,name,args);};
  await page.exposeFunction('phase5RPC',async(name,args)=>{try{const data=await rpc(name,args);if(name==='sahay_ai_action'&&args.p_action==='confirm_attachment'&&loseConfirmationOnce){loseConfirmationOnce=false;throw Error('Simulated connection lost after database commit. Retry confirmation.');}return{data};}catch(e){return{data:null,error:{message:String(e.stderr||e.message)}};}});
  await page.route('**/api/ask-sahay',async route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,conversation:true,structured_trade:true}});
   const body=route.request().postDataJSON();requests.push(body);raw("update sahay.ai_attempts set created_at=now()-interval '2 minutes' where entity_id='"+entity+"'");let round=0;
   try{
    const fetchImpl=async(url,options)=>{
     const payload=JSON.parse(options.body);phaseCalls++;
     if(payload.tools[0].function.name==='patch_transaction')return response('patch_transaction',{updates:[{field:'direction',value:'purchase',quote:'purchase'},{field:'party_name',value:'Heera Stores',quote:'Heera Stores'},{field:'item_name',value:'Test Soap',quote:'Test Soap'},{field:'units',value:'2',quote:'2'},{field:'unit_price_inr',value:'80',quote:'80 each'},{field:'transaction_date',value:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),quote:'today'},{field:'settlement',value:'credit',quote:'credit'},{field:'due_date',value:'2099-11-30',quote:'2099-11-30'}]});
     if(payload.tools.some(t=>t.function.name==='prepare_bookkeeping')&&!body.attachment_context&&!body.new_document_ids?.length&&(body.trade_state||/^Book a credit purchase/.test(body.question)))return response('prepare_bookkeeping',{instruction:body.question,entry_type:'purchase'});
     if(mode==='fallback')return bad();
     if(mode==='recover'){
      assert.ok(!payload.tools.some(t=>t.function.name==='prepare_bookkeeping'));
      if(round++===0)return bad();if(round===2)return response('read_attachment',{});
      return response('respond',{kind:'business',answer:'The uploaded sale invoice shows INR 150.00.'});
     }
     if(payload.tools.some(t=>t.function.name==='prepare_bookkeeping'))return response('prepare_bookkeeping',{instruction:body.question,document_id:body.documents_context[0].sha256,entry_type:sample.action});
     assert.equal(payload.tools[0].function.name,'prepare_attachment_entry');
     const a={action:sample.action,document_count:1,document_date:'2026-11-24',document_number:sample.ref,document_total_inr:sample.total,currency:'INR',tax_inr:'0',category_name:'Irrelevant category',evidence:[]};
     const add=(field,quote)=>a.evidence.push({field,origin:'file',section:'Page 1',quote});
     for(const [field,quote] of Object.entries({document_date:'2026-11-24',document_number:sample.ref,document_total_inr:'TOTAL INR '+sample.total+'.00',currency:'Currency: INR',tax_inr:'Tax (0% - test data) 0.00'}))add(field,quote);
     if(sample.action==='expense'){
      Object.assign(a,{amount_inr:sample.total,account_name:'Cash',category_name:'Rent',payment_terms:'credit',lines:[{item_name:'Wrong stale item',units:2,price_inr:'999'}]});add('amount_inr',sample.total+'.00');add('category_name','Expense category: Rent');add('account_name','Fully paid in cash');
     }else{
      Object.assign(a,{party_name:sample.party,payment_terms:'credit',due_date:sample.due,lines:[{item_name:'Cooking Oil 1 L',units:sample.units,price_inr:sample.rate}]});
      add('party_name',sample.party);add('payment_terms',sample.quote);add('due_date',sample.due);add('lines.0.item_name','Cooking Oil 1 L');add('lines.0.units','Cooking Oil 1 L '+sample.units+' bottle '+sample.rate+'.00 '+sample.total+'.00');add('lines.0.price_inr','Cooking Oil 1 L '+sample.units+' bottle '+sample.rate+'.00 '+sample.total+'.00');
     }
     return response('prepare_attachment_entry',a);
    };
    const result=await runConversation(body,{rpc,env:{GROQ_API_KEY:'test'},fetchImpl});return route.fulfill({json:result});
   }catch(e){return route.fulfill({status:400,json:{error:e.message}});}
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/vyapar-workflows.html');
  await page.evaluate(({entity,snapshot})=>{liveWorkspace={id:entity,name:'Isolated test shop',role:'Owner'};liveAuth.activeEntity=liveWorkspace;liveBooks=snapshot;liveAuth.client={auth:{async getSession(){return{data:{session:{access_token:'local.test.jwt'}}};}},rpc:(name,args)=>window.phase5RPC(name,args)};setSahayChatContext('home');}, {entity,snapshot});
  await page.locator('#ask-sahay').click();
  async function ask(q){const n=await page.evaluate(()=>sahayChat.turns.length);await page.locator('[name=question]').fill(q);await page.locator('#send-sahay').click();await page.waitForFunction(n=>!sahayChat.pending&&(sahayChat.turns.length>n||!!sahayChat.error),n);assert.equal(await page.evaluate(()=>sahayChat.error),'');}
  async function upload(s){
   const source=process.env.SAHAY_SAMPLE_PDF_DIR&&path.join(process.env.SAHAY_SAMPLE_PDF_DIR,s.name);
   const text=['Document '+s.ref,'Date 2026-11-24','Currency: INR','Tax (0% - test data) 0.00',s.party||'Expense category: Rent','Cooking Oil 1 L '+(s.units||1)+' bottle '+(s.rate||s.total)+'.00 '+s.total+'.00','TOTAL INR '+s.total+'.00',s.quote,s.due||'Fully paid in cash'].join(' | ');
   await page.locator('#sahay-files').setInputFiles({name:s.name,mimeType:'application/pdf',buffer:source?fs.readFileSync(source):pdf(text)});
  }
  async function approveSource(){await page.locator('[data-attachment-check]').check();await page.getByRole('button',{name:'Confirm Attachment Entry',exact:true}).click();await page.waitForFunction(()=>!sahayChat.turns.at(-1).saleBusy&&(!!sahayChat.turns.at(-1).invoice_id||!!sahayChat.turns.at(-1).saleError));if(await page.evaluate(()=>!sahayChat.turns.at(-1).invoice_id)){assert.match(await page.locator('.chat-sale-card').last().innerText(),/Simulated connection lost/);const n=postingCount(),failed=calls.filter(c=>c.name==='sahay_ai_action'&&c.args.p_action==='confirm_attachment').at(-1);await page.getByRole('button',{name:'Confirm Attachment Entry',exact:true}).click();await page.waitForFunction(()=>!!sahayChat.turns.at(-1).invoice_id&&!sahayChat.turns.at(-1).saleBusy);assert.equal(postingCount(),n);assert.equal(calls.filter(c=>c.name==='sahay_ai_action'&&c.args.p_action==='confirm_attachment').at(-1).args.p_request,failed.args.p_request);}const turn=await page.evaluate(()=>sahayChat.turns.at(-1));assert.ok(turn.result.record_id);const saved=db('sahay_ai_action',{p_request:turn.answer.draft.request_id,p_action:'confirm_attachment',p_version:turn.answer.draft.version});assert.equal(saved.invoice_id,turn.invoice_id);return turn;}
  await upload(sample);await ask('Prepare this sale from the invoice for review; post today.');assert.equal(postingCount(),initialCount);assert.equal(await page.locator('.chat-sale-card').count(),0);assert.equal(await page.evaluate(()=>sahayChat.attachmentContext.document_state.pending_master.kind),'party');
  await ask('Create new');await page.getByRole('heading',{name:'Review party',exact:true}).waitFor();assert.equal(postingCount(),initialCount);
  await page.getByRole('button',{name:'Confirm Party',exact:true}).click();await page.waitForFunction(()=>!sahayChat.pending&&!sahayChat.turns.some(t=>t.saleBusy)&&(sahayChat.turns.length>=3||!!sahayChat.error));assert.ok(await page.getByRole('heading',{name:'Review attachment entry',exact:true}).count(),JSON.stringify(await page.evaluate(()=>({error:sahayChat.error,source:!!sahayChat.attachmentContext,task:sahayChat.assistantTask,turns:sahayChat.turns.map(t=>({text:t.answer.text,continuation:t.answer.continuation_task,sourceContinuation:t.answer.source_continuation,saved:t.invoice_id,error:t.saleError}))}))));
  assert.equal(postingCount(),initialCount);assert.equal(Number(raw("select count(*) from sahay.parties where entity_id='"+entity+"' and name='Hira Stores'")),1);assert.ok(await page.evaluate(()=>sahayChat.attachmentContext));
  const sale=await approveSource();assert.equal(postingCount(),initialCount+1);assert.equal(db('sahay_finance_snapshot').items.find(i=>i.id===item).units,18);
  const link=page.locator('a[href="#'+sale.result.route+'"]').first();await link.click();await page.waitForFunction(()=>document.querySelector('#workspace').innerText.includes('Hira Stores'));assert.equal(await page.evaluate(()=>location.hash),'#'+sale.result.route);
  for(const s of samples.slice(1)){sample=s;await page.getByRole('button',{name:'Clear conversation',exact:true}).click();await upload(s);const count=postingCount();await ask('Prepare this '+s.action+' from the document for review; post today.');await page.getByRole('heading',{name:'Review attachment entry',exact:true}).waitFor();assert.equal(postingCount(),count);await approveSource();assert.equal(postingCount(),count+1);}
  const finance=db('sahay_finance_snapshot'),b=finance.balances;assert.equal(Number(b.cash),25000);assert.equal(Number(b.receivable),15000);assert.equal(Number(b.payable),-30000);assert.equal(Number(b.inventory),138000);assert.equal(Number(b.sales),-15000);assert.equal(Number(b.cogs),12000);assert.equal(Number(b.expense),25000);assert.equal(finance.items.find(i=>i.id===item).units,23);
  assert.equal(raw("select coalesce(sum(debit_minus_credit),0) from sahay.journal where entity_id='"+entity+"'"),'0');assert.equal(Number(raw("select count(*) from sahay.attachment_entries where entity_id='"+entity+"'")),3);
  // Missing typed item: creation approval remains separate from purchase approval.
  const beforeItem=postingCount();await page.getByRole('button',{name:'Clear conversation',exact:true}).click();
  await ask('Book a credit purchase from Heera Stores for 2 Test Soap at 80 each today, due 2099-11-30');assert.equal(await page.evaluate(()=>sahayChat.tradeState.pending.field),'create_item');
  await ask('Create new');assert.equal(await page.evaluate(()=>sahayChat.tradeState.pending.field),'unit_label');
  await ask('piece');await page.getByRole('heading',{name:'Review item',exact:true}).waitFor();assert.equal(postingCount(),beforeItem);
  await page.getByRole('button',{name:'Confirm Item',exact:true}).click();await page.getByRole('heading',{name:'Review purchase bill',exact:true}).waitFor();assert.equal(postingCount(),beforeItem);
  assert.equal(db('sahay_finance_snapshot').items.find(i=>i.name==='Test Soap').units,0);
  await page.getByRole('button',{name:'Confirm Purchase',exact:true}).click();await page.waitForFunction(()=>!!sahayChat.turns.at(-1).invoice_id&&!sahayChat.turns.at(-1).saleBusy);
  const purchased=await page.evaluate(()=>sahayChat.turns.at(-1));db('sahay_ai_action',{p_request:purchased.answer.draft.request_id,p_action:'confirm',p_version:purchased.answer.draft.version});assert.equal(postingCount(),beforeItem+1);assert.equal(db('sahay_finance_snapshot').items.find(i=>i.name==='Test Soap').units,2);
  console.log('Real database browser passed: actual PDF extraction, separately approved missing customer, automatic source-resume without posting, approved sale/purchase/expense, lost-response-after-commit retry, idempotent repeat confirmation, saved invoice link, separately approved new item with zero invented stock, resumed purchase and exact stock/money/dues/P&L/journal/provenance reconciliation. JWT/provider are controlled; authenticated PostgreSQL functions are real.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
