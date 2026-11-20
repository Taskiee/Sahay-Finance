const {parseInput,fingerprint,ambiguousDueDate}=require('./ai-sale-model.cjs');
const {assistantTool,assistantMessages,normalizeTask,interpretAssistant}=require('./assistant-core.cjs');
async function runAssistant(body,{rpc,env,fetchImpl}){
 if(body.replace_request&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.replace_request))throw new Error('Invalid previous draft reference.');
 const parsed=parseInput({...body,intent:undefined}),input={...parsed,task:normalizeTask(body.task)},cap=await rpc('sahay_assistant_capabilities',{p_entity:parsed.entity});
 if(!cap.can_write)throw new Error('This account is read-only. You can review finances and records, but cannot prepare bookkeeping entries.');
 const hash=fingerprint({...parsed,question:parsed.question+'\nContext:'+JSON.stringify({task:input.task,replace:body.replace_request||null})});
 const base={p_entity:parsed.entity,p_request:parsed.request,p_fingerprint:hash};let claim;
 try{
  const reservation=await rpc('sahay_ai_request',{...base,p_action:'begin'});if(reservation.cached)return reservation.cached;claim=reservation.claim;if(!claim)throw new Error('Assistant request could not be started.');
  const snapshot=await rpc('sahay_finance_snapshot',{p_entity:parsed.entity});
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const response=await fetchImpl('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+env.GROQ_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'openai/gpt-oss-20b',messages:assistantMessages(input,snapshot,today),tools:[assistantTool],tool_choice:'required',parallel_tool_calls:false,temperature:0.1,reasoning_effort:'low',max_completion_tokens:1200}),signal:AbortSignal.timeout(25000)});
  if(!response.ok){const error=new Error(response.status===429?'AI allowance reached. Wait and retry, or use the normal entry screens.':'The AI service is unavailable. Retry later.');error.status=response.status===429?429:502;throw error;}
  const completion=await response.json(),choice=completion.choices?.[0],calls=choice?.message?.tool_calls;
  if(choice?.finish_reason==='length'||calls?.length!==1||calls[0].function?.name!=='bookkeeping_assistant')throw new Error('The assistant could not prepare a supported response. No entry was posted.');
  let args;try{args=JSON.parse(calls[0].function.arguments);}catch{throw new Error('The assistant response was incomplete. Please retry.');}
  if(ambiguousDueDate(input.question)){if(['sale','purchase'].includes(args?.action))args.due_date='';if(args?.action==='expected_date')args.expected_date='';}
  if(args?.action==='expense'&&/\b(recurring|scheduled|occurrence)\b/i.test(input.question))args.action='recurring_expense';
  let result=interpretAssistant(args,snapshot,today,input.task,input.question);
  if(result.proposal&&['trade_document','convert_document','return_document'].includes(result.proposal.kind)&&Number(cap.version||0)<5)throw new Error('Apply Query 25 to enable Phase 2 documents, conversions and returns.');
  if(result.proposal&&['partial_sale','partial_purchase','create_party','create_item','stock_opening','stock_loss','transfer','loan_fund','loan_schedule','loan_repay'].includes(result.proposal.kind)&&Number(cap.version||0)<4)throw new Error('Apply Query 24 to enable Phase 1 daily bookkeeping actions.');
  if(result.proposal&&['settled_sale','settled_purchase','expected_date','recurring_expense'].includes(result.proposal.kind)&&Number(cap.version||0)<3)throw new Error('Apply Query 23 to enable settlements, expected dates and recurring expense payments.');
  if((result.task||result.cancel)&&body.replace_request)result.supersedes=body.replace_request;
  if(result.cancel)result.task=null;
  result.assistant_version=2;
  return await rpc('sahay_ai_request',{...base,p_action:'finish',p_claim:claim,p_result:result});
 }catch(error){if(claim)try{await rpc('sahay_ai_request',{...base,p_action:'fail',p_claim:claim});}catch{}throw error;}
}
module.exports={runAssistant};
