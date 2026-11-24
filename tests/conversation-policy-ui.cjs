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
  let sample=samples[0],mode='review',phaseCalls=0,extractions=0,failLanguage=false;const calls=[],requests=[];
  const response=(name,args)=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));
  const bad=()=>new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Invalid JSON arguments',failed_generation:'private source details not logged'}}),{status:400});
  const rpc=async(name,args)=>{
   calls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:9,historical_trade:true,business_name:'Sahay Sample Retail Shop',can_write:true};if(name==='sahay_finance_snapshot')return snapshot;if(name==='sahay_attachment_status')return{posted:false};
   if(name==='sahay_conversation_request'){if(args.p_action==='begin')return{claim:'claim'};if(args.p_action==='finish'){const r={...args.p_result};if(r.proposal){const p=r.proposal,e=p.entry;if(!e){r.draft={request_id:args.p_request,version:1,review:{...p,party_name:'Heera Stores',total:12000,lines:p.lines.map(l=>({...l,name:'Cooking Oil 1 L'}))}};delete r.proposal;return r;}r.draft={request_id:args.p_request,version:1,review:{...p,entry:{...e,party_name:sample.party,category_name:'Rent',account_name:'Cash',total:Number(sample.total)*100,...(e.lines?{lines:e.lines.map(l=>({...l,name:'Cooking Oil 1 L'}))}:{})}}};delete r.proposal;}return r;}return{};}throw Error('No posting allowed in test: '+name);
  };
  await page.route('**/api/ask-sahay',async route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,conversation:true,structured_trade:true}});
   const body=route.request().postDataJSON();requests.push(body);let round=0;
   try{
    const fetchImpl=async(url,options)=>{
     const payload=JSON.parse(options.body);phaseCalls++;
     if(payload.tools[0].function.name==='render_reply')return response('render_reply',{answer:failLanguage?'यह अभी भी हिंदी है।':'Cash flow is money coming in and going out.'});
     if(/cashflow|Explain it in|English please/i.test(body.question))return response('respond',{kind:'concept',answer:/English please/i.test(body.question)?'Cash flow is money coming in and going out.':'नकदी प्रवाह पैसे का आना और जाना है।'});
     if(payload.tools[0].function.name==='patch_transaction')return response('patch_transaction',{updates:[
      {field:'direction',value:'purchase',quote:'purchase'},{field:'party_name',value:'Heera Stores',quote:'Heera Stores'},
      {field:'item_name',value:'Cooking Oil 1 L',quote:'Cooking Oil 1 L'},{field:'units',value:'2',quote:'2'},
      {field:'unit_price_inr',value:'60',quote:'60 each'},{field:'transaction_date',value:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),quote:'today'},
      {field:'settlement',value:'credit',quote:'credit'},{field:'due_date',value:'2099-11-30',quote:'2099-11-30'}]});
     if(/^(Is|What)/.test(body.question)){
      assert.ok(!payload.tools.some(t=>t.function.name==='prepare_bookkeeping'));
      if(round++===0)return response('read_attachment',{});
      return response('respond',{kind:'business',answer:'The invoice explicitly shows INR 0.00 tax.'});
     }
     if(payload.tools.some(t=>t.function.name==='prepare_bookkeeping'))return response('prepare_bookkeeping',{instruction:body.question,entry_type:/purchase/.test(body.question)?'purchase':/expense/.test(body.question)?'expense':'sale'});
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
  await upload(sample);await ask('book this expense');
  assert.equal(await page.locator('.chat-sale-card').count(),0);assert.ok(!/confirm Tax/.test(await page.locator('.chat-turn').last().innerText()));
  let current=await page.evaluate(()=>sahayChat.attachmentContext.document_state);assert.equal(current.facts.find(f=>f.field==='tax_inr').value,'0');
  await ask('sorry this is a sale');
  const indiaToday=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if(indiaToday>'2026-11-24'){
   await ask('original date');assert.match(await page.locator('.chat-turn').last().innerText(),/original date is not supported/);
   await ask('original date 2026-11-24');assert.match(await page.locator('.chat-turn').last().innerText(),/original date is not supported/);
   await ask('post with today date');
  }
  await page.getByRole('heading',{name:'Review attachment entry',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>sahayChat.turns.at(-1).answer.draft.review.entry.kind),'sale');
  const requestBefore=await page.evaluate(()=>sahayChat.activeDraft),sourceBefore=await page.evaluate(()=>sahayChat.attachmentContext.sha256);
  await ask('Is tax amount given in the pdf?');await page.getByText('The invoice explicitly shows INR 0.00 tax.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>sahayChat.activeDraft),requestBefore);assert.equal(await page.evaluate(()=>sahayChat.attachmentContext.sha256),sourceBefore);
  assert.equal(await page.evaluate(()=>sahayChat.attachmentContext.document_state.facts.find(f=>f.field==='tax_inr').value),'0');
  const before=extractions;await ask('book the sale');assert.equal(extractions,before);assert.equal(before,2);
  assert.equal(await page.evaluate(()=>sahayChat.turns.at(-1).answer.draft.review.entry.kind),'sale');
  assert.equal(await page.evaluate(()=>sahayChat.turns.at(-1).answer.draft.review.source.total),15000);assert.equal(await page.evaluate(()=>sahayChat.turns.at(-1).answer.draft.review.source.tax),0);
  // Resizing and switching chats must carry the same per-chat record.
  await page.getByRole('button',{name:'Enlarge Ask Sahay',exact:true}).click();const original=await page.evaluate(()=>sahayHistory.active);
  await page.getByRole('button',{name:'New chat',exact:true}).click();assert.equal(await page.evaluate(()=>sahayChat.documents.length),0);assert.equal(await page.evaluate(()=>sahayChat.attachmentContext),null);
  await page.locator('[data-sahay-history="'+original+'"]').click();assert.equal(await page.evaluate(()=>sahayChat.attachmentContext.sha256),sourceBefore);
  assert.equal(await page.evaluate(()=>sahayChat.attachmentContext.document_state.facts.find(f=>f.field==='tax_inr').value),'0');
  const originalDraft=await page.evaluate(()=>sahayChat.activeDraft);
  await ask('Cashflow kya hota hai?');await page.getByText('Cash flow is money coming in and going out.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>sahayChat.conversationContext.reply_language),'en');assert.equal(await page.evaluate(()=>sahayChat.activeDraft),originalDraft);
  await ask('Explain it in Hindi');assert.equal(await page.evaluate(()=>sahayChat.conversationContext.reply_language),'hi');
  await ask('English please');assert.equal(await page.evaluate(()=>sahayChat.conversationContext.reply_language),'en');
  failLanguage=true;await page.locator('[name=question]').fill('Explain cashflow again');await page.locator('#send-sahay').click();await page.waitForFunction(()=>!sahayChat.pending);assert.match(await page.locator('.chat-error').innerText(),/selected language/);assert.equal(await page.locator('[name=question]').inputValue(),'Explain cashflow again');const failed=requests.at(-1).request;
  failLanguage=false;await ask('Explain cashflow again');assert.equal(requests.at(-1).request,failed);assert.equal(await page.evaluate(()=>sahayChat.activeDraft),originalDraft);
  await ask('Book a credit purchase from Heera Stores for 2 Cooking Oil 1 L at 60 each today, due 2099-11-30');
  await page.getByRole('heading',{name:'Review purchase bill',exact:true}).waitFor();assert.equal(await page.evaluate(()=>sahayChat.attachmentContext),null);assert.equal(await page.evaluate(()=>sahayChat.turns.at(-1).answer.draft.review.due_date),'2099-11-30');
  assert.ok(!calls.some(c=>c.name==='sahay_ai_action'));
  console.log('Conversation policy browser passed: shared PDF draft, Hinglish input with English output, guarded Hindi rewrite, explicit language switch/back, failed-rewrite retry preserves draft/request, unrelated typed purchase leaves source and accepts date-only due evidence, no posting.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
