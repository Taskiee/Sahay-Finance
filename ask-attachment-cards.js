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
 if(turn.answer.extraction_review)return sahayExtractionReviewCard(turn,index);
 const r=turn.answer.draft?.review;if(r?.kind!=='attachment_entry')return null;const result=turn.result||turn.answer.result,saved=turn.invoice_id||turn.answer.invoice_id;
 if(saved)return '<div class="chat-sale-card chat-sale-saved"><strong>✓ Attachment entry saved</strong><p>'+escape(result?.text||'Saved.')+'</p><p>'+buttonLink(result?.route||'reports/All%20Transactions',result?.label||'Open saved entry')+'</p></div>';
 if(turn.sourceReplaced)return '<div class="chat-sale-card"><p>This source was removed or replaced. Prepare a new review from the current document. The older draft cannot be confirmed here.</p></div>';
 if(turn.cancelled)return '<div class="chat-sale-card"><p>This attachment draft was cancelled or replaced. No entry was saved.</p></div>';
 const source=r.source,disabled=sahayChat.pending||turn.saleBusy||liveWorkspace?.role==='Accountant',line=(k,v)=>'<p>'+escape(k)+' · '+escape(v??'Not stated')+'</p>';
 return '<div class="chat-sale-card"><h3>Review attachment entry</h3>'+line('File',source.name)+line('Original document',source.document_number)+line('Original source date',source.document_date)+line('Posting date',r.date)+line('Printed total',booksMoney(source.total))+line('Currency / tax','INR · no tax')+'<p>'+escape(source.ocr?'OCR was used. Check every name, date and number against the original.':'Text/cell values were extracted. Check the original; extraction does not verify authenticity.')+'</p>'+(/\.xlsx$/i.test(source.name)?'<p>Spreadsheet values may be cached. Formulas are not recalculated; check the workbook total.</p>':'')+sahayCorrectionDetails(r.entry)+'<details class="chat-source-evidence" open><summary>Source excerpts and owner instructions</summary>'+dashboardTable(['Field','Source','Excerpt'],source.evidence.map(e=>[escape(sahayAttachmentFieldLabel(e.field)),escape(e.reference),escape(e.quote)]))+'</details><small>File identity · '+escape(source.sha256.slice(0,16))+'… · Raw file stays in this browser. Excerpts are retained with this review and linked to the record on confirmation.</small><label><input type="checkbox" data-attachment-check="'+index+'" '+(turn.attachmentChecked?'checked ':'')+(disabled?'disabled':'')+'> I checked the source, amounts, dates and payment details.</label><p role="status">'+escape(turn.saleError||'Nothing has been saved.')+'</p><button type="button" class="primary" data-ai-sale="confirm" data-ai-turn="'+index+'" '+(disabled||!turn.attachmentChecked?'disabled':'')+'>Confirm Attachment Entry</button> <button type="button" data-ai-sale="review" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Refresh review</button> <button type="button" data-ai-sale="cancel" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Cancel draft</button></div>';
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
 const keys=['document_number','document_date','due_date','party_name','payment_terms','account_name','category_name','amount_inr','currency','tax_inr','document_total_inr'];
 if(['sale','purchase'].includes(r.action)){const count=Math.max(1,...r.fields.map(f=>/^lines\.(\d+)\./.exec(f.field)).filter(Boolean).map(m=>+m[1]+1));for(let i=0;i<count;i++)keys.push(...['item_name','units','price_inr'].map(k=>'lines.'+i+'.'+k));}
 const readonly=new Set(['document_number','document_date','currency','tax_inr','document_total_inr']);
 const disabled=!current||sahayChat.pending||liveWorkspace?.role==='Accountant';
 const credit=fields.get('payment_terms')?.value==='credit';
 const controls=keys.filter(k=>k!=='category_name'||r.action==='expense').map(k=>{const f=fields.get(k),label=({document_date:'Transaction date in document',document_total_inr:'Printed total',payment_terms:'Payment status: credit / cash / bank / partial',amount_inr:'Amount paid / received now (for partial settlement or expense)'}[k]||sahayAttachmentFieldLabel(k));return '<label style="display:block;margin:10px 0">'+escape(label)+'<input style="display:block;width:100%;box-sizing:border-box" data-invoice-field="'+escape(k)+'" value="'+escape(String(turn.reviewEdits?.[k]??f?.value??''))+'" '+(readonly.has(k)||disabled?'readonly':'')+'><small>'+escape(f?'Extracted · '+f.reference:credit&&['account_name','amount_inr'].includes(k)?'Not applicable to an unpaid credit entry':'Missing / not verified — please check the document')+'</small></label>';}).join('');
 const original=fields.get('document_date')?.value;
 return '<section class="chat-sale-card" data-invoice-review="'+index+'"><h3>Review extracted invoice</h3><p>'+escape(r.name)+' · '+escape(r.action)+'</p><p>Step 1 of 2 · Check the extracted details. No entry or posting has been created.</p>'+controls+'<details><summary>Source excerpts</summary>'+dashboardTable(['Field','Source','Excerpt'],r.fields.map(f=>[escape(sahayAttachmentFieldLabel(f.field)),escape(f.reference),escape(f.quote)]))+'</details>'+sahayExtractionDiagnosticsHTML(r)+(original!==r.today?'<p>The document date is '+escape(original||'not verified')+'. Historical posting from files is currently unsupported; the original date remains with the saved source.</p><label><input type="checkbox" data-invoice-today '+(turn.reviewToday?'checked ':'')+(disabled?'disabled':'')+'> I choose posting today ('+escape(r.today)+') while retaining the original document date.</label>':'<p>Posting date · '+escape(r.today)+'</p>')+'<p role="status">'+escape(turn.reviewError||'Correct any missing details above. Validation follows; saving requires a separate confirmation.')+'</p><button type="button" class="primary" data-invoice-proceed="'+index+'" '+(disabled?'disabled':'')+'>Proceed to validation</button></section>';
}
function wireSahayExtractionReviews(){
 for(const section of sahayPanel.querySelectorAll('[data-invoice-review]')){
  const index=Number(section.dataset.invoiceReview),turn=sahayChat.turns[index];
  for(const input of section.querySelectorAll('[data-invoice-field]:not([readonly])'))input.addEventListener('input',()=>{turn.reviewEdits||={};turn.reviewEdits[input.dataset.invoiceField]=input.value;});
  section.querySelector('[data-invoice-today]')?.addEventListener('change',e=>{turn.reviewToday=e.target.checked;});
  section.querySelector('[data-invoice-proceed]')?.addEventListener('click',async()=>{
   if(sahayChat.pending||sahayChat.listening||sahayChat.draft.trim()||sahayChat.files.length){turn.reviewError='Send or clear your current draft and queued files before proceeding.';renderSahayChat();return;}
   const r=turn.answer.extraction_review;
   if(sahayChat.attachmentContext?.sha256!==r.sha256){turn.reviewError='The source changed. Review the current file first.';renderSahayChat();return;}
   if(r.fields.find(f=>f.field==='document_date')?.value!==r.today&&!turn.reviewToday){turn.reviewError='Choose posting today above, or keep this review without posting. The original date will not be changed.';renderSahayChat();return;}
   const edits=Object.fromEntries(Object.entries(turn.reviewEdits||{}).filter(([k,v])=>v.trim()&&String(r.fields.find(f=>f.field===k)?.value??'')!==v));
   const question='Proceed with reviewed invoice details for this '+r.action+'.'+(turn.reviewToday?' Post today.':'')+'\n'+Object.entries(edits).map(([k,v])=>k+' = '+v).join('\n');
   if(question.length>1000){turn.reviewError='Too many corrections for one request. Correct a smaller set first.';renderSahayChat();return;}
   sahayChat.invoiceReviewSubmission={question,edits};sahayChat.draft=question;await sendSahayQuestion();
   if(!sahayChat.error){turn.reviewProceeded=true;renderSahayChat();}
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
