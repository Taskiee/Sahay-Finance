/* Multi-item documents keep each stock movement linked to its original posting. */
async function renderMultiDocuments(route, mode, key) {
  const entity = liveWorkspace, hash = location.hash, definition = liveDocumentRoutes[route];
  const current = () => liveWorkspace?.id === entity.id && location.hash === hash;
  workspace.innerHTML = '<div class="panel">Loading records…</div>';
  const { data: snapshot, error } = await liveAuth.client.rpc('sahay_accounting_snapshot', { p_entity: entity.id });
  if (!current()) return;
  if (error) { workspace.innerHTML = '<div class="panel" role="alert">Could not load documents. Please reopen this screen.</div>'; return; }
  liveBooks = snapshot;
  // Older databases retain the single-item editor until Query 11 is applied.
  if (!Array.isArray(snapshot.bundles)) return renderLiveDocuments(route, mode, key);
  const partyName = id => snapshot.parties.find(p => p.id === id)?.name || '—';
  const itemName = id => snapshot.items.find(p => p.id === id)?.name || '—';
  const children = id => snapshot.bundle_lines.filter(l => l.bundle_id === id).map(l => ({
    ...((snapshot.ledger_postings || snapshot.postings).find(p => p.id === l.posting_id)), position: l.position,
  })).sort((a,b) => a.position-b.position);
  const outstanding = rows => rows.filter(p => !p.voided).reduce((sum,p) => sum + liveDocumentRemaining(p,snapshot.postings),0);
  const total = rows => rows.reduce((sum,p) => sum+p.amount,0);
  const bundle = snapshot.bundles.find(b => b.id === key && b.kind === definition.kind);
  if (mode === 'view') {
    if (!bundle) return renderLiveDocuments(route,mode,key);
    const rows = children(key), due = outstanding(rows);
    const origin = snapshot.trade_origins?.find(row => row.bundle_id === key);
    workspace.innerHTML = pageTitle(definition.title,buttonLink(route,'Back to list')) + '<div class="panel"><h2>' + escape(partyName(bundle.party_id)) + '</h2><p>Reference ' + escape(key.slice(0,8)) + '</p>' +
      (origin ? '<p>Created from '+buttonLink(origin.kind+'/view/'+origin.document_id,tradeDocumentKinds[origin.kind].title+' · '+origin.document_id.slice(0,8))+'</p>' : '') +
      dashboardTable(['Item','Quantity','Price/unit','Original amount','Outstanding','Action'],rows.map(p => [escape(itemName(p.item_id)),p.units,booksMoney(p.amount/p.units),booksMoney(p.amount),p.voided?'Reversed':booksMoney(liveDocumentRemaining(p,snapshot.postings)),buttonLink(route+'/view/'+p.id,'View line / correct') + (!p.voided && liveReturnableUnits(p,snapshot.postings)>0 && (snapshot.refund_returns || liveDocumentRemaining(p,snapshot.postings)>0)?' '+buttonLink((route==='invoice'?'sale-return':'purchase-return')+'/new/'+p.id,'Return'):'')])) +
      '<p>Original total · <strong>'+booksMoney(total(rows))+'</strong> · Outstanding · <strong>'+booksMoney(due)+'</strong></p><button id="print-bundle">Print / Save PDF</button>' +
      (due>0?'<form id="bundle-payment"><h3>Record '+(route==='invoice'?'collection':'payment')+'</h3><p>Applied to open lines in order.</p><div class="field-grid"><label>Amount (INR)<input name="amount" type="number" min="0.01" step="0.01" max="'+due/100+'" required></label><label>Payment type<select name="account"><option value="cash">Cash</option><option value="bank">Bank</option></select></label>'+moneyAccountField(snapshot)+'</div><button class="save">Record payment</button><p role="alert" class="error"></p></form>':'')+'</div>';
    loadSahayAttachmentSources(workspace,entity,key,current);
    workspace.querySelector('#print-bundle').onclick = () => printSahayDocument({title:definition.title,reference:key.slice(0,8),business:entity.name,party:partyName(bundle.party_id),date:new Date(bundle.created_at).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'}),total:total(rows),items:rows.map(p=>({name:itemName(p.item_id)+(p.voided?' (reversed)':''),units:p.units,price:booksMoney(p.amount/p.units),amount:booksMoney(p.amount)}))});
    const payment = workspace.querySelector('#bundle-payment');
    if (payment) connectBundleSubmit(payment,'sahay_pay_bundle',entity,route,{ id:key },() => ({id:key,amount:Math.round(Number(payment.elements.amount.value)*100),account:payment.elements.account.value,...moneyAccountChoice(snapshot,payment.elements.account.value,payment.elements.account_id?.value)}),current,() => renderMultiDocuments(route,mode,key),() => Object.fromEntries(new FormData(payment)));
    return;
  }
  if (mode !== 'new') {
    const grouped = new Set(snapshot.bundle_lines.map(l => l.posting_id));
    const records = [...snapshot.bundles.filter(b=>b.kind===definition.kind).map(b=>({...b,rows:children(b.id)})),...snapshot.postings.filter(p=>p.kind===definition.kind&&!grouped.has(p.id)).map(p=>({...p,rows:[p]}))];
    workspace.innerHTML = pageTitle(definition.title,buttonLink(route+'/new','+ '+definition.action,true))+'<div class="panel document-filters"><label>Search party or reference<input id="document-search" type="search"></label></div><div class="panel" id="document-list"></div>';
    const draw = () => { const term=workspace.querySelector('#document-search').value.trim().toLowerCase();
      workspace.querySelector('#document-list').innerHTML = dashboardTable(['Reference','Party','Items','Original total','Outstanding'],records.filter(b=>(partyName(b.party_id)+b.id).toLowerCase().includes(term)).map(b=>[buttonLink(route+'/view/'+b.id,b.id.slice(0,8)),escape(partyName(b.party_id)),b.rows.length,booksMoney(total(b.rows)),booksMoney(outstanding(b.rows))])); };
    workspace.querySelector('#document-search').oninput=draw; draw(); return;
  }
  const storageKey='sahay-bundle/'+entity.id+'/'+route;
  let saved; try { saved=JSON.parse(sessionStorage.getItem(storageKey)); } catch {}
  let lines=saved?.draft?.lines || [{item_id:'',units:1,price:''}];
  workspace.innerHTML='<form id="multi-document-form">'+pageTitle(definition.action,buttonLink(route,'Back to list'))+'<div class="panel field-grid"><label>Party<select name="party_id" required><option value="">Select party</option>'+snapshot.parties.filter(p=>p.kind===definition.party).map(p=>'<option value="'+escape(p.id)+'">'+escape(p.name)+'</option>').join('')+'</select></label><label>Due date<input name="due_date" type="date"></label></div><div class="panel"><p class="muted">Amounts use the tax-free posting model. Stock and all lines are saved together.</p><div id="invoice-lines"></div><button type="button" id="add-invoice-line">+ Add item</button><p class="document-total">Total · <strong id="document-total">—</strong></p></div><div class="panel footer"><p role="alert" class="error"></p><button class="save" id="post-document">Post '+definition.title+'</button></div></form>';
  const form=workspace.querySelector('#multi-document-form');
  if(saved?.draft){form.elements.party_id.value=saved.draft.party_id;form.elements.due_date.value=saved.draft.due_date;}
  const readLines=()=>[...form.querySelectorAll('[data-line]')].map(row=>({item_id:row.querySelector('[data-item]').value,units:Number(row.querySelector('[data-units]').value),price:row.querySelector('[data-price]').value}));
  const draft=()=>({party_id:form.elements.party_id.value,due_date:form.elements.due_date.value,lines:readLines()});
  const payload=()=>{const data=draft(); const converted=data.lines.map(l=>({...l,price:Math.round(Number(l.price)*100)}));
    if(!data.party_id||converted.some(l=>!l.item_id||!Number.isSafeInteger(l.units)||l.units<1||l.units>1000000||!Number.isSafeInteger(l.price)||l.price<=0))throw new Error('Select a party and item, and enter a positive whole quantity and price for each line.');
    const amount=converted.reduce((sum,l)=>sum+l.units*l.price,0);
    if(!Number.isSafeInteger(amount)||amount>1000000000000)throw new Error('Document total is too large.');
    return {kind:definition.kind,party_id:data.party_id,due_date:data.due_date,lines:converted};};
  const preview=()=>{for(const row of form.querySelectorAll('[data-line]')){const units=Number(row.querySelector('[data-units]').value),price=Number(row.querySelector('[data-price]').value),output=row.querySelector('[data-line-amount]');if(output)output.textContent=Number.isSafeInteger(units)&&units>0&&price>0?booksMoney(units*Math.round(price*100)):'—';}try{form.querySelector('#document-total').textContent=booksMoney(payload().lines.reduce((sum,l)=>sum+l.units*l.price,0));}catch{form.querySelector('#document-total').textContent='—';}};
  const draw=()=>{form.querySelector('#invoice-lines').innerHTML=lines.map((line,i)=>'<div class="field-grid" data-line="'+i+'"><label>Item '+(i+1)+'<select data-item required><option value="">Select item</option>'+snapshot.items.map(item=>'<option value="'+escape(item.id)+'" '+(item.id===line.item_id?'selected':'')+'>'+escape(item.name)+' · Stock '+item.units+'</option>').join('')+'</select></label><label>Quantity<input data-units type="number" min="1" max="1000000" step="1" required value="'+escape(String(line.units))+'"></label><label>Price/unit (INR)<input data-price type="number" min="0.01" step="0.01" required value="'+escape(String(line.price))+'"></label><label class="line-amount">Amount (INR)<output data-line-amount>—</output></label><button title="Remove item" aria-label="Remove item" type="button" data-remove="'+i+'" '+(lines.length===1?'disabled':'')+'>×</button></div>').join('');preview();};
  form.querySelector('#add-invoice-line').onclick=()=>{lines=readLines();if(lines.length>=100)return;lines.push({item_id:'',units:1,price:''});draw();};
  form.addEventListener('click',event=>{if(event.target.hasAttribute('data-remove')){lines=readLines();lines.splice(Number(event.target.dataset.remove),1);draw();}});
  form.addEventListener('change',event=>{if(event.target.hasAttribute('data-item')){const item=snapshot.items.find(i=>i.id===event.target.value),row=event.target.closest('[data-line]');if(item){row.querySelector('[data-price]').value=definition.kind==='sale'&&item.sale_price!=null?item.sale_price/100:item.units>0?(item.value_paise/item.units/100).toFixed(2):'';}}preview();});
  form.addEventListener('input',preview); draw();
  connectBundleSubmit(form,'sahay_post_bundle',entity,route,null,payload,current,()=>{location.hash=route;},draft,storageKey);
}

function connectBundleSubmit(form,rpc,entity,route,context,read,current,success,readDraft,storageKey) {
  storageKey=storageKey||'sahay-bundle-payment/'+entity.id+'/'+context.id;
  let pending;try{pending=JSON.parse(sessionStorage.getItem(storageKey));}catch{}
  if(pending?.draft)for(const [name,value] of Object.entries(pending.draft))if(form.elements.namedItem(name))form.elements.namedItem(name).value=value;
  form.addEventListener('submit',async event=>{
    event.preventDefault();const button=form.querySelector('button.save');if(button.disabled)return;
    const errorBox=form.querySelector('[role=alert]');let payload;
    try{payload=read();if(rpc==='sahay_pay_bundle'&&(!Number.isSafeInteger(payload.amount)||payload.amount<=0))throw new Error('Enter a positive payment.');}catch(error){errorBox.textContent=error.message;return;}
    const signature=JSON.stringify(payload);
    if(pending?.signature!==signature)pending={id:crypto.randomUUID(),signature};
    if(readDraft)pending.draft=readDraft();
    try{sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}
    const controls=[...form.querySelectorAll('input,select,button')].map(control=>[control,control.disabled]);controls.forEach(([control])=>control.disabled=true);errorBox.textContent='Saving…';
    try{const {error}=await liveAuth.client.rpc(rpc,{p_entity:entity.id,p_request:pending.id,p_data:payload});if(error)throw error;
      try{sessionStorage.removeItem(storageKey);}catch{}if(current())success();
    }catch(error){if(current())errorBox.textContent=error.message||'Could not save. Try again.';}
    finally{controls.forEach(([control,disabled])=>control.disabled=disabled);}
  });
}
