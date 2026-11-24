const keys=['action','document_count','direction_uncertain','document_date','document_number','document_total_inr','currency','tax_inr','party_name','due_date','payment_terms','amount_inr','account_name','category_name','document_reference'];
const allowed=k=>keys.includes(k)||/^lines\.[0-9]\.(?:item_name|units|price_inr|unit_label)$/.test(k);
function flatten(args){const out={};for(const k of keys)if(args&&Object.hasOwn(args,k))out[k]=args[k];for(const [i,l] of (Array.isArray(args?.lines)?args.lines:[]).slice(0,10).entries())for(const k of ['item_name','units','price_inr','unit_label'])if(l&&Object.hasOwn(l,k))out['lines.'+i+'.'+k]=l[k];return Object.fromEntries(Object.entries(out).map(([k,v])=>[k,typeof v==='string'?v.slice(0,300):typeof v==='number'||typeof v==='boolean'||v===null?v:'[invalid value type]']));}
function buildDiagnostics(raw,decisions,origin){
 const fields=flatten(raw),evidence=(Array.isArray(raw?.evidence)?raw.evidence:[]).slice(0,48).filter(e=>e&&allowed(e.field)).map(e=>({field:e.field,origin:String(e.origin||'').slice(0,20),section:String(e.section||'').slice(0,150),quote:String(e.quote||'').slice(0,240)}));
 const all=new Set([...keys,...Object.keys(fields),...decisions.map(d=>d.field)]);
 return {origin,fields,evidence,validation:[...all].map(field=>{const d=decisions.find(d=>d.field===field);return d||{field,status:Object.hasOwn(fields,field)?'not evaluated':'not returned',reason:'Not required for this action/payment status, or validation stopped before this field.'};})};
}
module.exports={buildDiagnostics};
