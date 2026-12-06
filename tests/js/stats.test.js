import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as S from '../../site/js/lib/stats.js';
const F = JSON.parse(readFileSync(new URL('../fixtures/stats_cases.json', import.meta.url)));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} got ${a}, want ${b}`);

test('normCdf matches scipy', () => F.normCdf.forEach(([z, v]) => near(S.normCdf(z), v, 2e-7, `z=${z}`)));
test('normInv matches scipy', () => F.normInv.forEach(([p, v]) => near(S.normInv(p), v, 1e-6, `p=${p}`)));
test('twoProp z and p match statsmodels', () => F.twoProp.forEach(c => {
  const [x1, n1, x2, n2] = c.in, r = S.twoProp(x1, n1, x2, n2, 'two'); near(r.z, c.z, 1e-9); near(r.p, c.p_two, 3e-7);
  near(S.twoProp(x1, n1, x2, n2, 'greater').p, c.p_greater, 3e-7);
}));
test('real experiment: p = 0.905 one-sided, not 0.45', () => {
  const r = S.twoProp(17489, 145274, 17264, 145310, 'greater'); near(r.p, 0.9051, 1e-3); assert.ok(r.diff < 0);
});
test('sampleSize and mde match Python', () => {
  F.sampleSize.forEach(([b, l, n]) => assert.equal(S.sampleSize(b, l), n));
  F.mde.forEach(([b, n, v]) => near(S.mde(b, n), v, 1e-9));
});
test('sampleSize rejects impossible input', () => { assert.throws(() => S.sampleSize(0.99, 0.02)); assert.throws(() => S.sampleSize(0, 0.01)); });
test('twoProp rejects bad counts', () => { assert.throws(() => S.twoProp(10, 5, 1, 5)); assert.throws(() => S.twoProp(1, 0, 1, 5)); });
test('srm flags a lopsided split and accepts a fair one', () => { assert.ok(S.srm(1000, 1300).p < 0.001); assert.ok(S.srm(145274, 145310).p > 0.9); });
test('ols matches scipy linregress', () => { const o = F.ols, r = S.ols(o.x, o.y); near(r.slope, o.slope, 1e-10); near(r.intercept, o.intercept, 1e-9); near(r.se, o.se, 1e-10); near(Math.sqrt(r.r2), Math.abs(o.r), 1e-10); near(S.pearson(o.x, o.y), o.r, 1e-10); });
test('quantile matches numpy', () => Object.entries(F.quantile.q).forEach(([q, v]) => near(S.quantile(F.quantile.a, +q), v, 1e-9)));
test('annualMeans matches pandas and drops partial years', () => {
  const r = S.annualMeans(F.annual.dates, F.annual.values), exp = F.annual.expected;
  assert.deepEqual(r.map(x => x.year), Object.keys(exp).map(Number)); r.forEach(x => near(x.mean, exp[x.year], 1e-9));
});
test('annualMeans ignores nulls', () => { const d = Array.from({length: 365}, (_, i) => new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10)); assert.equal(S.annualMeans(d, d.map((_, i) => i < 30 ? null : 5)).length, 0); assert.equal(S.annualMeans(d, d.map((_, i) => i < 10 ? null : 5))[0].mean, 5); });
test('movingAverage is trailing and null until full', () => assert.deepEqual(S.movingAverage([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]));
test('bootstrap CI brackets the median and is reproducible', () => {
  const a = F.quantile.a, ci = S.bootstrapMedianCI(a, 500, 9), m = S.median(a); assert.ok(ci[0] < m && m < ci[1]); assert.deepEqual(ci, S.bootstrapMedianCI(a, 500, 9));
});
test('powerFor is about 80% at the sample size sampleSize returns', () => { const n = S.sampleSize(0.12, 0.01); near(S.powerFor(0.12, 0.01, n), 0.8, 0.01); });

test('chi2sf matches scipy', () => F.chi2sf.forEach(([x, k, v]) => near(S.chi2sf(x, k), v, 1e-9 + v * 1e-6, `x=${x} k=${k}`)));
test('Kruskal-Wallis matches scipy (with ties)', () => { const r = S.kruskal(F.kruskal.groups); near(r.H, F.kruskal.H, 1e-9); near(r.p, F.kruskal.p, 1e-9 + F.kruskal.p * 1e-6); });
test('logistic regression matches statsmodels', () => {
  const r = S.logit(F.logit.X, F.logit.y); F.logit.coef.forEach((c, i) => { near(r.coef[i], c, 1e-6, 'coef' + i); near(r.se[i], F.logit.se[i], 1e-6, 'se' + i); near(r.p[i], F.logit.p[i], 3e-7, 'p' + i); });
});
test('logistic regression explains a failure instead of looping', () => assert.throws(() => S.logit([[1, 0], [1, 0], [1, 0]], [1, 0, 1]), /could not be fitted/));
