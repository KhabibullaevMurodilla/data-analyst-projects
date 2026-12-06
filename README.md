# Data Analyst Lab

Five data analysis projects as interactive tools that run in the browser, hosted as a static site on GitHub Pages.

<https://khabibullaevmurodilla.github.io/data-analyst-projects>

| Page | Live feed | Original analysis, now interactive |
|---|---|---|
| A/B test | none (your data) | Cleaning (mismatched pages, repeat visitors), z-test, simulation, logistic regression with optional adjustment, traffic-split check, sample-size plan. Load your own CSV. |
| Countries | World Bank API | Uzbekistan vs any countries and income groups, 9 indicators, scatter of any two indicators for any year. Saved Gapminder snapshot as offline fallback and for HDI. |
| WeRateDogs | none (Twitter API is paid) | Growth, favorites vs retweets (OLS), sources, ratings by stage (Kruskal-Wallis), breeds, top tweets. Saved archive or your own CSV. |
| Prosper loans | none | Load ProsperLoanData.csv: amounts, investor stakes, grades by income, terms, APR, quarters. |
| Weather | Open-Meteo + NASA GISTEMP | Any place vs the world: yearly, 5/10/20-year moving averages, decade table, warming rate vs world, plus forecast. |
| Your CSV | none | Generic explorer for any spreadsheet. |

Files you load never leave your browser. The only network calls go to the World Bank and Open-Meteo.

## Deploy to GitHub Pages

1. Create a GitHub repository and push this folder to the `main` branch.
2. In the repository: Settings, Pages, Build and deployment, Source: **GitHub Actions**.
3. The `deploy-pages` workflow publishes the `site/` folder. Your URL is `https://YOUR-USERNAME.github.io/REPO-NAME/`.
4. Open the site and look at the two status pills in the top right. Green means the live feed answered from your browser.

All links are relative, so it works under the repository sub-path.

## Develop and test

```bash
pip install -r requirements.txt && playwright install chromium
pytest -q                          # 3 layers, see below
python scripts/build_site.py       # regenerates site/data from data/raw
python -m http.server -d site 8000 # http://localhost:8000
```

Tests:
- **Python (`tests/test_analysis.py`)** reproduces the original coursework numbers.
- **JavaScript (`tests/js`)** checks every statistic against scipy, statsmodels and numpy reference values (`scripts/make_fixtures.py`), plus CSV and API parsing.
- **Browser (`tests/test_e2e.py`)** drives the real pages with the live APIs (World Bank, Open-Meteo, the GISTEMP mirror) replaced by mocks that follow their documented response shapes. These prove the app logic (including a recovered 0.40 °C/decade warming rate, error handling and the offline fallback). They cannot prove the real servers are reachable from your site; the status pills show that.

## Layout

- `site/` the app: `js/lib` (stats, CSV, network), `js/feeds` (World Bank, Open-Meteo), `js/views` (one per tool)
- `analytics_lab/` Python versions of the original analyses, used for the built-in A/B example, the offline snapshot and test references
- `data/raw/` original CSVs

## Corrections to the original coursework

- A/B simulation p-value was reported as 0.4537; the correct value is about 0.905 (one-sided). Guarded by a test.
- WeRateDogs: ratings do differ slightly by dog stage (Kruskal-Wallis p < 0.001, about 0.1 to 0.15 points).

## Licences and limits

- World Bank data: CC BY 4.0. NASA GISTEMP: public domain, via the datasets/global-temp mirror. Open-Meteo: data CC BY 4.0; the free API is for non-commercial use, so do not put ads or paid features on this site without a commercial key.
- Udacity-derived data in `data/raw/`: check the dataset licences before making the repository public.
- ERA5 reanalysis history is good for trends but is not a weather-station record.
