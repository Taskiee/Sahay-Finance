const {runConversation}=require('../conversation-engine.cjs');
const {runAssistant}=require('../assistant-engine.cjs');
const {saleProposal,purchaseProposal,saleTool,purchaseTool,transactionIntent,ambiguousDueDate,modelMessages,parseInput,fingerprint}=require('../ai-sale-model.cjs');
const supabase='https://rjkhxmpiusqgnjdwsxbu.supabase.co';
function createHandler({env=process.env,fetchImpl=fetch}={}){
 const enabled=()=>env.SAHAY_AI_ENABLED==='true'&&Boolean(env.GROQ_API_KEY)&&Boolean(env.SUPABASE_PUBLISHABLE_KEY);
 return async function handler(req,res){
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
  const send=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data));};
  if(req.method==='GET')return send(200,{enabled:enabled(),feature:'unified-ask-sahay',conversation:true,modes:['unified'],unified:true,structured_trade:true,document_recovery:true,invoice_assignment:{provider:env.SAHAY_INVOICE_PROVIDER||'groq',model:env.SAHAY_INVOICE_PROVIDER==='gemini'?(env.SAHAY_GEMINI_MODEL||'gemini-3.5-flash-lite'):'openai/gpt-oss-20b',configured:env.SAHAY_INVOICE_PROVIDER==='gemini'?Boolean(env.GEMINI_API_KEY):Boolean(env.GROQ_API_KEY)}});
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return send(405,{error:'Method not allowed.'});}
  const host=req.headers.host,origin=req.headers.origin;
  if(!host||!origin||!['https://'+host,'http://'+host].includes(origin)||!String(req.headers['content-type']||'').startsWith('application/json'))return send(403,{error:'Send requests from the Sahay website.'});
  const authorization=req.headers.authorization;
  if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._-]+$/.test(authorization))return send(401,{error:'Sign in again to use AI transaction entry.'});
  if(!enabled())return send(503,{error:'AI transaction entry is not enabled. The owner needs to complete the AI setup.'});
  let input,claim,hash;
  const rpc=async(name,args)=>{
   const response=await fetchImpl(supabase+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,Authorization:authorization,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(10000)});
   const data=await response.json();if(!response.ok){const error=new Error(response.status===404?(['sahay_conversation_request','sahay_conversation_draft'].includes(name)?'Apply Query 28 to enable conversational Ask Sahay.':name==='sahay_assistant_capabilities'?'Apply Query 22 to enable the shared assistant.':name==='sahay_ai_capabilities'?'Apply Query 21 to enable AI purchase entry.':'Apply Query 20 to enable AI transaction entry.'):data.message||'Business data is unavailable.');error.status=[401,403].includes(response.status)?response.status:/Daily AI request limit|AI is busy/.test(error.message)?429:/still processing/.test(error.message)?409:400;throw error;}return data;
  };
  try{
   let body=req.body;if(body===undefined){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>40000)throw new Error('Request is too large.');chunks.push(chunk);}body=Buffer.concat(chunks).toString('utf8');}
   if(typeof body==='string'){if(Buffer.byteLength(body)>40000)throw new Error('Request is too large.');body=JSON.parse(body);}
   else if(Buffer.byteLength(JSON.stringify(body||{}))>40000)throw new Error('Request is too large.');
   if(body?.conversation_version===1)return send(200,await runConversation(body,{rpc,env,fetchImpl}));
   if(body?.assistant_version===2)return send(200,await runAssistant(body,{rpc,env,fetchImpl}));
   input=parseInput(body);hash=fingerprint(input);
   const kind=transactionIntent(input);
   if(kind==='purchase'){const capabilities=await rpc('sahay_ai_capabilities',{p_entity:input.entity});if(!capabilities.credit_purchase)throw new Error('Apply Query 21 to enable AI purchase entry.');}
   const reservation=await rpc('sahay_ai_request',{p_entity:input.entity,p_request:input.request,p_fingerprint:hash,p_action:'begin'});
   if(reservation.cached)return send(200,reservation.cached);
   claim=reservation.claim;if(!claim)throw new Error('AI request could not be started.');
   const snapshot=await rpc('sahay_accounting_snapshot',{p_entity:input.entity});
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   let result;
   if(!kind||ambiguousDueDate(input.question)){result={text:!kind?'No transaction has been posted. Do you want a credit sale to a customer or a credit purchase from a supplier?':'No '+kind+' has been posted. Please give the exact payment due date (YYYY-MM-DD). “After this week” and similar wording do not specify a date.',links:[]};}
   else {
   const tool=kind==='purchase'?purchaseTool:saleTool;
   const response=await fetchImpl('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+env.GROQ_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'openai/gpt-oss-20b',messages:modelMessages(input,snapshot,today,kind),tools:[tool],tool_choice:'auto',parallel_tool_calls:false,temperature:0.1,reasoning_effort:'low',max_completion_tokens:1200}),signal:AbortSignal.timeout(25000)});
   if(!response.ok){const error=new Error(response.status===429?'AI allowance or rate limit reached. Wait and retry, or use the normal transaction form.':'AI service is unavailable. Retry later or use the normal transaction form.');error.status=response.status===429?429:502;throw error;}
   const output=await response.json(),message=output.choices?.[0]?.message;
   if(!message||output.choices[0].finish_reason==='length')throw new Error('AI could not complete the draft. Try a shorter transaction instruction.');
   if(message.tool_calls?.length){
    if(message.tool_calls.length!==1||message.tool_calls[0].function?.name!==tool.function.name)throw new Error('AI requested an unsupported action. No transaction was posted.');
    let args;try{args=JSON.parse(message.tool_calls[0].function.arguments);}catch{throw new Error('AI returned an incomplete transaction. Please describe it again.');}
    result=(kind==='purchase'?purchaseProposal:saleProposal)(args,snapshot,today);
   }else{
    if(typeof message.content!=='string'||!message.content.trim()||message.content.length>4000)throw new Error('AI did not return a usable response.');
    result={text:'No '+kind+' has been posted.\n\n'+message.content.trim(),links:[]};
   }
   }
   result.transaction_kind=kind;
   const saved=await rpc('sahay_ai_request',{p_entity:input.entity,p_request:input.request,p_fingerprint:hash,p_action:'finish',p_claim:claim,p_result:result});
   return send(200,saved);
  }catch(error){
   if(claim&&input){try{await rpc('sahay_ai_request',{p_entity:input.entity,p_request:input.request,p_fingerprint:hash,p_action:'fail',p_claim:claim});}catch{}}
   const message=error.name==='TypeError'?'AI connection failed. Your draft is available for retry.':error.name==='TimeoutError'||error.name==='AbortError'?'AI request timed out. Your draft is available for retry.':error.message||'Could not prepare the transaction. Retry later.';
   return send(error.status||400,{error:message});
  }
 };
}
module.exports=createHandler();module.exports.createHandler=createHandler;
