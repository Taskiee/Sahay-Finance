const assert=require("node:assert/strict");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT);
(async()=>{
 const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(10000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.addInitScript(()=>{window.print=()=>{};});
  await page.goto(pathToFileURL(path.resolve(__dirname,"../vyapar-workflows.html")).href);
  await page.evaluate(()=>{
   const snapshot={documents:[],parties:[{id:"customer",name:"Customer",kind:"customer"},{id:"supplier",name:"Supplier",kind:"supplier"}],
    items:[{id:"item",name:"Oil",units:10,value_paise:100000}],postings:[],balances:{}};
   window.tradeSnapshot=snapshot;window.tradeCalls=[];
   liveWorkspace={id:"entity",name:"Sample Shop"};liveAuth.activeEntity=liveWorkspace;
   liveAuth.client={async rpc(name,args){
    if(name==="sahay_document_snapshot"||name==="sahay_accounting_snapshot")return {data:structuredClone(snapshot)};
    tradeCalls.push({name,...args});
    if(window.failSave)return {error:{message:"Save failed"}};
    if(name==="sahay_save_document"){
     const input=args.p_data;
     snapshot.documents=snapshot.documents.filter(row=>row.id!==input.id);
     snapshot.documents.push({...input,document_date:input.date,due_date:input.due,version:1});
     return {data:input.id};
    }
    if(name==="sahay_convert_document"){
     const source=snapshot.documents.find(row=>row.id===args.p_document);
     const target="converted-posting";
     source.converted_posting_id=target;
     snapshot.postings.push({id:target,kind:"purchase",party_id:source.party_id,item_id:source.item_id,amount:source.units*source.unit_price,units:source.units,created_at:new Date().toISOString()});
     return {data:{route:"bill",id:target}};
    }
   }};
   location.hash="purchase-order/new";
  });
  await page.locator('[name="party_id"]').selectOption("supplier");
  await page.locator('[name="item_id"]').selectOption("item");
  await page.locator('[name="units"]').fill("10");
  await page.locator('[name="price"]').fill("100");
  await page.locator('[name="notes"]').fill("College demonstration");
  await page.evaluate(()=>{window.failSave=true;});
  await page.getByRole("button",{name:"Save document",exact:true}).click();
  await page.getByRole("alert").filter({hasText:"Save failed"}).waitFor();
  await page.evaluate(()=>{window.failSave=false;});
  await page.getByRole("button",{name:"Save document",exact:true}).click();
  await page.waitForURL(/#purchase-order\/view\//);
  const attempts=await page.evaluate(()=>tradeCalls.filter(row=>row.name==="sahay_save_document"));
  assert.equal(attempts[0].p_data.id,attempts[1].p_data.id);
  assert.ok((await page.locator("#workspace").innerText()).includes("₹1,000.00"));
  await page.getByRole("button",{name:"Print / Save PDF",exact:true}).click();
  await page.locator('iframe[title="Document print preview"]').waitFor({state:"attached"});
  const preview=page.frames().at(-1);
  assert.ok((await preview.locator("body").innerText()).includes("College demonstration"));
  await page.getByRole("button",{name:"Convert to Purchase Bill",exact:true}).click();
  await page.waitForURL(/#bill\/view\/converted-posting/);
  await page.getByRole("heading",{name:"Purchase Bills",exact:true}).waitFor();
  await page.evaluate(()=>{location.hash="purchase-order";});
  await page.getByRole("cell",{name:"Converted",exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("link",{name:/Add Purchase Order/}).click();
  await page.locator('[name="party_id"]').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
  console.log("Document browser checks passed: save retry, total, print preview, conversion, status and mobile width.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
