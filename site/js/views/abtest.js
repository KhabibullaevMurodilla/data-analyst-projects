import {$, esc, fmt, chart, banner, download, pct, sign} from '../ui.js';
import {twoProp, srm, sampleSize, mde, powerFor, normInv, normCdf, logit} from '../lib/stats.js';
import {parseCSV, profile, num} from '../lib/csv.js';
import {getStatic} from '../lib/net.js';

const TRUE = new Set(['1', 'true', 'yes', 'y', 't', 'converted', 'success']), FALSE = new Set(['0', 'false', 'no', 'n', 'f', '']);
function randn() { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); }

export async function mount(root) {
  let sample; try { sample = await getStatic('data/ab.json'); } catch { sample = null; }
  const S = sample?.summary;
  root.innerHTML = `<h1>A/B test lab</h1>
  <p class="lede">Did the new version win? Enter your numbers or load your experiment’s CSV. You get a clear verdict, the uncertainty, and a check that the test was set up properly.</p>
  <div class="panel"><div class="tabs" role="tablist"><button role="tab" aria-selected="true" data-tab="counts">Enter numbers</button><button role="tab" aria-selected="false" data-tab="csv">Upload CSV</button></div>
   <div id="t-counts" class="fields4">
    <label>Control (old): visitors<input type="number" id="n1" min="1" inputmode="numeric"></label><label>Control: conversions<input type="number" id="x1" min="0" inputmode="numeric"></label>
    <label>Variant (new): visitors<input type="number" id="n2" min="1" inputmode="numeric"></label><label>Variant: conversions<input type="number" id="x2" min="0" inputmode="numeric"></label>
   </div>
   <div id="t-csv" hidden>
    <label>CSV file with one row per visitor<input type="file" id="file" accept=".csv,.tsv,.txt"></label>
    <div id="map" class="fields4"></div>
    <p class="muted">Needs one column saying which version the visitor saw, and one saying whether they converted (1/0, true/false or yes/no). Rows with the same visitor ID twice are not checked here. Large files are fine; nothing is uploaded.</p>
   </div>
   <div class="ctl"><label>Question<select id="alt"><option value="two">Is the variant different? (recommended)</option><option value="greater">Is the variant better? (one-sided)</option></select></label>
   <label>Planned traffic split<select id="split"><option value="0.5">50 / 50</option><option value="0.8">80 / 20</option><option value="0.9">90 / 10</option></select></label>
   <button type="button" class="ghost" id="reset">Load real example</button></div>
  </div>
  <div id="msg"></div><div id="res"></div>
  <section><h2>Plan your next test</h2>
   <p>How many visitors do you need before you start? Stopping early when the result looks good inflates false wins, so decide the size first.</p>
   <div class="ctl"><label>Current conversion rate (%)<input type="number" id="pb" value="12" step="0.1" min="0.1" max="99"></label><label>Smallest lift worth detecting (points)<input type="number" id="pl" value="1" step="0.1" min="0.01"></label>
   <label>Power<select id="pw"><option value="0.8">80%</option><option value="0.9">90%</option></select></label><label>Visitors per day (both groups)<input type="number" id="pd" value="1000" min="1"></label></div>
   <p id="plan" class="verdict-box" aria-live="polite"></p></section>`;
  const el = id => $('#' + id, root);
  let csvData = null, mode = 'counts';
  const setCounts = (n1, x1, n2, x2) => { el('n1').value = n1; el('x1').value = x1; el('n2').value = n2; el('x2').value = x2; };
  if (S) setCounts(S.control.n, S.control.conv, S.treatment.n, S.treatment.conv); else setCounts(5000, 600, 5000, 650);

  root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { mode = b.dataset.tab; root.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-selected', x === b)); el('t-counts').hidden = mode !== 'counts'; el('t-csv').hidden = mode !== 'csv'; run(); });
  el('file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; el('msg').innerHTML = '';
    if (f.size > 40e6) { el('msg').innerHTML = banner('error', 'That file is over 40 MB. Export just the group and conversion columns and try again.'); return; }
    try {
      const parsed = parseCSV(await f.text()), cols = profile(parsed); csvData = {parsed, cols};
      const guessG = cols.find(c => /group|variant|arm|bucket|page|version/i.test(c.name) && c.unique <= 10) || cols.find(c => c.unique === 2), guessC = cols.find(c => /conver|click|purchase|success|signup|goal/i.test(c.name)) || cols.find(c => c !== guessG && c.unique <= 2);
      el('map').innerHTML = `<label>Version column<select id="gcol">${cols.map(c => `<option value="${c.index}" ${c === guessG ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label>Conversion column<select id="ccol">${cols.map(c => `<option value="${c.index}" ${c === guessC ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label>Control value<select id="ctl"></select></label><label>Variant value<select id="var"></select></label>
        <label>Page shown (optional)<select id="pcol"><option value="-1">None</option>${cols.map(c => `<option value="${c.index}" ${/landing|page|shown/i.test(c.name) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label>Visitor ID (optional)<select id="icol"><option value="-1">None</option>${cols.map(c => `<option value="${c.index}" ${/user.?id|visitor|^id$/i.test(c.name) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label>Adjust for (optional)<select id="xcol"><option value="-1">None</option>${cols.filter(c => c.type === 'category').map(c => `<option value="${c.index}">${esc(c.name)}</option>`).join('')}</select></label>`;
      const fillLevels = () => { const gi = +el('gcol').value, lv = [...new Set(parsed.rows.map(r => (r[gi] ?? '').trim()))].filter(Boolean).slice(0, 30);
        const guessCtl = lv.find(v => /control|old|^a$|^0$|current|baseline/i.test(v)) ?? lv[0], guessVar = lv.find(v => v !== guessCtl && /treat|new|variant|^b$|^1$/i.test(v)) ?? lv.find(v => v !== guessCtl);
        el('ctl').innerHTML = lv.map(v => `<option ${v === guessCtl ? 'selected' : ''}>${esc(v)}</option>`).join(''); el('var').innerHTML = lv.map(v => `<option ${v === guessVar ? 'selected' : ''}>${esc(v)}</option>`).join(''); run(); };
      el('gcol').onchange = fillLevels; ['ccol', 'ctl', 'var', 'pcol', 'icol', 'xcol'].forEach(i => el(i).onchange = run); fillLevels();
    } catch (err) { csvData = null; el('map').innerHTML = ''; el('msg').innerHTML = banner('error', esc(err.message)); }
  };
  function readInputs() {
    if (mode === 'counts') return {n1: +el('n1').value, x1: +el('x1').value, n2: +el('n2').value, x2: +el('x2').value, note: ''};
    if (!csvData) throw new Error('Choose a CSV file first.');
    const {parsed} = csvData, gi = +el('gcol').value, ci = +el('ccol').value, a = el('ctl').value, b = el('var').value, pi = +el('pcol').value, ii = +el('icol').value, xi = +el('xcol').value;
    if (a === b) throw new Error('Control and variant must be different values.');
    // which page does each version normally see? rows that disagree are tracking mix-ups
    const dom = {}; if (pi >= 0) { const cnt = {}; for (const r of parsed.rows) { const g = (r[gi] ?? '').trim(); if (g === a || g === b) { const k = g + '\u0001' + (r[pi] ?? '').trim(); cnt[k] = (cnt[k] || 0) + 1; } }
      for (const g of [a, b]) { let best = null, bn = -1; for (const k in cnt) if (k.startsWith(g + '\u0001') && cnt[k] > bn) { bn = cnt[k]; best = k.slice(g.length + 1); } dom[g] = best; } }
    let n1 = 0, x1 = 0, n2 = 0, x2 = 0, skipped = 0, other = 0, mismatch = 0, dup = 0; const seen = new Set(), recs = [];
    for (const r of parsed.rows) {
      const g = (r[gi] ?? '').trim(), v = (r[ci] ?? '').trim().toLowerCase(); let conv;
      if (TRUE.has(v)) conv = 1; else if (FALSE.has(v)) conv = 0; else if (num(v) != null) conv = num(v) > 0 ? 1 : 0; else { skipped++; continue; }
      if (g !== a && g !== b) { other++; continue; }
      if (pi >= 0 && (r[pi] ?? '').trim() !== dom[g]) { mismatch++; continue; }
      if (ii >= 0) { const id = (r[ii] ?? '').trim(); if (id) { if (seen.has(id)) { dup++; continue; } seen.add(id); } }
      if (g === a) { n1++; x1 += conv; } else { n2++; x2 += conv; }
      recs.push([g === b ? 1 : 0, conv, xi >= 0 ? (r[xi] ?? '').trim() : '']);
    }
    if (skipped > parsed.rows.length * 0.1) throw new Error(`Over 10% of rows have a conversion value that is not 1/0, true/false or yes/no. Check the conversion column.`);
    const cleaning = {raw: parsed.rows.length, mismatch, dup, other, skipped, clean: n1 + n2};
    return {n1, x1, n2, x2, recs, xi, xname: xi >= 0 ? csvData.cols.find(c => c.index === xi).name : '', cleaning, note: ''};
  }
  let lastReport = '';
  function run() {
    const res = el('res'); el('msg').querySelectorAll('.banner.error').forEach(b => b.remove());
    let inp; try { inp = readInputs(); } catch (e) { res.innerHTML = ''; if (!(mode === 'csv' && !csvData)) el('msg').insertAdjacentHTML('beforeend', banner('error', esc(e.message))); return; }
    const {n1, x1, n2, x2} = inp, alt = el('alt').value, share = +el('split').value;
    let r; try { r = twoProp(x1, n1, x2, n2, alt); } catch (e) { res.innerHTML = banner('error', esc(e.message)); return; }
    const small = n1 < 30 || n2 < 30 || x1 < 5 || x2 < 5 || n1 - x1 < 5 || n2 - x2 < 5;
    const sr = srm(n1, n2, share), srmBad = sr.p < 0.001, alpha = 0.05, sig = r.p < alpha;
    const base = r.p1, m = mde(base || 0.1, Math.min(n1, n2)), better = alt === 'greater';
    let verdict, tone;
    if (srmBad) { tone = 'warn'; verdict = `<b>Do not trust this result yet.</b> The traffic split is off from the plan (p = ${sr.p < 1e-4 ? '< 0.0001' : sr.p.toFixed(4)}). That usually means a tracking or assignment bug, and it can create fake winners or losers. Fix the split first.`; }
    else if (sig && r.diff > 0) { tone = 'good'; verdict = `<b>The variant won.</b> It converts ${pct(r.p2)} against ${pct(r.p1)} (${sign(r.diff * 100)} points). A gap this big would happen by chance in about ${(r.p * 100).toFixed(r.p < 0.01 ? 2 : 1)}% of tests where the versions are really equal.`; }
    else if (sig && r.diff < 0 && !better) { tone = 'bad'; verdict = `<b>The variant lost.</b> It converts ${pct(r.p2)} against ${pct(r.p1)} (${sign(r.diff * 100)} points) and this is unlikely to be chance (p = ${r.p.toFixed(4)}). Keep the control.`; }
    else if (r.diff < 0) { tone = 'neutral'; verdict = `<b>No evidence the variant is better.</b> It is ${Math.abs(r.diff * 100).toFixed(2)} points behind, within the noise: the 95% range runs from ${sign(r.ci[0] * 100)} to ${sign(r.ci[1] * 100)} points. Keep the control.`; }
    else { tone = 'neutral'; verdict = `<b>Not proven yet.</b> The variant is ${r.diff * 100 >= 0 ? sign(r.diff * 100) : ''} points ahead, but the 95% range (${sign(r.ci[0] * 100)} to ${sign(r.ci[1] * 100)} points) still includes no change. ${m > Math.abs(r.diff) ? `With this many visitors, you can only reliably detect lifts of about ${(m * 100).toFixed(2)} points or more, so a smaller real lift would be missed.` : ''}`; }
    const pTxt = r.p < 0.0001 ? '< 0.0001' : r.p.toFixed(4);
    const cl = inp.cleaning, cleanHtml = cl ? `<div class="note"><p><b>Cleaning.</b> ${fmt(cl.raw)} rows read. ${cl.mismatch ? fmt(cl.mismatch) + ' removed because the page shown did not match the version. ' : ''}${cl.dup ? fmt(cl.dup) + ' repeat visitors removed (first visit kept). ' : ''}${cl.other ? fmt(cl.other) + ' in other groups ignored. ' : ''}${cl.skipped ? fmt(cl.skipped) + ' with an unreadable conversion skipped. ' : ''}<b>${fmt(cl.clean)}</b> remain.</p></div>` : '';
    let regHtml = '';
    try {
      let reg;
      if (inp.recs && inp.xi >= 0) { const levels = [...new Set(inp.recs.map(r => r[2]))].filter(Boolean).sort(), ref = levels[0], dummies = levels.slice(1);
        if (levels.length > 1 && levels.length <= 12) { const X = inp.recs.map(r => [1, r[0], ...dummies.map(l => r[2] === l ? 1 : 0)]); const f = logit(X, inp.recs.map(r => r[1])); reg = {names: ['Intercept', 'Variant', ...dummies.map(l => `${inp.xname}: ${l}`)], f, note: `Adjusted for ${esc(inp.xname)} (reference: ${esc(ref)}).`}; } }
      if (!reg) { const a_ = x2, b_ = n2 - x2, c_ = x1, d_ = n1 - x1; if (a_ && b_ && c_ && d_) { const co = Math.log((a_ * d_) / (b_ * c_)), se = Math.sqrt(1 / a_ + 1 / b_ + 1 / c_ + 1 / d_), z = co / se; reg = {names: ['Variant'], f: {coef: [co], se: [se], p: [2 * (1 - normCdf(Math.abs(z)))]}, note: 'One predictor, so this is the same test as above in odds terms.'}; } }
      if (reg) regHtml = `<h3>Logistic regression</h3><table><thead><tr><th>Term</th><th>Coefficient</th><th>Odds ratio</th><th>p-value</th></tr></thead><tbody>${reg.names.map((n, i) => `<tr><td>${esc(n)}</td><td>${reg.f.coef[i].toFixed(4)}</td><td>${Math.exp(reg.f.coef[i]).toFixed(3)}</td><td>${reg.f.p[i] < 0.0001 ? '< 0.0001' : reg.f.p[i].toFixed(4)}</td></tr>`).join('')}</tbody></table><p class="muted">${reg.note} An odds ratio near 1 means no effect of the version${S && x1 === S.control.conv && n1 === S.control.n ? '. On the original data, adding country gave p = ' + sample.logit_country.ab_page.p.toFixed(2) + ' for the new page, and the country terms were also not significant at 5% (UK ' + sample.logit_country.UK.p.toFixed(2) + ', US ' + sample.logit_country.US.p.toFixed(2) + ')' : ''}.</p>`;
    } catch (e) { regHtml = banner('warn', 'Logistic regression skipped: ' + esc(e.message)); }
    res.innerHTML = cleanHtml + (small ? banner('warn', 'Very few visitors or conversions in a group, so this method is unreliable. Collect more data before reading the result.') : '') + `
      <div class="verdict-box ${tone}">${verdict}</div>
      <div class="readout2"><div><b>${sign(r.diff * 100)} pts</b><span>variant minus control</span></div><div><b>${r.rel == null ? '–' : sign(r.rel * 100, 1) + '%'}</b><span>relative change</span></div><div><b>${pTxt}</b><span>p-value (${better ? 'one-sided' : 'two-sided'})</span></div><div><b>${sign(r.ci[0] * 100)} to ${sign(r.ci[1] * 100)}</b><span>95% range, points</span></div></div>
      <table><caption class="sr">Results</caption><thead><tr><th>Group</th><th>Visitors</th><th>Conversions</th><th>Rate</th></tr></thead><tbody><tr><td>Control</td><td>${fmt(n1)}</td><td>${fmt(x1)}</td><td>${pct(r.p1)}</td></tr><tr><td>Variant</td><td>${fmt(n2)}</td><td>${fmt(x2)}</td><td>${pct(r.p2)}</td></tr></tbody></table>
      <p class="${srmBad ? 'bad-text' : 'muted'}">Split check: ${fmt(n1)} vs ${fmt(n2)} visitors (${pct(n1 / (n1 + n2), 1)} / ${pct(n2 / (n1 + n2), 1)}), p = ${sr.p.toFixed(3)}. ${srmBad ? 'This is a problem.' : 'The split looks as planned.'}</p>
      ${regHtml}
      <h3>If both versions were really equal</h3>
      <div class="sim"><div class="chart"><canvas id="hist" role="img" aria-label="Histogram of simulated differences when there is no real effect, with your result marked"></canvas></div><p class="muted" id="simnote" style="color:#9FB0C6"></p></div>
      <p><button type="button" id="copy">Copy summary</button> <button type="button" class="ghost" id="dl">Download summary (.txt)</button></p>`;
    // null simulation, 10,000 experiments; the real observed diff is the marker
    const reps = 10000, sd = r.se0, bins = 41, lim = Math.max(4 * sd, Math.abs(r.diff) * 1.15), w = 2 * lim / bins, counts = new Array(bins).fill(0); let hit = 0;
    for (let i = 0; i < reps; i++) { const d = sd * randn(); if (alt === 'greater' ? d >= r.diff : Math.abs(d) >= Math.abs(r.diff)) hit++; counts[Math.min(bins - 1, Math.max(0, Math.floor((d + lim) / w)))]++; }
    const centres = counts.map((_, i) => -lim + (i + .5) * w);
    chart(el('hist'), {type: 'bar', data: {labels: centres.map(c => (c * 100).toFixed(2)), datasets: [{data: counts, borderWidth: 0, categoryPercentage: 1, barPercentage: 1,
      backgroundColor: centres.map(c => (alt === 'greater' ? c >= r.diff : Math.abs(c) >= Math.abs(r.diff)) ? '#E5A100' : '#4B6A99')}]},
      options: {responsive: true, maintainAspectRatio: false, animation: false, plugins: {legend: {display: false}, tooltip: {enabled: false}}, scales: {x: {ticks: {color: '#9FB0C6', maxTicksLimit: 9}, grid: {display: false}, title: {display: true, text: 'Difference between versions when nothing is really different (points)', color: '#9FB0C6'}}, y: {display: false}}},
      plugins: [{id: 'obs', afterDatasetsDraw(c) { const a = c.chartArea, f = Math.min(1, Math.max(0, (r.diff + lim) / (2 * lim))), px = a.left + f * (a.right - a.left), g = c.ctx; g.save(); g.strokeStyle = '#E5A100'; g.lineWidth = 3; g.beginPath(); g.moveTo(px, a.top); g.lineTo(px, a.bottom); g.stroke(); g.fillStyle = '#E5A100'; g.font = '600 13px system-ui'; g.textAlign = f > .7 ? 'right' : 'left'; g.fillText('your result', px + (f > .7 ? -8 : 8), a.top + 14); g.restore(); }}]});
    el('simnote').textContent = `Amber: simulated experiments as extreme as yours (${(hit / reps * 100).toFixed(1)}% of 10,000). This should be close to the p-value above.`;
    lastReport = `A/B test summary\nControl: ${fmt(n1)} visitors, ${fmt(x1)} conversions (${pct(r.p1)})\nVariant: ${fmt(n2)} visitors, ${fmt(x2)} conversions (${pct(r.p2)})\nDifference: ${sign(r.diff * 100)} points (95% range ${sign(r.ci[0] * 100)} to ${sign(r.ci[1] * 100)})\nz = ${r.z.toFixed(3)}, p = ${pTxt} (${better ? 'one-sided, variant better' : 'two-sided'})\nSplit check p = ${sr.p.toFixed(3)}${srmBad ? ' (PROBLEM)' : ''}\nVerdict: ${verdict.replace(/<[^>]+>/g, '')}`;
    el('copy').onclick = async () => { try { await navigator.clipboard.writeText(lastReport); el('copy').textContent = 'Copied'; } catch { el('copy').textContent = 'Copy failed: select the text from the download instead'; } };
    el('dl').onclick = () => download('ab-test-summary.txt', lastReport);
  }
  function plan() {
    const out = el('plan'); try {
      const b = +el('pb').value / 100, l = +el('pl').value / 100, pw = +el('pw').value, d = +el('pd').value; const n = sampleSize(b, l, 0.05, pw);
      out.className = 'verdict-box neutral'; out.innerHTML = `You need about <b>${fmt(n)} visitors per version</b> (${fmt(n * 2)} in total) to detect a lift from ${(b * 100).toFixed(1)}% to ${((b + l) * 100).toFixed(1)}% with ${pw * 100}% power. At ${fmt(d)} visitors a day, that is about <b>${Math.ceil(n * 2 / d)} days</b>. Run it for whole weeks so weekday effects balance out.`;
    } catch (e) { out.className = 'verdict-box warn'; out.textContent = e.message; }
  }
  ['n1', 'x1', 'n2', 'x2', 'alt', 'split'].forEach(i => el(i).addEventListener('input', run));
  ['pb', 'pl', 'pw', 'pd'].forEach(i => el(i).addEventListener('input', plan));
  el('reset').onclick = () => { if (S) setCounts(S.control.n, S.control.conv, S.treatment.n, S.treatment.conv); root.querySelector('[data-tab=counts]').click(); run(); };
  run(); plan();
}
