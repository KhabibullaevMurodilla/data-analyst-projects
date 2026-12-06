// Statistics helpers. No dependencies. Cross-checked against scipy/statsmodels in tests.
export function normCdf(z) {
  const s = z < 0 ? -1 : 1, x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + s * y);
}
export function normInv(p) { // Acklam's algorithm, rel. error ~1e-9
  if (p <= 0) return -Infinity; if (p >= 1) return Infinity;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const lo = 0.02425, hi = 1 - lo; let q, r;
  if (p < lo) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > hi) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  q = p - 0.5; r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Two-proportion z-test. group 1 = control, group 2 = treatment. alt: 'two' | 'greater' | 'less' (treatment vs control). */
export function twoProp(x1, n1, x2, n2, alt = 'two') {
  if (!(n1 > 0 && n2 > 0) || x1 < 0 || x2 < 0 || x1 > n1 || x2 > n2) throw new Error('Conversions must be between 0 and the number of visitors in each group.');
  const p1 = x1 / n1, p2 = x2 / n2, pool = (x1 + x2) / (n1 + n2), diff = p2 - p1;
  const se0 = Math.sqrt(pool * (1 - pool) * (1 / n1 + 1 / n2)), se1 = Math.sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2);
  const z = se0 > 0 ? diff / se0 : 0;
  const p = alt === 'greater' ? 1 - normCdf(z) : alt === 'less' ? normCdf(z) : 2 * (1 - normCdf(Math.abs(z)));
  return {p1, p2, pool, diff, rel: p1 > 0 ? diff / p1 : null, z, p, se0, se1, ci: [diff - 1.96 * se1, diff + 1.96 * se1]};
}
/** Sample ratio mismatch: is the split different from the planned ratio (default 50/50)? */
export function srm(n1, n2, share1 = 0.5) {
  const n = n1 + n2, z = (n1 - n * share1) / Math.sqrt(n * share1 * (1 - share1));
  return {z, p: 2 * (1 - normCdf(Math.abs(z)))};
}
export function sampleSize(base, lift, alpha = 0.05, power = 0.8) { // per group, two-sided, absolute lift
  if (!(base > 0 && base < 1) || !(lift > 0) || base + lift >= 1) throw new Error('Enter a baseline between 0 and 100% and a positive lift that keeps the rate below 100%.');
  const za = normInv(1 - alpha / 2), zb = normInv(power), p2 = base + lift;
  return Math.ceil((za + zb) ** 2 * (base * (1 - base) + p2 * (1 - p2)) / lift ** 2);
}
export function mde(base, n, alpha = 0.05, power = 0.8) { return (normInv(1 - alpha / 2) + normInv(power)) * Math.sqrt(2 * base * (1 - base) / n); }
export function powerFor(base, lift, n, alpha = 0.05) {
  const p2 = base + lift, se = Math.sqrt(base * (1 - base) / n + p2 * (1 - p2) / n), za = normInv(1 - alpha / 2);
  return 1 - normCdf(za - lift / se) + normCdf(-za - lift / se);
}

export const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
export function quantile(a, q) { const s = [...a].sort((x, y) => x - y); if (!s.length) return NaN; const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); }
export const median = a => quantile(a, 0.5);
export function pearson(x, y) {
  const n = x.length; if (n < 3) return NaN; const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}
/** Simple OLS with slope standard error and 95% CI (normal approx, fine for n >= 30). */
export function ols(x, y) {
  const n = x.length, mx = mean(x), my = mean(y); let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  const slope = sxy / sxx, intercept = my - slope * mx; let sse = 0, sst = 0;
  for (let i = 0; i < n; i++) { sse += (y[i] - intercept - slope * x[i]) ** 2; sst += (y[i] - my) ** 2; }
  const se = Math.sqrt(sse / (n - 2) / sxx), r2 = sst ? 1 - sse / sst : NaN;
  return {slope, intercept, r2, se, ci: [slope - 1.96 * se, slope + 1.96 * se], n};
}
export function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function bootstrapMedianCI(a, B = 800, seed = 1) {
  if (a.length < 2) return [NaN, NaN]; const rnd = mulberry32(seed), n = a.length, meds = new Array(B);
  for (let b = 0; b < B; b++) { const s = new Array(n); for (let i = 0; i < n; i++) s[i] = a[Math.floor(rnd() * n)]; meds[b] = median(s); }
  return [quantile(meds, 0.025), quantile(meds, 0.975)];
}
export function movingAverage(a, w) { // trailing window; null until the window is full or if any value missing
  return a.map((_, i) => { if (i < w - 1) return null; let s = 0; for (let j = i - w + 1; j <= i; j++) { if (a[j] == null) return null; s += a[j]; } return s / w; });
}
export function iqrOutliers(a, k = 1.5) { const q1 = quantile(a, .25), q3 = quantile(a, .75), i = q3 - q1; return {lo: q1 - k * i, hi: q3 + k * i, q1, q3}; }
/** Annual means from daily values. A year counts only if >= minShare of its days are present (drops partial years). */
export function annualMeans(dates, values, minShare = 0.95) {
  const acc = new Map();
  for (let i = 0; i < dates.length; i++) { const v = values[i]; if (v == null || Number.isNaN(v)) continue; const y = +dates[i].slice(0, 4); const o = acc.get(y) || {s: 0, n: 0}; o.s += v; o.n++; acc.set(y, o); }
  const out = [];
  for (const [y, {s, n}] of [...acc].sort((a, b) => a[0] - b[0])) { const days = (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 366 : 365; if (n / days >= minShare) out.push({year: y, mean: s / n}); }
  return out;
}

// ---- chi-square, Kruskal-Wallis, logistic regression ----
function lgamma(x) { // Lanczos
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1; let a = c[0]; const t = x + g + 0.5; for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
/** Upper regularised incomplete gamma Q(a, x). */
function gammaQ(a, x) {
  if (x <= 0) return 1;
  if (x < a + 1) { let sum = 1 / a, term = sum; for (let n = 1; n < 500; n++) { term *= x / (a + n); sum += term; if (Math.abs(term) < Math.abs(sum) * 1e-14) break; } return 1 - sum * Math.exp(-x + a * Math.log(x) - lgamma(a)); }
  let b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-14) break; }
  return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}
export const chi2sf = (x, k) => gammaQ(k / 2, x / 2);
/** Kruskal-Wallis H test across groups (arrays of numbers), with tie correction. */
export function kruskal(groups) {
  groups = groups.filter(g => g.length); if (groups.length < 2) throw new Error('Need at least two groups.');
  const all = groups.flatMap((g, gi) => g.map(v => [v, gi])).sort((a, b) => a[0] - b[0]), N = all.length, rank = new Array(N); let tie = 0;
  for (let i = 0; i < N;) { let j = i; while (j + 1 < N && all[j + 1][0] === all[i][0]) j++; const r = (i + j) / 2 + 1; for (let k = i; k <= j; k++) rank[k] = r; const t = j - i + 1; tie += t ** 3 - t; i = j + 1; }
  const sums = new Array(groups.length).fill(0); all.forEach((x, i) => { sums[x[1]] += rank[i]; });
  let H = 12 / (N * (N + 1)) * sums.reduce((s, r, i) => s + r * r / groups[i].length, 0) - 3 * (N + 1);
  H /= 1 - tie / (N ** 3 - N);
  return {H, df: groups.length - 1, p: chi2sf(H, groups.length - 1)};
}
function solve(A, b) { // Gaussian elimination with partial pivoting
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (Math.abs(M[p][c]) < 1e-12) throw new Error('singular'); [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
  return M.map((r, i) => r[n] / r[i]);
}
function invert(A) { const n = A.length; return Array.from({length: n}, (_, j) => solve(A, Array.from({length: n}, (_, i) => i === j ? 1 : 0))).map((col, j, all) => all.map(c => c[j])).map((_, i, all) => all.map(c => c[i])); }
/** Logistic regression by Newton-Raphson. X rows include the intercept column. Returns coef, se, z, p (Wald). */
export function logit(X, y, maxIter = 50) {
  const n = X.length, k = X[0].length; let beta = new Array(k).fill(0), ll0 = 0;
  for (let it = 0; it < maxIter; it++) {
    const grad = new Array(k).fill(0), H = Array.from({length: k}, () => new Array(k).fill(0));
    for (let i = 0; i < n; i++) { let eta = 0; for (let j = 0; j < k; j++) eta += X[i][j] * beta[j]; const p = 1 / (1 + Math.exp(-eta)), w = p * (1 - p), r = y[i] - p;
      for (let j = 0; j < k; j++) { grad[j] += X[i][j] * r; for (let l = j; l < k; l++) H[j][l] += w * X[i][j] * X[i][l]; } }
    for (let j = 0; j < k; j++) for (let l = 0; l < j; l++) H[j][l] = H[l][j];
    let step; try { step = solve(H, grad); } catch { throw new Error('The regression could not be fitted. A column may be constant or perfectly predict the outcome.'); }
    beta = beta.map((b, j) => b + step[j]);
    if (Math.max(...step.map(Math.abs)) < 1e-8) { const cov = invert(H), se = cov.map((r, i) => Math.sqrt(r[i])); return {coef: beta, se, z: beta.map((b, i) => b / se[i]), p: beta.map((b, i) => 2 * (1 - normCdf(Math.abs(b / se[i]))))}; }
  }
  throw new Error('The regression did not converge.');
}
