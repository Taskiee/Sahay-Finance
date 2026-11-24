const actions=/\b(book|record|post|create|prepare|enter|save|reverse|correct|refund|delete|pay|collect|transfer)\b/i;
function readQuestion(text){
 const q=String(text||'').trim();
 if(/^(?:what I (?:want|need)|I (?:want|need|would like)|I'd like|help me (?:book|record|create|prepare))\b/i.test(q)&&actions.test(q))return false;
 if(/\b(?:and then|then|also|and|please)\s+(?:book|record|post|create|prepare|save|reverse|refund|pay|collect)\b/i.test(q))return false;
 if(/^(?:(?:please|just)\s+)*(?:explain|describe|teach|summari[sz]e|read|compare|find|list|show|help me understand|tell me|what|why|how|which|is|are|was|were|does|did|has|have)\b/i.test(q))return true;
 if(/^(?:can|could|would) you\s+(?:(?:please|just)\s+)*(?:explain|describe|tell|show|summari[sz]e|read|help me understand|speak|know|understand)\b/i.test(q))return true;
 if(/^(?:do not|don't|never)\s+(?:book|record|post|save|prepare)\b/i.test(q)&&!/[;,]\s*(?:instead\s+)?(?:book|record|prepare|create)\b/i.test(q))return true;
 if(!actions.test(q)&&(/\b(?:kya.*(?:hota|hoti|hai)|kaise|samjhao)\b/i.test(q)||/(?:समझाइए|समझाओ|का मतलब|क्या.*मतलब)/u.test(q)))return true;
 return false;
}
function replyLanguage(question,previous='en'){
 const prior=['en','hi','hinglish'].includes(previous)?previous:'en',q=String(question||'');
 if(/\b(?:don't|do not|stop)\s+(?:replying|responding|speaking|using|reply|respond|speak|use)(?:\s+in)?\s+Hindi\b/i.test(q))return'en';
 if(/^(?:why|what|how|is|does|did)\b/i.test(q)&&! /\bplease\s+(?:reply|respond|answer|use|switch)\b/i.test(q))return prior;
 if(/^can you speak (?:Hindi|English|Hinglish)[?!. ]*$/i.test(q.trim()))return prior;
 const short=/^(?:please\s+)?(?:in\s+)?(English|Hindi|Hinglish)(?:\s+(?:please|mein|me))?[!. ]*$/i.exec(q.trim());
 const roman=/\b(English|Hindi|Hinglish)\s+(?:mein|me)\s+(?:batao|samjhao|bolo|jawab|answer|reply|likho)\b/i.exec(q);
 if(short||roman){const v=(short||roman)[1].toLowerCase();return v==='english'?'en':v==='hindi'?'hi':'hinglish';}
 const command=/(?:\b(?:reply|respond|answer|speak|explain|continue|write|switch|use|translate)\b.{0,100}?\b(?:in|to)\s+(English|Hindi|Hinglish)\b)|(?:\b(?:use|speak)\s+(English|Hindi|Hinglish)\b)/i.exec(q);
 if(command){const language=(command[1]||command[2]).toLowerCase();return language==='english'?'en':language==='hindi'?'hi':'hinglish';}
 if(/(?:हिंदी|हिन्दी) में.{0,30}(?:जवाब|उत्तर|समझा|बताओ|बताइए|बोल)/u.test(q))return'hi';
 if(/(?:अंग्रेजी|अंग्रेज़ी|इंग्लिश) में.{0,30}(?:जवाब|उत्तर|समझा|बताओ|बताइए|बोल)/u.test(q))return'en';
 return prior;
}
function languageInstruction(language){return language==='hi'?'Reply in Hindi. Keep saved names, references, dates and amounts unchanged.':language==='hinglish'?'Reply in Hinglish as explicitly requested. Keep saved names, references, dates and amounts unchanged.':'Reply in English, even if the owner uses Hindi/Hinglish or the document is in another language. Change the reply language only on an explicit owner request. Keep proper names/source quotations unchanged.';}
function wrongLanguage(text,language,names=[]){
 let body=String(text||'');for(const name of names.filter(v=>typeof v==='string'&&v.length>1))body=body.split(name).join('');
 body=body.replace(/"[^"\n]{1,240}"|“[^”\n]{1,240}”|`[^`\n]{1,240}`/g,'');
 const hindi=/\p{Script=Devanagari}/u.test(body);
 const romanHindi=new Set((body.match(/\b(?:haan|nahi|nahin|aap|aapka|aapke|aapki|hai|hain|hota|hoti|kya|kaise|samjhao)\b/gi)||[]).map(v=>v.toLowerCase())).size>=2;
 return language==='en'?hindi||romanHindi:language==='hi'?!hindi&&/[A-Za-z]{3}/.test(body):false;
}
function pendingReply(q,input){
 if(!input.fileContext||readQuestion(q)||q.length>180||/\b(?:new|another|different|separate|unrelated)\b/i.test(q))return false;
 if(actions.test(q))return false;
 if(/^(?:hi|hello|thanks|thank you|okay|ok|great|goodbye)[.! ]*$/i.test(q.trim()))return false;
 const pending=input.fileContext.document_state?input.fileContext.document_state.missing?.length:input.task||input.fileContext.proposed_action;
 return !!pending&&!/[?]$/.test(q.trim());
}
module.exports={readQuestion,replyLanguage,languageInstruction,wrongLanguage,pendingReply};
