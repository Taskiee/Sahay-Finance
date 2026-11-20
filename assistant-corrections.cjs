const {randomUUID}=require('node:crypto');
const normal=v=>String(v||'').normalize('NFKC').trim().toLowerCase();
const match=(rows,ref)=>typeof ref==='string'&&ref.length>=8?rows.filter(r=>r.id===ref||r.id.startsWith(ref)):[];
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const correctionActions=['reverse_entry','issued_due_date'];
function correctionSources(s){
 const posts=(s.postings||[]).filter(p=>!p.voided&&p.kind!=='reversal'),bundled=new Set((s.bundle_lines||[]).map(l=>l.posting_id));
 return [...(s.bundles||[]).map(b=>({...b,bundled:true,parts:(s.bundle_lines||[]).filter(l=>l.bundle_id===b.id).map(l=>posts.find(p=>p.id===l.posting_id)).filter(Boolean)})).filter(b=>b.parts.length),...posts.filter(p=>!bundled.has(p.id)).map(p=>({...p,bundled:false,parts:[p]}))];
}
function prepareCorrection(task,s,today){
 if(!correctionActions.includes(task.action))return null;
 let candidates=correctionSources(s);if(task.party_name)candidates=candidates.filter(d=>normal(s.parties?.find(p=>p.id===d.party_id)?.name)===normal(task.party_name));
 if(task.document_kind)candidates=candidates.filter(d=>d.kind===task.document_kind);
 const found=match(candidates,task.document_reference),missing=[];
 if(found.length!==1)missing.push('one exact posted entry or whole invoice/bill reference'+(candidates.length?' (available: '+candidates.slice(0,5).map(d=>d.id.slice(0,8)).join(', ')+')':''));
 const reason=String(task.reason||'').trim();if(reason.length<3||reason.length>300)missing.push('a correction reason of 3–300 characters');
 if(task.action==='issued_due_date'&&!validDate(task.due_date))missing.push('an exact, valid issued due date (YYYY-MM-DD); this changes the invoice terms, not an expected date');
 const doc=found[0];if(doc&&task.action==='issued_due_date'&&!['sale','purchase'].includes(doc.kind))missing.push('a sales invoice or purchase bill');
 return {text:missing.length?'No correction has been saved. Please provide '+missing.join('; ')+'.':'Review the correction and its effects before confirming. Nothing has been saved.',links:[],task,...(!missing.length?{proposal:{kind:task.action,document_id:doc.id,bundled:doc.bundled,reason,date:today,...(task.action==='issued_due_date'?{due_date:task.due_date}:{})}}:{})};
}
const workflowActions=['sale','purchase','expense','receipt','payment','transfer',...correctionActions];
// This projection only prepares a proposal. The database independently rehearses every
// step using the production posting functions, rolls it back, then rechecks on confirm.
function project(p,s){
 const accounts=s.money_accounts||[],items=s.items||[],posts=s.postings||[];
 const move=(id,value)=>{const a=accounts.find(a=>a.id===id);if(a)a.balance+=value;};
 if(['sale','purchase','partial_sale','partial_purchase','settled_sale','settled_purchase'].includes(p.kind)){
  const buy=p.kind.includes('purchase');for(const l of p.lines){const item=items.find(i=>i.id===l.item_id);if(item){const cost=buy?l.units*l.price:Math.round(Number(item.value_paise||0)*l.units/item.units);item.units+=buy?l.units:-l.units;item.value_paise=Number(item.value_paise||0)+(buy?cost:-cost);}}
  const paid=p.initial_amount??(p.kind.startsWith('settled_')?p.lines.reduce((n,l)=>n+l.units*l.price,0):0);move(p.account_id,buy?-paid:paid);
 }else if(p.kind==='expense'||p.kind==='payment')move(p.account_id,-p.amount);
 else if(p.kind==='receipt')move(p.account_id,p.amount);
 else if(p.kind==='transfer'){move(p.account_id,-p.amount);move(p.to_account_id,p.amount);}
 else if(p.kind==='reverse_entry'){
  const doc=correctionSources(s).find(d=>d.id===p.document_id);for(const row of doc?.parts||[]){row.voided=true;const original=posts.find(a=>a.id===row.id);if(original)original.voided=true;const item=items.find(i=>i.id===row.item_id);if(item){const sign=['purchase','sale_return','stock_opening'].includes(row.kind)?-1:1;item.units+=sign*row.units;item.value_paise=Number(item.value_paise||0)+sign*Number(row.cost||0);}for(const e of s.money_entries||[])if(e.posting_id===row.id)move(e.account_id,-e.amount);}
 }
 if(['receipt','payment'].includes(p.kind)){
  const rows=p.bundled?(s.bundle_lines||[]).filter(l=>l.bundle_id===p.document_id).map(l=>posts.find(a=>a.id===l.posting_id)).filter(Boolean):posts.filter(a=>a.id===p.document_id);let left=p.amount;
  for(const row of rows){const open=row.amount-posts.filter(a=>a.source_id===row.id&&!a.voided&&a.kind!=='reversal').reduce((n,a)=>n+a.amount-Number(a.refund_amount||0),0),amount=Math.min(left,open);if(amount>0)posts.push({id:randomUUID(),kind:p.kind,source_id:row.id,amount});left-=amount;}
 }
}
function prepareWorkflow(task,s,today,prepare){
 const steps=task.steps;if(!Array.isArray(steps)||steps.length<2||steps.length>5)return {text:'No steps saved. Provide 2–5 ordered bookkeeping actions. Each needs its details; use saved parties/items and existing document references.',links:[],task};
 const shadow=structuredClone(s),proposals=[];
 for(let i=0;i<steps.length;i++){
  if(!steps[i]||!workflowActions.includes(steps[i].action))return {text:'No steps saved. Step '+(i+1)+' is not supported in a combined task. Create missing master records first; documents/conversions/returns and loans use their separate reviewed actions.',links:[],task};
  const result=prepare(steps[i],shadow,today);if(!result.proposal)return {text:'No steps saved. Step '+(i+1)+': '+result.text,links:[],task};
  proposals.push({request_id:randomUUID(),data:result.proposal});project(result.proposal,shadow);
 }
 return {text:'Review all '+steps.length+' ordered steps. They will save together, or none will save if a step fails. Nothing has been saved.',links:[],task,proposal:{kind:'workflow',date:today,steps:proposals}};
}
function correctionCatalog(s,count,terms){return correctionSources(s).sort((a,b)=>terms.filter(t=>normal(s.parties?.find(p=>p.id===b.party_id)?.name).includes(t)||b.id.includes(t)).length-terms.filter(t=>normal(s.parties?.find(p=>p.id===a.party_id)?.name).includes(t)||a.id.includes(t)).length).slice(0,count).map(d=>({reference:d.id,kind:d.kind,party:s.parties?.find(p=>p.id===d.party_id)?.name,total_inr:String(d.parts.reduce((n,p)=>n+p.amount,0)/100),whole_document:d.bundled,posted:d.created_at}));}
module.exports={correctionActions,workflowActions,prepareCorrection,prepareWorkflow,correctionCatalog,correctionSources};
