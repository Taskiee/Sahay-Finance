const assert=require("node:assert/strict");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT);
(async()=>{
 const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(10000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,"../vyapar-workflows.html")).href);
  await page.evaluate(()=>{
   const snapshot={parties:[],items:[],postings:[],journal:[],balances:{cash:0,inventory:0},payment_dates:[],item_rules:[],cash_plans:[],documents:[]};
   window.toolCalls=[];
   liveWorkspace={id:"entity",name:"Test Shop"};liveAuth.activeEntity=liveWorkspace;
   liveAuth.client={async rpc(name,args){
    toolCalls.push({name,args});
    if(name==="sahay_finance_snapshot")return {data:snapshot};
    if(name==="sahay_preferences")return {data:args.p_settings||{defaultAccount:"cash",salesPeriod:"This Month",options:{}}};
    if(name==="sahay_import_masters"){
     if(window.rejectImport)return {error:{message:"Import unavailable"}};
     return {data:args.p_rows.length};
    }
    if(name==="sahay_backup")return {data:{format:"sahay-backup",version:1,entity:{name:"Test Shop"},...snapshot}};
    return {data:0};
   }};
   location.hash="utilities";
  });
  const file={name:"items.csv",mimeType:"text/csv",buffer:Buffer.from('name,type\n"Rice, 5 kg",item\nOil,item')};
  await page.locator("#live-import-file").setInputFiles(file);
  await page.getByRole("cell",{name:"Rice, 5 kg",exact:true}).waitFor();
  await page.evaluate(()=>{window.rejectImport=true;});
  await page.getByRole("button",{name:"Import reviewed rows",exact:true}).click();
  await page.getByRole("status").filter({hasText:"Import unavailable"}).waitFor();
  await page.evaluate(()=>{window.rejectImport=false;});
  await page.getByRole("button",{name:"Import reviewed rows",exact:true}).click();
  await page.getByRole("status").filter({hasText:"2 records imported"}).waitFor();
  const calls=await page.evaluate(()=>toolCalls.filter(call=>call.name==="sahay_import_masters"));
  assert.equal(calls[0].args.p_request,calls[1].args.p_request);
  await page.locator("#live-import-file").setInputFiles({name:"invalid.csv",mimeType:"text/csv",buffer:Buffer.from("name,type\nOil,item\nOil,item")});
  await page.getByRole("status").filter({hasText:"duplicate names"}).waitFor();
  assert.equal(await page.locator("#live-import").isDisabled(),true);
  await page.evaluate(()=>{location.hash="settings/general";});
  await page.locator('[name="businessName"]').fill("Renamed Shop");
  await page.getByRole("button",{name:"Save settings",exact:true}).click();
  await page.getByRole("status").filter({hasText:"Settings saved"}).waitFor();
  assert.equal(await page.evaluate(()=>toolCalls.filter(call=>call.name==="sahay_preferences"&&call.args.p_settings).at(-1).args.p_settings.businessName),"Renamed Shop");
  await page.evaluate(()=>{location.hash="backup";});
  const download=page.waitForEvent("download");
  await page.getByRole("button",{name:"Download backup",exact:true}).click();
  assert.equal((await download).suggestedFilename(),"sahay-backup.json");
  await page.evaluate(()=>{location.hash="data-tools";});
  await page.getByRole("button",{name:"Verify Records",exact:true}).click();
  await page.getByRole("status").filter({hasText:"Every posting balances"}).waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
  console.log("Business tools browser checks passed: quoted CSV, retry ID, duplicate detection, saved preferences, backup download, verification and mobile width.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
