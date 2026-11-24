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
