// Legacy caller compatibility: the released Ask Sahay UI has no mode controls.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT),{createServer}=require('../server'),{runAssistant}=require('../assistant-engine.cjs'),fixture=require('./attachment-fixture.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sahay-customer-')),server=createServer(path.join(dir,'test.sqlite'));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);const f=fixture(),s=f.snapshot,requests=[],cache=new Map(),errors=[];s.balances={cash:100000,bank:0,receivable:0,payable:0};let models=0,partySaved=false;
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());page.on('pageerror',e=>errors.push(e.message));
  const rpc=async(name,args)=>{
   if(name==='sahay_assistant_capabilities')return{version:9,can_write:true,historical_trade:true};if(name==='sahay_finance_snapshot')return s;if(name==='sahay_conversation_draft')return{found:true,status:'awaiting confirmation'};
   if(name==='sahay_ai_request'){
    if(args.p_action==='begin')return cache.has(args.p_request)?{cached:cache.get(args.p_request)}:{claim:'claim'};
    if(args.p_action==='finish'){const r={...args.p_result};if(r.proposal){const p=r.proposal;r.draft={request_id:args.p_request,version:1,review:p.kind==='create_party'?{...p}:{...p,party_name:'Hira Stores',account_name:'Cash',total:10000,paid_amount:10000,lines:p.lines.map(l=>({...l,name:'Cooking Oil',stock_units:10}))}};delete r.proposal;}cache.set(args.p_request,r);return r;}
    return{};
   }
   throw Error('Unexpected RPC '+name);
  };
  await page.route('**/api/ask-sahay',async route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,conversation:true,structured_trade:true}});
   const body=route.request().postDataJSON();requests.push(body);
   try{const result=await runAssistant(body,{rpc,env:{GROQ_API_KEY:'test'},fetchImpl:async(url,opts)=>{
    models++;const payload=JSON.parse(opts.body);if(partySaved){assert.equal(body.task.party_name,'Hira Stores');assert.equal(body.task.lines[0].units,2);assert.equal(body.task.lines[0].price_inr,'50');assert.ok(payload.messages[0].content.includes('original_owner_request'));}
    assert.equal(payload.tools[0].function.name,'patch_transaction');
    const u=(field,value,quote)=>({field,value,quote});const updates=[u('direction','sale','sale'),u('party_name','Hira Stores','Hira Stores'),u('item_name','Cooking Oil','Cooking Oil'),u('units','2','two units'),u('unit_price_inr','50','50 rupees each'),u('transaction_date',today,'today'),u('settlement','cash','Cash'),u('payment_date',today,'Cash today')];
    return new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{function:{name:'patch_transaction',arguments:JSON.stringify({updates})}}]}}]}));
   }});return route.fulfill({json:result});}catch(e){return route.fulfill({status:400,json:{error:e.message}});}
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/vyapar-workflows.html');await page.exposeFunction('saveTestParty',()=>{partySaved=true;s.parties.push({id:'hira',name:'Hira Stores',kind:'customer'});});
  await page.evaluate(snapshot=>{liveWorkspace={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Shop',role:'Owner'};liveAuth.activeEntity=liveWorkspace;window.actionCalls=[];liveAuth.client={auth:{async getSession(){return{data:{session:{access_token:'test.jwt'}}};}},async rpc(name,args){if(name==='sahay_ai_action'){actionCalls.push(args);await window.saveTestParty();return{data:{invoice_id:args.p_request,result:{kind:'create_party',record_id:'hira',route:'parties',label:'Open saved records',text:'Party created.'}}};}return{data:snapshot};}};location.hash='home';},s);
  await page.locator('#ask-sahay').click();await page.evaluate(()=>{sahayChat.mode='bookkeeping';renderSahayChat();});
  async function ask(q){const count=await page.evaluate(()=>sahayChat.turns.length);await page.locator('[name=question]').fill(q);await page.locator('#send-sahay').click();await page.waitForFunction(n=>sahayChat.turns.length===n+1||!!sahayChat.error,count);assert.equal(await page.evaluate(()=>sahayChat.error),'');}
  await ask('Book a sale of two units of Cooking Oil to Hira Stores at 50 rupees each, received in Cash today; check whether this is a new customer.');assert.equal(await page.getByRole('button',{name:'Confirm Sale',exact:true}).count(),0);
  await ask('Create new');await page.getByRole('heading',{name:'Review party',exact:true}).waitFor();assert.equal(models,1);assert.equal(await page.evaluate(()=>actionCalls.length),0);assert.equal(await page.evaluate(()=>sahayChat.resumeTask.party_name),'Hira Stores');
  await page.getByRole('button',{name:'Confirm Party',exact:true}).click();await page.getByRole('heading',{name:'Review sale invoice',exact:true}).waitFor();assert.equal(models,1);assert.equal(await page.evaluate(()=>actionCalls.length),1);assert.equal(requests.length,3);assert.equal(requests[2].task.lines[0].price_inr,'50');assert.ok(requests[2].bookkeeping_origin.includes('Book a sale'));assert.equal(s.parties.filter(p=>p.name==='Hira Stores').length,1);
  await ask('Have you booked the transaction?');await page.getByText('No. That draft is awaiting confirmation. The requested transaction has not been posted by this draft.',{exact:true}).waitFor();assert.equal(models,1);assert.equal(await page.evaluate(()=>actionCalls.length),1);assert.deepEqual(errors,[]);
  console.log('Customer continuation browser passed: known name/role, Create new to one reviewed party, approval resumes original sale automatically, all fields retained, no sale posted before separate approval, verified status without another model call.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
