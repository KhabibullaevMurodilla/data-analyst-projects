import {onStatus, feedStatus} from './lib/net.js';
export const $ = (sel, el = document) => el.querySelector(sel);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const fmt = (v, d = 0) => v == null || Number.isNaN(v) ? '–' : Number(v).toLocaleString('en-GB', {maximumFractionDigits: d, minimumFractionDigits: d});
export const pct = (v, d = 2) => (v * 100).toFixed(d) + '%';
export const sign = (v, d = 2) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d);
export const PALETTE = ['#2563B0', '#D2562B', '#1B8A5A', '#8A4FBF', '#0E8FA3', '#C03A74', '#7A6A1B', '#5C6B7A'];
export const AMBER = '#E5A100';
const charts = new WeakMap();
export function chart(canvas, config) {
  charts.get(canvas)?.destroy();
  Chart.defaults.font.family = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  Chart.defaults.color = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#556174';
  const c = new Chart(canvas, config); charts.set(canvas, c); return c;
}
export const html = (strings, ...vals) => strings.reduce((a, s, i) => a + s + (i < vals.length ? vals[i] : ''), '');
export function banner(kind, text, retry) { // kind: info | warn | error
  return `<div class="banner ${kind}" role="${kind === 'error' ? 'alert' : 'status'}"><span>${text}</span>${retry ? `<button type="button" class="ghost" data-retry>Try again</button>` : ''}</div>`;
}
export function spinner(label = 'Loading') { return `<p class="loading" role="status"><span class="spin" aria-hidden="true"></span>${esc(label)}…</p>`; }
export function ago(t) { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; }
export function mountStatus(el) {
  const draw = st => {
    const feeds = Object.entries(st);
    el.innerHTML = feeds.length ? feeds.map(([n, s]) => `<span class="pill ${s.state}" title="${esc(s.message)}"><i aria-hidden="true"></i>${esc(n)}: ${s.state === 'ok' ? (s.message === 'cached' ? 'ok (cached)' : 'live') : s.state === 'cache' ? 'offline, showing saved' : 'unreachable'}</span>`).join('') : '';
  };
  onStatus(draw); draw(feedStatus());
}
export function download(name, text, type = 'text/plain') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
