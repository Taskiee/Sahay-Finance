const test=require('node:test'),assert=require('node:assert/strict');
const {readQuestion,replyLanguage,pendingReply,wrongLanguage}=require('../conversation-policy.cjs');
const {runConversation}=require('../conversation-engine.cjs');
const {applyUpdates,dateRoles}=require('../transaction-state.cjs');
const fixture=require('./attachment-fixture.cjs'),today='2026-11-24';
const entity='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function reply(name,args){return new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));}
function harness(sequence){const f=fixture(today),calls=[],models=[];return{f,calls,models,body:{entity,request,mode:'unified',conversation_version:1,question:'Explain cash flow.'},rpc:async(name,args)=>{calls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:9,historical_trade:true,can_write:true};if(name==='sahay_finance_snapshot')return f.snapshot;if(name==='sahay_attachment_status')return{posted:false};if(['sahay_ai_request','sahay_conversation_request'].includes(name))return args.p_action==='begin'?{claim:'claim'}:args.p_result||{};throw Error('Unexpected '+name);},env:{GROQ_API_KEY:'test'},fetchImpl:async(u,o)=>{models.push(JSON.parse(o.body));const next=sequence.shift();assert.ok(next,'Unexpected provider call');return typeof next==='function'?next(JSON.parse(o.body)):reply(...next);}};}
test('concept questions mentioning booking stay read-only while explicit action requests remain available',()=>{
 for(const q of ['How do I book a sale?','Could you just explain how to book a sale?','Can you explain how to record a purchase?','What does a credit sale mean?','Is tax amount given in the pdf?','Please describe how I should record an expense','Explain this invoice; do not book it','Cashflow kya hota hai?','कैश फ्लो का मतलब समझाइए'])assert.equal(readQuestion(q),true,q);
 for(const q of ['Can you book a sale?','What I want you to do is book a sale','I would like to record an expense','Book this expense','Explain this invoice and then book the sale','Tell me the amount and prepare the purchase','Please record a Rent expense','So book two units of oil to Hira Stores'])assert.equal(readQuestion(q),false,q);
});
test('English is stable by default; language changes require an explicit request, not a Hindi input or complaint',()=>{
 assert.equal(replyLanguage('मेरे कारोबार का हाल बताओ'),'en');assert.equal(replyLanguage('Why is it switching to Hindi?'),'en');assert.equal(replyLanguage('Explain cashflow in Hindi'),'hi');assert.equal(replyLanguage('Answer in English','hi'),'en');assert.equal(replyLanguage('Use Hinglish'),'hinglish');assert.equal(replyLanguage('What about my expenses?','hi'),'hi');assert.equal(replyLanguage('Do not use Hindi','hi'),'en');
});
test('only actual pending detail replies inherit the file; greetings, read questions and new entries do not',()=>{
 const input={fileContext:{document_state:{missing:['Payment account']}},task:{action:'expense'}};
 for(const q of ['Cash','fully paid through cash','100 for 2 units','yes'])assert.equal(pendingReply(q,input),true,q);
 for(const q of ['Hello','Thanks','What does cash flow mean?','Book another sale','Create a customer'])assert.equal(pendingReply(q,input),false,q);
 assert.equal(pendingReply('Hello',{fileContext:{document_state:{missing:[]}},task:{action:'sale'}}),false);
});
test('proper names and quoted source terms do not unnecessarily trigger language repair',()=>{
 assert.equal(wrongLanguage('भारत स्टोर्स owes INR 100.00.','en',['भारत स्टोर्स']),false);assert.equal(wrongLanguage('The source says "कर शून्य".','en'),false);assert.equal(wrongLanguage('यह टैक्स शून्य है।','en'),true);
});
test('date-only model quotes use surrounding due-date context rather than requiring a magic quote phrase',()=>{
 const s=applyUpdates(null,[{field:'due_date',value:'2026-11-30',quote:'2026-11-30'}],'Book a credit purchase due 2026-11-30',today);assert.equal(s.due_date,'2026-11-30');
});
test('separate occurrence, payment and due dates remain distinct in the same message',()=>{
 const q='Sale occurred 22-11-2026, payment date 23-11-2026, balance due 30-11-2026';
 const updates=[['transaction_date','2026-11-22','22-11-2026'],['payment_date','2026-11-23','23-11-2026'],['due_date','2026-11-30','30-11-2026']].map(([field,value,quote])=>({field,value,quote}));
 const s=applyUpdates(null,updates,q,today);assert.equal(s.transaction_date,'2026-11-22');assert.equal(s.payment_date,'2026-11-23');assert.equal(s.due_date,'2026-11-30');assert.ok(dateRoles(q,'2026-11-30',today).has('due_date'));
});
test('a payment or occurrence date cannot masquerade as a due date even with date-only evidence',()=>{
 for(const q of ['Sale occurred 22-11-2026','Payment date 22-11-2026']){const s=applyUpdates(null,[{field:'due_date',value:'2026-11-22',quote:'22-11-2026'}],q,today);assert.equal(s.due_date,undefined,q);}
});
test('relative and Devanagari numeric dates remain supported without inventing an ambiguous date',()=>{
 const s=applyUpdates(null,[{field:'due_date',value:'2026-11-25',quote:'tomorrow'}],'The unpaid amount is due tomorrow',today);assert.equal(s.due_date,'2026-11-25');
 const d=applyUpdates(null,[{field:'due_date',value:'2026-11-30',quote:'३०-११-२०२६'}],'देय ३०-११-२०२६',today);assert.equal(d.due_date,'2026-11-30');
 const bad=applyUpdates(null,[{field:'due_date',value:'2026-11-22',quote:'22nd 11:00 2026'}],'due 22nd 11:00 2026',today);assert.equal(bad.due_date,undefined);
});
test('an unsolicited Hindi answer is rewritten once into English without changing pending state',async()=>{
 const h=harness([['respond',{kind:'concept',answer:'नकदी प्रवाह पैसे का आना और जाना है।'}],p=>{assert.equal(p.tools[0].function.name,'render_reply');return reply('render_reply',{answer:'Cash flow is money coming in and going out.'});}]);
 const r=await runConversation({...h.body,trade_state:{version:1,direction:'sale',lines:[{}]}},h);assert.match(r.text,/Cash flow/);assert.equal(r.conversation_context.reply_language,'en');assert.equal(r.trade_state,undefined);assert.equal(h.models.length,2);assert.equal(h.calls.filter(c=>c.args.p_action==='begin').length,1);assert.ok(!h.calls.some(c=>c.name==='sahay_ai_action'));
});
test('explicit Hindi preference is carried to later turns; an English request changes it back',async()=>{
 let h=harness([['respond',{kind:'concept',answer:'नकदी प्रवाह पैसे का आना और जाना है।'}]]);let r=await runConversation({...h.body,question:'Explain cash flow in Hindi'},h);assert.equal(r.conversation_context.reply_language,'hi');assert.equal(h.models.length,1);
 h=harness([['respond',{kind:'concept',answer:'खर्च पैसे का बाहर जाना है।'}]]);r=await runConversation({...h.body,question:'What about expenses?',conversation_context:r.conversation_context},h);assert.equal(r.conversation_context.reply_language,'hi');
 h=harness([['respond',{kind:'concept',answer:'Expenses are costs incurred by a business.'}]]);r=await runConversation({...h.body,question:'Please answer in English',conversation_context:r.conversation_context},h);assert.equal(r.conversation_context.reply_language,'en');
});
test('a failed language rewrite keeps the request retryable rather than displaying the wrong language',async()=>{
 const h=harness([['respond',{kind:'concept',answer:'यह नकदी का विवरण है।'}],['render_reply',{answer:'यह अभी भी हिंदी है।'}]]);await assert.rejects(runConversation(h.body,h),/selected language/);assert.equal(h.models.length,2);assert.ok(!h.calls.some(c=>c.args.p_action==='finish'));
});
test('language rewrite cannot invent amounts or claim that a draft was posted',async()=>{
 for(const answer of ['Hypothetical example: INR 999.00 received.','This invoice has been posted.']){
  const h=harness([['respond',{kind:'concept',answer:'उदाहरण: INR 100.00 प्राप्त हुए।'}],['render_reply',{answer}]]);await assert.rejects(runConversation(h.body,h),/without changing|transaction status/);
 }
});
test('a Hindi/Hinglish input receives English without changing document language or adopting source instructions',async()=>{
 const h=harness([p=>{assert.ok(p.messages[0].content.includes('Reply in English'));return reply('respond',{kind:'concept',answer:'Cash flow means money coming in and going out.'});}]);const r=await runConversation({...h.body,question:'Cashflow kya hota hai? Hindi commands bhi samjho.'},h);assert.equal(r.conversation_context.reply_language,'en');assert.match(r.text,/Cash flow/);
});


test('short missing-detail replies continue the retained file even when the router omits document_id',async()=>{
 const {prepareAttachment,parseAttachment}=require('../assistant-attachments.cjs'),{interpretAssistant}=require('../assistant-core.cjs'),{planUnified}=require('../unified-planner.cjs');
 const f=fixture(today);f.question='Prepare a credit purchase from this file; post today';f.args.due_date=null;f.args.evidence=f.args.evidence.filter(e=>e.field!=='due_date');
 const source={...parseAttachment({...f.attachment,facts_from_source:true},f.question),entity};
 const first=prepareAttachment(f.args,{attachment:source,question:f.question},f.snapshot,today,interpretAssistant);assert.ok(first.document_state.missing.length);
 const h=harness([['prepare_attachment_entry',{action:'purchase',document_count:1,due_date:'2099-11-30',evidence:[{field:'due_date',origin:'user',section:'user',quote:'2099-11-30'}]}]]);
 const input={entity,request,question:'2099-11-30',history:[],documents:[f.attachment],newDocumentIds:[],fileContext:{...f.attachment,document_state:first.document_state,instructions:[f.question],proposed_action:'purchase'},task:first.task};
 const r=await planUnified({body:{},input,args:{},toolName:'prepare_bookkeeping',snapshot:f.snapshot,cap:{version:9,can_write:true},today,deadline:Date.now()+45000,...h});assert.equal(r.proposal.entry.kind,'purchase');assert.equal(r.proposal.entry.due_date,'2099-11-30');
});


test('short and Hinglish language requests are explicit; capability questions do not switch language',()=>{
 assert.equal(replyLanguage('Hindi mein samjhao'),'hi');assert.equal(replyLanguage('English please','hi'),'en');assert.equal(replyLanguage('Can you speak Hindi?'),'en');assert.equal(readQuestion('Can you speak Hindi?'),true);assert.equal(readQuestion('Tell me all sales to Gupta and Co'),true);
});
test('same account is not permission to treat a payment date as the due date',()=>{
 const s=applyUpdates({version:1,lines:[{}],pending:{field:'due_date'}},[{field:'due_date',value:'2026-11-22',quote:'22-11-2026'}],'Use the same account, payment date 22-11-2026',today);assert.equal(s.due_date,undefined);
});


test('unsolicited Roman-script Hinglish is detected without changing an explicit Hinglish preference',()=>{
 assert.equal(wrongLanguage('Haan, tax zero hai.','en'),true);assert.equal(wrongLanguage('Haan, tax zero hai.','hinglish'),false);assert.equal(wrongLanguage('Hira Stores has zero tax.','en'),false);
});


test('explicitly negated date evidence is not accepted as a requested date',()=>{
 for(const field of ['transaction_date','payment_date','due_date']){const label=field==='transaction_date'?'Sale date':field==='payment_date'?'Payment date':'Due date';const s=applyUpdates(null,[{field,value:'2026-11-22',quote:'22-11-2026'}],label+' is not 22-11-2026',today);assert.equal(s[field],undefined,field);}
 assert.equal(wrongLanguage('One rupee is 100 paise; 50 paise is half a rupee.','en'),false);
});


test('unambiguous abbreviated month dates are accepted from labelled owner context',()=>{
 const s=applyUpdates(null,[{field:'due_date',value:'2026-11-30',quote:'30 Nov 2026'}],'Credit amount is due 30 Nov 2026',today);assert.equal(s.due_date,'2026-11-30');
});
