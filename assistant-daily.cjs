const {saleProposal,purchaseProposal,pricePaise}=require('./ai-sale-model.cjs');
const canon=v=>String(v||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const exact=(rows,name)=>{const a=rows.filter(r=>canon(r.name)===canon(name));return a.length===1?a[0]:null;};
const cash=(v,zero=false)=>zero&&/^0(?:\.0{1,2})?$/.test(v)?0:pricePaise(v);
const date=(v,today)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v&&v>=today;
const dailyActions=['create_party','create_item','stock_opening','stock_loss','transfer','loan_fund','loan_schedule','loan_repay'];
function prepareDaily(task,snapshot,today){
 const partial=['sale','purchase'].includes(task.action)&&task.payment_terms==='partial';if(!partial&&!dailyActions.includes(task.action))return null;
 const missing=[],account=exact(snapshot.money_accounts||[],task.account_name),action=task.action;
 const done=proposal=>missing.length?{text:'Nothing has been saved. Please provide '+missing.join('; ')+'.',links:[],task}:{text:'Review all details before confirming. Nothing has been saved.',links:[],task,proposal};
 const amount=(key,zero=false)=>{const value=cash(task[key],zero);if(value===null||value>1e12)missing.push('an explicit '+(zero?'nonnegative':'positive')+' '+key.replace(/_inr$/,'').replaceAll('_',' ')+' in INR');return value;};
 const moneyAccount=()=>{if(!account)missing.push('the exact saved source/receiving account name');};
 const todayOnly=()=>{if(task.posting_date&&task.posting_date!==today)missing.push('confirmation to post today ('+today+'); backdating/future posting is unsupported');};
 if(partial){
  const trade=(action==='sale'?saleProposal:purchaseProposal)({customer_name:task.party_name,supplier_name:task.party_name,payment_terms:'credit',due_date:task.due_date,lines:task.lines},snapshot,today);
  if(!trade.proposal)return {...trade,task};moneyAccount();todayOnly();const paid=amount('amount_inr'),total=trade.proposal.lines.reduce((s,l)=>s+l.units*l.price,0);
  if(paid>=total)missing.push('an initial paid amount below the total; use cash/bank terms for full settlement');
  if(action==='purchase'&&account&&paid>account.balance)missing.push('an initial payment within available account funds');
  return done({...trade.proposal,kind:'partial_'+action,terms:'partial',initial_amount:paid,account_id:account?.id,account:account?.kind,date:today});
 }
 if(action==='create_party'||action==='create_item'){
  const name=String(task.name||'').trim(),rows=action==='create_party'?snapshot.parties:snapshot.items;
  if(!name||name.length>120)missing.push('a name of 1–120 characters');
  if((rows||[]).some(r=>canon(r.name)===canon(name)))missing.push('a distinct name; a matching record already exists (use it instead of creating a duplicate)');
  if(action==='create_party'){
   if(!['customer','supplier'].includes(task.party_kind))missing.push('customer or supplier');
   return done({kind:action,name,party_kind:task.party_kind});
  }
  const unit=String(task.unit_label||'').trim();if(!unit||unit.length>30)missing.push('a unit label of 1–30 characters (quantities remain whole numbers)');
  let price=null;if(task.sale_price_inr!==undefined){price=cash(task.sale_price_inr,true);if(price===null||price>1e12)missing.push('a valid nonnegative selling price, or omit it to leave unset');}
  return done({kind:action,name,unit_label:unit,sale_price:price});
 }
 if(['stock_opening','stock_loss'].includes(action)){
  const item=exact(snapshot.items||[],task.item_name);if(!item)missing.push('the exact saved item name');
  const units=task.units;if(!Number.isSafeInteger(units)||units<1||units>1e6)missing.push('a positive whole quantity up to 1,000,000');
  const reason=String(task.reason||'').trim();if(reason.length<3||reason.length>300)missing.push('a reason of 3–300 characters');todayOnly();
  let cost;if(action==='stock_opening'){cost=amount('unit_cost_inr',true);if(item&&(item.units!==0||Number(item.value_paise)!==0||(snapshot.postings||[]).some(p=>p.item_id===item.id&&!p.voided&&p.kind!=='reversal')))missing.push('an unused item with zero stock/value for opening stock');if(units*cost>1e12)missing.push('an opening value within the supported range');}
  else if(item&&units>item.units)missing.push('a loss quantity within available stock');
  return done({kind:action,item_id:item?.id,units,reason,...(action==='stock_opening'?{unit_cost:cost}:{}),date:today});
 }
 moneyAccount();if(action!=='loan_schedule')todayOnly();
 if(action==='transfer'){
  const target=exact(snapshot.money_accounts||[],task.to_account_name),value=amount('amount_inr');if(!target||target.id===account?.id)missing.push('a different saved destination account');if(account&&value>account.balance)missing.push('an amount within source account funds');
  return done({kind:action,account_id:account?.id,to_account_id:target?.id,amount:value,date:today});
 }
 const principal=amount('principal_inr',action!=='loan_fund'),interest=action==='loan_fund'?0:amount('interest_inr',true);
 if(action==='loan_fund'){
  const name=String(task.loan_name||'').trim();if(!name||name.length>100)missing.push('a loan name of 1–100 characters');if((snapshot.loans||[]).some(l=>canon(l.name)===canon(name)))missing.push('a distinct loan name; that loan already exists');
  return done({kind:action,name,principal,account_id:account?.id,date:today});
 }
 // Schedules do not move money and do not need an account.
 if(action==='loan_schedule'){const at=missing.indexOf('the exact saved source/receiving account name');if(at>=0)missing.splice(at,1);}
 const loan=exact(snapshot.loans||[],task.loan_name),entries=snapshot.loan_entries||[],posts=snapshot.ledger_postings||snapshot.postings||[];
 if(!loan||posts.some(p=>p.id===loan.funding_posting_id&&p.voided))missing.push('the exact active saved loan name');
 const outstanding=loan?entries.filter(e=>e.loan_id===loan.id).reduce((s,e)=>s+Number(e.principal_delta),0):0;
 if(principal+interest<=0||principal+interest>1e12)missing.push('a positive combined principal/interest amount within the supported range');
 if(action==='loan_schedule'){
  if(!date(task.due_date,today))missing.push('an exact current/future instalment due date');
  if(loan&&principal+(snapshot.loan_schedule||[]).filter(s=>s.loan_id===loan.id&&!s.cancelled).reduce((n,s)=>n+Number(s.principal_due),0)>loan.original_principal)missing.push('scheduled principal within the original loan amount');
  return done({kind:action,loan_id:loan?.id,principal,interest,due_date:task.due_date});
 }
 if(principal>outstanding)missing.push('principal no greater than the outstanding loan balance');if(account&&principal+interest>account.balance)missing.push('a repayment within available account funds');
 const schedules=(snapshot.loan_schedule||[]).filter(s=>s.loan_id===loan?.id&&!s.cancelled).map(s=>{const history=entries.filter(e=>e.schedule_id===s.id);return {...s,principal_remaining:s.principal_due+history.reduce((n,e)=>n+Number(e.principal_delta),0),interest_remaining:s.interest_due-history.reduce((n,e)=>n+Number(e.interest),0)};}).filter(s=>s.principal_remaining+s.interest_remaining>0);
 let schedule=null,mode=task.repayment_mode||(schedules.length?'':'unscheduled');
 if(!['scheduled','unscheduled'].includes(mode))missing.push('whether this settles a scheduled instalment or is explicitly unscheduled');
 if(mode==='scheduled'){const matches=schedules.filter(s=>(!task.due_date||s.due_date===task.due_date)&&(!task.instalment_reference||s.id===task.instalment_reference||task.instalment_reference.length>=8&&s.id.startsWith(task.instalment_reference)));if(matches.length!==1)missing.push('one open instalment reference or exact due date');else{schedule=matches[0];if(principal>schedule.principal_remaining||interest>schedule.interest_remaining)missing.push('principal and interest within that instalment’s remaining amounts');}}
 return done({kind:action,loan_id:loan?.id,schedule_id:schedule?.id||null,mode,principal,interest,account_id:account?.id,date:today});
}
module.exports={prepareDaily,dailyActions};
