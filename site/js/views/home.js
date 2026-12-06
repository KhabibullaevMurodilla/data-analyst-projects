export async function mount(root) {
  root.innerHTML = `
  <h1>Five data projects, now interactive and fed with live data.</h1>
  <p class="lede">The same questions as my original analyses, rebuilt so you can change the inputs, load your own data, and see the numbers update. Where a free live data source exists, the page uses it.</p>
  <ul class="row-list">
   <li><a class="t" href="#/ab-test">A/B test</a><div><span class="tag">Your data</span><p>Did the new landing page convert better? Cleaning, z-test, simulation, logistic regression and a sample-size plan. Starts with 290,584 real visitors; load your own experiment.</p></div></li>
   <li><a class="t" href="#/countries">Countries</a><div><span class="tag live">Live: World Bank</span><p>Life expectancy, income, jobs and inequality for Uzbekistan against any countries and income groups, with a scatter of any two indicators.</p></div></li>
   <li><a class="t" href="#/dogs">WeRateDogs</a><div><span class="tag">Archive + your CSV</span><p>Popularity growth, ratings by dog stage, favorites against retweets, breeds and the top tweets. The Twitter API is no longer free, so this uses the saved archive.</p></div></li>
   <li><a class="t" href="#/loans">Prosper loans</a><div><span class="tag">Your data</span><p>Loan sizes, investor stakes, credit grades by income, terms and rates. Load the Prosper file and every chart rebuilds.</p></div></li>
   <li><a class="t" href="#/weather">Weather trends</a><div><span class="tag live">Live: Open-Meteo + NASA</span><p>Is Tashkent, or any place you pick, warming faster than the world? Live history, moving averages and decade-by-decade change, plus today’s forecast.</p></div></li>
   <li><a class="t" href="#/explore">Your CSV</a><div><span class="tag">Your data</span><p>Drop in any spreadsheet export for a column check, trends, group comparisons and plain-English findings.</p></div></li>
  </ul>
  <section><h2>Why trust the numbers</h2>
   <p>Statistics are checked against Python’s scipy and statsmodels in automated tests, and each page reports uncertainty instead of hiding it. The status lights at the top show whether each live feed answered. <a href="#/about">The About page lists what changed from the original coursework, including a corrected p-value.</a></p></section>`;
}
