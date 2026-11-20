const {pricePaise}=require('./ai-sale-model.cjs');
const kinds=['estimate','proforma','sale-order','purchase-order','challan'];
const targets={estimate:['sale-order'],proforma:['invoice'],'sale-order':['invoice','challan'],challan:['invoice'],'purchase-order':['bill']};
const same=(a,b)=>String(a||'').normalize('NFKC').trim().toLowerCase()===String(b||'').normalize('NFKC').trim().toLowerCase();
const exact=(rows,name)=>{const matches=rows.filter(r=>same(r.name,name));return matches.length===1?matches[0]:null;};
const ref=(id,value)=>id===value||typeof id==='string'&&typeof value==='string'&&value.length>=8&&id.startsWith(value);
const validDate=(v,today)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v&&v>=today;
const roundRatio=(value,n,d)=>Number((BigInt(value)*BigInt(n)*2n+BigInt(d))/(BigInt(d)*2n));
function tradeRemaining(doc,s){return(s.trade_lines||[]).filter(l=>l.document_id===doc.id).map(l=>({...l,remaining:doc.converted_document_id||doc.converted_posting_id?0:l.units-(s.allocations||[]).filter(a=>a.document_id===doc.id&&a.position===l.position).reduce((n,a)=>n+a.units,0)}));}
function returnSources(s,kind){
 const sourceKind=kind==='sale_return'?'sale':'purchase',posts=s.postings||[],groups=new Map(),grouped=new Set();
 const remaining=p=>p.units-posts.filter(a=>a.source_id===p.id&&!a.voided&&['sale_return','purchase_return'].includes(a.kind)).reduce((n,a)=>n+a.units,0);
 for(const b of s.bundles||[]){if(b.kind!==sourceKind)continue;const parts=(s.bundle_lines||[]).filter(l=>l.bundle_id===b.id).map(l=>{const p=posts.find(p=>p.id===l.posting_id);if(p)grouped.add(p.id);return p&&!p.voided?{...p,position:l.position,remaining:remaining(p)}:null;}).filter(p=>p&&p.remaining>0);if(parts.length)groups.set(b.id,{id:b.id,party_id:b.party_id,parts});}
 for(const p of posts)if(p.kind===sourceKind&&!p.voided&&!grouped.has(p.id)&&remaining(p)>0)groups.set(p.id,{id:p.id,party_id:p.party_id,parts:[{...p,position:1,remaining:remaining(p)}]});return [...groups.values()];
}
function prepareDocuments(task,s,today){
 if(!['trade_document','convert_document','return_document'].includes(task.action))return null;
 const missing=[],partyName=id=>s.parties?.find(p=>p.id===id)?.name;
 const reply=proposal=>missing.length?{text:'Nothing has been saved. Please provide '+missing.join('; ')+'.',links:[],task}:{text:'Review the document, quantities and financial effects before confirming. Nothing has been saved.',links:[],task,proposal};
 if(task.posting_date&&task.posting_date!==today)missing.push('confirmation to create/post today ('+today+')');
 if(task.action==='trade_document'){
  if(!kinds.includes(task.trade_kind))missing.push('quotation, proforma, sale order, purchase order or delivery challan');
  const purchase=task.trade_kind==='purchase-order',party=exact((s.parties||[]).filter(p=>p.kind===(purchase?'supplier':'customer')),task.party_name);if(!party)missing.push('the exact saved '+(purchase?'supplier':'customer')+' name');
  const lines=[],seen=new Set();if(!task.lines?.length||task.lines.length>10)missing.push('1–10 item lines');
  for(const l of task.lines||[]){const item=exact(s.items||[],l.item_name);if(!item){missing.push('an exact saved item name');continue;}if(seen.has(item.id)){missing.push('one combined quantity per item');continue;}seen.add(item.id);if(!Number.isSafeInteger(l.units)||l.units<1||l.units>1e6){missing.push('a positive whole quantity for '+item.name);continue;}const price=l.price_inr===null&&!purchase?Number(item.sale_price):pricePaise(l.price_inr);if(!Number.isSafeInteger(price)||price<=0){missing.push('an explicit positive '+(purchase?'purchase cost':'unit price')+' for '+item.name);continue;}lines.push({item_id:item.id,units:l.units,unit_price:price});}
  const total=lines.reduce((n,l)=>n+l.units*l.unit_price,0);if(!Number.isSafeInteger(total)||total>1e12)missing.push('a total within the supported range');
  if(task.due_date&&!validDate(task.due_date,today))missing.push('an exact current/future due date or leave it unspecified');
  return reply({kind:'trade_document',trade_kind:task.trade_kind,party_id:party?.id,date:today,due_date:task.due_date||null,note:task.note||'',lines});
 }
 const conversion=task.action==='convert_document';
 if(!conversion&&!['sale_return','purchase_return'].includes(task.return_kind))missing.push('whether this is a sale return/customer refund or purchase return/supplier refund');
 const sources=conversion?(s.documents||[]).filter(d=>!task.trade_kind||d.kind===task.trade_kind).map(d=>({...d,parts:tradeRemaining(d,s)})).filter(d=>d.parts.some(l=>l.remaining>0)):returnSources(s,task.return_kind);
 const candidates=sources.filter(d=>(!task.party_name||same(partyName(d.party_id),task.party_name))&&(!task.document_reference||ref(d.id,task.document_reference)));
 if(candidates.length!==1){missing.push('one exact source document reference'+(candidates.length?' ('+candidates.slice(0,5).map(d=>d.id.slice(0,8)).join(', ')+')':''));return reply(null);}
 const source=candidates[0],selected=task.all_remaining?source.parts.filter(p=>p.remaining>0).map(p=>({position:p.position,source_reference:p.id,units:p.remaining})):task.lines||[];
 if(!selected.length||selected.length>10)missing.push('1–10 explicit line quantities, or explicitly request all remaining quantities');
 const lines=[],seen=new Set();let refund=0;
 for(const l of selected){const matches=source.parts.filter(p=>(!l.position||p.position===l.position)&&(!l.source_reference||ref(p.id,l.source_reference))&&(!l.item_name||same(s.items?.find(i=>i.id===p.item_id)?.name,l.item_name)));if(matches.length!==1){missing.push('an unambiguous line position/reference');continue;}const p=matches[0],key=conversion?p.position:p.id;if(seen.has(key)){missing.push('one quantity per source line');continue;}seen.add(key);if(!Number.isSafeInteger(l.units)||l.units<1||l.units>p.remaining){missing.push('a whole quantity within the remaining units for line '+p.position);continue;}
  if(conversion)lines.push({position:p.position,units:l.units});else{lines.push({source_id:p.id,units:l.units});const allocations=(s.postings||[]).filter(a=>a.source_id===p.id&&!a.voided&&a.kind!=='reversal'),returned=allocations.filter(a=>['sale_return','purchase_return'].includes(a.kind)).reduce((n,a)=>n+a.units,0),amount=roundRatio(p.amount,returned+l.units,p.units)-roundRatio(p.amount,returned,p.units),open=p.amount-allocations.reduce((n,a)=>n+a.amount-Number(a.refund_amount||0),0);refund+=Math.max(0,amount-Math.max(0,open));}
 }
 if(conversion){if(!targets[source.kind]?.includes(task.target_kind))missing.push('a supported destination ('+(targets[source.kind]||[]).join(', ')+')');if(source.kind==='estimate'&&(lines.length!==source.parts.length||source.parts.some(p=>!lines.some(l=>l.position===p.position&&l.units===p.units))))missing.push('the entire quotation quantity to create a sale order');if(task.payment_terms&&task.payment_terms!=='credit')missing.push('confirmation that invoice/bill conversion is on credit; record settlement separately');return reply({kind:'convert_document',document_id:source.id,target_kind:task.target_kind,date:today,lines});}
 const reason=String(task.reason||task.note||'').trim();if(reason.length<3||reason.length>300)missing.push('a return reason of 3–300 characters');const account=exact(s.money_accounts||[],task.account_name);if(refund>0&&!account)missing.push('the exact saved account for the refund');if(task.return_kind==='sale_return'&&account&&refund>account.balance)missing.push('refund funds within the selected account balance');
 return reply({kind:'return_document',return_kind:task.return_kind,document_id:source.id,date:today,lines,account_id:refund>0?account?.id:null,account:refund>0?account?.kind:null,reason});
}
function documentCatalog(s,count,terms=[]){
 const rank=rows=>rows.sort((a,b)=>terms.filter(t=>(String(b.id)+' '+String(b.party)).toLowerCase().includes(t)).length-terms.filter(t=>(String(a.id)+' '+String(a.party)).toLowerCase().includes(t)).length);
 return {trade:rank((s.documents||[]).map(d=>({id:d.id,kind:d.kind,party:s.parties?.find(p=>p.id===d.party_id)?.name,lines:tradeRemaining(d,s).filter(l=>l.remaining>0).slice(0,count).map(l=>({position:l.position,item:s.items?.find(i=>i.id===l.item_id)?.name,remaining:l.remaining}))})).filter(d=>d.lines.length)).slice(0,count),returns:rank(['sale_return','purchase_return'].flatMap(k=>returnSources(s,k).map(d=>({id:d.id,kind:k,party:s.parties?.find(p=>p.id===d.party_id)?.name,lines:d.parts.slice(0,count).map(p=>({position:p.position,item:s.items?.find(i=>i.id===p.item_id)?.name,returnable:p.remaining}))})))).slice(0,count)};
}
module.exports={prepareDocuments,documentCatalog,kinds,targets,tradeRemaining,returnSources,roundRatio};
