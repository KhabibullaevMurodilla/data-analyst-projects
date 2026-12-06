// Network layer: timeout, retry with backoff, localStorage cache, and a feed-status registry the UI shows.
const listeners = new Set(), status = {};
export const feedStatus = () => ({...status});
export const onStatus = fn => (listeners.add(fn), () => listeners.delete(fn));
function setStatus(feed, state, message = '') { status[feed] = {state, message, at: Date.now()}; listeners.forEach(f => f(feedStatus())); }

const store = {
  get(k) { try { const v = localStorage.getItem('dal:' + k); return v ? JSON.parse(v) : null; } catch { return null; } },
  set(k, v) { try { localStorage.setItem('dal:' + k, JSON.stringify(v)); } catch { /* quota or private mode: ignore */ } },
};
export {store};

export class FeedError extends Error { constructor(msg, {status, feed} = {}) { super(msg); this.status = status; this.feed = feed; } }

/**
 * getJSON(url, {feed, cacheKey, ttlMs}) -> {data, fromCache, cachedAt}
 * Fresh cache wins. Otherwise fetch (2 retries on network/5xx/429). If the network fails but an
 * older cached copy exists, return it flagged fromCache so the UI can say so.
 */
export async function getJSON(url, {feed, cacheKey, ttlMs = 0, timeoutMs = 20000, retries = 2} = {}) {
  const cached = cacheKey ? store.get(cacheKey) : null;
  if (cached && ttlMs && Date.now() - cached.t < ttlMs) { setStatus(feed, 'ok', 'cached'); return {data: cached.d, fromCache: true, cachedAt: cached.t}; }
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {signal: ctl.signal, headers: {accept: 'application/json'}});
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) throw new FeedError(`${feed} is busy (HTTP ${res.status}).`, {status: res.status, feed});
      let body; try { body = await res.json(); } catch { throw new FeedError(`${feed} sent an unreadable reply.`, {status: res.status, feed}); }
      if (!res.ok) throw Object.assign(new FeedError(body?.reason || `${feed} refused the request (HTTP ${res.status}).`, {status: res.status, feed}), {fatal: true});
      if (cacheKey) store.set(cacheKey, {t: Date.now(), d: body});
      setStatus(feed, 'ok', 'live');
      return {data: body, fromCache: false, cachedAt: Date.now()};
    } catch (e) {
      clearTimeout(timer); lastErr = e.name === 'AbortError' ? new FeedError(`${feed} took too long to answer.`, {feed}) : (e instanceof FeedError ? e : new FeedError(`Could not reach ${feed}. Check your connection.`, {feed}));
      if (e.fatal) break;
      if (attempt < retries) await new Promise(r => setTimeout(r, 600 * 2 ** attempt));
    }
  }
  if (cached) { setStatus(feed, 'cache', lastErr.message); return {data: cached.d, fromCache: true, cachedAt: cached.t, stale: true}; }
  setStatus(feed, 'error', lastErr.message); throw lastErr;
}
export async function getStatic(url) { const r = await fetch(url); if (!r.ok) throw new Error(`Could not load ${url}`); return r.json(); }
