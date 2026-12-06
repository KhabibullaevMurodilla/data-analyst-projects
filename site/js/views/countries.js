import {$, esc, fmt, chart, banner, spinner, ago, PALETTE, AMBER, sign} from '../ui.js';
import {INDICATORS, loadCountries, loadSeries, loadYear, loadSnapshot} from '../feeds/worldbank.js';
import {pearson, ols} from '../lib/stats.js';
import {store} from '../lib/net.js';

const DEFAULT_LIVE = ['UZB', 'USA', 'NOR', 'HIC', 'LMC', 'WLD'], DEFAULT_SNAP = ['Uzbekistan', 'United States', 'Norway', 'China', 'India'];

export async function mount(root) {
  root.innerHTML = `<h1>Countries: how Uzbekistan compares</h1>
  <p class="lede">Life expectancy, income, jobs and inequality over time, from the World Bank’s live data. Uzbekistan is the starting point. Add any country, or a group such as high-income countries or the world.</p>
  <div id="cx">${spinner('Loading country list')}</div>`;
  const cx = $('#cx', root);
  let mode = 'live', list, snap;
  try { list = await loadCountries(); }
  catch (e) {
    try { snap = await loadSnapshot(); list = {countries: snap.countries, groups: []}; mode = 'snapshot'; }
    catch { cx.innerHTML = banner('error', `The country list could not be loaded: ${esc(e.message)}`, true); cx.querySelector('[data-retry]').onclick = () => mount(root); return; }
  }
  const all = [...list.groups, ...list.countries], byCode = Object.fromEntries(all.map(c => [c.code, c]));
  const FOCUS = mode === 'live' ? 'UZB' : 'Uzbekistan', isGroup = c => !!byCode[c]?.group;
  const saved = store.get('countries-sel'), picked = new Set((saved?.mode === mode ? saved.codes : (mode === 'live' ? DEFAULT_LIVE : DEFAULT_SNAP)).filter(c => byCode[c]));
  const usable = i => mode === 'live' || INDICATORS[i].snap;
  let indIdx = Math.min(store.get('countries-ind') ?? 0, INDICATORS.length - 1); if (!usable(indIdx)) indIdx = 0;
  let seq = 0, snapForHDI = snap;
  const thisYear = new Date().getFullYear(), yrOptions = []; for (let y = thisYear - 2; y >= 2000; y--) yrOptions.push(y);
  const scIdx = INDICATORS.map((x, i) => i).filter(i => INDICATORS[i].id && usable(i) || (mode === 'snapshot' && INDICATORS[i].snap));
  const sx = {x: Math.max(0, scIdx.indexOf(1)) === -1 ? scIdx[0] : 1, y: 0}; // GNI on x, life expectancy on y

  cx.innerHTML = `
  ${mode === 'snapshot' ? banner('warn', 'The World Bank feed could not be reached, so this page shows a saved snapshot (Gapminder, 2000 to 2013). Reload to try the live feed again.') : ''}
  <div class="ctl"><label>Indicator<select id="ind">${INDICATORS.map((x, i) => `<option value="${i}" ${i === indIdx ? 'selected' : ''} ${usable(i) ? '' : 'disabled'}>${esc(x.label)}${x.snapOnly ? ' (to 2013)' : ''}${usable(i) ? '' : ' (live only)'}</option>`).join('')}</select></label>
   <label>Add a country or group<input id="add" list="clist" placeholder="Start typing a name" autocomplete="off"></label><datalist id="clist">${all.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist></div>
  <div class="chips" id="chips" aria-label="Selected countries"></div>
  <div id="out"></div>
  <section><h2>Does more income mean longer lives?</h2>
   <p>Every country in one year. Pick any two indicators and a year; the line shows the best straight-line fit.</p>
   <div class="ctl"><label>Across<select id="sx">${scIdx.map(i => `<option value="${i}" ${i === sx.x ? 'selected' : ''}>${esc(INDICATORS[i].label)}</option>`).join('')}</select></label>
   <label>Up<select id="sy">${scIdx.map(i => `<option value="${i}" ${i === sx.y ? 'selected' : ''}>${esc(INDICATORS[i].label)}</option>`).join('')}</select></label>
   <label>Year<select id="syr">${mode === 'live' ? yrOptions.map(y => `<option>${y}</option>`).join('') : snap.years.slice().reverse().map(y => `<option>${y}</option>`).join('')}</select></label>
   <label class="check"><input type="checkbox" id="slog" checked> Log scale across</label></div>
   <div id="scatter-wrap">${spinner('Loading all countries')}</div><p id="sfit" class="verdict-box neutral" hidden></p></section>
  <p class="muted" id="foot">${mode === 'live' ? 'Source: World Bank World Development Indicators (CC BY 4.0). Published with a lag of one to two years; gaps are shown as gaps. “High income”, “Lower middle income” and so on are World Bank country groups.' : 'Source: Gapminder snapshot.'}</p>`;
  const nameToCode = n => all.find(c => c.name.toLowerCase() === n.trim().toLowerCase())?.code;
  const nonFocus = () => [...picked].filter(x => x !== FOCUS);
  const colour = c => c === FOCUS ? AMBER : PALETTE[nonFocus().indexOf(c) % PALETTE.length];
  const persist = () => { store.set('countries-sel', {mode, codes: [...picked]}); store.set('countries-ind', indIdx); };
  function chips() {
    const el = $('#chips', cx); el.innerHTML = '';
    picked.forEach(c => { const s = document.createElement('span'); s.className = 'chip'; s.innerHTML = `<i class="dot" style="background:${colour(c)}"></i>${esc(byCode[c]?.name || c)}`;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'x'; b.textContent = '×'; b.setAttribute('aria-label', 'Remove ' + (byCode[c]?.name || c)); b.onclick = () => { picked.delete(c); persist(); chips(); load(); }; s.append(b); el.append(s); });
    if (!picked.size) el.innerHTML = '<span class="muted">Nothing selected. Add a country above.</span>';
  }
  async function seriesFor(ind, codes) {
    if (ind.snapOnly && mode === 'live') {
      snapForHDI ||= await loadSnapshot(); const names = codes.map(c => byCode[c]?.name), s = snapForHDI.series(ind.snap, names), byCode2 = {};
      codes.forEach((c, i) => { if (s.byCode[names[i]]) byCode2[c] = s.byCode[names[i]]; }); return {byCode: byCode2, names: {}, note: 'The World Bank does not publish this index. This is the saved Gapminder series, which ends in 2013, and groups have no values.'};
    }
    return mode === 'live' ? loadSeries(ind.id, codes) : snap.series(ind.snap, codes);
  }
  async function load() {
    const my = ++seq, out = $('#out', cx), ind = INDICATORS[indIdx];
    if (!picked.size) { out.innerHTML = ''; return; }
    out.innerHTML = spinner('Fetching ' + ind.label.toLowerCase());
    let s; try { s = await seriesFor(ind, [...picked]); } catch (e) { if (my !== seq) return; out.innerHTML = banner('error', esc(e.message), true); out.querySelector('[data-retry]').onclick = load; return; }
    if (my !== seq) return;
    const codes = [...picked], years = [...new Set(codes.flatMap(c => Object.keys(s.byCode[c] || {}).map(Number)))].sort((a, b) => a - b);
    if (!years.length) { out.innerHTML = banner('info', `No ${esc(ind.label.toLowerCase())} data exists for the selection.${s.note ? ' ' + esc(s.note) : ''}`); return; }
    const rows = codes.map(c => {
      const d = s.byCode[c] || {}, ys = Object.keys(d).map(Number).sort((a, b) => a - b), nm = esc(byCode[c]?.name || c);
      if (!ys.length) return `<tr><td>${nm}</td><td colspan="4" class="muted">No data</td></tr>`;
      const ly = ys.at(-1), v = d[ly], base = ys.filter(y => y <= ly - 10).pop(), bv = base != null ? d[base] : null;
      return `<tr><td>${nm}</td><td>${fmt(v, ind.dec)}</td><td>${ly}</td><td>${bv != null ? fmt(bv, ind.dec) + ' (' + base + ')' : '–'}</td><td>${bv ? sign((v / bv - 1) * 100, 1) + '%' : '–'}</td></tr>`; }).join('');
    out.innerHTML = `${s.fromCache ? banner('warn', `Showing saved data from ${ago(s.cachedAt)}${s.stale ? ' because the feed could not be reached' : ''}.`) : ''}${s.note ? banner('info', esc(s.note)) : ''}
      <h2>${esc(ind.label)}</h2><p class="muted" style="margin-top:-6px">${esc(ind.unit)}</p>
      <div class="chart tall"><canvas id="line" role="img" aria-label="Line chart of ${esc(ind.label)}"></canvas></div>
      <table><caption class="sr">Latest values</caption><thead><tr><th>Country</th><th>Latest</th><th>Year</th><th>Ten years earlier</th><th>Change</th></tr></thead><tbody>${rows}</tbody></table>`;
    chart($('#line', out), {type: 'line', data: {labels: years, datasets: codes.map(c => ({label: byCode[c]?.name || c, data: years.map(y => s.byCode[c]?.[y] ?? null), borderColor: colour(c), backgroundColor: colour(c), borderWidth: c === FOCUS ? 4 : 2, borderDash: isGroup(c) ? [6, 4] : [], pointRadius: 0, pointHoverRadius: 4, tension: .2, spanGaps: false}))},
      options: {responsive: true, maintainAspectRatio: false, interaction: {mode: 'nearest', intersect: false}, plugins: {legend: {position: 'bottom'}}, scales: {y: {title: {display: true, text: ind.unit}}}}});
    scatter();
  }
  async function valuesAt(i, year) { const ind = INDICATORS[i]; return mode === 'live' ? loadYear(ind.id, year) : snap.atYear(ind.snap, year); }
  let sseq = 0;
  async function scatter() {
    const my = ++sseq, wrap = $('#scatter-wrap', cx), xi = +$('#sx', cx).value, yi = +$('#sy', cx).value, yr = +$('#syr', cx).value, lg = $('#slog', cx).checked, note = $('#sfit', cx);
    if (xi === yi) { wrap.innerHTML = banner('info', 'Pick two different indicators.'); note.hidden = true; return; }
    wrap.innerHTML = spinner('Loading all countries'); note.hidden = true;
    let X, Y; try { [X, Y] = await Promise.all([valuesAt(xi, yr), valuesAt(yi, yr)]); } catch (e) { if (my !== sseq) return; wrap.innerHTML = banner('error', esc(e.message), true); wrap.querySelector('[data-retry]').onclick = scatter; return; }
    if (my !== sseq) return;
    const real = new Set(list.countries.map(c => c.code)), pts = Object.keys(X).filter(c => Y[c] && real.has(c) && (!lg || X[c].value > 0)).map(c => ({x: X[c].value, y: Y[c].value, c}));
    if (pts.length < 10) { wrap.innerHTML = banner('info', `Only ${pts.length} countries have both values in ${yr}. Try an earlier year or a different pair.`); return; }
    const fx = pts.map(p => lg ? Math.log10(p.x) : p.x), fy = pts.map(p => p.y), r = pearson(fx, fy), fit = ols(fx, fy);
    const xs = [Math.min(...pts.map(p => p.x)), Math.max(...pts.map(p => p.x))], line = xs.map(x => ({x, y: fit.intercept + fit.slope * (lg ? Math.log10(x) : x)}));
    const hi = pts.filter(p => picked.has(p.c));
    wrap.innerHTML = `<div class="chart tall"><canvas id="sc" role="img" aria-label="Scatter of ${esc(INDICATORS[xi].label)} against ${esc(INDICATORS[yi].label)} for ${pts.length} countries in ${yr}"></canvas></div>`;
    chart($('#sc', wrap), {type: 'scatter', data: {datasets: [
      {data: pts.filter(p => !picked.has(p.c)), backgroundColor: '#9DB3CF', pointRadius: 3}, {data: hi, backgroundColor: hi.map(p => colour(p.c)), pointRadius: 7},
      {type: 'line', data: line, borderColor: '#5A6678', borderDash: [5, 4], borderWidth: 2, pointRadius: 0}]},
      options: {responsive: true, maintainAspectRatio: false, animation: false, plugins: {legend: {display: false}, tooltip: {callbacks: {label: c => c.raw.c ? `${byCode[c.raw.c]?.name || c.raw.c}: ${fmt(c.raw.x, INDICATORS[xi].dec)}, ${fmt(c.raw.y, INDICATORS[yi].dec)}` : ''}}},
        scales: {x: {type: lg ? 'logarithmic' : 'linear', title: {display: true, text: INDICATORS[xi].label + (lg ? ' (log scale)' : '')}}, y: {title: {display: true, text: INDICATORS[yi].label}}}}});
    const s = Math.abs(r) > .7 ? 'strong' : Math.abs(r) > .4 ? 'moderate' : 'weak';
    note.hidden = false; note.innerHTML = `Across ${pts.length} countries in ${yr}, ${esc(INDICATORS[xi].label.toLowerCase())} and ${esc(INDICATORS[yi].label.toLowerCase())} have a <b>${s} ${r >= 0 ? 'positive' : 'negative'}</b> relationship (r = ${r.toFixed(2)}, R² = ${fit.r2.toFixed(2)}). This shows they go together, not that one causes the other.`;
  }
  $('#ind', cx).onchange = e => { indIdx = +e.target.value; persist(); load(); };
  $('#add', cx).addEventListener('change', e => { const code = nameToCode(e.target.value); if (code) { if (picked.size >= 8) alert('Pick up to 8 so the chart stays readable.'); else { picked.add(code); persist(); chips(); load(); } e.target.value = ''; } });
  ['sx', 'sy', 'syr', 'slog'].forEach(i => $('#' + i, cx).addEventListener('change', scatter));
  chips(); load();
}
