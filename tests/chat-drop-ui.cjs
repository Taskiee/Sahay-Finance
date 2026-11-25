const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.SAHAY_PLAYWRIGHT),{createServer}=require('../server');
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sahay-drop-')),server=createServer(path.join(temp,'db.sqlite'));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),posts=[],errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST'||r.method()==='PUT')posts.push(r.url());});
  await page.route('**/api/ask-sahay',r=>r.fulfill({json:{enabled:false}}));await page.goto('http://127.0.0.1:'+server.address().port+'/vyapar-workflows.html');await page.locator('#ask-sahay').click();
  await page.locator('[name=question]').fill('Keep this expense draft');
  const transfer=await page.evaluateHandle(()=>{const dt=new DataTransfer();dt.items.add(new File(['pdf'],'receipt.pdf',{type:'application/pdf'}));dt.items.add(new File(['image'],'proof.jpg',{type:'image/jpeg'}));dt.items.add(new File(['bad'],'bad.exe'));return dt;});
  await page.locator('#sahay-chat').dispatchEvent('dragenter',{dataTransfer:transfer});assert.equal(await page.locator('.sahay-drop-active').count(),1);
  await page.locator('[name=question]').dispatchEvent('dragenter',{dataTransfer:transfer});await page.locator('[name=question]').dispatchEvent('dragleave',{dataTransfer:transfer});assert.equal(await page.locator('.sahay-drop-active').count(),1);
  await page.locator('[name=question]').dispatchEvent('drop',{dataTransfer:transfer});assert.equal(await page.locator('.sahay-drop-active').count(),0);
  assert.equal(await page.evaluate(()=>sahayChat.files.length),2);assert.equal(await page.locator('[name=question]').inputValue(),'Keep this expense draft');assert.match(await page.locator('.chat-error').innerText(),/unsupported file type/);assert.equal(await page.locator('.chat-turn').count(),0);assert.deepEqual(posts,[]);
  await page.getByRole('button',{name:'Enlarge Ask Sahay',exact:true}).click();assert.equal(await page.evaluate(()=>sahayChat.files.length),2);
  const big=await page.evaluateHandle(()=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(6*1024*1024)],'large.pdf'));return dt;});await page.locator('#sahay-chat').dispatchEvent('drop',{dataTransfer:big});assert.equal(await page.evaluate(()=>sahayChat.files.length),2);assert.match(await page.locator('.chat-error').innerText(),/5 MB/);
  await page.evaluate(()=>{sahayChat.pending=true;renderSahayChat();});await page.locator('#sahay-chat').dispatchEvent('drop',{dataTransfer:transfer});assert.equal(await page.evaluate(()=>sahayChat.files.length),2);await page.evaluate(()=>{sahayChat.pending=false;renderSahayChat();});
  await page.getByRole('button',{name:'Remove receipt.pdf',exact:true}).click();assert.equal(await page.evaluate(()=>sahayChat.files.length),1);
  const before=page.url();const prevented=await page.evaluate(()=>{const dt=new DataTransfer();dt.items.add(new File(['x'],'outside.pdf'));return !document.querySelector('#business-header').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));});assert.equal(prevented,true);assert.equal(page.url(),before);assert.equal(await page.evaluate(()=>sahayChat.files.length),1);
  const textPrevented=await page.evaluate(()=>{const dt=new DataTransfer();dt.setData('text/plain','ordinary text');return !document.querySelector('[name=question]').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));});assert.equal(textPrevented,false);
  assert.deepEqual(posts,[]);assert.deepEqual(errors,[]);console.log('Drag/drop passed: mixed files, inline errors, nested highlight, size limit, pending guard, removals, expanded retention, no automatic sending and no browser navigation.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
