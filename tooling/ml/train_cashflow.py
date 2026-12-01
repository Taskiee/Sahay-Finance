"""Sahay Finance cash-flow models: synthetic data, training, evaluation and export.

Run from the repository root:
    python3 tooling/ml/train_cashflow.py

Outputs (all committed):
    ml/cashflow-model.json        Exported quantile gradient-boosted trees + accuracy report
    ml/demo-shop.json             A labelled synthetic shop used by the "Demo history" view
    tests/fixtures/ml-vectors.json  Feature/prediction vectors that the JavaScript runtime must reproduce

Everything here is SYNTHETIC. The data imitates small Indian retail shops (credit customers with
different payment habits, suppliers, cash sales with month-start and festive-season effects). It is
not real business data and the accuracy figures describe performance on held-out synthetic shops only.
"""
import json
import math
import os
import random
from datetime import date, timedelta

import numpy as np
from sklearn.ensemble import GradientBoostingRegressor

SEED = 20261201
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
QUANTILES = [0.1, 0.5, 0.9]
SHRINK_K = 3.0
DEFAULT_TERMS = 15
MODEL_VERSION = "2026-12-01.1"

# ----------------------------------------------------------------------------------------------
# Shared feature definitions (mirrored exactly in cashflow-ml.js)
# ----------------------------------------------------------------------------------------------
TIMING_FEATURES = [
    "is_sale", "log_amount_ratio", "has_due", "terms_days", "age_days", "days_past_due",
    "paid_share", "party_prior_n", "party_delay", "party_late_share",
]
WEEKLY_FEATURES = [
    "lag1", "lag2", "lag3", "lag4", "mean4", "std8", "horizon", "month_start_share",
    "month_sin", "month_cos", "festive", "history_weeks",
]


def timing_features(doc, obs_day, prior, median_amount, pop):
    """doc: dict(kind, amount, issue, due|None, payments=[(day, amount)]) days are integers."""
    has_due = doc["due"] is not None
    terms = (doc["due"] - doc["issue"]) if has_due else 0
    age = obs_day - doc["issue"]
    paid = sum(a for d, a in doc["payments"] if d <= obs_day)
    paid_share = min(1.0, paid / doc["amount"])
    n = len(prior)
    delays = [p["delay"] for p in prior]
    lates = [1.0 if p["delay"] > 0 else 0.0 for p in prior]
    party_delay = (sum(delays) + SHRINK_K * pop["delay"]) / (n + SHRINK_K)
    party_late = (sum(lates) + SHRINK_K * pop["late_share"]) / (n + SHRINK_K)
    return [
        1.0 if doc["kind"] == "sale" else 0.0,
        math.log(doc["amount"] / median_amount),
        1.0 if has_due else 0.0,
        float(terms),
        float(age),
        float(age - terms) if has_due else 0.0,
        paid_share,
        float(min(n, 20)),
        party_delay,
        party_late,
    ]


def expected_day(doc):
    return doc["due"] if doc["due"] is not None else doc["issue"] + DEFAULT_TERMS


def weekly_features(history, horizon, target_start):
    """history: weekly totals, oldest first, ending with the most recent complete week."""
    h = history[-8:]
    scale = sum(h) / len(h)
    lag = lambda k: (history[-k] / scale) if len(history) >= k and scale > 0 else 1.0
    last4 = history[-4:]
    mean4 = (sum(last4) / len(last4) / scale) if scale > 0 else 1.0
    mu = sum(h) / len(h)
    std8 = (math.sqrt(sum((x - mu) ** 2 for x in h) / len(h)) / scale) if scale > 0 else 0.0
    days = [target_start + timedelta(days=i) for i in range(7)]
    month_start = sum(1 for d in days if d.day <= 7) / 7.0
    mid = target_start + timedelta(days=3)
    ang = 2 * math.pi * (mid.month - 1) / 12.0
    festive = 1.0 if mid.month in (10, 11) else 0.0
    return [lag(1), lag(2), lag(3), lag(4), mean4, std8, float(horizon), month_start,
            math.sin(ang), math.cos(ang), festive, float(min(len(history), 26))], scale


# ----------------------------------------------------------------------------------------------
# Synthetic shops
# ----------------------------------------------------------------------------------------------
ARCHETYPES = {  # (mean delay vs due, sd, probability of instalments)
    "prompt": (-3, 2, 0.05),
    "on_time": (0, 2, 0.10),
    "late": (9, 5, 0.20),
    "chronic": (30, 14, 0.35),
}
SUPPLIER_STYLE = {"early": (-2, 2), "on_time": (1, 2), "stretched": (12, 6)}


def lognormal(rng, median, sigma):
    return median * math.exp(rng.gauss(0, sigma))


def make_shop(rng, weeks=40):
    start = date(2025, 1, 6) + timedelta(days=rng.randrange(0, 560))
    start -= timedelta(days=start.weekday())  # Monday
    n_days = weeks * 7
    level = lognormal(rng, 9000, 0.6) * 100  # paise per day of cash sales
    trend = rng.uniform(-0.002, 0.004)
    customers = []
    for i in range(rng.randint(3, 12)):
        style = rng.choices(list(ARCHETYPES), weights=[3, 4, 3, 1.5])[0]
        customers.append({"id": f"c{i}", "style": style, "rate": rng.uniform(0.08, 0.45),
                          "size": lognormal(rng, level * 2.2, 0.5), "terms": rng.choice([7, 15, 15, 30, 30, None])})
    suppliers = []
    for i in range(rng.randint(2, 5)):
        style = rng.choices(list(SUPPLIER_STYLE), weights=[2, 4, 2])[0]
        suppliers.append({"id": f"s{i}", "style": style, "rate": rng.uniform(0.08, 0.3),
                          "size": lognormal(rng, level * 4, 0.4), "terms": rng.choice([15, 30, 30, 45, None])})
    docs, cash_in, cash_out = [], [0.0] * n_days, [0.0] * n_days
    for day in range(n_days):
        d = start + timedelta(days=day)
        mult = (1 + trend) ** day
        mult *= [0.9, 0.95, 0.95, 1.0, 1.1, 1.3, 1.15][d.weekday()]
        if d.day <= 7:
            mult *= 1.18
        if d.month in (10, 11):
            mult *= 1.25
        cash_in[day] = max(0.0, level * mult * math.exp(rng.gauss(0, 0.25)))
        if rng.random() < 0.35:
            cash_out[day] += lognormal(rng, level * 0.6, 0.6)  # ad-hoc expenses
        if rng.random() < 0.12:
            cash_out[day] += lognormal(rng, level * 2.5, 0.4)  # cash stock purchases
        for c in customers:
            if rng.random() < c["rate"] / 7:
                docs.append(new_doc(rng, "sale", c, day, mult))
        for s in suppliers:
            if rng.random() < s["rate"] / 7:
                docs.append(new_doc(rng, "purchase", s, day, 1.0))
    return {"start": start, "days": n_days, "cash_in": cash_in, "cash_out": cash_out, "docs": docs,
            "customers": customers, "suppliers": suppliers}


def new_doc(rng, kind, party, day, mult):
    amount = int(max(5000, lognormal(rng, party["size"] * (mult if kind == "sale" else 1), 0.45)))
    terms = party["terms"]
    due = day + terms if terms is not None else None
    if kind == "sale":
        mu, sd, p_inst = ARCHETYPES[party["style"]]
    else:
        mu, sd = SUPPLIER_STYLE[party["style"]]
        p_inst = 0.1
    base = (due if due is not None else day + rng.choice([5, 10, 15, 20, 30]))
    settle = max(day, int(round(base + rng.gauss(mu, sd))))
    if rng.random() < 0.04:  # occasional very late settlement
        settle += rng.randint(30, 90)
    payments = []
    if rng.random() < p_inst and settle - day >= 4:
        first = rng.randint(day, settle - 1)
        part = int(amount * rng.uniform(0.25, 0.6))
        payments = [(first, part), (settle, amount - part)]
    else:
        payments = [(settle, amount)]
    return {"kind": kind, "party": party["id"], "amount": amount, "issue": day, "due": due,
            "payments": payments, "settle": settle}


def population_stats(shops):
    delays = [d["settle"] - expected_day(d) for s in shops for d in s["docs"]]
    return {"delay": float(np.mean(delays)), "late_share": float(np.mean([1.0 if x > 0 else 0.0 for x in delays]))}


def prior_docs(shop_docs, doc, obs_day):
    return [{"delay": p["settle"] - expected_day(p)} for p in shop_docs
            if p["party"] == doc["party"] and p is not doc and p["settle"] < obs_day]


def timing_rows(shops, pop, rng, ages_per_doc=3, only_age0=False):
    X, y, base = [], [], []
    for shop in shops:
        amounts = sorted(d["amount"] for d in shop["docs"])
        if not amounts:
            continue
        median = float(np.median(amounts))
        for doc in shop["docs"]:
            span = doc["settle"] - doc["issue"]
            ages = [0] if only_age0 else sorted({0, *[rng.randint(0, span) for _ in range(ages_per_doc - 1)]}) if span > 0 else [0]
            for age in ages:
                obs = doc["issue"] + age
                if obs > doc["settle"] or (obs == doc["settle"] and age > 0):
                    continue
                X.append(timing_features(doc, obs, prior_docs(shop["docs"], doc, obs), median, pop))
                y.append(doc["settle"] - obs)
                base.append(max(0, expected_day(doc) - obs))
    return np.array(X), np.array(y, dtype=float), np.array(base, dtype=float)


def weekly_series(shop):
    weeks = shop["days"] // 7
    inflow = [sum(shop["cash_in"][w * 7:(w + 1) * 7]) for w in range(weeks)]
    outflow = [sum(shop["cash_out"][w * 7:(w + 1) * 7]) for w in range(weeks)]
    return inflow, outflow


def weekly_rows(shops, which, rng, min_hist=4):
    X, y, naive, ma4 = [], [], [], []
    for shop in shops:
        series = weekly_series(shop)[0 if which == "in" else 1]
        for t in range(min_hist, len(series) - 1):
            hist_len = rng.randint(min_hist, min(t, 26))
            hist = series[t - hist_len:t]
            for h in range(1, 14):
                if t + h - 1 >= len(series):
                    break
                feats, scale = weekly_features(hist, h, shop["start"] + timedelta(days=7 * (t + h - 1)))
                if scale <= 0:
                    continue
                X.append(feats)
                y.append(series[t + h - 1] / scale)
                naive.append(hist[-1] / scale)
                ma4.append(sum(hist[-4:]) / len(hist[-4:]) / scale)
    return np.array(X), np.array(y), np.array(naive), np.array(ma4)


# ----------------------------------------------------------------------------------------------
# Training / export
# ----------------------------------------------------------------------------------------------
def fit_quantiles(X, y, n_estimators, transform=None):
    models = {}
    target = np.log1p(y) if transform == "log1p" else y
    for q in QUANTILES:
        m = GradientBoostingRegressor(loss="quantile", alpha=q, n_estimators=n_estimators, max_depth=3,
                                      learning_rate=0.08, min_samples_leaf=40, subsample=0.8, random_state=SEED)
        m.fit(X, target)
        models[q] = m
    return models


def export_model(m):
    trees = []
    for est in m.estimators_[:, 0]:
        t = est.tree_
        trees.append({
            "f": t.feature.tolist(),
            "t": [round(float(v), 6) for v in t.threshold],
            "l": t.children_left.tolist(),
            "r": t.children_right.tolist(),
            "v": [round(float(v[0][0]), 6) for v in t.value],
        })
    init = float(m.init_.constant_.ravel()[0]) if hasattr(m.init_, "constant_") else float(m._raw_predict_init(np.zeros((1, m.n_features_in_)))[0][0])
    return {"init": round(init, 6), "rate": m.learning_rate, "trees": trees}


def predict_quantiles(models, X, transform=None):
    out = {}
    for q, m in models.items():
        p = m.predict(X)
        out[q] = np.expm1(p) if transform == "log1p" else p
    lo, mid, hi = (np.minimum.reduce([out[0.1], out[0.5], out[0.9]]),
                   np.median(np.vstack([out[0.1], out[0.5], out[0.9]]), axis=0),
                   np.maximum.reduce([out[0.1], out[0.5], out[0.9]]))
    if transform == "log1p":
        lo, mid, hi = np.maximum(lo, 0), np.maximum(mid, 0), np.maximum(hi, 0)
    return lo, mid, hi


def wape(actual, pred):
    return float(np.sum(np.abs(actual - pred)) / max(1e-9, np.sum(np.abs(actual))))


def main():
    rng = random.Random(SEED)
    np.random.seed(SEED)
    train_shops = [make_shop(rng) for _ in range(420)]
    test_shops = [make_shop(rng) for _ in range(120)]
    pop = population_stats(train_shops)

    # --- Model A: payment timing -------------------------------------------------------------
    Xa, ya, _ = timing_rows(train_shops, pop, rng)
    timing = fit_quantiles(Xa, ya, n_estimators=140, transform="log1p")
    report = {}
    for label, only0 in (("at_issue", True), ("while_open", False)):
        Xt, yt, bt = timing_rows(test_shops, pop, random.Random(SEED + 1), only_age0=only0)
        lo, mid, hi = predict_quantiles(timing, Xt, "log1p")
        report[label] = {
            "documents": int(len(yt)),
            "mae_days": round(float(np.mean(np.abs(mid - yt))), 2),
            "baseline_mae_days": round(float(np.mean(np.abs(bt - yt))), 2),
            "within_3_days": round(float(np.mean(np.abs(mid - yt) <= 3)), 3),
            "baseline_within_3_days": round(float(np.mean(np.abs(bt - yt) <= 3)), 3),
            "interval_coverage": round(float(np.mean((yt >= np.floor(lo)) & (yt <= np.ceil(hi)))), 3),
        }
    print("timing", json.dumps(report, indent=1))

    # --- Model B: weekly routine cash flow --------------------------------------------------
    weekly, weekly_report = {}, {}
    for which in ("in", "out"):
        Xw, yw, _, _ = weekly_rows(train_shops, which, rng)
        sel = np.random.RandomState(SEED).choice(len(yw), size=min(len(yw), 70000), replace=False)
        weekly[which] = fit_quantiles(Xw[sel], yw[sel], n_estimators=110)
        Xt, yt, naive, ma4 = weekly_rows(test_shops, which, random.Random(SEED + 2))
        lo, mid, hi = predict_quantiles(weekly[which], Xt)
        mid = np.maximum(mid, 0)
        short = Xt[:, 6] <= 4
        weekly_report[which] = {
            "weeks_tested": int(len(yt)),
            "wape": round(wape(yt, mid), 3),
            "wape_last_week": round(wape(yt, naive), 3),
            "wape_4_week_average": round(wape(yt, ma4), 3),
            "wape_horizon_1_4": round(wape(yt[short], mid[short]), 3),
            "wape_horizon_5_13": round(wape(yt[~short], mid[~short]), 3),
            "interval_coverage": round(float(np.mean((yt >= lo) & (yt <= hi))), 3),
        }
    print("weekly", json.dumps(weekly_report, indent=1))

    model = {
        "version": MODEL_VERSION,
        "trained_on": "Synthetic data: %d training shops, %d held-out test shops. Not real business records." % (len(train_shops), len(test_shops)),
        "quantiles": QUANTILES,
        "constants": {"shrink_k": SHRINK_K, "default_terms": DEFAULT_TERMS, "population_delay": round(pop["delay"], 4),
                      "population_late_share": round(pop["late_share"], 4), "min_weekly_history": 4},
        "features": {"timing": TIMING_FEATURES, "weekly": WEEKLY_FEATURES},
        "timing": {"transform": "log1p", "models": [export_model(timing[q]) for q in QUANTILES]},
        "weekly_in": {"models": [export_model(weekly["in"][q]) for q in QUANTILES]},
        "weekly_out": {"models": [export_model(weekly["out"][q]) for q in QUANTILES]},
        "evaluation": {"timing": report, "weekly_in": weekly_report["in"], "weekly_out": weekly_report["out"]},
    }
    os.makedirs(os.path.join(ROOT, "ml"), exist_ok=True)
    write_js("cashflow-model.js", "SAHAY_CASHFLOW_MODEL", model)

    # --- Parity vectors for the JavaScript runtime -----------------------------------------
    vr = random.Random(SEED + 3)
    Xv, _, _ = timing_rows(test_shops[:6], pop, vr)
    idx = vr.sample(range(len(Xv)), 40)
    raw = {q: timing[q].predict(Xv[idx]).tolist() for q in QUANTILES}
    Xw, _, _, _ = weekly_rows(test_shops[:4], "in", vr)
    widx = vr.sample(range(len(Xw)), 30)
    wraw = {q: weekly["in"][q].predict(Xw[widx]).tolist() for q in QUANTILES}
    with open(os.path.join(ROOT, "tests", "fixtures", "ml-vectors.json"), "w") as f:
        json.dump({"timing": {"x": Xv[idx].tolist(), "raw": [raw[q] for q in QUANTILES]},
                   "weekly_in": {"x": Xw[widx].tolist(), "raw": [wraw[q] for q in QUANTILES]}}, f)

    # --- Demo shop (snapshot-shaped, day offsets relative to "today") ------------------------
    demo = make_demo_shop(random.Random(SEED + 4))
    write_js("demo-shop.js", "SAHAY_CASHFLOW_DEMO", demo)
    print("wrote model", os.path.getsize(os.path.join(ROOT, "ml", "cashflow-model.js")), "bytes")


def write_js(name, global_name, data):
    """Script files load in hosted pages and the file:// preview alike; Node tests read them too."""
    body = json.dumps(data, separators=(",", ":"))
    with open(os.path.join(ROOT, "ml", name), "w") as f:
        f.write("// Generated by tooling/ml/train_cashflow.py. Synthetic training data only; do not edit.\n")
        f.write("(typeof window!=='undefined'?window:globalThis).%s=%s;\n" % (global_name, body))


def make_demo_shop(rng):
    """26 weeks of history ending today (offset 0). Postings use day offsets; the browser converts them."""
    shop = make_shop(rng, weeks=40)
    end = 26 * 7  # forecast date = day 182 of the generated timeline
    names_c = ["Meera Stores", "Hira Stores", "Gupta & Co", "Sharma Kirana", "Patel Provisions", "Joshi Traders",
               "Lakshmi General", "Rao Mart", "Khan Bakery", "Singh Dairy", "Verma Sweets", "Iyer Foods"]
    names_s = ["Gupta Traders", "Mumbai Wholesale", "Shree Distributors", "Annapurna Oils", "Balaji Supplies"]
    parties = [{"id": c["id"], "name": names_c[i % len(names_c)], "kind": "customer"} for i, c in enumerate(shop["customers"])]
    parties += [{"id": s["id"], "name": names_s[i % len(names_s)], "kind": "supplier"} for i, s in enumerate(shop["suppliers"])]
    postings, payment_dates, n = [], [], 0

    def pid():
        nonlocal n
        n += 1
        return "demo-%05d" % n

    for doc in shop["docs"]:
        if doc["issue"] >= end:
            continue
        doc_id = pid()
        postings.append({"id": doc_id, "kind": doc["kind"], "party_id": doc["party"], "amount": doc["amount"],
                         "day": doc["issue"] - end})
        if doc["due"] is not None:
            payment_dates.append({"posting_id": doc_id, "due_date_day": doc["due"] - end})
        for day, amount in doc["payments"]:
            if day < end:
                postings.append({"id": pid(), "kind": "receipt" if doc["kind"] == "sale" else "payment",
                                 "source_id": doc_id, "amount": int(amount), "day": day - end})
    start_week = (end // 7) - 26
    for day in range(start_week * 7, end):
        if shop["cash_in"][day] > 0:
            sid = pid()
            postings.append({"id": sid, "kind": "sale", "party_id": None, "amount": int(shop["cash_in"][day]), "day": day - end})
            postings.append({"id": pid(), "kind": "receipt", "source_id": sid, "amount": int(shop["cash_in"][day]), "day": day - end})
        if shop["cash_out"][day] > 0:
            postings.append({"id": pid(), "kind": "expense", "amount": int(shop["cash_out"][day]), "day": day - end})
    actual = {"weekly_in": [sum(shop["cash_in"][end + 7 * w:end + 7 * (w + 1)]) for w in range(13)],
              "weekly_out": [sum(shop["cash_out"][end + 7 * w:end + 7 * (w + 1)]) for w in range(13)]}
    return {"label": "Synthetic demo shop — fictional records generated for the model demonstration",
            "opening_balance": int(sum(shop["cash_in"][:end]) * 0.06), "parties": parties,
            "postings": postings, "payment_dates": payment_dates, "actual_future": actual}


if __name__ == "__main__":
    main()
