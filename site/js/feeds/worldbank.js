// World Bank Indicators API (v2). Free, no key, CC BY 4.0. https://datahelpdesk.worldbank.org/knowledgebase/articles/898581
import {getJSON, getStatic, FeedError} from '../lib/net.js';
const BASE = 'https://api.worldbank.org/v2', DAY = 864e5;
export const INDICATORS = [
  {id: 'SP.DYN.LE00.IN', snap: 'life_expectancy_years', label: 'Life expectancy at birth', unit: 'years', dec: 1},
  {id: 'NY.GNP.PCAP.PP.CD', snap: 'gnipercapita_ppp_current_international', label: 'GNI per capita, PPP', unit: 'current international $', dec: 0},
  {id: 'NY.GDP.PCAP.PP.KD', snap: null, label: 'GDP per capita, PPP (constant dollars)', unit: 'constant international $', dec: 0},
  {id: 'SL.EMP.TOTL.SP.ZS', snap: 'aged_15plus_employment_rate_percent', label: 'Employment rate, ages 15+', unit: '% of population', dec: 1},
  {id: 'SI.POV.GINI', snap: 'gini', label: 'Income inequality (Gini index)', unit: '0 = equal, 100 = unequal', dec: 1},
  {id: 'NY.GDP.MKTP.PP.KD', snap: 'total_gdp_ppp_inflation_adjusted', label: 'Total GDP, PPP (constant dollars)', unit: 'constant international $', dec: 0},
  {id: null, snap: 'hdi_human_development_index', snapOnly: true, label: 'Human development index', unit: '0 to 1', dec: 3},
  {id: 'SP.POP.TOTL', snap: null, label: 'Population', unit: 'people', dec: 0},
  {id: 'IT.NET.USER.ZS', snap: null, label: 'Internet users', unit: '% of population', dec: 1},
  {id: 'FP.CPI.TOTL.ZG', snap: null, label: 'Inflation, consumer prices', unit: '% per year', dec: 1},
];
const DAYS30 = 30 * DAY;

/** Parse one World Bank JSON page: [meta, rows] or [{message:[...]}]. */
export function parseRows(json) {
  if (!Array.isArray(json)) throw new FeedError('World Bank sent an unexpected reply.', {feed: 'World Bank'});
  if (json[0]?.message) throw new FeedError(json[0].message[0]?.value || 'World Bank rejected the request.', {feed: 'World Bank'});
  const rows = json[1] || [];
  return rows.map(r => ({code: r.countryiso3code || r.country?.id, name: r.country?.value, year: +r.date, value: r.value == null ? null : +r.value}))
             .filter(r => r.code && Number.isFinite(r.year));
}
export const GROUPS = new Set(['WLD', 'HIC', 'UMC', 'LMC', 'LIC', 'EAS', 'ECS', 'LCN', 'MEA', 'NAC', 'SAS', 'SSF']);
/** -> {countries:[{code,name,region}], groups:[{code,name}]}; groups are World Bank aggregates such as income levels and regions. */
export async function loadCountries() {
  const {data} = await getJSON(`${BASE}/country?format=json&per_page=400`, {feed: 'World Bank', cacheKey: 'wb-countries', ttlMs: 30 * DAY});
  if (!Array.isArray(data) || !data[1]) throw new FeedError('World Bank sent an unexpected country list.', {feed: 'World Bank'});
  const by = (a, b) => a.name.localeCompare(b.name);
  return {countries: data[1].filter(c => c.region?.value !== 'Aggregates').map(c => ({code: c.id, name: c.name, region: c.region.value, income: c.incomeLevel?.value})).sort(by),
          groups: data[1].filter(c => GROUPS.has(c.id)).map(c => ({code: c.id, name: c.name, group: true})).sort(by)};
}
/** Every country's value in one year (or its latest value when year is null). -> {CODE:{value,year,name}} */
export async function loadYear(indicator, year) {
  const q = year ? `date=${year}` : 'mrnev=1';
  const r = await getJSON(`${BASE}/country/all/indicator/${indicator}?format=json&per_page=400&${q}`, {feed: 'World Bank', cacheKey: `wb-all-${indicator}-${year || 'latest'}`, ttlMs: DAY});
  const out = {}; for (const row of parseRows(r.data)) if (row.value != null) out[row.code] = {value: row.value, year: row.year, name: row.name};
  return out;
}
/** series -> {byCode:{CODE:{year:value}}, names:{CODE:name}, fromCache, cachedAt} */
export async function loadSeries(indicator, codes, from = 1990) {
  const to = new Date().getFullYear();
  const url = `${BASE}/country/${codes.join(';')}/indicator/${indicator}?format=json&per_page=2000&date=${from}:${to}`;
  const r = await getJSON(url, {feed: 'World Bank', cacheKey: `wb-${indicator}-${[...codes].sort().join(',')}-${from}`, ttlMs: DAY});
  const byCode = {}, names = {};
  for (const row of parseRows(r.data)) { names[row.code] = row.name; if (row.value != null) (byCode[row.code] ||= {})[row.year] = row.value; }
  return {byCode, names, fromCache: r.fromCache, cachedAt: r.cachedAt, stale: r.stale};
}
/** Offline snapshot (Gapminder, 2000-2013) used only when the live feed cannot be reached at all. */
export async function loadSnapshot() {
  const s = await getStatic('data/countries.json');
  const countries = Object.keys(s.indicators.life_expectancy_years.data).sort().map(n => ({code: n, name: n, region: 'Snapshot'}));
  const series = (snapKey, codes) => { const d = s.indicators[snapKey].data, byCode = {}; for (const c of codes) { const arr = d[c] || []; arr.forEach((v, i) => { if (v != null) (byCode[c] ||= {})[s.years[i]] = v; }); } return {byCode, names: Object.fromEntries(codes.map(c => [c, c]))}; };
  const atYear = (snapKey, year) => { const d = s.indicators[snapKey].data, i = s.years.indexOf(year), out = {}; if (i < 0) return out; for (const c of Object.keys(d)) if (d[c][i] != null) out[c] = {value: d[c][i], year, name: c}; return out; };
  const latest = snapKey => { const d = s.indicators[snapKey].data, out = {}; for (const c of Object.keys(d)) { const arr = d[c]; for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) { out[c] = {value: arr[i], year: s.years[i], name: c}; break; } } return out; };
  return {countries, series, latest, atYear, years: s.years};
}
