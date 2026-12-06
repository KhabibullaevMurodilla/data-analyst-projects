import {$, esc, fmt, chart, banner, spinner, ago, PALETTE, sign} from '../ui.js';
import {geocode, forecast, historyCached, WMO} from '../feeds/openmeteo.js';
import {loadGlobal} from '../feeds/globaltemp.js';
import {movingAverage, ols, mean} from '../lib/stats.js';
import {store} from '../lib/net.js';

const QUICK = [{name: 'Tashkent', country: 'Uzbekistan', lat: 41.2995, lon: 69.2401}];
const keyOf = p => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
const GLOBAL_COLOUR = '#E5A100';
export const DECADES = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];

/** Turn annual place means into anomalies against that place's 1951-1980 average. */
export function toAnomaly(annual) {
  const base = annual.filter(r => r.year >= 1951 && r.year <= 1980).map(r => r.mean);
  if (base.length < 25) return null;
  const b = mean(base); return annual.map(r => ({year: r.year, value: r.mean - b}));
}
export function decadeMeans(series) { // [{year,value}] -> {1950: v, ...} only for decades with all 10 years
  const out = {}; for (const d of DECADES) { const ys = series.filter(r => r.year >= d && r.year < d + 10); if (ys.length === 10) out[d] = mean(ys.map(r => r.value)); }
  return out;
}

export async function mount(root) {
  let places = (store.get('weather-places') || QUICK).slice(0, 3), smooth = 'ma5', seq = 0;
  root.innerHTML = `<h1>Weather trends: your place against the world</h1>
  <p class="lede">Is it warming faster here than across the planet? Pick any place. The page pulls live temperature history for it, lines it up with the global record from NASA, and smooths the noise with moving averages.</p>
  <form id="sf" class="ctl" role="search"><label>Find a place<input id="q" placeholder="City or town, e.g. Samarkand" autocomplete="off"></label><button type="submit">Add place</button></form>
  <div id="results"></div><div class="chips" id="chips" aria-label="Places"></div>
  <div id="hist"></div>
  <h2>Now</h2><div id="now" class="places"></div>
  <p class="muted" id="foot">Place weather and history: Open-Meteo (ERA5 reanalysis, CC BY 4.0, free for non-commercial use). Global line: NASA GISTEMP, via the open datasets/global-temp mirror.</p>`;
  const save = () => store.set('weather-places', places);
  const chips = () => { const el = $('#chips', root); el.innerHTML = ''; places.forEach((p, i) => { const s = document.createElement('span'); s.className = 'chip'; s.innerHTML = `<i class="dot" style="background:${PALETTE[i]}"></i>${esc(p.name)}, ${esc(p.country || '')}`;
    const b = document.createElement('button'); b.className = 'x'; b.type = 'button'; b.textContent = '×'; b.setAttribute('aria-label', 'Remove ' + p.name); b.onclick = () => { places.splice(i, 1); save(); chips(); refresh(); }; s.append(b); el.append(s); }); };
  $('#sf', root).onsubmit = async e => {
    e.preventDefault(); const q = $('#q', root).value, out = $('#results', root);
    if (q.trim().length < 2) { out.innerHTML = banner('info', 'Type at least two letters.'); return; }
    out.innerHTML = spinner('Searching');
    try {
      const r = await geocode(q);
      out.innerHTML = r.length ? `<ul class="picklist" aria-label="Search results">${r.map((p, i) => `<li><button type="button" class="ghost" data-i="${i}">${esc(p.name)}${p.admin ? ', ' + esc(p.admin) : ''}, ${esc(p.country || '')}</button></li>`).join('')}</ul>` : banner('info', `No place found for “${esc(q)}”. Check the spelling or try a larger nearby town.`);
      out.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const p = r[+b.dataset.i]; if (places.length >= 3) places.shift(); if (!places.some(x => keyOf(x) === keyOf(p))) places.push(p); out.innerHTML = ''; $('#q', root).value = ''; save(); chips(); refresh(); });
    } catch (err) { out.innerHTML = banner('error', esc(err.message)); }
  };
  async function refresh() {
    const my = ++seq, nowEl = $('#now', root), histEl = $('#hist', root);
    if (!places.length) { nowEl.innerHTML = ''; histEl.innerHTML = banner('info', 'Add a place to begin.'); return; }
    histEl.innerHTML = spinner('Loading 75 years of history'); nowEl.innerHTML = places.map(() => '<section class="place">' + spinner('Loading forecast') + '</section>').join('');
    const [fc, hs, gl] = await Promise.all([
      Promise.allSettled(places.map(p => forecast(p.lat, p.lon))), Promise.allSettled(places.map(p => historyCached(p.lat, p.lon))), loadGlobal().then(v => ({ok: v}), e => ({err: e}))]);
    if (my !== seq) return;
    nowEl.innerHTML = places.map((p, i) => placeCard(p, i, fc[i])).join('');
    nowEl.querySelectorAll('[data-retry]').forEach(b => b.onclick = refresh);
    drawHistory(histEl, hs, gl);
  }
  function placeCard(p, i, r) {
    const head = `<h2><i class="dot" style="background:${PALETTE[i]}"></i>${esc(p.name)}<small>${esc(p.country || '')}</small></h2>`;
    if (r.status === 'rejected') return `<section class="place">${head}${banner('error', esc(r.reason.message), true)}</section>`;
    const f = r.value, c = f.current, d = f.daily;
    const days = d.time.map((t, k) => `<li><b>${new Date(t + 'T12:00').toLocaleDateString('en-GB', {weekday: 'short'})}</b><span>${esc(WMO[d.weather_code[k]] || '')}</span><span>${Math.round(d.temperature_2m_max[k])}° / ${Math.round(d.temperature_2m_min[k])}°</span><span class="muted">${d.precipitation_sum[k] ? fmt(d.precipitation_sum[k], 1) + ' mm' : 'dry'}</span></li>`).join('');
    return `<section class="place">${head}${f.fromCache ? banner('warn', `Saved forecast from ${ago(f.cachedAt)}.`) : ''}
      <p class="now"><b>${Math.round(c.temperature_2m)}°C</b> ${esc(WMO[c.weather_code] || '')}</p>
      <p class="muted">Feels like ${Math.round(c.apparent_temperature)}°C, humidity ${Math.round(c.relative_humidity_2m)}%, wind ${Math.round(c.wind_speed_10m)} km/h. Local time ${esc(c.time.replace('T', ' '))}.</p>
      <ul class="days">${days}</ul></section>`;
  }
  function drawHistory(el, hs, gl) {
    const ok = hs.map((h, i) => ({p: places[i], i, h})).filter(x => x.h.status === 'fulfilled'), bad = hs.map((h, i) => ({p: places[i], h})).filter(x => x.h.status === 'rejected');
    const errs = bad.map(x => banner('error', `${esc(x.p.name)}: ${esc(x.h.reason.message)}`, true)).join('');
    if (!ok.length) { el.innerHTML = errs; el.querySelectorAll('[data-retry]').forEach(b => b.onclick = refresh); return; }
    const glob = gl.ok ? gl.ok.series.map(r => ({year: r.year, value: r.anomaly})) : null;
    const lastYear = Math.max(...ok.map(x => x.h.value.annual.at(-1).year));
    const rows = ok.map(({p, i, h}) => { const anom = toAnomaly(h.value.annual); return anom ? {p, i, anom, abs: h.value.annual, cached: h.value.fromCache, stale: h.value.stale} : null; }).filter(Boolean);
    if (!rows.length) { el.innerHTML = errs + banner('error', 'These places do not have enough history from 1951 to 1980 to compute a baseline.'); return; }
    const years = []; for (let y = 1950; y <= lastYear; y++) years.push(y);
    const gsl = glob ? glob.filter(r => r.year <= lastYear) : null;
    const mkSeries = (s, kind) => { const m = Object.fromEntries(s.map(r => [r.year, r.value])), arr = years.map(y => m[y] ?? null); return kind === 'yearly' ? arr : movingAverage(arr, kind === 'ma5' ? 5 : kind === 'ma20' ? 20 : 10); };
    const fit = s => { const a = s.filter(r => r.year >= 1950); return ols(a.map(r => r.year), a.map(r => r.value)); };
    const gfit = gsl ? fit(gsl.filter(r => r.year >= 1950)) : null;
    const label = {yearly: 'Each year', ma5: '5-year moving average', ma10: '10-year moving average', ma20: '20-year moving average', abs: 'Actual temperature'};
    const datasets = [];
    if (smooth === 'abs') rows.forEach(r => { const m = Object.fromEntries(r.abs.map(x => [x.year, x.mean])); datasets.push({label: r.p.name, data: years.map(y => m[y] ?? null), borderColor: PALETTE[r.i], backgroundColor: PALETTE[r.i], borderWidth: 2, pointRadius: 0}); });
    else {
      rows.forEach(r => datasets.push({label: r.p.name, data: mkSeries(r.anom, smooth), borderColor: PALETTE[r.i], backgroundColor: PALETTE[r.i], borderWidth: 3, pointRadius: smooth === 'yearly' ? 2 : 0, tension: .2}));
      if (gsl) datasets.push({label: 'World (NASA)', data: mkSeries(gsl, smooth), borderColor: GLOBAL_COLOUR, backgroundColor: GLOBAL_COLOUR, borderWidth: 3, pointRadius: smooth === 'yearly' ? 2 : 0, tension: .2, borderDash: [8, 4]});
    }
    const tab = rows.map(r => { const f = fit(r.anom), ratio = gfit ? f.slope / gfit.slope : null; return `<tr><td><i class="dot" style="background:${PALETTE[r.i]}"></i>${esc(r.p.name)}</td><td>${sign(f.slope * 10, 2)} °C</td><td>${sign(f.ci[0] * 10, 2)} to ${sign(f.ci[1] * 10, 2)}</td><td>${ratio == null ? '–' : (ratio > 0 ? ratio.toFixed(1) + '×' : 'n/a')}</td></tr>`; }).join('')
      + (gfit ? `<tr><td><i class="dot" style="background:${GLOBAL_COLOUR}"></i>World (NASA)</td><td>${sign(gfit.slope * 10, 2)} °C</td><td>${sign(gfit.ci[0] * 10, 2)} to ${sign(gfit.ci[1] * 10, 2)}</td><td>1.0×</td></tr>` : '');
    const dm = rows.map(r => [r.p.name, decadeMeans(r.anom)]).concat(gsl ? [['World (NASA)', decadeMeans(gsl)]] : []);
    const decs = DECADES.filter(d => dm.some(([, m]) => m[d] != null));
    const dtab = `<div class="scroll"><table><caption class="sr">Average change by decade</caption><thead><tr><th>Change vs 1951–1980 (°C)</th>${decs.map(d => `<th>${d}s</th>`).join('')}</tr></thead><tbody>${dm.map(([n, m]) => `<tr><td>${esc(n)}</td>${decs.map(d => `<td>${m[d] == null ? '–' : sign(m[d], 2)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const first = rows[0], f0 = fit(first.anom), headline = gfit && f0.slope > 0 && gfit.slope > 0 ? `<b>${esc(first.p.name)} is warming ${(f0.slope / gfit.slope).toFixed(1)} times as fast as the world</b> (${sign(f0.slope * 10, 2)} against ${sign(gfit.slope * 10, 2)} °C per decade since 1950).` : '';
    el.innerHTML = `${errs}${gl.err ? banner('warn', 'The global comparison line could not be loaded: ' + esc(gl.err.message)) : ''}${rows.some(r => r.cached) ? banner('warn', 'Some history is your browser’s saved copy' + (rows.some(r => r.stale) ? ' because the feed could not be reached.' : '.')) : ''}
      ${headline ? `<div class="verdict-box good">${headline}</div>` : ''}
      <div class="tabs" role="tablist" aria-label="Smoothing">${Object.entries(label).map(([k, v]) => `<button role="tab" data-s="${k}" aria-selected="${k === smooth}">${v}</button>`).join('')}</div>
      <div class="chart tall"><canvas id="hc" role="img" aria-label="${label[smooth]} of temperature change for the chosen places and the world"></canvas></div>
      <p class="muted">${smooth === 'abs' ? 'Real annual mean temperatures of each place.' : 'Change from each place’s own 1951–1980 average, so places and the world can be compared on one scale. Moving averages are trailing, as in the original Excel analysis: each point averages the year and the years before it.'}</p>
      <h3>How fast is it warming?</h3>
      <table><caption class="sr">Warming rates</caption><thead><tr><th>Place</th><th>Trend per decade</th><th>95% range</th><th>Compared with world</th></tr></thead><tbody>${tab}</tbody></table>
      <h3>Decade by decade</h3>${dtab}
      <p class="muted">Years with under 95% of days are dropped, so partial years never bias a trend. The 95% range is a plain linear fit and neighbouring years are correlated, so treat it as indicative. Place history is ERA5 reanalysis, the world line is NASA GISTEMP.</p>`;
    el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { smooth = b.dataset.s; drawHistory(el, hs, gl); });
    el.querySelectorAll('[data-retry]').forEach(b => b.onclick = refresh);
    chart($('#hc', el), {type: 'line', data: {labels: years, datasets}, options: {responsive: true, maintainAspectRatio: false, interaction: {mode: 'index', intersect: false}, spanGaps: false,
      plugins: {legend: {position: 'bottom'}, tooltip: {callbacks: {label: c => `${c.dataset.label}: ${c.parsed.y == null ? '–' : (smooth === 'abs' ? fmt(c.parsed.y, 1) : sign(c.parsed.y, 2)) + ' °C'}`}}},
      scales: {y: {title: {display: true, text: smooth === 'abs' ? 'Annual mean temperature (°C)' : 'Change vs 1951–1980 (°C)'}}}}});
  }
  chips(); refresh();
}
