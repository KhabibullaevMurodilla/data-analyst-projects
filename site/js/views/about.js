export async function mount(root) {
  root.innerHTML = `<h1>About</h1>
  <p class="lede">This started as five data analyst course projects. It is now one tested codebase.</p>
  <section><h2>What is live and what is not</h2>
  <ul class="row-list">
   <li><b>Countries</b><div>Live from the World Bank for 9 indicators and any country or income group. The original used Gapminder files (2000 to 2013); those remain only as an offline fallback and for the human development index, which the World Bank does not publish.</div></li>
   <li><b>Weather trends</b><div>Live place history and forecast from Open-Meteo, and NASA’s global record from an open GitHub mirror. The original compared absolute temperatures with Berkeley Earth data to 2013; both lines are now shown as change from 1951 to 1980 so any place can be compared with the world, and they run to last year.</div></li>
   <li><b>A/B test</b><div>Not a live feed by nature. It analyses any experiment you give it. The original data (290,584 visitors) is the built-in example.</div></li>
   <li><b>WeRateDogs</b><div>Not live: the Twitter/X API now costs money. It analyses the saved archive or any CSV with the same columns.</div></li>
   <li><b>Prosper loans</b><div>Not live: Prosper publishes no free feed. Load the original file to rebuild every chart.</div></li>
  </ul></section>
  <section><h2>Corrections</h2>
   <div class="note"><p>The original A/B write-up reported a simulation p-value of 0.4537. It compared the simulated differences against another simulated difference instead of the real one (−0.16 points). The correct value is about 0.905 (one-sided, “new page is better”), matching the z-test. The conclusion was right, the number was not.</p></div>
   <div class="note"><p>The original dog report said ratings do not differ by dog stage. A Kruskal-Wallis test finds small but real differences (about 0.1 to 0.15 points). Doggo and puppo tweets get about three times the favorites of unlabeled tweets.</p></div></section>
  <section><h2>Data and limits</h2>
  <ul><li><b>World Bank</b> indicators are published with a delay of one to two years, and some countries are missing years. Gaps are shown as gaps.</li>
  <li><b>Open-Meteo</b> history is ERA5 reanalysis (a model blended with observations), good for trends but not a replacement for a specific weather station. The service is free for non-commercial use.</li>
  <li>If a live feed cannot be reached, the status indicator at the top turns red. Countries falls back to a saved snapshot; Weather shows the last saved copy from your browser if it has one.</li>
  <li>Everything you load stays in your browser. The only network calls go to the two data providers above.</li></ul></section>`;
}
