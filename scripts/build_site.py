"""Run every analysis and write the JSON the static site reads.

    python scripts/build_site.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import numpy as np

from analytics_lab import abtest, countries, dogs

OUT = Path(__file__).resolve().parent.parent / "site" / "data"
OUT.mkdir(parents=True, exist_ok=True)


def dump(name, obj):
    (OUT / f"{name}.json").write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False))


def build_ab():
    df, log = abtest.load_clean()
    s = abtest.summary(df)
    c, t = s["control"], s["treatment"]
    z = abtest.ztest(c["conv"], c["n"], t["conv"], t["n"])
    sim = abtest.null_simulation(c["n"], t["n"], s["overall_rate"], s["observed_diff"])
    counts, edges = np.histogram(sim["diffs"], bins=40)
    dump("ab", {
        "cleaning": log, "summary": s, "ztest": z,
        "simulation": {"p_one_sided": sim["p_one_sided"], "reps": 10000,
                       "counts": counts.tolist(), "edges": [round(float(e), 6) for e in edges]},
        "logit": abtest.logit(df), "logit_country": abtest.logit(df, True),
        "mde_at_this_n": abtest.min_detectable_effect(s["overall_rate"], c["n"]),
        "sample_for_1pt": abtest.sample_size(s["overall_rate"], 0.01),
    })


def build_countries():
    p = countries.load_panel()
    years = list(countries.YEARS)
    ind = {}
    for key, label in countries.INDICATORS.items():
        wide = p.pivot(index="country", columns="year", values=key)
        ind[key] = {"label": label,
                    "data": {c: [None if np.isnan(v) else round(float(v), 4) for v in row]
                             for c, row in zip(wide.index, wide.to_numpy())}}
    dump("countries", {"years": years, "indicators": ind, "quality": countries.quality(p)})


if __name__ == "__main__":
    build_ab(); build_countries()
    dogs.sample_csv(OUT / "sample-dogs.csv")
    print("wrote", sorted(p.name for p in OUT.iterdir()))
