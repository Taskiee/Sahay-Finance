const {saleProposal,purchaseProposal,pricePaise}=require('./ai-sale-model.cjs');
const same=(a,b)=>String(a||'').normalize('NFKC').trim().toLowerCase()===String(b||'').normalize('NFKC').trim().toLowerCase();
const exact=(rows,name)=>{const found=rows.filter(r=>same(r.name,name));return found.length===1?found[0]:null;};
const reference=(rows,ref)=>ref?rows.filter(r=>r.id===ref||ref.length>=8&&r.id.startsWith(ref)):rows;
const validDate=(value,today)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value&&value>=today;
function prepareOperation(task,snapshot,today,documents){
 const missing=[],account=exact(snapshot.money_accounts||[],task.account_name);
 const reply=proposal=>missing.length?{text:'No change has been saved. Please provide '+missing.join('; ')+'.',links:[],task}:{text:'Review these details before confirming. No change has been saved.',links:[],task,proposal};
 if(task.action==='expected_date'){
  if(!['sale','purchase'].includes(task.document_kind))missing.push('whether this is a customer collection or supplier payment');
  const party=exact((snapshot.parties||[]).filter(p=>p.kind===(task.document_kind==='sale'?'customer':'supplier')),task.party_name);if(!party)missing.push('the exact saved party name');
  const candidates=party?documents(snapshot,task.document_kind).filter(d=>d.party_id===party.id):[],matched=reference(candidates,task.document_reference);
  if(matched.length!==1)missing.push('one outstanding document reference'+(candidates.length?' ('+candidates.slice(0,5).map(d=>d.id.slice(0,8)).join(', ')+')':''));
  if(!validDate(task.expected_date,today))missing.push('an exact expected payment/collection date on or after '+today);
  return reply({kind:'expected_date',document_kind:task.document_kind,party_id:party?.id,document_id:matched[0]?.id,bundled:matched[0]?.bundled,expected_date:task.expected_date,new_note:task.note??null});
 }
 if(task.action==='recurring_expense'){
  const plans=(snapshot.expense_plans||[]).filter(p=>same(p.name,task.plan_name));
  const candidates=(snapshot.expense_occurrences||[]).filter(o=>o.status==='pending'&&plans.some(p=>p.id===o.plan_id)&&(!task.due_date||o.due_date===task.due_date));
  const matched=reference(candidates,task.occurrence_reference);
  if(plans.length!==1)missing.push('the exact saved recurring plan name');
  if(matched.length!==1)missing.push('one pending occurrence reference or its exact due date'+(candidates.length?' ('+candidates.slice(0,5).map(o=>o.id.slice(0,8)+' due '+o.due_date).join(', ')+')':''));
  const amount=pricePaise(task.amount_inr);if(!amount||amount>1000000000000)missing.push('the actual positive payment amount in INR');
  if(!account)missing.push('the exact saved cash/bank account name');
  if(account&&amount>Number(account.balance))missing.push('an amount within the selected account balance');
  if(task.posting_date&&task.posting_date!==today)missing.push('confirmation to record the payment today ('+today+')');
  return reply({kind:'recurring_expense',occurrence_id:matched[0]?.id,amount,account_id:account?.id,account:account?.kind,date:today,note:task.note||''});
 }
 if(['sale','purchase'].includes(task.action)&&['cash','bank'].includes(task.payment_terms)){
  if(!account||account.kind!==task.payment_terms)missing.push('the exact saved '+task.payment_terms+' account name');
  if(task.posting_date&&task.posting_date!==today)missing.push('confirmation to record the settlement today ('+today+')');
  const trade=(task.action==='sale'?saleProposal:purchaseProposal)({customer_name:task.party_name,supplier_name:task.party_name,payment_terms:'credit',due_date:today,lines:task.lines},snapshot,today);
  if(!trade.proposal)return {...trade,task};
  const total=trade.proposal.lines.reduce((sum,l)=>sum+l.units*l.price,0);
  if(task.action==='purchase'&&account&&total>Number(account.balance))missing.push('a purchase total within the selected account balance');
  return reply({...trade.proposal,kind:'settled_'+task.action,terms:task.payment_terms,account:account?.kind,account_id:account?.id,date:today});
 }
 return null;
}
function operationCatalog(snapshot,count){
 return (snapshot.expense_occurrences||[]).filter(o=>o.status==='pending').slice(0,count).map(o=>({reference:o.id.slice(0,8),plan:snapshot.expense_plans?.find(p=>p.id===o.plan_id)?.name,due_date:o.due_date,planned_inr:String(o.amount/100)}));
}
module.exports={prepareOperation,operationCatalog};
