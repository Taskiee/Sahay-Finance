function stockAdjustmentPayload(snapshot,fields){
 const item=snapshot.items.find(i=>i.id===fields.item_id),units=Number(fields.units),kind=fields.kind;
 if(!item)throw new Error('Select an item.');
 if(!['stock_opening','stock_loss'].includes(kind)||!Number.isSafeInteger(units)||units<1||units>1000000)throw new Error('Enter a positive whole quantity.');
 const reason=fields.reason.trim();if(reason.length<3||reason.length>300)throw new Error('Enter a reason of 3 to 300 characters.');
 const payload={kind,item_id:item.id,units,reason,expected_units:item.units,expected_value:Number(item.value_paise)};
 if(kind==='stock_opening'){
  if(item.units!==0||Number(item.value_paise)!==0||snapshot.postings.some(p=>p.item_id===item.id&&!p.voided&&p.kind!=='reversal'))throw new Error('Opening stock is available only before active stock transactions.');
  payload.unit_cost=Math.round(Number(fields.unit_cost)*100);if(!Number.isSafeInteger(payload.unit_cost)||payload.unit_cost<0)throw new Error('Enter a valid opening unit cost.');
 }else if(units>item.units)throw new Error('Loss exceeds available stock.');
 const value=kind==='stock_opening'?units*payload.unit_cost:Math.round(Number(item.value_paise)*units/item.units);
 if(!Number.isSafeInteger(value)||value>1000000000000)throw new Error('Stock value is too large.');
 return {payload,value};
}
async function renderStockWorkspace(mode,key){
 const entity=liveWorkspace,hash=location.hash,current=()=>liveWorkspace?.id===entity.id&&location.hash===hash;
 workspace.innerHTML='<div class="panel">Loading stock records…</div>';
 const {data:snapshot,error}=await liveAuth.client.rpc('sahay_accounting_snapshot',{p_entity:entity.id});if(!current())return;
 if(error||!snapshot.stock_adjustments){workspace.innerHTML='<div class="panel">Stock tools are unavailable. Apply Query 16, then reopen this screen.</div>';return;}
 liveBooks=snapshot;const ledger=snapshot.ledger_postings||snapshot.postings;
 const rows=ledger.filter(p=>['stock_opening','stock_loss'].includes(p.kind));const name=id=>snapshot.items.find(i=>i.id===id)?.name||'Unknown item';
 if(mode==='stock-view'){
  const record=rows.find(p=>p.id===key);if(!record){location.hash='items/stock';return;}
  workspace.innerHTML=pageTitle('Stock adjustment',buttonLink('items/stock','Back to stock tools'))+'<div class="panel"><h2>'+escape(name(record.item_id))+'</h2>'+table(['Reference','Action','Date','Quantity','Value','Status'],[[record.id.slice(0,8),postingKinds[record.kind],businessDate(new Date(record.created_at)),record.units,booksMoney(record.amount),record.voided?'Reversed':'Posted']])+'<p class="chat-message">'+escape(record.stock_reason)+'</p>'+
    (!record.voided?'<form id="stock-reversal"><label>Reason for correction<input name="reason" required minlength="3" maxlength="300"></label><p>Reversal restores the original ledger and stock movement, subject to current stock and carrying-cost checks.</p><button class="save">Reverse adjustment</button><p role="alert" class="error"></p></form>':'<p>'+buttonLink('reports/Correction%20History','View correction history')+'</p>')+'</div>';
  workspace.querySelector('#stock-reversal')?.addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('button');if(button.disabled)return;button.disabled=true;
    try{const {error}=await liveAuth.client.rpc('sahay_void_posting',{p_entity:entity.id,p_posting:record.id,p_reason:form.elements.reason.value.trim()});if(error)throw error;if(current())renderStockWorkspace(mode,key);}catch(error){if(current())form.querySelector('[role=alert]').textContent=error.message||'Could not reverse. Try again.';}finally{button.disabled=false;}});return;
 }
 const storageKey='sahay-stock/'+entity.id;let pending;try{pending=JSON.parse(sessionStorage.getItem(storageKey));}catch{}
 const committed=snapshot.stock_requests?.find(p=>p.request_id===pending?.id);
 if(committed){try{sessionStorage.removeItem(storageKey);}catch{}location.hash='items/stock-view/'+committed.id;return;}
 workspace.innerHTML=pageTitle('Inventory Management',buttonLink('items','Back to items'))+'<form class="panel" id="stock-adjustment-form"><div class="field-grid"><label>Item<select name="item_id" required><option value="">Select item</option>'+snapshot.items.map(i=>'<option value="'+escape(i.id)+'">'+escape(i.name)+' · Stock '+i.units+'</option>').join('')+'</select></label><label>Action<select name="kind"><option value="stock_opening">Opening stock</option><option value="stock_loss">Stock loss / damage</option></select></label><label>Quantity<input name="units" type="number" min="1" max="1000000" step="1" required></label><label id="stock-cost-field">Unit cost (INR)<input name="unit_cost" type="number" min="0" step="0.01" required></label></div><label>Reason<input name="reason" required minlength="3" maxlength="300"></label><p>Opening stock records initial quantity and cost against opening equity. Stock loss reduces inventory and records an expense at carrying cost. No cash movement is created.</p><p>Value · <strong id="stock-adjustment-value">—</strong></p><button class="save">Post stock adjustment</button><p role="alert" class="error"></p></form><div class="panel"><h2>Adjustment history</h2>'+dashboardTable(['Reference','Item','Action','Date','Quantity','Value','Status'],rows.map(p=>[buttonLink('items/stock-view/'+p.id,p.id.slice(0,8)),escape(name(p.item_id)),escape(postingKinds[p.kind]),forecastDate(businessDate(new Date(p.created_at))),p.units,booksMoney(p.amount),p.voided?'Reversed':'Posted']))+'<p>'+buttonLink('reports/Stock%20Movement','Open full stock movement report')+'</p></div>';
 const form=workspace.querySelector('#stock-adjustment-form');if(snapshot.items.some(i=>i.id===key))form.elements.item_id.value=key;
 if(pending?.fields)for(const [field,value]of Object.entries(pending.fields))if(form.elements[field])form.elements[field].value=value;
 const preview=()=>{const opening=form.elements.kind.value==='stock_opening';form.querySelector('#stock-cost-field').hidden=!opening;form.querySelector('#stock-cost-field').style.display=opening?'':'none';form.elements.unit_cost.disabled=!opening;form.elements.unit_cost.required=opening;
  try{form.querySelector('#stock-adjustment-value').textContent=booksMoney(stockAdjustmentPayload(snapshot,Object.fromEntries(new FormData(form))).value);}catch{form.querySelector('#stock-adjustment-value').textContent='—';}};
 form.addEventListener('input',preview);form.addEventListener('change',preview);preview();
 form.addEventListener('submit',async event=>{event.preventDefault();const button=form.querySelector('button.save');if(button.disabled)return;let data;const errorBox=form.querySelector('[role=alert]');
  try{data=stockAdjustmentPayload(snapshot,Object.fromEntries(new FormData(form))).payload;}catch(error){errorBox.textContent=error.message;return;}
  const signature=JSON.stringify(data);if(pending?.signature!==signature)pending={id:crypto.randomUUID(),signature,fields:Object.fromEntries(new FormData(form))};try{sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}
  const controls=[...form.querySelectorAll('input,select,button')].map(c=>[c,c.disabled]);controls.forEach(([c])=>c.disabled=true);errorBox.textContent='Saving stock adjustment…';
  try{const {data:id,error}=await liveAuth.client.rpc('sahay_stock',{p_entity:entity.id,p_request:pending.id,p_data:data});if(error)throw error;try{sessionStorage.removeItem(storageKey);}catch{}if(current())location.hash='items/stock-view/'+id;
  }catch(error){if(current())errorBox.textContent=error.message||'Save failed. Try again.';}finally{controls.forEach(([c,disabled])=>c.disabled=disabled);}
 });
}
