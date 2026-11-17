const assert = require("node:assert/strict");
const test = require("node:test");
const { referenceSteps, replayReference } = require("./reference");

test("the reference shop reconciles after each posting", () => {
  const history = replayReference(referenceSteps);
  const fields = [
    "cash", "units", "inventory", "receivables", "payables",
    "sales", "cost", "expenses", "grossProfit", "netProfit",
  ];
  assert.deepEqual(history.map(row => fields.map(field => row[field])), [
    [2000, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [2000, 10, 1000, 0, 1000, 0, 0, 0, 0, 0],
    [2000, 7, 700, 600, 1000, 600, 300, 0, 300, 300],
    [2250, 7, 700, 350, 1000, 600, 300, 0, 300, 300],
    [1250, 7, 700, 350, 0, 600, 300, 0, 300, 300],
    [1250, 8, 800, 150, 0, 400, 200, 0, 200, 200],
    [1200, 8, 800, 150, 0, 400, 200, 50, 200, 150],
  ]);
});

test("retrying the same receipt preserves all balances", () => {
  assert.deepEqual(replayReference([...referenceSteps, referenceSteps[3]]), replayReference(referenceSteps));
});

test("a duplicate ID with a different amount is rejected", () => {
  assert.throws(() => replayReference([...referenceSteps, { ...referenceSteps[3], cash: 251 }]), /Conflicting posting ID/);
});

test("selling more than the eight remaining units is rejected", () => {
  assert.throws(() => replayReference([...referenceSteps, { id: "INV-2", units: -9 }]), /Insufficient stock/);
});
