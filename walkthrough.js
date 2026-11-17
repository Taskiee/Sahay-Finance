const navigation = [...document.querySelectorAll("nav a")];
const screens = [...document.querySelectorAll("main section")];

function showScreen() {
  const requested = location.hash.slice(1);
  const active = screens.find(screen => screen.id === requested) ?? screens[0];
  for (const screen of screens) screen.hidden = screen !== active;
  for (const link of navigation) {
    if (link.hash === "#" + active.id) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

window.addEventListener("hashchange", showScreen);
showScreen();

const historyRows = replayReference(referenceSteps);
const closing = historyRows.at(-1);
const currency = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 0,
});
const money = amount => currency.format(amount);

for (const [label, value] of [
  ["Closing cash", money(closing.cash)], ["Stock units", closing.units],
  ["Customer dues", money(closing.receivables)], ["Supplier dues", money(closing.payables)],
  ["Net profit", money(closing.netProfit)],
]) {
  const metric = document.createElement("div");
  metric.className = "metric";
  metric.append(label);
  const total = document.createElement("strong");
  total.textContent = value;
  metric.append(total);
  document.querySelector("#metrics").append(metric);
}

const sourceScreens = { "BILL-1": "purchase", "INV-1": "sale", "REC-1": "payment" };
for (const entry of historyRows) {
  const row = document.querySelector("#history").insertRow();
  const posting = row.insertCell();
  const source = sourceScreens[entry.id];
  if (source) {
    const link = document.createElement("a");
    link.href = "#" + source;
    link.textContent = entry.label;
    posting.append(link);
  } else {
    posting.textContent = entry.label;
  }
  for (const value of [
    money(entry.cash), entry.units, money(entry.receivables),
    money(entry.payables), money(entry.netProfit),
  ]) {
    row.insertCell().textContent = value;
  }
}
