const assert=require('node:assert/strict');
const path=require('node:path');const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT);
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(10000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve(__dirname,'../vyapar-workflows.html')).href);
 await page.evaluate(()=>{
  liveWorkspace={id:'entity',name:'Shop',role:'Owner'};liveAuth.activeEntity=liveWorkspace;
  const snapshot={documents:[],trade_lines:[],fulfilments:[],allocations:[],trade_origins:[],bundles:[],bundle_lines:[],postings:[],ledger_postings:[],balances:{},parties:[{id:'customer',name:'Customer',kind:'customer'},{id:'supplier',name:'Supplier',kind:'supplier'}],items:[{id:'a',name:'Item A',units:10,value_paise:10000,sale_price:2000},{id:'b',name:'Item B',units:10,value_paise:20000,sale_price:3000}]};
  window.multiSnapshot=snapshot;window.calls=[];window.failSave=true;
  liveAuth.client={async rpc(name,args){
   if(name==='sahay_document_snapshot'||name==='sahay_accounting_snapshot')return{data:structuredClone(snapshot)};
   calls.push({name,...args});await new Promise(r=>setTimeout(r,80));
   if(window.failSave)return{error:{message:'Retry this request'}};
   if(name==='sahay_save_document'){
    const p=args.p_data;snapshot.documents=snapshot.documents.filter(d=>d.id!==p.id);
    snapshot.documents.push({...p,version:1,document_date:p.date,due_date:p.due});
    snapshot.trade_lines=snapshot.trade_lines.filter(l=>l.document_id!==p.id);
    snapshot.trade_lines.push(...p.lines.map((l,i)=>({...l,position:i+1,document_id:p.id})));
    return{data:p.id};
   }
   if(name==='sahay_fulfil_document'){
    const source=snapshot.documents.find(d=>d.id===args.p_document),id='target-'+snapshot.fulfilments.length;
    const picked=args.p_lines.map(a=>({...snapshot.trade_lines.find(l=>l.document_id===source.id&&l.position===a.position),units:a.units}));
    snapshot.fulfilments.push({id:args.p_request,document_id:source.id,...(args.p_target==='invoice'||args.p_target==='bill'?{target_bundle_id:id}:{target_document_id:id})});
    snapshot.allocations.push(...args.p_lines.map(l=>({...l,document_id:source.id,fulfilment_id:args.p_request})));
    if(args.p_target==='invoice'||args.p_target==='bill'){
     snapshot.bundles.push({id,kind:args.p_target==='bill'?'purchase':'sale',party_id:source.party_id,created_at:'2026-11-18'});
     snapshot.trade_origins.push({bundle_id:id,document_id:source.id,kind:source.kind});
     picked.forEach((l,i)=>{const p={id:id+'-line-'+i,kind:'sale',item_id:l.item_id,party_id:source.party_id,units:l.units,amount:l.units*l.unit_price,created_at:'2026-11-18'};snapshot.postings.push(p);snapshot.ledger_postings.push(p);snapshot.bundle_lines.push({bundle_id:id,posting_id:p.id,position:i+1});});
    }else{
     snapshot.documents.push({...source,id,kind:args.p_target,source_id:source.id});
     snapshot.trade_lines.push(...picked.map((l,i)=>({...l,document_id:id,position:i+1})));
    }
    return{data:{route:args.p_target,id}};
   }
  }};
  location.hash='estimate/new';
 });
 await page.locator('[name=party_id]').selectOption('customer');
 await page.locator('[data-item]').selectOption('a');await page.locator('[data-units]').fill('4');
 await page.getByRole('button',{name:'+ Add item',exact:true}).click();
 await page.locator('[data-item]').nth(1).selectOption('b');await page.locator('[data-units]').nth(1).fill('3');
 await page.getByRole('button',{name:'+ Add item',exact:true}).click();await page.locator('[data-remove-trade="2"]').click();
 assert.match(await page.locator('#trade-total').textContent(),/170/);
 await page.locator('[name=notes]').fill('Keep these prices');
 await page.getByRole('button',{name:'Save document',exact:true}).click();await page.getByRole('alert').filter({hasText:'Retry this request'}).waitFor();
 await page.evaluate(()=>window.failSave=false);await page.getByRole('button',{name:'Save document',exact:true}).click();
 await page.waitForURL(/#estimate\/view\//);
 const saves=await page.evaluate(()=>calls.filter(c=>c.name==='sahay_save_document'));assert.equal(saves.length,2);assert.equal(saves[0].p_data.id,saves[1].p_data.id);assert.equal(saves[1].p_data.lines.length,2);
 await page.getByRole('button',{name:'Print / Save PDF',exact:true}).click();await page.locator('iframe[title="Document print preview"]').waitFor({state:'attached'});
 const printed=await page.frames().at(-1).locator('body').innerText();assert.match(printed,/Item A/);assert.match(printed,/Item B/);assert.match(printed,/Keep these prices/);
 assert.equal(await page.locator('[data-convert-position="1"]').getAttribute('readonly'),'');
 await page.getByRole('button',{name:'Create linked document',exact:true}).click();await page.waitForURL(/#sale-order\/view\/target-0$/);
 assert.equal(await page.getByRole('link',{name:'Edit',exact:true}).count(),0);
 await page.locator('[name=target]').selectOption('challan');await page.locator('[data-convert-position="1"]').fill('2');await page.locator('[data-convert-position="2"]').fill('0');
 await page.evaluate(()=>window.failSave=true);await page.getByRole('button',{name:'Create linked document',exact:true}).click();await page.getByRole('alert').filter({hasText:'Retry this request'}).waitFor();
 assert.equal(await page.locator('[data-convert-position="1"]').inputValue(),'2');
 await page.evaluate(()=>window.failSave=false);await page.evaluate(()=>{document.querySelector('#trade-conversion').requestSubmit();document.querySelector('#trade-conversion').requestSubmit();});
 await page.waitForURL(/#challan\/view\/target-1$/);
 const converts=await page.evaluate(()=>calls.filter(c=>c.name==='sahay_fulfil_document'));assert.equal(converts.length,3);assert.equal(converts[1].p_request,converts[2].p_request);assert.deepEqual(converts[2].p_lines,[{position:1,units:2}]);
 assert.match(await page.locator('#workspace').innerText(),/Stock moves when this challan is invoiced/);
 await page.getByRole('button',{name:'Create linked document',exact:true}).click();await page.waitForURL(/#invoice\/view\/target-2$/);
 await page.getByRole('link',{name:/Delivery Challan · target-1/}).click();await page.waitForURL(/#challan\/view\/target-1$/);
 assert.equal(await page.locator('#trade-conversion').count(),0);
 await page.evaluate(()=>location.hash='sale-order/view/target-0');await page.locator('[data-convert-position="1"]').waitFor();
 assert.match(await page.locator('#workspace').innerText(),/Partially completed/);assert.equal(await page.locator('[data-convert-position="1"]').inputValue(),'2');assert.equal(await page.locator('[data-convert-position="2"]').inputValue(),'3');
 await page.evaluate(()=>location.hash='sale-order');await page.locator('#trade-status').selectOption('Partially completed');await page.getByRole('cell',{name:'Partially completed',exact:true}).waitFor();
 await page.locator('#trade-status').selectOption('Completed');assert.match(await page.locator('#trade-list').innerText(),/No matching/);
 for(const route of ['proforma','challan','sale-order','purchase-order']){
  await page.evaluate(route=>location.hash=route+'/new',route);await page.locator('[name=party_id]').waitFor();
  await page.locator('[name=party_id]').selectOption(route==='purchase-order'?'supplier':'customer');await page.locator('[data-item]').selectOption('a');
  assert.equal(await page.locator('[data-price]').inputValue(),route==='purchase-order'?'10.00':'20');
 }
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.evaluate(()=>{liveWorkspace.role='Accountant';location.hash='sale-order/view/target-0';});await page.locator('#convert-trade').waitFor();assert.equal(await page.locator('#convert-trade').isDisabled(),true);
 assert.deepEqual(errors,[]);console.log('Multi-trade browser checks passed: five editors, multi-line print, retry IDs, duplicate-click protection, partial quantities, source links, status filters and read-only controls.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
