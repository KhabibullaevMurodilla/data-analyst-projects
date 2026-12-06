"""A/B test analysis: cleaning, z-test, simulation, logistic regression, power."""
import numpy as np
import pandas as pd
from scipy import stats
import statsmodels.api as sm
from statsmodels.stats.proportion import proportions_ztest
from . import RAW


def load_clean() -> tuple[pd.DataFrame, dict]:
    """Return the clean experiment table and a log of what was removed."""
    df = pd.read_csv(RAW / "ab" / "ab_data.csv")
    log = {"raw_rows": len(df)}
    bad = ((df.group == "treatment") & (df.landing_page != "new_page")) | (
        (df.group == "control") & (df.landing_page != "old_page"))
    log["mismatched_rows"] = int(bad.sum())
    df = df[~bad]
    log["duplicate_users"] = int(df.user_id.duplicated().sum())
    df = df.drop_duplicates("user_id", keep="first")
    log["clean_rows"] = len(df)
    return df.reset_index(drop=True), log


def summary(df: pd.DataFrame) -> dict:
    g = df.groupby("group").converted.agg(["sum", "count", "mean"])
    c, t = g.loc["control"], g.loc["treatment"]
    return {
        "control": {"n": int(c["count"]), "conv": int(c["sum"]), "rate": float(c["mean"])},
        "treatment": {"n": int(t["count"]), "conv": int(t["sum"]), "rate": float(t["mean"])},
        "overall_rate": float(df.converted.mean()),
        "observed_diff": float(t["mean"] - c["mean"]),
    }


def ztest(conv_c, n_c, conv_t, n_t) -> dict:
    """One-sided test, H1: treatment rate > control rate, plus a two-sided p."""
    z, p_two = proportions_ztest([conv_t, conv_c], [n_t, n_c])
    p_one = 1 - stats.norm.cdf(z)
    return {"z": float(z), "p_one_sided": float(p_one), "p_two_sided": float(p_two)}


def null_simulation(n_c, n_t, p_null, observed_diff, reps=10000, seed=42) -> dict:
    """Simulate both groups under H0 (same conversion rate) and compare."""
    rng = np.random.default_rng(seed)
    diffs = rng.binomial(n_t, p_null, reps) / n_t - rng.binomial(n_c, p_null, reps) / n_c
    return {"diffs": diffs, "p_one_sided": float((diffs >= observed_diff).mean())}


def logit(df: pd.DataFrame, with_country=False) -> dict:
    d = df.copy()
    d["intercept"] = 1
    d["ab_page"] = (d.group == "treatment").astype(int)
    cols = ["intercept", "ab_page"]
    if with_country:
        ctry = pd.read_csv(RAW / "ab" / "countries.csv")
        d = d.merge(ctry, on="user_id")
        d = d.join(pd.get_dummies(d.country, dtype=int))
        cols += ["UK", "US"]
    res = sm.Logit(d.converted, d[cols]).fit(disp=0)
    return {k: {"coef": float(res.params[k]), "p": float(res.pvalues[k])} for k in cols}


def min_detectable_effect(base_rate, n_per_group, alpha=0.05, power=0.8) -> float:
    """Smallest absolute lift detectable with a two-sided z-test."""
    za, zb = stats.norm.ppf(1 - alpha / 2), stats.norm.ppf(power)
    return float((za + zb) * np.sqrt(2 * base_rate * (1 - base_rate) / n_per_group))


def sample_size(base_rate, lift, alpha=0.05, power=0.8) -> int:
    za, zb = stats.norm.ppf(1 - alpha / 2), stats.norm.ppf(power)
    p2 = base_rate + lift
    var = base_rate * (1 - base_rate) + p2 * (1 - p2)
    return int(np.ceil((za + zb) ** 2 * var / lift ** 2))
