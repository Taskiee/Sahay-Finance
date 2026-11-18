const tradeDocumentKinds = {
  estimate: { title: "Estimate/Quotation", next: "Sale Order" },
  proforma: { title: "Proforma Invoice", next: "Sales Invoice" },
  "sale-order": { title: "Sale Order", next: "Sales Invoice" },
  challan: { title: "Delivery Challan", next: "Sales Invoice" },
  "purchase-order": { title: "Purchase Order", next: "Purchase Bill" },
};

function printSahayDocument({ title, reference, business, party, date, items, total, notes }) {
  const frame = document.createElement("iframe");
  frame.title = "Document print preview";
  frame.style.cssText = "position:fixed;width:1px;height:1px;bottom:0;right:0;border:0";
  frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><title>' + escape(title) +
    '</title><style>body{font:14px system-ui;color:#172238;padding:28px}table{width:100%;border-collapse:collapse}td,th{padding:10px;border:1px solid #b4bfce;text-align:left}h1{font-size:25px}.total{text-align:right;font-size:18px}p{white-space:pre-wrap}@page{size:A4;margin:12mm}</style></head><body>' +
    '<h1>' + escape(title) + '</h1><h2>' + escape(business) + '</h2><p>Reference · ' + escape(reference) + '</p><p>Party · ' + escape(party) +
    '</p><p>Date · ' + escape(date) + '</p><table><thead><tr><th>Item</th><th>Quantity</th><th>Price/unit</th><th>Amount</th></tr></thead><tbody>' +
    items.map(item => '<tr><td>' + escape(item.name) + '</td><td>' + escape(item.units) + '</td><td>' + escape(item.price) + '</td><td>' + escape(item.amount) + '</td></tr>').join("") +
    '</tbody></table><p class="total">Total · ' + escape(booksMoney(total)) + '</p><p>' + escape(notes || "") + '</p><p>Tax-free document</p></body></html>';
  frame.onload = () => {
    frame.contentWindow.addEventListener("afterprint", () => frame.remove(), { once: true });
    frame.contentWindow.focus();
    frame.contentWindow.print();
  };
  document.body.append(frame);
}

async function renderTradeDocuments(route, mode, key) {
  const entity = liveWorkspace, hash = location.hash;
  const current = () => location.hash === hash && liveWorkspace?.id === entity.id;
  const definition = tradeDocumentKinds[route];
  workspace.innerHTML = '<div class="panel">Loading documents…</div>';
  const { data: snapshot, error } = await liveAuth.client.rpc("sahay_document_snapshot", { p_entity: entity.id });
  if (!current()) return;
  if (error) {
    workspace.innerHTML = '<div class="panel"><p role="alert">Saved documents are unavailable. Apply Query 8 to enable this workflow.</p><button id="trade-retry">Try again</button></div>';
    workspace.querySelector("#trade-retry").addEventListener("click", () => renderTradeDocuments(route, mode, key));
    return;
  }
  liveBooks = snapshot;
  if (Array.isArray(snapshot.trade_lines)) return renderMultiTradeDocuments(route, mode, key, snapshot);
  const docs = snapshot.documents.filter(doc => doc.kind === route);
  const doc = docs.find(row => row.id === key);
  const partyName = id => snapshot.parties.find(row => row.id === id)?.name || "Unknown party";
  const itemName = id => snapshot.items.find(row => row.id === id)?.name || "Unknown item";
  const converted = record => record.converted_posting_id || record.converted_document_id;
  const destination = record => record.converted_document_id ? "sale-order/view/" + record.converted_document_id
    : (route === "purchase-order" ? "bill" : "invoice") + "/view/" + record.converted_posting_id;
  if (mode === "view" && doc) {
    workspace.innerHTML = pageTitle(definition.title, buttonLink(route, "Back to list")) +
      '<div class="panel"><h2>' + escape(doc.id.slice(0,8)) + '</h2><p>' + escape(partyName(doc.party_id)) +
      ' · ' + forecastDate(doc.document_date) + '</p>' + table(["Item","Quantity","Price/unit","Amount"],
        [[itemName(doc.item_id),doc.units,booksMoney(doc.unit_price),booksMoney(doc.units*doc.unit_price)]]) +
      '<p>Due date · ' + (doc.due_date ? forecastDate(doc.due_date) : "Unspecified") + '</p><p class="chat-message">' + escape(doc.notes) + '</p><div class="filters">' +
      (converted(doc) ? buttonLink(destination(doc),"Open converted document") : buttonLink(route+"/edit/"+doc.id,"Edit") +
        ' <button class="primary" id="convert-trade">Convert to ' + definition.next + '</button>') +
      ' <button id="print-trade">Print / Save PDF</button></div><p role="alert" class="error"></p>' +
      (route === "challan" ? '<p class="muted">Stock moves when the linked invoice is posted.</p>' : "") + '</div>';
    workspace.querySelector("#print-trade").addEventListener("click", () => printSahayDocument({
      title: definition.title, reference: doc.id.slice(0,8), business: entity.name, party: partyName(doc.party_id),
      date: forecastDate(doc.document_date), notes: doc.notes, total:doc.units*doc.unit_price,
      items:[{name:itemName(doc.item_id),units:doc.units,price:booksMoney(doc.unit_price),amount:booksMoney(doc.units*doc.unit_price)}],
    }));
    const button = workspace.querySelector("#convert-trade");
    button?.addEventListener("click", async () => {
      if (button.disabled) return;
      button.disabled = true;
      try {
        const { data, error } = await liveAuth.client.rpc("sahay_convert_document", {p_entity:entity.id,p_document:doc.id});
        if(error) throw error;
        if(current())location.hash=data.route+"/view/"+data.id;
      } catch(error) { if(current())workspace.querySelector("[role=alert]").textContent=error.message||"Conversion failed. Try again."; }
      finally {button.disabled=false;}
    });
    return;
  }
  if (mode === "new" || mode === "edit") {
    if (mode === "edit" && (!doc || converted(doc))) {location.hash=route;return;}
    const input = (label,name,value,type="text",rules="") => '<label>'+label+'<input name="'+name+'" value="'+escape(value??"")+'" type="'+type+'" '+rules+'></label>';
    const select = (label,name,rows,value) => '<label>'+label+'<select name="'+name+'" required><option value="">Choose '+label.toLowerCase()+'</option>'+
      rows.map(row=>'<option value="'+row.id+'" '+(row.id===value?"selected":"")+'>'+escape(row.name)+'</option>').join("")+'</select></label>';
    workspace.innerHTML = '<form id="trade-form">'+pageTitle(mode==="edit"?"Edit "+definition.title:"Add "+definition.title,buttonLink(route,"Back to list"))+
      '<div class="panel editor-meta">'+select("Party","party_id",snapshot.parties.filter(row=>row.kind===(route==="purchase-order"?"supplier":"customer")),doc?.party_id)+
      '<div>'+input("Document date","date",doc?.document_date||businessDate(),"date","required")+input("Due date","due",doc?.due_date,"date")+'</div></div>'+
      '<div class="panel"><p class="muted">Single-item, tax-free document. Saving it leaves accounting and stock balances unchanged.</p><div class="field-grid">'+
      select("Item","item_id",snapshot.items,doc?.item_id)+input("Quantity","units",doc?.units||1,"number",'required min="1" max="1000000" step="1"')+
      input("Price/unit (INR)","price",doc?doc.unit_price/100:"","number",'required min="0.01" max="10000000000" step="0.01"')+
      '</div>'+input("Notes","notes",doc?.notes,"text",'maxlength="300"')+'<p>Total · <strong id="trade-total">—</strong></p>'+
      '<p role="alert" class="error"></p></div><div class="panel footer"><span>Saved document</span><button class="save">Save document</button></div></form>';
    const form=workspace.querySelector("#trade-form");
    const pendingKey="sahay-trade/"+entity.id+"/"+route;
    let pending;
    if(mode==="new") {
      try {pending=JSON.parse(sessionStorage.getItem(pendingKey));}catch{}
      if(pending?.fields)for(const [name,value] of Object.entries(pending.fields))if(form.elements.namedItem(name))form.elements.namedItem(name).value=value;
    }
    const id=doc?.id||pending?.id||crypto.randomUUID();
    const preview=()=>{
      const units=Number(form.elements.units.value),price=Math.round(Number(form.elements.price.value)*100);
      form.querySelector("#trade-total").textContent=units>0&&price>0?booksMoney(units*price):"—";
    };
    form.addEventListener("input",preview);preview();
    form.addEventListener("submit",async event=>{
      event.preventDefault();
      const button=form.querySelector("button");if(button.disabled)return;
      const fields=Object.fromEntries(new FormData(form));
      const payload={...fields,id,version:doc?.version||0,kind:route,units:Number(fields.units),unit_price:Math.round(Number(fields.price)*100)};
      delete payload.price;
      if(!Number.isSafeInteger(payload.units*payload.unit_price)||payload.units*payload.unit_price>1000000000000){form.querySelector("[role=alert]").textContent="Document total is too large.";return;}
      if(mode==="new")try{sessionStorage.setItem(pendingKey,JSON.stringify({id,fields}));}catch{}
      button.disabled=true;
      for(const control of form.querySelectorAll("input,select"))control.disabled=true;
      try {
        const {error}=await liveAuth.client.rpc("sahay_save_document",{p_entity:entity.id,p_data:payload});
        if(error)throw error;
        if(mode==="new")try{sessionStorage.removeItem(pendingKey);}catch{}
        if(current())location.hash=route+"/view/"+id;
      }catch(error){form.querySelector("[role=alert]").textContent=error.message||"Save failed. Try again.";}
      finally{button.disabled=false;for(const control of form.querySelectorAll("input,select"))control.disabled=false;}
    });
    return;
  }
  workspace.innerHTML=pageTitle(definition.title,buttonLink(route+"/new","+ Add "+definition.title,true))+
    '<div class="panel"><label>Search party or reference<input id="trade-search" type="search"></label></div><div class="panel" id="trade-list"></div>';
  const draw=()=>{
    const query=workspace.querySelector("#trade-search").value.toLowerCase().trim();
    const rows=docs.filter(row=>(partyName(row.party_id)+row.id).toLowerCase().includes(query));
    workspace.querySelector("#trade-list").innerHTML=rows.length?dashboardTable(["Reference","Party","Date","Amount","Status"],rows.map(row=>[
      buttonLink(route+"/view/"+row.id,row.id.slice(0,8)),escape(partyName(row.party_id)),forecastDate(row.document_date),booksMoney(row.units*row.unit_price),converted(row)?"Converted":"Open",
    ])):'<div class="empty">No matching documents.</div>';
  };
  workspace.querySelector("#trade-search").addEventListener("input",draw);draw();
}
