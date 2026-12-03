const assert = require('node:assert/strict'), path = require('node:path'); const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.SAHAY_PLAYWRIGHT || 'playwright');
const executablePath = process.env.SAHAY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
// Accountant Access, Staff Access, Update Items In Bulk and Import Parties are removed from the product.
(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../vyapar-workflows.html')).href + '#utilities');
    await page.waitForTimeout(500);
    const menu = await page.locator('#navigation').innerText();
    for (const gone of ['Accountant Access', 'Staff Access', 'Update Items In Bulk', 'Import Parties']) assert.doesNotMatch(menu, new RegExp(gone));
    for (const kept of ['Import Items', 'Set Up My Business', 'Export & Verify Data']) assert.match(menu, new RegExp(kept));
    for (const route of ['accountant-access', 'track-salesmen', 'bulk-items', 'import-parties']) {
      await page.evaluate(r => { location.hash = r; }, route);
      await page.waitForTimeout(250);
      assert.equal(await page.locator('#navigation a[aria-current]').innerText(), 'Home', route + ' falls back to Home');
    }
    assert.deepEqual(errors, []);
    console.log('utilities menu UI tests passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
