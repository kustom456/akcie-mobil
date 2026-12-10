/* Živé ceny: Finnhub (akcie USA), Binance (krypto), Alpha Vantage (európske tituly).
   Rovnaké zdroje a pravidlá ako v aplikácii na Macu (quotes.py). */
(function (root) {
  "use strict";
  const NAMES = { finnhub: "Finnhub", binance: "Binance", alphavantage: "Alpha Vantage", yahoo: "Yahoo Finance" };
  const INFO = { finnhub: "USA", binance: "krypto", alphavantage: "EU" };
  const TTL = { finnhub: 60e3, binance: 60e3, alphavantage: 90 * 60e3 };
  let AV_GAP = 1300; // pauza medzi volaniami Alpha Vantage (kľúč zdarma: 1 volanie za sekundu)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const AV_LIMIT = 24, AVX = { L: "LON", DE: "DEX", AS: "AMS", PA: "PAR", F: "FRK" };
  const URLS = { finnhub: "https://finnhub.io/api/v1/quote", binance: "https://data-api.binance.vision/api/v3/ticker/24hr", alphavantage: "https://www.alphavantage.co/query" };

  function route(tk) {
    const t = String(tk).toUpperCase().trim(), m = /^([A-Z0-9]+)-(USD|EUR|USDT|USDC|GBP|BTC)$/.exec(t);
    if (m) return ["binance", m[1] + (m[2] === "USD" || m[2] === "USDC" ? "USDT" : m[2])];
    if (t.startsWith("^") || t.includes("=")) return [null, null];
    if (t.includes(".")) { const i = t.lastIndexOf("."), suf = t.slice(i + 1); return AVX[suf] ? ["alphavantage", t.slice(0, i) + "." + AVX[suf]] : [null, null]; }
    return ["finnhub", t.replace(/-/g, ".")];
  }
  async function getJSON(url, params) {
    let r;
    try { r = await fetch(url + "?" + new URLSearchParams(params), { cache: "no-store" }); } catch (e) { throw new Error("bez spojenia"); }
    if (!r.ok) throw new Error("HTTP " + r.status);
    try { return await r.json(); } catch (e) { throw new Error("neplatná odpoveď"); }
  }
  async function finnhub(sym, key) {
    const j = await getJSON(URLS.finnhub, { symbol: sym, token: key });
    if (j.error) throw new Error(j.error);
    if (!j.c) return null;
    return { price: +j.c, prev: j.pc ? +j.pc : null, chg: j.dp ?? null, t: j.t || Math.floor(Date.now() / 1000) };
  }
  async function binance(sym) {
    const j = await getJSON(URLS.binance, { symbol: sym });
    if (!("lastPrice" in j)) return null;
    return { price: +j.lastPrice, prev: +j.prevClosePrice, chg: +j.priceChangePercent, t: Math.floor((j.closeTime || Date.now()) / 1000) };
  }
  async function alpha(sym, key) {
    const j = await getJSON(URLS.alphavantage, { function: "GLOBAL_QUOTE", symbol: sym, apikey: key }), g = j["Global Quote"] || {};
    if (!g["05. price"]) { const msg = [j.Information, j.Note, j["Error Message"]].filter(Boolean).join(" "), low = msg.toLowerCase();
      if (low.trim()) {
        if (/per second|spreading out|burst/.test(low)) throw new Error("burst");
        if (/invalid|missing/.test(low)) throw new Error("neplatný kľúč");
        if (/per day|premium|rate limit/.test(low)) throw new Error("limit: denný limit Alpha Vantage");
        throw new Error("odpoveď Alpha Vantage: " + msg.slice(0, 60));
      }
      return null; }
    const c = (g["10. change percent"] || "").replace("%", "");
    return { price: +g["05. price"], prev: g["08. previous close"] ? +g["08. previous close"] : null, chg: c ? +c : null, t: Math.floor(Date.now() / 1000) };
  }
  function sane(q, ref) {
    if (!q || !ref || ref <= 0) return q;
    const r = q.price / ref;
    if (r >= 0.6 && r <= 1.6) return q;
    for (const f of [0.01, 100]) if (r * f >= 0.8 && r * f <= 1.25) return { ...q, price: q.price * f, prev: q.prev ? q.prev * f : null, note: f === 0.01 ? "pence→libry" : "libry→pence" };
    return null;
  }
  const load = (store) => { try { return JSON.parse(store.get("akcie.q") || "{}"); } catch (e) { return {}; } };

  async function refresh(tickers, refs, keys, store, force = false, now = Date.now()) {
    let cache = load(store);
    if (cache.ver !== 2) cache = { ver: 2, q: cache.q || {}, f: {} }; // staré počítadlo mohlo byť omylom plné
    cache.q = cache.q || {}; cache.f = cache.f || {};
    const day = new Date(now).toISOString().slice(0, 10);
    cache.av = cache.av && cache.av.day === day ? cache.av : { day, count: 0 };
    const status = {}; for (const s of ["finnhub", "binance", "alphavantage"]) status[s] = { n: 0, ok: 0, fail: 0, t: null, error: null, skipped: null, live: 0 };
    const todo = { finnhub: [], binance: [], alphavantage: [] };
    for (const tk of tickers) {
      const [prov, sym] = route(tk); if (!prov) continue;
      status[prov].n++;
      const c = cache.q[tk];
      if (c && c.src === prov && !force && now - c.fetched < TTL[prov]) continue;
      if (!force && now - (cache.f[tk] || 0) < TTL[prov]) continue;
      if ((prov === "finnhub" || prov === "alphavantage") && !keys[prov]) { status[prov].skipped = "chýba kľúč"; continue; }
      todo[prov].push([tk, sym]);
    }
    const put = (tk, prov, q) => {
      q = sane(q, refs[tk]);
      if (!q) { cache.f[tk] = now; status[prov].fail++; status[prov].error = status[prov].error || "cena nesedí s referenčnou"; return; }
      cache.q[tk] = { ...q, fetched: now, src: prov }; status[prov].ok++;
    };
    const run = async (prov, tk, sym) => {
      try { const q = prov === "finnhub" ? await finnhub(sym, keys.finnhub) : await binance(sym); if (!q) throw new Error("symbol sa nenašiel"); put(tk, prov, q); }
      catch (e) { cache.f[tk] = now; status[prov].fail++; status[prov].error = status[prov].error || e.message; }
    };
    const jobs = [...todo.finnhub.map(([tk, s]) => ["finnhub", tk, s]), ...todo.binance.map(([tk, s]) => ["binance", tk, s])];
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map((j) => run(...j)));
    let first = true;
    for (const [tk, sym] of todo.alphavantage) {
      if (cache.av.count >= AV_LIMIT) { status.alphavantage.skipped = `denný limit ${AV_LIMIT} volaní`; break; }
      let q = null, err = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!first) await sleep(attempt ? 2.5 * AV_GAP : AV_GAP);
        first = false; cache.av.count++;
        try { q = await alpha(sym, keys.alphavantage); if (!q) throw new Error("symbol sa nenašiel"); err = null; break; }
        catch (e) { err = e.message; if (err !== "burst") break; }
      }
      if (err === null) { put(tk, "alphavantage", q); continue; }
      cache.f[tk] = now; status.alphavantage.fail++;
      status.alphavantage.error = err === "burst" ? "príliš rýchle volania (1/s), skúsim neskôr" : err;
      if (err.startsWith("limit")) cache.av.count = Math.max(cache.av.count, AV_LIMIT);
      if (err === "burst" || err.startsWith("limit") || err === "neplatný kľúč") break;
    }
    const set = new Set(tickers);
    for (const s of Object.keys(status)) {
      const ts = Object.entries(cache.q).filter(([tk, q]) => q.src === s && set.has(tk)).map(([, q]) => q.fetched);
      status[s].t = ts.length ? Math.max(...ts) : null; status[s].live = ts.length;
    }
    status.alphavantage.used_today = cache.av.count;
    store.set("akcie.q", JSON.stringify(cache));
    const quotes = {}; for (const tk of tickers) if (cache.q[tk]) quotes[tk] = cache.q[tk];
    return { quotes, status };
  }
  const cached = (store, tickers) => { const c = load(store).q || {}, o = {}; for (const tk of tickers) if (c[tk]) o[tk] = c[tk]; return o; };
  const hhmm = (ms) => ms ? new Date(ms).toLocaleTimeString("sk-SK", { hour: "2-digit", minute: "2-digit" }) : "";

  // prepočíta snapshot z Macu podľa cien, ktoré si mobil stiahol sám (rovnaké vzorce ako na Macu)
  function apply(snap, live) {
    if (!snap) return snap;
    const s = JSON.parse(JSON.stringify(snap)), pct = (a, b) => (b ? (a / b - 1) * 100 : null);
    let any = false;
    const upd = (p, q, isPos) => {
      p.cur = q.price; p.src = q.src; p.live = true; p.qtxt = hhmm(q.fetched);
      p.d1 = q.chg != null ? q.chg : (q.prev ? pct(q.price, q.prev) : p.d1);
      if (p.ref) { if (p.ref.d7) p.w1 = pct(q.price, p.ref.d7); if (p.ref.d30) p.m1 = pct(q.price, p.ref.d30); }
      if (isPos) { p.value = p.qty * q.price; p.pl = (q.price - p.avg) * p.qty; p.plpct = pct(q.price, p.avg); }
    };
    (s.positions || []).forEach((p) => { const q = live[p.tk]; if (q) { upd(p, q, true); any = true; } else p.live = false; });
    (s.watchlist || []).forEach((w) => { const q = live[w.tk]; if (q && !w.error) upd(w, q, false); else w.live = false; });
    if (!any) return s;
    const fx = s.fx || {}, rate = (c) => fx[c] ?? 1;
    (s.totals || []).forEach((t) => { t.value = s.positions.filter((p) => p.ccy === t.ccy).reduce((a, p) => a + p.value, 0); });
    if (s.allocation) {
      const a = s.allocation, tot = s.positions.reduce((x, p) => x + p.value * rate(p.ccy), 0), by = {};
      s.positions.forEach((p) => { const w = p.sectors || { other: 1 }; for (const k in w) by[k] = (by[k] || 0) + p.value * rate(p.ccy) * w[k]; });
      a.total = tot;
      a.rows.forEach((r) => {
        r.value = by[r.key] || 0; r.actual = tot ? r.value / tot * 100 : 0;
        if (r.target != null && tot) { const d = r.actual - r.target; r.status = d > a.tolerance ? "priveľa" : d < -a.tolerance ? "pridať" : "ok"; r.amount = (r.target - r.actual) / 100 * tot; }
      });
      a.rows.sort((x, y) => y.actual - x.actual || (y.target || 0) - (x.target || 0));
    }
    if (s.history && s.history.rows && s.history.rows.length) {
      const val = s.positions.reduce((x, p) => x + p.value * rate(p.ccy), 0), inv = s.positions.reduce((x, p) => x + p.qty * p.avg * rate(p.ccy), 0);
      const rows = s.history.rows, last = rows[rows.length - 1], today = new Date().toISOString().slice(0, 10), row = [today, val, inv, last[3], val - inv];
      if (last[0] === today) rows[rows.length - 1] = row; else rows.push(row);
    }
    return s;
  }
  const api = { setGap: (ms) => { AV_GAP = ms; }, NAMES, INFO, TTL, URLS, route, sane, refresh, cached, apply, hhmm };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Live = api;
})(typeof self !== "undefined" ? self : globalThis);
