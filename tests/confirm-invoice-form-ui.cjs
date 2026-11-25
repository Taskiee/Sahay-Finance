const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT),{createServer}=require('../server');
const {pdf}=require('./attachment-fixtures.cjs'),{runConversation}=require('../conversation-engine.cjs');
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sahay-pdf-recovery-')),server=createServer(path.join(temp,'db.sqlite'));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>console.log('PAGE ERROR:',e.message));page.setDefaultTimeout(18000);
  const snapshot={parties:[{id:'customer',name:'Hira Stores',kind:'customer'},{id:'supplier',name:'Heera Stores',kind:'supplier'}],items:[{id:'oil',name:'Cooking Oil 1 L',units:20,value_paise:120000}],money_accounts:[{id:'cash',name:'Cash',kind:'cash',balance:100000}],expense_categories:[{id:'rent',name:'Rent'}],postings:[],bundles:[]};
  const samples=[
   {name:'Sample Sale Invoice 25 November 2026 - B72.pdf',action:'sale',party:'Hira Stores',units:2,rate:'90',total:'180',due:'2026-11-30',ref:'TEST-SAL-2511-B72',quote:'Credit - unpaid'},
   {name:'Sample Purchase Bill.pdf',action:'purchase',party:'Heera Stores',units:5,rate:'60',total:'300',due:'2026-12-01',ref:'TEST-PUR-2411-02',quote:'Credit - unpaid'},
   {name:'Sample Expense Receipt.pdf',action:'expense',total:'250',ref:'TEST-EXP-2411-03',quote:'Paid in full - Cash'}
  ];
  let sample=samples[0],mode='review',phaseCalls=0,extractions=0;const calls=[],requests=[];
  const response=(name,args)=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));
  const bad=()=>new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Invalid JSON arguments',failed_generation:'private source details not logged'}}),{status:400});
  const rpc=async(name,args)=>{
   calls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:9,historical_trade:true,business_name:'Sahay Sample Retail Shop',can_write:true};if(name==='sahay_finance_snapshot')return snapshot;if(name==='sahay_attachment_status')return{posted:false};
   if(name==='sahay_conversation_request'){if(args.p_action==='begin')return{claim:'claim'};if(args.p_action==='finish'){const r={...args.p_result};if(r.proposal){const p=r.proposal,e=p.entry;r.draft={request_id:args.p_request,version:1,review:{...p,entry:{...e,party_name:sample.party,category_name:'Rent',account_name:'Cash',total:Number(sample.total)*100,...(e.lines?{lines:e.lines.map(l=>({...l,name:'Cooking Oil 1 L'}))}:{})}}};delete r.proposal;}return r;}return{};}throw Error('No posting allowed in test: '+name);
  };
  let rejectValidation=true;
  await page.route('**/api/ask-sahay',async route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,conversation:true,structured_trade:true}});
   const body=route.request().postDataJSON();requests.push(body);if(body.invoice_review_submit&&rejectValidation){rejectValidation=false;return route.fulfill({status:503,json:{error:'Temporary validation failure; retry.'}});}let round=0;
   try{
    const fetchImpl=async(url,options)=>{
     const payload=JSON.parse(options.body);phaseCalls++;
     if(/^(Is|What)/.test(body.question)){
      assert.ok(!payload.tools.some(t=>t.function.name==='prepare_bookkeeping'));
      if(round++===0)return response('read_attachment',{});
      return response('respond',{kind:'business',answer:'The invoice explicitly shows INR 0.00 tax.'});
     }
     if(payload.tools.some(t=>t.function.name==='prepare_bookkeeping'))return response('prepare_bookkeeping',{instruction:body.question,entry_type:/expense/.test(body.question)?'expense':'sale'});
     assert.equal(payload.tools[0].function.name,'prepare_attachment_entry');
     extractions++;const a={action:/^book this expense/.test(body.question)?'expense':sample.action,document_count:1,document_date:'2026-11-24',document_number:sample.ref,document_total_inr:sample.total,currency:'INR',tax_inr:null,category_name:null,evidence:[]};
     const add=(field,quote)=>a.evidence.push({field,origin:'file',section:'Page 1',quote});
     for(const [field,quote] of Object.entries({document_date:'2026-11-24',document_number:sample.ref,document_total_inr:'TOTAL INR '+sample.total+'.00',currency:'Currency: INR'}))add(field,quote);
     if(a.action==='expense'){
      Object.assign(a,{amount_inr:sample.total,category_name:null,account_name:null});add('amount_inr',sample.total+'.00');
     }else{
      Object.assign(a,{party_name:sample.party,payment_terms:'credit',due_date:sample.due,lines:[{item_name:'Cooking Oil 1 L',units:sample.units,price_inr:sample.rate}]});
      add('party_name',sample.party);add('payment_terms',sample.quote);add('due_date',sample.due);add('lines.0.item_name','Cooking Oil 1 L');add('lines.0.units','Cooking Oil 1 L '+sample.units+' bottle '+sample.rate+'.00 '+sample.total+'.00');add('lines.0.price_inr','Cooking Oil 1 L '+sample.units+' bottle '+sample.rate+'.00 '+sample.total+'.00');
     }
     const extracted=structuredClone(require('./fixtures/reported-sale-extraction.json').args);
     if(process.env.SAHAY_TEST_TOOL_REPAIR==='1'){
      extracted.payment_terms='credit';
      if(round++===0){extracted.lines[0].units=String(extracted.lines[0].units);return new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Invalid arguments',failed_generation:JSON.stringify({name:'prepare_attachment_entry',arguments:extracted})}}),{status:400});}
      assert.match(payload.messages.at(-1).content,/arguments.lines\[0\].units/);
     }
     return response('prepare_attachment_entry',extracted);
    };
    const result=await runConversation(body,{rpc,env:{GROQ_API_KEY:'test'},fetchImpl});return route.fulfill({json:result});
   }catch(e){return route.fulfill({status:400,json:{error:e.message}});}
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/vyapar-workflows.html');
  await page.evaluate(s=>{liveWorkspace={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Sample business',role:'Owner'};liveAuth.activeEntity=liveWorkspace;liveAuth.client={auth:{async getSession(){return{data:{session:{access_token:'test.jwt'}}};}},async rpc(){throw Error('No approval or posting expected');}};setSahayChatContext('home');},snapshot);
  await page.locator('#ask-sahay').click();
  async function ask(q){const n=await page.evaluate(()=>sahayChat.turns.length);await page.locator('[name=question]').fill(q);await page.locator('#send-sahay').click();await page.waitForFunction(n=>!sahayChat.pending&&(sahayChat.turns.length>n||!!sahayChat.error),n);assert.equal(await page.evaluate(()=>sahayChat.error),'');}
  async function upload(s){
   const source=process.env.SAHAY_SAMPLE_PDF_DIR&&path.join(process.env.SAHAY_SAMPLE_PDF_DIR,s.name);
   const text=['Document '+s.ref,'Date 2026-11-24','Currency: INR','Tax (0% - test data) 0.00',s.party||'Expense category: Rent','Cooking Oil 1 L '+(s.units||1)+' bottle '+(s.rate||s.total)+'.00 '+s.total+'.00','TOTAL INR '+s.total+'.00',s.quote,s.due||'Fully paid in cash'].join(' | ');
   await page.locator('#sahay-files').setInputFiles({name:s.name,mimeType:'application/pdf',buffer:source?fs.readFileSync(source):pdf(text)});
  }
  await upload(sample);await ask('book this sale');
  await page.getByRole('heading',{name:'Review extracted invoice',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Review attachment entry',exact:true}).count(),0);
  assert.equal(await page.locator('[data-invoice-field="document_total_inr"]').inputValue(),'180.00');
  assert.equal(await page.locator('[data-invoice-field="party_name"]').inputValue(),'Hira Stores');
  assert.equal(await page.locator('[data-invoice-field="document_date"]').inputValue(),'2026-11-25');
  assert.equal(await page.locator('[data-invoice-field="due_date"]').inputValue(),'2026-11-30');
  const diagnostic=page.locator('.chat-extraction-diagnostics');
  await diagnostic.locator('summary').click();
  assert.match(await diagnostic.innerText(),/1. Text extracted in your browser/);
  assert.match(await diagnostic.innerText(),/2026-11-30/);
  assert.match(await diagnostic.innerText(),/Groq extraction/);
  assert.match(await diagnostic.innerText(),/3. Application field checks/);
  assert.match(await diagnostic.innerText(),/accepted/);
  const firstCalls=extractions,firstRequests=requests.length;
  await page.locator('[data-invoice-field="due_date"]').fill('');
  await page.getByRole('button',{name:'Confirm Sale Invoice',exact:true}).click();
  assert.equal(requests.length,firstRequests);
  assert.match(await page.locator('.chat-turn').last().innerText(),/highlighted details/);
  assert.equal(await page.locator('[data-invoice-field="due_date"]').inputValue(),'');
  await page.locator('[data-invoice-field="due_date"]').fill('30 November 2026');
  await page.locator('[data-invoice-field="due_date"]').blur();
  assert.equal(await page.locator('[data-invoice-field="due_date"]').inputValue(),'2026-11-30');
  await page.getByRole('button',{name:'Confirm Sale Invoice',exact:true}).click();
  await page.waitForFunction(()=>!sahayChat.pending&&!!sahayChat.error);
  assert.match(await page.locator('[data-invoice-review]').innerText(),/Temporary validation failure/);
  const failedRequest=requests.at(-1).request;
  assert.equal(requests.at(-1).invoice_review_submit,true);
  assert.deepEqual(requests.at(-1).invoice_review_edits,{});
  await page.getByRole('button',{name:'Confirm Sale Invoice',exact:true}).click();
  await page.getByRole('heading',{name:'Review attachment entry',exact:true}).waitFor();
  assert.equal(requests.at(-1).request,failedRequest);
  assert.equal(extractions,firstCalls);
  assert.equal(await page.getByRole('button',{name:'Confirm & Post Sale Invoice',exact:true}).isDisabled(),true);
  assert.ok(!calls.some(c=>c.name==='sahay_ai_action'));
  console.log('Confirmation form browser passed: required due-date error without request, natural-date normalisation, unchanged complete form carries review-submit marker, visible service error, retained form/retry request, no extra extraction, separate gated posting approval.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
