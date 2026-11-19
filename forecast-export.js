function forecastReport(model, business) {
  const amount = cents => Number((cents / 100).toFixed(2));
  const comparison = model.comparison;
  const name = comparison.mode === 'saved' ? comparison.scenario?.name || 'Unavailable saved comparison' : comparison.mode === 'base' ? 'Base only' : 'Additional assumptions';
  const warnings = ['Calculated from entered commitments and dates; future sales require explicit assumptions. This is not a guaranteed outcome.'];
  if (!comparison.valid) warnings.push('Comparison requires review. Compared figures below use the base plan, not the saved changes.');
  for (const row of model.missing) warnings.push('Missing payment date: ' + row.party + ' · ' + row.id + ' · outstanding INR ' + amount(row.open).toFixed(2) + '. Excluded until dated.');
  for (const row of model.overdue) warnings.push('Past expected date: ' + row.label + ' · ' + row.date + ' · INR ' + amount(row.cents).toFixed(2) + '. Excluded from the forward plan.');
  const summary = [
    ['Opening available cash', amount(model.opening), amount(model.opening)],
    ['Expected receipts', amount(model.base.receipts), amount(model.scenario.receipts)],
    ['Expected payments', amount(model.base.payments), amount(model.scenario.payments)],
    ['Projected closing balance', amount(model.base.closing), amount(model.scenario.closing)],
    ['First shortfall date', model.base.shortfall?.date || 'None in period', model.scenario.shortfall?.date || 'None in period'],
  ];
  const daily = Array.from(model.base.days, (day, i) => [day.date, amount(day.balance), amount(model.scenario.days[i].balance)]);
  const events = [];
  for (const [plan, entries] of [['Base', model.events.filter(e => !e.scenario)], ['Compared', model.comparisonEvents]]) {
    let balance = model.opening;
    for (const event of [...entries].sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
      const inPeriod = event.date >= model.asOf && event.date <= model.end;
      if (inPeriod) balance += event.cents;
      events.push([plan, event.date, event.label, event.source, amount(event.cents), inPeriod ? amount(balance) : '', event.date < model.asOf ? 'Past date; excluded' : event.date > model.end ? 'Beyond forecast period; future commitment' : 'Included', event.route || '', event.baseDate || '', event.baseCents === undefined ? '' : amount(event.baseCents)]);
    }
  }
  return {business, asOf:model.asOf, end:model.end, name, valid:comparison.valid, warnings, summary, daily, events};
}
function forecastReportRows(report) {
  return [['Sahay Finance · Cash Flow Forecast'], ['Business', report.business], ['As of', report.asOf], ['Forecast end', report.end], ['Selected comparison', report.name], ['Comparison status', report.valid ? 'Current' : 'Review required; base shown'], ['Currency', 'INR'], [],
    ['Measure', 'Base (INR unless date)', 'Compared (INR unless date)'], ...report.summary, [], ['Warnings'], ...report.warnings.map(w => [w]), [],
    ['Daily balances', 'Base (INR)', 'Compared (INR)'], ...report.daily, [],
    ['Plan', 'Date', 'Description', 'Source', 'Amount (INR)', 'Balance after transaction (INR)', 'Inclusion', 'Source reference', 'Original date if changed', 'Original amount if changed (INR)'], ...report.events];
}
function forecastReportHtml(report) {
  const safe = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  const grid = (headers, rows) => '<table><thead><tr>' + headers.map(h=>'<th>'+safe(h)+'</th>').join('') + '</tr></thead><tbody>' + rows.map(row=>'<tr>'+row.map(v=>'<td>'+safe(typeof v === 'number' ? v.toFixed(2) : v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  return '<!doctype html><html><head><meta charset="utf-8"><title>Cash Flow Forecast</title><style>body{font:12px system-ui;color:#172238}h1{font-size:24px}table{width:100%;border-collapse:collapse;margin:16px 0}td,th{border:1px solid #bcc5d2;padding:6px;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}li{margin:5px 0}@page{size:A4 landscape;margin:12mm}</style></head><body><h1>Sahay Finance · Cash Flow Forecast</h1><h2>'+safe(report.business)+'</h2><p>'+safe(report.asOf)+' through '+safe(report.end)+' · INR · '+safe(report.name)+'</p><p>Comparison: '+(report.valid?'Current':'Review required; base plan shown')+'</p>'+grid(['Measure','Base','Compared'],report.summary)+'<h2>Warnings and assumptions</h2><ul>'+report.warnings.map(w=>'<li>'+safe(w)+'</li>').join('')+'</ul><h2>Receipts, payments and future commitments</h2>'+grid(['Plan','Date','Description','Source','Amount (INR)','Balance after (INR)','Inclusion'],report.events.map(row=>row.slice(0,7)))+'<h2>Daily closing balances</h2>'+grid(['Date','Base (INR)','Compared (INR)'],report.daily)+'</body></html>';
}
function printForecastReport(report) {
  const frame = document.createElement('iframe');
  frame.title = 'Cash flow forecast print preview';
  frame.style.cssText = 'position:fixed;width:1px;height:1px;bottom:0;right:0;border:0';
  frame.srcdoc = forecastReportHtml(report);
  frame.onload = () => {frame.contentWindow.addEventListener('afterprint',()=>frame.remove(),{once:true});frame.contentWindow.focus();frame.contentWindow.print();};
  document.body.append(frame);
}
if (typeof module !== 'undefined') module.exports = {forecastReport,forecastReportRows,forecastReportHtml};
