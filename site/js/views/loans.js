import {$, esc, fmt, chart, banner, spinner, PALETTE, AMBER} from '../ui.js';
import {parseCSV, num} from '../lib/csv.js';
import {median, quantile, pearson, ols} from '../lib/stats.js';

const COLS = ['LoanOriginalAmount', 'CreditGrade', 'ProsperRating (Alpha)', 'ProsperScore', 'IncomeRange', 'Term', 'BorrowerAPR', 'LoanOriginationQuarter', 'Investors', 'DebtToIncomeRatio'];
const GRADES = ['AA', 'A', 'B', 'C', 'D', 'E', 'HR', 'NC'], INCOMES = ['Not displayed', 'Not employed', '$0', '$1-24,999', '$25,000-49,999', '$50,000-74,999', '$75,000-99,999', '$100,000+'];
const qKey = s => { const m = /Q(\d)\s+(\d{4})/.exec(s); return m ? +m[2] * 10 + +m[1] : null; };

export function hist(values, width, max) { const bins = Math.ceil(max / width), c = new Array(bins).fill(0); for (const v of values) if (v >= 0 && v < max) c[Math.floor(v / width)]++; return c; }

export async function mount(root) {
  root.innerHTML = `<h1>Prosper loans: who borrows, and on what terms?</h1>
  <p class="lede">Exploring about 114,000 peer-to-peer loans. Load the Prosper loan file and every chart below is rebuilt from it, in your browser.</p>
  <div class="panel"><label>ProsperLoanData.csv<input type="file" id="file" accept=".csv"></label>
  <p class="muted">The file is about 85 MB, so reading takes several seconds. It never leaves your computer. Only ten columns are kept in memory.</p></div>
  <div id="msg"></div><div id="out"></div>`;
  const out = $('#out', root), msg = $('#msg', root);
  out.innerHTML = original();
  $('#file', root).onchange = async e => {
    const f = e.target.files[0]; if (!f) return; msg.innerHTML = '';
    if (f.size > 200e6) { msg.innerHTML = banner('error', 'That file is over 200 MB. The Prosper file should be about 85 MB.'); return; }
    out.innerHTML = spinner('Reading ' + Math.round(f.size / 1e6) + ' MB'); await new Promise(r => setTimeout(r, 30));
    try {
      const text = await f.text(), head = text.slice(0, 20000).split(/\r?\n/)[0];
      if (!head.includes('LoanOriginalAmount')) throw new Error('This does not look like the Prosper file: there is no LoanOriginalAmount column.');
      const parsed = parseCSV(text, {maxRows: 300000, select: COLS}); draw(parsed.rows);
    } catch (err) { out.innerHTML = original(); msg.innerHTML = banner('error', esc(err.message)); }
  };
  function original() {
    return `<section><h2>What the original analysis found</h2>
    <ul><li>Loan sizes cluster at round numbers: $5,000, $10,000 and $15,000.</li><li>Most individual investments are small, $30 to $100, so each loan is funded by many people.</li><li>Moderate credit grades are the most common, and higher incomes go with better grades.</li><li>Three-year terms are the most common, and the second and fourth quarters of 2013 were the busiest.</li></ul>
    <p class="muted">These are the charts from the first version of the analysis. Load the file above to recompute them and explore.</p>
    <figure><img src="assets/img/loans-amount.png" alt="Histogram of loan amounts with peaks at round values" width="700" height="450"><figcaption>Loan amounts peak at round numbers.</figcaption></figure>
    <figure><img src="assets/img/loans-grade.png" alt="Count of loans by credit grade" width="398" height="266"><figcaption>Moderate credit grades dominate.</figcaption></figure></section>`;
  }
  function draw(rows) {
    const R = rows.map(r => ({amt: num(r[0]), cg: r[1], pr: r[2], ps: num(r[3]), inc: r[4], term: num(r[5]), apr: num(r[6]), q: r[7], inv: num(r[8]), dti: num(r[9])})).filter(r => r.amt != null);
    if (R.length < 100) { out.innerHTML = original(); msg.innerHTML = banner('error', 'Fewer than 100 loans could be read.'); return; }
    const hasCG = R.some(r => r.cg), hasPR = R.some(r => r.pr);
    out.innerHTML = `<section><h2>${fmt(R.length)} loans</h2><p>Median loan <b>$${fmt(median(R.map(r => r.amt)))}</b>, middle half $${fmt(quantile(R.map(r => r.amt), .25))} to $${fmt(quantile(R.map(r => r.amt), .75))}.</p></section>
    <section><h2>Loan sizes</h2><div class="ctl"><label>Bar width<select id="bw"><option>250</option><option selected>500</option><option>1000</option><option>2500</option></select></label></div><div class="chart"><canvas id="c-amt" role="img" aria-label="Histogram of loan amounts"></canvas></div><p id="t-amt"></p></section>
    <section><h2>How much does each investor put in?</h2><div class="chart"><canvas id="c-inv" role="img" aria-label="Histogram of investment per investor"></canvas></div><p id="t-inv"></p></section>
    <section><h2>Credit grade</h2><div class="ctl"><label>Measure<select id="gk">${hasCG ? '<option value="cg">Credit grade (loans before 2009)</option>' : ''}${hasPR ? '<option value="pr">Prosper rating (2009 onward)</option>' : ''}</select></label></div><div class="chart"><canvas id="c-grade" role="img" aria-label="Loans by credit grade"></canvas></div>
    <h3>Income and grade</h3><p class="muted">Share of each income group in each grade. Better grades should lean right if income matters.</p><div class="chart tall"><canvas id="c-inc" role="img" aria-label="Grade mix by income range"></canvas></div><p id="t-inc"></p></section>
    <section><h2>Term</h2><div id="t-term"></div></section>
    <section><h2>Interest rate and loan size</h2><div class="chart tall"><canvas id="c-apr" role="img" aria-label="Borrower APR against loan amount"></canvas></div><p id="t-apr"></p></section>
    <section><h2>Loans by quarter</h2><div class="chart"><canvas id="c-q" role="img" aria-label="Loans originated per quarter"></canvas></div><p id="t-q"></p></section>`;
    const bar = (id, labels, data, extra = {}) => chart($(id), {type: 'bar', data: {labels, datasets: [{data, backgroundColor: '#2563B0', ...extra}]}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}, scales: {x: {ticks: {maxTicksLimit: 14}}}}});
    const amts = R.map(r => r.amt);
    const drawAmt = () => { const w = +$('#bw').value, c = hist(amts, w, 36000), peak = c.indexOf(Math.max(...c)); bar('#c-amt', c.map((_, i) => '$' + fmt(i * w)), c); $('#t-amt').innerHTML = `The most common band is <b>$${fmt(peak * w)} to $${fmt((peak + 1) * w)}</b> (${fmt(c[peak])} loans). Spikes at round amounts (such as $5,000 and $10,000) show people choose round numbers.`; };
    $('#bw').onchange = drawAmt; drawAmt();
    const per = R.filter(r => r.inv > 0).map(r => r.amt / r.inv), ci = hist(per, 10, 300); bar('#c-inv', ci.map((_, i) => '$' + i * 10), ci);
    $('#t-inv').innerHTML = `The median investor puts in <b>$${fmt(median(per))}</b> (average per loan, assuming equal shares). A loan is typically funded by many small stakes.`;
    const drawGrade = () => { const k = $('#gk').value, order = k === 'cg' ? GRADES : GRADES.filter(g => g !== 'NC'), c = Object.fromEntries(order.map(g => [g, 0]));
      R.forEach(r => { if (r[k] && c[r[k]] != null) c[r[k]]++; }); bar('#c-grade', order, order.map(g => c[g]));
      const tot = R.map(r => r[k]).filter(x => x && c[x] != null), g = {}; // income by grade
      const incs = INCOMES.filter(i => R.some(r => r.inc === i)), grades = order.filter(x => c[x] > 0);
      const share = grades.map((gr, gi) => ({label: gr, data: incs.map(i => { const n = R.filter(r => r.inc === i && r[k]).length; return n ? R.filter(r => r.inc === i && r[k] === gr).length / n * 100 : 0; }), backgroundColor: PALETTE[gi % PALETTE.length]}));
      chart($('#c-inc'), {type: 'bar', data: {labels: incs, datasets: share}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {position: 'bottom'}}, scales: {x: {stacked: true}, y: {stacked: true, max: 100, title: {display: true, text: '% of the income group'}}}}});
      const top = grades.sort((a, b) => c[b] - c[a])[0], good = (inc) => { const rs = R.filter(r => r.inc === inc && r[k]); return rs.length ? rs.filter(r => ['AA', 'A', 'B'].includes(r[k])).length / rs.length : null; };
      const lo = good('$1-24,999'), hi = good('$100,000+');
      $('#t-inc').innerHTML = `Grade <b>${esc(top)}</b> is the most common (${fmt(c[top])} loans).${lo != null && hi != null ? ` Among borrowers earning $100,000 or more, <b>${(hi * 100).toFixed(0)}%</b> hold an AA, A or B grade; for those earning under $25,000 it is <b>${(lo * 100).toFixed(0)}%</b>.` : ''}`; };
    $('#gk').onchange = drawGrade; drawGrade();
    const terms = [...new Set(R.map(r => r.term).filter(x => x))].sort((a, b) => a - b);
    $('#t-term').innerHTML = `<table><thead><tr><th>Term</th><th>Loans</th><th>Share</th><th>Median amount</th><th>Middle half</th></tr></thead><tbody>${terms.map(t => { const a = R.filter(r => r.term === t).map(r => r.amt); return `<tr><td>${t} months</td><td>${fmt(a.length)}</td><td>${(a.length / R.length * 100).toFixed(0)}%</td><td>$${fmt(median(a))}</td><td>$${fmt(quantile(a, .25))} to $${fmt(quantile(a, .75))}</td></tr>`; }).join('')}</tbody></table>`;
    const P = R.filter(r => r.apr != null); const step = Math.max(1, Math.ceil(P.length / 3000)), sm = P.filter((_, i) => i % step === 0), fit = ols(P.map(r => r.amt), P.map(r => r.apr * 100));
    chart($('#c-apr'), {type: 'scatter', data: {datasets: [{data: sm.map(r => ({x: r.amt, y: r.apr * 100})), backgroundColor: 'rgba(37,99,176,.25)', pointRadius: 2}, {type: 'line', data: [{x: 0, y: fit.intercept}, {x: 35000, y: fit.intercept + fit.slope * 35000}], borderColor: AMBER, borderWidth: 3, pointRadius: 0}]}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}, scales: {x: {title: {display: true, text: 'Loan amount ($)'}}, y: {title: {display: true, text: 'Borrower APR (%)'}}}}});
    $('#t-apr').innerHTML = `Larger loans carry <b>${fit.slope < 0 ? 'lower' : 'higher'}</b> rates: each extra $10,000 goes with about <b>${(Math.abs(fit.slope) * 10000).toFixed(1)} points ${fit.slope < 0 ? 'less' : 'more'}</b> APR (r = ${pearson(P.map(r => r.amt), P.map(r => r.apr)).toFixed(2)}). Rate is mostly driven by credit risk, so this is not a causal effect of size. The scatter shows ${fmt(sm.length)} of ${fmt(P.length)} loans.`;
    const qs = new Map(); R.forEach(r => { const k = qKey(r.q); if (k) qs.set(k, (qs.get(k) || 0) + 1); }); const qk = [...qs.keys()].sort((a, b) => a - b);
    if (qk.length) { bar('#c-q', qk.map(k => `Q${k % 10} ${Math.floor(k / 10)}`), qk.map(k => qs.get(k))); const busy = qk.sort((a, b) => qs.get(b) - qs.get(a))[0]; $('#t-q').innerHTML = `The busiest quarter was <b>Q${busy % 10} ${Math.floor(busy / 10)}</b> with ${fmt(qs.get(busy))} loans.`; }
  }
}
