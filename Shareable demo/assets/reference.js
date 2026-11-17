const referenceSteps = [
  { id: "OPEN-1", label: "Opening cash", cash: 2000 },
  { id: "BILL-1", label: "Buy 10 units on credit", units: 10, inventory: 1000, payables: 1000 },
  { id: "INV-1", label: "Sell 3 units on credit", units: -3, inventory: -300, receivables: 600, sales: 600, cost: 300 },
  { id: "REC-1", label: "Collect partial payment", cash: 250, receivables: -250 },
  { id: "PAY-1", label: "Pay the supplier", cash: -1000, payables: -1000 },
  { id: "RET-1", label: "Credit one resellable unit", units: 1, inventory: 100, receivables: -200, sales: -200, cost: -100 },
  { id: "EXP-1", label: "Pay a business expense", cash: -50, expenses: 50 },
];

// A replay model for the tax-free reference shop. Amounts are whole rupees.
function replayReference(steps) {
  const balances = {
    cash: 0, units: 0, inventory: 0, receivables: 0,
    payables: 0, sales: 0, cost: 0, expenses: 0,
  };
  const posted = new Map();
  const history = [];
  for (const step of steps) {
    const request = JSON.stringify(step);
    if (posted.has(step.id)) {
      if (posted.get(step.id) !== request) throw new Error("Conflicting posting ID");
      continue;
    }
    if (balances.units + (step.units ?? 0) < 0) throw new Error("Insufficient stock");
    for (const field of Object.keys(balances)) {
      balances[field] += step[field] ?? 0;
    }
    posted.set(step.id, request);
    const grossProfit = balances.sales - balances.cost;
    history.push({
      id: step.id, label: step.label, ...balances,
      grossProfit, netProfit: grossProfit - balances.expenses,
    });
  }
  return history;
}

if (typeof module !== "undefined") module.exports = { referenceSteps, replayReference };
