const {refersToPending}=require('./document-state.cjs');
const {runAssistant}=require('./assistant-engine.cjs');
const {attachmentAction}=require('./assistant-attachments.cjs');
const actions=['sale','purchase','expense','receipt','payment'];
const {readQuestion,pendingReply}=require('./conversation-policy.cjs');
async function planUnified({body,input,args,toolName,snapshot,cap,today,deadline,recovery,rpc,env,fetchImpl}){
 if(!cap.can_write)throw Error('This account can ask questions, but cannot prepare bookkeeping entries.');
 if(readQuestion(input.question))throw Error('This is an information question, not permission to prepare a transaction. No entry was prepared.');
 if(toolName==='continue_attachment'&&!input.fileContext)throw Error('No pending source-backed draft is available. Attach or select the correct document.');
 let document;
 const documents=input.documents||[],id=args.document_id;
 if(id){document=documents.find(d=>d.sha256===id||d.name===id);if(!document&&input.fileContext&&(input.fileContext.sha256===id||input.fileContext.name===id))document=input.fileContext;if(!document)throw Error('That source is not in the current conversation. Attach the correct document again.');}
 else if(toolName==='continue_attachment')document=input.fileContext;
 else if(!input.newDocumentIds?.length&&input.fileContext&&(refersToPending(input.question)||pendingReply(input.question,input)))document=input.fileContext;
 else if(input.newDocumentIds?.length===1){document=documents.find(d=>d.sha256===input.newDocumentIds[0]);if(!document)throw Error('The newly uploaded source is unavailable. Attach it again.');}
 if(!document&&input.newDocumentIds?.length>1)throw Error('Which uploaded document should prepare this entry? Ask Sahay can read them all, but each source-backed entry uses one complete source.');
 const attachment=document?{...document,facts_from_source:true,...(input.fileContext?.sha256===document.sha256?{document_state:input.fileContext.document_state||document.document_state}:{}),instructions:input.fileContext?.sha256===document.sha256?input.fileContext.instructions||[]:[],...(actions.includes(args.entry_type)?{proposed_action:args.entry_type}:input.fileContext?.sha256===document.sha256&&actions.includes(input.fileContext.proposed_action)?{proposed_action:input.fileContext.proposed_action}:{})}:null;
 if(document?.partial)throw Error('This document was only partly read. It can be discussed, but a complete smaller source is needed to prepare an entry.');
 if(attachment){const ownerAction=attachmentAction([...(attachment.instructions||[]),input.question].join('\n'));attachment.infer_action=!ownerAction&&!actions.includes(input.fileContext?.sha256===attachment.sha256?input.fileContext.proposed_action:null);}
 const plannerBody={entity:input.entity,request:input.request,question:input.question,history:input.history.slice(-4).map(m=>({...m,content:m.content.slice(0,700)})),mode:'unified',reply_language:input.replyLanguage||'en',trade_protocol:1,trade_state:attachment?null:input.tradeState,task:attachment?null:input.task,resume_task:attachment?null:input.resumeTask,bookkeeping_origin:attachment?null:input.origin,replace_request:body.replace_request||null,...(attachment?{attachment}:{})};
 // The conversation owns the reservation and final cache write. The planner reuses
 // that authenticated scope; it cannot consume a second attempt or finish twice.
 const scopedRPC=async(name,params)=>{
  if(name==='sahay_assistant_capabilities')return cap;
  if(name==='sahay_finance_snapshot')return snapshot;
  if(name==='sahay_ai_request'){
   if(params.p_action==='begin')return{claim:'conversation-owned'};
   if(params.p_action==='finish')return params.p_result;
   if(params.p_action==='fail')return{};
   throw Error('Unexpected planner reservation action.');
  }
  if(['sahay_attachment_status','sahay_conversation_draft'].includes(name))return rpc(name,params);
  throw Error('The planner attempted an unsupported operation.');
 };
 const result=await runAssistant({...plannerBody,invoice_review_flow:body.invoice_review_flow,invoice_review_submit:body.invoice_review_submit,invoice_review_edits:body.invoice_review_edits},{rpc:scopedRPC,env,fetchImpl,preloaded:{deadline,recovery}});
 if(!attachment&&input.fileContext&&(result.task||result.proposal)&&!result.cancel)result.leave_file_draft=true;
 if(attachment){
  result.trade_state=null;
  if(result.attachment_pending&&!result.cancel&&!result.invoice_id)result.attachment_selection={sha256:attachment.sha256,...(!result.direction_pending&&actions.includes(result.document_state?.action||result.task?.action||attachment.proposed_action)?{proposed_action:result.document_state?.action||result.task?.action||attachment.proposed_action}:{})};
 }
 return result;
}
module.exports={planUnified,readQuestion};
