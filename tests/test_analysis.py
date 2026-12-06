import math
import pytest
from analytics_lab import abtest, countries, dogs


@pytest.fixture(scope="module")
def ab():
    df, log = abtest.load_clean()
    return df, log, abtest.summary(df)


def test_cleaning_matches_original_notebook(ab):
    _, log, _ = ab
    assert log == {"raw_rows": 294478, "mismatched_rows": 3893, "duplicate_users": 1, "clean_rows": 290584}


def test_group_rates(ab):
    s = ab[2]
    assert s["control"]["n"] == 145274 and s["treatment"]["n"] == 145310
    assert s["control"]["rate"] == pytest.approx(0.120386, abs=1e-6)
    assert s["treatment"]["rate"] == pytest.approx(0.118808, abs=1e-6)
    assert s["observed_diff"] < 0  # new page converted worse


def test_ztest_matches_original(ab):
    s = ab[2]
    z = abtest.ztest(s["control"]["conv"], s["control"]["n"], s["treatment"]["conv"], s["treatment"]["n"])
    assert z["z"] == pytest.approx(-1.3109, abs=1e-3)
    assert z["p_one_sided"] == pytest.approx(0.9051, abs=1e-3)
    assert z["p_two_sided"] == pytest.approx(0.1899, abs=1e-3)


def test_simulation_uses_real_observed_difference(ab):
    """Regression test for the original 0.4537 error (simulated difference used as 'observed')."""
    s = ab[2]
    sim = abtest.null_simulation(s["control"]["n"], s["treatment"]["n"], s["overall_rate"], s["observed_diff"])
    assert sim["p_one_sided"] == pytest.approx(0.905, abs=0.02)
    assert abs(sim["p_one_sided"] - 0.4537) > 0.3


def test_logit_matches_original(ab):
    r = abtest.logit(ab[0])
    assert r["ab_page"]["p"] == pytest.approx(0.19, abs=0.005)
    rc = abtest.logit(ab[0], with_country=True)
    assert rc["UK"]["p"] == pytest.approx(0.07, abs=0.01)


def test_power_functions_are_consistent():
    n = abtest.sample_size(0.12, 0.01)
    assert abtest.min_detectable_effect(0.12, n) == pytest.approx(0.01, rel=0.05)


def test_countries_panel_shape():
    p = countries.load_panel()
    assert p.country.nunique() == 187 and p.year.min() == 2000 and p.year.max() == 2013
    u = p[(p.country == "Uzbekistan") & (p.year == 2013)].iloc[0]
    assert u.life_expectancy_years == pytest.approx(69.4)


def test_dogs_master():
    d = dogs.load()
    assert len(d) == 1971
    assert set(dogs.rating_outliers(d).rating) == {7.5, 177.6, 42.0}
    assert dogs.favorite_retweet_fit(d)["r2"] == pytest.approx(0.834, abs=0.005)
