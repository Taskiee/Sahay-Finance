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
  await page.goto(pathToFileURL(path.resolve(__dirname,"../vyapar-workflows.html")).href);
  await page.evaluate(()=>{
   const day=businessDate();
   const date=addBusinessDays;
   const snapshot={
    parties:[{id:"customer",name:"Customer A",kind:"customer"}],items:[{id:"item",name:"Oil",units:8,value_paise:80000}],
    postings:[{id:"sale",kind:"sale",amount:60000,cost:30000,units:3,party_id:"customer",item_id:"item",created_at:new Date().toISOString()},
      {id:"receipt",kind:"receipt",amount:25000,source_id:"sale",party_id:"customer"},
      {id:"return",kind:"sale_return",amount:20000,cost:10000,units:1,source_id:"sale",party_id:"customer",item_id:"item",created_at:new Date().toISOString()}],
    balances:{cash:120000,receivable:15000,inventory:80000},payment_dates:[],item_rules:[],cash_plans:[]
   };
   window.dashboardSnapshot=snapshot;window.planningCalls=[];
   liveWorkspace={id:"entity",name:"Test Shop"};liveAuth.activeEntity=liveWorkspace;
   liveAuth.client={async rpc(name,args){
    if(name==="sahay_dashboard_snapshot"||name==="sahay_accounting_snapshot")return {data:structuredClone(snapshot)};
    planningCalls.push(args);
    if(window.rejectPlanning)return {error:{message:"Save unavailable"}};
    const data=args.p_data;
    if(args.p_action==="dates")snapshot.payment_dates=[{posting_id:data.id,due_date:data.due,expected_date:data.expected,note:data.note}];
    if(args.p_action==="stock")snapshot.item_rules=[{item_id:data.id,minimum_units:data.minimum,reorder_units:data.reorder}];
    if(args.p_action==="plan"){snapshot.cash_plans=snapshot.cash_plans.filter(row=>row.id!==data.id);snapshot.cash_plans.push({...data,payment_date:data.date});}
    if(args.p_action==="remove_plan")snapshot.cash_plans=snapshot.cash_plans.filter(row=>row.id!==data.id);
    return {data:null};
   }};
   location.hash="collections-payments";
  });
  await page.getByRole("link",{name:"Edit dates"}).click();
  await page.locator('[name="due"]').fill("2026-11-10");
  await page.locator('[name="expected"]').fill(await page.evaluate(()=>addBusinessDays(businessDate(),2)));
  await page.locator('[name="note"]').fill("Customer promise");
  await page.getByRole("button",{name:"Save dates",exact:true}).click();
  await page.waitForURL(/#collections-payments$/);
  await page.getByRole("cell",{name:"Customer A",exact:true}).waitFor();
  await page.evaluate(()=>{location.hash="stock-reordering/rules/item";});
  await page.locator('[name="minimum"]').fill("10");
  await page.locator('[name="reorder"]').fill("20");
  await page.getByRole("button",{name:"Save stock levels"}).click();
  await page.waitForURL(/#stock-reordering$/);
  await page.getByRole("link",{name:"Review Reorder",exact:true}).click();
  await page.locator('[name="quantity"]').fill("2");
  await page.getByRole("button",{name:"Test in Scenario Analysis"}).click();
  await page.waitForURL(/#scenario-analysis$/);
  await page.getByRole("heading",{name:"Cash Flow Forecast",exact:true}).waitFor();
  assert.ok((await page.locator("#workspace").innerText()).includes("Oil reorder"));
  assert.equal(await page.evaluate(()=>liveDashboardData.scenario.closing),115000);
  await page.selectOption('[name="live-horizon"]',"91");
  await page.waitForFunction(()=>liveDashboardData.base.days.length===91);
  await page.getByRole("link",{name:"Compare Scenario",exact:true}).click();
  await page.locator('[name="label"]').fill("Rent");
  await page.locator('[name="amount"]').fill("2000");
  await page.evaluate(()=>{window.rejectPlanning=true;});
  await page.getByRole("button",{name:"Save Scenario"}).click();
  await page.getByRole("alert").filter({hasText:"Save unavailable"}).waitFor();
  assert.equal(await page.locator('[name="label"]').inputValue(),"Rent");
  await page.evaluate(()=>{window.rejectPlanning=false;});
  await page.getByRole("button",{name:"Save Scenario"}).click();
  await page.waitForURL(/#scenario-analysis$/);
  await page.getByRole("heading",{name:"Cash Flow Forecast",exact:true}).waitFor();
  const calls=await page.evaluate(()=>planningCalls.filter(call=>call.p_action==="plan"&&call.p_data.label==="Rent"));
  assert.equal(calls[0].p_data.id,calls[1].p_data.id);
  await page.getByRole("button",{name:"Ask Sahay",exact:true}).click();
  await page.locator('[name="question"]').fill("Why am I projected to run short?");
  await page.locator("#send-sahay").click();
  await page.locator(".chat-turn").waitFor();
  assert.ok((await page.locator(".chat-turn").innerText()).includes("Owner") || (await page.locator(".chat-turn").innerText()).includes("owner assumptions"));
  await page.getByRole("button",{name:"Close Ask Sahay"}).click();
  await page.evaluate(()=>{location.hash="profitability/detail/item";});
  await page.getByRole("heading",{name:"Product Profit Detail",exact:true}).waitFor();
  assert.ok((await page.locator("#workspace").innerText()).includes("₹200.00"));
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{location.hash="scenario-analysis";});
  await page.getByRole("heading",{name:"Cash Flow Forecast",exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  assert.deepEqual(errors,[]);
  console.log("Live dashboard browser checks passed: dates, stock rules, reorder scenario, saved retry, 13 weeks, chat, product profit and mobile width.");
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
