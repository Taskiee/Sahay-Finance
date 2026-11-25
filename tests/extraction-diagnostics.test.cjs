const test=require('node:test'),assert=require('node:assert/strict'),fixture=require('./attachment-fixture.cjs');
const {prepareAttachment,parseAttachment}=require('../assistant-attachments.cjs'),{interpretAssistant}=require('../assistant-core.cjs');
function prepare(f){return prepareAttachment(f.args,{question:f.question,reviewFlow:true,modelExtracted:true,attachment:parseAttachment({...f.attachment,facts_from_source:true},f.question)},f.snapshot,'2026-11-25',interpretAssistant);}
test('diagnostics distinguish omitted Groq values from values rejected by evidence',()=>{
 const f=fixture('2026-11-25');delete f.args.due_date;f.args.evidence=f.args.evidence.filter(e=>e.field!=='due_date');f.args.party_name='Wrong customer';const r=prepare(f),d=r.extraction_review.diagnostics;
 assert.equal(d.origin,'Groq extraction: openai/gpt-oss-20b');assert.equal(Object.hasOwn(d.fields,'due_date'),false);assert.equal(d.validation.find(v=>v.field==='due_date').status,'missing');assert.equal(d.fields.party_name,'Wrong customer');assert.equal(d.validation.find(v=>v.field==='party_name').status,'rejected');assert.equal(r.proposal,undefined);
});
test('diagnostics retain pre-recovery values and distinguish deterministic source recovery',()=>{
 const f=fixture('2026-11-25');f.args.tax_inr=null;const r=prepare(f),d=r.extraction_review.diagnostics;assert.equal(d.fields.tax_inr,null);assert.equal(d.validation.find(v=>v.field==='tax_inr').status,'accepted');assert.equal(d.validation.find(v=>v.field==='tax_inr').value,'0');
});
test('diagnostics allowlist excludes unrelated provider properties and caps excerpts',()=>{
 const {buildDiagnostics}=require('../extraction-diagnostics.cjs');const d=buildDiagnostics({document_date:'2026-11-25',secret_key:'NEVER',evidence:[{field:'secret_key',quote:'NEVER'},{field:'document_date',quote:'x'.repeat(900),section:'p1',origin:'file'}]},[],'Groq extraction');assert.ok(!JSON.stringify(d).includes('NEVER'));assert.equal(d.evidence[0].quote.length,240);
});
