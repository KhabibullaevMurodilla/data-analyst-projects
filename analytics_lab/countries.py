"""Gapminder-style country indicators (wide CSV -> tidy panel)."""
import pandas as pd
from . import RAW

INDICATORS = {
    "life_expectancy_years": "Life expectancy (years)",
    "gnipercapita_ppp_current_international": "GNI per capita (PPP $)",
    "hdi_human_development_index": "Human development index",
    "total_gdp_ppp_inflation_adjusted": "Total GDP (PPP, inflation-adjusted $)",
    "aged_15plus_employment_rate_percent": "Employment rate, 15+ (%)",
    "gini": "Gini index",
}
YEARS = range(2000, 2014)


def load_wide(name: str) -> pd.DataFrame:
    df = pd.read_csv(RAW / "countries" / f"{name}.csv")
    df = df.drop_duplicates("country").set_index("country")
    df.columns = df.columns.astype(int)
    return df


def load_panel() -> pd.DataFrame:
    frames = []
    for key in INDICATORS:
        w = load_wide(key)
        cols = [y for y in YEARS if y in w.columns]
        long = w[cols].stack().rename(key)
        frames.append(long)
    panel = pd.concat(frames, axis=1)
    spine = load_wide('life_expectancy_years').index  # 187 countries with life-expectancy data
    full = pd.MultiIndex.from_product([spine, list(YEARS)])
    panel = panel.reindex(full)
    panel.index.names = ["country", "year"]
    return panel.reset_index()


def quality(panel: pd.DataFrame) -> dict:
    raw_gini = pd.read_csv(RAW / "countries" / "gini.csv")
    return {
        "countries": int(panel.country.nunique()),
        "gini_countries_outside_panel": int((~raw_gini.country.isin(panel.country.unique())).sum()),
        "coverage": {k: float(panel[k].notna().mean()) for k in INDICATORS},
    }
