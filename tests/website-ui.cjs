const assert = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs'); const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.SAHAY_PLAYWRIGHT || 'playwright');
const executablePath = process.env.SAHAY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const root = path.resolve(__dirname, '..'), url = file => pathToFileURL(path.join(root, file)).href;
(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));

    // 1. Email links (sign-up confirmation, magic link, password reset) reach the sign-in page intact.
    for (const suffix of ['?flow=magic#access_token=abc&refresh_token=def&type=magiclink', '?code=123&flow=forgot', '#error=access_denied&error_description=Email+link+is+invalid']) {
      await page.goto(url('index.html') + suffix);
      await page.waitForURL(/signin\.html/);
      assert.equal(page.url(), url('signin.html') + suffix);
    }
    // A normal visit stays on the homepage.
    await page.goto(url('index.html'));
    await page.waitForTimeout(300);
    assert.ok(page.url().endsWith('index.html'));
    await page.getByRole('heading', { level: 1 }).waitFor();

    // 2. Every internal link and anchor on every page resolves.
    for (const file of ['index.html', 'features.html', 'pricing.html', 'about.html']) {
      await page.goto(url(file));
      const links = await page.$$eval('a[href]', as => as.map(a => a.getAttribute('href')));
      for (const href of links) {
        if (/^(https?:|mailto:)/.test(href)) continue;
        const [target, anchor] = href.split('#');
        if (target) assert.ok(fs.existsSync(path.join(root, target)), `${file}: missing ${target}`);
        if (anchor && (!target || target === file) && anchor !== 'main') assert.ok(await page.$('#' + anchor), `${file}: missing #${anchor}`);
      }
      const images = await page.$$eval('img', imgs => imgs.map(i => i.getAttribute('src')));
      for (const src of images) assert.ok(fs.existsSync(path.join(root, src)), `${file}: missing image ${src}`);
      assert.equal(await page.locator('h1').count(), 1, file + ' has one h1');
    }

    // 3. Phone menu opens and closes.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url('index.html'));
    assert.equal(await page.locator('#site-nav').isVisible(), false);
    await page.click('.menu-toggle');
    assert.equal(await page.locator('#site-nav').isVisible(), true);
    assert.equal(await page.getAttribute('.menu-toggle', 'aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#site-nav').isVisible(), false);

    // 4. Someone signed in on this browser sees "Open Sahay".
    await page.evaluate(() => localStorage.setItem('sb-project-auth-token', '{}'));
    await page.reload();
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.equal(await page.locator('.header-actions [data-signin]').innerText(), 'Open Sahay');
    assert.equal(await page.getAttribute('.header-actions [data-signin]', 'href'), 'signin.html#choose');

    // 5. The moved sign-in page still loads its sign-in screen.
    await page.evaluate(() => localStorage.clear());
    await page.goto(url('signin.html'));
    await page.locator('#app').waitFor();
    assert.deepEqual(errors, []);
    console.log('website UI tests passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
