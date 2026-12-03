const assert = require('node:assert/strict'), path = require('node:path'); const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.SAHAY_PLAYWRIGHT || 'playwright');
const executablePath = process.env.SAHAY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const root = path.resolve(__dirname, '..'), url = file => pathToFileURL(path.join(root, file)).href;
// Phone layout: collapsible app menu, no sideways scrolling, 16px form text, tables scroll inside panels.
(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true }); page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(url('vyapar-workflows.html') + '#home'); await page.waitForTimeout(600);
    const toggle = page.locator('.nav-toggle');
    assert.equal(await toggle.isVisible(), true);
    assert.equal(await page.locator('#navigation').isVisible(), false);
    assert.ok((await page.locator('.app > aside').boundingBox()).height < 90, 'top bar stays compact');
    await toggle.click();
    assert.equal(await page.locator('#navigation').isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await page.locator('#navigation summary', { hasText: 'Sale' }).click();
    await page.locator('#navigation a[href="#invoice"]').click();
    await page.waitForFunction(() => location.hash === '#invoice');
    assert.equal(await page.locator('#navigation').isVisible(), false, 'choosing a page closes the menu');
    const routes = await page.evaluate(() => [...document.querySelectorAll('#navigation a')].map(a => a.getAttribute('href').slice(1)));
    for (const route of [...routes, 'invoice/new', 'bill/new', 'expense/new', 'parties/new', 'items/new']) {
      await page.evaluate(r => { location.hash = r; }, route); await page.waitForTimeout(250);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route + ' fits the phone width');
    }
    await page.evaluate(() => { location.hash = 'invoice/new'; }); await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#workspace input')).fontSize), '16px');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#workspace table')).overflowX), 'auto');
    // Desktop keeps the full sidebar and no Menu button.
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.equal(await toggle.isVisible(), false);
    assert.equal(await page.locator('#navigation').isVisible(), true);
    for (const file of ['index.html', 'features.html', 'pricing.html', 'about.html', 'signin.html']) {
      await page.setViewportSize({ width: 360, height: 780 });
      await page.goto(url(file)); await page.waitForTimeout(300);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), file + ' fits the phone width');
    }
    assert.deepEqual(errors, []);
    console.log('mobile UI tests passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
