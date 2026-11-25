function liveReturnableUnits(source, postings) {
  return source.units-postings.filter(row=>row.source_id===source.id&&!row.voided&&['sale_return','purchase_return'].includes(row.kind)).reduce((sum,row)=>sum+row.units,0);
}
function liveReturnSources(snapshot, kind) {
  const sourceKind=kind==='sale_return'?'sale':'purchase';
  const originals=snapshot.postings.filter(p=>p.kind===sourceKind&&!p.voided&&liveReturnableUnits(p,snapshot.postings)>0);
  const groups=new Map();
  for(const source of originals){
    const link=snapshot.bundle_lines?.find(l=>l.posting_id===source.id);
    const bundle=link&&snapshot.bundles?.find(b=>b.id===link.bundle_id&&b.kind===sourceKind);
    const id=bundle?.id||source.id;
    if(!groups.has(id))groups.set(id,{id,party_id:source.party_id,parts:[]});
    groups.get(id).parts.push(source);
  }
  return [...groups.values()];
}
function liveReturnPreview(source, units, snapshot) {
  if(!Number.isSafeInteger(units)||units<1||units>liveReturnableUnits(source,snapshot.postings))throw new Error('Quantity exceeds remaining returnable units.');
  const amount=liveReturnAmount(source,snapshot.postings,units),credit=Math.min(amount,Math.max(liveDocumentRemaining(source,snapshot.postings),0));
  if(amount<1)throw new Error('Choose a quantity with a return value of at least one paisa.');
  return {amount,credit,refund:amount-credit};
}

function renderReturnDocuments(route,mode,key,snapshot){
  const entity=liveWorkspace,hash=location.hash,definition=liveDocumentRoutes[route];
  const current=()=>liveWorkspace?.id===entity.id&&location.hash===hash;
  const partyName=id=>snapshot.parties.find(p=>p.id===id)?.name||'—';
  const itemName=id=>snapshot.items.find(p=>p.id===id)?.name||'—';
  const groups=snapshot.return_documents.filter(d=>d.kind===definition.kind),record=groups.find(d=>d.id===key);
  const ledger=snapshot.ledger_postings||snapshot.postings;
  const children=id=>snapshot.return_lines.filter(l=>l.document_id===id).sort((a,b)=>a.position-b.position).map(l=>ledger.find(p=>p.id===l.posting_id));
  const sum=(rows,field)=>rows.reduce((total,p)=>total+Number(p[field]||0),0);
  const totalCredit=rows=>sum(rows,'amount')-sum(rows,'refund_amount');
  const sourceRoute=definition.kind==='sale_return'?'invoice':'bill';
  if(mode==='view'){
    if(!record)return renderLiveDocuments(route,'line',key);
    const rows=children(record.id),active=rows.filter(p=>!p.voided),source=record.source_bundle_id||record.source_posting_id;
    workspace.innerHTML=pageTitle(definition.title,buttonLink(route,'Back to list'))+'<div class="panel"><h2>'+escape(record.id.slice(0,8))+'</h2><p>'+escape(partyName(record.party_id))+' · '+buttonLink(sourceRoute+'/view/'+source,'Open original '+(sourceRoute==='invoice'?'invoice':'bill'))+'</p>'+
      dashboardTable(['Item','Quantity','Return value','Credit against dues','Refund','Account','Status','Correction'],rows.map(p=>[escape(itemName(p.item_id)),p.units,booksMoney(p.amount),booksMoney(p.amount-(p.refund_amount||0)),booksMoney(p.refund_amount||0),escape(p.refund_account||'—'),p.voided?'Reversed':'Posted',buttonLink(route+'/line/'+p.id,'View line / correct')]))+
      '<p>Original return · <strong>'+booksMoney(sum(rows,'amount'))+'</strong> · Active credit · <strong>'+booksMoney(totalCredit(active))+'</strong> · Active refund · <strong>'+booksMoney(sum(active,'refund_amount'))+'</strong></p><p class="chat-message">'+escape(rows[0]?.return_note||'')+'</p><button id="print-return">Print / Save PDF</button><p>Return and refund are saved together. Reverse a return line to correct both its stock and money movement.</p></div>';
    workspace.querySelector('#print-return').onclick=()=>printSahayDocument({title:definition.title,reference:record.id.slice(0,8),business:entity.name,party:partyName(record.party_id),date:forecastDate(businessDate(new Date(record.created_at))),total:sum(rows,'amount'),notes:'Source '+source.slice(0,8)+'\nCredit against dues: '+booksMoney(totalCredit(active))+'\nRefund: '+booksMoney(sum(active,'refund_amount'))+'\n'+(rows[0]?.return_note||''),items:rows.map(p=>({name:itemName(p.item_id)+(p.voided?' (reversed)':''),units:p.units,price:booksMoney(p.amount/p.units),amount:booksMoney(p.amount)}))});return;
  }
  if(mode!=='new'){
    const grouped=new Set(snapshot.return_lines.map(l=>l.posting_id));
    const records=[...groups.map(d=>({...d,rows:children(d.id)})),...snapshot.postings.filter(p=>p.kind===definition.kind&&!grouped.has(p.id)).map(p=>({...p,rows:[p]}))];
    workspace.innerHTML=pageTitle(definition.title,buttonLink(route+'/new','+ '+definition.action,true))+'<div class="panel"><label>Search party or reference<input id="return-search" type="search"></label></div><div class="panel" id="return-list"></div>';
    const draw=()=>{const term=workspace.querySelector('#return-search').value.trim().toLowerCase();workspace.querySelector('#return-list').innerHTML=dashboardTable(['Reference','Party','Original return','Active credit','Active refund','Status'],records.filter(d=>(partyName(d.party_id)+d.id).toLowerCase().includes(term)).map(d=>{const active=d.rows.filter(p=>!p.voided);return [buttonLink(route+'/view/'+d.id,d.id.slice(0,8)),escape(partyName(d.party_id)),booksMoney(sum(d.rows,'amount')),booksMoney(totalCredit(active)),booksMoney(sum(active,'refund_amount')),active.length===0?'Reversed':active.length<d.rows.length?'Partly reversed':'Posted'];}));};
    workspace.querySelector('#return-search').oninput=draw;draw();return;
  }
  const sources=liveReturnSources(snapshot,definition.kind),storageKey='sahay-returns/'+entity.id+'/'+route+'/'+(key||'new');
  let pending;try{pending=JSON.parse(sessionStorage.getItem(storageKey));}catch{}
  const initial=sources.find(s=>s.id===pending?.fields?.source_id)||sources.find(s=>s.id===key||s.parts.some(p=>p.id===key));
  workspace.innerHTML='<form id="return-form">'+pageTitle(definition.action,buttonLink(route,'Back to list'))+'<div class="panel"><label class="return-source">Original '+(sourceRoute==='invoice'?'invoice':'bill')+'<select name="source_id" required><option value="">Select original document</option>'+sources.map(s=>'<option value="'+escape(s.id)+'">'+escape(s.id.slice(0,8)+' · '+partyName(s.party_id))+'</option>').join('')+'</select></label><p>Choose quantities from the original document. Credit reduces each line’s unpaid balance first; the rest is refunded immediately.</p><div id="return-items"></div><div class="field-grid"><label>Refund account<select name="refund_account"><option value="cash">Cash</option><option value="bank">Bank</option></select></label>'+moneyAccountField(snapshot,"refund_account_id")+'<label>Reason / note<textarea name="note" maxlength="300"></textarea></label></div><div class="return-summary"><div>Return value<strong id="return-value">—</strong></div><div>Credit against dues<strong id="return-credit">—</strong></div><div>Refund<strong id="return-refund">—</strong></div></div><p id="refund-funds" class="muted"></p><p role="alert" class="error"></p></div><div class="panel footer"><button class="save">Post return</button></div></form>';
  const form=workspace.querySelector('#return-form');form.elements.source_id.value=initial?.id||'';form.elements.refund_account.value=pending?.fields?.refund_account||(settings.defaultAccount==='bank'?'bank':'cash');form.elements.note.value=pending?.fields?.note||'';if(form.elements.refund_account_id&&pending?.fields?.refund_account==='bank'&&pending.fields.refund_account_id)form.elements.refund_account_id.value=pending.fields.refund_account_id;
  const syncRefundAccount=()=>{const bank=form.elements.refund_account_id;if(bank)bank.disabled=form.elements.refund_account.value!=='bank';};
  syncRefundAccount();
  const selected=()=>sources.find(s=>s.id===form.elements.source_id.value);
  const read=()=>({kind:definition.kind,source_id:form.elements.source_id.value,refund_account:form.elements.refund_account.value,...(snapshot.money_accounts?{refund_account_id:moneyAccountChoice(snapshot,form.elements.refund_account.value,form.elements.refund_account_id?.value).account_id}:{}),note:form.elements.note.value,
    lines:[...form.querySelectorAll('[data-return-source]')].map(input=>({source_id:input.dataset.returnSource,units:Number(input.value)}))});
  const preview=()=>{try{const data=read(),source=selected();if(!source)throw new Error('Select the original document.');if(data.lines.some(l=>!Number.isSafeInteger(l.units)||l.units<0))throw new Error('Enter whole quantities.');
    const lines=data.lines.filter(l=>l.units>0);if(!lines.length)throw new Error('Select at least one return quantity.');
    const values=lines.map(l=>liveReturnPreview(source.parts.find(p=>p.id===l.source_id),l.units,snapshot));
    const total=field=>values.reduce((sum,row)=>sum+row[field],0);form.querySelector('#return-value').textContent=booksMoney(total('amount'));form.querySelector('#return-credit').textContent=booksMoney(total('credit'));form.querySelector('#return-refund').textContent=booksMoney(total('refund'));
    form.querySelector('#refund-funds').textContent=total('refund')>0?(definition.kind==='sale_return'?'Refund paid from ':'Refund received into ')+data.refund_account+'. Posted account balance: '+booksMoney(snapshot.money_accounts?.find(a=>a.id===data.refund_account_id)?.balance??snapshot.balances[data.refund_account]??0):'No money movement is needed for this return.';
    return {...data,lines};
  }catch(error){for(const id of ['return-value','return-credit','return-refund'])form.querySelector('#'+id).textContent='—';form.querySelector('#refund-funds').textContent='';throw error;}};
  const draw=()=>{const source=selected();form.querySelector('#return-items').innerHTML=source?dashboardTable(['Item','Returnable units','Unpaid balance','Return quantity'],source.parts.map(p=>[escape(itemName(p.item_id)),liveReturnableUnits(p,snapshot.postings),booksMoney(liveDocumentRemaining(p,snapshot.postings)),'<input aria-label="Return quantity for '+escape(itemName(p.item_id))+'" data-return-source="'+escape(p.id)+'" type="number" step="1" min="0" max="'+liveReturnableUnits(p,snapshot.postings)+'" value="0" required>'])):'<p>Select an original invoice or bill. Fully settled documents remain returnable until all their units are returned.</p>';try{preview();}catch{}};
  draw();if(pending?.fields?.lines){for(const line of pending.fields.lines){const input=[...form.querySelectorAll('[data-return-source]')].find(i=>i.dataset.returnSource===line.source_id);if(input)input.value=line.units;}}else if(key&&(key!==initial?.id||initial?.parts.length===1)){const input=[...form.querySelectorAll('[data-return-source]')].find(i=>i.dataset.returnSource===key);if(input)input.value=1;}
  try{preview();}catch{}
  form.elements.source_id.onchange=draw;form.addEventListener('input',()=>{try{preview();}catch{}});form.elements.refund_account.onchange=()=>{syncRefundAccount();try{preview();}catch{}};
  form.addEventListener('submit',async event=>{
    event.preventDefault();const button=form.querySelector('button.save');if(button.disabled)return;const error=form.querySelector('[role=alert]');let data;
    try{data=preview();}catch(failure){error.textContent=failure.message;return;}
    const signature=JSON.stringify(data);if(pending?.signature!==signature)pending={id:crypto.randomUUID(),signature,fields:data};
    try{sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}
    const controls=[...form.querySelectorAll('input,select,textarea,button')];controls.forEach(c=>c.disabled=true);error.textContent='Posting return and refund…';
    try{const {data:id,error:failure}=await liveAuth.client.rpc('sahay_post_returns',{p_entity:entity.id,p_request:pending.id,p_data:data});if(failure)throw failure;try{sessionStorage.removeItem(storageKey);}catch{}if(current())location.hash=route+'/view/'+id;
    }catch(failure){if(current())error.textContent=failure.message||'Could not post return. Try again.';}finally{controls.forEach(c=>c.disabled=false);syncRefundAccount();}
  });
}
