const {providerError}=require('./provider-error.cjs');
const {parseInput,fingerprint,ambiguousDueDate}=require('./ai-sale-model.cjs');
const {parseAttachment,attachmentAction,attachmentTool,attachmentMessages,prepareAttachment}=require('./assistant-attachments.cjs');
const {assistantTool,plannerTool,assistantMessages,normalizeTask,interpretAssistant}=require('./assistant-core.cjs');
function prepareModelResult(args,input,snapshot,today){
  if(ambiguousDueDate(input.question)){for(const step of args?.action==='workflow'?(args.steps||[]):[args]){if(['sale','purchase','issued_due_date'].includes(step?.action))step.due_date='';if(step?.action==='expected_date')step.expected_date='';}}
  if(/\b(reverse|correct|correction)\b/i.test(input.question)&&/\b(rebook|replacement|replace|recreate|reissue|then|and book|and record)\b/i.test(input.question)&&args?.action==='reverse_entry')throw new Error('This request includes a replacement. Ask for a combined correction and replacement so both are reviewed together. Nothing has been reversed.');
  if(args?.action==='expense'&&/\b(recurring|scheduled|occurrence)\b/i.test(input.question))args.action='recurring_expense';
  return input.attachment?prepareAttachment(args,input,snapshot,today,interpretAssistant):interpretAssistant(args,snapshot,today,input.task,input.question);
}
async function runAssistant(body,{rpc,env,fetchImpl}){
 if(body.replace_request&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.replace_request))throw new Error('Invalid previous draft reference.');
 const parsed=parseInput({...body,intent:undefined}),input={...parsed,task:normalizeTask(body.task)},cap=await rpc('sahay_assistant_capabilities',{p_entity:parsed.entity});
 if(!cap.can_write)throw new Error('This account is read-only. You can review finances and records, but cannot prepare bookkeeping entries.');
 if(body.replace_request&&/^(?:yes[,.! ]*)?(?:please )?(?:post|save|confirm)(?: it| this| the entry| the draft)?[.! ]*$/i.test(input.question.trim())){
  const status=await rpc('sahay_conversation_draft',{p_entity:parsed.entity,p_request:body.replace_request});
  if(status.found)return {text:status.status==='saved'?'This draft has already been saved. Check its source record.':['cancelled','expired'].includes(status.status)?'This draft is '+status.status+'. Prepare a fresh review; nothing new was posted.':'Use the Confirm button on the reviewed draft to save it. Typing a message does not post an entry.',links:[],assistant_version:2};
 }
 if(body.attachment!==undefined){input.attachment=parseAttachment(body.attachment,input.question);if(Number(cap.version||0)<7)throw new Error('Apply Query 27 to enable reviewed attachment entries.');}
 const hash=fingerprint({...parsed,question:parsed.question+'\nContext:'+JSON.stringify({task:input.task,replace:body.replace_request||null,...(input.attachment?{attachment:input.attachment}:{})})});
 const base={p_entity:parsed.entity,p_request:parsed.request,p_fingerprint:hash};let claim;
 try{
  const reservation=await rpc('sahay_ai_request',{...base,p_action:'begin'});if(reservation.cached)return reservation.cached;claim=reservation.claim;if(!claim)throw new Error('Assistant request could not be started.');
  if(input.attachment&&!/^(?:cancel|cancel draft|stop)$/i.test(input.question.trim())){const seen=await rpc('sahay_attachment_status',{p_entity:parsed.entity,p_hash:input.attachment.sha256});if(seen?.posted)throw new Error('This file has already been posted. Open its saved entry instead of uploading it again.');}
  const snapshot=await rpc('sahay_finance_snapshot',{p_entity:parsed.entity});
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  let args;
  const fileAction=input.attachment?attachmentAction(input.attachment.ownerText):null;
  const cancelled=input.attachment&&/^(?:cancel|cancel draft|stop)$/i.test(input.question.trim());
  let result;
  if(cancelled)result={text:'The attachment draft is cancelled. Nothing has been posted.',links:[],cancel:true,task:null};
  else if(input.attachment&&/\b(?:do not|don't)\s+(?:book|record|post|save|prepare|import)\b/i.test(input.question))result={text:'The attachment draft is stopped. Nothing has been posted.',links:[],cancel:true,task:null};
  else if(input.attachment&&/\b(quotation|proforma|challan|purchase order|sale order|sales order|refund|return|reverse|reversal|loan|transfer|delete|recurring|occurrence)\b/i.test(input.question))result={text:'Nothing has been posted. File-backed drafts currently support one sale, purchase, standalone expense, customer collection or supplier payment. Use the separate reviewed workflow for documents, returns, corrections, loans or recurring expenses.',links:[],attachment_pending:true};
  else if(input.attachment&&!fileAction)result={text:'Nothing has been posted. Is this a sale, purchase, expense, customer collection or supplier payment? Please state one action for this document.',links:[],attachment_pending:true};
  else {
  const tool=input.attachment?attachmentTool(assistantTool):plannerTool(input);
  const response=await fetchImpl('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+env.GROQ_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'openai/gpt-oss-20b',messages:input.attachment?attachmentMessages(input,snapshot,today,fileAction):assistantMessages(input,snapshot,today),tools:[tool],tool_choice:'required',parallel_tool_calls:false,temperature:0.1,reasoning_effort:'low',max_completion_tokens:input.attachment?5000:2400}),signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw await providerError(response,'bookkeeping planner');
  const completion=await response.json(),choice=completion.choices?.[0],calls=choice?.message?.tool_calls;
  if(choice?.finish_reason==='length'||calls?.length!==1||calls[0].function?.name!==tool.function.name)throw new Error('The assistant could not prepare a supported response. No entry was posted.');
  try{args=JSON.parse(calls[0].function.arguments);}catch{throw new Error('The assistant response was incomplete. Please retry.');}
  result=prepareModelResult(args,input,snapshot,today);
  }
  if(result.proposal&&['workflow','reverse_entry','issued_due_date'].includes(result.proposal.kind)&&Number(cap.version||0)<6)throw new Error('Apply Query 26 to enable Phase 4 corrections and combined tasks.');
  if(result.proposal&&['trade_document','convert_document','return_document'].includes(result.proposal.kind)&&Number(cap.version||0)<5)throw new Error('Apply Query 25 to enable Phase 2 documents, conversions and returns.');
  if(result.proposal&&['partial_sale','partial_purchase','create_party','create_item','stock_opening','stock_loss','transfer','loan_fund','loan_schedule','loan_repay'].includes(result.proposal.kind)&&Number(cap.version||0)<4)throw new Error('Apply Query 24 to enable Phase 1 daily bookkeeping actions.');
  if(result.proposal&&['settled_sale','settled_purchase','expected_date','recurring_expense'].includes(result.proposal.kind)&&Number(cap.version||0)<3)throw new Error('Apply Query 23 to enable settlements, expected dates and recurring expense payments.');
  if((result.task||result.cancel)&&body.replace_request)result.supersedes=body.replace_request;
  if(result.cancel)result.task=null;
  result.assistant_version=2;
  return await rpc('sahay_ai_request',{...base,p_action:'finish',p_claim:claim,p_result:result});
 }catch(error){if(claim)try{await rpc('sahay_ai_request',{...base,p_action:'fail',p_claim:claim});}catch{}throw error;}
}
module.exports={runAssistant,prepareModelResult};
