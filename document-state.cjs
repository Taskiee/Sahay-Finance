const {createHash}=require('node:crypto');
const common=['document_date','document_number','document_total_inr','currency','tax_inr'];
const fields=new Set([...common,'party_name','due_date','payment_terms','amount_inr','account_name','category_name','document_reference',...Array.from({length:10},(_,i)=>['item_name','units','price_inr','unit_label'].map(k=>`lines.${i}.${k}`)).flat()]);
const textHash=source=>createHash('sha256').update(JSON.stringify(source.sections.map((s,i)=>({id:'s'+(i+1),reference:s.reference,text:s.text})))).digest('hex');
function parseState(state){if(state===undefined||state===null)return null;if(typeof state!=='object'||Array.isArray(state)||Buffer.byteLength(JSON.stringify(state))>12000)throw Error('Document draft state is invalid or too large. Use one smaller complete document.');return state;}
function get(args,field){const m=/^lines\.(\d+)\.(\w+)$/.exec(field);return m?args.lines?.[+m[1]]?.[m[2]]:args[field];}
function set(args,field,value){const m=/^lines\.(\d+)\.(\w+)$/.exec(field);if(m){args.lines||=[];while(args.lines.length<=+m[1])args.lines.push({});args.lines[+m[1]][m[2]]=value;}else args[field]=value;}
function retained(source,action,resolve){
 const state=parseState(source.document_state);if(!state||state.version!==1||state.sha256!==source.sha256||state.text_hash!==textHash(source)||state.entity!==(source.entity||null)||!Array.isArray(state.facts)||state.facts.length>48)return [];
 return state.facts.filter(f=>f&&fields.has(f.field)&&(typeof f.value==='string'||typeof f.value==='number')&&String(f.value).length<=160&&(state.action===action||common.includes(f.field))).flatMap(f=>{const e={...f,section:f.reference};const found=resolve(source,e,f.value);return found?[{...f,...found}]:[];});
}
function zeroTax(source){
 if(!source.facts_from_source)return null;
 const rows=source.sections.flatMap(s=>s.text.split(/\n/).map(text=>({s,text}))).filter(r=>/\b(tax|gst|cgst|sgst|igst|vat|cess)\b/i.test(r.text));
 const relevant=rows.filter(r=>/\b(?:tax|gst|cgst|sgst|igst|vat|cess)\b[^\n]{0,40}\d|\b(?:no tax|tax[- ]free|zero tax)\b/i.test(r.text)&&! /\b(not|unknown|unstated|missing|information|unspecified|provided|given|shown|stated|available)\b/i.test(r.text));
 if(relevant.some(r=>[...r.text.matchAll(/-?\d+(?:\.\d+)?/g)].some(m=>Number(m[0])!==0)))return null;
 const row=relevant.find(r=>r.text.length<=240&&(/\d/.test(r.text)||/\b(?:no tax|tax[- ]free|zero tax)\b/i.test(r.text)));
 return row?{field:'tax_inr',value:'0',origin:'file',reference:row.s.reference,quote:row.text.trim()}:null;
}
function hydrate(args,source,action,question,resolve){
 const out=structuredClone(args),changing=/\b(change|correct|update|replace|make|instead|actually)\b/i.test(question)&&/\b(tax|price|quantity|amount|total|date|due|account|category|customer|supplier|party|payment)\b/i.test(question);
 const term=String(out.payment_terms||'').normalize('NFKC').trim().toLowerCase();
 if(['credit','cash','bank','partial'].includes(term))out.payment_terms=term;
 else if(/^(?:credit\s*[-–:]?\s*unpaid|unpaid|on credit|credit sale|credit purchase)$/.test(term))out.payment_terms='credit';
 else if(/^(?:partly paid|partially paid|partial payment)$/.test(term))out.payment_terms='partial';
 else if(/^(?:paid in full\s*[-–:]?\s*cash|fully paid in cash|cash paid in full)$/.test(term))out.payment_terms='cash';
 else if(/^(?:paid in full\s*[-–:]?\s*bank|fully paid through bank)$/.test(term))out.payment_terms='bank';
 const facts=changing?[]:retained(source,action,resolve);out.evidence=Array.isArray(out.evidence)?out.evidence:[];
 if(out.document_count==null&&facts.length&&source.document_state?.document_count===1)out.document_count=1;
 for(const fact of facts){const current=get(out,fact.field);if(current==null||current==='')set(out,fact.field,fact.value);if(String(get(out,fact.field))===String(fact.value))out.evidence.push({field:fact.field,origin:fact.origin,section:fact.reference,quote:fact.quote});}
 // Recover only explicit labelled/unambiguous source terms, never infer paid
 // status from an invoice title, bank details, or an isolated amount.
 if(source.facts_from_source&&!changing&&(out.payment_terms==null||out.payment_terms==='')){
  const rows=source.sections.flatMap(s=>s.text.split(/\n/).map(text=>({s,text:text.trim()})));
  const credit=rows.filter(r=>/^(?:(?:payment\s+)?terms\s*:?\s*)?credit\s*[-–:]?\s*unpaid[.! ]*$/i.test(r.text));
  const conflicting=rows.some(r=>/\b(?:paid in full|fully paid|partly paid|partially paid|cash received|cash paid)\b/i.test(r.text));
  if(credit.length===1&&!conflicting){out.payment_terms='credit';out.evidence.push({field:'payment_terms',origin:'file',section:credit[0].s.reference,quote:credit[0].text});}
 }
 if(out.tax_inr==null||out.tax_inr===''||/^0(?:\.0{1,2})?$/.test(String(out.tax_inr))){const tax=changing?null:zeroTax(source);if(tax){out.tax_inr='0';out.evidence.push({field:'tax_inr',origin:'file',section:tax.reference,quote:tax.quote});}}
 // Deduplicate repeated resumed evidence while retaining both source and owner proofs.
 out.evidence=[...new Map(out.evidence.map(e=>[JSON.stringify(e),e])).values()].slice(-48);return out;
}
function record(source,action,args,checked,missing=[]){
 const facts=checked.map(e=>({...e,value:get(args,e.field)})).filter(e=>fields.has(e.field)&&e.value!==undefined);
 const state={version:1,entity:source.entity||null,sha256:source.sha256,text_hash:textHash(source),action:action||null,document_count:args.document_count===1?1:null,facts,missing:[...new Set(missing)].slice(0,20)};
 parseState(state);return state;
}
function readState(source,resolve){
 const facts=retained(source,source.document_state?.action,resolve);const tax=zeroTax(source);
 if(tax&&!facts.some(f=>f.field==='tax_inr'))facts.push(tax);
 return {version:1,entity:source.entity||null,sha256:source.sha256,text_hash:textHash(source),pending_master:facts.length?source.document_state?.pending_master||null:null,action:source.document_state?.action||null,document_count:facts.length&&source.document_state?.text_hash===textHash(source)?source.document_state?.document_count||null:null,facts,missing:source.document_state?.missing||[]};
}
function postingDateReply(q){
 const text=String(q||'').trim();
 if(/\b(?:do not|don't|not|never)\b/i.test(text))return null;
 if(/^(?:please\s+)?(?:post|book|record)(?:\s+(?:it|this|the|entry|entries|invoice|sale|purchase|expense|with|using|as|of|on|for|date|today|today's|todays))+[.! ]*$/i.test(text)&&/\btoday(?:'s|s)?\b/i.test(text))return 'today';
 if(/^(?:(?:please\s+)?(?:post|book|record|use|keep)(?:\s+(?:it|this|with|the|on|as|of))?\s+)?original\s+date(?:\s+\d{4}-\d{2}-\d{2})?[.! ]*$/i.test(text))return 'original';
 return null;
}
function pendingDueReply(q,source){
 if(!source?.document_state?.missing?.some(m=>/due date/i.test(m)))return null;
 const m=String(q).trim().match(/^(?:(?:due|due date|payment due date)(?:\s+is)?\s+)?(\d{4}-\d{2}-\d{2}|\d{2}-\d{2}-\d{4})[.! ]*$/i);if(!m)return null;
 const v=m[1],parts=v.split('-');return {value:parts[0].length===4?v:[parts[2],parts[1],parts[0]].join('-'),quote:v};
}
function resumeQuestion(q){return !!postingDateReply(q)||/^(?:please\s+)?(?:book|prepare|continue|resume|review)(?:\s+(?:it|this|the|my|pending|sale|purchase|expense|invoice|bill|receipt|document|file|entry|draft|transaction|now|again|for|review))*[.! ]*$/i.test(q.trim());}
function refersToPending(q){return resumeQuestion(q)||/\b(?:this|that|same|pending)\s+(?:document|invoice|file|receipt|sale|purchase|expense|entry|draft)\b/i.test(q)||/\b(?:from|using)\s+(?:the|my|uploaded|attached)\s+(?:document|invoice|file|receipt)\b/i.test(q)||/^(?:sorry|actually|correction)\b/i.test(q);}
module.exports={parseState,hydrate,record,readState,resumeQuestion,refersToPending,postingDateReply,pendingDueReply};
