const assert = require('node:assert/strict'), path = require('node:path'); const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.SAHAY_PLAYWRIGHT || 'playwright');
const executablePath = process.env.SAHAY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } }); page.setDefaultTimeout(15000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const url = pathToFileURL(path.resolve(__dirname, '../vyapar-workflows.html')).href;

    // Preview (signed out): demo shop only, clearly labelled synthetic.
    await page.goto(url + '#cashflow-ml');
    await page.getByRole('heading', { name: 'Cash Flow Prediction' }).waitFor();
    assert.match(await page.locator('#navigation').innerText(), /Cash Flow Prediction \(ML\)/);
    assert.match(await page.locator('#workspace').innerText(), /Synthetic demo data/);
    assert.match(await page.locator('#workspace').innerText(), /When open invoices and bills are likely to be paid/);
    assert.match(await page.locator('#workspace').innerText(), /Actual in \/ out \(synthetic\)/);
    assert.equal(await page.locator('svg.forecast-chart path[fill="#176bc4"]').count(), 1);
    if (process.env.SAHAY_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.SAHAY_SCREENSHOTS, 'ml-demo.png'), fullPage: true });

    // Signed in: the business's own records, plus commitments and the committed-plan line.
    await page.evaluate(() => {
      const day = businessDate(), at = n => addBusinessDays(day, n) + 'T06:00:00Z';
      const s = { named_comparisons: true, scenarios: [], scenario_changes: [], comparison_selection: { mode: 'legacy' }, items: [], item_rules: [],
        parties: [{ id: 'c1', name: 'Meera Stores', kind: 'customer' }, { id: 's1', name: 'Gupta Traders', kind: 'supplier' }],
        postings: [
          { id: 'old1', kind: 'sale', party_id: 'c1', amount: 40000, created_at: at(-60) }, { id: 'old1r', kind: 'receipt', source_id: 'old1', amount: 40000, created_at: at(-38) },
          { id: 'inv1', kind: 'sale', party_id: 'c1', amount: 60000, created_at: at(-10) }, { id: 'inv1r', kind: 'receipt', source_id: 'inv1', amount: 25000, created_at: at(-4) },
          { id: 'bill1', kind: 'purchase', party_id: 's1', amount: 100000, created_at: at(-8) },
        ],
        balances: { cash: 120000, bank: 0 }, payment_dates: [{ posting_id: 'inv1', due_date: addBusinessDays(day, 3) }, { posting_id: 'old1', due_date: addBusinessDays(day, -45) }],
        cash_plans: [{ id: 'rent', label: 'Rent', payment_date: addBusinessDays(day, 9), amount: 30000, direction: 'out', scenario: false }] };
      liveWorkspace = { id: 'entity', name: 'Shop', role: 'Owner' }; liveAuth.activeEntity = liveWorkspace;
      liveAuth.client = { async rpc(name) { if (name === 'sahay_dashboard_snapshot') return { data: structuredClone(s) }; return { error: { message: 'unexpected ' + name } }; } };
      mlForecastView.source = 'live'; location.hash = 'home'; location.hash = 'cashflow-ml';
    });
    await page.getByText('This business', { exact: true }).waitFor();
    const text = await page.locator('#workspace').innerText();
    assert.match(text, /Meera Stores/); assert.match(text, /Gupta Traders/);
    assert.match(text, /Needs at least 4 weeks of cash sales/);
    assert.doesNotMatch(text, /Synthetic demo data/);
    assert.equal(await page.locator('svg.forecast-chart path[stroke="#8391a7"][stroke-dasharray="6 5"]').count(), 1);
    assert.equal(await page.locator('a[href="#invoice/view/inv1"]').count(), 1);
    await page.selectOption('#ml-horizon', '91');
    await page.waitForFunction(() => document.querySelectorAll('svg.forecast-chart').length === 1 && document.querySelector('#ml-horizon').value === '91');
    if (process.env.SAHAY_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.SAHAY_SCREENSHOTS, 'ml-live.png'), fullPage: true });
    await page.getByRole('button', { name: 'Demo shop (synthetic)' }).click();
    await page.getByText('Synthetic demo data.').waitFor();
    assert.deepEqual(errors, []);
    console.log('cashflow-ml UI tests passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
