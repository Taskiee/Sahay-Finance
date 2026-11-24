// Released one-window UI with real local extraction and scripted provider responses.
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
   if(name==='sahay_assistant_capabilities')return{version:9,historical_trade:true,can_write:true};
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
     assert.equal(body.mode,'unified');assert.equal(body.conversation_version,1);
     const names=payload.tools.map(t=>t.function.name);
     if(names.includes('patch_transaction'))return reply('patch_transaction',{updates:[
      {field:'direction',value:'sale',quote:'sale'}, {field:'party_name',value:'Meera Stores',quote:'Meera Stores'},
      {field:'item_name',value:'Cooking Oil',quote:'Cooking Oil'},{field:'units',value:'2',quote:'2'},
      {field:'unit_price_inr',value:'50',quote:'50 each'},{field:'settlement',value:'cash',quote:'Cash'},
      {field:'transaction_date',value:today,quote:'today'},{field:'payment_date',value:today,quote:'today'}]});
     if(names.includes('prepare_attachment_entry'))return reply('prepare_attachment_entry',f.args);
     if(/^(Explain|What)/.test(body.question)){
      assert.ok(!names.includes('prepare_bookkeeping'));
      if(body.documents_context?.length){if(step++===0)return reply('read_attachment',{document_id:body.documents_context[0].sha256});return reply('respond',{kind:'business',answer:'The document total is INR 120.00 for two units of Cooking Oil.'});}
      return reply('respond',{kind:'concept',answer:'Cash flow is money moving into and out of a business.'});
     }
     if(body.documents_context?.length&&/file/.test(body.question))return reply('prepare_bookkeeping',{instruction:body.question,document_id:body.documents_context[0].sha256,entry_type:'purchase'});
     return reply('prepare_bookkeeping',{instruction:body.question});
    };
    const answer=await runConversation(body,{rpc,fetchImpl,env:{GROQ_API_KEY:'test'}});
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
  assert.equal(await page.locator('[role=tablist]').count(),0);assert.equal(await page.evaluate(()=>sahayChat.mode),'unified');
  assert.equal(await page.getByText('AI Bookkeeping',{exact:true}).count(),0);
  async function ask(q){const count=await page.evaluate(()=>sahayChat.turns.length);await page.locator('[name=question]').fill(q);await page.locator('#send-sahay').click();await page.waitForFunction(n=>sahayChat.turns.length===n+1||!!sahayChat.error,count);assert.equal(await page.evaluate(()=>sahayChat.error),'');}
  await page.locator('[name=question]').fill('Draft before resizing');
  await page.getByRole('button',{name:'Enlarge Ask Sahay',exact:true}).click();
  assert.equal(await page.locator('#workspace').isVisible(),false);assert.equal(await page.locator('#sahay-history').isVisible(),true);
  assert.equal(await page.locator('[name=question]').inputValue(),'Draft before resizing');
  assert.equal(await page.locator('[role=tablist]').count(),0);
  await page.getByRole('button',{name:'Restore default view',exact:true}).click();
  assert.equal(await page.locator('#workspace').isVisible(),true);assert.equal(await page.locator('[name=question]').inputValue(),'Draft before resizing');
  await page.locator('[name=question]').fill('');
  await ask('Explain cash flow');await page.getByText('Cash flow is money moving into and out of a business.',{exact:true}).waitFor();
  await ask('Book a sale to Meera Stores of 2 Cooking Oil at 50 each, paid Cash today.');
  await page.getByRole('heading',{name:'Review sale invoice',exact:true}).waitFor();assert.equal(await page.evaluate(()=>actionCalls.length),0);
  await page.locator('[name=question]').fill('Continue the original draft');
  await page.locator('#sahay-files').setInputFiles({name:'queued.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:word('Queued file')});
  const original=await page.evaluate(()=>({id:sahayHistory.active,trade:JSON.stringify(sahayChat.tradeState),draft:sahayChat.activeDraft}));
  await page.getByRole('button',{name:'Enlarge Ask Sahay',exact:true}).click();
  await page.getByRole('button',{name:'New chat',exact:true}).click();
  assert.equal(await page.evaluate(()=>sahayChat.turns.length),0);assert.equal(await page.evaluate(()=>sahayChat.tradeState),null);assert.equal(await page.locator('[name=question]').inputValue(),'');
  await ask('Explain a second concept');
  const second=await page.evaluate(()=>sahayHistory.active);
  // Seed a prior date to verify deterministic grouping, newest first.
  await page.evaluate(id=>{sahayHistory.items.find(i=>i.id===id).createdAt='2026-11-23T12:00:00Z';renderSahayChat();},original.id);
  await page.locator('[data-sahay-history="'+original.id+'"]').click();
  assert.equal(await page.locator('[name=question]').inputValue(),'Continue the original draft');assert.equal(await page.evaluate(()=>sahayChat.files.length),1);
  assert.equal(await page.evaluate(()=>JSON.stringify(sahayChat.tradeState)),original.trade);assert.equal(await page.evaluate(()=>sahayChat.activeDraft),original.draft);
  assert.equal(await page.locator('[data-sahay-history="'+original.id+'"]').getAttribute('aria-current'),'true');
  assert.equal(await page.locator('.chat-history-group h3').last().innerText(),'23 November 2026');
  await page.getByRole('button',{name:'Remove queued.docx',exact:true}).click();
  await page.locator('[name=question]').fill('');
  await page.evaluate(()=>{sahayChat.pending=true;renderSahayChat();});assert.equal(await page.locator('#new-sahay-chat').isDisabled(),true);assert.equal(await page.locator('[data-sahay-history]').first().isDisabled(),true);await page.evaluate(()=>{sahayChat.pending=false;renderSahayChat();});
  await page.getByRole('button',{name:'Restore default view',exact:true}).click();
  await ask('What does cash flow mean?');assert.ok(await page.evaluate(()=>sahayChat.tradeState));
  await page.getByRole('button',{name:'Confirm Sale',exact:true}).click();await page.waitForFunction(()=>actionCalls.length===1);
  await page.getByRole('button',{name:'Clear conversation',exact:true}).click();
  await page.locator('#sahay-files').setInputFiles({name:'supplier.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:word(f.attachment.sections[0].text)});
  const before=requests.length;await page.locator('[name=question]').fill(f.question);await page.locator('[name=question]').press('Enter');assert.equal(requests.length,before);assert.equal(await page.evaluate(()=>sahayChat.files.length),1);
  await page.locator('#send-sahay').click();await page.getByRole('heading',{name:'Review attachment entry',exact:true}).waitFor();
  assert.ok(requests.at(-1).documents_context[0].sections.some(s=>s.text.includes('Cooking Oil')));assert.equal(await page.evaluate(()=>actionCalls.length),1);
  assert.equal(await page.getByRole('button',{name:'Confirm Attachment Entry',exact:true}).isDisabled(),true);
  await ask('Explain this file');await page.getByText('The document total is INR 120.00 for two units of Cooking Oil.',{exact:true}).waitFor();assert.ok(await page.evaluate(()=>sahayChat.attachmentContext));
  await page.locator('[data-attachment-check]').check();await page.getByRole('button',{name:'Confirm Attachment Entry',exact:true}).click();await page.waitForFunction(()=>actionCalls.length===2);
  assert.equal(await page.evaluate(()=>actionCalls.at(-1).p_action),'confirm_attachment');
  assert.ok(requests.every(r=>r.mode==='unified'));assert.ok(requests.every(r=>r.client_chat_id));assert.ok(new Set(requests.map(r=>r.client_chat_id)).size>=3);assert.ok([...cache.values()].every(r=>!r.attachment_context));
  await page.getByRole('button',{name:'Enlarge Ask Sahay',exact:true}).click();
  await page.screenshot({path:process.env.TEMP+'/sahay-expanded.png',fullPage:true});
  await page.getByRole('button',{name:'Close Ask Sahay',exact:true}).click();assert.equal(await page.locator('#workspace').isVisible(),true);assert.equal(await page.locator('#sahay-history').isVisible(),false);
  await page.locator('#ask-sahay').click();assert.equal(await page.locator('#sahay-history').isVisible(),true);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  await page.evaluate(()=>{liveWorkspace={id:'new-business'};setSahayChatContext('home');});assert.equal(await page.evaluate(()=>sahayHistory.items.length),0);
  console.log('Expanded history browser passed: resize preservation, per-chat drafts/files/trades, dates, selection, busy guard, close/reopen, business isolation, mobile; unified flow: no mode controls, conversation, typed sale, conceptual interruption, actual DOCX extraction, source review, document explanation, explicit confirmation and mobile layout.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});

