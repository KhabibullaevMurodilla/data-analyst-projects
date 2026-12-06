// Global mean temperature anomaly, NASA GISTEMP (relative to 1951-1980), via the open "datasets/global-temp" mirror on GitHub.
// raw.githubusercontent.com allows browser requests. CSV columns: Source,Year,Mean (GCAG and GISTEMP rows are mixed).
import {getJSON, FeedError, store} from '../lib/net.js';
import {parseCSV} from '../lib/csv.js';
export const GLOBAL_URL = 'https://raw.githubusercontent.com/datasets/global-temp/main/data/annual.csv';
const DAY = 864e5;
export function parseGlobal(text) {
  const p = parseCSV(text), si = p.headers.indexOf('Source'), yi = p.headers.indexOf('Year'), mi = p.headers.indexOf('Mean');
  if (si < 0 || yi < 0 || mi < 0) throw new FeedError('The global temperature file has an unexpected layout.', {feed: 'Global temperature'});
  const out = p.rows.filter(r => r[si] === 'GISTEMP').map(r => ({year: +r[yi], anomaly: +r[mi]})).filter(r => Number.isFinite(r.year) && Number.isFinite(r.anomaly)).sort((a, b) => a.year - b.year);
  if (out.length < 50) throw new FeedError('The global temperature file had too few years.', {feed: 'Global temperature'});
  return out;
}
export async function loadGlobal() {
  const key = 'global-gistemp', c = store.get(key);
  if (c && Date.now() - c.t < 7 * DAY) return {series: c.d, fromCache: true, cachedAt: c.t};
  try {
    const res = await fetch(GLOBAL_URL); if (!res.ok) throw new Error('HTTP ' + res.status);
    const series = parseGlobal(await res.text()); store.set(key, {t: Date.now(), d: series}); return {series, fromCache: false, cachedAt: Date.now()};
  } catch (e) {
    if (c) return {series: c.d, fromCache: true, stale: true, cachedAt: c.t};
    throw e instanceof FeedError ? e : new FeedError('Could not load the global temperature series. Check your connection.', {feed: 'Global temperature'});
  }
}
