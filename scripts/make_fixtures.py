"""Reference values from scipy/statsmodels/numpy for the JavaScript tests. Run after changing stats."""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np, pandas as pd
from scipy import stats
from statsmodels.stats.proportion import proportions_ztest
from analytics_lab import abtest

out = {}
out["normCdf"] = [[z, float(stats.norm.cdf(z))] for z in [-6, -3.3, -2, -1.3109, -0.1, 0, 0.5, 1.96, 4]]
out["normInv"] = [[p, float(stats.norm.ppf(p))] for p in [1e-6, 0.001, 0.025, 0.2, 0.5, 0.8, 0.975, 0.999]]
cases = [(17489, 145274, 17264, 145310), (120, 1000, 150, 1000), (30, 400, 55, 420), (5, 90, 12, 85)]
out["twoProp"] = []
for x1, n1, x2, n2 in cases:
    z, p_two = proportions_ztest([x2, x1], [n2, n1])
    out["twoProp"].append({"in": [x1, n1, x2, n2], "z": float(z), "p_two": float(p_two), "p_greater": float(1 - stats.norm.cdf(z))})
out["sampleSize"] = [[b, l, abtest.sample_size(b, l)] for b, l in [(0.12, 0.01), (0.05, 0.005), (0.3, 0.02)]]
out["mde"] = [[b, n, abtest.min_detectable_effect(b, n)] for b, n in [(0.12, 145000), (0.05, 20000)]]
rng = np.random.default_rng(3)
x = np.arange(60.0); y = 0.03 * x + rng.normal(0, 1, 60)
r = stats.linregress(x, y)
out["ols"] = {"x": x.tolist(), "y": y.tolist(), "slope": float(r.slope), "intercept": float(r.intercept), "se": float(r.stderr), "r": float(r.rvalue)}
a = rng.lognormal(3, 1, 101)
out["quantile"] = {"a": a.tolist(), "q": {str(q): float(np.quantile(a, q)) for q in [0.025, 0.25, 0.5, 0.75, 0.975]}}
dates = pd.date_range("2018-01-01", "2021-06-30", freq="D"); vals = 10 + 8 * np.sin(np.arange(len(dates)) / 58.1) + rng.normal(0, 1, len(dates))
s = pd.Series(vals, index=dates).groupby(dates.year).agg(["mean", "count"])
out["annual"] = {"dates": [d.strftime("%Y-%m-%d") for d in dates], "values": vals.tolist(),
                 "expected": {int(y): float(m) for y, m, c in s.itertuples() if c / (366 if y % 4 == 0 else 365) >= 0.95}}
import statsmodels.api as sm
g = [rng.normal(1.0, 0.5, 40), rng.normal(1.2, 0.5, 35), rng.normal(1.1, 0.5, 30), np.round(rng.normal(1.3, 0.5, 25), 1)]
h = stats.kruskal(*g)
out["kruskal"] = {"groups": [x.tolist() for x in g], "H": float(h.statistic), "p": float(h.pvalue)}
out["chi2sf"] = [[x, k, float(stats.chi2.sf(x, k))] for x, k in [(0.5, 1), (3.84, 1), (12.0, 3), (40.0, 2), (7.0, 5)]]
n = 3000; grp = rng.integers(0, 2, n); ctry = rng.integers(0, 3, n); pr = 1 / (1 + np.exp(-(-2 + 0.1 * grp + 0.3 * (ctry == 1) - 0.2 * (ctry == 2)))); yv = (rng.random(n) < pr).astype(int)
Xl = np.column_stack([np.ones(n), grp, ctry == 1, ctry == 2]).astype(float); m = sm.Logit(yv, Xl).fit(disp=0)
out["logit"] = {"X": Xl.tolist(), "y": yv.tolist(), "coef": m.params.tolist(), "se": m.bse.tolist(), "p": m.pvalues.tolist()}
Path(__file__).resolve().parent.parent.joinpath("tests/fixtures/stats_cases.json").write_text(json.dumps(out))
print("ok", list(out["annual"]["expected"]))
