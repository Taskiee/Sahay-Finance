const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT),{createServer}=require('../server');
const {pdf}=require('./attachment-fixtures.cjs'),{runConversation}=require('../conversation-engine.cjs');
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sahay-pdf-recovery-')),server=createServer(path.join(temp,'db.sqlite'));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(18000);
  const snapshot={parties:[{id:'customer',name:'Hira Stores',kind:'customer'},{id:'supplier',name:'Heera Stores',kind:'supplier'}],items:[{id:'oil',name:'Cooking Oil 1 L',units:20,value_paise:120000}],money_accounts:[{id:'cash',name:'Cash',kind:'cash',balance:100000}],expense_categories:[{id:'rent',name:'Rent'}],postings:[],bundles:[]};
  const samples=[
   {name:'Sample Sale Invoice.pdf',action:'sale',party:'Hira Stores',units:2,rate:'75',total:'150',due:'2026-11-30',ref:'TEST-SAL-2411-01',quote:'Credit - unpaid'},
   {name:'Sample Purchase Bill.pdf',action:'purchase',party:'Heera Stores',units:5,rate:'60',total:'300',due:'2026-12-01',ref:'TEST-PUR-2411-02',quote:'Credit - unpaid'},
   {name:'Sample Expense Receipt.pdf',action:'expense',total:'250',ref:'TEST-EXP-2411-03',quote:'Paid in full - Cash'}
  ];
  let sample=samples[0],mode='review',phaseCalls=0;const calls=[],requests=[];
  const response=(name,args)=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));
  const bad=()=>new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Invalid JSON arguments',failed_generation:'private source details not logged'}}),{status:400});
  const rpc=async(name,args)=>{
   calls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:9,historical_trade:true,business_name:'Sahay Sample Retail Shop',can_write:true};if(name==='sahay_finance_snapshot')return snapshot;if(name==='sahay_attachment_status')return{posted:false};
   if(name==='sahay_conversation_request'){if(args.p_action==='begin')return{claim:'claim'};if(args.p_action==='finish'){const r={...args.p_result};if(r.proposal){const p=r.proposal,e=p.entry;r.draft={request_id:args.p_request,version:1,review:{...p,entry:{...e,party_name:sample.party,category_name:'Rent',account_name:'Cash',total:Number(sample.total)*100,...(e.lines?{lines:e.lines.map(l=>({...l,name:'Cooking Oil 1 L'}))}:{})}}};delete r.proposal;}return r;}return{};}throw Error('No posting allowed in test: '+name);
  };
  await page.route('**/api/ask-sahay',async route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,conversation:true,structured_trade:true}});
   const body=route.request().postDataJSON();requests.push(body);let round=0;
   try{
    const fetchImpl=async(url,options)=>{
     const payload=JSON.parse(options.body);phaseCalls++;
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
  await page.evaluate(s=>{liveWorkspace={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Sample business',role:'Owner'};liveAuth.activeEntity=liveWorkspace;liveAuth.client={auth:{async getSession(){return{data:{session:{access_token:'test.jwt'}}};}},async rpc(){throw Error('No approval or posting expected');}};},snapshot);
  await page.locator('#ask-sahay').click();
  async function ask(q){const n=await page.evaluate(()=>sahayChat.turns.length);await page.locator('[name=question]').fill(q);await page.locator('#send-sahay').click();await page.waitForFunction(n=>!sahayChat.pending&&(sahayChat.turns.length>n||!!sahayChat.error),n);assert.equal(await page.evaluate(()=>sahayChat.error),'');}
  async function upload(s){
   const source=process.env.SAHAY_SAMPLE_PDF_DIR&&path.join(process.env.SAHAY_SAMPLE_PDF_DIR,s.name);
   const text=['Document '+s.ref,'Date 2026-11-24','Currency: INR','Tax (0% - test data) 0.00',s.party||'Expense category: Rent','Cooking Oil 1 L '+(s.units||1)+' bottle '+(s.rate||s.total)+'.00 '+s.total+'.00','TOTAL INR '+s.total+'.00',s.quote,s.due||'Fully paid in cash'].join(' | ');
   await page.locator('#sahay-files').setInputFiles({name:s.name,mimeType:'application/pdf',buffer:source?fs.readFileSync(source):pdf(text)});
  }
  for(const s of samples){sample=s;await page.getByRole('button',{name:'Clear conversation',exact:true}).click();await upload(s);await ask('Prepare this '+s.action+' from the document for review; post today.');assert.ok(await page.evaluate(()=>sahayChat.turns.at(-1).answer.draft),s.name+': '+await page.evaluate(()=>sahayChat.turns.at(-1).answer.text));await page.getByRole('heading',{name:'Review attachment entry',exact:true}).waitFor();
   const review=await page.evaluate(()=>sahayChat.turns.at(-1).answer.draft.review);assert.equal(review.source.total,Number(s.total)*100);assert.equal(review.entry.kind,s.action);assert.equal(await page.getByRole('button',{name:'Confirm Attachment Entry',exact:true}).isDisabled(),true);assert.ok(!calls.some(c=>c.name==='sahay_ai_action'));
  }
  sample=samples[0];await page.getByRole('button',{name:'Clear conversation',exact:true}).click();await upload(sample);mode='recover';phaseCalls=0;await ask('What information have you gathered from the uploaded PDF?');assert.equal(phaseCalls,3);await page.getByText('The uploaded sale invoice shows INR 150.00.',{exact:true}).waitFor();assert.equal(await page.locator('.chat-sale-card').count(),0);
  mode='fallback';phaseCalls=0;await ask('What information is in this PDF?');assert.equal(phaseCalls,2);assert.equal(await page.evaluate(()=>sahayChat.turns.at(-1).answer.document_fallback),true);assert.match(await page.locator('.chat-turn').last().innerText(),/text extracted/);assert.equal(await page.locator('[name=question]').inputValue(),'');
  assert.ok(!calls.some(c=>c.name==='sahay_ai_action'));console.log('PDF recovery browser passed: three PDFs to sale/purchase/expense reviews, human page references, irrelevant fields ignored, no auto-post, successful read-only Groq retry and honest repeated-failure fallback. Actual supplied PDFs: '+Boolean(process.env.SAHAY_SAMPLE_PDF_DIR));
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
