"use strict";
const $app = document.getElementById("app");
const BUY = "#2563eb", HOLD = "#64748b", SELL = "#ea580c";
const SIG = { "DOKÚPIŤ": [BUY, "Dokúpiť"], "DRŽAŤ": [HOLD, "Držať"], "PREDAŤ": [SELL, "Predať"] };
const OUT = { "DOKÚPIŤ": "pozitívny", "DRŽAŤ": "neutrálny", "PREDAŤ": "negatívny" };
const DEC = { "KÚPIŤ TERAZ": [BUY, "Kúpiť teraz"], "POČKAŤ": [HOLD, "Počkať"], "NEKUPOVAŤ": [SELL, "Nekupovať"] };
const RISKC = { "nízke": "#22c55e", "zvýšené": "#f59e0b", "vysoká koncentrácia": "#ef4444" };
const ASSETS = { stock: "Akcie a ETF", crypto: "Kryptomeny" }, HZ = { short: "Krátkodobý · 1–3 mesiace", long: "Dlhodobý · 6–12+ mesiacov" };
const LS = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
  del: (k) => { try { localStorage.removeItem(k); } catch (e) {} },
};
let cached = null;
try { cached = JSON.parse(LS.get("akcie.snap") || "null"); } catch (e) {}
const qstore = { get: (k) => LS.get(k), set: (k, v) => LS.set(k, v) };
const tickersOf = (r) => r ? [...new Set([...(r.positions || []).map((p) => p.tk), ...(r.watchlist || []).filter((w) => !w.error).map((w) => w.tk)])] : [];
const state = { raw: cached, snap: null, live: {}, qstatus: null, qbusy: false, view: "home", back: "home", src: "pos", tk: null, rset: "stock.short", sort: LS.get("akcie.sort", "Hodnota"),
                dir: LS.get("akcie.dir", "↓"), period: LS.get("akcie.period", "1R"), busy: false, offline: false, error: "", last: 0, scroll: 0, privacy: LS.get("akcie.privacy") === "1" };

state.live = cached ? Live.cached(qstore, tickersOf(cached)) : {};
state.snap = Live.apply(cached, state.live);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmts = {};
const nf = (v, d = 2) => { if (v == null || isNaN(v)) return "–"; fmts[d] = fmts[d] || new Intl.NumberFormat("sk-SK", { minimumFractionDigits: d, maximumFractionDigits: d }); return fmts[d].format(v); };
const sg = (v, d = 2) => (v == null || isNaN(v)) ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + nf(Math.abs(v), d);
const cls = (v) => v > 0 ? "pos" : v < 0 ? "neg" : "muted";
const pc = (v) => (v == null || isNaN(v)) ? '<b class="muted">–</b>' : `<b class="${cls(v)}">${v > 0 ? "▲" : v < 0 ? "▼" : "•"} ${nf(Math.abs(v))} %</b>`;
const SCR = "5207391864";
// súkromný režim: sumy sa nahradia pomiešanými číslicami a rozmažú (skutočná hodnota sa nezobrazí)
const A = (s) => state.privacy ? `<span class="pv">${esc(String(s).replace(/\d/g, (d) => SCR[+d]))}</span>` : s;
const nz = (v) => (v == null || isNaN(v)) ? -1e9 : v;
const trim = (s) => s.replace(/,?0+$/, "");
const chip = (sig, extra = "") => SIG[sig] ? `<span class="chip ${extra}" style="background:${SIG[sig][0]}">${SIG[sig][1]}</span>` : '<span class="muted">–</span>';
const dchip = (d) => DEC[d] ? `<span class="chip" style="background:${DEC[d][0]}">${DEC[d][1]}</span>` : "";
// férová cena: hodnoty pripravil notebook, značku prepočítame podľa aktuálnej (aj živej) ceny
const fairOf = (p) => {
  const f = p.fair, m = ((state.snap || {}).fair_cfg || {}).margin || 0;
  if (!f || !f.v || !p.cur) return null;
  return { f, diff: (f.v / p.cur - 1) * 100, below: p.cur < f.v * (1 - m / 100), m };
};
const fairBadge = (p) => { const x = fairOf(p); return x && x.below ? `<span class="fairb" title="Cena je pod férovou cenou">💎</span>` : ""; };
const fairBox = (p) => {
  const f = p.fair; if (!f) return "";
  const x = fairOf(p), rows = f.parts.map((q) => `<tr><td>${esc(q.name)}</td><td><b>${nf(q.v)}</b></td><td class="dim">${esc(q.note || "")} · ${esc(q.d)}</td></tr>`).join("") +
    (f.skipped || []).map((q) => `<tr><td class="dim">${esc(q.s)}</td><td class="dim">–</td><td class="dim">${esc(q.why)}</td></tr>`).join("");
  const head = x ? `<b>Férová cena ${nf(f.v)}</b> (priemer ${f.n === 1 ? "z 1 zdroja" : "z " + f.n + " zdrojov"}) · cena je ` + (x.below ? `<b class="pos">pod ňou o ${x.diff.toFixed(1)} %</b> 💎` : x.diff > 0 ? `pod ňou o ${x.diff.toFixed(1)} %, ale v rámci rezervy` : `nad ňou o ${(-x.diff).toFixed(1)} %`)
    : `<b>Férovú cenu sa nepodarilo určiť</b> (zdrojov ${f.n}, potrebné ${f.min || 1})`;
  return `<div class="fairbox">${head}<table>${rows}</table><div class="dim" style="margin-top:4px">Hodnoty počíta a nastavuje notebook; len odhad, nie poradenstvo.</div></div>`;
};
const badge = (a) => a === "crypto" ? '<span class="badge">krypto</span>' : "";
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? "práve teraz" : m < 60 ? `pred ${m} min` : m < 1440 ? `pred ${Math.round(m / 60)} h` : `pred ${Math.round(m / 1440)} d`; };
// spätná kompatibilita: starý snapshot (v1) mal jediný signál
const S_ = (p) => p.short || { sig: p.sig };
const L_ = (p) => p.long || { sig: p.sig, score: p.score, conf: p.conf, factors: p.factors || [] };
const ORD = { "DOKÚPIŤ": 0, "PREDAŤ": 1, "DRŽAŤ": 2 };

const SORTS = {
  "Hodnota": [(p) => p.value, true], "Zisk": [(p) => p.plpct, true], "24 h": [(p) => nz(p.d1), true],
  "Týždeň": [(p) => nz(p.w1), true], "Mesiac": [(p) => nz(p.m1), true], "Názov": [(p) => p.name.toLowerCase(), false],
  "Krátkodobý": [(p) => [ORD[S_(p).sig] ?? 3, -p.value], false], "Dlhodobý": [(p) => [ORD[L_(p).sig] ?? 3, -p.value], false],
};
function sorted(list) {
  const [key, high] = SORTS[state.sort] || SORTS["Hodnota"];
  const rev = high ? state.dir === "↓" : state.dir === "↑";
  const cmp = (a, b) => {
    const x = key(a), y = key(b);
    if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; }
    return x < y ? -1 : x > y ? 1 : 0;
  };
  return list.slice().sort((a, b) => rev ? -cmp(a, b) : cmp(a, b));
}

function status() {
  const s = state.snap;
  if (!s) return "Bez dát";
  const stale = Date.now() - Date.parse(s.generated_at) > 24 * 3600e3;
  return `${state.offline ? "⚠︎ offline · " : ""}údaje z Macu ${ago(s.generated_at)}${stale ? " · dlho nesynchronizované" : ""}`;
}
const topbar = (title) => `<div class="top"><div><h1>${title}</h1><div class="sub ${state.offline ? "warn" : ""}">${esc(status())}</div></div><div class="actions">` +
  `<button class="icon ${state.busy || state.qbusy ? "spin" : ""}" data-act="refresh" aria-label="Obnoviť">⟳</button><button class="icon" data-act="privacy" aria-label="Súkromný režim">${state.privacy ? "🙈" : "👁"}</button><button class="icon" data-act="charts" aria-label="Vývoj">📈</button><button class="icon" data-act="alloc" aria-label="Rozloženie">🥧</button><button class="icon" data-act="watch" aria-label="Sledované">★</button><button class="icon" data-act="rules" aria-label="Pravidlá">⚙︎</button></div></div>`;
const pill = (c, t, big = "") => `<span class="pill ${big}" style="--c:${c}"><i></i>${t}</span>`;
const srcTag = (p) => p.src ? `<span class="srcsm">${esc(Live.NAMES[p.src] || p.src)}${p.live ? "" : " · z Macu"}</span>` : "";
function srcStrip() {
  const raw = state.raw;
  if (!raw) return "";
  const keys = raw.quotes_cfg || {}, st = state.qstatus || {}, n = {};
  tickersOf(raw).forEach((t) => { const p = Live.route(t)[0]; if (p) n[p] = (n[p] || 0) + 1; });
  const chips = [];
  for (const s of ["finnhub", "binance", "alphavantage"]) {
    if (!n[s]) continue;
    const x = st[s], name = Live.NAMES[s], t = x && x.t ? Live.hhmm(x.t) : "";
    if (s !== "binance" && !keys[s]) chips.push(["#94a3b8", `${name}: mobil nemá kľúč, ceny z Macu`]);
    else if (!x && state.qbusy) chips.push(["#94a3b8", `${name}: načítavam…`]);
    else if (x && x.live === n[s]) chips.push(["#22c55e", `${name} · ${Live.INFO[s]} · naživo ${x.live}/${n[s]} · ${t}${s === "alphavantage" ? ` · limit ${x.used_today || 0}/24` : ""}`]);
    else if (x && x.live) chips.push(["#f59e0b", `${name} · ${x.live}/${n[s]} · ${t}${x.error ? " · " + x.error : ""}`]);
    else chips.push(["#ef4444", `${name}: nedostupné${x && (x.error || x.skipped) ? " (" + (x.error || x.skipped) + ")" : ""}, ceny z Macu`]);
  }
  chips.push(["#64748b", "Yahoo Finance: história, signály, sektory, kurzy (z Macu)"]);
  return `<div class="srcs"><div class="pills">${chips.map(([c, t]) => pill(c, esc(t))).join("")}</div><div class="dim">Mac aj mobil berú ceny z rovnakých zdrojov.</div></div>`;
}
const chips2 = (s, l) => `<div class="ch2"><div><small>Krátk.</small>${chip(s, "sm")}</div><div><small>Dlh.</small>${chip(l, "sm")}</div></div>`;

function homeView() {
  const s = state.snap, err = state.error ? `<p class="err">${esc(state.error)}</p>` : "";
  const head = topbar("Moje akcie");
  if (!s) return head + err + `<div class="empty"><b>Zatiaľ žiadne dáta.</b><p class="muted">Na Macu v aplikácii otvor záložku Mobil a klikni na Synchronizovať teraz, potom stlač ⟳.</p></div>`;
  const P = s.positions, count = (f) => P.filter(f).length;
  const tots = s.totals.map((t) => {
    const d = t.invested ? t.value - t.invested : null;
    return `<div class="tot"><div class="t-l">Hodnota portfólia (${esc(t.ccy)})</div><div class="t-v">${A(nf(t.value))}</div>` +
      (d != null ? `<div class="t-d ${cls(d)}">${A(sg(d))} (${sg(d / t.invested * 100, 1)} %)</div>` : "") +
      `<div class="t-s">Investované ${A(nf(t.invested))} · Realizované <span class="${cls(t.realized)}">${A(sg(t.realized))}</span></div></div>`;
  }).join("");
  const kd = (v) => `K ${count((p) => S_(p).sig === v)} · D ${count((p) => L_(p).sig === v)}`;
  const pills = pill("#22c55e", `V zisku · ${count((p) => p.pl > 0)}`) + pill("#ef4444", `V strate · ${count((p) => p.pl < 0)}`) +
    pill(BUY, `Dokúpiť · ${kd("DOKÚPIŤ")}`) + pill(HOLD, `Držať · ${kd("DRŽAŤ")}`) + pill(SELL, `Predať · ${kd("PREDAŤ")}`) +
    (P.some((p) => p.fair && p.fair.v) ? pill("#14b8a6", `💎 Pod férovou cenou · ${count((p) => { const x = fairOf(p); return x && x.below; })}`) : "");
  const chips = Object.keys(SORTS).map((k) => `<button class="sc ${k === state.sort ? "on" : ""}" data-act="sort" data-v="${esc(k)}">${esc(k)}</button>`).join("") + `<button class="sc" data-act="dir">${state.dir}</button>`;
  const cards = sorted(P).map((p) => {
    const k = p.pl > 0 ? "gain" : p.pl < 0 ? "loss" : "flat";
    return `<button class="card ${k}" data-act="open" data-tk="${esc(p.tk)}"><div class="c-top"><div><div class="nm">${esc(p.name)}</div><div class="tk">${esc(p.tk)}${badge(p.asset)}${srcTag(p)}${fairBadge(p)}</div></div>${chips2(S_(p).sig, L_(p).sig)}</div>` +
      `<div class="c-mid"><div class="val">${A(nf(p.value))} <small>${esc(p.ccy)}</small></div><div class="pl ${cls(p.pl)}">${A(sg(p.pl))} · ${sg(p.plpct, 1)} %</div></div>` +
      `<div class="c-bot"><span>24 h ${pc(p.d1)}</span><span>Týždeň ${pc(p.w1)}</span><span>Mesiac ${pc(p.m1)}</span></div></button>`;
  }).join("");
  return head + err + srcStrip() + `<div class="tots">${tots}</div><div class="pills">${pills}</div><div class="sort">${chips}</div><div class="list">${cards}</div><div class="foot">Len orientačné odporúčanie, nie investičné poradenstvo.</div>`;
}

function watchView() {
  const W = (state.snap && state.snap.watchlist) || [];
  const cards = W.map((w) => {
    if (w.error) return `<div class="card flat"><div class="nm">${esc(w.name)}</div><div class="tk">${esc(w.tk)}</div><div class="dim">Dáta sa nepodarilo načítať.</div></div>`;
    const bar = w.dec === "KÚPIŤ TERAZ" ? "gain" : w.dec === "NEKUPOVAŤ" ? "loss" : "flat";
    return `<button class="card ${bar}" data-act="openw" data-tk="${esc(w.tk)}"><div class="c-top"><div><div class="nm">${esc(w.name)}</div><div class="tk">${esc(w.tk)}${badge(w.asset)}${srcTag(w)}</div></div>${dchip(w.dec)}</div>` +
      `<div class="c-mid"><div class="val">${nf(w.cur)} <small>${esc(w.ccy)}</small></div>${chips2(S_(w).sig, L_(w).sig)}</div>` +
      `<div class="c-bot"><span>24 h ${pc(w.d1)}</span><span>Týždeň ${pc(w.w1)}</span><span>Mesiac ${pc(w.m1)}</span></div></button>`;
  }).join("");
  return `<button class="back" data-act="back">‹ Späť</button><div class="hdr"><span class="hn">Sledované</span></div>` +
    (cards ? `<div class="list">${cards}</div>` : `<div class="empty"><b>Nič nesleduješ.</b><p class="muted">Tituly pridáš v aplikácii na Macu (záložka Sledované).</p></div>`) +
    `<div class="foot">Pridávanie a odoberanie robíš v aplikácii na Macu.</div>`;
}

function chart(series, color, trades) {
  if (!series || series.length < 2) return "";
  const W = 340, H = 120, v = series.map((x) => x[1]), lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1;
  const pts = v.map((y, i) => [i / (v.length - 1) * W, H - 8 - (y - lo) / r * (H - 16)]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const ts = series.map((x) => Date.parse(x[0])), t0 = ts[0], t1 = ts[ts.length - 1];
  const yAt = (t) => { let i = ts.findIndex((x) => x >= t); if (i <= 0) return 0; const f = (t - ts[i - 1]) / ((ts[i] - ts[i - 1]) || 1); return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f; };
  const shown = (trades || []).filter((tr) => { const t = Date.parse(tr[0]); return t >= t0 && t <= t1; });
  const dots = shown.map((tr) => { const t = Date.parse(tr[0]); return `<i class="mk ${tr[1] === "B" ? "b" : "s"}" style="left:${((t - t0) / ((t1 - t0) || 1) * 100).toFixed(2)}%;top:${(yAt(t) / H * 100).toFixed(2)}%" title="${tr[1] === "B" ? "Nákup" : "Predaj"} ${esc(tr[0])} · cena ${nf(tr[2])}"></i>`; }).join("");
  const nb = shown.filter((x) => x[1] === "B").length, ns = shown.length - nb;
  return (shown.length ? `<div class="pills">${pill("#22c55e", "Nákup · " + nb)}${pill("#ef4444", "Predaj · " + ns)}</div>` : "") +
    `<div class="chartwrap"><svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".30"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>` +
    `<path d="${line} L${W} ${H} L0 ${H} Z" fill="url(#g)"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>${dots}</div>` +
    `<div class="axis"><span>${esc(series[0][0])} · ${nf(v[0])}</span><span>${esc(series[series.length - 1][0])} · ${nf(v[v.length - 1])}</span></div>`;
}
const scoreStyle = (s) => s > 0 ? `background:rgba(37,99,235,${0.14 + 0.1 * Math.min(Math.abs(s), 2)});color:var(--buy)` :
  s < 0 ? `background:rgba(234,88,12,${0.14 + 0.1 * Math.min(Math.abs(s), 2)});color:var(--sell)` : "background:var(--line)";

function horizonBox(title, r) {
  if (!r || !SIG[r.sig]) return `<div class="box"><h3>${title}</h3><span class="dim">Nedostatok dát na hodnotenie.</span></div>`;
  return `<div class="verdict" style="--c:${SIG[r.sig][0]}"><div class="v-top"><span class="v-h">${title}</span>${chip(r.sig)}</div><div class="v-main">${OUT[r.sig]} výhľad</div>` +
    `<div class="v-sub">Skóre <b>${sg(r.score)}</b> · istota <b>${esc(r.conf || "–")}</b></div>` +
    ((r.reasons || []).length ? `<div class="v-sub">Najviac prispelo: ${r.reasons.map(esc).join("; ")}</div>` : "") +
    (r.notes || []).map((n) => `<div class="v-sub">${esc(n)}</div>`).join("") + `</div>`;
}
function factorsBox(title, r) {
  const f = (r && r.factors) || [];
  if (!f.length) return "";
  return `<div class="box"><h3>${title}: z čoho vzniklo</h3>` + f.map((x) => `<div class="f"><div class="f-row"><div><b>${esc(x.name)}</b><div class="f-txt">${esc(x.txt)}</div></div><div style="text-align:right"><span class="score" style="${scoreStyle(x.score)}">${sg(x.score, 1)}</span><div class="f-txt">váha ${trim(nf(x.weight, 2))}</div></div></div>${x.note ? `<div class="f-note">${esc(x.note)}</div>` : ""}</div>`).join("") + `</div>`;
}
const kv = (k, v) => `<div class="kv"><div class="k">${k}</div><div class="v">${v}</div></div>`;

function detailView() {
  const isW = state.src === "watch";
  const list = state.snap ? (isW ? state.snap.watchlist || [] : state.snap.positions) : [];
  const p = list.find((x) => x.tk === state.tk);
  if (!p) return `<button class="back" data-act="back">‹ Späť</button><div class="empty">Titul sa nenašiel.</div>`;
  const s = p.series || [], up = s.length > 1 && s[s.length - 1][1] >= s[0][1];
  let html = `<button class="back" data-act="back">‹ Späť</button><div class="hdr"><span class="hn">${esc(p.name)}</span><span class="ht">${esc(p.tk)}</span>${badge(p.asset)}</div>`;
  if (isW && DEC[p.dec]) html += `<div class="decbox" style="--c:${DEC[p.dec][0]}"><div class="d">${DEC[p.dec][1]}</div><div class="w">${esc(p.why || "")}</div></div>` + (p.note ? `<div class="note">Poznámka: ${esc(p.note)}</div>` : "");
  html += horizonBox(HZ.short, S_(p)) + horizonBox(HZ.long, L_(p));
  if (!isW && p.risk) {
    html += `<div class="box"><h3>Riziko pozície</h3>${pill(RISKC[p.risk.level] || HOLD, esc(p.risk.level), "big")}` +
      ((p.risk.reasons || []).length ? `<ul>${p.risk.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : "") + `</div>`;
  }
  html += isW ? `<div class="grid">${kv("Cena", `${nf(p.cur)} ${esc(p.ccy || "")}`)}${kv("24 h / týždeň", `${pc(p.d1)} / ${pc(p.w1)}`)}</div>`
    : `<div class="grid">${kv("Hodnota", `${A(nf(p.value))} ${esc(p.ccy)}`)}${kv("Zisk / strata", `<span class="${cls(p.pl)}">${A(sg(p.pl))} (${sg(p.plpct, 1)} %)</span>`)}${kv("Množstvo", A(trim(nf(p.qty, 4))))}${kv("Priem. nákup / cena", `${nf(p.avg)} / ${nf(p.cur)}`)}${fairOf(p) ? kv("Férová cena", `${nf(p.fair.v)} <small class="${fairOf(p).below ? "pos" : "dim"}">${sg(fairOf(p).diff, 0)} %</small>`) : ""}</div>`;
  if (!isW) html += fairBox(p);
  html += `<div class="dim" style="margin:-4px 4px 10px">Cena ${nf(p.cur)}: ${esc(Live.NAMES[p.src] || "–")} · ${p.live ? "naživo" : "z Macu"}${p.qtxt ? " " + esc(p.qtxt) : ""}</div>`;
  html += `<div class="box"><h3>Vývoj ceny (rok)</h3>${chart(s, up ? "#22c55e" : "#ef4444", p.trades)}</div>` + factorsBox(HZ.short, S_(p)) + factorsBox(HZ.long, L_(p));
  const d = p.data || {}, bits = [];
  if (d.price_date) bits.push(`ceny z ${esc(d.price_date)}`);
  if (d.analysts != null) bits.push(`analytikov: ${d.analysts}`);
  if (d.warn) bits.push(esc(d.warn));
  if ((d.missing || []).length) bits.push(`chýbajú údaje pre: ${esc(d.missing.join(", "))}`);
  if (bits.length) html += `<div class="box"><h3>Údaje</h3><div class="dim">${bits.join(" · ")}</div></div>`;
  return html + `<div class="foot">Len orientačné odporúčanie, nie investičné poradenstvo.</div>`;
}

function rulesView() {
  const s = state.snap || { rules: [], settings: {} }, st = s.settings || {}, sets = st.sets || {}, g = st.global || {};
  const [a, h] = state.rset.split("."), th = sets[state.rset] || {};
  const chips = Object.keys(ASSETS).flatMap((x) => Object.keys(HZ).map((y) => `${x}.${y}`)).map((k) => {
    const [x, y] = k.split(".");
    return `<button class="sc ${k === state.rset ? "on" : ""}" data-act="rset" data-v="${k}">${ASSETS[x].split(" ")[0]} · ${y === "short" ? "krátk." : "dlh."}</button>`;
  }).join("");
  const rules = (s.rules || []).filter((r) => r.asset === a && r.horizon === h).map((r) => `<div class="rule"><div class="${r.enabled ? "" : "off"}"><b>${r.enabled ? "✅" : "⏸️"} ${esc(r.name)}</b> <span class="f-txt">· váha ${trim(nf(r.weight, 2))}</span><div class="f-txt">${esc(r.metric)}</div><div class="f-txt">${esc(r.bands)}</div></div></div>`).join("");
  return `<button class="back" data-act="back">‹ Späť</button><div class="hdr"><span class="hn">Pravidlá signálov</span></div><div class="segs">${chips}</div>` +
    `<div class="box"><h3>${esc(ASSETS[a])} · ${esc(HZ[h])}</h3><div class="f-txt">Dokúpiť od skóre ≥ ${nf(th.buy, 1)} · Predať od skóre ≤ ${nf(th.sell, 1)}</div></div>` +
    `<div class="box"><h3>Pravidlá (úpravy robíš v aplikácii na Macu)</h3>${rules || '<span class="muted">Bez pravidiel.</span>'}</div>` +
    `<div class="box"><h3>Riziko pozície (spoločné)</h3><div class="f-txt">Max. podiel akcie ${nf(g.max_weight_pct, 0)} % · upozornenie na zisk od ${nf(g.profit_note_pct, 0)} % a stratu od ${nf(g.loss_note_pct, 0)} %<br>Vysoká volatilita: akcie ${nf(g.vol_warn_stock_pct, 0)} % · krypto ${nf(g.vol_warn_crypto_pct, 0)} %</div></div>` +
    `<div class="foot">Aplikácia <button data-act="reset" style="text-decoration:underline">odhlásiť / zmeniť heslo</button></div>`;
}

const PERIODS = { "1M": 30, "3M": 90, "6M": 182, "1R": 365, "Všetko": null };
function lines(rows, defs) {
  if (!rows || rows.length < 2) return '<div class="dim">Zatiaľ málo dát.</div>';
  const W = 340, H = 150, t0 = Date.parse(rows[0][0]), t1 = Date.parse(rows[rows.length - 1][0]);
  const all = rows.flatMap((r) => defs.map((d) => r[d.i]));
  let lo = Math.min(...all), hi = Math.max(...all); if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const X = (r) => (Date.parse(r[0]) - t0) / ((t1 - t0) || 1) * W, Y = (v) => H - (v - lo) / (hi - lo) * H;
  const zero = (lo < 0 && hi > 0) ? `<line x1="0" x2="${W}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>` : "";
  const paths = defs.map((d) => `<path d="${rows.map((r, i) => (i ? "L" : "M") + X(r).toFixed(1) + " " + Y(r[d.i]).toFixed(1)).join(" ")}" fill="none" stroke="${d.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="color:var(--muted)">${zero}${paths}</svg>` +
    `<div class="axis"><span>${esc(rows[0][0])}</span><span>min ${nf(Math.min(...all), 0)} · max ${nf(Math.max(...all), 0)}</span><span>${esc(rows[rows.length - 1][0])}</span></div>`;
}
function chartsView() {
  const h = state.snap && state.snap.history;
  let html = `<button class="back" data-act="back">‹ Späť</button><div class="hdr"><span class="hn">Vývoj portfólia</span><span class="ht">USD</span></div>`;
  if (!h || !h.rows || h.rows.length < 2) return html + `<div class="empty"><b>Zatiaľ žiadne dáta o vývoji.</b><p class="muted">Synchronizuj z aplikácie na Macu (verzia 1.3.0 alebo novšia).</p></div>`;
  const days = PERIODS[state.period], last = h.rows[h.rows.length - 1];
  const cut = days == null ? 0 : Date.parse(last[0]) - days * 864e5;
  const rows = h.rows.filter((r) => Date.parse(r[0]) >= cut), first = rows[0] || h.rows[0];
  html += `<div class="segs">${Object.keys(PERIODS).map((k) => `<button class="sc ${k === state.period ? "on" : ""}" data-act="period" data-v="${k}">${k}</button>`).join("")}</div>`;
  const leg = (c, t, v, base) => `<span class="pill" style="--c:${c}"><i></i>${t} ${base != null ? sg(v - base, 0) : nf(v, 0)}</span>`;
  const d1 = [{ i: 1, color: "#2563eb" }, { i: 2, color: "#94a3b8" }], d2 = [{ i: 3, color: "#22c55e" }, { i: 4, color: "#f59e0b" }];
  html += `<div class="box ${state.privacy ? "pv" : ""}"><h3>Rast portfólia</h3><div class="pills">${leg("#2563eb", "Hodnota", last[1])}${leg("#94a3b8", "Investované", last[2])}</div>${lines(rows, d1)}</div>`;
  html += `<div class="box ${state.privacy ? "pv" : ""}"><h3>Zisk / strata</h3><div class="pills">${leg("#22c55e", "Realizovaný", last[3])}${leg("#f59e0b", "Nerealizovaný", last[4])}</div>${lines(rows, d2)}</div>`;
  html += `<div class="grid ${state.privacy ? "pv" : ""}">${kv("Zmena hodnoty za obdobie", `<span class="${cls(last[1] - first[1])}">${sg(last[1] - first[1], 0)}</span>`)}${kv("Zmena nerealizovaného", `<span class="${cls(last[4] - first[4])}">${sg(last[4] - first[4], 0)}</span>`)}</div>`;
  return html + `<div class="foot">Všetky meny prepočítané do USD aktuálnym kurzom. Bez dividend a vkladov/výberov.</div>`;
}
function donut(items, center) {
  let off = 25, segs = "";
  items.forEach(([c, p]) => { if (p > 0) { segs += `<circle r="15.9155" cx="21" cy="21" fill="transparent" stroke="${c}" stroke-width="6" stroke-dasharray="${p.toFixed(3)} ${(100 - p).toFixed(3)}" stroke-dashoffset="${off.toFixed(3)}"/>`; off -= p; } });
  return `<svg viewBox="0 0 42 42" width="150" height="150" style="color:var(--fg)"><circle r="15.9155" cx="21" cy="21" fill="transparent" stroke="rgba(128,128,128,.2)" stroke-width="6"/>${segs}<text x="21" y="22.2" text-anchor="middle" font-size="3.3" font-weight="700" fill="currentColor">${esc(center)}</text></svg>`;
}
function allocView() {
  const a = state.snap && state.snap.allocation;
  let html = `<button class="back" data-act="back">‹ Späť</button><div class="hdr"><span class="hn">Rozloženie portfólia</span><span class="ht">USD</span></div>`;
  if (!a) return html + `<div class="empty"><b>Zatiaľ žiadne dáta o rozložení.</b><p class="muted">Synchronizuj z aplikácie na Macu (verzia 1.3.0 alebo novšia).</p></div>`;
  const rows = a.rows.filter((r) => r.actual > 0.005 || (r.target || 0) > 0);
  html += `<div class="donuts"><div><div class="dl">Aktuálne</div>${donut(rows.map((r) => [r.color, r.actual]), state.privacy ? "" : nf(a.total, 0) + " USD")}</div>` +
    (a.has_targets ? `<div><div class="dl">Cieľ</div>${donut(rows.map((r) => [r.color, r.target || 0]), "100 %")}</div>` : "") + `</div>`;
  if (a.has_targets) html += `<div class="dim" style="margin-bottom:8px">Cieľ: ${a.preset ? "predvoľba " + esc(a.preset) : "vlastný"} · tolerancia ${nf(a.tolerance, 1)} p. b.</div>`;
  const ST = { "pridať": [BUY, "Pridať"], "priveľa": [SELL, "Priveľa"], "ok": ["#22c55e", "OK"] };
  html += rows.map((r) => {
    const t = r.target, st = r.status && ST[r.status];
    const extra = r.status === "pridať" && (r.add || []).length ? `<div class="dim">Kandidáti: ${r.add.map(esc).join(", ")}</div>` : r.status === "priveľa" && (r.trim || []).length ? `<div class="dim">Zváž zníženie: ${r.trim.map(esc).join(", ")}</div>` : "";
    return `<div class="arow"><div class="a-top"><span class="dot" style="background:${r.color}"></span><b>${esc(r.name)}</b><span class="a-r">${nf(r.actual, 1)} %${t != null ? ` → ${nf(t, 1)} %` : ""}</span></div>` +
      `<div class="abar"><i style="width:${Math.min(r.actual, 100)}%;background:${r.color}"></i>${t != null ? `<b style="left:calc(${Math.min(t, 100)}% - 1px)"></b>` : ""}</div>` +
      (st ? `<div class="a-bot"><span class="chip sm" style="background:${st[0]}">${st[1]}</span>${r.status !== "ok" && r.amount != null ? `<span class="dim">${A(sg(r.amount, 0))} USD</span>` : ""}</div>` : "") + extra + `</div>`;
  }).join("");
  if (!a.has_targets) html += `<div class="note">Cieľové rozloženie nie je nastavené. Nastavíš ho v aplikácii na Macu (záložka Nastavenia).</div>`;
  return html + `<div class="foot">Sektory podľa Yahoo Finance, krypto samostatne. Len orientačné.</div>`;
}

function setupView() {
  return `<div class="setup"><h2>📈 Moje akcie</h2><p>Zadaj heslo, ktoré si nastavil v aplikácii na Macu (záložka Mobil). Údaje sú šifrované, heslo ostáva len v tomto zariadení.</p>` +
    (state.error ? `<p class="err">${esc(state.error)}</p>` : "") +
    `<input id="pass" type="password" placeholder="Heslo" autocomplete="current-password"><button class="btn" data-act="login">Pokračovať</button></div>`;
}

function render() {
  const v = state.view;
  $app.innerHTML = !LS.get("akcie.pass") ? setupView() : v === "detail" ? detailView() : v === "rules" ? rulesView() : v === "watch" ? watchView() : v === "charts" ? chartsView() : v === "alloc" ? allocView() : homeView();
  if (v === "home" || v === "watch") window.scrollTo(0, state.scroll); else window.scrollTo(0, 0);
}
const go = (view) => { state.scroll = window.scrollY; state.back = state.view; state.view = view; history.pushState({ v: 1 }, ""); render(); };

async function refresh(manual) {
  const pass = LS.get("akcie.pass");
  if (state.busy || !pass) return render();
  state.busy = true; state.error = ""; render();
  try {
    const cfg = await (await fetch("config.json", { cache: "no-store" })).json();
    const r = await fetch(cfg.data + "?t=" + Date.now(), { cache: "no-store" });
    if (r.status === 404) throw new Error("none");
    if (!r.ok) throw new Error("http " + r.status);
    const text = await r.text();
    let snap;
    try { snap = await decryptSnapshot(text, pass); }
    catch (e) { LS.del("akcie.pass"); state.error = "Nesprávne heslo."; state.busy = false; return render(); }
    state.raw = snap; state.snap = Live.apply(snap, state.live); state.offline = false; LS.set("akcie.snap", JSON.stringify(snap));
  } catch (e) {
    state.offline = true;
    if (manual) state.error = e.message === "none" ? "Mac ešte nič nenahral. Spusti Synchronizovať teraz v aplikácii." : "Nepodarilo sa načítať nové dáta (si offline?). Zobrazujem posledné uložené.";
  }
  state.busy = false; state.last = Date.now(); render();
  refreshQuotes(manual);
}

async function refreshQuotes(force) {
  const raw = state.raw;
  if (!raw || state.qbusy || !LS.get("akcie.pass")) return;
  const all = [...(raw.positions || []), ...(raw.watchlist || []).filter((w) => !w.error)], refs = {};
  all.forEach((p) => { refs[p.tk] = p.cur; });
  state.qbusy = true; render();
  try {
    const { quotes, status } = await Live.refresh(tickersOf(raw), refs, raw.quotes_cfg || {}, qstore, force);
    state.live = quotes; state.qstatus = status; state.snap = Live.apply(raw, quotes);
  } catch (e) { /* ostanú ceny z Macu */ }
  state.qbusy = false; render();
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act]");
  if (!t) return;
  const a = t.dataset.act;
  if (a === "refresh") refresh(true);
  else if (a === "sort") { state.sort = t.dataset.v; LS.set("akcie.sort", state.sort); render(); }
  else if (a === "dir") { state.dir = state.dir === "↓" ? "↑" : "↓"; LS.set("akcie.dir", state.dir); render(); }
  else if (a === "open") { state.tk = t.dataset.tk; state.src = "pos"; go("detail"); }
  else if (a === "openw") { state.tk = t.dataset.tk; state.src = "watch"; go("detail"); }
  else if (a === "watch") go("watch");
  else if (a === "privacy") { state.privacy = !state.privacy; LS.set("akcie.privacy", state.privacy ? "1" : "0"); render(); }
  else if (a === "charts") go("charts");
  else if (a === "alloc") go("alloc");
  else if (a === "period") { state.period = t.dataset.v; LS.set("akcie.period", state.period); render(); }
  else if (a === "rules") go("rules");
  else if (a === "rset") { state.rset = t.dataset.v; render(); }
  else if (a === "back") history.back();
  else if (a === "login") { const v = document.getElementById("pass").value; if (v) { LS.set("akcie.pass", v); state.error = ""; refresh(true); } }
  else if (a === "reset") { LS.del("akcie.pass"); LS.del("akcie.snap"); LS.del("akcie.q"); state.raw = null; state.live = {}; state.qstatus = null; state.snap = null; state.view = "home"; render(); }
});
window.addEventListener("popstate", () => { state.view = state.view === "detail" ? state.back : "home"; render(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { if (Date.now() - state.last > 60000) refresh(false); else refreshQuotes(false); } });
window.addEventListener("online", () => refresh(false));
setInterval(() => { if (!document.hidden && state.raw) refreshQuotes(false); }, 60000);
window.addEventListener("offline", () => { state.offline = true; render(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
render();
refresh(false);
