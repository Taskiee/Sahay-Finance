const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT),{createServer}=require('../server');
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sahay-layout-')),server=createServer(path.join(temp,'db.sqlite'));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/ask-sahay',route=>route.fulfill({json:{enabled:false}}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/vyapar-workflows.html');await page.locator('#ask-sahay').click();
  const placeholder='Ask a question, describe a transaction, or attach a document. Review before posting.';
  assert.equal(await page.locator('[name=question]').getAttribute('placeholder'),placeholder);
  assert.equal(await page.locator('details.chat-suggestions').getAttribute('open'),null);
  await page.locator('[name=question]').fill('Draft stays editable');
  await page.locator('#sahay-files').setInputFiles({name:'queued.pdf',mimeType:'application/pdf',buffer:Buffer.from('test only, not sent')});
  await page.evaluate(()=>{sahayChat.turns.push({question:'How does an expense affect my cash?',files:[],answer:{text:'An expense paid in cash reduces the available cash balance.',links:[]}});renderSahayChat();});
  await page.getByRole('button',{name:'Enlarge Ask Sahay',exact:true}).click();
  assert.equal(await page.locator('#sahay-history h2').innerText(),'Ask Sahay');
  assert.equal(await page.locator('#sahay-chat h2').count(),0);
  assert.equal(await page.locator('.chat-brand-mark:visible').count(),1);
  assert.equal(await page.locator('#sahay-chat > .chat-intro').count(),0);
  assert.equal(await page.locator('#sahay-chat .chat-heading > details.chat-suggestions').count(),1);
  assert.equal(await page.locator('details.chat-suggestions').getAttribute('open'),null);
  assert.equal(await page.locator('[name=question]').inputValue(),'Draft stays editable');
  assert.equal(await page.evaluate(()=>sahayChat.files.length),1);
  async function checkBounds(){await page.waitForFunction(()=>Math.abs(document.querySelector('#sahay-chat').getBoundingClientRect().bottom-innerHeight)<2);const bounds=await page.evaluate(()=>({bottom:document.querySelector('#sahay-history').getBoundingClientRect().bottom,height:innerHeight,log:document.querySelector('.chat-log').clientHeight,overflow:document.documentElement.scrollWidth>innerWidth}));assert.ok(Math.abs(bounds.bottom-bounds.height)<2);assert.ok(bounds.log>120);assert.equal(bounds.overflow,false);}
  await checkBounds();
  await page.setViewportSize({width:1280,height:720});await checkBounds();
  await page.setViewportSize({width:1440,height:1000});await checkBounds();
  const out=path.resolve('output/mockups');fs.mkdirSync(out,{recursive:true});await page.screenshot({path:path.join(out,'ask-sahay-expanded.png')});
  await page.getByRole('button',{name:'Restore default view',exact:true}).click();
  assert.equal(await page.locator('#workspace').isVisible(),true);assert.equal(await page.locator('#sahay-chat h2').innerText(),'Ask Sahay');
  assert.equal(await page.locator('.chat-brand-mark:visible').count(),1);assert.equal(await page.locator('[name=question]').inputValue(),'Draft stays editable');assert.equal(await page.evaluate(()=>sahayChat.files.length),1);
  assert.equal(await page.locator('details.chat-suggestions').getAttribute('open'),null);
  await page.locator('#close-sahay').click();assert.equal(await page.evaluate(()=>getComputedStyle(document.body).overflow),'visible');assert.deepEqual(errors,[]);
  console.log('Ask Sahay layout passed: single expanded brand, top collapsed suggestions, full viewport height, placeholder, default restore and retained draft/attachment.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
