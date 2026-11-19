const sahayFileLimits={count:5,each:5*1024*1024,total:15*1024*1024};
function queueSahayFiles(existing,selected){
  const files=[...existing],errors=[];
  for(const file of selected){
    if(!/\.(pdf|png|jpe?g|xlsx?|docx?)$/i.test(file.name)){errors.push(file.name+': unsupported file type.');continue;}
    if(file.size>sahayFileLimits.each){errors.push(file.name+': maximum file size is 5 MB.');continue;}
    if(files.length>=sahayFileLimits.count||files.reduce((sum,f)=>sum+f.size,0)+file.size>sahayFileLimits.total){errors.push(file.name+': maximum 5 files and 15 MB per message.');continue;}
    files.push(file);
  }
  return {files,error:errors.join(' ')};
}
async function readSahayFile(file,onProgress=()=>{},{signal}={}){
  const extension=file.name.split('.').pop().toLowerCase();
  if(!['pdf','docx','xlsx','png','jpg','jpeg'].includes(extension))return {name:file.name,status:'unavailable',sections:[],note:'Legacy .doc and .xls readers are not connected. Save as .docx or .xlsx to read the content.'};
  if(location.protocol==='file:')return {name:file.name,status:'error',sections:[],note:'Open the hosted Sahay Finance website or local server to read files. File-preview mode cannot start the reader.'};
  return new Promise(resolve=>{
    let worker,timer,finished=false;
    const cancel=()=>finish({name:file.name,status:'error',sections:[],note:'File reading cancelled. Your draft and attachments are ready to retry.'});
    const finish=result=>{if(finished)return;finished=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);worker?.terminate();resolve(result);};
    if(signal?.aborted){cancel();return;}
    signal?.addEventListener('abort',cancel,{once:true});
    try{
      worker=new Worker(new URL('vendor/sahay-file-worker.js',document.baseURI),{type:'module'});
      timer=setTimeout(()=>finish({name:file.name,status:'error',sections:[],note:'File reading timed out. Try a smaller or simpler file.'}),['pdf','png','jpg','jpeg'].includes(extension)?90000:20000);
      worker.onmessage=event=>{if(finished)return;if(event.data.type==='progress'){onProgress(event.data.message);return;}finish(event.data);};
      worker.onerror=event=>{event.preventDefault();finish({name:file.name,status:'error',sections:[],note:'The file reader could not start. Refresh the page and try again.'});};
      file.arrayBuffer().then(buffer=>{if(!finished)worker.postMessage({name:file.name,bytes:new Uint8Array(buffer)},[buffer]);}).catch(()=>finish({name:file.name,status:'error',sections:[],note:'Could not open the selected file.'}));
    }catch{finish({name:file.name,status:'error',sections:[],note:'File reading is unavailable in this browser.'});}
  });
}
function sahayFileAnswer(question,results){
  const text=['File review · extracted text and cell values only. No transactions have been imported.'];
  const words=[...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[])].filter(word=>!['the','and','what','this','that','file','files','document','documents','attachment','attached','show','please','from','with','about','summarize','summary','read','xlsx','docx','pdf','tell'].includes(word));
  for(const result of results){
    text.push(result.name+' · '+(result.status==='read'?'Read locally':'Not read')+'. '+result.note);
    if(result.status!=='read')continue;
    if(!question.trim()){text.push('Text is available in this conversation. What would you like to find in this file?');continue;}
    const matches=result.sections.map((section,index)=>({...section,index,score:words.filter(word=>section.text.toLowerCase().includes(word)).length}));
    const relevant=words.length?matches.filter(s=>s.score>0).sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,3):matches.slice(0,3);
    if(!relevant.length){text.push('No matching passage was found in the extracted portion. Try a specific name, amount or phrase.');continue;}
    text.push(words.length?'Matching excerpts (not a generated conclusion):':'Beginning of extracted content (not a complete summary):');
    for(const section of relevant)text.push(result.name+' · '+section.reference+': '+section.text.slice(0,650)+(section.text.length>650?' […]':''));
  }
  if(!question.trim()&&results.every(result=>result.status!=='read'))text.push('What would you like to know about the file? Its content is not available until a supported readable copy is provided.');
  text.push('These are source excerpts, not an AI interpretation. Check the original document before relying on amounts. Ask explicitly about the file to search its extracted content again. Files stay in this browser session; refresh or Clear conversation removes retained text.');
  return {text:text.join('\n\n'),links:[]};
}
if(typeof module!=='undefined')module.exports={queueSahayFiles,sahayFileAnswer};
