const {interpretAssistant}=require('./assistant-core.cjs');
const {pricePaise}=require('./ai-sale-model.cjs');
const norm=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const consent=q=>/^(?:yes|yes please|create new|create it|create new customer|create new supplier|create new item|go ahead)[.! ]*$/i.test(q.trim());
function unitReply(q){const v=q.trim().replace(/^(?:use|unit is|the unit is)\s+/i,'').replace(/[.!]+$/,'');return /^[\p{L}][\p{L}\p{N} /-]{0,29}$/u.test(v)&&!/^(?:yes|no|okay|ok|thanks|create new|go ahead)$/i.test(v)?v:null;}
function similar(rows,name){const tokens=norm(name).split(' ');return rows.filter(r=>tokens.length&&tokens.every(t=>norm(r.name).split(' ').includes(t)));}
function sourcePrerequisite(result,source,snapshot,today,question){
 if(result.proposal||!result.document_state||!['sale','purchase'].includes(result.task?.action))return result;
 const task=result.task,state=result.document_state,facts=new Map(state.facts.map(f=>[f.field,f]));
 if(!['document_date','document_total_inr','currency','tax_inr'].every(k=>facts.has(k)))return result;
 const computed=(task.lines||[]).reduce((sum,l)=>sum+(Number.isInteger(l.units)&&l.units>0&&pricePaise(l.price_inr)?l.units*pricePaise(l.price_inr):NaN),0);
 // Missing/unverified line fields are not an arithmetic mismatch. Preserve the
 // validator's focused missing-field/date reply instead of replacing it.
 if(!task.lines?.length||!Number.isSafeInteger(computed))return result;
 if(computed!==pricePaise(facts.get('document_total_inr').value))return {...result,text:'Nothing has been posted. Verified line calculation: '+task.lines.map(l=>l.units+' × INR '+l.price_inr).join(' + ')+' = INR '+(computed/100).toFixed(2)+', but the printed total is INR '+facts.get('document_total_inr').value+'. Please correct the conflicting line or total; approval cannot bypass this difference.',document_state:{...state,pending_master:null,missing:['Line amounts must match the printed total']}};
 if(require('./document-state.cjs').postingDateReply(question)==='original')return result;
 const ask=(text,pending)=>({...result,text:text+' Nothing has been posted.',document_state:{...state,pending_master:pending||null,missing:[text]}});
 let pending;const role=task.action==='sale'?'customer':'supplier';
 if(facts.has('party_name')&&!snapshot.parties.some(p=>norm(p.name)===norm(task.party_name)&&p.kind===role)){
  const existing=snapshot.parties.filter(p=>norm(p.name)===norm(task.party_name));if(existing.length)return ask(task.party_name+' is saved as '+existing.map(p=>p.kind).join('/')+', but this entry needs a '+role+'. Choose a saved '+role+'; I will not create a duplicate or change its role.');
  const matches=similar(snapshot.parties||[],task.party_name);if(matches.length)return ask('Choose the exact saved '+role+' name: '+matches.slice(0,8).map(p=>p.name+' ('+p.kind+')').join(', ')+'.');
  pending={kind:'party',name:task.party_name,party_kind:role};
 }else if(facts.has('party_name')){
  for(let i=0;i<(task.lines||[]).length;i++){const l=task.lines[i];if(!facts.has('lines.'+i+'.item_name'))continue;if(snapshot.items.some(it=>norm(it.name)===norm(l.item_name)))continue;
   const matches=similar(snapshot.items||[],l.item_name);if(matches.length)return ask('Choose the exact saved item name: '+matches.slice(0,8).map(it=>it.name).join(', ')+'.');
   pending={kind:'item',name:l.item_name,line:i,unit_label:facts.get('lines.'+i+'.unit_label')?.value};break;
  }
 }
 if(!pending)return result;
 const previous=source.document_state?.pending_master,accepted=previous?.kind===pending.kind&&norm(previous.name)===norm(pending.name)&&(consent(question)||previous.awaiting_unit);
 if(previous?.kind===pending.kind&&norm(previous.name)===norm(pending.name)&&/^(?:no|do not create|don't create|use existing)[.! ]*$/i.test(question.trim()))return ask('Choose the exact existing '+(pending.kind==='party'?role:'item')+' name, or say cancel. I will not create a master record.');
 if(!accepted)return ask('No saved '+(pending.kind==='party'?role:'item')+' matches '+pending.name+'. Should I prepare it as a new '+(pending.kind==='party'?role:'item')+' for your review?',pending);
 if(pending.kind==='item'&&!pending.unit_label)return ask('What unit label should '+pending.name+' use, for example bottle or piece? No opening stock will be invented.',{...pending,awaiting_unit:true});
 const master=interpretAssistant(pending.kind==='party'?{action:'create_party',name:pending.name,party_kind:role}:{action:'create_item',name:pending.name,unit_label:pending.unit_label},snapshot,today);
 return {...master,attachment_pending:true,document_state:{...state,pending_master:pending},source_continuation:{sha256:source.sha256,action:task.action},continuation_task:task};
}
module.exports={sourcePrerequisite,consent,unitReply};
