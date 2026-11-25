const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT),{createServer}=require('../server');
const {pdf}=require('./attachment-fixtures.cjs'),{runConversation}=require('../conversation-engine.cjs');
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sahay-pdf-recovery-')),server=createServer(path.join(temp,'db.sqlite'));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>console.log('PAGE ERROR',e.message));page.setDefaultTimeout(18000);
  const snapshot={parties:[{id:'customer',name:'Hira Stores',kind:'customer'},{id:'supplier',name:'Heera Stores',kind:'supplier'}],items:[{id:'oil',name:'Cooking Oil 1 L',units:20,value_paise:120000}],money_accounts:[{id:'cash',name:'Cash',kind:'cash',balance:100000}],expense_categories:[{id:'rent',name:'Rent'}],postings:[],bundles:[]};
  snapshot.parties=snapshot.parties.filter(p=>p.kind!=='supplier');snapshot.balances={cash:100000,bank:0,receivable:0,payable:0,inventory:120000};
  const samples=[
   {name:'Sample Sale Invoice.pdf',action:'sale',party:'Hira Stores',units:2,rate:'75',total:'150',due:'2026-11-30',ref:'TEST-SAL-2411-01',quote:'Credit - unpaid'},
   {name:'Sample Purchase Bill.pdf',action:'purchase',party:'Heera Stores',units:5,rate:'60',total:'300',due:'2026-12-01',ref:'TEST-PUR-2411-02',quote:'Credit - unpaid'},
   {name:'Sample Expense Receipt.pdf',action:'expense',total:'250',ref:'TEST-EXP-2411-03',quote:'Paid in full - Cash'}
  ];
  let sample=samples[0],mode='review',phaseCalls=0,extractions=0;const calls=[],requests=[];
  const response=(name,args)=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));
  const bad=()=>new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Invalid JSON arguments',failed_generation:'private source details not logged'}}),{status:400});
  const rpc=async(name,args)=>{
   calls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:9,historical_trade:true,business_name:'Sahay Sample Retail Shop',can_write:true};if(name==='sahay_finance_snapshot')return snapshot;if(name==='sahay_attachment_status')return{posted:false};
   if(name==='sahay_conversation_request'){if(args.p_action==='begin')return{claim:'claim'};if(args.p_action==='finish'){const r={...args.p_result};if(r.proposal){const p=r.proposal,e=p.entry;if(p.kind==='create_party'){r.draft={request_id:args.p_request,version:1,review:{...p}};delete r.proposal;return r;}r.draft={request_id:args.p_request,version:1,review:{...p,entry:{...e,party_name:sample.party,category_name:'Rent',account_name:'Cash',total:Number(sample.total)*100,...(e.lines?{lines:e.lines.map(l=>({...l,name:'Cooking Oil 1 L'}))}:{})}}};delete r.proposal;}return r;}return{};}throw Error('No posting allowed in test: '+name);
  };
  await page.route('**/api/ask-sahay',async route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,conversation:true,structured_trade:true}});
   const body=route.request().postDataJSON();requests.push(body);let round=0;
   try{
    const fetchImpl=async(url,options)=>{
     const payload=JSON.parse(options.body);phaseCalls++;
     if(/^(Is|What)/.test(body.question)){
      assert.ok(!payload.tools.some(t=>t.function.name==='prepare_bookkeeping'));
      if(round++===0)return response('read_attachment',{});
      return response('respond',{kind:'business',answer:'The invoice explicitly shows INR 0.00 tax.'});
     }
     if(payload.tools.some(t=>t.function.name==='prepare_bookkeeping'))return response('prepare_bookkeeping',{instruction:body.question,entry_type:/expense/.test(body.question)?'expense':/purchase/.test(body.question)?'purchase':'sale'});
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
  await page.exposeFunction('saveTestSupplier',()=>{snapshot.parties.push({id:'new-supplier',name:'Heera Stores',kind:'supplier'});});
  await page.goto('http://127.0.0.1:'+server.address().port+'/vyapar-workflows.html');
  await page.evaluate(s=>{liveWorkspace={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Sample business',role:'Owner'};liveAuth.activeEntity=liveWorkspace;liveAuth.client={auth:{async getSession(){return{data:{session:{access_token:'test.jwt'}}};}},async rpc(name,args){if(name==='sahay_ai_action'){if(args.p_action!=='confirm')throw Error('Unexpected action');window.masterActions=(window.masterActions||0)+1;await window.saveTestSupplier();return{data:{invoice_id:'new-supplier',result:{kind:'create_party',record_id:'new-supplier',route:'parties',label:'Open supplier',text:'Supplier saved.'}}};}return{data:s};}};},snapshot);
  await page.evaluate(()=>setSahayChatContext('home'));
  await page.locator('#ask-sahay').click();
  async function ask(q){const n=await page.evaluate(()=>sahayChat.turns.length);await page.locator('[name=question]').fill(q);await page.locator('#send-sahay').click();await page.waitForFunction(n=>!sahayChat.pending&&(sahayChat.turns.length>n||!!sahayChat.error),n);assert.equal(await page.evaluate(()=>sahayChat.error),'');}
  async function upload(s){
   const source=process.env.SAHAY_SAMPLE_PDF_DIR&&path.join(process.env.SAHAY_SAMPLE_PDF_DIR,s.name);
   const text=['Document '+s.ref,'Date 2026-11-24','Currency: INR','Tax (0% - test data) 0.00',s.party||'Expense category: Rent','Cooking Oil 1 L '+(s.units||1)+' bottle '+(s.rate||s.total)+'.00 '+s.total+'.00','TOTAL INR '+s.total+'.00',s.quote,s.due||'Fully paid in cash'].join(' | ');
   await page.locator('#sahay-files').setInputFiles({name:s.name,mimeType:'application/pdf',buffer:source?fs.readFileSync(source):pdf(text)});
  }
  sample=samples[1];await upload(sample);await ask('Book this purchase');
  await page.getByRole('heading',{name:'Review extracted invoice',exact:true}).waitFor();
  const choice=page.locator('[data-invoice-today]');if(await choice.count())await choice.check();
  await page.getByRole('button',{name:'Confirm Purchase Bill',exact:true}).click();
  await page.getByRole('button',{name:'Prepare Supplier',exact:true}).waitFor();
  const providerCalls=phaseCalls;
  await page.getByRole('button',{name:'Prepare Supplier',exact:true}).click();
  await page.getByRole('heading',{name:'Review party',exact:true}).waitFor();
  assert.equal(phaseCalls,providerCalls);
  await page.getByRole('button',{name:'Confirm Party',exact:true}).click();
  await page.getByRole('heading',{name:'Review attachment entry',exact:true}).waitFor().catch(async e=>{console.log(await page.locator('#sahay-chat').innerText());console.log(JSON.stringify(requests.map(r=>({q:r.question,state:r.attachment_context?.document_state?.pending_master}))));throw e;});
  assert.equal(phaseCalls,providerCalls);
  assert.equal(await page.evaluate(()=>window.masterActions),1);
  assert.equal(await page.evaluate(()=>sahayChat.turns.at(-1).answer.draft.review.source.total),30000);
  assert.equal(await page.getByRole('button',{name:'Confirm & Post Purchase Bill',exact:true}).isDisabled(),true);
  console.log('Source supplier browser passed: actual purchase PDF, missing supplier choice, Prepare Supplier, separate master approval, same-source auto-resume without more Groq calls, purchase still needs independent approval.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
