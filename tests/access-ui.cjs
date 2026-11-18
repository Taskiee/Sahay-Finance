const assert=require("node:assert/strict"),path=require("node:path"),{pathToFileURL}=require("node:url");
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT);
(async()=>{
 const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(10000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,"../vyapar-workflows.html")).href);
  await page.evaluate(()=>{
   window.accessCalls=[];
   const members=[{id:"owner",email:"owner@example.com",role:"Owner"}],invitations=[];
   liveWorkspace={id:"entity",name:"Shop",role:"Owner"};liveAuth.activeEntity=liveWorkspace;
   liveAuth.client={async rpc(name,args){
    if(name==="sahay_access_list")return {data:{members:structuredClone(members),invitations:structuredClone(invitations)}};
    if(name==="sahay_manage_access"){
     accessCalls.push(args);
     if(args.p_action==="invite")invitations.push({email:args.p_email,role:args.p_role,expires_at:new Date(Date.now()+86400000).toISOString()});
     else invitations.length=0;
     return {data:null};
    }
    if(name==="sahay_accounting_snapshot")return {data:{parties:[],items:[],postings:[],balances:{}}};
   }};
   location.hash="accountant-access";
  });
  await page.locator('[name="email"]').fill("accountant@example.com");
  await page.getByRole("button",{name:"Save access",exact:true}).click();
  await page.getByRole("cell",{name:"accountant@example.com",exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>accessCalls[0].p_role),"Accountant");
  await page.getByRole("button",{name:"Cancel invitation",exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector("#access-content").innerText.includes("accountant@example.com"));
  await page.evaluate(()=>{liveWorkspace.role="Accountant";location.hash="invoice/new";});
  await page.locator("#post-document").waitFor();
  assert.equal(await page.locator("#post-document").isDisabled(),true);
  assert.equal(await page.locator('[name="price"]').isDisabled(),true);
  await page.evaluate(()=>{location.hash="accountant-access";});
  await page.getByText("The business owner manages access.",{exact:false}).waitFor();
  assert.equal(await page.locator("#access-form").count(),0);
  await page.evaluate(()=>{liveWorkspace.role="Staff";location.hash="invoice/new";});
  await page.locator("#post-document").waitFor();
  assert.equal(await page.locator("#post-document").isDisabled(),false);
  assert.deepEqual(errors,[]);
  console.log("Access browser checks passed: invitations, cancellation, accountant read-only controls and staff entry.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
