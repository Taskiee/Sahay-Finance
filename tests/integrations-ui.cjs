const assert = require('node:assert/strict'), path = require('node:path'); const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.SAHAY_PLAYWRIGHT || 'playwright');
const executablePath = process.env.SAHAY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); page.setDefaultTimeout(15000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../vyapar-workflows.html')).href + '#home');
    await page.evaluate(() => {
      const day = businessDate(), at = n => addBusinessDays(day, n) + 'T06:00:00Z';
      const s = { named_comparisons: true, scenarios: [], scenario_changes: [], comparison_selection: { mode: 'legacy' }, items: [], item_rules: [], cash_plans: [],
        parties: [{ id: 'c1', name: 'Meera Stores', kind: 'customer', details: { phone: '98765 43210' } }, { id: 'c2', name: 'Hira Stores', kind: 'customer', details: {} }],
        postings: [{ id: 'inv1', kind: 'sale', party_id: 'c1', amount: 60000, created_at: at(-10) }, { id: 'inv2', kind: 'sale', party_id: 'c2', amount: 10000, created_at: at(-2) }],
        balances: { cash: 120000, bank: 0 }, payment_dates: [{ posting_id: 'inv1', due_date: addBusinessDays(day, -3) }] };
      window.prefs = { businessName: 'Shop', defaultAccount: 'cash' }; window.prefCalls = [];
      liveWorkspace = { id: 'entity', name: 'Sahay Sample Retail Shop', role: 'Owner' }; liveAuth.activeEntity = liveWorkspace;
      liveAuth.client = { async rpc(name, args) {
        if (name === 'sahay_dashboard_snapshot') return { data: structuredClone(s) };
        if (name === 'sahay_preferences') { if (args.p_settings) { prefCalls.push(args.p_settings); window.prefs = structuredClone(args.p_settings); } return { data: structuredClone(window.prefs) }; }
        return { error: { message: 'unexpected ' + name } }; } };
      location.hash = 'google-profile';
    });
    await page.getByRole('heading', { name: 'Google Profile Manager' }).waitFor();
    assert.match(await page.locator('#navigation').innerText(), /Google Profile Manager/);
    await page.fill('input[name=googleReviewUrl]', 'https://evil.example/review');
    await page.click('#google-settings button[type=submit]');
    await page.getByText(/Review link: Use the https/).waitFor();
    assert.equal(await page.evaluate(() => prefCalls.length), 0);
    await page.fill('input[name=googleProfileUrl]', 'https://maps.app.goo.gl/AbC123');
    await page.fill('input[name=googleReviewUrl]', 'https://g.page/r/CabcXYZ/review');
    await page.click('#google-settings button[type=submit]');
    await page.getByRole('button', { name: 'Copy review link' }).waitFor();
    const saved = await page.evaluate(() => prefCalls.at(-1));
    assert.equal(saved.defaultAccount, 'cash', 'existing preferences are preserved');
    assert.equal(saved.businessName, 'Sahay Sample Retail Shop', 'a stale stored business name is never written back');
    assert.equal(saved.integrations.googleReviewUrl, 'https://g.page/r/CabcXYZ/review');

    await page.evaluate(() => { location.hash = 'whatsapp'; });
    await page.getByRole('heading', { name: 'WhatsApp Connect' }).waitFor();
    await page.getByText('Customers with outstanding balances').waitFor();
    const meera = page.locator('tr', { hasText: 'Meera Stores' });
    const href = await meera.locator('a.whatsapp-link').getAttribute('href');
    assert.ok(href.startsWith('https://wa.me/919876543210?text='));
    assert.match(decodeURIComponent(href), /Meera Stores.*₹600\.00 is pending for invoice INV1 dated \d+ \w+ \d{4}, which was due on/s);
    assert.equal(await meera.locator('a', { hasText: 'Ask for review' }).count(), 1);
    const hira = await page.locator('tr', { hasText: 'Hira Stores' }).locator('a.whatsapp-link').getAttribute('href');
    assert.ok(hira.startsWith('https://wa.me/?text='));
    await page.check('input[name=reviewInReminders]');
    await page.click('#whatsapp-settings button[type=submit]');
    await page.waitForFunction(() => prefCalls.at(-1)?.integrations?.reviewInReminders === true);
    await page.locator('.whatsapp-preview', { hasText: 'g.page/r/CabcXYZ' }).waitFor();
    if (process.env.SAHAY_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.SAHAY_SCREENSHOTS, 'whatsapp.png'), fullPage: true });

    await page.evaluate(() => { location.hash = 'collections-payments'; });
    await page.locator('#live-dues a.whatsapp-link').first().waitFor();
    assert.equal(await page.locator('#live-dues a.whatsapp-link').count(), 2);
    // Staff: can send reminders, cannot change owner settings.
    await page.evaluate(() => { liveWorkspace.role = 'Staff'; location.hash = 'home'; location.hash = 'whatsapp'; });
    await page.getByText('Only the business owner can change these settings').waitFor();
    assert.equal(await page.locator('#whatsapp-settings button[type=submit]').isDisabled(), true);
    assert.equal(await page.locator('tr', { hasText: 'Meera Stores' }).locator('a.whatsapp-link').count(), 1);
    await page.evaluate(() => { location.hash = 'google-profile'; });
    await page.locator('#google-settings input[name=googleReviewUrl]:disabled').waitFor();
    assert.deepEqual(errors, []);
    console.log('integrations UI tests passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
