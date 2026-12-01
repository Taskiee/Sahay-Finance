# Cash Flow Prediction (ML)

Dashboard → **Cash Flow Prediction (ML)**. No Supabase query, environment variable or API key is needed; the models run in the browser.

## What it predicts

| Model | Predicts | Inputs |
|---|---|---|
| Payment timing | Days until each open invoice or bill is fully settled: low (10th percentile), likely (median), high (90th percentile) | Sale or purchase, amount relative to the business's typical document, due-date terms, age, days past due, share already paid, and the party's past payment delays (shrunk towards the general pattern when history is short) |
| Weekly routine cash | Money in from cash sales and money out from day-to-day expenses for each of the next 13 weeks, with a range | Last 1–4 weeks relative to the 8-week average, volatility, horizon, month-start share of the week, month of year, festive season, weeks of history |

The forecast adds committed items (owner assumptions, recurring expense plans, loan instalments), places open documents at their predicted dates, and adds routine weekly cash. The shaded band uses early receipts and late payments for the high end, the reverse for the low end, and widens the routine-cash range with the square root of time.

## Training and honesty

- Trained by `tooling/ml/train_cashflow.py` (scikit-learn quantile gradient boosting, depth-3 trees) on **synthetic** shops: credit customers with prompt, on-time, late and chronic payment habits, suppliers, instalments, cash sales with weekday, month-start and October–November effects.
- Accuracy is measured on 120 held-out synthetic shops against simple rules ("pays on the due date", "same as last week", 4-week average). The screen shows these figures and, once a business has 5 settled credit documents, its own backtest.
- Synthetic accuracy does not prove real-world accuracy. Real payment history is needed for that.
- Predictions never post, edit or save records. The committed plan on Scenario Analysis is unchanged.

## Regenerate

```
pip install scikit-learn numpy
python3 tooling/ml/train_cashflow.py
node tests/cashflow-ml.test.cjs
```

Training is seeded, so the output is reproducible. The JavaScript runtime (`cashflow-ml.js`) is checked against scikit-learn predictions in `tests/fixtures/ml-vectors.json`.
