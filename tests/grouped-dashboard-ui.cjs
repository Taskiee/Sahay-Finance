const assert=require('node:assert/strict');const path=require('node:path');const {pathToFileURL}=require('node:url');const {chromium}=require(process.env.SAHAY_PLAYWRIGHT);
(async()=>{const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});try{
 const page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve(__dirname,'../vyapar-workflows.html')).href);
 await page.evaluate(()=>{
  const today=businessDate(),date=n=>addBusinessDays(today,n);
  const snapshot={document_date_editing:true,parties:[{id:'c',name:'Meera',kind:'customer'},{id:'s',name:'Supplier',kind:'supplier'}],items:[{id:'i',name:'Oil',units:7,value_paise:7000}],
   postings:[{id:'a',kind:'sale',party_id:'c',item_id:'i',units:2,amount:6000,cost:2000,created_at:new Date().toISOString()},{id:'b',kind:'sale',party_id:'c',item_id:'i',units:3,amount:10000,cost:3000,created_at:new Date().toISOString()},{id:'paid',kind:'receipt',source_id:'a',amount:2000},{id:'bill',kind:'purchase',party_id:'s',item_id:'i',amount:8000,units:8,created_at:new Date().toISOString()}],
   bundles:[{id:'bundle-c',kind:'sale',party_id:'c'}],bundle_lines:[{posting_id:'a',bundle_id:'bundle-c'},{posting_id:'b',bundle_id:'bundle-c'}],balances:{cash:100000},item_rules:[],cash_plans:[],
   payment_dates:[{posting_id:'a',due_date:date(-1),expected_date:date(1)},{posting_id:'b',due_date:date(2),expected_date:date(3)},{posting_id:'bill',due_date:date(-1)}]};
  window.groupSnapshot=snapshot;window.dateCalls=[];window.reads=0;
  liveWorkspace={id:'entity',name:'Shop',role:'Owner'};liveAuth.activeEntity=liveWorkspace;
  liveAuth.client={async rpc(name,args){if(name==='sahay_dashboard_snapshot'){window.reads++;if(window.failRead)return{error:{message:'Unavailable'}};return{data:structuredClone(snapshot)};}
   window.dateCalls.push({name,...args});if(window.failDate)return{error:{message:'Date save failed'}};
   if(name==='sahay_save_document_dates'){for(const d of snapshot.payment_dates.filter(d=>['a','b'].includes(d.posting_id))){d.expected_date=args.p_expected;d.note=args.p_note;}}
   return{data:null};}};location.hash='collections-payments';
 });
 await page.getByRole('link',{name:'bundle-c',exact:true}).waitFor();assert.equal(await page.locator('#live-dues tbody tr').count(),1);
 assert.match(await page.locator('#live-dues').innerText(),/140.00/);assert.match(await page.locator('#live-dues').innerText(),/Multiple dates/);
 await page.locator('[name=dues-filter]').selectOption('Overdue');assert.equal(await page.locator('#live-dues tbody tr').count(),1);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export CSV',exact:true}).click();assert.equal((await download).suggestedFilename(),'sahay-collect-dues.csv');
 await page.getByRole('link',{name:'Edit dates',exact:true}).click();await page.locator('[name=expected]').waitFor();assert.equal(await page.locator('[name=due]').count(),0);
 const expected=await page.evaluate(()=>addBusinessDays(businessDate(),5));await page.locator('[name=expected]').fill(expected);await page.locator('[name=note]').fill('Promised collection');
 await page.evaluate(()=>window.failDate=true);await page.getByRole('button',{name:'Save dates',exact:true}).click();await page.getByRole('alert').filter({hasText:'Date save failed'}).waitFor();assert.equal(await page.locator('[name=expected]').inputValue(),expected);
 await page.evaluate(()=>window.failDate=false);await page.getByRole('button',{name:'Save dates',exact:true}).click();await page.waitForURL(/#collections-payments$/);
 const calls=await page.evaluate(()=>window.dateCalls);assert.equal(calls.length,2);assert.equal(calls[1].name,'sahay_save_document_dates');assert.equal(calls[1].p_document,'bundle-c');assert.equal(calls[1].p_missing_due,null);
 await page.evaluate(()=>location.hash='scenario-analysis');await page.getByRole('heading',{name:'Cash Flow Forecast',exact:true}).waitFor();assert.equal(await page.evaluate(()=>liveDashboardData.base.receipts),14000);
 assert.equal(await page.evaluate(()=>liveDashboardData.base.events.filter(e=>e.route==='invoice/view/bundle-c').length),1);
 await page.getByRole('link',{name:'Meera · bundle-c',exact:true}).waitFor();
 await page.getByRole('button',{name:'Ask Sahay',exact:true}).click();await page.locator('[name=question]').fill('Which customers are overdue?');
 await page.evaluate(()=>window.failRead=true);await page.locator('#send-sahay').click();await page.locator('.chat-error').filter({hasText:'Could not send'}).waitFor();assert.equal(await page.locator('[name=question]').inputValue(),'Which customers are overdue?');
 await page.evaluate(()=>window.failRead=false);await page.locator('#send-sahay').click();await page.locator('.chat-turn').waitFor();assert.match(await page.locator('.chat-turn').innerText(),/40.00/);assert.match(await page.locator('.chat-turn').innerText(),/bundle-c/);
 await page.getByRole('button',{name:'Close Ask Sahay'}).click();
 await page.evaluate(()=>{liveWorkspace.role='Accountant';location.hash='collections-payments/dates/bundle-c';});await page.locator('[name=expected]').waitFor();assert.equal(await page.getByRole('button',{name:'Save dates',exact:true}).isDisabled(),true);
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
 console.log('Grouped dashboard browser checks passed: one invoice row, split dates, CSV, retry, preserved due dates, forecast source, refreshed answers and read-only access.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
