// Open-Meteo: geocoding, forecast and ERA5 history. Free for non-commercial use, data CC BY 4.0. https://open-meteo.com/
import {getJSON, FeedError, store} from '../lib/net.js';
import {annualMeans} from '../lib/stats.js';
const HOUR = 36e5, DAY = 24 * HOUR;
export const WMO = {0: 'Clear sky', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Rain showers', 81: 'Rain showers', 82: 'Violent showers', 85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, hail'};
export async function geocode(name) {
  const q = name.trim(); if (q.length < 2) return [];
  const {data} = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`, {feed: 'Open-Meteo', cacheKey: 'geo-' + q.toLowerCase(), ttlMs: 30 * DAY});
  return (data.results || []).map(r => ({name: r.name, country: r.country, admin: r.admin1, lat: r.latitude, lon: r.longitude, tz: r.timezone}));
}
export async function forecast(lat, lon) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto&forecast_days=7`;
  const {data, fromCache, cachedAt, stale} = await getJSON(u, {feed: 'Open-Meteo', cacheKey: `fc-${lat.toFixed(2)},${lon.toFixed(2)}`, ttlMs: 15 * 60e3});
  if (!data.current || !data.daily) throw new FeedError('Open-Meteo sent an incomplete forecast.', {feed: 'Open-Meteo'});
  return {current: data.current, units: data.current_units, daily: data.daily, tz: data.timezone, fromCache, cachedAt, stale};
}
/** Annual mean temperature since 1950 (complete years only). */
export async function history(lat, lon, startYear = 1950) {
  const end = new Date().getFullYear() - 1;
  const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${startYear}-01-01&end_date=${end}-12-31&daily=temperature_2m_mean&timezone=GMT`;
  const r = await getJSON(u, {feed: 'Open-Meteo', timeoutMs: 45000});
  const d = r.data.daily; if (!d?.time || !d.temperature_2m_mean) throw new FeedError('Open-Meteo sent no temperature history for this place.', {feed: 'Open-Meteo'});
  const annual = annualMeans(d.time, d.temperature_2m_mean);
  if (annual.length < 20) throw new FeedError('Not enough complete years of history for this place.', {feed: 'Open-Meteo'});
  return {annual, fromCache: false};
}
/** History is large, so cache only the compact annual result (kept 30 days). */
export async function historyCached(lat, lon) {
  const key = `hist2-${lat.toFixed(1)},${lon.toFixed(1)}`, c = store.get(key);
  if (c && Date.now() - c.t < 30 * DAY) return {annual: c.annual, fromCache: true, cachedAt: c.t};
  try { const h = await history(lat, lon); store.set(key, {t: Date.now(), annual: h.annual}); return {...h, cachedAt: Date.now()}; }
  catch (e) { if (c) return {annual: c.annual, fromCache: true, stale: true, cachedAt: c.t}; throw e; }
}
