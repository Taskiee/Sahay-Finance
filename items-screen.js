/* Items: searchable stock list beside an item page with price, cost, margin, sales pace, reorder warning and movements. */
let itemsSearch = '', itemsFilter = 'all';

async function renderItemsWorkspace(mode, key) {
  const entity = liveWorkspace, hash = location.hash;
  const current = () => liveWorkspace?.id === entity.id && location.hash === hash;
  if (!workspace.querySelector('.items-screen')) workspace.innerHTML = '<div class="panel">Loading items…</div>';
  const [{ data: snapshot, error }, planning] = await Promise.all([
    liveAuth.client.rpc('sahay_accounting_snapshot', { p_entity: entity.id }),
    Promise.resolve(liveAuth.client.rpc('sahay_dashboard_snapshot', { p_entity: entity.id })).catch(() => ({})),
  ]);
  if (!current()) return;
  liveBooks = snapshot || liveBooks;
  if (error || !snapshot) { workspace.innerHTML = '<div class="panel" role="alert">Could not load items. Please reopen this screen.</div>'; return; }
  const esc = escape, money = booksMoney, readonly = entity.role === 'Accountant';
  const postings = (snapshot.postings || []).filter(p => !p.voided && p.kind !== 'reversal');
  const rules = planning?.data?.item_rules || snapshot?.item_rules || [];
  const today = Date.now(), monthAgo = today - 30 * 864e5;
  const direction = { sale: -1, purchase: 1, sale_return: 1, purchase_return: -1, stock_opening: 1, stock_loss: -1 };
  const activityName = { sale: 'Sales invoice', purchase: 'Purchase bill', sale_return: 'Sales return', purchase_return: 'Purchase return', stock_opening: 'Opening stock', stock_loss: 'Stock loss' };
  const items = snapshot.items.map(item => {
    const rule = rules.find(r => r.item_id === item.id);
    const sales = postings.filter(p => p.item_id === item.id && p.kind === 'sale' && new Date(p.created_at).getTime() >= monthAgo);
    const sold = sales.reduce((s, p) => s + Number(p.units || 0), 0), salesValue = sales.reduce((s, p) => s + p.amount, 0);
    const units = Number(item.units || 0), avgCost = units > 0 ? Math.round(item.value_paise / units) : null;
    const status = units <= 0 ? 'out' : rule && units < rule.minimum_units ? 'low' : 'ok';
    return { ...item, units, rule, sold, salesValue, avgCost, status, unit: item.unit_label || 'pcs' };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const selected = items.find(i => i.id === key);
  const count = status => items.filter(i => i.status === status).length;
  const stockValue = items.reduce((s, i) => s + Number(i.value_paise || 0), 0);
  const noPrice = items.filter(i => i.sale_price == null).length;
  const qty = (n, unit) => n.toLocaleString('en-IN') + ' ' + unit;

  const matches = i => (itemsFilter === 'all' || i.status === itemsFilter) && (!itemsSearch.trim() || i.name.toLowerCase().includes(itemsSearch.trim().toLowerCase()));
  const listRows = () => {
    const rows = items.filter(matches);
    return rows.length ? rows.map(i => '<a class="party-row item-row' + (i === selected ? ' is-active' : '') + '" href="#items/view/' + esc(i.id) + '"' + (i === selected ? ' aria-current="page"' : '') + '>' +
      '<span class="party-row-main"><strong>' + esc(i.name) + '</strong><small>' + (i.sale_price == null ? 'No sale price' : 'Sale ' + money(i.sale_price)) + ' · ' + i.sold + ' sold in 30 days</small></span>' +
      '<span class="item-stock">' + qty(i.units, esc(i.unit)) + '<i class="stock-dot ' + i.status + '" title="' + (i.status === 'out' ? 'Out of stock' : i.status === 'low' ? 'Below minimum' : 'In stock') + '"></i></span></a>').join('')
      : '<p class="party-empty">' + (items.length ? (itemsSearch.trim() ? 'No item matches “' + esc(itemsSearch.trim()) + '”.' : 'No items in this group.') : 'No items yet. Add the first thing you sell.') + '</p>';
  };

  let detail;
  if (selected) {
    const i = selected, unit = esc(i.unit), one = unit.replace(/(x|ch|sh|ss)es$/, '$1').replace(/s$/, ''), perDay = i.sold / 30, daysLeft = perDay > 0 ? Math.floor(i.units / perDay) : null;
    const margin = i.sale_price != null && i.avgCost != null ? i.sale_price - i.avgCost : null;
    const lastSupplier = postings.filter(p => p.item_id === i.id && p.kind === 'purchase').sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.party_id || '';
    const reorder = i.rule?.reorder_units || 0;
    const banner = i.status === 'out' || i.status === 'low'
      ? '<div class="stock-banner ' + i.status + '"><p><strong>' + (i.status === 'out' ? 'Out of stock.' : 'Running low.') + '</strong> ' +
        (i.status === 'out' ? 'There is nothing left to sell.' : qty(i.units, unit) + ' left, below your minimum of ' + i.rule.minimum_units + '.' + (daysLeft != null ? ' At the current pace that lasts about ' + daysLeft + ' day' + (daysLeft === 1 ? '' : 's') + '.' : '')) + '</p>' +
        (readonly ? '' : '<a class="button primary" href="#purchase-order/new" data-prefill="order">' + (reorder ? 'Order ' + qty(reorder, unit) : 'Create purchase order') + '</a>') + '</div>' : '';
    const kpi = (label, value, note, cls = '') => '<div><span>' + label + '</span><strong class="' + cls + '">' + value + '</strong><small>' + note + '</small></div>';
    const moves = postings.filter(p => p.item_id === i.id && direction[p.kind]).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
    let running = i.units;
    const rows = moves.slice(0, 10).map(p => {
      const change = direction[p.kind] * Number(p.units || 0), after = running; running -= change;
      const party = snapshot.parties.find(x => x.id === p.party_id)?.name || (p.stock_reason ? p.stock_reason : '');
      return '<tr><td>' + forecastDate(businessDate(new Date(p.created_at))) + '</td><td>' + activityName[p.kind] + '</td><td>' + esc(party) + '</td><td class="' + (change < 0 ? 'qty-out' : 'qty-in') + '">' + (change > 0 ? '+' : '−') + Math.abs(change) + '</td><td>' + after + '</td></tr>';
    }).join('');
    detail = '<div class="party-detail-head"><a class="party-back" href="#items">← All items</a><div><h2>' + esc(i.name) + '</h2><span class="party-kind">' + unit + '</span></div>' +
      (readonly ? '' : '<a class="button" href="#items/edit/' + esc(i.id) + '">Edit</a>') + '</div>' + banner +
      '<div class="item-kpis">' +
      kpi('In stock', qty(i.units, unit), 'Worth ' + money(i.value_paise)) +
      kpi('Sale price', i.sale_price == null ? 'Not set' : money(i.sale_price), i.sale_price == null ? 'Add it with Edit' : 'per ' + one) +
      kpi('Average cost', i.avgCost == null ? '—' : money(i.avgCost), i.avgCost == null ? 'No stock on hand' : 'per ' + one) +
      kpi('Margin', margin == null ? '—' : money(margin) + (i.sale_price > 0 ? ' · ' + Math.round(margin / i.sale_price * 100) + '%' : ''), margin == null ? 'Needs sale price and stock' : 'per ' + one, margin == null ? '' : margin >= 0 ? 'collect' : 'pay') +
      kpi('Sold in 30 days', qty(i.sold, unit), money(i.salesValue) + ' in sales') +
      kpi('Stock lasts', daysLeft == null ? '—' : '~' + daysLeft + ' day' + (daysLeft === 1 ? '' : 's'), i.rule ? 'Minimum ' + i.rule.minimum_units + ' · reorder ' + i.rule.reorder_units : 'No minimum set') +
      '</div><div class="party-actions">' + (readonly ? '' :
        '<a class="button" href="#invoice/new" data-prefill="invoice">+ Sale</a><a class="button" href="#bill/new" data-prefill="bill">+ Purchase</a><a class="button" href="#items/stock/' + esc(i.id) + '">Adjust stock</a>') +
      '<a class="button" href="#reports/Stock%20Movement">Full movement history</a></div>' +
      '<h3>Recent stock movement</h3>' + (rows ? '<div class="scroll"><table><thead><tr><th>Date</th><th>Activity</th><th>Party / reason</th><th>Change</th><th>Stock after</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (moves.length > 10 ? '<p class="muted">Showing the latest 10 of ' + moves.length + ' movements.</p>' : '') : '<p class="muted">No stock movement yet.</p>');
    detail = { html: detail, item: i, lastSupplier, reorder };
  }

  const editing = mode === 'new' ? {} : mode === 'edit' && selected ? selected : null;
  const input = (label, name, value, attrs, hint = '') => '<label>' + label + '<input name="' + name + '" value="' + esc(value ?? '') + '" ' + attrs + '>' + (hint ? '<small>' + hint + '</small>' : '') + '</label>';
  const dialog = editing && !readonly ? '<dialog id="item-dialog" class="party-dialog" aria-labelledby="item-dialog-title"><form id="item-form"><div class="party-dialog-head"><h2 id="item-dialog-title">' + (mode === 'edit' ? 'Edit item' : 'Add item') + '</h2><a class="button" href="' + (mode === 'edit' ? '#items/view/' + esc(selected.id) : '#items') + '">Cancel</a></div><div class="field-grid">' +
    input('Name', 'name', editing.name, 'required maxlength="120" autocomplete="off"') +
    input('Sale price (INR)', 'sale_price', editing.sale_price == null ? '' : editing.sale_price / 100, 'type="number" min="0" step="0.01" inputmode="decimal"') +
    input('Minimum stock', 'minimum', editing.rule?.minimum_units, 'type="number" min="0" step="1" inputmode="numeric"', 'Warn me when stock falls below this') +
    input('Reorder quantity', 'reorder', editing.rule?.reorder_units, 'type="number" min="0" step="1" inputmode="numeric"', 'How many you usually buy') +
    (mode === 'new' ? input('Opening stock', 'opening', '', 'type="number" min="0" step="1" inputmode="numeric"', 'Units in the shop today') + input('Cost per unit (INR)', 'unit_cost', '', 'type="number" min="0" step="0.01" inputmode="decimal"', 'Needed with opening stock') : '') +
    '</div><p role="alert" class="error"></p><div class="party-dialog-foot"><button class="primary save" type="submit">' + (mode === 'edit' ? 'Save changes' : 'Add item') + '</button></div></form></dialog>' : '';

  const card = (filter, label, value, cls = '') => '<a href="#items" class="panel" data-filter="' + filter + '"><span>' + label + '</span><strong class="' + cls + '">' + value + '</strong></a>';
  workspace.innerHTML = '<div class="parties-screen items-screen' + (selected ? ' has-selection' : '') + '">' +
    pageTitle('Items', readonly ? '' : buttonLink('items/new', '+ Add item', true)) +
    '<div class="party-summary item-summary">' + card('all', 'Stock value · ' + items.length + ' item' + (items.length === 1 ? '' : 's'), money(stockValue)) +
    card('low', 'Low stock', count('low') + ' item' + (count('low') === 1 ? '' : 's'), count('low') ? 'warn' : '') +
    card('out', 'Out of stock', count('out') + ' item' + (count('out') === 1 ? '' : 's'), count('out') ? 'pay' : '') +
    card('all', 'Missing sale price', noPrice + ' item' + (noPrice === 1 ? '' : 's'), noPrice ? 'warn' : '') + '</div>' +
    '<div class="party-layout"><section class="panel party-list" aria-label="Items"><label class="party-search"><span class="sr-only">Search items</span><input id="item-search" type="search" placeholder="Search items" value="' + esc(itemsSearch) + '" autocomplete="off"></label>' +
    '<div class="party-filters" role="group" aria-label="Show">' + [['all', 'All'], ['low', 'Low stock'], ['out', 'Out of stock']].map(([id, label]) => '<button type="button" data-filter="' + id + '" aria-pressed="' + (itemsFilter === id) + '">' + label + '</button>').join('') + '</div>' +
    '<div id="item-rows" class="party-rows">' + listRows() + '</div>' +
    (snapshot.stock_adjustments ? '<p class="item-tools"><a href="#items/stock">Record opening stock / loss</a> · <a href="#stock-reordering">Reorder list</a></p>' : '') + '</section>' +
    '<section class="panel party-detail">' + (selected ? detail.html : '<div class="party-placeholder"><h2>Select an item</h2><p>Choose an item on the left to see its stock, price, margin and recent movement.</p></div>') + '</section></div>' + dialog + '</div>';

  const search = workspace.querySelector('#item-search');
  search.addEventListener('input', () => { itemsSearch = search.value; workspace.querySelector('#item-rows').innerHTML = listRows(); });
  for (const button of workspace.querySelectorAll('[data-filter]')) button.addEventListener('click', event => {
    if (button.tagName === 'A') event.preventDefault();
    itemsFilter = button.dataset.filter;
    for (const b of workspace.querySelectorAll('.party-filters [data-filter]')) b.setAttribute('aria-pressed', String(b.dataset.filter === itemsFilter));
    workspace.querySelector('#item-rows').innerHTML = listRows();
  });
  for (const link of workspace.querySelectorAll('[data-prefill]')) link.addEventListener('click', () => {
    const i = detail.item, kind = link.dataset.prefill;
    try {
      if (kind === 'order') sessionStorage.setItem('sahay-multi-trade/' + entity.id + '/purchase-order/new', JSON.stringify({ id: crypto.randomUUID(), fields: { party_id: detail.lastSupplier, date: businessDate(), due: '', notes: 'Reorder: stock below minimum',
        lines: [{ item_id: i.id, units: detail.reorder || 1, price: i.avgCost != null ? (i.avgCost / 100).toFixed(2) : '' }] } }));
      else sessionStorage.setItem('sahay-bundle/' + entity.id + '/' + kind, JSON.stringify({ draft: { party_id: kind === 'bill' ? detail.lastSupplier : '', due_date: '',
        lines: [{ item_id: i.id, units: 1, price: kind === 'invoice' ? (i.sale_price == null ? '' : i.sale_price / 100) : (i.avgCost == null ? '' : (i.avgCost / 100).toFixed(2)) }] } }));
    } catch {}
  });

  const box = workspace.querySelector('#item-dialog');
  if (!box) return;
  const close = () => { if (current()) location.hash = selected ? 'items/view/' + selected.id : 'items'; };
  box.addEventListener('cancel', event => { event.preventDefault(); close(); });
  box.addEventListener('click', event => { if (event.target === box) close(); });
  try { box.showModal(); } catch { box.setAttribute('open', ''); }
  const form = box.querySelector('#item-form');
  form.elements.name.focus();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button.save'), alert = form.querySelector('[role=alert]');
    if (button.disabled) return;
    const v = Object.fromEntries(new FormData(form)), name = (v.name || '').trim();
    const whole = text => text === '' || text == null ? null : Number(text);
    const minimum = whole(v.minimum), reorder = whole(v.reorder), opening = whole(v.opening);
    const price = v.sale_price === '' ? '' : Math.round(Number(v.sale_price) * 100), cost = v.unit_cost === '' || v.unit_cost == null ? null : Math.round(Number(v.unit_cost) * 100);
    if (!name) { alert.textContent = 'Enter the item name.'; return; }
    if (price !== '' && !(Number.isSafeInteger(price) && price >= 0)) { alert.textContent = 'Enter a sale price of zero or more.'; return; }
    for (const [label, n] of [['Minimum stock', minimum], ['Reorder quantity', reorder], ['Opening stock', opening]])
      if (n != null && !(Number.isSafeInteger(n) && n >= 0 && n <= 1000000)) { alert.textContent = label + ' must be a whole number of 0 or more.'; return; }
    if ((minimum == null) !== (reorder == null)) { alert.textContent = 'Enter both minimum stock and reorder quantity, or leave both empty.'; return; }
    if (opening > 0 && !(Number.isSafeInteger(cost) && cost >= 0)) { alert.textContent = 'Enter the cost per unit for the opening stock.'; return; }
    button.disabled = true; alert.textContent = 'Saving…';
    const call = async (fn, args) => { const { data, error } = await liveAuth.client.rpc(fn, { p_entity: entity.id, ...args }); if (error) throw error; return data; };
    let id = selected?.id;
    try {
      if (mode === 'new') id = await call('sahay_add_master', { p_type: 'item', p_name: name, p_kind: null });
      await call('sahay_edit_master', { p_type: 'item', p_id: id, p_name: name, p_fields: { sale_price: price === '' ? '' : price } });
      if (minimum != null) await call('sahay_save_planning', { p_action: 'stock', p_data: { id, minimum, reorder } });
      if (mode === 'new' && opening > 0) await call('sahay_stock', { p_request: crypto.randomUUID(), p_data: { kind: 'stock_opening', item_id: id, units: opening, unit_cost: cost, reason: 'Opening stock when the item was added' } });
      itemsSearch = '';
      if (current()) location.hash = 'items/view/' + id;
    } catch (error) {
      if (!current()) return;
      if (mode === 'new' && id) { location.hash = 'items/view/' + id; return; }
      alert.textContent = /role does not permit/i.test(error.message || '') ? 'Your role cannot add or edit items.' : (error.message || 'Could not save. Try again.');
      button.disabled = false;
    }
  });
}
