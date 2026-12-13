const sahayQuestions = {
  home: ["What needs my attention this week?"],
  "scenario-analysis": ["Why am I projected to run short?", "What is my projected closing cash?"],
  "collections-payments": ["Which customers should I follow up with first?", "Which bills are due this week?"],
  "stock-reordering": ["What happens to my cash if I reorder Cooking Oil 1 L?"],
  profitability: ["Which product contributes the most gross profit?"],
};
const sahayChat = { mode:"unified", useDocuments:true, route: "home", business: "sample", aiSales: false, assistantTask: null, resumeTask:null, bookkeepingOrigin:null, tradeState:null, attachmentContext: null, financeContext: null, conversationContext: null, activeDraft: null, turns: [], documents: [], opener: null, draft: "", files: [], error: "", pending: false, controller: null, listening: false };
let sahayRecognition;
const sahayPanel = document.querySelector("#sahay-chat");
const sahayButton = document.querySelector("#ask-sahay");

// Histories stay in this open browser session. Each chat owns its files and
// bookkeeping context; resizing only changes layout, never transaction state.
const sahayHistory={expanded:false,active:null,items:[]};
const sahaySessionFields=['mode','useDocuments','aiSales','assistantTask','resumeTask','bookkeepingOrigin','tradeState','attachmentContext','financeContext','conversationContext','activeDraft','turns','documents','draft','files','error'];
function sahayChatBusy(){return sahayChat.pending||sahayChat.listening||sahayChat.turns.some(turn=>turn.saleBusy||turn.categoryBusy);}
function saveSahayConversation(){
 const hasContent=sahayChat.turns.length||sahayChat.draft.trim()||sahayChat.files.length;
 let item=sahayHistory.items.find(row=>row.id===sahayHistory.active);
 if(!item&&!hasContent)return;
 if(!item){item={id:crypto.randomUUID(),createdAt:new Date().toISOString(),state:{}};sahayHistory.items.push(item);sahayHistory.active=item.id;}
 item.title=(sahayChat.turns[0]?.question||sahayChat.turns[0]?.files?.[0]||sahayChat.draft.trim()||sahayChat.files[0]?.name||'New chat').replace(/\s+/g,' ').slice(0,180);
 item.state=Object.fromEntries(sahaySessionFields.map(key=>[key,sahayChat[key]]));
}
function resetSahayConversation(){Object.assign(sahayChat,{mode:'unified',useDocuments:true,aiSales:false,assistantTask:null,resumeTask:null,bookkeepingOrigin:null,tradeState:null,attachmentContext:null,financeContext:null,conversationContext:null,activeDraft:null,turns:[],documents:[],draft:'',files:[],error:''});}
function newSahayConversation(){
 if(sahayChatBusy())return;
 saveSahayConversation();sahayHistory.active=null;resetSahayConversation();renderSahayChat();focusSahayDraft();
}
function selectSahayConversation(id){
 if(sahayChatBusy()||id===sahayHistory.active)return;
 const item=sahayHistory.items.find(row=>row.id===id);if(!item)return;
 saveSahayConversation();sahayHistory.active=id;Object.assign(sahayChat,item.state);renderSahayChat();focusSahayDraft();
}
function renderSahayHistory(){
 const node=document.querySelector('#sahay-history');
 const expanded=sahayHistory.expanded&&!sahayPanel.hidden;
 document.querySelector('.app-content').classList.toggle('sahay-expanded',expanded);
 node.hidden=!expanded;if(!expanded)return;
 const groups=new Map(),day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}),label=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'long',year:'numeric'});
 const sorted=[...sahayHistory.items].reverse().sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
 for(const item of sorted){const date=day.format(new Date(item.createdAt));if(!groups.has(date))groups.set(date,[]);groups.get(date).push(item);}
 node.innerHTML='<div class="chat-history-brand"><span class="chat-brand-mark" aria-hidden="true">✦</span><h2>Ask Sahay</h2></div><button type="button" id="new-sahay-chat" '+(sahayChatBusy()?'disabled':'')+'><span aria-hidden="true">＋</span> New chat</button><div class="chat-history-list">'+([...groups.values()].map(items=>'<section class="chat-history-group"><h3>'+escape(label.format(new Date(items[0].createdAt)))+'</h3>'+items.map(item=>'<button type="button" data-sahay-history="'+item.id+'" '+(item.id===sahayHistory.active?'aria-current="true" ':'')+(sahayChatBusy()?'disabled ':'')+'title="'+escape(item.title)+'">'+escape(item.title)+'</button>').join('')+'</section>').join('')||'<p class="chat-history-empty">Your conversations appear here.</p>')+'</div>';
 node.querySelector('#new-sahay-chat').addEventListener('click',newSahayConversation);
 for(const button of node.querySelectorAll('[data-sahay-history]'))button.addEventListener('click',()=>selectSahayConversation(button.dataset.sahayHistory));
}
function toggleSahayExpanded(){
 const log=sahayPanel.querySelector('.chat-log'),scroll=log?.scrollTop;
 sahayHistory.expanded=!sahayHistory.expanded;renderSahayChat();
 const restored=sahayPanel.querySelector('.chat-log');if(restored&&scroll!==undefined)restored.scrollTop=scroll;
 sahayPanel.querySelector('#expand-sahay').focus();
}

function sahayAnswer(question) {
  if (typeof liveWorkspace !== "undefined" && liveWorkspace) {
    if (!liveBooks) return { text: "Open Home to load this business’s posted balances.", links: [] };
    const query = question.toLowerCase();
    const snapshot = liveBooks.payment_dates ? liveBooks : null;
    const model = snapshot ? liveDashboardModel(snapshot, businessDate(), liveDashboardView.horizon) : null;
    if (/attention|weekly (?:business )?review|business review|week.*overview/.test(query)) return model ? weeklySahayReview(model) : {text:'Open a dashboard to load this business’s payment dates and planning inputs.',links:[{label:'Open Collections & Payments',route:'collections-payments'}]};
    if (/short|forecast|scenario|comparison|projected/.test(query)) {
      if (!model) return { text: "Open Scenario Analysis to load payment dates and planning assumptions.", links: [{label:"Open Scenario Analysis",route:"scenario-analysis"}] };
      if(/scenario|comparison/.test(query)&&!model.comparison.valid)return {text:'The saved comparison needs review because a source changed or a revised date has passed. The base plan remains available.',links:[{label:'Review saved comparison',route:'scenario-analysis/comparison/'+model.comparison.scenario?.id}]};
      const plan = /scenario|comparison/.test(query) ? model.scenario : model.base;
      const drivers = plan.shortfall ? plan.events.filter(event => event.date === plan.shortfall.date).map(event => event.label + " (" + booksMoney(event.cents) + ")").join(", ") : "";
      return { text: (plan.shortfall ? "The projected balance first falls to " + booksMoney(plan.shortfall.balance) + " on " + forecastDate(plan.shortfall.date) + ". That day includes " + drivers + ". "
        : "There is no projected shortfall in the dated plan. ") + "The closing balance is " + booksMoney(plan.closing) + ". " +
        (model.missing.length || model.overdue.length ? "Some open documents need updated payment dates. " : "") + "These results depend on entered dates and owner assumptions.",
        links: [{label:"Review cash plan and source entries",route:"scenario-analysis"},{label:"Review collection and payment dates",route:"collections-payments"}] };
    }
    if (/reorder|stock/.test(query)) return { text: model ? model.products.filter(item=>item.units<item.minimum).length + " items are below their saved minimum stock. Review quantities and unit costs before adding a purchase scenario." : "Open Stock & Reordering to review stock thresholds and costs.", links:[{label:"Review reorders",route:"stock-reordering"}] };
    if (/bill|supplier/.test(query) && /week|overdue|due\b/.test(query)) {
      if(!model)return {text:'Open Collections & Payments to load supplier due dates.',links:[{label:'Review payments',route:'collections-payments'}]};
      const due=model.documents.filter(row=>row.kind==='purchase').map(row=>({...row,open:row.parts.filter(p=>p.due&&p.due<=addBusinessDays(model.asOf,7)).reduce((sum,p)=>sum+p.open,0)})).filter(row=>row.open>0);
      return {text:due.length?'Supplier bills overdue or due within seven days: '+due.map(row=>row.party+' - '+row.id.slice(0,8)+' ('+booksMoney(row.open)+')').join(', ')+'.':'No supplier bills with a known due date are overdue or due within seven days.',links:[{label:'Review collections and payments',route:'collections-payments'}]};
    }
    if (/collect|overdue|follow up|attention/.test(query)) {
      const overdue = model?.documents.filter(row=>row.kind==='sale').map(row=>({...row,
        open:row.parts.filter(part=>part.due&&part.due<model.asOf).reduce((sum,part)=>sum+part.open,0)})).filter(row=>row.open>0) || [];
      return {text:model ? (overdue.length ? "Overdue customer documents: "+overdue.map(row=>row.party+" - "+row.id.slice(0,8)+" ("+booksMoney(row.open)+")").join(", ")+". " : "No customer invoices with a known due date are overdue. ") +
        model.missing.length+" open documents have no payment date." : "Open Collections & Payments to load due dates and outstanding documents.",
        links:[{label:"Review collections",route:"collections-payments"}]};
    }
    const balances = liveBooks.balances;
    if (/profit|margin/.test(question.toLowerCase())) return {
      text: model && /product|item/.test(query) ? (() => {
        const item = [...model.products].sort((a,b)=>(b.sales-b.cost)-(a.sales-a.cost))[0];
        return item ? item.name + " has " + booksMoney(item.sales-item.cost) + " gross profit this calendar month, from " + booksMoney(item.sales) + " net sales and " + booksMoney(item.cost) + " posted cost." : "There are no posted products to compare.";
      })() : "Net profit on all posted records is " + booksMoney(-Number(balances.sales || 0) - Number(balances.cogs || 0) - Number(balances.expense || 0)) + ".",
      links: [{ label: "Open Profitability", route: "profitability" }, { label: "Open Profit & Loss", route: "reports/Profit%20And%20Loss" }],
    };
    if (/cash|owe|dues|balance/.test(question.toLowerCase())) return {
      text: `Posted cash is ${booksMoney(balances.cash)}, bank is ${booksMoney(balances.bank)}, customer dues are ${booksMoney(balances.receivable)}, and supplier dues are ${booksMoney(-Number(balances.payable || 0))}.`,
      links: [{ label: "Open Home", route: "home" }],
    };
    return { text: "I can explain posted cash, dues, and net profit for this business. I can also explain dated cash forecasts, collections, supplier payments and product gross profit.", links: [] };
  }
  const query = question.toLowerCase();
  const link = (label, route) => ({ label, route });
  if (/reorder|stock purchase/.test(query) && !/shortfall|short\b/.test(query)) {
    const item = reorderItems[0];
    const cost = item.reorder * item.cents;
    const events = [...forecastEvents, ...confirmedForecastReceipts.values()];
    const proposed = calculateForecast([...events, { date: "2026-11-20", cents: -cost }]);
    return {
      text: `Buying ${item.reorder} units of ${item.name} costs ${forecastMoney(cost)}. Adding that payment on 20 November to the base plan changes the projected closing balance from ${forecastMoney(calculateForecast(events).closing)} to ${forecastMoney(proposed.closing)}.`,
      links: [link("Review reorder", "stock-reordering/review/" + item.id)],
    };
  }
  if (/shortfall|short\b|closing cash|forecast|projected cash/.test(query)) {
    const events = [...forecastEvents, ...confirmedForecastReceipts.values()];
    const purchase = forecastView.panel === "compare" ? forecastView.preview : forecastView.applied;
    const activeEvents = purchase ? scenarioEvents(events, purchase) : events;
    const result = calculateForecast(activeEvents);
    const plan = purchase ? "The comparison scenario" : "The base forecast";
    const details = result.shortfall
      ? activeEvents.filter(event => event.date === result.shortfall.date)
        .map(event => event.name + " (" + forecastMoney(event.cents) + ")").join(", ")
      : "";
    return {
      text: result.shortfall
        ? `${plan} first falls below zero on ${forecastDate(result.shortfall.date)}, at ${forecastMoney(result.shortfall.balance)}. Activity that day includes ${details}. The projected closing balance is ${forecastMoney(result.closing)}.`
        : `${plan} has no projected shortfall and closes at ${forecastMoney(result.closing)} on 30 November.`,
      links: [link("See forecast receipts and payments", "scenario-analysis")],
    };
  }
  if (/profit|margin/.test(query)) {
    const item = profitItems.filter(row => row.cost !== null).sort((left, right) => (right.sales - right.cost) - (left.sales - left.cost))[0];
    return {
      text: `${item.name} leads the sample products with verified costs. Its ${forecastMoney(item.sales)} net sales less ${forecastMoney(item.cost)} in cost of goods sold gives ${forecastMoney(item.sales - item.cost)} gross profit.`,
      links: [link("View product profit detail", "profitability/detail/" + item.id)],
    };
  }
  if (/collect|customer|follow up|owe|due|bill|pay|attention/.test(query)) {
    const payable = /\bbills?\b|\bpay\b|suppliers?/.test(query);
    const homeOverview = /attention/.test(query);
    const rows = payable ? payments : collections;
    const overdue = rows.filter(row => collectionStatus(row) === "Overdue");
    const upcoming = rows.filter(row => collectionStatus(row) === "Due in 7 days");
    const total = list => forecastMoney(list.reduce((sum, row) => sum + row.cents, 0));
    const description = row => row.party + " (" + forecastMoney(row.cents) + ")";
    const summary = homeOverview
      ? `${total(overdue)} is overdue to collect and ${total(payments.filter(row => collectionStatus(row) === "Overdue"))} is overdue to pay. Start with ${overdue.map(description).join(", ")}.`
      : `${overdue.map(description).join(", ")} is overdue. ${total(upcoming)} is due ${payable ? "to pay" : "to collect"} in the next seven days.`;
    return {
      text: summary,
      links: [{ label: "Open " + (payable ? "To Pay" : "To Collect"), route: "collections-payments", tab: payable ? "pay" : "collect" }],
    };
  }
  return { text: "I can explain the sample forecast, customer collections, supplier bills, reorders, and product gross profit. Try one of the suggested questions.", links: [] };
}

function sahayFinanceActions(answer){
  if(answer.topic!=='finance'||!answer.facts?.available||!answer.context?.period)return '';
  const p=answer.context.period,c=answer.context.comparison;
  const range=' from '+p.from+' to '+p.to+(c?' compared with '+c.from+' to '+c.to:'');
  return '<div class="chat-suggestions"><div aria-label="Financial follow-up questions">'+[['Expense breakdown','Show expense breakdown'],['Product profit','Show product profit'],['Cash movements','Explain cash movements']].map(([label,prompt])=>'<button type="button" data-sahay-question="'+escape(prompt+range)+'">'+escape(label)+'</button>').join('')+'</div></div>';
}

function renderSahayChat() {
  saveSahayConversation();renderSahayHistory();
  if (sahayPanel.hidden) return;
  const live = typeof liveWorkspace !== "undefined" && liveWorkspace;
  const questions=live?["What needs my attention this week?","Book a sale","Record an expense from a document"]:sahayQuestions[sahayChat.route]??sahayQuestions.home;
  const suggestions=`<details class="chat-suggestions"><summary>Suggested questions</summary><div aria-label="Suggested questions">${questions.map(question=>`<button type="button" data-sahay-question="${escape(question)}">${escape(question)}</button>`).join("")}</div></details>`;
  sahayPanel.innerHTML = `<div class="chat-heading">${sahayHistory.expanded?suggestions:'<div class="chat-heading-title"><span class="chat-brand-mark" aria-hidden="true">✦</span><h2>Ask Sahay</h2></div>'}<div class="chat-window-controls"><button type="button" id="expand-sahay" aria-label="${sahayHistory.expanded?'Restore default view':'Enlarge Ask Sahay'}" aria-expanded="${sahayHistory.expanded}" title="${sahayHistory.expanded?'Restore default view':'Enlarge'}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${sahayHistory.expanded?'<path d="M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6"/>':'<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6M3 3l6 6m12-6-6 6M3 21l6-6m12 6-6-6"/>'}</svg></button><button id="close-sahay" aria-label="Close Ask Sahay">×</button></div></div>
    ${sahayHistory.expanded?"":suggestions}
    ${sahayAIModeHTML()}
    <div class="chat-log-heading"><button type="button" id="clear-sahay" ${sahayChat.pending || sahayChat.turns.some(turn=>turn.saleBusy) ? "disabled" : ""}>Clear conversation</button></div>
    <div class="chat-log" role="log" aria-label="Conversation">${sahayChat.turns.map((turn, index) =>
      `<article class="chat-turn"><div class="chat-question"><span class="chat-speaker">You</span><p class="chat-message">${escape(turn.question || "Attachments")}</p>${turn.files.map(name => `<span class="chat-source-file">${escape(name)}</span>`).join("")}</div>
      <div class="chat-reply"><span class="chat-speaker">Sahay</span><p class="chat-message">${escape(turn.answer.text)}</p>
      ${sahaySaleCard(turn,index)}
      ${typeof sahayFileReadHTML==='function'?sahayFileReadHTML(turn):''}
      ${sahayFinanceActions(turn.answer)}
      ${turn.answer.followups?.length?'<div class="chat-suggestions"><div>'+turn.answer.followups.map(q=>'<button type="button" data-sahay-question="'+escape(q)+'">'+escape(q)+'</button>').join('')+'</div></div>':''}
      ${turn.answer.table?dashboardTable(turn.answer.table.columns.map(escape),turn.answer.table.rows.map(row=>row.map(cell=>escape(String(cell))))):""}
      ${turn.answer.links.map((link, linkIndex) => `<p class="chat-source-link"><a href="#${escape(link.route)}" data-sahay-turn="${index}" data-sahay-link="${linkIndex}">${escape(link.label)}</a></p>`).join("")}</div></article>`).join("")}</div>
    ${sahayChat.documents.length ? `<div class="chat-files" aria-label="Read documents">${sahayChat.documents.map((d,i)=>`<span class="chat-file">${escape(d.name)} · Read${d.partial?' partially':''} <button type="button" data-remove-document="${i}" aria-label="Remove read document ${escape(d.name)}" ${sahayChat.pending?'disabled':''}>×</button></span>`).join('')}</div>`:''}
    ${sahayChat.documents.length&&sahayChat.mode==='bookkeeping'?`<label class="chat-intro"><input type="checkbox" id="sahay-use-documents" ${sahayChat.useDocuments?'checked':''} ${sahayChat.pending?'disabled':''}> Use the read document for this entry</label>`:''}
    ${sahayChat.attachmentContext && sahayChat.mode!=='ask' ? `<p class="chat-intro">Continuing the draft from ${escape(sahayChat.attachmentContext.name)}. Say “cancel” to leave this file draft.</p>` : ""}
    ${sahayChat.resumeTask&&sahayChat.mode!=='ask'?'<button type="button" id="resume-sahay-task" '+(sahayChat.pending?'disabled':'')+'>Continue pending '+escape(sahayChat.resumeTask.action)+'</button>':''}
    <form id="sahay-chat-form">
      <textarea name="question" aria-label="Ask a question" placeholder="Ask a question, describe a transaction, or attach a document. Review before posting." rows="3" ${sahayChat.pending ? "readonly" : ""}></textarea>
      ${sahayChat.files.length ? `<div class="chat-files">${sahayChat.files.map((file, index) => `<span class="chat-file">${escape(file.name)} <button type="button" data-remove-file="${index}" aria-label="Remove ${escape(file.name)}" ${sahayChat.pending ? "disabled" : ""}>×</button></span>`).join("")}</div>
      <small>Reads PDF, .docx, .xlsx, PNG and JPG locally after sending. OCR supports printed English; verify recognised amounts. Scanned PDFs: up to 3 OCR pages. .doc/.xls need conversion. Maximum 5 files, 5 MB each, 15 MB total. Ask Sahay can explain the extracted text or prepare a supported transaction for your review. Extracted text is sent to Groq after sending; raw files stay here. Selected does not mean read.</small>` : ""}
      <div class="chat-actions">
        <input type="file" id="sahay-files" accept=".pdf,.png,.jpg,.jpeg,.xls,.xlsx,.doc,.docx" multiple hidden>
        <button type="button" id="attach-sahay" aria-label="Attach files" ${sahayChat.pending ? "disabled" : ""}>+</button>
        <span role="status">${sahayChat.pending ? (sahayChat.files.length ? "Reading files…" : sahayAI.status?.conversation ? "Thinking and checking records…" : "Sending…") : sahayChat.listening ? "Listening…" : ""}</span>
        <button type="button" id="dictate-sahay" aria-label="${sahayChat.listening ? "Stop dictation" : "Start dictation"}" aria-pressed="${sahayChat.listening}" ${sahayChat.pending ? "disabled" : ""}>
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></svg>
        </button>
        <button type="button" class="primary" id="send-sahay" aria-label="Send message">↑</button>
      </div>
      ${sahayChat.pending && sahayChat.files.length ? '<button type="button" id="cancel-sahay-reading">Cancel reading</button>' : ""}
      <p class="chat-error" role="alert">${escape(sahayChat.error)}</p>
    </form>`;
  sahayPanel.querySelector('#sahay-use-documents')?.addEventListener('change',event=>{sahayChat.useDocuments=event.target.checked;});
  for(const button of sahayPanel.querySelectorAll('[data-remove-document]'))button.addEventListener('click',()=>{if(sahayChat.pending)return;const [removed]=sahayChat.documents.splice(Number(button.dataset.removeDocument),1);markReplacedSahaySources();if(removed?.sha256===sahayChat.attachmentContext?.sha256)sahayChat.attachmentContext=null;renderSahayChat();});
  sahayPanel.querySelector('#resume-sahay-task')?.addEventListener('click',()=>{sahayChat.assistantTask=sahayChat.resumeTask;addSahayDraft('Continue my pending '+sahayChat.resumeTask.action+'.');});
  sahayPanel.querySelector("#cancel-sahay-reading")?.addEventListener("click",()=>sahayChat.controller?.abort());
  sahayPanel.querySelector("#expand-sahay").addEventListener("click",toggleSahayExpanded);
  sahayPanel.querySelector("#close-sahay").addEventListener("click", closeSahayChat);
  sahayPanel.querySelector("#clear-sahay").addEventListener("click",()=>{sahayHistory.items=sahayHistory.items.filter(item=>item.id!==sahayHistory.active);sahayHistory.active=null;const mode=sahayChat.mode;resetSahayConversation();sahayChat.mode=mode;renderSahayChat();});
  sahayPanel.querySelector("#sahay-chat-form").addEventListener("submit", event => {
    event.preventDefault();
  });
  const draft = sahayPanel.querySelector('[name="question"]');
  draft.value = sahayChat.draft;
  draft.addEventListener("input", () => { sahayChat.draft = draft.value; updateSahaySend(); });
  const picker = sahayPanel.querySelector("#sahay-files");
  sahayPanel.querySelector("#attach-sahay").addEventListener("click", () => picker.click());
  picker.addEventListener("change", () => {
    addSahayAttachments([...picker.files]);
  });
  for (const button of sahayPanel.querySelectorAll("[data-remove-file]")) button.addEventListener("click", () => {
    sahayChat.files.splice(Number(button.dataset.removeFile), 1);
    renderSahayChat();
    focusSahayDraft();
  });
  sahayPanel.querySelector("#dictate-sahay").addEventListener("click", dictateSahay);
  sahayPanel.querySelector("#send-sahay").addEventListener("click", sendSahayQuestion);
  for (const button of sahayPanel.querySelectorAll("[data-sahay-question]")) button.addEventListener("click", () => addSahayDraft(button.dataset.sahayQuestion));
  updateSahaySend();
  if(sahayChat.mode==='ask')for(const control of sahayPanel.querySelectorAll('[data-ai-sale],[data-attachment-check]'))control.disabled=true;
  wireSahayAI();
  for (const anchor of sahayPanel.querySelectorAll("[data-sahay-link]")) anchor.addEventListener("click", event => {
    const { route, tab, filters, statement } = sahayChat.turns[anchor.dataset.sahayTurn].answer.links[anchor.dataset.sahayLink];
    if(filters&&route.startsWith('reports/')&&typeof liveReportFilters!=='undefined'){
      const safe={from:'',to:'',party:'',status:''};
      for(const key of ['from','to'])if(typeof filters[key]==='string'&&financeDateOK(filters[key]))safe[key]=filters[key];
      if(typeof filters.party==='string'&&/^[0-9a-f-]{36}$/i.test(filters.party))safe.party=filters.party;
      Object.assign(liveReportFilters,safe);
    }
    if(statement&&typeof moneyStatementRequest!=='undefined'&&liveWorkspace&&/^(?:cash|banks)\/view\/[0-9a-f-]{36}$/i.test(route)&&/^[0-9a-f-]{36}$/i.test(statement.account)&&financeDateOK(statement.from)&&financeDateOK(statement.to))moneyStatementRequest={entity:liveWorkspace.id,account:statement.account,from:statement.from,to:statement.to};
    if (tab) {
      if (typeof liveWorkspace !== "undefined" && liveWorkspace) Object.assign(liveDashboardView, {tab, filter:"All", search:""});
      else Object.assign(collectionView, { tab, filter: "All", search: "" });
    }
    if (location.hash === "#" + route) {
      event.preventDefault();
      render();
      document.querySelector("#workspace h1")?.scrollIntoView({ block: "nearest" });
    }
  });
  const log = sahayPanel.querySelector(".chat-log");
  log.scrollTop = log.scrollHeight;
  fitSahayExpanded();
}

function updateSahaySend() {
  sahayPanel.querySelector("#send-sahay").disabled = sahayChat.pending || sahayChat.listening || (!sahayChat.draft.trim() && !sahayChat.files.length);
}

function addSahayAttachments(files){
 if(sahayChat.pending)return;
 const queued=queueSahayFiles(sahayChat.files,files);
 sahayChat.files=queued.files;sahayChat.error=queued.error;renderSahayChat();
}
// Bind to the stable panel once; its children are replaced on every render.
{
 let depth=0;
 const fileDrag=event=>Array.from(event.dataTransfer?.types||[]).includes('Files');
 const clear=()=>{depth=0;sahayPanel.classList.remove('sahay-drop-active');};
 sahayPanel.addEventListener('dragenter',event=>{if(!fileDrag(event))return;event.preventDefault();if(!sahayChat.pending){depth++;sahayPanel.classList.add('sahay-drop-active');}});
 sahayPanel.addEventListener('dragover',event=>{if(!fileDrag(event))return;event.preventDefault();event.dataTransfer.dropEffect=sahayChat.pending?'none':'copy';});
 sahayPanel.addEventListener('dragleave',event=>{if(!fileDrag(event))return;if(--depth<=0)clear();});
 sahayPanel.addEventListener('drop',event=>{
  if(!fileDrag(event))return;event.preventDefault();event.stopPropagation();clear();
  if(sahayChat.pending)return;
  const items=Array.from(event.dataTransfer.items||[]),folders=items.some(item=>item.webkitGetAsEntry?.()?.isDirectory);
  addSahayAttachments(Array.from(event.dataTransfer.files||[]));
  if(folders){sahayChat.error=[sahayChat.error,'Drop individual files rather than folders.'].filter(Boolean).join(' ');renderSahayChat();}
 });
 // A misplaced file drop must not navigate the signed-in app away to the file.
 for(const name of ['dragover','drop'])document.addEventListener(name,event=>{if(!sahayPanel.hidden&&fileDrag(event)){event.preventDefault();if(name==='drop')clear();}});
 document.addEventListener('dragend',clear);window.addEventListener('blur',clear);
}

function focusSahayDraft() {
  if (!sahayPanel.hidden) sahayPanel.querySelector('[name="question"]').focus();
}

function addSahayDraft(text, separator = "\n") {
  if (sahayChat.pending) return;
  if (!sahayChat.draft.trim()) sahayChat.draft = text;
  else sahayChat.draft += (separator === " " && /\s$/.test(sahayChat.draft) ? "" : separator) + text;
  if (!sahayPanel.hidden) {
    const input = sahayPanel.querySelector('[name="question"]');
    input.value = sahayChat.draft;
    input.setSelectionRange(input.value.length, input.value.length);
    updateSahaySend();
    focusSahayDraft();
  }
}

function markReplacedSahaySources(){
 for(const turn of sahayChat.turns){const source=turn.answer.extraction_review||turn.answer.draft?.review.source||(turn.answer.source_continuation?{sha256:turn.answer.source_continuation.sha256}:null);if(source&&!turn.invoice_id&&!turn.answer.invoice_id&&!sahayChat.documents.some(d=>d.sha256===source.sha256)){turn.sourceReplaced=true;turn.attachmentChecked=false;if(turn.answer.draft&&sahayChat.activeDraft===turn.answer.draft.request_id){sahayChat.activeDraft=null;sahayChat.assistantTask=null;sahayChat.resumeTask=null;sahayChat.tradeState=null;sahayChat.bookkeepingOrigin=null;}}}
}
function mergeSahayDocuments(existing,incoming){
 let docs=[...existing];
 for(const doc of incoming){const previous=docs.find(d=>d.sha256===doc.sha256&&JSON.stringify(d.sections)===JSON.stringify(doc.sections));if(previous?.document_state&&!doc.document_state)doc.document_state=previous.document_state;docs=docs.filter(d=>d.name!==doc.name&&d.sha256!==doc.sha256);docs.push(doc);}
 if(docs.length>5)throw new Error('Keep up to five read documents. Remove an older document before adding another.');
 return docs;
}
async function requestSahayAnswer({ question, files, signal }) {
  const entity=typeof liveWorkspace!=='undefined'?liveWorkspace:null;
  if(question&&!entity&&location.protocol!=='file:'&&['https:','http:'].includes(location.protocol)){
    throw new Error('This is the sample preview; Groq has not been called. Sign in and select your business from the link above, then ask again. Your question is kept here.');
  }
  // Await a fresh check so panel loading cannot race a send or cache failure forever.
  if(question&&entity&&location.protocol!=='file:'){
    const status=await loadSahayAIStatus();
    if(signal?.aborted)throw new Error('Question cancelled. Your draft is ready to retry.');
    if(liveWorkspace?.id!==entity.id)throw new Error('Business changed while checking AI availability.');
    if(!status?.enabled||!status?.conversation)throw new Error(status?.unavailable
      ? 'Could not connect to conversational Ask Sahay. Your question is kept for retry. Open https://sahayfinance.vercel.app and try again.'
      : 'Conversational Ask Sahay is not enabled on this deployment. Open https://sahayfinance.vercel.app, refresh and try again. No balance summary was substituted for your question.');
  }
  let documents=sahayChat.documents,readResults=[];
  if(files.length){
    for(const file of files){
      if(signal?.aborted)throw new Error('File reading cancelled. Your draft and attachments are ready to retry.');
      const result=await readSahayFile(file,message=>{const node=sahayPanel.querySelector('.chat-actions [role=status]');if(node)node.textContent=file.name+' · '+message;},{signal});
      if(result.status!=='read')throw new Error(result.name+': '+result.note);
      const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());result.sha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');readResults.push(result);
    }
    if(signal?.aborted)throw new Error('File reading cancelled. Your draft and attachments are ready to retry.');
    if((liveWorkspace?.id||null)!==(entity?.id||null))throw new Error('Business changed while reading.');
    documents=mergeSahayDocuments(documents,readResults);
  }
  if(entity&&location.protocol!=='file:'){
    let answer;
    if(sahayChat.mode==='unified')answer=await requestSahayAISale(question||'Summarise the attached document and explain its key details.',signal,{conversation:true,documents,newDocumentIds:readResults.map(d=>d.sha256),fileContext:sahayChat.attachmentContext});
    else if(sahayChat.mode==='bookkeeping'){
      if(documents.length&&(files.length||sahayChat.useDocuments)){
        if(documents.length!==1)throw new Error('Choose one document for bookkeeping. Remove the others from Read documents; Ask Sahay can compare multiple documents.');
        let attachment=await sahayAttachmentPayload(documents[0]);
        if(sahayChat.attachmentContext?.sha256===attachment.sha256)attachment={...attachment,instructions:sahayChat.attachmentContext.instructions};
        answer=await requestSahayAISale(question||'Prepare the supported bookkeeping entry from this document; ask me to confirm the direction and missing details.',signal,{attachment});
      }else answer=await requestSahayAISale(question,signal);
    }else answer=await requestSahayAISale(question||'Summarise the attached document and explain its key details.',signal,{conversation:true,documents});
    return {...answer,...(readResults.length?{fileResults:readResults}:{})};
  }
  if(files.length)return {...sahayFileAnswer(question,documents),fileResults:readResults};
  const financeRequest=question&&entity?classifySahayFinance(question,businessDate(),sahayChat.financeContext,{pending:!!sahayChat.assistantTask||!!sahayChat.attachmentContext}):null;
  if(financeRequest){
    const {data,error}=await liveAuth.client.rpc('sahay_finance_snapshot',{p_entity:entity.id});
    if(error||!data||liveWorkspace?.id!==entity.id)throw new Error('Could not refresh business figures.');
    return analyseSahayFinance(data,businessDate(),question,sahayChat.financeContext,{request:financeRequest});
  }
  if(sahayChat.attachmentContext&&question&&!/^(?:what|why|how|which|show|explain|compare)\b/i.test(question))return requestSahayAISale(question,signal,{attachment:sahayChat.attachmentContext});
  const knownDashboard=/attention|weekly (?:business )?review|short|forecast|scenario|comparison|projected|reorder|stock|profit|margin|cash|owe|dues|balance|overdue|follow up|bills? .*due/i.test(question);
  if(question && entity && (/\b(?:change|update|confirm|move|reschedule)\b/i.test(question)||isSahaySaleIntent(question)||(sahayChat.assistantTask&&!/^(?:what|why|how|show|explain|which)\b/i.test(question))||(!knownDashboard&&sahayAI.status?.enabled)))return requestSahayAISale(question,signal);
  if(question && entity){
    const {data,error}=await liveAuth.client.rpc('sahay_dashboard_snapshot',{p_entity:entity.id});
    if(error||!data||liveWorkspace?.id!==entity.id)throw new Error('Could not refresh business figures.');
    liveBooks=data;
  }
  return sahayAnswer(question);
}

async function sendSahayQuestion() {
  const question = sahayChat.draft.trim();
  const files = [...sahayChat.files];
  const reviewSubmission=sahayChat.invoiceReviewSubmission?.question===question?sahayChat.invoiceReviewSubmission:null;let returnedAnswer;
  if (sahayChat.pending || sahayChat.listening || (!question && !files.length)) return;
  if(!files.length && liveWorkspace && isSahaySaleIntent(question))sahayChat.aiSales=true;
  sahayChat.pending = true;
  sahayChat.controller = new AbortController();
  sahayChat.error = "";
  renderSahayChat();
  try {
    const answer = await requestSahayAnswer({ question, files, signal:sahayChat.controller.signal });
    if(answer.fileResults){
      sahayChat.useDocuments=true;
      sahayChat.documents=mergeSahayDocuments(sahayChat.documents,answer.fileResults.filter(r=>r.status==='read'));
      delete answer.fileResults;
    }
    const states=[...(answer.document_states||[]),...(answer.document_state?[answer.document_state]:[])];
    for(const state of states){
      const document=sahayChat.documents.find(d=>d.sha256===state.sha256);if(document)document.document_state=state;
      if(sahayChat.attachmentContext?.sha256===state.sha256)sahayChat.attachmentContext.document_state=state;
    }
    if(sahayChat.attachmentContext&&!sahayChat.documents.some(d=>d.sha256===sahayChat.attachmentContext.sha256)&&sahayChat.documents.length)sahayChat.attachmentContext=null;
    markReplacedSahaySources();
    if(answer.attachmentContext){sahayChat.attachmentContext=answer.attachmentContext;delete answer.attachmentContext;}
    if(answer.leave_file_draft)sahayChat.attachmentContext=null;
    if(answer.superseded_request){for(const turn of sahayChat.turns)if(turn.answer.draft?.request_id===answer.superseded_request)turn.cancelled=true;sahayChat.activeDraft=null;}
    if(answer.conversation_context)sahayChat.conversationContext=answer.conversation_context;
    if(answer.topic==='finance'&&answer.context)sahayChat.financeContext=answer.context;
    if(Object.prototype.hasOwnProperty.call(answer,'trade_state')){sahayChat.tradeState=answer.trade_state;if(answer.trade_state===null){sahayChat.resumeTask=null;sahayChat.bookkeepingOrigin=null;}}
    if(answer.task)sahayChat.assistantTask=answer.task;
    if(answer.continuation_task)sahayChat.resumeTask=answer.continuation_task;
    if(sahayChat.mode==='bookkeeping'&&!sahayChat.bookkeepingOrigin&&!answer.cancel)sahayChat.bookkeepingOrigin=question;
    if(answer.cancel){sahayChat.attachmentContext=null;sahayChat.assistantTask=null;sahayChat.resumeTask=null;sahayChat.tradeState=null;sahayChat.bookkeepingOrigin=null;sahayChat.activeDraft=null;}
    if(answer.draft&&!answer.invoice_id)sahayChat.activeDraft=answer.draft.request_id;
    const reviewed=reviewSubmission&&sahayChat.turns[reviewSubmission.turnIndex];
    if(reviewed?.answer.extraction_review?.sha256===answer.extraction_review?.sha256&&answer.extraction_review&&!answer.draft){
      const diagnostics=answer.extraction_review.diagnostics||reviewed.answer.extraction_review.diagnostics;
      reviewed.answer={...reviewed.answer,...answer,extraction_review:{...answer.extraction_review,diagnostics}};reviewed.reviewProceeded=false;reviewed.reviewFieldErrors={};
      if(sahayChat.attachmentContext)reviewed.sourceContext=structuredClone(sahayChat.attachmentContext);
    }else sahayChat.turns.push({ mode:sahayChat.mode, question, files: files.map(file => file.name), answer, cancelled:!!answer.cancelled,...((answer.extraction_review||answer.attachment_pending)&&sahayChat.attachmentContext?{sourceContext:structuredClone(sahayChat.attachmentContext)}:{}) });
    returnedAnswer=answer;
    sahayChat.draft = "";
    sahayChat.files = [];
  } catch (error) {
    sahayChat.error = error.message === "Could not refresh business figures." ? "Could not send the message. Try again." : error.message || "Could not send the message. Try again.";
  } finally {
    sahayChat.pending = false;
    sahayChat.controller = null;
    renderSahayChat();
    focusSahayDraft();
  }
  return returnedAnswer;
}

function dictateSahay() {
  if (sahayRecognition) {
    sahayRecognition.stop();
    return;
  }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    sahayChat.error = "Dictation is unavailable in this browser.";
    renderSahayChat();
    return;
  }
  const recognition = new Recognition();
  sahayRecognition = recognition;
  recognition.lang = "en-IN";
  recognition.continuous = true;
  recognition.onresult = event => {
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results[index];
      const text = result[0].transcript.trim();
      if (result.isFinal && text) addSahayDraft(text, " ");
    }
  };
  function finish(error = "") {
    if (sahayRecognition !== recognition) return;
    sahayRecognition = null;
    sahayChat.listening = false;
    sahayChat.error = error;
    renderSahayChat();
  }
  recognition.onend = () => finish();
  recognition.onerror = event => finish(event.error === "not-allowed" || event.error === "service-not-allowed"
    ? "Microphone access was denied." : "Dictation failed. Try again.");
  try {
    recognition.start();
    sahayChat.listening = true;
    sahayChat.error = "";
    renderSahayChat();
  } catch {
    finish("Could not start dictation. Try again.");
  }
}

function openSahayChat(question, opener = sahayButton) {
  sahayChat.opener = opener;
  sahayPanel.hidden = false;
  sahayButton.setAttribute("aria-expanded", "true");
  renderSahayChat();
  loadSahayAIStatus();
  if (question) addSahayDraft(question);
  else focusSahayDraft();
}

function closeSahayChat() {
  saveSahayConversation();sahayPanel.hidden = true;renderSahayHistory();
  if (sahayRecognition) sahayRecognition.stop();
  sahayButton.setAttribute("aria-expanded", "false");
  (sahayChat.opener?.isConnected ? sahayChat.opener : sahayButton).focus();
}

function setSahayChatContext(route) {
  const business=typeof liveWorkspace!=='undefined'&&liveWorkspace?liveWorkspace.id:'sample';
  if(sahayChat.business!==business){
    if(typeof moneyStatementRequest!=='undefined')moneyStatementRequest=null;
    sahayChat.controller?.abort();
    if(sahayRecognition)sahayRecognition.stop();
    sahayHistory.items=[];sahayHistory.active=null;
    sahayChat.business=business;sahayChat.aiSales=false;sahayChat.attachmentContext=null;sahayChat.financeContext=null;sahayChat.conversationContext=null;sahayChat.assistantTask=null;sahayChat.resumeTask=null;sahayChat.tradeState=null;sahayChat.bookkeepingOrigin=null;sahayChat.activeDraft=null;sahayChat.turns=[];sahayChat.documents=[];sahayChat.draft='';sahayChat.files=[];sahayChat.error='';
  }
  sahayChat.route = route;
  renderSahayChat();
}

sahayButton.addEventListener("click", () => sahayPanel.hidden ? openSahayChat() : closeSahayChat());
sahayPanel.addEventListener("keydown", event => {
  if (event.key === "Escape") closeSahayChat();
});

// Size from the actual shell/header position, not a fixed header-height guess.
function fitSahayExpanded(){
 const content=document.querySelector('.app-content');
 if(!content?.classList.contains('sahay-expanded'))return;
 const top=Math.max(0,content.getBoundingClientRect().top);
 content.style.setProperty('--sahay-expanded-height',Math.max(240,window.innerHeight-top)+'px');
}
window.addEventListener('resize',fitSahayExpanded);
if(typeof ResizeObserver!=='undefined'){
 const observer=new ResizeObserver(fitSahayExpanded);
 for(const id of ['business-header','storage-notice']){const node=document.getElementById(id);if(node)observer.observe(node);}
}
