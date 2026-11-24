const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('./attachment-fixture.cjs');
const {parseAttachment,prepareAttachment}=require('../assistant-attachments.cjs');
const {interpretAssistant}=require('../assistant-core.cjs');
const {sourcePrerequisite}=require('../review-prerequisites.cjs');
const {runConversation}=require('../conversation-engine.cjs');
const {postingDateReply}=require('../document-state.cjs');
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const yesterday=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
const entity='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function setup(){const f=fixture(yesterday);const source={...parseAttachment({...f.attachment,facts_from_source:true},f.question),entity};const first=prepareAttachment(f.args,{attachment:source,question:f.question},f.snapshot,today,interpretAssistant);return{f,source,first};}
test('natural date choices are recognised without accepting negatives or extra instructions',()=>{
 for(const q of ['post today','post with today date','post with today’s date'.replace('’',"'"),'book it today','record this invoice today'])assert.equal(postingDateReply(q),'today',q);
 for(const q of ['original date','original date 2026-11-24','use the original date'])assert.equal(postingDateReply(q),'original',q);
 for(const q of ['do not post today','post today and change the price to 1','Is it posted today?'])assert.equal(postingDateReply(q),null,q);
});
test('incomplete verified lines do not become a false arithmetic mismatch',()=>{
 const {f,source}=setup();const args=structuredClone(f.args);args.lines[0].price_inr=null;
 const missing=prepareAttachment(args,{attachment:source,question:f.question},f.snapshot,today,interpretAssistant);
 const r=sourcePrerequisite(missing,source,f.snapshot,today,f.question);assert.ok(!/do not reconcile|Verified line calculation/.test(r.text));assert.equal(r.proposal,undefined);
});
test('real mismatch displays exact values and remains blocked',()=>{
 const {f,source,first}=setup();first.task.lines[0].price_inr='61';const r=sourcePrerequisite(first,source,f.snapshot,today,f.question);assert.match(r.text,/2 × INR 61 = INR 122.00/);assert.match(r.text,/120.00/);assert.equal(r.proposal,undefined);
});
test('exact date clarification sequence retains verified facts with no provider re-extraction or writes',async()=>{
 const {f,first}=setup();assert.match(first.text,/post today/);let saved=first.document_state;const initialFacts=JSON.stringify(saved.facts);
 const rpc=async(name,p)=>{if(name==='sahay_assistant_capabilities')return{version:9,can_write:true};if(name==='sahay_finance_snapshot')return f.snapshot;if(name==='sahay_attachment_status')return{posted:false};if(name==='sahay_conversation_request')return p.p_action==='begin'?{claim:'claim'}:p.p_result;throw Error('Unexpected write '+name);};
 const instructions=[f.question];
 for(const q of ['original date','original date '+yesterday,'post with today date']){
  const r=await runConversation({entity,request,mode:'unified',question:q,conversation_version:1,attachment_context:{...f.attachment,facts_from_source:true,proposed_action:'purchase',instructions:[...instructions],document_state:saved}},{rpc,env:{GROQ_API_KEY:'test'},fetchImpl:async()=>{throw Error('Unexpected model re-extraction');}});
  if(q.startsWith('original')){assert.match(r.text,/original date is not supported/);assert.equal(r.proposal,undefined);}else{assert.equal(r.proposal.kind,'attachment_entry');assert.equal(r.proposal.date,today);assert.equal(r.proposal.source.document_date,yesterday);assert.equal(r.proposal.source.total,12000);assert.equal(r.proposal.entry.lines[0].units,2);assert.equal(r.proposal.entry.lines[0].price,6000);}
  saved=r.document_state;assert.equal(JSON.stringify(saved.facts),initialFacts);instructions.push(q);
 }
});
