// Legacy caller compatibility: the released Ask Sahay UI has no mode controls.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT),{createServer}=require('../server');
const {word}=require('./attachment-fixtures.cjs'),fixture=require('./attachment-fixture.cjs');
const {runConversation}=require('../conversation-engine.cjs'),{runAssistant}=require('../assistant-engine.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sahay-modes-')),server=createServer(path.join(dir,'test.sqlite'));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),f=fixture(today),requests=[],cache=new Map(),modelCalls=[],errors=[];
  f.snapshot.balances={cash:100000,bank:0,receivable:0,payable:0};page.on('pageerror',e=>errors.push(e.message));
  const reply=(name,args)=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'test-call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));
  const rpc=async(name,args)=>{
   if(name==='sahay_assistant_capabilities')return{version:8,can_write:true};
   if(name==='sahay_finance_snapshot')return f.snapshot;
   if(name==='sahay_attachment_status')return{posted:false};
   if(['sahay_conversation_request','sahay_ai_request'].includes(name)){
    if(args.p_action==='begin')return cache.has(args.p_request)?{cached:cache.get(args.p_request)}:{claim:'claim'};
    if(args.p_action==='finish'){
     const r={...args.p_result};
     if(r.proposal){const p=r.proposal,e=p.entry;r.draft={request_id:args.p_request,version:1,review:e?{...p,entry:{...e,party_name:'Heera Stores',total:12000,lines:e.lines.map(l=>({...l,name:'Cooking Oil'}))}}:{...p,party_name:'Meera Stores',total:10000,account_name:'Cash',lines:p.lines.map(l=>({...l,name:'Cooking Oil',stock_units:10}))}};delete r.proposal;}
     if(r.supersedes){r.superseded_request=r.supersedes;delete r.supersedes;}
     cache.set(args.p_request,r);return r;
    }
    return{};
   }
   throw Error('Unexpected RPC '+name);
  };
  await page.route('**/api/ask-sahay',async route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,conversation:true}});
   const body=route.request().postDataJSON();requests.push(body);let step=0;
   try{
    const fetchImpl=async(url,opts)=>{
     const payload=JSON.parse(opts.body);modelCalls.push({mode:body.mode,payload});
     if(body.mode==='ask'){
      assert.ok(!payload.tools.some(t=>['prepare_bookkeeping','continue_attachment'].includes(t.function.name)));
      if(body.documents_context?.length){
       if(step++===0)return reply('read_attachment',{document_id:body.documents_context[0].sha256});
       const revised=body.documents_context[0].sections.some(s=>s.text.includes('240.00'));
       return reply('respond',{kind:'business',answer:revised?'The revised document total is INR 240.00.':'The document total is INR 120.00 for two units of Cooking Oil.'});
      }
      return reply('respond',{kind:'concept',answer:'Photosynthesis uses sunlight to help plants make food.'});
     }
     assert.equal(body.conversation_version,undefined);
     if(body.attachment)return reply('prepare_attachment_entry',f.args);
     return reply('bookkeeping_assistant',{action:'sale',party_name:'Meera Stores',payment_terms:'cash',account_name:'Cash',posting_date:today,lines:[{item_name:'Cooking Oil',units:2,price_inr:'50'}]});
    };
    const answer=await (body.mode==='ask'?runConversation:runAssistant)(body,{rpc,fetchImpl,env:{GROQ_API_KEY:'test'}});
    return route.fulfill({json:answer});
   }catch(e){return route.fulfill({status:400,json:{error:e.message}});}
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/vyapar-workflows.html');
  await page.evaluate(snapshot=>{
   liveWorkspace={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Test shop',role:'Owner'};liveAuth.activeEntity=liveWorkspace;window.actionCalls=[];
   liveAuth.client={auth:{async getSession(){return{data:{session:{access_token:'test.jwt'}}};}},async rpc(name,args){if(name==='sahay_ai_action'){actionCalls.push(args);return{data:{invoice_id:args.p_request,result:{record_id:args.p_request,route:'invoice/view/'+args.p_request,label:'Open saved invoice',kind:'sale',text:'Test sale saved.'}}};}return{data:snapshot};}};
   location.hash='home';
  },f.snapshot);
  await page.locator('#ask-sahay').click();
  assert.equal(await page.locator('[role=tablist]').count(),0);await page.evaluate(()=>{sahayChat.mode='ask';renderSahayChat();});
  assert.equal(await page.getByText('What I can do',{exact:true}).count(),0);
  async function ask(q){const count=await page.evaluate(()=>sahayChat.turns.length);await page.locator('[name=question]').fill(q);await page.locator('#send-sahay').click();await page.waitForFunction(n=>sahayChat.turns.length===n+1||!!sahayChat.error,count);assert.equal(await page.evaluate(()=>sahayChat.error),'');}
  await ask('What is photosynthesis?');await page.getByText('Photosynthesis uses sunlight to help plants make food.',{exact:true}).waitFor();
  await page.locator('#sahay-files').setInputFiles({name:'supplier.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:word(f.attachment.sections[0].text)});
  await ask('Explain this document');assert.equal(await page.evaluate(()=>sahayChat.documents.length),1);assert.equal(requests.at(-1).mode,'ask');assert.equal(await page.getByRole('heading',{name:'Review attachment entry',exact:true}).count(),0);
  await ask('And what quantity does it show?');assert.ok(requests.at(-1).history.some(m=>m.content.includes('Explain this document')));assert.ok(requests.at(-1).documents_context.length);
  const beforeModeSwitch=requests.length;await page.locator('[name=question]').fill(f.question);await page.evaluate(()=>{sahayChat.mode='bookkeeping';renderSahayChat();});assert.equal(requests.length,beforeModeSwitch);assert.equal(await page.locator('[name=question]').inputValue(),f.question);assert.equal(await page.evaluate(()=>sahayChat.documents.length),1);
  await page.locator('#send-sahay').click();await page.getByRole('heading',{name:'Review attachment entry',exact:true}).waitFor();assert.ok(requests.at(-1).attachment);assert.equal(requests.at(-1).conversation_version,undefined);assert.equal(await page.evaluate(()=>actionCalls.length),0);
  await page.evaluate(()=>{sahayChat.mode='ask';renderSahayChat();});assert.equal(await page.getByRole('button',{name:'Confirm Attachment Entry',exact:true}).isDisabled(),true);await page.locator('#sahay-files').setInputFiles({name:'supplier.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:word(f.attachment.sections[0].text.replaceAll('120.00','240.00'))});
  await ask('What is the revised total?');assert.equal(await page.evaluate(()=>sahayChat.documents.length),1);assert.ok(requests.at(-1).documents_context[0].sections.some(s=>s.text.includes('240.00')));assert.ok(!requests.at(-1).documents_context[0].sections.some(s=>s.text.includes('120.00')));await page.getByText('The revised document total is INR 240.00.',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Confirm Attachment Entry',exact:true}).count(),0);assert.ok(await page.evaluate(()=>sahayChat.turns.some(t=>t.sourceReplaced)));
  // A normal typed entry can explicitly exclude the retained document.
  await page.evaluate(()=>{sahayChat.mode='bookkeeping';renderSahayChat();});await page.locator('#sahay-use-documents').uncheck();const callsBefore=modelCalls.length;
  await ask('Book two bottles of Cooking Oil to Meera Stores at fifty rupees each, paid in Cash today.');assert.equal(modelCalls.length,callsBefore+1);assert.equal(requests.at(-1).attachment,undefined);await page.getByRole('heading',{name:'Review fully paid sale',exact:true}).waitFor();assert.equal(await page.evaluate(()=>actionCalls.length),0);
  await page.getByRole('button',{name:'Confirm Sale',exact:true}).click();await page.waitForFunction(()=>actionCalls.length===1);assert.equal(await page.evaluate(()=>actionCalls[0].p_action),'confirm');
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  console.log('Dual-mode browser passed: general questions, document followups, retained draft/file on mode switch, direct single-call bookkeeping, revised-source replacement and invalidated older review, explicit confirmation and mobile layout.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
