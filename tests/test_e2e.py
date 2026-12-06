"""Browser tests with the two live APIs replaced by mocks that follow their documented response shapes.

These prove the app's logic end to end (parsing, charts, errors, fallbacks). They do NOT prove the real
servers are reachable: the in-page Feed status pills show that when you open the deployed site.
"""
import functools, http.server, json, math, re, threading
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlparse, parse_qs
import pytest

pw = pytest.importorskip("playwright.sync_api")
SITE = Path(__file__).resolve().parent.parent / "site"
THIS_YEAR = date.today().year

COUNTRIES = [("UZB", "UZ", "Uzbekistan"), ("USA", "US", "United States"), ("GBR", "GB", "United Kingdom"), ("CHN", "CN", "China"),
             ("KAZ", "KZ", "Kazakhstan"), ("NOR", "NO", "Norway"), ("DEU", "DE", "Germany"), ("FRA", "FR", "France"), ("IND", "IN", "India"),
             ("BRA", "BR", "Brazil"), ("JPN", "JP", "Japan"), ("KEN", "KE", "Kenya"), ("TUR", "TR", "Turkiye")]


def wb_country_list():
    rows = [{"id": c, "iso2Code": i, "name": n, "region": {"value": "Europe & Central Asia"}, "incomeLevel": {"value": "High income"}} for c, i, n in COUNTRIES]
    for gid, gname in [("WLD", "World"), ("HIC", "High income"), ("LMC", "Lower middle income"), ("ARB", "Arab World")]:
        rows.append({"id": gid, "iso2Code": "1W", "name": gname, "region": {"value": "Aggregates"}, "incomeLevel": {"value": "Aggregates"}})
    return [{"page": 1, "pages": 1, "total": len(rows)}, rows]


def wb_series(url):
    path = urlparse(url).path; q = parse_qs(urlparse(url).query)
    codes = path.split("/country/")[1].split("/")[0]
    if codes == "all":  # one year (date=YYYY) or latest (mrnev=1) for every country
        base = 70 if "LE00" in path else 20000; yr = (q.get("date") or ["2022"])[0]
        rows = [{"country": {"id": i, "value": n}, "countryiso3code": c, "date": yr, "value": base + k * (2 if "LE00" in path else 3000)} for k, (c, i, n) in enumerate(COUNTRIES)]
        return [{"page": 1}, rows]
    rows = []
    for k, code in enumerate(codes.split(";")):
        n = next((n for c, i, n in COUNTRIES if c == code), code)
        for y in range(1990, THIS_YEAR):
            v = None if y > 2022 else 60 + k + 0.2 * (y - 1990)
            rows.append({"country": {"id": code[:2], "value": n}, "countryiso3code": code, "date": str(y), "value": v})
    return [{"page": 1}, rows]


def gistemp_csv():
    lines = ["Source,Year,Mean"]
    for y in range(1880, THIS_YEAR):
        lines.append(f"GCAG,{y},{0.01 * (y - 1950):.3f}")
        lines.append(f"GISTEMP,{y},{0.02 * (y - 1950) - 0.1:.3f}")  # 0.20 degrees per decade
    return "\n".join(lines)


SLOPE = 0.04  # degrees per year, the truth the app must recover
def om_archive(url):
    q = parse_qs(urlparse(url).query); s = date.fromisoformat(q["start_date"][0]); e = date.fromisoformat(q["end_date"][0])
    times, vals, d = [], [], s
    while d <= e:
        times.append(d.isoformat()); vals.append(round(10 + SLOPE * (d.year - 1950) + 8 * math.sin(2 * math.pi * d.timetuple().tm_yday / 365.25), 2)); d += timedelta(1)
    return {"latitude": 41.3, "longitude": 69.2, "daily_units": {"temperature_2m_mean": "°C"}, "daily": {"time": times, "temperature_2m_mean": vals}}


def om_forecast():
    days = [(date.today() + timedelta(i)).isoformat() for i in range(7)]
    return {"timezone": "Asia/Tashkent", "current_units": {}, "current": {"time": days[0] + "T12:00", "temperature_2m": 18.4, "apparent_temperature": 17.0, "relative_humidity_2m": 41, "wind_speed_10m": 9.2, "weather_code": 2},
            "daily": {"time": days, "weather_code": [0, 1, 2, 3, 61, 0, 1], "temperature_2m_max": [22, 23, 21, 19, 17, 20, 22], "temperature_2m_min": [9, 10, 8, 7, 6, 8, 9], "precipitation_sum": [0, 0, 0, 0, 3.2, 0, 0]}}


def install_mocks(page, fail=()):
    def handle(route):
        url = route.request.url
        if any(f in url for f in fail): return route.abort()
        h = {"access-control-allow-origin": "*", "content-type": "application/json"}
        if "api.worldbank.org" in url:
            body = wb_country_list() if re.search(r"/v2/country\?", url) else wb_series(url)
        elif "geocoding-api" in url:
            name = parse_qs(urlparse(url).query)["name"][0]
            body = {"results": [{"name": "Samarkand", "country": "Uzbekistan", "admin1": "Samarqand", "latitude": 39.65, "longitude": 66.96, "timezone": "Asia/Samarkand"}]} if name.lower().startswith("samar") else {"generationtime_ms": 0.1}
        elif "archive-api" in url: body = om_archive(url)
        elif "api.open-meteo.com" in url: body = om_forecast()
        elif "raw.githubusercontent.com" in url:
            return route.fulfill(status=200, headers={"access-control-allow-origin": "*", "content-type": "text/plain"}, body=gistemp_csv())
        else: return route.continue_()
        route.fulfill(status=200, headers=h, body=json.dumps(body))
    page.route(re.compile(r"https://(api\.worldbank\.org|raw\.githubusercontent\.com|geocoding-api\.open-meteo\.com|archive-api\.open-meteo\.com|api\.open-meteo\.com)/.*"), handle)


@pytest.fixture(scope="module")
def base():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(SITE))
    handler.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler); threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}/index.html"
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as p:
        b = p.chromium.launch(); yield b; b.close()


@pytest.fixture()
def page(browser):
    ctx = browser.new_context(viewport={"width": 1200, "height": 900}); pg = ctx.new_page()
    pg.errors = []; pg.on("pageerror", lambda e: pg.errors.append(str(e)))
    yield pg
    assert not pg.errors, pg.errors
    ctx.close()


def test_countries_live_flow(page, base):
    install_mocks(page); page.goto(base + "#/countries")
    page.wait_for_selector("#line"); assert "live" in page.inner_text("#status")
    opts = page.eval_on_selector_all("#clist option", "els => els.map(e => e.value)")
    assert "Germany" in opts and "World" in opts and "High income" in opts and "Arab World" not in opts  # useful groups only
    assert page.locator("#chips .chip").count() == 6 and "Uzbekistan" in page.inner_text("tbody") and "High income" in page.inner_text("tbody")
    page.fill("#add", "Germany"); page.dispatch_event("#add", "change"); page.wait_for_function("document.querySelectorAll('#chips .chip').length==7")
    page.locator("#chips .chip button").first.click(); page.wait_for_function("document.querySelectorAll('#chips .chip').length==6")
    page.wait_for_selector("#sfit:not([hidden])"); assert "strong" in page.inner_text("#sfit") and "countries in" in page.inner_text("#sfit")
    page.select_option("#ind", index=3); page.wait_for_selector("#line"); page.wait_for_selector("#sc")
    assert page.locator("#sc").is_visible()


def test_countries_falls_back_to_snapshot_when_feed_down(page, base):
    install_mocks(page, fail=("api.worldbank.org",)); page.goto(base + "#/countries")
    page.wait_for_selector("text=saved snapshot", timeout=30000); page.wait_for_selector("#line")
    assert "Uzbekistan" in page.inner_text("tbody")


def test_weather_recovers_true_rates_and_compares_with_world(page, base):
    install_mocks(page); page.goto(base + "#/weather")
    page.wait_for_selector("#hc", timeout=30000); page.wait_for_selector(".now")
    text = page.inner_text("#hist")
    assert "Tashkent is warming 2.0 times as fast as the world" in text, text[:600]  # 0.40 vs 0.20 per decade
    assert "+0.40 °C" in text and "+0.20 °C" in text and "World (NASA)" in text and "2010s" in text
    page.click("[data-s=ma20]"); page.wait_for_selector("#hc"); page.click("[data-s=abs]"); page.wait_for_selector("text=Real annual mean temperatures")
    page.fill("#q", "Samarkand"); page.click("button[type=submit]"); page.click(".picklist button")
    page.wait_for_function("document.querySelectorAll('.place').length==2")
    page.fill("#q", "zzzz"); page.click("button[type=submit]"); page.wait_for_selector("text=No place found")


def test_weather_degrades_gracefully_when_feeds_fail(page, base):
    install_mocks(page, fail=("archive-api",)); page.goto(base + "#/weather")
    page.wait_for_selector("#hist .banner.error", timeout=40000); assert page.query_selector(".place .now")  # forecast still works


def test_weather_without_global_line_still_shows_place(page, base):
    install_mocks(page, fail=("raw.githubusercontent.com",)); page.goto(base + "#/weather")
    page.wait_for_selector("#hc", timeout=30000); assert "global comparison line could not be loaded" in page.inner_text("#hist")


def test_ab_real_example_and_corrected_p(page, base):
    install_mocks(page); page.goto(base + "#/ab-test"); page.wait_for_selector(".readout2")
    assert "0.1899" in page.inner_text(".readout2") and "No evidence" in page.inner_text(".verdict-box")
    page.select_option("#alt", "greater"); assert "0.9051" in page.inner_text(".readout2")


def test_ab_cleaning_and_regression_with_covariate(page, base, tmp_path):
    rows = ["user_id,group,landing_page,converted,country"]; uid = 0
    for g, pg, c, n, k in [("control", "old_page", "US", 500, 60), ("control", "old_page", "UK", 500, 50), ("treatment", "new_page", "US", 500, 62), ("treatment", "new_page", "UK", 500, 49)]:
        for i in range(n): uid += 1; rows.append(f"{uid},{g},{pg},{1 if i < k else 0},{c}")
    rows += ["9001,control,new_page,1,US", "9002,treatment,old_page,0,UK", "1,control,old_page,0,US"]  # 2 mismatches, 1 repeat visitor
    f = tmp_path / "exp.csv"; f.write_text("\n".join(rows))
    install_mocks(page); page.goto(base + "#/ab-test"); page.click("[data-tab=csv]"); page.set_input_files("#file", str(f))
    page.wait_for_selector(".readout2"); page.select_option("#xcol", label="country"); page.wait_for_selector("text=Adjusted for country")
    txt = page.inner_text("#res"); assert "2 removed because the page shown did not match" in txt and "1 repeat visitors removed" in txt and "country: US" in txt


def test_ab_counts_mode_shows_original_logit_context(page, base):
    install_mocks(page); page.goto(base + "#/ab-test"); page.wait_for_selector(".readout2")
    t = page.inner_text("#res"); assert "Logistic regression" in t and "adding country gave p = 0.19" in t


def test_dogs_original_analysis(page, base):
    install_mocks(page); page.goto(base + "#/dogs"); page.wait_for_selector("#c-fr"); page.wait_for_selector("#t-stage table")
    t = page.inner_text("#out"); assert "1,971" in t and "do differ" in t and "2,356 tweets" in page.text_content("#out")
    assert page.locator("#c-time").count() == 1 and page.locator("#c-src").count() == 1


def test_dogs_rejects_wrong_csv(page, base, tmp_path):
    f = tmp_path / "x.csv"; f.write_text("a,b\n1,2\n3,4\n")
    install_mocks(page); page.goto(base + "#/dogs"); page.wait_for_selector("#c-fr"); page.set_input_files("#file", str(f))
    page.wait_for_selector("#msg .banner.error"); assert "favorite_count" in page.inner_text("#msg")


def test_loans_upload_rebuilds_charts(page, base, tmp_path):
    import random; random.seed(1); grades = ["AA", "A", "B", "C", "D", "E", "HR"]; incs = ["$25,000-49,999", "$50,000-74,999", "$100,000+", "$1-24,999"]
    rows = ["ListingKey,LoanOriginalAmount,CreditGrade,ProsperRating (Alpha),ProsperScore,IncomeRange,Term,BorrowerAPR,LoanOriginationQuarter,Investors,DebtToIncomeRatio,Other"]
    for i in range(3000):
        amt = random.choice([2000, 4000, 5000, 10000, 15000]); rows.append(f"k{i},{amt},{random.choice(grades)},,{random.randint(1,11)},\"{random.choice(incs)}\",{random.choice([12,36,60])},{0.35 - amt / 100000:.4f},Q{random.randint(1,4)} 2013,{random.randint(1,300)},0.2,x")
    f = tmp_path / "prosper.csv"; f.write_text("\n".join(rows))
    install_mocks(page); page.goto(base + "#/loans"); page.set_input_files("#file", str(f))
    page.wait_for_selector("#c-apr", timeout=30000); t = page.inner_text("#out")
    assert "3,000 loans" in t and "Larger loans carry lower rates" in t and "months" in t


def test_ab_csv_upload_and_srm_warning(page, base, tmp_path):
    rows = ["group,converted"] + ["control,1"] * 120 + ["control,0"] * 880 + ["treatment,1"] * 90 + ["treatment,0"] * 410
    f = tmp_path / "exp.csv"; f.write_text("\n".join(rows))
    install_mocks(page); page.goto(base + "#/ab-test"); page.click("[data-tab=csv]"); page.set_input_files("#file", str(f))
    page.wait_for_selector(".readout2"); txt = page.inner_text("#res")
    assert "1,000" in txt and "500" in txt and "Do not trust" in txt  # 1000 vs 500 breaks a 50/50 plan


def test_explorer_sample(page, base):
    install_mocks(page); page.goto(base + "#/explore"); page.click("#sample"); page.wait_for_selector("#findings li", timeout=15000)
    assert "1,971 rows" in page.inner_text("#body") and page.locator("#c-time").count() == 1
