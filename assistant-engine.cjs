const {sourcePrerequisite,consent,unitReply}=require('./review-prerequisites.cjs');
const {stateFrom,runTrade,routeTrade}=require('./transaction-state.cjs');
const {languageInstruction}=require('./conversation-policy.cjs');
const documentState=require('./document-state.cjs');
const {providerError,groqFetch}=require('./provider-error.cjs');
const {parseInput,fingerprint,ambiguousDueDate}=require('./ai-sale-model.cjs');
const {parseAttachment,attachmentAction,attachmentTool,attachmentMessages,prepareAttachment}=require('./assistant-attachments.cjs');
const {assistantTool,plannerTool,assistantMessages,normalizeTask,interpretAssistant,mergeTask}=require('./assistant-core.cjs');
function prepareModelResult(args,input,snapshot,today){
  if(ambiguousDueDate(input.question)){for(const step of args?.action==='workflow'?(args.steps||[]):[args]){if(['sale','purchase','issued_due_date'].includes(step?.action))step.due_date='';if(step?.action==='expected_date')step.expected_date='';}}
  if(/\b(reverse|correct|correction)\b/i.test(input.question)&&/\b(rebook|replacement|replace|recreate|reissue|then|and book|and record)\b/i.test(input.question)&&args?.action==='reverse_entry')throw new Error('This request includes a replacement. Ask for a combined correction and replacement so both are reviewed together. Nothing has been reversed.');
  if(args?.action==='expense'&&/\b(recurring|scheduled|occurrence)\b/i.test(input.question))args.action='recurring_expense';
  return input.attachment?prepareAttachment(args,input,snapshot,today,interpretAssistant):interpretAssistant(args,snapshot,today,input.task,input.question);
}
async function runAssistant(body,{rpc,env,fetchImpl,preloaded}){
 const recovery=preloaded?.recovery||{remaining:1};
 const deadline=Math.min(preloaded?.deadline||Infinity,Date.now()+45000);
 if(body.replace_request&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.replace_request))throw new Error('Invalid previous draft reference.');
 const parsed=parseInput({...body,intent:undefined}),input={...parsed,task:normalizeTask(body.task),resumeTask:normalizeTask(body.resume_task),tradeState:body.trade_protocol===1?stateFrom(body.trade_state):null,origin:typeof body.bookkeeping_origin==='string'?body.bookkeeping_origin.slice(0,1000):null},cap=await rpc('sahay_assistant_capabilities',{p_entity:parsed.entity});
 if(body.trade_protocol===1&&body.trade_state&&!routeTrade(input.question,body.trade_state)){input.tradeState=null;input.task=null;input.resumeTask=null;input.origin=input.question;}
 input.businessName=cap.business_name;input.replyLanguage=['en','hi','hinglish'].includes(body.reply_language)?body.reply_language:'en';
 input.reviewFlow=body.invoice_review_flow===1;input.reviewSubmit=body.invoice_review_submit===true;
 if(!cap.can_write)throw new Error('This account is read-only. You can review finances and records, but cannot prepare bookkeeping entries.');
 if(/^(?:have you|did you|has|is|was)\b.*\b(?:booked|posted|saved|recorded)\b/i.test(input.question.trim())){
  if(body.replace_request){const status=await rpc('sahay_conversation_draft',{p_entity:parsed.entity,p_request:body.replace_request});if(status.found)return {text:status.status==='saved'?'Yes. That reviewed draft has been saved.':'No. That draft is '+status.status+'. The requested transaction has not been posted by this draft.',links:[],assistant_version:2};}
  if(['sale','purchase'].includes(input.task?.action||input.resumeTask?.action))return {text:'No. Your requested '+(input.task?.action||input.resumeTask.action)+' is still pending preparation or approval. I have kept the supplied details; nothing has been posted.',links:[],task:input.task||input.resumeTask,continuation_task:input.resumeTask||null,assistant_version:2};
 }
 if(body.replace_request&&/^(?:yes[,.! ]*)?(?:please )?(?:post|save|confirm)(?: it| this| the entry| the draft)?[.! ]*$/i.test(input.question.trim())){
  const status=await rpc('sahay_conversation_draft',{p_entity:parsed.entity,p_request:body.replace_request});
  if(status.found)return {text:status.status==='saved'?'This draft has already been saved. Check its source record.':['cancelled','expired'].includes(status.status)?'This draft is '+status.status+'. Prepare a fresh review; nothing new was posted.':'Use the Confirm button on the reviewed draft to save it. Typing a message does not post an entry.',links:[],assistant_version:2};
 }
 if(body.attachment!==undefined){input.attachment=parseAttachment(body.attachment,input.question);input.attachment.entity=parsed.entity;if(Number(cap.version||0)<7)throw new Error('Apply Query 27 to enable reviewed attachment entries.');}
 const hash=fingerprint({...parsed,question:parsed.question+'\nContext:'+JSON.stringify({reviewFlow:input.reviewFlow,reviewSubmit:input.reviewSubmit,reviewEdits:body.invoice_review_edits||null,task:input.task,trade:input.tradeState,resume:input.resumeTask,origin:input.origin,replace:body.replace_request||null,...(input.attachment?{attachment:input.attachment}:{})})});
 const base={p_entity:parsed.entity,p_request:parsed.request,p_fingerprint:hash};let claim;
 try{
  const reservation=await rpc('sahay_ai_request',{...base,p_action:'begin'});if(reservation.cached)return reservation.cached;claim=reservation.claim;if(!claim)throw new Error('Assistant request could not be started.');
  if(input.attachment&&!/^(?:cancel|cancel draft|stop)$/i.test(input.question.trim())){const seen=await rpc('sahay_attachment_status',{p_entity:parsed.entity,p_hash:input.attachment.sha256});if(seen?.posted)throw new Error('This file has already been posted. Open its saved entry instead of uploading it again.');}
  const snapshot=await rpc('sahay_finance_snapshot',{p_entity:parsed.entity});
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if(body.trade_protocol===1&&!input.attachment&&routeTrade(input.question,body.trade_state)){
   const result=await runTrade({input,state:input.tradeState,snapshot,today,cap,fetchImpl,env,deadline,recovery});
   if(body.replace_request&&(result.task||result.cancel||result.proposal))result.supersedes=body.replace_request;
   return await rpc('sahay_ai_request',{...base,p_action:'finish',p_claim:claim,p_result:result});
  }
  let args;
  const parent=['sale','purchase'].includes(input.task?.action)?input.task:input.resumeTask;
  const role=parent?.action==='sale'?'customer':parent?.action==='purchase'?'supplier':null;
  const pendingMaster=input.task?.action==='create_party'?input.task:null;
  const name=pendingMaster?.name||pendingMaster?.party_name||parent?.party_name;
  const kind=pendingMaster?.party_kind||role;
  const acceptNew=/^(?:create new|create(?: a| the)?(?: new)? (?:customer|supplier|party)(?: master)?|add (?:a )?(?:new )?(?:customer|supplier|party))[.! ]*$/i.test(input.question.trim())||(pendingMaster&&/^(?:yes|yes please|confirm|create it|go ahead)[.! ]*$/i.test(input.question.trim()));
  if(acceptNew&&name&&kind){
   const matches=(snapshot.parties||[]).filter(p=>p.name.trim().toLowerCase()===name.trim().toLowerCase()&&p.kind===kind);
   args=matches.length===1&&parent?parent:{action:'create_party',name,party_kind:kind};
  }

  const fileAction=input.attachment?(attachmentAction(input.attachment.ownerText)||(input.attachment.infer_action?'infer':input.attachment.proposed_action)):null;
  const cancelled=input.attachment&&/^(?:cancel|cancel draft|stop)$/i.test(input.question.trim());
  let result;
  if(input.attachment&&input.reviewFlow&&input.reviewSubmit){
   const edits=body.invoice_review_edits||{};
   if(typeof edits!=='object'||Array.isArray(edits)||Object.keys(edits).length>45)throw Error('Invalid invoice corrections.');
   const amended={action:fileAction,document_count:1,evidence:[]};
   for(const [field,value] of Object.entries(edits)){
    if(!/^(?:document_date|currency|tax_inr|party_name|payment_terms|due_date|account_name|category_name|amount_inr|lines\.[0-9]\.(?:item_name|units|price_inr|unit_label))$/.test(field)||typeof value!=='string'||value.length>120||!value.trim())throw Error('Invalid invoice correction.');
    if(['document_date','currency','tax_inr'].includes(field)&&input.attachment.document_state?.facts?.some(f=>f.field===field))throw Error('This source detail is already verified. Use a corrected source document.');
    const quote=field+' = '+value;if(!input.question.includes(quote))throw Error('Invoice corrections need matching owner instructions.');
    const parsedValue=require('./invoice-inputs.js').field(field,value,today);if(parsedValue.error)throw Error(field+': '+parsedValue.error);
    const normalValue=parsedValue.value;
    const m=/^lines\.(\d+)\.(\w+)$/.exec(field);if(m){amended.lines||=[];while(amended.lines.length<=+m[1])amended.lines.push({});amended.lines[+m[1]][m[2]]=m[2]==='units'?Number(normalValue):normalValue;}else amended[field]=normalValue;
    amended.evidence.push({field,origin:'user',section:'user',quote});
   }
   result=prepareModelResult(amended,input,snapshot,today);
  }
  const dueReply=input.attachment&&documentState.pendingDueReply(input.question,input.attachment);
  if(dueReply)result=prepareModelResult({action:fileAction,document_count:1,due_date:dueReply.value,evidence:[{field:'due_date',origin:'user',section:'user',quote:dueReply.quote}]},input,snapshot,today);
  if(cancelled)result={text:'The attachment draft is cancelled. Nothing has been posted.',links:[],cancel:true,task:null};
  else if(input.attachment&&/\b(?:do not|don't)\s+(?:book|record|post|save|prepare|import)\b/i.test(input.question))result={text:'The attachment draft is stopped. Nothing has been posted.',links:[],cancel:true,task:null};
  else if(input.attachment&&/\b(quotation|proforma|challan|purchase order|sale order|sales order|refund|return|reverse|reversal|loan|transfer|delete|recurring|occurrence)\b/i.test(input.question))result={text:'Nothing has been posted. File-backed drafts currently support one sale, purchase, standalone expense, customer collection or supplier payment. Use the separate reviewed workflow for documents, returns, corrections, loans or recurring expenses.',links:[],attachment_pending:true};
  else if(input.attachment&&!fileAction)result={text:'Nothing has been posted. Is this a sale, purchase, expense, customer collection or supplier payment? Please state one action for this document.',links:[],attachment_pending:true};
  else {
  const tool=input.attachment?attachmentTool(assistantTool):plannerTool(input);
  if(!result&&input.attachment?.document_state?.pending_master&&(consent(input.question)||/^(?:no|do not create|don't create|use existing)[.! ]*$/i.test(input.question.trim())||input.attachment.document_state.pending_master.awaiting_unit)){
   const pending=input.attachment.document_state.pending_master,label=pending.awaiting_unit?unitReply(input.question):null;
   const cachedArgs={action:fileAction,document_count:1,evidence:[]};
   if(label){cachedArgs.lines=[];while(cachedArgs.lines.length<=(pending.line||0))cachedArgs.lines.push({});cachedArgs.lines[pending.line||0].unit_label=label;cachedArgs.evidence.push({field:'lines.'+(pending.line||0)+'.unit_label',origin:'user',section:'user',quote:label});}
   result=sourcePrerequisite(prepareModelResult(cachedArgs,input,snapshot,today),input.attachment,snapshot,today,input.question);
  }
  if(!result&&!args&&input.attachment?.document_state?.document_count===1&&documentState.resumeQuestion(input.question)){const cached=prepareModelResult({action:fileAction,document_count:1,evidence:[]},input,snapshot,today);if(cached.proposal||documentState.postingDateReply(input.question))result=cached;}
  if(!args&&!result){
  const plannerMessages=input.attachment?attachmentMessages(input,snapshot,today,fileAction):assistantMessages(input,snapshot,today);if(input.attachment)plannerMessages[0].content+=' '+languageInstruction(input.replyLanguage);
  const response=await groqFetch(fetchImpl,'https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+env.GROQ_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'openai/gpt-oss-20b',messages:plannerMessages,tools:[tool],tool_choice:'required',parallel_tool_calls:false,temperature:0.1,reasoning_effort:'low',max_completion_tokens:input.attachment?5000:2400}),signal:AbortSignal.timeout(Math.max(1000,Math.min(25000,deadline-Date.now())))},{deadline,recovery,stage:'bookkeeping planner'});
  if(!response.ok)throw await providerError(response,'bookkeeping planner');
  const completion=await response.json(),choice=completion.choices?.[0],calls=choice?.message?.tool_calls;
  if(choice?.finish_reason==='length'||calls?.length!==1||calls[0].function?.name!==tool.function.name)throw new Error('The assistant could not prepare a supported response. No entry was posted.');
  try{args=JSON.parse(calls[0].function.arguments);}catch{throw new Error('The assistant response was incomplete. Please retry.');}
  input.modelExtracted=true;
  }
  if(!result){
  if(args.action==='clarify'&&args.intended_action==='create_party'&&pendingMaster&&name&&kind)args={...args,action:'create_party',name,party_kind:kind};
  if(args.action==='create_party'){args.name=args.name||args.party_name||name;args.party_kind=args.party_kind||kind;}
  if(body.trade_protocol===1&&!input.attachment&&['sale','purchase'].includes(args.action==='clarify'?args.intended_action:args.action))result=await runTrade({input,state:body.trade_state,snapshot,today,cap,fetchImpl,env,deadline,recovery});
  else result=prepareModelResult(args,input,snapshot,today);
  if(!result.trade_state&&args.action==='clarify'&&['sale','purchase'].includes(result.task?.action)&&result.task.party_name&&/\b(existing|already saved|already.*customer|party list)\b/i.test(args.question)&&! /\b(total|unit|date|price|amount|cash|credit)\b/i.test(args.question)){
   const role=result.task.action==='sale'?'customer':'supplier',matches=(snapshot.parties||[]).filter(p=>p.kind===role&&p.name.trim().toLowerCase()===result.task.party_name.trim().toLowerCase());
   if(matches.length===1)result=interpretAssistant({...result.task,party_name:matches[0].name},snapshot,today,result.task,input.question);
   else if(!matches.length)result.text='I could not find a saved '+role+' named '+result.task.party_name+'. Say “Create new” to review that '+role+' record. I have kept the pending '+result.task.action+' details; nothing has been posted.';
  }

  }
  if(['create_party','create_item'].includes(result.task?.action)&&parent)result.continuation_task=parent;
  }
  if(input.attachment&&!result.source_continuation&&!result.extraction_review)result=sourcePrerequisite(result,input.attachment,snapshot,today,input.question);
  if(input.reviewFlow&&input.reviewSubmit&&input.attachment&&result.document_state&&!result.proposal&&!result.document_state.pending_master&&!result.cancel){result.extraction_review={sha256:input.attachment.sha256,name:input.attachment.name,action:result.document_state.action,today,...(result.document_state.action==='expense'?{choices:{categories:(snapshot.expense_categories||[]).map(c=>c.name),accounts:(snapshot.money_accounts||[]).map(a=>a.name)},field_errors:((snapshot.expense_categories||[]).filter(c=>c.name.normalize('NFKC').trim().toLowerCase()===String(result.task?.category_name||'').normalize('NFKC').trim().toLowerCase()).length!==1)?{category_name:'Choose a saved expense category or create the category shown.'}:{}}:{}),fields:result.document_state.facts.map(f=>({field:f.field,value:f.value,reference:f.reference,quote:f.quote})),missing:result.document_state.missing};}
  if(result.proposal&&['workflow','reverse_entry','issued_due_date'].includes(result.proposal.kind)&&Number(cap.version||0)<6)throw new Error('Apply Query 26 to enable Phase 4 corrections and combined tasks.');
  if(result.proposal&&['trade_document','convert_document','return_document'].includes(result.proposal.kind)&&Number(cap.version||0)<5)throw new Error('Apply Query 25 to enable Phase 2 documents, conversions and returns.');
  if(result.proposal&&['partial_sale','partial_purchase','create_party','create_item','stock_opening','stock_loss','transfer','loan_fund','loan_schedule','loan_repay'].includes(result.proposal.kind)&&Number(cap.version||0)<4)throw new Error('Apply Query 24 to enable Phase 1 daily bookkeeping actions.');
  if(result.proposal&&['settled_sale','settled_purchase','expected_date','recurring_expense'].includes(result.proposal.kind)&&Number(cap.version||0)<3)throw new Error('Apply Query 23 to enable settlements, expected dates and recurring expense payments.');
  if((result.task||result.cancel)&&body.replace_request)result.supersedes=body.replace_request;
  if(result.cancel){result.task=null;result.continuation_task=null;}
  else if(!result.continuation_task&&input.resumeTask)result.continuation_task=input.resumeTask;
  if(body.trade_protocol===1&&!input.attachment&&!routeTrade(input.question,body.trade_state))result.trade_state=null;
  result.assistant_version=2;
  return await rpc('sahay_ai_request',{...base,p_action:'finish',p_claim:claim,p_result:result});
 }catch(error){if(claim)try{await rpc('sahay_ai_request',{...base,p_action:'fail',p_claim:claim});}catch{}throw error;}
}
module.exports={runAssistant,prepareModelResult};
