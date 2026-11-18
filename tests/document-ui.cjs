const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.env.SAHAY_PLAYWRIGHT);
(async () => {
  const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(10000); const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, "../vyapar-workflows.html")).href);
    await page.evaluate(() => {
      window.testRequests = [];
      const shop = { id: "entity-test", name: "Test Shop" };
      liveWorkspace = shop;
      liveAuth.activeEntity = shop;
      const snapshot = {
        parties: [{id:"customer-test",name:"Customer A",kind:"customer"},{id:"supplier-test",name:"Supplier A",kind:"supplier"}],
        items: [{id:"item-test",name:"Item A",units:8,value_paise:80000}],
        journal: [{posting_id:"invoice-test",account:"sales",debit_minus_credit:-60000},{posting_id:"invoice-test",account:"cogs",debit_minus_credit:30000},{posting_id:"return-test",account:"sales",debit_minus_credit:20000},{posting_id:"return-test",account:"cogs",debit_minus_credit:-10000},{posting_id:"expense-test",account:"expense",debit_minus_credit:5000}], balances: {cash:120000,receivable:15000,payable:0,inventory:80000,sales:-40000,cogs:20000,expense:5000},
        postings: [
          {id:"invoice-test",kind:"sale",party_id:"customer-test",item_id:"item-test",amount:60000,units:3,cost:30000,created_at:new Date().toISOString()},
          {id:"receipt-test",kind:"receipt",source_id:"invoice-test",party_id:"customer-test",amount:25000,units:0,created_at:new Date().toISOString()},
          {id:"return-test",kind:"sale_return",source_id:"invoice-test",party_id:"customer-test",amount:20000,units:1,created_at:new Date().toISOString()},
          {id:"expense-test",kind:"expense",amount:5000,created_at:new Date().toISOString()}, {id:"bill-test",kind:"purchase",party_id:"supplier-test",item_id:"item-test",amount:100000,units:10,cost:100000,created_at:new Date().toISOString()},
        ],
      };
      liveAuth.client = { async rpc(name, params) {
        if ((name === "sahay_accounting_snapshot" || name === "sahay_finance_snapshot")) return { data: snapshot };
        window.testRequests.push(params);
        await new Promise(resolve => setTimeout(resolve, 100));
        return window.testFail ? { error:{message:"Network retry test"} } : { data:"posted-test" };
      }};
      location.hash = "invoice";
    });
    await page.getByRole("link", { name: "+ Add Sale", exact: true }).click();
    await page.locator('[name=party_id]').selectOption("customer-test");
    await page.locator('[name=item_id]').selectOption("item-test");
    await page.locator('[name=units]').fill("2");
    await page.locator('[name=price]').fill("200");
    await page.waitForFunction(() => document.querySelector("#document-total").textContent.includes("400"));
    await page.evaluate(() => { window.testFail = true; });
    await page.locator("#post-document").click();
    await page.getByRole("alert").filter({hasText:"Network retry test"}).waitFor();
    assert.equal(await page.locator('[name=units]').inputValue(), "2");
    await page.evaluate(() => { window.testFail = false; });
    await page.locator("#post-document").click();
    await page.waitForURL(/#invoice$/);
    const requests = await page.evaluate(() => window.testRequests);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].p_request, requests[1].p_request);
    assert.equal(requests[0].p_data.amount, 40000);
    await page.getByRole("link", {name:"invoice-",exact:true}).click();
    await page.getByRole("link", {name:"Record Payment",exact:true}).click();
    assert.equal(await page.locator('[name=source_id]').inputValue(), "invoice-test");
    await page.locator('[name=amount]').fill("151");
    await page.locator("#post-document").click();
    await page.getByRole("alert").filter({hasText:"exceeds the outstanding"}).waitFor();
    assert.equal((await page.evaluate(() => window.testRequests)).length, 2);
    await page.evaluate(() => { location.hash = "sale-return/new/invoice-test"; });
    await page.locator('[name=units]').fill("1");
    await page.waitForFunction(() => document.querySelector("#document-total").textContent === "—");
    await page.locator("#post-document").click();
    await page.getByRole("alert").filter({hasText:"exceeds the outstanding"}).waitFor();
    await page.evaluate(() => { location.hash = "bill/new"; });
    await page.locator('[name=party_id]').selectOption("supplier-test");
    await page.locator('[name=item_id]').selectOption("item-test");
    await page.locator('[name=units]').fill("4");
    await page.locator('[name=price]').fill("100");
    await page.locator("#post-document").click();
    await page.waitForURL(/#bill$/);
    await page.evaluate(() => { location.hash = "purchase-return/new/bill-test"; });
    await page.locator('[name=units]').fill("1");
    await page.locator("#post-document").click();
    await page.waitForURL(/#purchase-return$/);
    const returned = await page.evaluate(() => window.testRequests.at(-1).p_data);
    assert.equal(returned.amount, 10000);
    assert.equal(returned.source_id, "bill-test");
    await page.evaluate(() => { location.hash = "payment-in/new/invoice-test"; });
    await page.locator('[name=amount]').fill("150");
    await page.locator("#post-document").click();
    await page.waitForURL(/#payment-in$/);
    assert.equal(await page.evaluate(() => window.testRequests.at(-1).p_data.amount), 15000);
    await page.evaluate(() => { location.hash = "reports/Profit%20And%20Loss"; });
    await page.getByRole("cell",{name:"Net profit",exact:true}).waitFor();
    assert.ok((await page.locator("#workspace").innerText()).includes("150"));
    await page.evaluate(()=>{location.hash="invoice/view/invoice-test";});
    await page.locator("details").filter({has:page.getByText("Correct this entry",{exact:true})}).locator("summary").click();
    await page.locator("#void-reason").fill("Wrong amount");
    await page.locator("#void-posting").click();
    await page.waitForURL(/#invoice$/);
    assert.equal(await page.evaluate(()=>window.testRequests.at(-1).p_posting),"invoice-test");
    assert.deepEqual(errors, []);
    console.log("Browser checks passed: forms, failure retry ID, linked payments, overpayment validation, returns, purchase posting and live P&L.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
