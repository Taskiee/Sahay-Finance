// Legacy caller compatibility: the released Ask Sahay UI has no mode controls.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT),{createServer}=require('../server'),{runAssistant}=require('../assistant-engine.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sahay-structured-')),server=createServer(path.join(dir,'test.sqlite'));await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);const requests=[],errors=[],cache=new Map();let models=0;
  const s={balances:{cash:100000,bank:0,receivable:0,payable:0},postings:[],bundles:[],parties:[{id:'hira',name:'Hira Stores',kind:'customer'}],items:[{id:'oil',name:'Cooking Oil 1 L',units:10,value_paise:60000}],money_accounts:[{id:'cash',name:'Cash',kind:'cash',balance:100000}],expense_categories:[]};page.on('pageerror',e=>errors.push(e.message));
  const u=(field,value,quote)=>({field,value,quote});
  await page.route('**/api/ask-sahay',async route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,conversation:true,structured_trade:true}});
   const body=route.request().postDataJSON();requests.push(body);assert.equal(body.trade_protocol,1);
   const rpc=async(name,args)=>{
    if(name==='sahay_assistant_capabilities')return{version:9,can_write:true,historical_trade:true};if(name==='sahay_finance_snapshot')return s;
    if(name==='sahay_ai_request'){
     if(args.p_action==='begin')return cache.has(args.p_request)?{cached:cache.get(args.p_request)}:{claim:'claim'};
     if(args.p_action==='finish'){const r={...args.p_result};if(r.proposal){const p=r.proposal;r.draft={request_id:args.p_request,version:1,review:{...p,party_name:'Hira Stores',account_name:'Cash',total:10000,paid_amount:10000,lines:p.lines.map(l=>({...l,name:'Cooking Oil 1 L'}))}};delete r.proposal;}if(r.supersedes){r.superseded_request=r.supersedes;delete r.supersedes;}cache.set(args.p_request,r);return r;}return{};
    }
    throw Error('Unexpected RPC '+name);
   };
   try{const answer=await runAssistant(body,{rpc,env:{GROQ_API_KEY:'test'},fetchImpl:async(url,opts)=>{
    models++;const payload=JSON.parse(opts.body);assert.equal(payload.tools[0].function.name,'patch_transaction');
    let updates=[];
    if(body.question.startsWith('So book'))updates=[u('direction','sale','book a sale'),u('party_name','Hira stores','Hira stores'),u('item_name','oil item','oil item'),u('units','2','two units'),u('amount_inr','100','rupees 100'),u('settlement','credit',body.question),u('due_date','2026-11-22','22nd 11:00 2026')];
    if(body.question==='yes!')updates=[u('amount_basis','total','yes!')];
    if(body.question==='100 total')updates=[u('amount_basis','total','total')];
    if(body.question.startsWith('sale occurred'))updates=[u('due_date','2026-11-22','22-11-2026')];
    if(body.question.startsWith('date of payment'))updates=[u('due_date','2026-11-22','22-11-2026')];
    return new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{function:{name:'patch_transaction',arguments:JSON.stringify({updates})}}]}}]}));
   }});return route.fulfill({json:answer});}catch(e){return route.fulfill({status:400,json:{error:e.message}});}
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/vyapar-workflows.html');await page.evaluate(snapshot=>{liveWorkspace={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Shop',role:'Owner'};liveAuth.activeEntity=liveWorkspace;window.actionCalls=[];liveAuth.client={auth:{async getSession(){return{data:{session:{access_token:'test.jwt'}}};}},async rpc(name,args){if(name==='sahay_ai_action'){actionCalls.push(args);return{data:{invoice_id:args.p_request,result:{kind:'sale',record_id:args.p_request,route:'invoice/view/'+args.p_request,label:'Open saved invoice',text:'Reviewed dated sale saved.'}}};}return{data:snapshot};}};location.hash='home';},s);
  await page.locator('#ask-sahay').click();await page.evaluate(()=>{sahayChat.mode='bookkeeping';renderSahayChat();});
  async function ask(q){const count=await page.evaluate(()=>sahayChat.turns.length);await page.locator('[name=question]').fill(q);await page.locator('#send-sahay').click();await page.waitForFunction(n=>sahayChat.turns.length===n+1||!!sahayChat.error,count);assert.equal(await page.evaluate(()=>sahayChat.error),'');}
  const original='So book a sale of two units of oil item at rupees 100 rupees which happened a day earlier on 22nd 11:00 2026 for the price of rupees 100 which I have already told you right and this sale has been made to Hira stores This is maybe the new customer so check';
  await ask(original);assert.equal(await page.evaluate(()=>sahayChat.tradeState.pending.field),'amount_basis');
  await ask('yes!');assert.equal(await page.evaluate(()=>sahayChat.tradeState.pending.field),'amount_basis');
  await ask('100 total');assert.equal(await page.evaluate(()=>sahayChat.tradeState.pending.field),'transaction_date');
  await ask('sale occurred on 22-11-2026');assert.equal(await page.evaluate(()=>sahayChat.tradeState.pending.field),'settlement');
  await ask(original+' for which we received cash');assert.equal(await page.evaluate(()=>sahayChat.tradeState.pending.field),'payment_date');assert.equal(await page.evaluate(()=>sahayChat.tradeState.due_date),undefined);
  await ask('date of payment was 22-11-2026');await page.getByRole('heading',{name:'Review sale invoice',exact:true}).waitFor();assert.equal(await page.evaluate(()=>sahayChat.tradeState.transaction_date),'2026-11-22');assert.equal(await page.evaluate(()=>actionCalls.length),0);
  const card=page.locator('.chat-sale-card').last();await card.getByText('Transaction date · 2026-11-22',{exact:true}).waitFor();await card.getByText('Payment date · 2026-11-22',{exact:true}).waitFor();assert.equal(await card.getByText(/Due date/).count(),0);await card.getByText('Total · ₹100.00',{exact:true}).waitFor();
  await page.evaluate(()=>{sahayChat.mode='ask';renderSahayChat();});assert.equal(await page.getByRole('button',{name:'Confirm Sale',exact:true}).isDisabled(),true);await page.evaluate(()=>{sahayChat.mode='bookkeeping';renderSahayChat();});await page.getByRole('button',{name:'Confirm Sale',exact:true}).click();await page.waitForFunction(()=>actionCalls.length===1);assert.equal(await page.evaluate(()=>actionCalls[0].p_action),'confirm');await page.waitForFunction(()=>sahayChat.tradeState===null);assert.equal(models,2);assert.deepEqual(errors,[]);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log('Structured browser passed: exact reported dialogue, stale credit/due-date extraction rejected, one question at a time, total/unit clarification, distinct historical dates, dated invoice review and separate approval, mode isolation and mobile.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
