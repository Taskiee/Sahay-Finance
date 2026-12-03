function parseSahayCsv(text) {
  const rows=[];let row=[],cell="",quoted=false;
  for(let index=0;index<text.length;index++){
    const char=text[index];
    if(char==='"'){
      if(quoted&&text[index+1]==='"'){cell+='"';index++;}
      else if(!quoted&&cell.length)throw new Error("Unexpected quote in CSV.");
      else quoted=!quoted;
    }else if(char===","&&!quoted){row.push(cell.trim());cell="";}
    else if((char==="\n"||char==="\r")&&!quoted){
      if(char==="\r"&&text[index+1]==="\n")index++;
      row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell="";
    }else cell+=char;
  }
  if(quoted)throw new Error("An opening quote has no closing quote.");
  row.push(cell.trim());if(row.some(Boolean))rows.push(row);
  return rows;
}

async function renderLiveAdministration(route) {
  if (route === "accountant-access" || route === "track-salesmen") return renderAccessManagement(route);
  const entity=liveWorkspace,hash=location.hash;
  const current=()=>liveWorkspace?.id===entity.id&&location.hash===hash;
  const panel=(title,body)=>{workspace.innerHTML=pageTitle(title)+'<div class="panel">'+body+'<p role="status" id="live-admin-status"></p></div>';};
  const rpc=async(name,args={})=>{
    const {data,error}=await liveAuth.client.rpc(name,{p_entity:entity.id,...args});if(error)throw error;return data;
  };
  const status=message=>{if(current())workspace.querySelector("#live-admin-status").textContent=message;};
  const action=(selector,run)=>workspace.querySelector(selector).addEventListener("click",async event=>{
    const button=event.currentTarget;if(button.disabled)return;button.disabled=true;
    try{await run();}catch(error){status(error.message||"Request failed. Try again.");}finally{button.disabled=false;}
  });
  if(route==="settings"||route==="business-setup"){
    workspace.innerHTML='<div class="panel">Loading preferences…</div>';
    try{
      const preferences=await rpc("sahay_preferences");
      if(!current())return;
      Object.assign(settings,preferences,{businessName:entity.name});
      settings.options??={};
      renderSettings(route==="settings"?location.hash.split("/")[1]:"general");
    }catch{if(current())panel("Settings","<p>Apply Query 9 to enable saved business preferences.</p>");}
    return;
  }
  if(route==="backup"){
    panel("Backup & Restore",'<div class="backup-columns"><section><h2>Download backup</h2><p>Download this business’s records and planning inputs.</p><button id="live-backup">Download backup</button></section>'+
      '<section><h2>Restore as a new business</h2><p>Restore creates a separate business in your organisation.</p><label>Sahay backup<input id="live-restore-file" type="file" accept=".json"><small>Sahay JSON backup · Maximum 5 MB</small></label>'+
      '<button id="live-restore" disabled>Restore as a new business</button></section></div>');
    workspace.querySelector('#live-restore-file').onchange=()=>{workspace.querySelector('#live-restore').disabled=!workspace.querySelector('#live-restore-file').files.length;};
    action("#live-backup",async()=>{const backup=await rpc("sahay_backup");downloadFile("sahay-backup.json",JSON.stringify(backup,null,2),"application/json");status("Backup downloaded.");});
    let pendingRestore;
    action("#live-restore",async()=>{
      const file=workspace.querySelector("#live-restore-file").files[0];
      if(!file||file.size>5000000){status("Choose a Sahay JSON backup under 5 MB.");return;}
      const text=await file.text();
      if(pendingRestore?.text!==text)pendingRestore={text,id:crypto.randomUUID()};
      const backup=JSON.parse(text);
      await rpc("sahay_restore_backup",{p_request:pendingRestore.id,p_backup:backup});
      if(current())location.href="signin.html#choose";
    });
    return;
  }
  if(route==="sync"){
    panel("Sync",'<p>Saved business records are stored in Supabase. Open Home to fetch the latest posted balances.</p>'+buttonLink("home","Refresh business"));
    return;
  }
  let snapshot;
  try{snapshot=await rpc("sahay_finance_snapshot");}catch{if(current())panel("Business tools","<p>Apply Query 9 to enable these tools.</p>");return;}
  if(!current())return;
  if(route==="share"){
    panel("Share",'<p>Download a business summary to share with your accountant.</p><button id="live-share">Download summary</button>');
    action("#live-share",async()=>exportRows("sahay-business-summary.csv",[["Business",entity.name],["Account","Amount (INR)"],
      ...Object.entries(snapshot.balances).map(([name,total])=>[name,Number(total)/100])]));
    return;
  }
  if(route==="data-tools"){
    panel("Export & Verify Data",'<div class="filters"><button id="live-export-parties">Export Parties</button><button id="live-export-items">Export Items</button><button id="live-verify">Verify Records</button></div>');
    action("#live-export-parties",async()=>exportRows("sahay-parties.csv",[["name","type"],...snapshot.parties.map(row=>[row.name,row.kind])]));
    action("#live-export-items",async()=>exportRows("sahay-items.csv",[["name","type","units","stock_value"],...snapshot.items.map(row=>[row.name,"item",row.units,Number(row.value_paise)/100])]));
    action("#live-verify",async()=>{
      const totals=new Map();
      for(const row of snapshot.journal)totals.set(row.posting_id,(totals.get(row.posting_id)||0)+Number(row.debit_minus_credit));
      const invalid=snapshot.postings.filter(row=>!totals.has(row.id)||totals.get(row.id)!==0);
      const stock=snapshot.items.reduce((sum,row)=>sum+Number(row.value_paise),0);
      status(invalid.length||stock!==Number(snapshot.balances.inventory||0)?"Records need review: journal or inventory totals differ.":"Every posting balances, and stock value agrees with the inventory ledger.");
    });
    return;
  }
  if(route==="utilities"||route==="import-parties"){
    const type=route==="utilities"?"item":"customer";
    panel(route==="utilities"?"Import Items":"Import Parties",'<p>Upload CSV with columns <strong>name,type</strong>. Use item, customer or supplier as the type. Maximum 500 records.</p>'+
      '<button id="live-template">Download CSV template</button><label>CSV file<input id="live-import-file" type="file" accept=".csv,text/csv"></label>'+
      '<div id="live-import-preview"></div><button id="live-import" disabled>Import reviewed rows</button>');
    action("#live-template",async()=>exportRows("sahay-import-template.csv",[["name","type"],["Sample "+(type==="item"?"Item":"Customer"),type]]));
    let pending;
    workspace.querySelector("#live-import-file").addEventListener("change",async event=>{
      pending=null;workspace.querySelector("#live-import").disabled=true;
      try{
        const file=event.target.files[0];if(!file)return;if(file.size>1000000)throw new Error("Choose a CSV smaller than 1 MB.");
        const rows=parseSahayCsv((await file.text()).replace(/^\uFEFF/,""));
        if(rows.shift()?.join(",").toLowerCase()!=="name,type")throw new Error("The first row must be name,type.");
        if(!rows.length||rows.length>500)throw new Error("Import 1–500 records.");
        const data=rows.map(([name,type,...extra])=>{
          if(extra.length||!name||name.length>120||!(route==="utilities"?type==="item":["customer","supplier"].includes(type)))throw new Error("Each row needs a valid name and type.");
          return {name,type};
        });
        const keys=data.map(row=>row.type+"/"+row.name.toLowerCase());
        if(new Set(keys).size!==keys.length)throw new Error("The file contains duplicate names and types.");
        const existing=new Set([...snapshot.items.map(row=>"item/"+row.name.toLowerCase()),...snapshot.parties.map(row=>row.kind+"/"+row.name.toLowerCase())]);
        if(keys.some(key=>existing.has(key)))throw new Error("Some rows already exist in this business. Remove them before importing.");
        pending={rows:data,id:crypto.randomUUID()};
        workspace.querySelector("#live-import-preview").innerHTML=table(["Name","Type"],data.map(row=>[row.name,row.type]));
        workspace.querySelector("#live-import").disabled=false;status("Review "+data.length+" rows before importing.");
      }catch(error){status(error.message);}
    });
    action("#live-import",async()=>{
      if(!pending)return;
      const count=await rpc("sahay_import_masters",{p_request:pending.id,p_rows:pending.rows});
      pending=null;workspace.querySelector("#live-import").disabled=true;status(count+" records imported.");
    });
    return;
  }
  if(route==="bulk-items"){
    panel("Update Items In Bulk",'<p>Update saved sale prices. Items without a saved price are skipped.</p>'+
      '<label>Price change %<input id="live-price-change" type="number" min="-100" max="1000" step="0.01" value="0"></label>'+
      '<button id="live-bulk-prices">Apply price change</button>');
    action("#live-bulk-prices",async()=>{
      const input=workspace.querySelector("#live-price-change");
      if(!input.checkValidity())return;
      const count=await rpc("sahay_bulk_prices",{p_percent:Number(input.value)});
      status(count+" saved sale prices updated.");
    });
    return;
  }
  panel("Business access",'<p>Only the current owner has access. Additional staff and accountant roles require further implementation.</p>');
}
