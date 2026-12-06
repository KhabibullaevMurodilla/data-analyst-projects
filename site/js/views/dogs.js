import {$, esc, fmt, chart, banner, spinner, PALETTE, AMBER, sign} from '../ui.js';
import {parseCSV, profile, num, toTime} from '../lib/csv.js';
import {median, mean, ols, pearson, kruskal, quantile} from '../lib/stats.js';
import {getStatic} from '../lib/net.js';

const NEED = ['timestamp', 'favorite_count', 'retweet_count'];
/** rows -> normalised posts. Accepts the WeRateDogs archive columns; optional columns are used when present. */
export function normalise(parsed) {
  const idx = Object.fromEntries(parsed.headers.map((h, i) => [h.trim().toLowerCase(), i])), miss = NEED.filter(n => idx[n] == null);
  if (miss.length) throw new Error(`This file needs columns named ${NEED.join(', ')}. Missing: ${miss.join(', ')}. Optional: rating, dog_stages, dog_breed, source, name, tweet_id.`);
  const get = (r, k) => idx[k] == null ? '' : (r[idx[k]] ?? '').trim();
  const out = parsed.rows.map(r => ({t: toTime(get(r, 'timestamp')), fav: num(get(r, 'favorite_count')), rt: num(get(r, 'retweet_count')), rating: num(get(r, 'rating')),
    stage: get(r, 'dog_stages').replace(/\s+/g, ' ') || 'none', breed: get(r, 'dog_breed'), source: get(r, 'source'), name: get(r, 'name'), id: get(r, 'tweet_id')}))
    .filter(p => p.t != null && p.fav != null && p.rt != null);
  if (out.length < 20) throw new Error('Fewer than 20 usable rows. Check the date and count columns.');
  return {posts: out, has: {rating: idx.rating != null, stage: idx.dog_stages != null, breed: idx.dog_breed != null, source: idx.source != null}};
}
export const rated = (posts, cap) => posts.filter(p => p.rating != null && (!cap || p.rating <= 5));

export async function mount(root) {
  root.innerHTML = `<h1>WeRateDogs: what makes a tweet popular?</h1>
  <p class="lede">The same questions as the original project, now interactive: do ratings differ by dog stage, which apps were used, how did popularity grow, and how closely do favorites and retweets move together?</p>
  ${banner('info', 'The Twitter/X API is no longer free, so this page cannot pull new tweets. It analyses the saved WeRateDogs archive, or any CSV you load with the same columns (timestamp, favorite_count, retweet_count and optionally rating, dog_stages, dog_breed, source, name, tweet_id).')}
  <div class="ctl"><label>Your own CSV<input type="file" id="file" accept=".csv,.txt"></label><button type="button" class="ghost" id="reset">Back to the WeRateDogs archive</button>
  <label class="check"><input type="checkbox" id="cap" checked> Ignore ratings above 5 (such as the 1776/10 joke)</label></div>
  <div id="msg"></div><div id="out">${spinner('Loading archive')}</div>`;
  let data, label = 'WeRateDogs archive', sampleParsed;
  const out = $('#out', root), msg = $('#msg', root);
  async function loadSample() {
    try { const r = await fetch('data/sample-dogs.csv'); if (!r.ok) throw 0; sampleParsed = parseCSV(await r.text()); data = normalise(sampleParsed); label = 'WeRateDogs archive'; draw(); }
    catch { out.innerHTML = banner('error', 'The saved archive could not be loaded.', true); out.querySelector('[data-retry]').onclick = loadSample; }
  }
  $('#file', root).onchange = async e => { const f = e.target.files[0]; if (!f) return; msg.innerHTML = ''; try { data = normalise(parseCSV(await f.text())); label = f.name; draw(); } catch (err) { msg.innerHTML = banner('error', esc(err.message)); } };
  $('#reset', root).onclick = () => { msg.innerHTML = ''; $('#file', root).value = ''; loadSample(); };
  $('#cap', root).onchange = () => data && draw();

  function draw() {
    const cap = $('#cap', root).checked, {posts, has} = data, isArchive = label === 'WeRateDogs archive';
    const dates = posts.map(p => p.t), first = new Date(Math.min(...dates)).toISOString().slice(0, 10), last = new Date(Math.max(...dates)).toISOString().slice(0, 10);
    const fav = posts.map(p => p.fav), sections = [];
    sections.push(`<section><h2>${esc(label)}</h2><p><b>${fmt(posts.length)}</b> tweets from ${first} to ${last}. Median ${fmt(median(fav))} favorites and ${fmt(median(posts.map(p => p.rt)))} retweets per tweet.</p>
      ${isArchive ? `<details><summary>How the dataset was built</summary><ol class="steps"><li>Gathered the WeRateDogs tweet archive (2,356 tweets).</li><li>Removed replies and retweets (2,097 left).</li><li>Removed tweets with no image link (2,094 left).</li><li>Added favorite and retweet counts from the Twitter API and breed predictions from an image classifier. Tweets missing either were dropped, leaving <b>1,971</b>.</li></ol></details>` : ''}</section>`);
    // 1 growth
    sections.push(`<section><h2>How popularity grew</h2><div class="chart tall"><canvas id="c-time" role="img" aria-label="Monthly median favorites and tweets per month"></canvas></div><p id="t-time"></p></section>`);
    // 2 favorites vs retweets
    sections.push(`<section><h2>Favorites and retweets move together</h2><div class="chart"><canvas id="c-fr" role="img" aria-label="Retweets against favorites"></canvas></div><p id="t-fr"></p></section>`);
    if (has.source) sections.push(`<section><h2>Which app was used</h2><div class="chart" style="height:${40 + 34 * Math.min(8, new Set(posts.map(p => p.source)).size)}px"><canvas id="c-src"></canvas></div><p id="t-src" class="muted"></p></section>`);
    if (has.rating && has.stage) sections.push(`<section><h2>Do ratings depend on the dog’s stage?</h2><div class="chart"><canvas id="c-stage" role="img" aria-label="Mean rating by dog stage"></canvas></div><div id="t-stage"></div></section>`);
    if (has.breed) sections.push(`<section><h2>Breeds</h2><div class="chart tall"><canvas id="c-breed" role="img" aria-label="Most common breeds"></canvas></div><p id="t-breed" class="muted"></p></section>`);
    sections.push(`<section><h2>Most favorited tweets</h2><div class="scroll"><table><thead><tr><th>Name</th><th>Date</th><th>Favorites</th><th>Retweets</th><th>Rating</th></tr></thead><tbody id="t-top"></tbody></table></div></section>`);
    out.innerHTML = sections.join('');

    // growth
    const groups = new Map(); posts.forEach(p => { const d = new Date(p.t), k = d.getUTCFullYear() * 100 + d.getUTCMonth(); (groups.get(k) || groups.set(k, []).get(k)).push(p.fav); });
    const keys = [...groups.keys()].sort((a, b) => a - b), lab = k => `${Math.floor(k / 100)}-${String(k % 100 + 1).padStart(2, '0')}`;
    chart($('#c-time'), {data: {labels: keys.map(lab), datasets: [{type: 'bar', label: 'Tweets per month', data: keys.map(k => groups.get(k).length), backgroundColor: '#B9CDE6', yAxisID: 'y2'}, {type: 'line', label: 'Median favorites', data: keys.map(k => median(groups.get(k))), borderColor: AMBER, backgroundColor: AMBER, borderWidth: 3, pointRadius: 2, yAxisID: 'y'}]},
      options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {position: 'bottom'}}, scales: {y: {title: {display: true, text: 'Median favorites'}}, y2: {position: 'right', grid: {display: false}, title: {display: true, text: 'Tweets'}}, x: {ticks: {maxTicksLimit: 10}}}}});
    const firstQ = median(keys.slice(0, 3).flatMap(k => groups.get(k))), lastQ = median(keys.slice(-3).flatMap(k => groups.get(k)));
    $('#t-time').innerHTML = `Median favorites went from <b>${fmt(firstQ)}</b> in the first three months to <b>${fmt(lastQ)}</b> in the last three (${(lastQ / firstQ).toFixed(0)}×). ${keys.length >= 2 && groups.get(keys[0]).length > 2 * groups.get(keys.at(-1)).length ? 'Tweet volume fell over the same period, so each tweet earned more.' : ''}`;
    // favorites vs retweets
    const X = posts.map(p => p.fav), Y = posts.map(p => p.rt), fit = ols(X, Y), r = pearson(X, Y), samp = posts.length > 700 ? posts.filter((_, i) => i % Math.ceil(posts.length / 700) === 0) : posts, mx = Math.max(...X);
    chart($('#c-fr'), {type: 'scatter', data: {datasets: [{data: samp.map(p => ({x: p.fav, y: p.rt})), backgroundColor: 'rgba(37,99,176,.45)', pointRadius: 3}, {type: 'line', data: [{x: 0, y: fit.intercept}, {x: mx, y: fit.intercept + fit.slope * mx}], borderColor: AMBER, borderWidth: 3, pointRadius: 0}]},
      options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}, scales: {x: {title: {display: true, text: 'Favorites'}}, y: {title: {display: true, text: 'Retweets'}}}}});
    $('#t-fr').innerHTML = `A straight line explains <b>${(fit.r2 * 100).toFixed(0)}%</b> of the variation (r = ${r.toFixed(2)}). Each extra 100 favorites goes with about <b>${(fit.slope * 100).toFixed(0)}</b> more retweets (95% range ${(fit.ci[0] * 100).toFixed(0)} to ${(fit.ci[1] * 100).toFixed(0)}). ${samp.length < posts.length ? `Dots show a thinned sample of ${fmt(samp.length)}; the fit uses all ${fmt(posts.length)}.` : ''}`;
    // sources
    if (has.source) {
      const m = new Map(); posts.forEach(p => m.set(p.source || 'unknown', (m.get(p.source || 'unknown') || 0) + 1)); const s = [...m].sort((a, b) => b[1] - a[1]).slice(0, 8);
      chart($('#c-src'), {type: 'bar', data: {labels: s.map(x => x[0]), datasets: [{data: s.map(x => x[1]), backgroundColor: '#2563B0'}]}, options: {indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}}});
      $('#t-src').textContent = `${(s[0][1] / posts.length * 100).toFixed(0)}% of tweets came from ${s[0][0]}.`;
    }
    // stages
    if (has.rating && has.stage) {
      const rp = rated(posts, cap), g = new Map(); rp.forEach(p => (g.get(p.stage) || g.set(p.stage, []).get(p.stage)).push(p.rating));
      const rows = [...g].map(([k, a]) => ({k, n: a.length, mean: mean(a), med: median(a), a})).sort((a, b) => b.n - a.n), big = rows.filter(x => x.n >= 20 && x.k !== 'none');
      chart($('#c-stage'), {type: 'bar', data: {labels: rows.map(x => `${x.k} (${x.n})`), datasets: [{label: 'Mean rating', data: rows.map(x => +x.mean.toFixed(3)), backgroundColor: rows.map(x => x.n >= 20 ? '#2563B0' : '#B9CDE6')}]}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}, scales: {y: {title: {display: true, text: 'Mean rating (out of 10 = 1.0)'}}}}});
      let verdict = ''; if (big.length >= 2) { const k = kruskal(big.map(x => x.a)); const spread = Math.max(...big.map(x => x.mean)) - Math.min(...big.map(x => x.mean));
        verdict = `<div class="note"><p>${k.p < 0.05 ? `Ratings <b>do differ</b> a little between stages (Kruskal-Wallis p ${k.p < 0.001 ? '< 0.001' : '= ' + k.p.toFixed(3)}), but the gap in average rating is only ${spread.toFixed(2)} points, against a typical rating of ${median(rp.map(p => p.rating)).toFixed(1)}.` : `No clear difference in ratings between stages (Kruskal-Wallis p = ${k.p.toFixed(3)}).`} Compared are the stages with at least 20 tweets: ${big.map(x => x.k).join(', ')}.${cap ? '' : ' Extreme ratings are included, so averages are distorted.'}</p></div>`; }
      const stageFav = new Map(); posts.forEach(p => (stageFav.get(p.stage) || stageFav.set(p.stage, []).get(p.stage)).push(p.fav));
      $('#t-stage').innerHTML = verdict + `<table><thead><tr><th>Stage</th><th>Tweets</th><th>Mean rating</th><th>Median favorites</th></tr></thead><tbody>${rows.map(x => `<tr><td>${esc(x.k)}</td><td>${x.n}</td><td>${x.mean.toFixed(2)}</td><td>${fmt(median(stageFav.get(x.k) || []))}</td></tr>`).join('')}</tbody></table><p class="muted">Light bars have fewer than 20 tweets and should not be compared.</p>`;
    }
    // breeds
    if (has.breed) {
      const unk = posts.filter(p => !p.breed || /cannot|unknown/i.test(p.breed)).length, m = new Map(); posts.filter(p => p.breed && !/cannot|unknown/i.test(p.breed)).forEach(p => (m.get(p.breed) || m.set(p.breed, []).get(p.breed)).push(p));
      const b = [...m].map(([k, a]) => ({k, n: a.length, med: median(a.map(p => p.fav))})).sort((a, c) => c.n - a.n).slice(0, 12);
      chart($('#c-breed'), {type: 'bar', data: {labels: b.map(x => x.k), datasets: [{label: 'Tweets', data: b.map(x => x.n), backgroundColor: '#2563B0'}]}, options: {indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}, tooltip: {callbacks: {afterLabel: c => `Median favorites ${fmt(b[c.dataIndex].med)}`}}}}});
      $('#t-breed').textContent = `Breeds are predicted by an image classifier, not confirmed. ${fmt(unk)} tweets (${(unk / posts.length * 100).toFixed(0)}%) had no usable prediction and are left out.`;
    }
    const top = [...posts].sort((a, b) => b.fav - a.fav).slice(0, 8);
    $('#t-top').innerHTML = top.map(p => `<tr><td>${p.id ? `<a href="https://twitter.com/dog_rates/status/${esc(p.id)}" rel="noopener">${esc(p.name || 'tweet')}</a>` : esc(p.name || '–')}</td><td>${new Date(p.t).toISOString().slice(0, 10)}</td><td>${fmt(p.fav)}</td><td>${fmt(p.rt)}</td><td>${p.rating ?? '–'}</td></tr>`).join('');
  }
  loadSample();
}
