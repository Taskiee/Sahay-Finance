function wantsSahayAttachmentEntry(question){
 const q=question.trim();return !/^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:what|why|how|which|show|explain|summari[sz]e|read|compare|tell me)\b/i.test(q)&&!/\b(?:do not|don't|not to)\s+(?:book|record|post|import|create|enter)\b/i.test(q)&&/\b(book|record|prepare|import|enter|create)\b/i.test(q);
}

async function sahayAttachmentPayload(doc){
 if(doc.status!=='read'||!doc.sha256)throw Error('This file has not been read. Use a readable PDF, .docx, .xlsx, PNG or JPG. Legacy .doc/.xls need conversion.');
 if(doc.partial)throw Error('Only part of this file was read. Use a smaller complete invoice or receipt to prepare an entry.');
 if(doc.sections.length>200||new TextEncoder().encode(JSON.stringify(doc.sections)).length>15000)throw Error('This file is too long for entry preparation. Use a smaller complete invoice or receipt.');
 return {name:doc.name,sha256:doc.sha256,sections:doc.sections,partial:false,ocr:!!doc.ocr,instructions:[]};
}
function sahayAttachmentCard(turn,index){
 if(turn.answer.document_state?.pending_master&&!turn.answer.draft&&!turn.answer.extraction_review)return sahaySourceMasterCard(turn,index);
 if(turn.answer.extraction_review)return sahayExtractionReviewCard(turn,index);
 const r=turn.answer.draft?.review;if(r?.kind!=='attachment_entry')return null;const result=turn.result||turn.answer.result,saved=turn.invoice_id||turn.answer.invoice_id;
 if(saved)return '<div class="chat-sale-card chat-sale-saved"><strong>✓ Attachment entry saved</strong><p>'+escape(result?.text||'Saved.')+'</p><p>'+buttonLink(result?.route||'reports/All%20Transactions',result?.label||'Open saved entry')+'</p></div>';
 if(turn.sourceReplaced)return '<div class="chat-sale-card"><p>This source was removed or replaced. Prepare a new review from the current document. The older draft cannot be confirmed here.</p></div>';
 if(turn.cancelled)return '<div class="chat-sale-card"><p>This attachment draft was cancelled or replaced. No entry was saved.</p></div>';
 if(turn.reviewEditing)return '<div class="chat-sale-card"><p>These details are being edited. Validate the extraction form again to prepare a fresh approval. Nothing has been saved.</p></div>';
 const source=r.source,disabled=sahayChat.pending||turn.saleBusy||liveWorkspace?.role==='Accountant',line=(k,v)=>'<p>'+escape(k)+' · '+escape(v??'Not stated')+'</p>';
 return '<div class="chat-sale-card"><h3>Review attachment entry</h3>'+line('File',source.name)+line('Original document',source.document_number)+line('Original source date',source.document_date)+line('Posting date',r.date)+line('Printed total',booksMoney(source.total))+line('Currency / tax','INR · no tax')+'<p>'+escape(source.ocr?'OCR was used. Check every name, date and number against the original.':'Text/cell values were extracted. Check the original; extraction does not verify authenticity.')+'</p>'+(/\.xlsx$/i.test(source.name)?'<p>Spreadsheet values may be cached. Formulas are not recalculated; check the workbook total.</p>':'')+sahayCorrectionDetails(r.entry)+'<details class="chat-source-evidence" open><summary>Source excerpts and owner instructions</summary>'+dashboardTable(['Field','Source','Excerpt'],source.evidence.map(e=>[escape(sahayAttachmentFieldLabel(e.field)),escape(e.reference),escape(e.quote)]))+'</details><small>File identity · '+escape(source.sha256.slice(0,16))+'… · Raw file stays in this browser. Excerpts are retained with this review and linked to the record on confirmation.</small><label><input type="checkbox" data-attachment-check="'+index+'" '+(turn.attachmentChecked?'checked ':'')+(disabled?'disabled':'')+'> I checked the source, amounts, dates and payment details.</label><p role="status">'+escape(turn.saleError||'Nothing has been saved.')+'</p><button type="button" class="primary" data-ai-sale="confirm" data-ai-turn="'+index+'" '+(disabled||!turn.attachmentChecked?'disabled':'')+'>Confirm &amp; Post '+escape(r.entry.kind.includes('sale')?'Sale Invoice':r.entry.kind.includes('purchase')?'Purchase Bill':r.entry.kind==='expense'?'Expense':'Entry')+'</button> <button type="button" data-ai-sale="review" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Refresh review</button> <button type="button" data-ai-sale="cancel" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Cancel draft</button></div>';
}

async function loadSahayAttachmentSources(container,entity,record,current){
 try{const {data,error}=await liveAuth.client.rpc('sahay_attachment_sources',{p_entity:entity.id,p_record:record});if(error||!Array.isArray(data)||!data.length||!current()||!container.isConnected)return;
 const panel=document.createElement('section');panel.className='panel';panel.innerHTML='<h2>Source documents</h2><p>Source excerpts retained with confirmed entries. Original files are not stored here.</p>'+data.map(a=>{const s=a.source;return '<details><summary>'+escape(s.name)+' · '+escape(s.document_number||'No source number')+'</summary><p>Original date · '+escape(s.document_date)+' · Printed total · '+booksMoney(s.total)+'</p><p>Confirmed · '+escape(businessDate(new Date(a.confirmed_at)))+(s.ocr?' · OCR used; verify against the original.':'')+'</p>'+dashboardTable(['Field','Source','Excerpt'],s.evidence.map(e=>[escape(sahayAttachmentFieldLabel(e.field)),escape(e.reference),escape(e.quote)]))+'</details>';}).join('');container.append(panel);
 }catch{/* Older databases do not expose attachment provenance yet. */}
}

if(typeof module!=='undefined')module.exports={wantsSahayAttachmentEntry,sahayAttachmentPayload};

function sahayExtractionReviewCard(turn,index){
 const r=turn.answer.extraction_review;
 if(turn.sourceReplaced||turn.cancelled)return '<div class="chat-sale-card">This extraction review was replaced or cancelled.</div>';
 const current=sahayChat.attachmentContext?.sha256===r.sha256&&!turn.reviewProceeded;
 const fields=new Map(r.fields.map(f=>[f.field,f]));
 const fieldErrors={...(r.field_errors||{}),...(turn.reviewFieldErrors||{})};
 const keys=['document_number','document_date','due_date','party_name','payment_terms','account_name','category_name','amount_inr','document_reference','currency','tax_inr','document_total_inr'];
 if(['sale','purchase'].includes(r.action)){const count=Math.max(1,...r.fields.map(f=>/^lines\.(\d+)\./.exec(f.field)).filter(Boolean).map(m=>+m[1]+1));for(let i=0;i<count;i++)keys.push(...['item_name','units','price_inr'].map(k=>'lines.'+i+'.'+k));}
 const readonly=new Set(['document_number','document_total_inr',...['document_date','currency','tax_inr'].filter(k=>fields.has(k))]);
 const disabled=!current||sahayChat.pending||turn.categoryBusy||liveWorkspace?.role==='Accountant'||sahayChat.turns.some(t=>(t.invoice_id||t.answer.invoice_id)&&t.answer.draft?.review.source?.sha256===r.sha256);
 const retained=sahayChat.documents.some(doc=>doc.sha256===r.sha256);
 const saved=sahayChat.turns.some(t=>(t.invoice_id||t.answer.invoice_id)&&t.answer.draft?.review.source?.sha256===r.sha256);
 const lockNote=liveWorkspace?.role==='Accountant'?'Your account is read-only.':sahayChat.pending?'Wait for the current request to finish.':saved?'This document has already been saved. Open the saved entry to review it.':!current?'This earlier review is locked. Select Edit details to continue with this retained document.':'';
 const editButton=!current&&!saved&&retained&&liveWorkspace?.role!=='Accountant'?'<button type="button" data-invoice-edit="'+index+'" '+(sahayChat.pending?'disabled':'')+'>Edit details</button>':'';
 if(turn.reviewProceeded)return '<section class="chat-sale-card" data-invoice-review="'+index+'"><strong>Previous extraction review · '+escape(r.name)+'</strong><p>'+escape(saved?'This document has been saved.':'Details have moved to the latest review or approval below.')+'</p>'+editButton+'</section>';
 const credit=(turn.reviewEdits?.payment_terms??fields.get('payment_terms')?.value)==='credit';
 const controls=keys.filter(k=>(k!=='category_name'||r.action==='expense')&&(k!=='document_reference'||['receipt','payment'].includes(r.action))&&!(r.action==='expense'&&['party_name','payment_terms','due_date'].includes(k))).map(k=>{const f=fields.get(k),label=({document_date:'Transaction date in document',document_total_inr:'Printed total',payment_terms:'Payment status: credit / cash / bank / partial',amount_inr:'Amount paid / received now (for partial settlement or expense)'}[k]||sahayAttachmentFieldLabel(k));return '<label style="display:block;margin:10px 0">'+escape(label)+'<input style="display:block;width:100%;box-sizing:border-box" data-invoice-field="'+escape(k)+'" '+(fieldErrors[k]?'aria-invalid="true" ':'')+'value="'+escape(String(turn.reviewEdits?.[k]??f?.value??''))+'" '+(readonly.has(k)||disabled?'readonly':'')+'><small data-invoice-field-error="'+escape(k)+'" style="'+(fieldErrors[k]?'color:#b4123c':'')+'">'+escape(fieldErrors[k]||(f?'Extracted · '+f.reference:credit&&['account_name','amount_inr'].includes(k)?'Not applicable to an unpaid credit entry':'Missing / not verified — please check the document'))+'</small></label>';}).join('');
 const categoryTools=r.action==='expense'&&r.choices?'<div class="chat-expense-category"><label>Saved expense categories<select data-invoice-category '+(disabled?'disabled':'')+'><option value="">Choose a saved category</option>'+r.choices.categories.map(name=>'<option value="'+escape(name)+'">'+escape(name)+'</option>').join('')+'</select></label><p>Create category uses the expense category entered above. It does not post the expense.</p><button type="button" data-invoice-create-category '+(disabled?'disabled':'')+'>Create category</button> <button type="button" data-invoice-refresh-categories '+(disabled?'disabled':'')+'>Refresh saved categories</button><p role="status">'+escape(turn.categoryStatus||'')+'</p></div>':'';
 const original=fields.get('document_date')?.value;
 return '<section class="chat-sale-card" data-invoice-review="'+index+'"><h3>Review extracted invoice</h3><p>'+escape(r.name)+' · '+escape(r.action)+'</p><p>Step 1 of 2 · Check the extracted details. No entry or posting has been created.</p>'+(lockNote?'<p role="status">'+escape(lockNote)+'</p>':'')+editButton+controls+categoryTools+'<details><summary>Source excerpts</summary>'+dashboardTable(['Field','Source','Excerpt'],r.fields.map(f=>[escape(sahayAttachmentFieldLabel(f.field)),escape(f.reference),escape(f.quote)]))+'</details>'+sahayExtractionDiagnosticsHTML(r)+(original!==r.today?'<p>The document date is '+escape(original||'not verified')+'. Historical posting from files is currently unsupported; the original date remains with the saved source.</p><label><input type="checkbox" data-invoice-today '+(turn.reviewToday?'checked ':'')+(disabled?'disabled':'')+'> I choose posting today ('+escape(r.today)+') while retaining the original document date.</label>':'<p>Posting date · '+escape(r.today)+'</p>')+'<p role="status">'+escape(turn.reviewError||'Correct any missing details above. Validation follows; saving requires a separate confirmation.')+'</p><button type="button" class="primary" data-invoice-proceed="'+index+'" '+(disabled?'disabled':'')+'>'+(turn.reviewBusy?'Validating…':({sale:'Confirm Sale Invoice',purchase:'Confirm Purchase Bill',expense:'Confirm Expense',receipt:'Confirm Collection',payment:'Confirm Supplier Payment'}[r.action]||'Confirm Entry'))+'</button></section>';
}
function wireSahayExtractionReviews(){
 for(const button of sahayPanel.querySelectorAll('[data-invoice-edit]'))button.addEventListener('click',()=>{
  const turn=sahayChat.turns[Number(button.dataset.invoiceEdit)],r=turn?.answer.extraction_review;
  if(!r||turn.cancelled||turn.sourceReplaced||sahayChat.pending||sahayChat.listening||liveWorkspace?.role==='Accountant')return;
  const document=sahayChat.documents.find(d=>d.sha256===r.sha256);
  if(!document||sahayChat.turns.some(t=>(t.invoice_id||t.answer.invoice_id)&&t.answer.draft?.review.source?.sha256===r.sha256))return;
  const previous=sahayChat.attachmentContext?.sha256===r.sha256?sahayChat.attachmentContext:turn.sourceContext;
  sahayChat.attachmentContext={...(previous||{}),name:document.name,sha256:document.sha256,sections:document.sections,partial:!!document.partial,ocr:!!document.ocr,document_state:turn.answer.document_state||document.document_state,instructions:previous?.instructions||[turn.question],proposed_action:r.action};
  for(const other of sahayChat.turns){
   if(other.answer.extraction_review?.sha256===r.sha256)other.reviewProceeded=other!==turn;
   if(other.answer.draft?.review.source?.sha256===r.sha256&&!other.invoice_id&&!other.answer.invoice_id)other.reviewEditing=true;
  }
  turn.reviewProceeded=false;turn.reviewError='Edit the details below, then confirm them to prepare a fresh approval.';
  renderSahayChat();sahayPanel.querySelector('[data-invoice-review="'+button.dataset.invoiceEdit+'"] [data-invoice-field]:not([readonly])')?.focus();
 });
 for(const button of sahayPanel.querySelectorAll('[data-source-master]'))button.addEventListener('click',async()=>{
  const turn=sahayChat.turns[Number(button.dataset.sourceMaster)],pending=turn?.answer.document_state?.pending_master;
  if(!pending||sahayChat.pending||sahayChat.listening)return;
  if(sahayChat.attachmentContext?.sha256!==turn.answer.document_state.sha256){turn.masterError='This source is no longer active. Review the current file first.';renderSahayChat();return;}
  if(sahayChat.draft.trim()||sahayChat.files.length){turn.masterError='Send or clear the current draft before continuing.';renderSahayChat();return;}
  sahayChat.draft=button.dataset.sourceMasterChoice==='existing'?'Use existing':'Create new';await sendSahayQuestion();
  if(sahayChat.error)turn.masterError=sahayChat.error;else turn.masterHandled=true;renderSahayChat();
 });

 for(const section of sahayPanel.querySelectorAll('[data-invoice-review]')){
  const index=Number(section.dataset.invoiceReview),turn=sahayChat.turns[index];
  const r=turn.answer.extraction_review,normal=value=>String(value||'').normalize('NFKC').trim().toLowerCase();
  section.querySelector('[data-invoice-category]')?.addEventListener('change',event=>{
   if(!event.target.value)return;turn.reviewEdits||={};turn.reviewEdits.category_name=event.target.value;
   if(r.field_errors)delete r.field_errors.category_name;if(turn.reviewFieldErrors)delete turn.reviewFieldErrors.category_name;
   renderSahayChat();
  });
  async function categoryAction(create){
   if(sahayChat.pending||turn.categoryBusy||turn.reviewProceeded||liveWorkspace?.role==='Accountant'||sahayChat.attachmentContext?.sha256!==r.sha256)return;
   const entity=liveWorkspace;if(!entity)return;
   const current=()=>liveWorkspace?.id===entity.id&&sahayChat.turns.includes(turn)&&sahayChat.attachmentContext?.sha256===r.sha256;
   const name=(turn.reviewEdits?.category_name??r.fields.find(f=>f.field==='category_name')?.value??'').trim();
   if(create&&(!name||name.length>100)){turn.categoryStatus='Enter an expense category of 1–100 characters first.';renderSahayChat();return;}
   turn.categoryBusy=true;turn.categoryStatus=create?'Saving the category only. No expense is being posted.':'Refreshing saved categories.';renderSahayChat();
   try{
    const fetchChoices=async()=>{const {data,error}=await liveAuth.client.rpc('sahay_finance_snapshot',{p_entity:entity.id});if(error)throw error;if(!Array.isArray(data?.expense_categories))throw Error('Saved categories could not be loaded.');return data.expense_categories.map(c=>c.name);};
    let names=await fetchChoices();
    if(create&&!names.some(n=>normal(n)===normal(name))){
     if(turn.categoryRequest?.name!==name)turn.categoryRequest={name,id:crypto.randomUUID()};
     const {error}=await liveAuth.client.rpc('sahay_expenses',{p_entity:entity.id,p_request:turn.categoryRequest.id,p_action:'category',p_data:{name}});if(error)throw error;
     names=await fetchChoices();
    }
    if(!current())return;r.choices={...(r.choices||{}),categories:names};
    const matched=names.find(n=>normal(n)===normal(name));
    if(matched){turn.reviewEdits||={};turn.reviewEdits.category_name=matched;if(r.field_errors)delete r.field_errors.category_name;if(turn.reviewFieldErrors)delete turn.reviewFieldErrors.category_name;}
    turn.categoryStatus=matched?'Category ready. Select Confirm Expense to review the expense; nothing has been posted.':'Saved categories refreshed. Choose one from the list.';
   }catch(error){if(current())turn.categoryStatus=error.message||'Could not save the category. Your expense details are kept.';}
   finally{turn.categoryBusy=false;if(current())renderSahayChat();}
  }
  section.querySelector('[data-invoice-create-category]')?.addEventListener('click',()=>categoryAction(true));
  section.querySelector('[data-invoice-refresh-categories]')?.addEventListener('click',()=>categoryAction(false));
  for(const input of section.querySelectorAll('[data-invoice-field]:not([readonly])')){input.addEventListener('input',()=>{turn.reviewEdits||={};turn.reviewEdits[input.dataset.invoiceField]=input.value;});input.addEventListener('blur',()=>{if(!input.value.trim())return;const parsed=sahayInvoiceInputs.field(input.dataset.invoiceField,input.value,turn.answer.extraction_review.today);const note=section.querySelector('[data-invoice-field-error="'+input.dataset.invoiceField+'"]');if(parsed.error){if(note){note.textContent=parsed.error;note.style.color='#b4123c';}input.setAttribute('aria-invalid','true');}else{const changed=input.value!==parsed.value;input.value=parsed.value;turn.reviewEdits||={};turn.reviewEdits[input.dataset.invoiceField]=parsed.value;input.removeAttribute('aria-invalid');if(changed&&note){note.textContent='Interpreted as '+parsed.value;note.style.color='';}}});}
  section.querySelector('[data-invoice-today]')?.addEventListener('change',e=>{turn.reviewToday=e.target.checked;});
  section.querySelector('[data-invoice-proceed]')?.addEventListener('click',async()=>{
   if(sahayChat.pending||sahayChat.listening||(sahayChat.draft.trim()&&sahayChat.draft.trim()!==sahayChat.invoiceReviewSubmission?.question)||sahayChat.files.length){turn.reviewError='Send or clear your current draft and queued files before proceeding.';renderSahayChat();return;}
   const r=turn.answer.extraction_review;
   if(sahayChat.attachmentContext?.sha256!==r.sha256){turn.reviewError='The source changed. Review the current file first.';renderSahayChat();return;}
   if(r.fields.find(f=>f.field==='document_date')?.value!==r.today&&!turn.reviewToday){turn.reviewError='Choose posting today above, or keep this review without posting. The original date will not be changed.';renderSahayChat();return;}
   const values=Object.fromEntries(r.fields.map(f=>[f.field,String(f.value)]));Object.assign(values,turn.reviewEdits||{});turn.reviewFieldErrors={};
   for(const [key,value] of Object.entries(values)){if(!value.trim())continue;const parsed=sahayInvoiceInputs.field(key,value,r.today);if(parsed.error)turn.reviewFieldErrors[key]=parsed.error;else values[key]=parsed.value;}
   const trade=['sale','purchase'].includes(r.action),terms=values.payment_terms;
   const required=['document_date','document_total_inr','currency','tax_inr',...(trade?['party_name','payment_terms']:r.action==='expense'?['category_name','account_name','amount_inr']:['party_name','account_name','amount_inr','document_reference'])];
   if(trade){for(const key of new Set([...Object.keys(values),...Array.from({length:Math.max(1,...Object.keys(values).map(k=>/^lines\.(\d+)\./.exec(k)).filter(Boolean).map(m=>+m[1]+1))},(_,i)=>['item_name','units','price_inr'].map(k=>'lines.'+i+'.'+k)).flat()]))if(/^lines\.\d+\.(?:item_name|units|price_inr)$/.test(key))required.push(key);if(['credit','partial'].includes(terms))required.push('due_date');if(['cash','bank','partial'].includes(terms))required.push('account_name');if(terms==='partial')required.push('amount_inr');if(!['credit','cash','bank','partial'].includes(terms))turn.reviewFieldErrors.payment_terms='Use credit, cash, bank or partial.';}
   for(const key of required)if(!values[key]?.trim())turn.reviewFieldErrors[key]='This detail is required.';
   if(r.action==='expense'&&r.choices&&!r.choices.categories.some(name=>normal(name)===normal(values.category_name)))turn.reviewFieldErrors.category_name='This category is not saved. Choose a saved category below, or select Create category.';
   if(values.due_date&&['credit','partial'].includes(terms)&&values.due_date<r.today)turn.reviewFieldErrors.due_date='The due date cannot precede today for this entry posted today.';
   if(values.currency!=='INR')turn.reviewFieldErrors.currency='Only INR is supported.';if(!/^0(?:\.0{1,2})?$/.test(values.tax_inr||''))turn.reviewFieldErrors.tax_inr='Tax-bearing documents require the normal review process.';
   if(!Object.keys(turn.reviewFieldErrors).length){
    const printed=Math.round(Number(values.document_total_inr)*100);let computed;
    if(trade){computed=Object.keys(values).filter(k=>/^lines\.\d+\.units$/.test(k)).reduce((sum,k)=>sum+Number(values[k])*Math.round(Number(values[k.replace(/units$/,'price_inr')])*100),0);if(!Number.isSafeInteger(computed)||computed!==printed)turn.reviewFieldErrors.document_total_inr='Item total INR '+(computed/100).toFixed(2)+' does not match printed total INR '+(printed/100).toFixed(2)+'. Correct the line values or provide a corrected source.';if(terms==='partial'&&Math.round(Number(values.amount_inr)*100)>=printed)turn.reviewFieldErrors.amount_inr='A partial payment must be less than the full invoice total.';}
    else if(Math.round(Number(values.amount_inr)*100)!==printed)turn.reviewFieldErrors.amount_inr='The entry amount must match the printed document total.';
   }
   if(Object.keys(turn.reviewFieldErrors).length){turn.reviewError='Please fill or correct the highlighted details. Nothing was submitted.';renderSahayChat();sahayPanel.querySelector('[data-invoice-review="'+index+'"] [data-invoice-field-error][style*="b4123c"]')?.scrollIntoView({block:'center'});return;}
   const beforeValues=Object.fromEntries(r.fields.map(f=>[f.field,String(f.value)]));turn.reviewEdits=Object.fromEntries(Object.entries(values).filter(([k,v])=>v!==beforeValues[k]));
   const edits=Object.fromEntries(Object.entries(turn.reviewEdits||{}).filter(([k,v])=>v.trim()&&String(r.fields.find(f=>f.field===k)?.value??'')!==v));
   const question='Proceed with reviewed invoice details for this '+r.action+'.'+(turn.reviewToday?' Post today.':'')+'\n'+Object.entries(edits).map(([k,v])=>k+' = '+v).join('\n');
   if(question.length>1000){turn.reviewError='Too many corrections for one request. Correct a smaller set first.';renderSahayChat();return;}
   const normalQuestion=question.trim();const before=sahayChat.turns.length;
   turn.reviewBusy=true;turn.reviewError='Validating the reviewed details. Nothing is being posted yet.';
   sahayChat.invoiceReviewSubmission={question:normalQuestion,edits,sha256:r.sha256,turnIndex:index};sahayChat.draft=normalQuestion;
   try{const returned=await sendSahayQuestion();if(sahayChat.error){turn.reviewError=sahayChat.error;}else if(returned?.extraction_review?.sha256===r.sha256){turn.reviewProceeded=false;turn.reviewError=returned.text;}else if(sahayChat.turns.length>before){turn.reviewProceeded=true;turn.reviewError='Validation finished. See the latest response below for approval or required corrections.';sahayPanel.querySelector('.chat-turn:last-child')?.scrollIntoView({block:'start'});}else turn.reviewError='Validation did not complete. Your details are kept; please retry.';}catch(error){turn.reviewError=error.message||'Validation failed. Your details are kept; please retry.';}finally{turn.reviewBusy=false;renderSahayChat();}

  });
 }
}

function sahayExtractionDiagnosticsHTML(review){
 const d=review.diagnostics;if(!d)return '';
 const source=sahayChat.documents.find(doc=>doc.sha256===review.sha256)||(sahayChat.attachmentContext?.sha256===review.sha256?sahayChat.attachmentContext:null);
 const block=text=>'<pre style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto;background:#f3f5f8;padding:10px">'+escape(text)+'</pre>';
 const text=source?.sections?.map(s=>s.reference+'\n'+s.text).join('\n\n');
 return '<details class="chat-extraction-diagnostics"><summary>Extraction diagnostics: PDF text → Groq → validation</summary><p>Read-only troubleshooting. This does not approve or post anything. Values below are from this extraction attempt, not a fresh model call.</p><h4>1. Text extracted in your browser</h4>'+block(text||'Source text is no longer available in this conversation.')+'<h4>2. Structured response</h4><p>'+escape(d.origin)+'</p>'+block(JSON.stringify({fields:d.fields,evidence:d.evidence},null,2))+'<h4>3. Application field checks</h4>'+dashboardTable(['Field','Result','Value checked','Reason'],d.validation.map(row=>[escape(sahayAttachmentFieldLabel(row.field)),escape(row.status),escape(String(row.value??'')),escape(row.reason)]))+'<p>Accepted means the excerpt verifies that field; it does not mean the full entry is valid or posted. Omitted fields, evidence rejection and later accounting restrictions are different checks. No API keys or provider configuration are included.</p></details>';
}

function sahaySourceMasterCard(turn,index){
 const p=turn.answer.document_state.pending_master,label=p.kind==='item'?'Item':p.party_kind==='supplier'?'Supplier':'Customer';
 const disabled=turn.masterHandled||turn.sourceReplaced||sahayChat.pending||liveWorkspace?.role==='Accountant';
 return '<section class="chat-sale-card"><h3>Missing '+escape(label.toLowerCase())+'</h3><p>'+escape(p.name)+'</p><p>The document is retained. Creating this master needs its own review and approval; it does not post the purchase or sale.</p><p role="status">'+escape(turn.masterError||(p.awaiting_unit?'Please supply the item unit in the message box.':'Choose how to continue.'))+'</p>'+(p.awaiting_unit?'':'<button type="button" class="primary" data-source-master="'+index+'" '+(disabled?'disabled ':'')+'>Prepare '+label+'</button> <button type="button" data-source-master="'+index+'" data-source-master-choice="existing" '+(disabled?'disabled ':'')+'>Choose existing '+label.toLowerCase()+'</button>')+'</section>';
}

/* While Sahay asks a question about a file (before the review card), show what it read from the file. */
function sahayFileReadHTML(turn){
 const source=turn.sourceContext;
 if(!turn.answer?.attachment_pending||turn.answer.extraction_review||!source?.sections?.length)return '';
 const text=source.sections.map(s=>(s.reference?s.reference+'\n':'')+s.text).join('\n\n').slice(0,20000);
 return '<details class="chat-extraction-diagnostics chat-file-read"><summary>What Sahay read from '+escape(source.name||'this file')+'</summary><p>Text read from the file in your browser'+(source.ocr?' (including recognised scanned text)':'')+'. Nothing has been posted. Check amounts against the original document.</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto;background:#f3f5f8;padding:10px">'+escape(text)+'</pre></details>';
}
