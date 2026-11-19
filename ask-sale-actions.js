const sahayAI={status:null,loading:null};
function isSahaySaleIntent(question){return /\b(book|create|record|make|raise|prepare|add)\b.{0,40}\b(sale|invoice|purchase)\b|\b(sell|buy)\b/i.test(question);}
async function loadSahayAIStatus(){
 if(!liveWorkspace||location.protocol==='file:')return;
 if(!sahayAI.loading)sahayAI.loading=fetch('/api/ask-sahay').then(response=>response.ok?response.json():{enabled:false}).catch(()=>({enabled:false})).then(status=>{sahayAI.status=status;if(!sahayPanel.hidden)renderSahayChat();});
 return sahayAI.loading;
}
function sahayAIModeHTML(){
 if(!liveWorkspace)return '';
 return '<div class="chat-mode"><label>Answer mode<select id="sahay-ai-mode" '+(sahayChat.pending?'disabled':'')+'><option value="dashboard" '+(!sahayChat.aiSales?'selected':'')+'>Dashboard & files</option><option value="sales" '+(sahayChat.aiSales?'selected':'')+'>AI · sales & purchases</option></select></label>'+
  '<p class="chat-connection">'+(sahayAI.status?.enabled?'<span class="chat-status-dot" aria-hidden="true"></span> Credit sale & purchase entry ready · Review before posting.':'Dashboard and files are available. AI transaction entry needs setup.')+'</p></div>';
}
function sahaySaleCard(turn,index){
 const draft=turn.answer.draft;if(!draft)return '';
 const purchase=draft.review.kind==='purchase',label=purchase?'Purchase':'Sale',route=purchase?'bill':'invoice';
 const invoice=turn.invoice_id||turn.answer.invoice_id;
 if(invoice)return '<div class="chat-sale-card chat-sale-saved"><div class="chat-sale-success"><span aria-hidden="true">✓</span><strong>'+label+' saved</strong></div><p>'+buttonLink(route+'/view/'+invoice,purchase?'Open saved purchase bill':'Open saved invoice')+'</p></div>';
 const review=draft.review,disabled=sahayChat.pending||turn.saleBusy||liveWorkspace?.role==='Accountant';
 return '<div class="chat-sale-card"><h3>Review credit '+(purchase?'purchase':'sale')+'</h3><p>'+(purchase?'Supplier':'Customer')+' · '+escape(review.party_name)+'</p><p>Due date · '+escape(review.due_date)+'</p>'+dashboardTable(['Item','Quantity','Price/unit','Amount'],review.lines.map(line=>[escape(line.name)+'<br><small>Available stock · '+escape(line.stock_units)+'</small>',line.units,booksMoney(line.price),booksMoney(line.units*line.price)]))+'<p><strong>Total · '+booksMoney(review.total)+'</strong></p><p>On credit · '+(purchase?'No payment':'No receipt')+' recorded. Tax-free amounts under the current billing model.</p><p>'+escape(turn.saleError||'Nothing has been posted.')+'</p><button type="button" class="primary" data-ai-sale="confirm" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Confirm '+label+'</button> <button type="button" data-ai-sale="review" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Refresh review</button></div>';
}
function wireSahayAI(){
 sahayPanel.querySelector('#sahay-ai-mode')?.addEventListener('change',event=>{sahayChat.aiSales=event.target.value==='sales';renderSahayChat();});
 for(const button of sahayPanel.querySelectorAll('[data-ai-sale]'))button.addEventListener('click',async()=>{
  const turn=sahayChat.turns[Number(button.dataset.aiTurn)],entity=liveWorkspace;if(!turn||turn.saleBusy||sahayChat.pending||turn.invoice_id||!entity)return;
  const action=button.dataset.aiSale;turn.saleBusy=true;turn.saleError=action==='confirm'?'Saving transaction…':'Refreshing source data…';renderSahayChat();
  try{
   const {data,error}=await liveAuth.client.rpc('sahay_ai_sale',{p_entity:entity.id,p_request:turn.answer.draft.request_id,p_action:action,p_version:turn.answer.draft.version});if(error)throw error;
   if(liveWorkspace?.id!==entity.id)return;
   if(data.invoice_id){turn.invoice_id=data.invoice_id;turn.answer.text=turn.answer.draft.review.kind==='purchase'?'Credit purchase saved. Open the purchase bill to view the posted entry.':'Credit sale saved. Open the invoice to view the posted entry.';turn.saleError='';render();}
   else {turn.answer.draft=data;turn.saleError='Review refreshed. Check these details before confirming.';}
  }catch(error){if(liveWorkspace?.id===entity.id)turn.saleError=error.message||'Could not save. Retry uses the same transaction request.';}
  finally{turn.saleBusy=false;if(liveWorkspace?.id===entity.id)renderSahayChat();}
 });
}
async function requestSahayAISale(question,signal){
 if(!liveWorkspace)throw new Error('Sign in and select a business to prepare a sale or purchase.');
 if(location.protocol==='file:')throw new Error('Open the hosted Sahay website to use AI transaction entry.');
 const entity=liveWorkspace;
 const {data:session,error}=await liveAuth.client.auth.getSession();if(error||!session.session?.access_token)throw new Error('Sign in again to use AI transaction entry.');
 const history=sahayChat.turns.filter(turn=>turn.answer.aiSale).slice(-2).flatMap(turn=>[{role:'user',content:turn.question.slice(0,700)},{role:'assistant',content:(turn.answer.text+(turn.answer.draft?' Prepared draft: '+JSON.stringify(turn.answer.draft.review):'')).slice(0,700)}]);
 const previous=sahayChat.turns.filter(turn=>turn.answer.aiSale).at(-1)?.answer;
 const intent=previous?.transaction_kind||previous?.draft?.review.kind;
 const body={entity:entity.id,question,history,...(['sale','purchase'].includes(intent)?{intent}:{})};
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)));const signature=Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
 const key='sahay-ai-message/'+entity.id;let pending;try{pending=JSON.parse(sessionStorage.getItem(key));}catch{}
 if(pending?.signature!==signature)pending={signature,id:crypto.randomUUID()};
 try{sessionStorage.setItem(key,JSON.stringify(pending));}catch{}
 const response=await fetch('/api/ask-sahay',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.session.access_token},body:JSON.stringify({...body,request:pending.id}),signal:AbortSignal.any([signal,AbortSignal.timeout(55000)].filter(Boolean))});
 const result=await response.json();if(!response.ok)throw new Error(result.error||'AI transaction entry is unavailable. Retry or use the normal sale form.');
 if(liveWorkspace?.id!==entity.id)throw new Error('Business changed while preparing the transaction.');
 try{sessionStorage.removeItem(key);}catch{}
 return {...result,aiSale:true};
}
