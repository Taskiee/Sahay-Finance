const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT);
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(10000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve(__dirname,'../vyapar-workflows.html')).href);
 await page.evaluate(()=>{
  const entity={id:'entity',name:'Shop',role:'Owner'};liveWorkspace=entity;liveAuth.activeEntity=entity;
  const postings=[{id:'line-a',kind:'sale',party_id:'c',item_id:'a',units:2,amount:4000,created_at:'2026-11-18'},{id:'line-b',kind:'sale',party_id:'c',item_id:'b',units:3,amount:9000,created_at:'2026-11-18'}];
  window.calls=[];window.fail=true;
  const snapshot={parties:[{id:'c',name:'Customer A',kind:'customer'},{id:'s',name:'Supplier A',kind:'supplier'}],items:[{id:'a',name:'Item A',units:10,value_paise:10000,sale_price:2000},{id:'b',name:'Item B',units:10,value_paise:20000,sale_price:3000}],postings,ledger_postings:postings,balances:{},bundles:[{id:'bundle-test',kind:'sale',party_id:'c',created_at:'2026-11-18'}],bundle_lines:[{bundle_id:'bundle-test',posting_id:'line-a',position:1},{bundle_id:'bundle-test',posting_id:'line-b',position:2}]};
  liveAuth.client={async rpc(name,params){if(name==='sahay_accounting_snapshot')return{data:snapshot};window.calls.push({name,...params});await new Promise(r=>setTimeout(r,60));return window.fail?{error:{message:'Retry test'}}:{data:params.p_request};}};
  location.hash='invoice';
 });
 await page.getByRole('link',{name:'+ Add Sale',exact:true}).click();
 await page.locator('[name=party_id]').selectOption('c');
 await page.locator('[name=due_date]').fill('2026-11-30');
 await page.locator('[data-item]').selectOption('a');await page.locator('[data-units]').fill('2');
 await page.getByRole('button',{name:'+ Add item',exact:true}).click();
 await page.locator('[data-item]').nth(1).selectOption('b');await page.locator('[data-units]').nth(1).fill('3');
 assert.match(await page.locator('#document-total').textContent(),/130/);
 await page.getByRole('button',{name:'+ Add item',exact:true}).click();
 await page.locator('[data-remove="2"]').click();assert.equal(await page.locator('[data-line]').count(),2);
 await page.locator('#post-document').click();await page.getByRole('alert').filter({hasText:'Retry test'}).waitFor();
 assert.equal(await page.locator('[data-units]').nth(1).inputValue(),'3');
 await page.evaluate(()=>window.fail=false);await page.locator('#post-document').click();await page.waitForURL(/#invoice$/);
 const calls=await page.evaluate(()=>window.calls);assert.equal(calls.length,2);assert.equal(calls[0].p_request,calls[1].p_request);assert.equal(calls[0].p_data.lines.length,2);assert.equal(calls[0].p_data.due_date,'2026-11-30');assert.equal(calls[0].p_data.lines[1].price,3000);
 await page.getByRole('link',{name:'bundle-t',exact:true}).click();
 await page.getByRole('link',{name:'Return',exact:true}).first().waitFor();
 assert.equal(await page.getByRole('link',{name:'Return',exact:true}).count(),2);
 await page.locator('[name=amount]').fill('50');await page.getByRole('button',{name:'Record payment',exact:true}).click();
 await page.waitForFunction(()=>window.calls.filter(c=>c.name==='sahay_pay_bundle').length===1);assert.equal((await page.evaluate(()=>window.calls.find(c=>c.name==='sahay_pay_bundle'))).name,'sahay_pay_bundle');
 await page.evaluate(()=>location.hash='bill/new');await page.locator('[name=party_id]').selectOption('s');await page.locator('[data-item]').selectOption('a');
 assert.equal(await page.locator('[data-price]').inputValue(),'10.00');
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);console.log('Multi-item browser checks passed: rows, price defaults, totals, failed-save retry, payment, return links and mobile width.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
