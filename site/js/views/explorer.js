import {$, esc, fmt, chart, banner, spinner, PALETTE, AMBER, sign, download} from '../ui.js';
import {parseCSV, profile, num, toTime} from '../lib/csv.js';
import {median, quantile, pearson, ols, bootstrapMedianCI, iqrOutliers, mean} from '../lib/stats.js';

export async function mount(root) {
  root.innerHTML = `<h1>Data explorer</h1>
  <p class="lede">Drop in any CSV and get a column check, trends over time, group comparisons with honest uncertainty, relationships, and outliers. It runs in your browser; the file never leaves your computer.</p>
  <div class="ctl"><label>CSV file<input type="file" id="file" accept=".csv,.tsv,.txt"></label><button type="button" class="ghost" id="sample">Try a sample: 1,971 WeRateDogs tweets</button></div>
  <div id="msg"></div><div id="body"></div>`;
  const msg = $('#msg', root), body = $('#body', root);
  async function load(text, name) {
    msg.innerHTML = ''; body.innerHTML = spinner('Reading file');
    await new Promise(r => setTimeout(r, 20));
    try { const parsed = parseCSV(text); analyse(parsed, name); }
    catch (e) { body.innerHTML = ''; msg.innerHTML = banner('error', esc(e.message)); }
  }
  $('#file', root).onchange = async e => { const f = e.target.files[0]; if (!f) return; if (f.size > 60e6) { msg.innerHTML = banner('error', 'That file is over 60 MB. Try a smaller export or a sample of rows.'); return; } load(await f.text(), f.name); };
  $('#sample', root).onclick = async () => { try { const r = await fetch('data/sample-dogs.csv'); if (!r.ok) throw 0; load(await r.text(), 'WeRateDogs tweets (sample)'); } catch { msg.innerHTML = banner('error', 'The sample file could not be loaded.'); } };

  function analyse(parsed, name) {
    const cols = profile(parsed), rows = parsed.rows, nums = cols.filter(c => c.type === 'number'), cats = cols.filter(c => c.type === 'category'), dates = cols.filter(c => c.type === 'date');
    const opt = (list, sel, none) => (none ? '<option value="-1">None</option>' : '') + list.map(c => `<option value="${c.index}" ${c === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    const pick = (re, list) => list.find(c => re.test(c.name)) || list[0];
    const dMetric = pick(/favorite|like|revenue|sales|price|amount|value|score/i, nums), dMetric2 = nums.find(c => c !== dMetric && /retweet|share|cost|count|quantity/i.test(c.name)) || nums.find(c => c !== dMetric);
    const dCat = pick(/stage|type|category|segment|source|group|status/i, cats.filter(c => c.unique >= 2)), dDate = dates[0];
    body.innerHTML = `
    <section><h2>${esc(name)}</h2><p>${fmt(rows.length)} rows, ${cols.length} columns.${parsed.truncated ? ' <b>Only the first 250,000 rows were read.</b>' : ''}</p>
    <div class="scroll"><table><caption class="sr">Columns</caption><thead><tr><th>Column</th><th>Type</th><th>Missing</th><th>Unique</th><th>Summary</th></tr></thead><tbody>${cols.map(c => profileRow(c, rows)).join('')}</tbody></table></div></section>
    ${nums.length ? `<section><h2>Explore</h2>
      <div class="ctl"><label>Measure<select id="m">${opt(nums, dMetric)}</select></label><label>Compare with<select id="m2">${opt(nums, dMetric2, true)}</select></label>
      <label>Group by<select id="g">${opt(cats, dCat, true)}</select></label><label>Over time<select id="d">${opt(dates, dDate, true)}</select></label></div>
      <div id="findings"></div><div id="charts"></div></section>` : banner('info', 'No numeric columns were found, so there is nothing to chart. Check that numbers are not stored as text with symbols such as “$”.')}`;
    if (!nums.length) return;
    const getNum = (ci) => rows.map(r => num(r[ci]));
    const run = () => {
      const mi = +$('#m', body).value, m2i = +$('#m2', body).value, gi = +$('#g', body).value, di = +$('#d', body).value, mc = cols[mi];
      const out = [], finds = []; const vals = getNum(mi), clean = vals.filter(v => v != null);
      if (clean.length < 5) { $('#charts', body).innerHTML = banner('warn', `“${esc(mc.name)}” has fewer than 5 usable values.`); $('#findings', body).innerHTML = ''; return; }
      const sk = mean(clean) / (median(clean) || 1), logScale = clean.every(v => v > 0) && sk > 1.5;
      const o = iqrOutliers(clean, 3), outIdx = vals.map((v, i) => v != null && (v < o.lo || v > o.hi) ? i : -1).filter(i => i >= 0);
      finds.push(`The median ${esc(mc.name)} is <b>${fmt(median(clean), 2)}</b> (middle half: ${fmt(quantile(clean, .25), 2)} to ${fmt(quantile(clean, .75), 2)}).` + (logScale ? ' Values are strongly skewed, so medians and log scales are used.' : ''));
      // time
      if (di >= 0) {
        const t = rows.map((r, i) => [toTime((r[di] || '').trim()), vals[i]]).filter(([a, b]) => a != null && b != null);
        if (t.length >= 10) {
          const groups = new Map(); for (const [ts, v] of t) { const dt = new Date(ts), k = dt.getUTCFullYear() * 100 + dt.getUTCMonth(); (groups.get(k) || groups.set(k, []).get(k)).push(v); }
          const keys = [...groups.keys()].sort((a, b) => a - b), lab = k => `${Math.floor(k / 100)}-${String(k % 100 + 1).padStart(2, '0')}`, med = keys.map(k => median(groups.get(k))), cnt = keys.map(k => groups.get(k).length);
          const fit = keys.length >= 6 ? ols(keys.map((_, i) => i), med.map(v => logScale ? Math.log(v) : v)) : null;
          if (fit && fit.ci[0] > 0) finds.push(`Over time, the monthly median is <b>rising</b>${logScale ? ` by about ${((Math.exp(fit.slope) - 1) * 100).toFixed(1)}% a month` : ''} (the trend’s 95% range excludes zero).`);
          else if (fit && fit.ci[1] < 0) finds.push(`Over time, the monthly median is <b>falling</b>${logScale ? ` by about ${((1 - Math.exp(fit.slope)) * 100).toFixed(1)}% a month` : ''}.`);
          else if (fit) finds.push('Over time, there is no clear upward or downward trend in the monthly median.');
          out.push(`<h3>${esc(mc.name)} over time</h3><div class="chart"><canvas id="c-time" role="img" aria-label="Monthly median of ${esc(mc.name)} with row counts"></canvas></div>`);
          setTimeout(() => chart($('#c-time', body), {data: {labels: keys.map(lab), datasets: [{type: 'bar', label: 'Rows per month', data: cnt, backgroundColor: '#B9CDE6', yAxisID: 'y2'}, {type: 'line', label: 'Monthly median', data: med, borderColor: AMBER, backgroundColor: AMBER, borderWidth: 3, pointRadius: 2, yAxisID: 'y'}]},
            options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {position: 'bottom'}}, scales: {y: {type: logScale ? 'logarithmic' : 'linear', title: {display: true, text: 'Median ' + mc.name}}, y2: {position: 'right', grid: {display: false}, title: {display: true, text: 'Rows'}}, x: {ticks: {maxTicksLimit: 10}}}}}), 0);
        }
      }
      // groups
      if (gi >= 0) {
        const map = new Map(); rows.forEach((r, i) => { const g = (r[gi] || '').trim(); if (g && vals[i] != null) (map.get(g) || map.set(g, []).get(g)).push(vals[i]); });
        let gs = [...map].map(([g, a]) => ({g, n: a.length, med: median(a), ci: a.length >= 10 ? bootstrapMedianCI(a) : [NaN, NaN]})).sort((a, b) => b.n - a.n).slice(0, 12);
        const big = gs.filter(x => x.n >= 10).sort((a, b) => b.med - a.med);
        if (big.length >= 2) { const hi = big[0], lo = big[big.length - 1], sep = lo.ci[1] < hi.ci[0];
          finds.push(`By <i>${esc(cols[gi].name)}</i>, the highest median is <b>${esc(hi.g)}</b> (${fmt(hi.med, 2)}) and the lowest is <b>${esc(lo.g)}</b> (${fmt(lo.med, 2)}). ${sep ? 'Their 95% ranges do not overlap, so the gap is unlikely to be chance.' : 'Their 95% ranges overlap, so the gap could be chance.'}`); }
        if (gs.some(x => x.n < 10)) finds.push(`Groups with fewer than 10 rows are shown without a range and should not be compared.`);
        out.push(`<h3>${esc(mc.name)} by ${esc(cols[gi].name)}</h3><div class="scroll"><table><thead><tr><th>${esc(cols[gi].name)}</th><th>Rows</th><th>Median</th><th>95% range of the median</th></tr></thead><tbody>${gs.map(x => `<tr><td>${esc(x.g)}</td><td>${fmt(x.n)}</td><td>${fmt(x.med, 2)}</td><td>${Number.isNaN(x.ci[0]) ? 'too few rows' : fmt(x.ci[0], 2) + ' to ' + fmt(x.ci[1], 2)}</td></tr>`).join('')}</tbody></table></div>`);
      }
      // relationship
      if (m2i >= 0 && m2i !== mi) {
        const v2 = getNum(m2i), pts = vals.map((v, i) => [v, v2[i]]).filter(([a, b]) => a != null && b != null);
        if (pts.length >= 10) {
          const log2 = pts.every(p => p[0] > 0 && p[1] > 0) && sk > 1.5, X = pts.map(p => log2 ? Math.log(p[0]) : p[0]), Y = pts.map(p => log2 ? Math.log(p[1]) : p[1]), r = pearson(X, Y), fit = ols(X, Y);
          const strength = Math.abs(r) > .7 ? 'strong' : Math.abs(r) > .4 ? 'moderate' : Math.abs(r) > .2 ? 'weak' : 'no real';
          finds.push(`${esc(mc.name)} and ${esc(cols[m2i].name)} have a <b>${strength}</b> ${r >= 0 ? 'positive' : 'negative'} relationship (r = ${r.toFixed(2)}, R² = ${fit.r2.toFixed(2)}${log2 ? ', on a log scale' : ''}). Correlation alone does not show that one causes the other.`);
          const samp = pts.length > 800 ? pts.filter((_, i) => i % Math.ceil(pts.length / 800) === 0) : pts;
          out.push(`<h3>${esc(mc.name)} against ${esc(cols[m2i].name)}</h3><div class="chart"><canvas id="c-rel" role="img" aria-label="Scatter plot"></canvas></div><p class="muted">${pts.length > 800 ? 'A thinned sample of about 800 points is drawn; the statistics use all ' + fmt(pts.length) + '.' : ''}</p>`);
          setTimeout(() => chart($('#c-rel', body), {type: 'scatter', data: {datasets: [{data: samp.map(p => ({x: p[0], y: p[1]})), backgroundColor: 'rgba(37,99,176,.45)', pointRadius: 3}]}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}, scales: {x: {type: log2 ? 'logarithmic' : 'linear', title: {display: true, text: mc.name}}, y: {type: log2 ? 'logarithmic' : 'linear', title: {display: true, text: cols[m2i].name}}}}}), 0);
        }
      }
      if (outIdx.length) {
        const nameCol = cols.find(c => /^(name|id|title|tweet_id|user_id)$/i.test(c.name)) || cols[0];
        const top = outIdx.sort((a, b) => Math.abs(vals[b] - median(clean)) - Math.abs(vals[a] - median(clean))).slice(0, 8);
        finds.push(`<b>${fmt(outIdx.length)}</b> extreme value${outIdx.length > 1 ? 's' : ''} in ${esc(mc.name)} (far outside the normal range). Check them: they may be errors, or they may be the story.`);
        out.push(`<h3>Extreme values in ${esc(mc.name)}</h3><div class="scroll"><table><thead><tr><th>Row</th><th>${esc(nameCol.name)}</th><th>${esc(mc.name)}</th></tr></thead><tbody>${top.map(i => `<tr><td>${i + 2}</td><td>${esc(rows[i][nameCol.index])}</td><td>${fmt(vals[i], 2)}</td></tr>`).join('')}</tbody></table></div><p class="muted">Row numbers match the file, counting the header as row 1. Medians are not affected by these values.</p>`);
      }
      $('#findings', body).innerHTML = `<div class="note"><h3>What stands out</h3><ul>${finds.map(f => `<li>${f}</li>`).join('')}</ul></div>`;
      $('#charts', body).innerHTML = out.join('');
    };
    ['m', 'm2', 'g', 'd'].forEach(i => $('#' + i, body)?.addEventListener('change', run)); run();
  }
  function profileRow(c, rows) {
    const vals = rows.map(r => (r[c.index] ?? '').trim()).filter(Boolean); let s = '';
    if (c.type === 'number') { const a = vals.map(v => +v.replace(/,/g, '')); s = `${fmt(Math.min(...a), 2)} to ${fmt(Math.max(...a), 2)}, median ${fmt(median(a), 2)}`; }
    else if (c.type === 'category') { const m = new Map(); vals.forEach(v => m.set(v, (m.get(v) || 0) + 1)); const t = [...m].sort((a, b) => b[1] - a[1])[0]; s = t ? `most common: ${esc(t[0].slice(0, 30))} (${fmt(t[1])})` : ''; }
    else if (c.type === 'date') { const ts = vals.map(toTime).filter(x => x != null).sort((a, b) => a - b); s = ts.length ? `${new Date(ts[0]).toISOString().slice(0, 10)} to ${new Date(ts[ts.length - 1]).toISOString().slice(0, 10)}` : ''; }
    else s = esc((vals[0] || '').slice(0, 40));
    return `<tr><td>${esc(c.name)}</td><td>${c.type}</td><td>${c.missing ? fmt(c.missing) + ' (' + (c.missing / c.n * 100).toFixed(0) + '%)' : '0'}</td><td>${fmt(c.unique)}</td><td class="left">${s}</td></tr>`;
  }
}
