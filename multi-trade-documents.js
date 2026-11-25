/* Quantity conversions are separate from stock postings: only invoices/bills move stock. */
function tradeProgress(document, snapshot) {
  const lines = snapshot.trade_lines.filter(line => line.document_id === document.id);
  const legacy = Boolean(document.converted_document_id || document.converted_posting_id);
  const quantities = lines.map(line => ({...line, converted: legacy ? line.units : snapshot.allocations.filter(a => a.document_id === document.id && a.position === line.position).reduce((sum,a) => sum+a.units,0)})).sort((a,b)=>a.position-b.position);
  const ordered = quantities.reduce((sum,line)=>sum+line.units,0), used = quantities.reduce((sum,line)=>sum+line.converted,0);
  return {lines:quantities, ordered, used, status:used===0?'Pending':used===ordered?'Completed':'Partially completed'};
}

function renderMultiTradeDocuments(route, mode, key, snapshot) {
  const entity=liveWorkspace, hash=location.hash, definition=tradeDocumentKinds[route];
  const current=()=>liveWorkspace?.id===entity.id&&location.hash===hash;
  const docs=snapshot.documents.filter(d=>d.kind===route), doc=docs.find(d=>d.id===key);
  const partyName=id=>snapshot.parties.find(p=>p.id===id)?.name||'Unknown party';
  const itemName=id=>snapshot.items.find(p=>p.id===id)?.name||'Unknown item';
  const amount=d=>tradeProgress(d,snapshot).lines.reduce((sum,l)=>sum+l.units*l.unit_price,0);
  if(mode==='view'&&doc){
    const progress=tradeProgress(doc,snapshot), remaining=progress.lines.some(l=>l.units>l.converted);
    const source=snapshot.documents.find(d=>d.id===doc.source_id);
    const history=snapshot.fulfilments.filter(f=>f.document_id===doc.id).map(f=>{
      const target=snapshot.documents.find(d=>d.id===f.target_document_id);
      const targetRoute=target?.kind||(route==='purchase-order'?'bill':'invoice');
      const id=f.target_document_id||f.target_bundle_id;
      return [buttonLink(targetRoute+'/view/'+id,id.slice(0,8)),escape(tradeDocumentKinds[targetRoute]?.title||(targetRoute==='bill'?'Purchase Bill':'Sales Invoice')),snapshot.allocations.filter(a=>a.fulfilment_id===f.id).reduce((sum,a)=>sum+a.units,0)];
    });
    if(doc.converted_document_id||doc.converted_posting_id){const id=doc.converted_document_id||doc.converted_posting_id;history.push([buttonLink((doc.converted_document_id?'sale-order':route==='purchase-order'?'bill':'invoice')+'/view/'+id,id.slice(0,8)),'Earlier conversion',progress.used]);}
    workspace.innerHTML=pageTitle(definition.title,buttonLink(route,'Back to list'))+'<div class="panel"><h2>'+escape(doc.id.slice(0,8))+'</h2><p>'+escape(partyName(doc.party_id))+' · '+forecastDate(doc.document_date)+' · <strong>'+progress.status+'</strong></p>'+
      (source?'<p>Created from '+buttonLink(source.kind+'/view/'+source.id,tradeDocumentKinds[source.kind].title+' · '+source.id.slice(0,8))+'</p>':'')+
      dashboardTable(['Item','Quantity','Price/unit','Amount','Converted','Remaining'],progress.lines.map(l=>[escape(itemName(l.item_id)),l.units,booksMoney(l.unit_price),booksMoney(l.units*l.unit_price),l.converted,l.units-l.converted]))+
      '<p>Total · <strong>'+booksMoney(amount(doc))+'</strong> · Due date · '+(doc.due_date?forecastDate(doc.due_date):'Unspecified')+'</p><p class="chat-message">'+escape(doc.notes)+'</p><div class="filters">'+
      (progress.used===0&&!doc.source_id?buttonLink(route+'/edit/'+doc.id,'Edit'):'')+' <button id="print-trade">Print / Save PDF</button></div>'+
      (route==='challan'?'<p class="muted">Saving or converting an order to a challan does not move stock. Stock moves when this challan is invoiced.</p>':'')+
      (route==='purchase-order'?'<p class="muted">Receive and bill together: converting quantities to a purchase bill adds those units to stock.</p>':'')+
      (route==='sale-order'?'<p class="muted">Converted quantities include units sent directly to invoices or allocated to challans. Open each challan to invoice its allocated units.</p>':'')+
      (remaining?'<form id="trade-conversion"><h3>'+(route==='estimate'?'Convert quotation':'Convert remaining quantities')+'</h3><label>Destination<select name="target">'+(route==='estimate'?'<option value="sale-order">Sale Order</option>':route==='purchase-order'?'<option value="bill">Purchase Bill</option>':'<option value="invoice">Sales Invoice</option>'+(route==='sale-order'?'<option value="challan">Delivery Challan</option>':''))+'</select></label>'+dashboardTable(['Item','Remaining','Quantity to convert'],progress.lines.filter(l=>l.units>l.converted).map(l=>[escape(itemName(l.item_id)),l.units-l.converted,'<input aria-label="Quantity to convert for line '+l.position+'" data-convert-position="'+l.position+'" type="number" min="0" max="'+(l.units-l.converted)+'" step="1" required value="'+(l.units-l.converted)+'" '+(route==='estimate'?'readonly':'')+'>']))+'<p>Use 0 to leave a line for later. '+(route==='estimate'?'Quotations transfer in full to a sale order.':'')+'</p><button class="save" id="convert-trade">Create linked document</button><p role="alert" class="error"></p></form>':'<p>All quantities have been converted. Corrections and returns retain this conversion history.</p>')+
      '<h3>Linked documents</h3>'+(history.length?dashboardTable(['Reference','Document','Units converted'],history):'<p>No conversions yet.</p>')+'</div>';
    workspace.querySelector('#print-trade').onclick=()=>printSahayDocument({title:definition.title,reference:doc.id.slice(0,8),business:entity.name,party:partyName(doc.party_id),date:forecastDate(doc.document_date),notes:doc.notes,total:amount(doc),items:progress.lines.map(l=>({name:itemName(l.item_id),units:l.units,price:booksMoney(l.unit_price),amount:booksMoney(l.units*l.unit_price)}))});
    const form=workspace.querySelector('#trade-conversion');
    if(form){
      const pendingKey='sahay-trade-conversion/'+entity.id+'/'+doc.id;
      let pending;try{pending=JSON.parse(sessionStorage.getItem(pendingKey));}catch{}
      if(pending?.fields){form.elements.target.value=pending.fields.target;for(const line of pending.fields.lines){const input=form.querySelector('[data-convert-position="'+line.position+'"]');if(input)input.value=line.units;}}
      form.addEventListener('submit',async event=>{
        event.preventDefault();const button=form.querySelector('button.save');if(button.disabled)return;
        const lines=[...form.querySelectorAll('[data-convert-position]')].map(input=>({position:Number(input.dataset.convertPosition),units:Number(input.value)}));
        const error=form.querySelector('[role=alert]');
        if(lines.some(l=>!Number.isSafeInteger(l.units)||l.units<0)||!lines.some(l=>l.units>0)){error.textContent='Enter a positive whole quantity for at least one line.';return;}
        const fields={target:form.elements.target.value,lines:lines.filter(l=>l.units>0)},signature=JSON.stringify(fields);
        if(pending?.signature!==signature)pending={id:crypto.randomUUID(),signature,fields};
        try{sessionStorage.setItem(pendingKey,JSON.stringify(pending));}catch{}
        const controls=[...form.querySelectorAll('input,select,button')];controls.forEach(c=>c.disabled=true);error.textContent='Creating linked document…';
        try{const {data,error:failure}=await liveAuth.client.rpc('sahay_fulfil_document',{p_entity:entity.id,p_request:pending.id,p_document:doc.id,p_target:fields.target,p_lines:fields.lines});if(failure)throw failure;
          try{sessionStorage.removeItem(pendingKey);}catch{}if(current())location.hash=data.route+'/view/'+data.id;
        }catch(failure){if(current())error.textContent=failure.message||'Conversion failed. Try again.';}
        finally{controls.forEach(c=>c.disabled=false);}
      });
    }
    return;
  }
  if(mode==='new'||mode==='edit'){
    if(mode==='edit'&&(!doc||tradeProgress(doc,snapshot).used>0||doc.source_id)){location.hash=route;return;}
    const pendingKey='sahay-multi-trade/'+entity.id+'/'+route+'/'+(doc?.id||'new');
    let pending;try{pending=JSON.parse(sessionStorage.getItem(pendingKey));}catch{}
    const initial=pending?.fields||{party_id:doc?.party_id||'',date:doc?.document_date||businessDate(),due:doc?.due_date||'',notes:doc?.notes||'',lines:doc?tradeProgress(doc,snapshot).lines.map(l=>({item_id:l.item_id,units:l.units,price:l.unit_price/100})):[{item_id:'',units:1,price:''}]};
    let lines=initial.lines;const id=doc?.id||pending?.id||crypto.randomUUID();
    workspace.innerHTML='<form id="multi-trade-form">'+pageTitle((doc?'Edit ':'Add ')+definition.title,buttonLink(route,'Back to list'))+'<div class="panel field-grid"><label>Party<select name="party_id" required><option value="">Choose party</option>'+snapshot.parties.filter(p=>p.kind===(route==='purchase-order'?'supplier':'customer')).map(p=>'<option value="'+escape(p.id)+'">'+escape(p.name)+'</option>').join('')+'</select></label><label>Document date<input name="date" type="date" required></label><label>Due date<input name="due" type="date"></label></div><div class="panel"><p class="muted">Tax-free document. Saving leaves stock and accounting balances unchanged.</p><div id="trade-lines"></div><button id="add-trade-line" type="button">+ Add item</button><label class="document-notes">Notes<textarea name="notes" maxlength="300"></textarea></label><p class="document-total">Total · <strong id="trade-total">—</strong></p><p role="alert" class="error"></p></div><div class="panel footer"><button class="save">Save document</button></div></form>';
    const form=workspace.querySelector('#multi-trade-form');for(const name of ['party_id','date','due','notes'])form.elements[name].value=initial[name];
    const readLines=()=>[...form.querySelectorAll('[data-trade-line]')].map(row=>({item_id:row.querySelector('[data-item]').value,units:Number(row.querySelector('[data-units]').value),price:row.querySelector('[data-price]').value}));
    const read=()=>({party_id:form.elements.party_id.value,date:form.elements.date.value,due:form.elements.due.value,notes:form.elements.notes.value,lines:readLines()});
    const payload=()=>{const fields=read(),converted=fields.lines.map(l=>({item_id:l.item_id,units:l.units,unit_price:Math.round(Number(l.price)*100)}));
      if(!fields.party_id||converted.some(l=>!l.item_id||!Number.isSafeInteger(l.units)||l.units<1||l.units>1000000||!Number.isSafeInteger(l.unit_price)||l.unit_price<=0))throw new Error('Select items and enter a positive whole quantity and price for each line.');
      const total=converted.reduce((sum,l)=>sum+l.units*l.unit_price,0);if(!Number.isSafeInteger(total)||total>1000000000000)throw new Error('Document total is too large.');
      return {...fields,id,version:doc?.version||0,kind:route,lines:converted};};
    const preview=()=>{for(const row of form.querySelectorAll('[data-trade-line]')){const units=Number(row.querySelector('[data-units]').value),price=Number(row.querySelector('[data-price]').value),output=row.querySelector('[data-line-amount]');if(output)output.textContent=Number.isSafeInteger(units)&&units>0&&price>0?booksMoney(units*Math.round(price*100)):'—';}try{form.querySelector('#trade-total').textContent=booksMoney(payload().lines.reduce((sum,l)=>sum+l.units*l.unit_price,0));}catch{form.querySelector('#trade-total').textContent='—';}};
    const draw=()=>{form.querySelector('#trade-lines').innerHTML=lines.map((line,i)=>'<div class="field-grid" data-trade-line><label>Item '+(i+1)+'<select data-item required><option value="">Select item</option>'+snapshot.items.map(item=>'<option value="'+escape(item.id)+'" '+(item.id===line.item_id?'selected':'')+'>'+escape(item.name)+'</option>').join('')+'</select></label><label>Quantity<input data-units type="number" min="1" max="1000000" step="1" required value="'+escape(String(line.units))+'"></label><label>Price/unit (INR)<input data-price type="number" min="0.01" step="0.01" required value="'+escape(String(line.price))+'"></label><label class="line-amount">Amount (INR)<output data-line-amount>—</output></label><button title="Remove item" aria-label="Remove item" type="button" data-remove-trade="'+i+'" '+(lines.length===1?'disabled':'')+'>×</button></div>').join('');preview();};
    form.querySelector('#add-trade-line').onclick=()=>{lines=readLines();if(lines.length>=100)return;lines.push({item_id:'',units:1,price:''});draw();};
    form.addEventListener('click',event=>{if(event.target.hasAttribute('data-remove-trade')){lines=readLines();lines.splice(Number(event.target.dataset.removeTrade),1);draw();}});
    form.addEventListener('change',event=>{if(event.target.hasAttribute('data-item')){const item=snapshot.items.find(i=>i.id===event.target.value);if(item){const price=route!=='purchase-order'&&item.sale_price!=null?item.sale_price/100:item.units>0?(item.value_paise/item.units/100).toFixed(2):'';event.target.closest('[data-trade-line]').querySelector('[data-price]').value=price;}}preview();});
    form.addEventListener('input',preview);draw();
    form.addEventListener('submit',async event=>{
      event.preventDefault();const button=form.querySelector('button.save');if(button.disabled)return;
      const error=form.querySelector('[role=alert]');let data;try{data=payload();}catch(failure){error.textContent=failure.message;return;}
      try{sessionStorage.setItem(pendingKey,JSON.stringify({id,fields:read()}));}catch{}
      const controls=[...form.querySelectorAll('input,select,textarea,button')].map(c=>[c,c.disabled]);controls.forEach(([c])=>c.disabled=true);error.textContent='Saving…';
      try{const {error:failure}=await liveAuth.client.rpc('sahay_save_document',{p_entity:entity.id,p_data:data});if(failure)throw failure;try{sessionStorage.removeItem(pendingKey);}catch{}if(current())location.hash=route+'/view/'+id;
      }catch(failure){if(current())error.textContent=failure.message||'Save failed. Try again.';}finally{controls.forEach(([c,disabled])=>c.disabled=disabled);}
    });return;
  }
  workspace.innerHTML=pageTitle(definition.title,buttonLink(route+'/new','+ Add '+definition.title,true))+'<div class="panel filters"><label>Search party or reference<input id="trade-search" type="search"></label><label>Status<select id="trade-status"><option>All</option><option>Pending</option><option>Partially completed</option><option>Completed</option></select></label></div><div class="panel" id="trade-list"></div>';
  const draw=()=>{const query=workspace.querySelector('#trade-search').value.toLowerCase().trim(),status=workspace.querySelector('#trade-status').value;
    const rows=docs.filter(d=>(partyName(d.party_id)+d.id).toLowerCase().includes(query)).map(d=>({doc:d,progress:tradeProgress(d,snapshot)})).filter(({progress})=>status==='All'||status===progress.status);
    workspace.querySelector('#trade-list').innerHTML=rows.length?dashboardTable(['Reference','Party','Date','Amount','Converted / Total units','Status'],rows.map(({doc:d,progress:p})=>[buttonLink(route+'/view/'+d.id,d.id.slice(0,8)),escape(partyName(d.party_id)),forecastDate(d.document_date),booksMoney(amount(d)),p.used+' / '+p.ordered,p.status])):'<div class="screen-empty"><strong>'+ (docs.length?'No matching documents.':'No '+escape(definition.title.toLowerCase())+' documents yet.')+'</strong><p>'+(docs.length?'Try another search or status.':'Use + Add '+escape(definition.title)+' above to create one.')+'</p></div>';};
  workspace.querySelector('#trade-search').oninput=draw;workspace.querySelector('#trade-status').onchange=draw;draw();
}
