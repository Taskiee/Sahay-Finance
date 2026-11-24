const sahayAI={status:null,loading:null};
function isSahaySaleIntent(question){return /\b(book|create|record|make|raise|prepare|add|sell|buy|open|navigate|pay|paid|received|collect|spend|spent|transfer|borrow|repay|schedule|adjust|convert|return|refund|cancel|reverse|correct|change|edit)\b/i.test(question);}
async function loadSahayAIStatus(){
 if(!liveWorkspace||location.protocol==='file:')return;
 if(!sahayAI.loading){
  sahayAI.loading=fetch('/api/ask-sahay',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(async response=>{
   if(!response.ok)throw new Error('AI availability check failed.');
   const status=await response.json();
   if(typeof status.enabled!=='boolean')throw new Error('Invalid AI availability response.');
   return status;
  }).catch(()=>({enabled:false,unavailable:true})).then(status=>{sahayAI.status=status;if(!sahayPanel.hidden)renderSahayChat();return status;}).finally(()=>{sahayAI.loading=null;});
 }
 return sahayAI.loading;
}
function sahayAIModeHTML(){
 if(!liveWorkspace)return '<div class="chat-mode"><p class="chat-connection">Sample preview — Groq is not being used.</p><a href="index.html#choose">Sign in and select your business</a></div>';
 return '';
}
function sahaySaleCard(turn,index){
 const attachment=sahayAttachmentCard(turn,index);if(attachment!==null)return attachment;
 const correction=sahayCorrectionCard(turn,index);if(correction!==null)return correction;
 const document=sahayDocumentCard(turn,index);if(document!==null)return document;
 const daily=sahayDailyCard(turn,index);if(daily!==null)return daily;
 const draft=turn.answer.draft;if(!draft)return '';
 if(draft.review.kind==='dated_trade'){
  const r=draft.review,saved=turn.invoice_id||turn.answer.invoice_id;
  if(saved)return '<div class="chat-sale-card"><strong>✓ '+escape(r.trade_kind==='sale'?'Sale':'Purchase')+' saved</strong><p>'+buttonLink(turn.result?.route||turn.answer.result?.route||(r.trade_kind==='sale'?'invoice':'bill')+'/view/'+saved,turn.result?.label||'Open saved record')+'</p></div>';
  if(turn.cancelled)return '<p>This draft was cancelled or replaced. Nothing was posted.</p>';
  const disabled=sahayChat.pending||turn.saleBusy||liveWorkspace?.role==='Accountant';
  return '<div class="chat-sale-card"><h3>Review '+escape(r.trade_kind==='sale'?'sale invoice':'purchase bill')+'</h3><p>Party · '+escape(r.party_name)+'</p><p>Transaction date · '+escape(r.date)+'</p><p>Settlement · '+escape(r.terms)+'</p>'+(r.terms==='credit'?'<p>Due date · '+escape(r.due_date)+'</p>':'<p>Payment date · '+escape(r.payment_date)+'</p><p>Account · '+escape(r.account_name)+'</p><p>Paid · '+booksMoney(r.paid_amount)+'</p>')+(r.terms==='partial'?'<p>Remaining outstanding · '+booksMoney(r.total-r.paid_amount)+'</p><p>Remainder due · '+escape(r.due_date)+'</p>':'')+dashboardTable(['Item','Quantity','Price/unit','Amount'],r.lines.map(l=>[escape(l.name),l.units,booksMoney(l.price),booksMoney(l.units*l.price)]))+'<p><strong>Total · '+booksMoney(r.total)+'</strong></p><p>'+escape(turn.saleError||'Nothing has been posted. Recording time is retained separately from the transaction date.')+'</p><button type="button" class="primary" data-ai-sale="confirm" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Confirm '+(r.trade_kind==='sale'?'Sale':'Purchase')+'</button> <button type="button" data-ai-sale="review" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Refresh review</button> <button type="button" data-ai-sale="cancel" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Cancel draft</button></div>';
 }
 const review=draft.review,kind=review.kind||'sale',labels={sale:'Sale',purchase:'Purchase',settled_sale:'Sale',settled_purchase:'Purchase',expense:'Expense',recurring_expense:'Recurring Expense',expected_date:'Expected Date',receipt:'Collection',payment:'Payment'},label=labels[kind];
 const invoice=turn.invoice_id||turn.answer.invoice_id,result=turn.result||turn.answer.result;
 if(invoice)return '<div class="chat-sale-card chat-sale-saved"><div class="chat-sale-success"><span aria-hidden="true">✓</span><strong>'+label+' saved</strong></div><p>'+buttonLink(result?.route||(kind==='purchase'?'bill':'invoice')+'/view/'+invoice,result?.label||(kind==='purchase'?'Open saved purchase bill':'Open saved invoice'))+'</p></div>';
 if(turn.cancelled)return '<div class="chat-sale-card"><p>This draft was cancelled or replaced. Nothing was posted from it.</p></div>';
 const disabled=sahayChat.pending||turn.saleBusy||liveWorkspace?.role==='Accountant',trade=['sale','purchase','settled_sale','settled_purchase'].includes(kind),settled=kind.startsWith('settled_'),purchase=kind==='purchase'||kind==='settled_purchase',planned=kind==='expected_date';
 const expenseNotice=kind==='expense'?'<p>Standalone paid expense. For a recurring plan, ask to pay its pending occurrence.</p>':kind==='recurring_expense'?'<p>This marks the selected occurrence Paid and removes its pending forecast commitment.</p>':planned?'<p>Only the expected date changes. Issued due dates stay unchanged. No money is recorded.</p>':review.note?'<p>Payment notes are review context only.</p>':'';
 const details=trade?'<p>'+(purchase?'Supplier':'Customer')+' · '+escape(review.party_name)+'</p>'+(settled?'<p>Full settlement today · '+escape(review.account_name)+' · '+escape(review.date)+'</p>':'<p>Due date · '+escape(review.due_date)+'</p>')+dashboardTable(['Item','Quantity','Price/unit','Amount'],review.lines.map(line=>[escape(line.name)+'<br><small>Available stock · '+escape(line.stock_units)+'</small>',line.units,booksMoney(line.price),booksMoney(line.units*line.price)])):planned?'<p>Party · '+escape(review.party_name)+'</p><p>Document · '+escape(review.document_id?.slice(0,8))+'</p><p>New expected date · '+escape(review.expected_date)+'</p>'+(review.new_note!==null&&review.new_note!==undefined?'<p>Promise note · '+escape(review.new_note)+'</p>':'')+dashboardTable(['Line','Due date (unchanged)','Previous expected'],review.source_rows.map(r=>[escape(r.id.slice(0,8)),escape(r.due_date||'Not set'),escape(r.expected_date||'Not set')])):'<p>Date · '+escape(review.date)+'</p><p>Account · '+escape(review.account_name)+'</p>'+(['expense','recurring_expense'].includes(kind)?'<p>Category · '+escape(review.category_name)+'</p>'+(kind==='recurring_expense'?'<p>Plan · '+escape(review.plan_name)+'</p><p>Occurrence · '+escape(review.occurrence_id?.slice(0,8))+' · Due '+escape(review.due_date)+'</p><p>Planned amount · '+booksMoney(review.planned_amount)+'</p>':''):'<p>Party · '+escape(review.party_name)+'</p><p>Document · '+escape(review.document_id?.slice(0,8))+'</p><p>Outstanding · '+booksMoney(review.outstanding)+'</p>')+'<p>'+escape(review.note||'')+'</p>';
 return '<div class="chat-sale-card"><h3>Review '+(trade?(settled?'fully paid ':'credit '):'')+label.toLowerCase()+'</h3>'+expenseNotice+details+'<p><strong>'+(planned?'Outstanding · ':'Total · ')+booksMoney(review.total)+'</strong></p>'+(trade?'<p>'+(settled?'Document and full '+(purchase?'payment':'receipt')+' will be saved together.':'On credit · '+(purchase?'No payment':'No receipt')+' recorded.')+' Tax-free amounts under the current billing model.</p>':'')+'<p>'+escape(turn.saleError||'Nothing has been posted.')+'</p><button type="button" class="primary" data-ai-sale="confirm" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Confirm '+label+'</button> <button type="button" data-ai-sale="review" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Refresh review</button>'+(turn.answer.assistant_version===2?' <button type="button" data-ai-sale="cancel" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Cancel draft</button>':'')+'</div>';
}
function wireSahayAI(){
 if(typeof wireSahayExtractionReviews==='function')wireSahayExtractionReviews();
 for(const input of sahayPanel.querySelectorAll('[data-attachment-check]'))input.addEventListener('change',()=>{const turn=sahayChat.turns[Number(input.dataset.attachmentCheck)];if(turn&&!turn.saleBusy&&!sahayChat.pending){turn.attachmentChecked=input.checked;renderSahayChat();}});
 for(const button of sahayPanel.querySelectorAll('[data-ai-sale]'))button.addEventListener('click',async()=>{
  const turn=sahayChat.turns[Number(button.dataset.aiTurn)],entity=liveWorkspace;if(sahayChat.mode==='ask'||!turn||turn.cancelled||turn.sourceReplaced||turn.saleBusy||sahayChat.pending||turn.invoice_id||!entity)return;
  let continueTrade=null;const attachment=turn.answer.draft?.review.kind==='attachment_entry';if(attachment&&button.dataset.aiSale==='confirm'&&!turn.attachmentChecked)return;
  const action=attachment&&button.dataset.aiSale==='confirm'?'confirm_attachment':button.dataset.aiSale;turn.saleBusy=true;turn.saleError=['confirm','confirm_attachment'].includes(action)?'Saving transaction…':'Refreshing source data…';renderSahayChat();
  try{
   const {data,error}=await liveAuth.client.rpc(turn.answer.assistant_version===2?'sahay_ai_action':'sahay_ai_sale',{p_entity:entity.id,p_request:turn.answer.draft.request_id,p_action:action,p_version:turn.answer.draft.version});if(error)throw error;
   if(liveWorkspace?.id!==entity.id)return;
   if(data.cancelled){turn.cancelled=true;if(sahayChat.activeDraft===turn.answer.draft.request_id){sahayChat.activeDraft=null;sahayChat.assistantTask=null;sahayChat.resumeTask=null;sahayChat.tradeState=null;sahayChat.bookkeepingOrigin=null;sahayChat.attachmentContext=null;}}
   else if(data.invoice_id){turn.invoice_id=data.invoice_id;turn.result=data.result;const parent=turn.answer.continuation_task;if(['create_party','create_item'].includes(turn.answer.draft.review.kind)&&parent){continueTrade=parent;sahayChat.resumeTask=parent;sahayChat.assistantTask=parent;}if(sahayChat.activeDraft===turn.answer.draft.request_id){sahayChat.activeDraft=null;sahayChat.assistantTask=continueTrade;if(!continueTrade||!turn.answer.source_continuation||turn.answer.source_continuation.sha256!==sahayChat.attachmentContext?.sha256)sahayChat.attachmentContext=null;if(!continueTrade){sahayChat.resumeTask=null;sahayChat.tradeState=null;sahayChat.bookkeepingOrigin=null;}}if(data.result?.record_id&&sahayChat.conversationContext){sahayChat.conversationContext.references=[{id:data.result.record_id,type:data.result.kind||'record'}];}
   turn.answer.text=turn.answer.draft.review.kind==='purchase'?'Credit purchase saved. Open the purchase bill to view the posted entry.':'Credit sale saved. Open the invoice to view the posted entry.';if(data.result?.text)turn.answer.text=data.result.text;turn.saleError='';render();}
   else {turn.answer.draft=data;turn.attachmentChecked=false;turn.saleError='Review refreshed. Check these details before confirming.';}
  }catch(error){if(liveWorkspace?.id===entity.id)turn.saleError=error.message||'Could not save. Retry uses the same transaction request.';}
  finally{turn.saleBusy=false;if(liveWorkspace?.id===entity.id)renderSahayChat();}
  if(continueTrade&&liveWorkspace?.id===entity.id&&sahayChat.mode!=='ask'&&!sahayChat.pending&&!sahayChat.draft.trim()&&!sahayChat.files.length){sahayChat.assistantTask=continueTrade;sahayChat.draft='Continue my pending '+continueTrade.action+' using the confirmed master record. Keep the previously supplied details and clarify anything still missing.';await sendSahayQuestion();}
 });
}
async function requestSahayAISale(question,signal,{attachment=null,conversation=false,fileContext=null,documents=[],newDocumentIds=[]}={}){
 if(!liveWorkspace)throw new Error('Sign in and select a business to prepare a sale or purchase.');
 if(location.protocol==='file:')throw new Error('Open the hosted Sahay website to use AI transaction entry.');
 const entity=liveWorkspace;
 const {data:session,error}=await liveAuth.client.auth.getSession();if(error||!session.session?.access_token)throw new Error('Sign in again to use AI transaction entry.');
 const history=sahayChat.turns.filter(turn=>(turn.mode||'ask')===sahayChat.mode&&turn.answer.aiSale&&!turn.answer.topic&&!turn.answer.attachment_pending&&turn.answer.draft?.review.kind!=='attachment_entry'&&!turn.files.length).slice(-2).flatMap(turn=>[{role:'user',content:turn.question.slice(0,700)},{role:'assistant',content:(turn.answer.text+(turn.answer.draft?(turn.invoice_id?' Confirmed and saved record: '+turn.invoice_id+'. Review context: ':' Prepared draft: ')+JSON.stringify(turn.answer.draft.review):'')).slice(0,700)}]);
 const conversationHistory=conversation?sahayChat.turns.filter(turn=>!turn.answer.attachment_pending&&turn.answer.draft?.review.kind!=='attachment_entry').slice(fileContext?-2:-6).flatMap(turn=>[{role:'user',content:turn.question.slice(0,1600)},{role:'assistant',content:(turn.answer.text+(turn.answer.draft?' Draft reference: '+turn.answer.draft.request_id+'; UI state: '+(turn.invoice_id?'saved':turn.cancelled?'cancelled':'awaiting confirmation')+'.':'')+(turn.result?.record_id?' Confirmed record reference: '+turn.result.record_id+'; '+turn.result.route:'')).slice(0,1600)}]):[];
 const previous=sahayChat.turns.filter(turn=>(turn.mode||'ask')===sahayChat.mode&&turn.answer.aiSale&&!turn.answer.topic&&!turn.answer.attachment_pending&&turn.answer.draft?.review.kind!=='attachment_entry'&&!turn.files.length).at(-1)?.answer;
 const intent=previous?.transaction_kind||previous?.draft?.review.kind;
 const reviewSubmission=sahayChat.invoiceReviewSubmission?.question===question?sahayChat.invoiceReviewSubmission:null;
 const body={invoice_review_flow:1,...(reviewSubmission?{invoice_review_submit:true,invoice_review_edits:reviewSubmission.edits}:{}),assistant_version:2,client_chat_id:typeof sahayHistory!=='undefined'?sahayHistory.active:null,mode:sahayChat.mode,...(sahayChat.mode!=='ask'&&sahayAI.status?.structured_trade?{trade_protocol:1,trade_state:sahayChat.tradeState}:{}),entity:entity.id,question,history:attachment?[]:conversation?conversationHistory:history,...(conversation?{conversation_version:1,mode:sahayChat.mode,new_document_ids:newDocumentIds,documents_context:documents.map(d=>({name:d.name,sha256:d.sha256,partial:!!d.partial,ocr:!!d.ocr,sections:d.sections,...(d.document_state?{document_state:d.document_state}:{})})),conversation_context:sahayChat.conversationContext||null,...(fileContext?{attachment_context:fileContext}:{}),page:location.hash.slice(1)||'home'}:{}),...(attachment?{attachment}:{}),resume_task:!attachment&&sahayChat.mode!=='ask'?sahayChat.resumeTask:null,bookkeeping_origin:!attachment&&sahayChat.mode!=='ask'?(sahayChat.bookkeepingOrigin||question):null,task:!attachment&&sahayChat.mode!=='ask'?sahayChat.assistantTask||null:null,replace_request:sahayChat.activeDraft||null,...(['sale','purchase'].includes(intent)?{intent}:{})};
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)));const signature=Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
 const key='sahay-ai-message/'+entity.id;let pending;try{pending=JSON.parse(sessionStorage.getItem(key));}catch{}
 if(pending?.signature!==signature)pending={signature,id:crypto.randomUUID()};
 try{sessionStorage.setItem(key,JSON.stringify(pending));}catch{}
 const response=await fetch('/api/ask-sahay',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.session.access_token},body:JSON.stringify({...body,request:pending.id}),signal:AbortSignal.any([signal,AbortSignal.timeout(conversation?65000:55000)].filter(Boolean))});
 const result=await response.json();if(!response.ok)throw new Error(result.error||'AI transaction entry is unavailable. Retry or use the normal entry screens.');
 if(liveWorkspace?.id!==entity.id)throw new Error('Business changed while preparing the transaction.');
 try{sessionStorage.removeItem(key);}catch{}
 if(result.attachment_selection&&result.attachment_pending){
  const source=documents.find(d=>d.sha256===result.attachment_selection.sha256)||(fileContext?.sha256===result.attachment_selection.sha256?fileContext:null);
  if(source){const previous=fileContext?.sha256===source.sha256?fileContext.instructions||[]:[];result.attachmentContext={name:source.name,sha256:source.sha256,sections:source.sections,partial:!!source.partial,ocr:!!source.ocr,...(result.document_state?{document_state:result.document_state}:{}),instructions:[...previous,question].slice(-6),...(result.attachment_selection.proposed_action?{proposed_action:result.attachment_selection.proposed_action}:{})};}
 }
 return {...result,aiSale:true,...(attachment?{trade_state:null}:{}),...((attachment||fileContext)&&!result.attachmentContext&&result.attachment_pending&&!result.cancel&&!result.invoice_id?{attachmentContext:{...(attachment||fileContext),instructions:[...((attachment||fileContext).instructions||[]),question]}}:{})};
}
