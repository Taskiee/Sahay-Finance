function sahayCorrectionDetails(r){
 const line=(k,v)=>v===undefined||v===null?'':'<p>'+escape(k)+' · '+escape(v)+'</p>',money=(k,v)=>line(k,booksMoney(v));
 if(['reverse_entry','issued_due_date'].includes(r.kind)){
  const route={sale:'invoice',purchase:'bill',expense:'expense'}[r.source_rows[0]?.kind];
  let html=(route?'<p>'+buttonLink(route+'/view/'+r.document_id,'Open original entry')+'</p>':'')+line('Source reference',r.document_id)+line('Correction date',r.date)+line('Reason',r.reason);
  html+=dashboardTable(['Original line','Posted date','Amount','Issued due before','New issued due','Expected date (unchanged)'],r.source_rows.map(p=>[escape(p.kind+' · '+p.id.slice(0,8)),escape(businessDate(new Date(p.created_at))),booksMoney(p.amount),escape(p.due_date||'Not set'),escape(r.kind==='issued_due_date'?r.new_due:p.due_date||'Not set'),escape(p.expected_date||'Not set')]));
  const before=r.before,after=r.after;
  html+=dashboardTable(['Account','Before','After'],before.accounts.map(a=>[escape(a.name),booksMoney(a.balance),booksMoney(after.accounts.find(b=>b.id===a.id)?.balance??a.balance)]));
  html+=dashboardTable(['Balance','Before','After'],['receivable','payable','inventory','sales','cogs','expense','loan_liability'].map(k=>[escape(k),booksMoney(before.balances[k]||0),booksMoney(after.balances[k]||0)]));
  if(before.stock.length)html+=dashboardTable(['Item','Units before','Units after','Value before','Value after'],before.stock.map(i=>{const a=after.stock.find(a=>a.id===i.id)||i;return[escape(i.name),i.units,a.units,booksMoney(i.value),booksMoney(a.value)];}));
  return html+'<p>'+(r.kind==='reverse_entry'?'Records an offsetting reversal today and retains the original. Resolve linked activity first.':'Changes invoice terms and ageing; preserves the expected date and payment note. Old and new due dates are retained in Correction History.')+'</p>';
 }
 let html=line('Party',r.party_name)+line('Account',r.account_name||r.money_account?.name)+line('From',r.source_account?.name)+line('To',r.destination_account?.name)+line('Date',r.date)+line('Due',r.due_date)+line('Source document',r.document_id)+line('Category',r.category_name)+line('Note',r.note);
 if(r.lines)html+=dashboardTable(['Item','Quantity','Price/unit','Amount'],r.lines.map(l=>[escape(l.name),l.units,booksMoney(l.price),booksMoney(l.units*l.price)]));
 html+=money('Total',r.total??r.amount);if(r.outstanding!==undefined)html+=money('Outstanding before',r.outstanding);
 if(r.kind?.startsWith('partial_'))html+=money('Paid now',r.initial_amount)+money('Remaining',r.remaining);
 if(['sale','purchase'].includes(r.kind))html+='<p>On credit. No money moves.</p>';
 if(r.kind?.startsWith('settled_'))html+='<p>Full settlement today.</p>';
 return html;
}
function sahayCorrectionCard(turn,index){
 const r=turn.answer.draft?.review;if(!['reverse_entry','issued_due_date','workflow'].includes(r?.kind))return null;
 const label={reverse_entry:'Reversal',issued_due_date:'Issued Due Date',workflow:'Combined Task'}[r.kind],saved=turn.invoice_id||turn.answer.invoice_id,result=turn.result||turn.answer.result;
 if(saved)return '<div class="chat-sale-card chat-sale-saved"><strong>✓ '+escape(label)+' saved</strong><p>'+escape(result?.text||'Saved.')+'</p>'+(result?.steps||[]).map((step,i)=>'<p>'+escape('Step '+(i+1)+' · '+step.text)+' '+buttonLink(step.route,step.label)+'</p>').join('')+'<p>'+buttonLink(result?.route||'reports/Correction%20History',result?.label||'Open correction history')+'</p></div>';
 if(turn.cancelled)return '<div class="chat-sale-card"><p>This draft was cancelled or replaced. No changes were saved.</p></div>';
 const html=r.kind==='workflow'?'<p>Save all '+r.steps.length+' steps together. If any step fails, none are saved.</p>'+r.steps.map((step,i)=>'<section class="chat-workflow-step"><h4>'+escape('Step '+(i+1)+' · '+step.kind.replaceAll('_',' '))+'</h4>'+sahayCorrectionDetails(step)+'</section>').join(''):sahayCorrectionDetails(r);
 const disabled=sahayChat.pending||turn.saleBusy||liveWorkspace?.role==='Accountant';
 return '<div class="chat-sale-card"><h3>Review '+escape(label.toLowerCase())+'</h3>'+html+'<p role="status">'+escape(turn.saleError||'Nothing has been saved. Review every detail before confirming.')+'</p><button class="primary" type="button" data-ai-sale="confirm" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Confirm '+label+'</button> <button type="button" data-ai-sale="review" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Refresh review</button> <button type="button" data-ai-sale="cancel" data-ai-turn="'+index+'" '+(disabled?'disabled':'')+'>Cancel draft</button></div>';
}
