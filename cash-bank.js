let moneyStatementRequest=null;
function moneyAccountField(snapshot,name='account_id') {
  if(!snapshot.money_accounts)return '';
  return '<label>Bank account<select name="'+name+'">'+snapshot.money_accounts.filter(a=>a.kind==='bank').map(a=>'<option value="'+escape(a.id)+'" '+(a.is_default?'selected':'')+'>'+escape(a.name)+'</option>').join('')+'</select><small>Used when Bank is selected.</small></label>';
}
function moneyAccountChoice(snapshot,kind,value) {
  if(!snapshot.money_accounts)return {};
  const account=snapshot.money_accounts.find(a=>a.id===value&&a.kind===kind)||snapshot.money_accounts.find(a=>a.kind===kind&&a.is_default);
  if(!account)throw new Error('Select a money account.');return {account_id:account.id};
}
function loanScheduleRemaining(snapshot,schedule) {
  const entries=snapshot.loan_entries.filter(e=>e.schedule_id===schedule.id);
  return {principal:Math.max(0,schedule.principal_due+entries.reduce((sum,e)=>sum+e.principal_delta,0)),interest:Math.max(0,schedule.interest_due-entries.reduce((sum,e)=>sum+e.interest,0))};
}
async function renderMoneyWorkspace(route,mode,key){
  const entity=liveWorkspace,hash=location.hash,current=()=>liveWorkspace?.id===entity.id&&location.hash===hash;
  workspace.innerHTML='<div class="panel">Loading accounts…</div>';
  const {data:snapshot,error}=await liveAuth.client.rpc('sahay_accounting_snapshot',{p_entity:entity.id});if(!current())return;
  if(error){workspace.innerHTML='<div class="panel" role="alert">Could not load accounts. Please reopen this screen.</div>';return;}
  if(!snapshot.money_accounts){
    if(route==='banks'||route==='cash')return renderBooks(workspace,route,entity,{kinds:['opening','transfer'],title:route==='cash'?'Cash In Hand':'Bank Accounts',onSnapshot:data=>{liveBooks=data;}});
    workspace.innerHTML='<div class="panel">Apply Query 15 to enable named accounts, cheques and loans.</div>';return;
  }
  liveBooks=snapshot;const accounts=snapshot.money_accounts,loans=snapshot.loans,ledger=snapshot.ledger_postings||snapshot.postings;
  const byPosting=id=>ledger.find(p=>p.id===id),byAccount=id=>accounts.find(a=>a.id===id);
  const readonly=entity.role==='Accountant',esc=escape,cash=booksMoney;
  const accountSelect=(name='account_id',banks=false)=>'<label>Account<select name="'+name+'" required>'+accounts.filter(a=>!banks||a.kind==='bank').map(a=>'<option value="'+esc(a.id)+'">'+esc(a.name)+' · '+cash(a.balance)+'</option>').join('')+'</select></label>';
  const loanSelect=()=>'<label>Loan<select name="loan_id" required>'+loans.filter(l=>!byPosting(l.funding_posting_id)?.voided).map(l=>'<option value="'+l.id+'">'+esc(l.name)+'</option>').join('')+'</select></label>';
  const input=(label,name,type='text',rules='required')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" '+rules+'></label>';
  const amount=(label,name)=>input(label+' (INR)',name,'number','required min="0" step="0.01" max="10000000000"');
  const form=(action,title,body,label)=>'<form class="panel" data-money-form="'+action+'"><h3>'+title+'</h3><div class="field-grid">'+body+'</div><p role="alert" class="error"></p><button class="save">'+label+'</button></form>';
  const actionButton=(action,id,label)=>'<button data-money-action="'+action+'" data-id="'+id+'" '+(readonly?'disabled':'')+'>'+label+'</button>';
  const title=route==='loans'?'Loan Accounts':route==='cheques'?'Cheques':route==='cash'?'Cash In Hand':'Bank Accounts';
  let content=pageTitle(title)+'<div class="panel" id="money-status" role="status"></div>';
  if(route==='banks'||route==='cash'){
    const visible=accounts.filter(a=>route==='cash'?a.kind==='cash':a.kind==='bank');
    content+='<div class="panel">'+dashboardTable(['Account','Balance','Statement'],visible.map(a=>[esc(a.name),cash(a.balance),buttonLink(route+'/view/'+a.id,'View statement')]))+'</div>';
    if(route==='banks')content+=form('account','Add bank account',input('Account name','name','text','required maxlength="100"')+amount('Opening balance','opening'),'Add bank account');
    content+=form('opening','Record opening funds',accountSelect()+amount('Amount','amount'),'Record opening funds')+form('transfer','Transfer between accounts',accountSelect()+'<label>To account<select name="to_account_id">'+accounts.map(a=>'<option value="'+a.id+'">'+esc(a.name)+'</option>').join('')+'</select></label>'+amount('Amount','amount'),'Transfer funds');
    const selected=mode==='view'?visible.find(a=>a.id===key):null;
    if(selected){
      const movements=snapshot.money_entries.filter(m=>m.account_id===selected.id).sort((a,b)=>byPosting(a.posting_id).created_at.localeCompare(byPosting(b.posting_id).created_at)||a.posting_id.localeCompare(b.posting_id));
      content+='<dialog id="statement-dialog" class="statement-dialog" aria-labelledby="statement-title"><div class="statement-head"><div><h2 id="statement-title">'+esc(selected.name)+' statement</h2><p>Balance '+cash(selected.balance)+'</p></div><a class="button" href="#'+route+'" aria-label="Close statement">Close</a></div><p class="statement-status" role="status"></p><div class="panel" id="statement-panel"><div class="filters">'+input('From','from','date','id="money-from"')+input('Through','through','date','id="money-through"')+'<button id="export-money">Export CSV</button></div><div id="account-statement"></div>';
      if(selected.kind==='bank')content+=input('Clearing date','clearing_date','date','id="money-clearing-date"')+'<p>Mark entries cleared after matching the bank statement. Unmark them before correcting a reconciled posting.</p><div id="reconciliation-summary"></div>';
      content+='</div>';
      if(selected.kind==='bank')content+=form('statement','Record bank statement','<input type="hidden" name="account_id" value="'+selected.id+'">'+input('Statement date','date','date')+input('Closing balance (INR)','closing','number','required step="0.01"'),'Save statement balance');
      content+='</dialog>';
      workspace.innerHTML=content;
      const dialog=workspace.querySelector('#statement-dialog'),closeStatement=()=>{if(current())location.hash=route;};
      dialog.addEventListener('cancel',event=>{event.preventDefault();closeStatement();});
      dialog.addEventListener('click',event=>{if(event.target===dialog)closeStatement();});
      try{dialog.showModal();}catch{dialog.setAttribute('open','');}
      if(moneyStatementRequest?.entity===entity.id&&moneyStatementRequest.account===selected.id){workspace.querySelector('#money-from').value=moneyStatementRequest.from;workspace.querySelector('#money-through').value=moneyStatementRequest.to;moneyStatementRequest=null;}
      const draw=()=>{
        const from=workspace.querySelector('#money-from').value,to=workspace.querySelector('#money-through').value||'9999-12-31';
        if(from&&from>to){workspace.querySelector('#account-statement').textContent='The start date must be before the end date.';return;}
        let balance=movements.filter(m=>from&&businessDate(new Date(byPosting(m.posting_id).created_at))<from).reduce((sum,m)=>sum+m.amount,0);
        const opening=balance,rows=movements.filter(m=>{const d=businessDate(new Date(byPosting(m.posting_id).created_at));return (!from||d>=from)&&d<=to;}).map(m=>{balance+=m.amount;return {m,balance,p:byPosting(m.posting_id)};});
        workspace.querySelector('#account-statement').innerHTML='<p>Opening · '+cash(opening)+' · Closing · '+cash(balance)+'</p>'+(rows.length?'':'<p class="muted">No entries '+(from||to!=='9999-12-31'?'in these dates':'in this account yet')+'. Sales, payments, expenses and transfers that use this account appear here.</p>')+dashboardTable(['Date','Reference','Activity','Movement','Balance','Cleared','Action'],rows.map(({m,p,balance})=>[forecastDate(businessDate(new Date(p.created_at))),esc(p.id.slice(0,8)),esc(postingKinds[p.kind]||p.kind),cash(m.amount),cash(balance),m.cleared_on?forecastDate(m.cleared_on):'Uncleared',(selected.kind==='bank'?actionButton(m.cleared_on?'unreconcile':'reconcile',p.id,m.cleared_on?'Unmark':'Mark cleared'):'')+' '+(!p.voided&&p.kind!=='reversal'?actionButton('reverse',p.id,'Correct'):'')]));
        workspace.querySelector('#export-money').onclick=()=>exportRows('sahay-account-statement.csv',[['Account',selected.name],['Date','Reference','Activity','Movement (INR)','Balance (INR)'],...rows.map(({m,p,balance})=>[businessDate(new Date(p.created_at)),p.id,postingKinds[p.kind]||p.kind,m.amount/100,balance/100])]);
        const summary=workspace.querySelector('#reconciliation-summary');if(summary){const statement=snapshot.money_statements.filter(s=>s.account_id===selected.id&&s.statement_date<=to).sort((a,b)=>b.statement_date.localeCompare(a.statement_date))[0];
          const cleared=statement?movements.filter(m=>m.cleared_on&&m.cleared_on<=statement.statement_date&&businessDate(new Date(byPosting(m.posting_id).created_at))<=statement.statement_date).reduce((sum,m)=>sum+m.amount,0):0;
          summary.innerHTML=statement?'<p>Statement '+forecastDate(statement.statement_date)+' · Bank closing '+cash(statement.closing_balance)+' · Cleared book balance '+cash(cleared)+' · Difference <strong>'+cash(cleared-statement.closing_balance)+'</strong></p>':'<p>Save a statement balance to compare it with cleared entries.</p>';}
        wireActions(selected.id);
      };
      workspace.querySelector('#money-from').onchange=draw;workspace.querySelector('#money-through').onchange=draw;
      if(workspace.querySelector('#money-clearing-date'))workspace.querySelector('#money-clearing-date').value=businessDate();draw();
    }else workspace.innerHTML=content;
  }else if(route==='cheques'){
    const sources=snapshot.postings.filter(p=>['sale','purchase'].includes(p.kind)&&liveDocumentRemaining(p,snapshot.postings)>0);
    content+='<div class="panel"><p>Pending cheques leave money and dues unchanged. Clearing records the payment. Bouncing a cleared cheque reverses it; reconcile and balance protections still apply.</p>'+dashboardTable(['Reference','Direction','Bank','Source line','Amount','Date','Status','Action'],snapshot.cheques.map(c=>[esc(c.reference),c.direction==='in'?'Received':'Issued',esc(byAccount(c.account_id)?.name||''),buttonLink((c.direction==='in'?'invoice':'bill')+'/view/'+c.source_id,c.source_id.slice(0,8)),cash(c.amount),forecastDate(c.cheque_date),esc(c.status),(c.status==='pending'?actionButton('clear_cheque',c.id,'Clear'):'')+(c.status!=='bounced'?' '+actionButton('bounce_cheque',c.id,'Bounce'):'')]))+'</div>';
    content+=form('cheque','Record cheque','<label>Direction<select name="direction"><option value="in">Received</option><option value="out">Issued</option></select></label>'+accountSelect('account_id',true)+'<label>Invoice / bill line<select name="source_id" required>'+sources.map(p=>'<option data-kind="'+p.kind+'" value="'+p.id+'">'+esc((p.kind==='sale'?'Invoice ':'Bill ')+p.id.slice(0,8)+' · '+(snapshot.parties.find(x=>x.id===p.party_id)?.name||'')+' · '+(snapshot.items.find(i=>i.id===p.item_id)?.name||'')+' · Due '+cash(liveDocumentRemaining(p,snapshot.postings)))+'</option>').join('')+'</select></label>'+input('Cheque reference','reference','text','required maxlength="80"')+input('Cheque date','date','date')+amount('Amount','amount'),'Save pending cheque');
    workspace.innerHTML=content;const chequeForm=workspace.querySelector('[data-money-form="cheque"]');
    const filter=()=>{const kind=chequeForm.elements.direction.value==='in'?'sale':'purchase';for(const option of chequeForm.elements.source_id.options)option.hidden=option.dataset.kind!==kind;chequeForm.elements.source_id.value=[...chequeForm.elements.source_id.options].find(o=>!o.hidden)?.value||'';};chequeForm.elements.direction.onchange=filter;filter();
  }else{
    const remaining=l=>snapshot.loan_entries.filter(e=>e.loan_id===l.id).reduce((sum,e)=>sum+e.principal_delta,0);
    content+='<div class="panel">'+dashboardTable(['Loan','Original principal','Outstanding principal','Status'],loans.map(l=>[esc(l.name),cash(l.original_principal),cash(remaining(l)),byPosting(l.funding_posting_id)?.voided?'Funding reversed':remaining(l)===0?'Principal settled':'Active']))+'<p>Enter principal and interest from the agreed repayment schedule. No interest rate or EMI is inferred.</p></div>';
    content+=form('loan','Record loan funding',input('Loan name','name','text','required maxlength="100"')+accountSelect()+amount('Principal','principal'),'Record loan funding');
    if(loans.length){content+=form('schedule','Add repayment instalment',loanSelect()+input('Due date','date','date')+amount('Principal due','principal')+amount('Interest due','interest'),'Save instalment');
      content+=form('repay','Record repayment',loanSelect()+'<label>Instalment<select name="schedule_id"><option value="">Unscheduled</option>'+snapshot.loan_schedule.filter(s=>!s.cancelled).map(s=>'<option data-loan="'+s.loan_id+'" value="'+s.id+'">'+forecastDate(s.due_date)+'</option>').join('')+'</select></label>'+accountSelect()+amount('Principal','principal')+amount('Interest','interest'),'Record repayment');}
    content+='<div class="panel"><h2>Repayment schedule</h2>'+dashboardTable(['Loan','Due date','Principal remaining','Interest remaining','Status','Action'],snapshot.loan_schedule.map(s=>{const r=loanScheduleRemaining(snapshot,s),history=snapshot.loan_entries.some(e=>e.schedule_id===s.id);return [esc(loans.find(l=>l.id===s.loan_id)?.name||''),forecastDate(s.due_date),cash(r.principal),cash(r.interest),s.cancelled?'Cancelled':r.principal+r.interest===0?'Paid':history?'Partly paid':'Pending',s.cancelled?'':buttonLink('loans/pay/'+s.id,'Pay')+' '+actionButton('remove_schedule',s.id,'Cancel instalment')];}))+'</div>';
    content+='<div class="panel"><h2>Loan activity</h2>'+dashboardTable(['Date','Loan','Principal change','Interest expense','Action'],snapshot.loan_entries.map(e=>{const p=byPosting(e.posting_id);return [forecastDate(businessDate(new Date(p.created_at))),esc(loans.find(l=>l.id===e.loan_id)?.name||''),cash(e.principal_delta),cash(e.interest),!p.voided&&p.kind!=='reversal'?actionButton('reverse',p.id,'Correct'):'History'];}))+'</div>';
    workspace.innerHTML=content;
    const repayment=workspace.querySelector('[data-money-form="repay"]');if(repayment){const filter=()=>{for(const o of repayment.elements.schedule_id.options)o.hidden=Boolean(o.dataset.loan&&o.dataset.loan!==repayment.elements.loan_id.value);repayment.elements.schedule_id.value='';};repayment.elements.loan_id.onchange=filter;filter();
      const fill=()=>{const s=snapshot.loan_schedule.find(s=>s.id===repayment.elements.schedule_id.value);if(s){const r=loanScheduleRemaining(snapshot,s);repayment.elements.principal.value=r.principal/100;repayment.elements.interest.value=r.interest/100;}};repayment.elements.schedule_id.onchange=fill;
      const chosen=snapshot.loan_schedule.find(s=>s.id===key&&!s.cancelled);if(mode==='pay'&&chosen){repayment.elements.loan_id.value=chosen.loan_id;filter();repayment.elements.schedule_id.value=chosen.id;fill();}}
  }
  function status(message){(workspace.querySelector('#statement-dialog[open] .statement-status')||workspace.querySelector('#money-status')).textContent=message;}
  async function run(action,data,request){const {data:result,error}=await liveAuth.client.rpc('sahay_money',{p_entity:entity.id,p_request:request||crypto.randomUUID(),p_action:action,p_data:data});if(error)throw error;return result;}
  function wireActions(accountId){for(const button of workspace.querySelectorAll('[data-money-action]')){if(button.dataset.wired)return;button.dataset.wired='true';button.onclick=async()=>{if(button.disabled)return;button.disabled=true;
    try{const action=button.dataset.moneyAction,id=button.dataset.id;if(action==='reverse'){
      const reason=window.prompt('Reason for correction (at least 3 characters)');if(!reason||reason.trim().length<3){status('Enter a correction reason of at least 3 characters.');return;}
      const {error}=await liveAuth.client.rpc('sahay_void_posting',{p_entity:entity.id,p_posting:id,p_reason:reason.trim()});if(error)throw error;
    }else await run(action==='unreconcile'?'reconcile':action,action==='reconcile'||action==='unreconcile'?{account_id:accountId,posting_id:id,date:action==='unreconcile'?'':workspace.querySelector('#money-clearing-date').value}:{id});
    if(current())renderMoneyWorkspace(route,mode,key);
    }catch(error){if(current())status(error.message||'Could not save. Try again.');}finally{button.disabled=readonly;}};}}
  wireActions(key||accounts.find(a=>a.kind==='bank')?.id);
  for(const form of workspace.querySelectorAll('[data-money-form]')){
    if(form.elements.date)form.elements.date.value=businessDate();if(form.elements.opening)form.elements.opening.value='0';
    const action=form.dataset.moneyForm,storageKey='sahay-money/'+entity.id+'/'+route+'/'+action+'/'+(key||'main');let pending;try{pending=JSON.parse(sessionStorage.getItem(storageKey));}catch{}
    if(pending?.fields)for(const [name,value]of Object.entries(pending.fields))if(form.elements[name])form.elements[name].value=value;
    if(readonly)for(const c of form.querySelectorAll('input,select,button'))c.disabled=true;
    form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('button.save');if(button.disabled)return;const fields=Object.fromEntries(new FormData(form)),data={...fields};
      for(const name of ['amount','opening','principal','interest','closing'])if(Object.hasOwn(data,name))data[name]=Math.round(Number(data[name])*100);
      const signature=JSON.stringify(data);if(pending?.signature!==signature)pending={id:crypto.randomUUID(),signature,fields};try{sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}
      const controls=[...form.querySelectorAll('input,select,button')];controls.forEach(c=>c.disabled=true);form.querySelector('[role=alert]').textContent='Saving…';
      try{await run(action,data,pending.id);try{sessionStorage.removeItem(storageKey);}catch{}if(current())renderMoneyWorkspace(route,mode,key);}catch(error){if(current())form.querySelector('[role=alert]').textContent=error.message||'Save failed. Try again.';}finally{controls.forEach(c=>c.disabled=readonly);}
    };
  }
}
