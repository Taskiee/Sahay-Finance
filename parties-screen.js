/* Parties: searchable list beside a party page with contact details, balance, actions and recent activity. */
let partiesSearch = '', partiesFilter = 'all';

async function renderPartiesWorkspace(mode, key) {
  const entity = liveWorkspace, hash = location.hash;
  const current = () => liveWorkspace?.id === entity.id && location.hash === hash;
  if (!workspace.querySelector('.parties-screen')) workspace.innerHTML = '<div class="panel">Loading parties…</div>';
  const { data: snapshot, error } = await liveAuth.client.rpc('sahay_accounting_snapshot', { p_entity: entity.id });
  if (!current()) return;
  if (error || !snapshot) { workspace.innerHTML = '<div class="panel" role="alert">Could not load parties. Please reopen this screen.</div>'; return; }
  liveBooks = snapshot;
  const esc = escape, money = booksMoney, readonly = entity.role === 'Accountant';
  const postings = snapshot.postings || [];
  if (mode === 'view' && (key === 'customer' || key === 'supplier')) { partiesFilter = key === 'customer' ? 'customers' : 'suppliers'; key = ''; mode = ''; }

  // Same balance rule as the original Parties table, so the figures match every other screen.
  const balance = party => postings.filter(p => p.party_id === party.id)
    .reduce((sum, p) => sum + (['sale', 'purchase'].includes(p.kind) ? p.amount : -p.amount + Number(p.refund_amount || 0)), 0);
  const parties = snapshot.parties.map(p => ({ ...p, due: balance(p) })).sort((a, b) => a.name.localeCompare(b.name));
  const selected = parties.find(p => p.id === key);
  const collect = parties.filter(p => p.kind === 'customer' && p.due > 0), pay = parties.filter(p => p.kind === 'supplier' && p.due > 0);
  const sum = rows => rows.reduce((s, p) => s + p.due, 0);
  const dueLabel = p => p.due === 0 ? 'Settled' : p.kind === 'customer' ? (p.due > 0 ? 'To collect' : 'Advance received') : (p.due > 0 ? 'To pay' : 'Advance paid');
  const dueClass = p => p.due === 0 ? 'settled' : p.kind === 'customer' ? 'collect' : 'pay';

  const filters = [['all', 'All'], ['customers', 'Customers'], ['suppliers', 'Suppliers'], ['balance', 'With balance']];
  const matches = p => {
    const term = partiesSearch.trim().toLowerCase();
    const text = [p.name, p.details?.phone, p.details?.email, p.details?.gstin].filter(Boolean).join(' ').toLowerCase();
    const kind = partiesFilter === 'customers' ? p.kind === 'customer' : partiesFilter === 'suppliers' ? p.kind === 'supplier' : partiesFilter === 'balance' ? p.due !== 0 : true;
    return kind && (!term || text.includes(term));
  };
  const listRows = () => {
    const rows = parties.filter(matches);
    return rows.length ? rows.map(p => '<a class="party-row' + (p === selected ? ' is-active' : '') + '" href="#parties/view/' + esc(p.id) + '"' + (p === selected ? ' aria-current="page"' : '') + '>' +
      '<span class="party-row-main"><strong>' + esc(p.name) + '</strong><small>' + (p.kind === 'customer' ? 'Customer' : 'Supplier') + (p.details?.phone ? ' · ' + esc(p.details.phone) : '') + '</small></span>' +
      '<span class="party-row-due ' + dueClass(p) + '">' + (p.due === 0 ? '—' : money(Math.abs(p.due))) + '</span></a>').join('')
      : '<p class="party-empty">' + (parties.length ? 'No party matches “' + esc(partiesSearch.trim()) + '”.' : 'No parties yet. Add your first customer or supplier.') + '</p>';
  };

  let detail;
  if (selected) {
    const d = selected.details || {};
    const own = postings.filter(p => p.party_id === selected.id);
    const lines = snapshot.bundle_lines || [];
    const bundled = new Set(lines.map(l => l.posting_id));
    const docs = (snapshot.bundles || []).filter(b => b.party_id === selected.id && ['sale', 'purchase'].includes(b.kind)).map(b => {
      const rows = lines.filter(l => l.bundle_id === b.id).map(l => postings.find(p => p.id === l.posting_id)).filter(Boolean);
      return { date: b.created_at, label: b.kind === 'sale' ? 'Sales invoice' : 'Purchase bill', ref: b.id.slice(0, 8),
        href: '#' + (b.kind === 'sale' ? 'invoice' : 'bill') + '/view/' + b.id, amount: rows.reduce((s, p) => s + p.amount, 0),
        open: rows.filter(p => !p.voided).reduce((s, p) => s + liveDocumentRemaining(p, postings), 0), voided: rows.every(p => p.voided) };
    });
    const singles = own.filter(p => !bundled.has(p.id) && p.kind !== 'reversal').map(p => ({ date: p.created_at, label: postingKinds[p.kind] || p.kind, ref: p.id.slice(0, 8),
      href: '', amount: p.amount, open: ['sale', 'purchase'].includes(p.kind) && !p.voided ? liveDocumentRemaining(p, postings) : null, voided: p.voided }));
    const activity = [...docs, ...singles].sort((a, b) => b.date.localeCompare(a.date));
    const openDocs = docs.filter(x => x.open > 0 && !x.voided).length;
    const isCustomer = selected.kind === 'customer';
    const phone = sahayNormalisePhone(d.phone);
    const reminder = isCustomer && selected.due > 0
      ? '<a class="button whatsapp-link" target="_blank" rel="noopener" href="' + esc(sahayWhatsAppUrl(d.phone, 'Namaste ' + selected.name + ', this is a friendly reminder from ' + entity.name + '. Your outstanding balance with us is ' + money(selected.due) + (openDocs ? ' across ' + openDocs + ' invoice' + (openDocs === 1 ? '' : 's') : '') + '. Please let us know when we can expect the payment. Thank you!')) + '">WhatsApp reminder' + (phone ? '' : ' · choose contact') + '</a>' : '';
    const contact = [['Phone', d.phone ? (phone ? '<a href="tel:+' + esc(phone) + '">' + esc(d.phone) + '</a>' : esc(d.phone)) : ''], ['Email', d.email ? '<a href="mailto:' + esc(d.email) + '">' + esc(d.email) + '</a>' : ''], ['GSTIN', esc(d.gstin || '')], ['Address', esc(d.address || '')]];
    detail = '<div class="party-detail-head"><a class="party-back" href="#parties">← All parties</a><div><h2>' + esc(selected.name) + '</h2><span class="party-kind">' + (isCustomer ? 'Customer' : 'Supplier') + '</span></div>' +
      (readonly ? '' : '<a class="button" href="#parties/edit/' + esc(selected.id) + '">Edit</a>') + '</div>' +
      '<div class="party-balance ' + dueClass(selected) + '"><span>' + dueLabel(selected) + '</span><strong>' + money(Math.abs(selected.due)) + '</strong>' + (openDocs ? '<small>' + openDocs + ' open ' + (isCustomer ? 'invoice' : 'bill') + (openDocs === 1 ? '' : 's') + '</small>' : '') + '</div>' +
      '<dl class="party-contact">' + contact.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + (value || '<span class="muted">Not added</span>') + '</dd></div>').join('') + '</dl>' +
      '<div class="party-actions">' + reminder +
      (readonly ? '' : '<a class="button" data-new-document="' + (isCustomer ? 'invoice' : 'bill') + '" href="#' + (isCustomer ? 'invoice' : 'bill') + '/new">' + (isCustomer ? '+ New invoice' : '+ New bill') + '</a>') +
      '<a class="button" data-party-statement href="#reports/Party%20Statement">Full statement</a></div>' +
      '<h3>Recent activity</h3>' + (activity.length ? '<div class="scroll"><table><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th>Amount</th><th>Open</th></tr></thead><tbody>' +
      activity.slice(0, 12).map(x => '<tr><td>' + forecastDate(businessDate(new Date(x.date))) + '</td><td>' + esc(x.label) + (x.voided ? ' · Reversed' : '') + '</td><td>' + (x.href ? '<a href="' + x.href + '">' + esc(x.ref) + '</a>' : esc(x.ref)) + '</td><td>' + money(x.amount) + '</td><td>' + (x.open == null ? '' : x.open > 0 ? money(x.open) : 'Paid') + '</td></tr>').join('') +
      '</tbody></table></div>' + (activity.length > 12 ? '<p class="muted">Showing the latest 12 of ' + activity.length + '. Open the full statement for everything.</p>' : '') : '<p class="muted">No transactions with this party yet.</p>');
  } else {
    detail = '<div class="party-placeholder"><h2>Select a party</h2><p>Choose a customer or supplier on the left to see their contact details, balance and recent activity.</p></div>';
  }

  const editing = mode === 'new' || (mode === 'edit' && selected) ? (mode === 'edit' ? selected : { kind: partiesFilter === 'suppliers' ? 'supplier' : 'customer', details: {} }) : null;
  const field = (label, name, value, attrs = '') => '<label>' + label + '<input name="' + name + '" value="' + esc(value || '') + '" ' + attrs + '></label>';
  const dialog = editing && !readonly ? '<dialog id="party-dialog" class="party-dialog" aria-labelledby="party-dialog-title"><form id="party-form" method="dialog"><div class="party-dialog-head"><h2 id="party-dialog-title">' + (mode === 'edit' ? 'Edit party' : 'Add party') + '</h2><a class="button" href="' + (mode === 'edit' ? '#parties/view/' + esc(selected.id) : '#parties') + '">Cancel</a></div>' +
    '<div class="field-grid">' + field('Name', 'name', editing.name, 'required maxlength="120" autocomplete="off"') +
    '<label>Type<select name="kind" ' + (mode === 'edit' ? 'disabled' : '') + '><option value="customer"' + (editing.kind === 'customer' ? ' selected' : '') + '>Customer</option><option value="supplier"' + (editing.kind === 'supplier' ? ' selected' : '') + '>Supplier</option></select>' + (mode === 'edit' ? '<small>Type can\'t be changed after a party is created.</small>' : '') + '</label>' +
    field('Phone', 'phone', editing.details?.phone, 'type="tel" inputmode="tel" maxlength="20" placeholder="10-digit mobile"') + field('Email', 'email', editing.details?.email, 'type="email" maxlength="120"') +
    field('GSTIN', 'gstin', editing.details?.gstin, 'maxlength="15" placeholder="Optional"') + field('Address', 'address', editing.details?.address, 'maxlength="300"') + '</div>' +
    '<p role="alert" class="error"></p><div class="party-dialog-foot"><button class="primary save" type="submit">' + (mode === 'edit' ? 'Save changes' : 'Add party') + '</button></div></form></dialog>' : '';

  workspace.innerHTML = '<div class="parties-screen' + (selected ? ' has-selection' : '') + '">' +
    pageTitle('Parties', readonly ? '' : buttonLink('parties/new', '+ Add party', true)) +
    '<div class="party-summary"><a href="#parties" data-filter="customers" class="panel"><span>To collect from ' + collect.length + ' customer' + (collect.length === 1 ? '' : 's') + '</span><strong class="collect">' + money(sum(collect)) + '</strong></a>' +
    '<a href="#parties" data-filter="suppliers" class="panel"><span>To pay ' + pay.length + ' supplier' + (pay.length === 1 ? '' : 's') + '</span><strong class="pay">' + money(sum(pay)) + '</strong></a></div>' +
    '<div class="party-layout"><section class="panel party-list" aria-label="Parties"><label class="party-search"><span class="sr-only">Search parties</span><input id="party-search" type="search" placeholder="Search name, phone or GSTIN" value="' + esc(partiesSearch) + '" autocomplete="off"></label>' +
    '<div class="party-filters" role="group" aria-label="Show">' + filters.map(([id, label]) => '<button type="button" data-filter="' + id + '" aria-pressed="' + (partiesFilter === id) + '">' + label + '</button>').join('') + '</div>' +
    '<div id="party-rows" class="party-rows">' + listRows() + '</div></section>' +
    '<section class="panel party-detail" aria-live="polite">' + detail + '</section></div>' + dialog + '</div>';

  const search = workspace.querySelector('#party-search');
  search.addEventListener('input', () => { partiesSearch = search.value; workspace.querySelector('#party-rows').innerHTML = listRows(); });
  for (const button of workspace.querySelectorAll('[data-filter]')) button.addEventListener('click', event => {
    if (button.tagName === 'A') event.preventDefault();
    partiesFilter = button.dataset.filter;
    for (const b of workspace.querySelectorAll('.party-filters [data-filter]')) b.setAttribute('aria-pressed', String(b.dataset.filter === partiesFilter));
    workspace.querySelector('#party-rows').innerHTML = listRows();
  });
  workspace.querySelector('[data-new-document]')?.addEventListener('click', () => {
    const route = workspace.querySelector('[data-new-document]').dataset.newDocument;
    try { sessionStorage.setItem('sahay-bundle/' + entity.id + '/' + route, JSON.stringify({ draft: { party_id: selected.id, due_date: '', lines: [{ item_id: '', units: 1, price: '' }] } })); } catch {}
  });

  const box = workspace.querySelector('#party-dialog');
  if (!box) return;
  const close = () => { if (current()) location.hash = mode === 'edit' ? 'parties/view/' + selected.id : selected ? 'parties/view/' + selected.id : 'parties'; };
  box.addEventListener('cancel', event => { event.preventDefault(); close(); });
  box.addEventListener('click', event => { if (event.target === box) close(); });
  try { box.showModal(); } catch { box.setAttribute('open', ''); }
  const form = box.querySelector('#party-form');
  form.elements.name.focus();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button.save'), alert = form.querySelector('[role=alert]');
    if (button.disabled) return;
    const data = Object.fromEntries(new FormData(form));
    const name = (data.name || '').trim(), gstin = (data.gstin || '').trim().toUpperCase(), email = (data.email || '').trim(), phone = (data.phone || '').trim();
    if (!name) { alert.textContent = 'Enter the party name.'; return; }
    if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) { alert.textContent = 'A GSTIN has 15 characters and starts with 2 digits, for example 27ABCDE1234F1Z5.'; return; }
    if (phone && !/^[+0-9 ()-]{7,20}$/.test(phone)) { alert.textContent = 'Enter the phone number using digits only.'; return; }
    const fields = { phone, email, gstin, address: (data.address || '').trim() };
    button.disabled = true; alert.textContent = 'Saving…';
    try {
      let id = selected?.id;
      if (mode === 'edit') {
        const { error } = await liveAuth.client.rpc('sahay_edit_master', { p_entity: entity.id, p_type: 'party', p_id: id, p_name: name, p_fields: fields });
        if (error) throw error;
      } else {
        const { data: created, error } = await liveAuth.client.rpc('sahay_add_master', { p_entity: entity.id, p_type: 'party', p_name: name, p_kind: data.kind });
        if (error) throw error;
        id = created;
        if (Object.values(fields).some(Boolean)) {
          const { error: detailError } = await liveAuth.client.rpc('sahay_edit_master', { p_entity: entity.id, p_type: 'party', p_id: id, p_name: name, p_fields: fields });
          if (detailError) { if (current()) { location.hash = 'parties/edit/' + id; } return; }
        }
      }
      partiesSearch = '';
      if (current()) location.hash = 'parties/view/' + id;
    } catch (error) {
      if (current()) { alert.textContent = /role does not permit/i.test(error.message || '') ? 'Your role cannot add or edit parties.' : (error.message || 'Could not save. Try again.'); button.disabled = false; }
    }
  });
}
