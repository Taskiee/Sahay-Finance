const assert = require('node:assert/strict'), path = require('node:path'); const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.SAHAY_PLAYWRIGHT || 'playwright');
const executablePath = process.env.SAHAY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const page_url = pathToFileURL(path.resolve(__dirname, '../signin.html')).href;
// Redesigned sign-in page keeps every account flow: password visibility, errors, routing, forgot, magic link, sign-up.
(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport }); page.setDefaultTimeout(10000);
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.goto(page_url + '#signin');
      await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
      // Password eye toggles visibility and its accessible name.
      const eye = page.locator('#password-toggle');
      assert.equal(await eye.getAttribute('aria-label'), 'Show password');
      await page.fill('input[name=password]', 'correct horse battery');
      await eye.click();
      assert.equal(await page.getAttribute('input[name=password]', 'type'), 'text');
      assert.equal(await eye.getAttribute('aria-label'), 'Hide password');
      assert.equal(await eye.getAttribute('aria-pressed'), 'true');
      await eye.click();
      assert.equal(await page.getAttribute('input[name=password]', 'type'), 'password');
      // Invalid credentials show the error and stay on the page.
      await page.fill('input[name=email]', 'owner@shop.in');
      await page.locator('details summary').click();
      await page.selectOption('#outcome', 'invalid');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.getByText('Invalid email or password').waitFor();
      // A verified owner with several businesses goes to the chooser.
      await page.selectOption('#outcome', 'multiple');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.waitForFunction(() => location.hash === '#choose');
      // Forgot password, magic link and sign-up screens still open.
      await page.goto(page_url + '#signin');
      await page.getByRole('link', { name: 'Forgot password?' }).click();
      await page.waitForFunction(() => location.hash === '#forgot');
      await page.goto(page_url + '#signin');
      await page.fill('input[name=email]', 'owner@shop.in');
      await page.getByRole('button', { name: 'Get a magic link' }).click();
      await page.waitForFunction(() => location.hash !== '#signin');
      await page.goto(page_url + '#signin');
      await page.getByRole('link', { name: 'Create an account' }).click();
      await page.getByRole('heading', { name: 'Create an account' }).waitFor();
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('sign-in UI tests passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
