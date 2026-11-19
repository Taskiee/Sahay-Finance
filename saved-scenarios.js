function savedComparisonUI(snapshot,model,mode,key){
 if(!snapshot.named_comparisons)return {controls:'',details:'',panel:'',wire(){}};
 const route='scenario-analysis',entity=liveWorkspace,hash=location.hash,current=()=>liveWorkspace?.id===entity.id&&location.hash===hash;
 const scenarios=snapshot.scenarios,changes=snapshot.scenario_changes,events=model.events.filter(e=>!e.scenario&&e.origin),selection=snapshot.comparison_selection||{mode:'legacy'};
 const selected=selection.mode==='saved'?selection.id:selection.mode,readonly=entity.role==='Accountant';
 const lookup=c=>events.find(e=>scenarioOriginKey(e.origin)===scenarioOriginKey(c.origin));
 const issue=c=>{const e=lookup(c);return !e?'Source unavailable':c.stale||e.date!==c.original_date||e.cents!==c.original_amount?'Source changed':c.revised_date<model.asOf?'Revised date passed':'';};
 const status=c=>issue(c)|| (c.revised_date>model.end?'Deferred beyond forecast period':'Included in forecast');
 const name=model.comparison.mode==='saved'?model.comparison.scenario?.name||'Saved comparison':model.comparison.mode==='base'?'Base only':'Additional assumptions';
 let controls='<div class="panel"><div class="filters"><label>Saved comparison<select id="saved-comparison"><option value="base">Base only</option><option value="legacy">Additional assumptions</option>'+scenarios.map(s=>'<option value="'+s.id+'" '+(s.id===selected?'selected':'')+'>'+escape(s.name)+'</option>').join('')+'</select></label>'+buttonLink(route+'/comparison/list','Manage comparisons')+'<button data-select-comparison="base">Reset to base</button></div><p>'+escape(name)+' closing · <strong>'+(model.comparison.valid?booksMoney(model.scenario.closing):'Review required')+'</strong> · Change in closing · <strong>'+(model.comparison.valid?booksMoney(model.scenario.closing-model.base.closing):'—')+'</strong> · First shortfall · '+(model.comparison.valid?(model.scenario.shortfall?forecastDate(model.scenario.shortfall.date):'None in period'):'—')+'</p><details><summary>How comparisons work</summary><p>Saved comparisons replace selected dates or amounts in the base plan. Additional assumptions use existing scenario commitments. Actual records remain unchanged.</p></details><p id="comparison-error" class="error" role="alert"></p></div>';
 let details='';
 if(!model.comparison.valid)controls+='<div class="panel forecast-alert">Source data changed or a revised date has passed. The base plan is shown until this comparison is reviewed. '+buttonLink(route+'/comparison/'+selection.id,'Review comparison')+'</div>';
 if(model.comparison.scenario){const rows=changes.filter(c=>c.scenario_id===model.comparison.scenario.id);details+='<div class="panel">'+dashboardTable(['Source','Base date','Base amount','Revised date','Revised amount','Status'],rows.map(c=>[escape(lookup(c)?.label||c.label),forecastDate(c.original_date),booksMoney(c.original_amount),forecastDate(c.revised_date),booksMoney(c.revised_amount),status(c)]))+'</div>';}
 let panel='',formSpec=null,record=null;
 const input=(label,name,value,type='text',rules='')=>'<label>'+label+'<input name="'+name+'" value="'+escape(value??'')+'" type="'+type+'" '+rules+'></label>';
 const form=(body,label)=>'<form id="saved-comparison-form">'+body+'<p class="error" role="alert"></p><button class="save">'+label+'</button></form>';
 if(mode==='comparison'){
  record=scenarios.find(s=>s.id===key);
  if(record){const own=changes.filter(c=>c.scenario_id===record.id),invalid=own.some(issue);
   panel=dashboardPanel('Comparison · '+escape(record.name),route,form(input('Name','name',record.name,'text','required maxlength="120"'),'Rename comparison')+'<p>'+buttonLink(route+'/adjust/'+record.id+':new','Add a change')+'</p>'+own.map(c=>'<div class="panel"><strong>'+escape(lookup(c)?.label||c.label)+'</strong><p>'+forecastDate(c.original_date)+' · '+booksMoney(c.original_amount)+' → '+forecastDate(c.revised_date)+' · '+booksMoney(c.revised_amount)+'</p><p>'+status(c)+'</p><p class="chat-message">'+escape(c.note)+'</p>'+buttonLink(route+'/adjust/'+record.id+':'+c.id,'Review / edit')+' <button data-remove-comparison-change="'+c.id+'" '+(readonly?'disabled':'')+'>Remove change</button></div>').join('')+'<button class="primary" data-select-comparison="'+record.id+'" '+(invalid?'disabled':'')+'>Apply comparison</button><p class="error" id="saved-comparison-action-error" role="alert"></p><p>Applying a comparison selects it for your view. Other users keep their own selection.</p>');
   formSpec={action:'rename',read:fields=>({scenario_id:record.id,version:record.version,name:fields.name}),done:()=>show('comparison',record.id)};
  }else{
   panel=dashboardPanel('Manage comparisons',route,form(input('Comparison name','name','','text','required maxlength="120"'),'Create comparison')+'<h3>Saved comparisons</h3>'+scenarios.map(s=>'<p>'+buttonLink(route+'/comparison/'+s.id,s.name)+'</p>').join(''));
   formSpec={action:'create',read:fields=>fields,done:id=>show('comparison',id)};
  }
 }else if(mode==='adjust'){
  const [scenarioId,changeId]=String(key||'').split(':');record=scenarios.find(s=>s.id===scenarioId);const change=changes.find(c=>c.id===changeId&&c.scenario_id===scenarioId);
  if(record){const initial=change&&lookup(change);
   panel=dashboardPanel('Change a planned receipt / payment',route,form('<p>'+escape(record.name)+'. This is a hypothetical change.</p><label>Source<select name="source" required><option value="">Choose a source</option>'+events.map((e,i)=>'<option value="'+i+'" '+(e===initial?'selected':'')+'>'+escape(e.label+' · '+e.date+' · '+booksMoney(e.cents))+'</option>').join('')+'</select></label><p id="comparison-current-source"></p>'+input('Revised date','date',change?.revised_date||'','date','required min="'+model.asOf+'"')+input('Revised amount (INR)','amount',change?Math.abs(change.revised_amount)/100:'','number','required min="0" max="10000000000" step="0.01"')+input('Note','note',change?.note,'text','maxlength="300"')+'<p>Sources beyond this forecast period remain future commitments. A zero amount is a hypothetical omission, not cancellation of the actual entry.</p>','Save reviewed change'));
   formSpec={action:'change',change,initial,read:fields=>{const e=fields.source!==''&&events[Number(fields.source)],amount=Math.round(Number(fields.amount)*100);if(!e)throw new Error('Choose a current source.');if(!Number.isSafeInteger(amount)||amount<0||amount>1000000000000||fields.date<model.asOf)throw new Error('Choose a nonnegative amount and a current or future date.');return {scenario_id:record.id,version:record.version,...(change?{id:change.id}:{}),origin:e.origin,label:e.label.slice(0,160),original_date:e.date,original_amount:e.cents,date:fields.date,amount,note:fields.note};},done:()=>show('comparison',record.id)};
  }
 }
 function show(mode,key){const target=route+(mode?'/'+mode+'/'+key:'');if(location.hash==='#'+target)renderLiveDashboard(route,mode,key);else location.hash=target;}
 async function rpc(action,data,request){const {data:id,error}=await liveAuth.client.rpc('sahay_scenarios',{p_entity:entity.id,p_request:request||crypto.randomUUID(),p_action:action,p_data:data});if(error)throw error;return id;}
 function wire(){
  workspace.querySelector('#saved-comparison').value=selected;
  async function select(value,button){if(button?.disabled)return;if(button)button.disabled=true;
   try{await rpc('select',['base','legacy'].includes(value)?{mode:value}:{mode:'saved',id:value});if(current())show();}
   catch(error){if(current()){workspace.querySelector('#comparison-error').textContent=error.message||'Could not apply comparison.';workspace.querySelector('#saved-comparison').value=selected;const other=workspace.querySelector('#saved-comparison-action-error');if(other)other.textContent=error.message||'Could not apply comparison.';}}
   finally{if(button)button.disabled=false;}
  }
  workspace.querySelector('#saved-comparison').onchange=event=>select(event.target.value);
  for(const button of workspace.querySelectorAll('[data-select-comparison]'))button.onclick=()=>select(button.dataset.selectComparison,button);
  for(const button of workspace.querySelectorAll('[data-remove-comparison-change]'))button.onclick=async()=>{if(button.disabled)return;button.disabled=true;try{await rpc('remove_change',{scenario_id:record.id,version:record.version,id:button.dataset.removeComparisonChange});if(current())show('comparison',record.id);}catch(error){if(current())workspace.querySelector('#saved-comparison-action-error').textContent=error.message||'Could not remove change.';}finally{button.disabled=readonly;}};
  const element=workspace.querySelector('#saved-comparison-form');if(!element||!formSpec)return;
  const storageKey='sahay-comparison/'+entity.id+'/'+mode+'/'+(key||'new');let pending;try{pending=JSON.parse(sessionStorage.getItem(storageKey));}catch{}
  if(pending?.fields)for(const [name,value]of Object.entries(pending.fields))if(element.elements[name])element.elements[name].value=value;
  if(mode==='adjust'){
   const describe=()=>{const e=events[Number(element.elements.source.value)];workspace.querySelector('#comparison-current-source').textContent=element.elements.source.value!==''&&e?'Current source: '+e.date+' · '+booksMoney(e.cents):'Choose a current source. Missing or settled sources require replacement or removal.';};
   element.elements.source.onchange=()=>{const e=events[Number(element.elements.source.value)];if(element.elements.source.value!==''&&e){element.elements.date.value=e.date<model.asOf?model.asOf:e.date;element.elements.amount.value=Math.abs(e.cents)/100;}describe();};describe();
  }
  element.onsubmit=async event=>{event.preventDefault();const button=element.querySelector('button.save');if(button.disabled)return;const fields=Object.fromEntries(new FormData(element)),errorBox=element.querySelector('[role=alert]');let data;
   try{data=formSpec.read(fields);}catch(error){errorBox.textContent=error.message;return;}const signature=JSON.stringify(data);if(pending?.signature!==signature)pending={id:crypto.randomUUID(),signature,fields};try{sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}
   const controls=[...element.querySelectorAll('input,select,button')];controls.forEach(c=>c.disabled=true);errorBox.textContent='Saving comparison…';
   try{const id=await rpc(formSpec.action,data,pending.id);try{sessionStorage.removeItem(storageKey);}catch{}if(current())formSpec.done(id);}catch(error){if(current())errorBox.textContent=error.message||'Could not save comparison.';}finally{controls.forEach(c=>c.disabled=readonly);}
  };
 }
 return {controls,details,panel,wire};
}
