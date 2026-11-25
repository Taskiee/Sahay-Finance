// Format-only diagnostics. Never return argument values or unknown property names.
function schemaErrors(value,schema){
 const errors=[];let nodes=0;
 const actual=v=>v===null?'null':Array.isArray(v)?'array':typeof v;
 const add=(path,rule,expected,received)=>{if(errors.length<12)errors.push({path,rule,expected,received});};
 function walk(v,s,p,depth){
  if(++nodes>6000||depth>20){add(p,'complexity','bounded structure','oversized structure');return;}
  if(!s||errors.length>=12)return;
  const types=[].concat(s.type||[]),kind=actual(v);
  if(types.length&&!types.includes(kind)&&!(types.includes('integer')&&Number.isInteger(v))){add(p,'type',types.join(' or '),kind);return;}
  if(s.enum&&!s.enum.some(x=>x===v))add(p,'enum','allowed schema value',kind);
  if(kind==='object'){
   for(const key of s.required||[])if(!Object.hasOwn(v,key))add(p+'.'+key,'required','present','missing');
   for(const [key,child] of Object.entries(v)){
    if(Object.hasOwn(s.properties||{},key))walk(child,s.properties[key],p+'.'+key,depth+1);
    else if(s.additionalProperties===false)add(p+'.[unknown]','additionalProperties','declared field','unexpected field');
   }
  }
  if(kind==='array'){
   if(s.maxItems!==undefined&&v.length>s.maxItems)add(p,'maxItems','at most '+s.maxItems+' entries','too many entries');
   if(s.minItems!==undefined&&v.length<s.minItems)add(p,'minItems','at least '+s.minItems+' entries','too few entries');
   for(let i=0;i<Math.min(v.length,200);i++)walk(v[i],s.items,p+'['+i+']',depth+1);
  }
  if(kind==='string'&&s.maxLength!==undefined&&[...v].length>s.maxLength)add(p,'maxLength','at most '+s.maxLength+' characters','too long');
  if(kind==='number'){
   if(!Number.isFinite(v))add(p,'number','finite number','non-finite');
   if(s.minimum!==undefined&&v<s.minimum)add(p,'minimum','at least '+s.minimum,'below minimum');
   if(s.maximum!==undefined&&v>s.maximum)add(p,'maximum','at most '+s.maximum,'above maximum');
  }
 }
 walk(value,schema,'arguments',0);return errors;
}
function failedCall(failed){
 try{
  if(typeof failed==='string'){
   if(Buffer.byteLength(failed)>48000)return null;
   const wrapped=/^\s*<function=([a-z_]{1,60})>\s*([\s\S]*?)\s*<\/function>\s*$/i.exec(failed);
   if(wrapped)return {name:wrapped[1],args:JSON.parse(wrapped[2])};
   failed=JSON.parse(failed);
  }
  const list=Array.isArray(failed)?failed:failed?.tool_calls||failed?.message?.tool_calls||[failed];
  if(list.length!==1)return null;
  const call=list[0]?.function||list[0];
  if(typeof call?.name!=='string')return null;
  const args=call.arguments??call.parameters;
  return {name:call.name,args:typeof args==='string'?JSON.parse(args):args};
 }catch{return null;}
}
function diagnoseCall(call,tools){
 if(!call)return [];
 const tool=(tools||[]).find(t=>t.function?.name===call.name);
 if(!tool)return [{path:'tool','rule':'name',expected:'a supplied tool','received':'unregistered tool'}];
 return schemaErrors(call.args,tool.function.parameters);
}
module.exports={schemaErrors,failedCall,diagnoseCall};
