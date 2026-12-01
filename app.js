"use strict";
const $app = document.getElementById("app");
const BUY = "#2563eb", HOLD = "#64748b", SELL = "#ea580c";
const SIG = { "DOKÚPIŤ": [BUY, "Dokúpiť"], "DRŽAŤ": [HOLD, "Držať"], "PREDAŤ": [SELL, "Predať"] };
const LS = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
  del: (k) => { try { localStorage.removeItem(k); } catch (e) {} },
};
let cached = null;
try { cached = JSON.parse(LS.get("akcie.snap") || "null"); } catch (e) {}
const state = { snap: cached, view: "home", tk: null, sort: LS.get("akcie.sort", "Hodnota"), dir: LS.get("akcie.dir", "↓"),
                busy: false, offline: false, error: "", last: 0, scroll: 0 };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmts = {};
const nf = (v, d = 2) => { if (v == null || isNaN(v)) return "–"; fmts[d] = fmts[d] || new Intl.NumberFormat("sk-SK", { minimumFractionDigits: d, maximumFractionDigits: d }); return fmts[d].format(v); };
const sg = (v, d = 2) => (v == null || isNaN(v)) ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + nf(Math.abs(v), d);
const cls = (v) => v > 0 ? "pos" : v < 0 ? "neg" : "muted";
const pc = (v) => (v == null || isNaN(v)) ? '<b class="muted">–</b>' : `<b class="${cls(v)}">${v > 0 ? "▲" : v < 0 ? "▼" : "•"} ${nf(Math.abs(v))} %</b>`;
const nz = (v) => (v == null || isNaN(v)) ? -1e9 : v;
const chip = (sig) => SIG[sig] ? `<span class="chip" style="background:${SIG[sig][0]}">${SIG[sig][1]}</span>` : '<span class="muted">–</span>';
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? "práve teraz" : m < 60 ? `pred ${m} min` : m < 1440 ? `pred ${Math.round(m / 60)} h` : `pred ${Math.round(m / 1440)} d`; };

const SORTS = {
  "Hodnota": [(p) => p.value, true], "Zisk": [(p) => p.plpct, true], "24 h": [(p) => nz(p.d1), true],
  "Týždeň": [(p) => nz(p.w1), true], "Mesiac": [(p) => nz(p.m1), true], "Názov": [(p) => p.name.toLowerCase(), false],
  "Signál": [(p) => [({ "DOKÚPIŤ": 0, "PREDAŤ": 1, "DRŽAŤ": 2 })[p.sig] ?? 3, -p.value], false],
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
const topbar = (title, extra = "") => `<div class="top"><div><h1>${title}</h1><div class="sub ${state.offline ? "warn" : ""}">${esc(status())}</div></div><div class="actions">${extra}</div></div>`;

function homeView() {
  const s = state.snap;
  const head = topbar("Moje akcie", `<button class="icon ${state.busy ? "spin" : ""}" data-act="refresh" aria-label="Obnoviť">⟳</button><button class="icon" data-act="rules" aria-label="Pravidlá">⚙︎</button>`);
  const err = state.error ? `<p class="err">${esc(state.error)}</p>` : "";
  if (!s) return head + err + `<div class="empty"><b>Zatiaľ žiadne dáta.</b><p class="muted">Na Macu v aplikácii otvor záložku Mobil a klikni na Synchronizovať teraz, potom stlač ⟳.</p></div>`;
  const P = s.positions, count = (f) => P.filter(f).length;
  const tots = s.totals.map((t) => {
    const d = t.invested ? t.value - t.invested : null;
    return `<div class="tot"><div class="t-l">Hodnota portfólia (${esc(t.ccy)})</div><div class="t-v">${nf(t.value)}</div>` +
      (d != null ? `<div class="t-d ${cls(d)}">${sg(d)} (${sg(d / t.invested * 100, 1)} %)</div>` : "") +
      `<div class="t-s">Investované ${nf(t.invested)} · Realizované <span class="${cls(t.realized)}">${sg(t.realized)}</span></div></div>`;
  }).join("");
  const pill = (c, t) => `<span class="pill" style="--c:${c}"><i></i>${t}</span>`;
  const pills = pill("#22c55e", `V zisku · ${count((p) => p.pl > 0)}`) + pill("#ef4444", `V strate · ${count((p) => p.pl < 0)}`) +
    pill(BUY, `Dokúpiť · ${count((p) => p.sig === "DOKÚPIŤ")}`) + pill(HOLD, `Držať · ${count((p) => p.sig === "DRŽAŤ")}`) + pill(SELL, `Predať · ${count((p) => p.sig === "PREDAŤ")}`);
  const chips = Object.keys(SORTS).map((k) => `<button class="sc ${k === state.sort ? "on" : ""}" data-act="sort" data-v="${esc(k)}">${esc(k)}</button>`).join("") +
    `<button class="sc" data-act="dir">${state.dir}</button>`;
  const cards = sorted(P).map((p) => {
    const k = p.pl > 0 ? "gain" : p.pl < 0 ? "loss" : "flat";
    return `<button class="card ${k}" data-act="open" data-tk="${esc(p.tk)}"><div class="c-top"><div><div class="nm">${esc(p.name)}</div><div class="tk">${esc(p.tk)}</div></div>${chip(p.sig)}</div>` +
      `<div class="c-mid"><div class="val">${nf(p.value)} <small>${esc(p.ccy)}</small></div><div class="pl ${cls(p.pl)}">${sg(p.pl)} · ${sg(p.plpct, 1)} %</div></div>` +
      `<div class="c-bot"><span>24 h ${pc(p.d1)}</span><span>Týždeň ${pc(p.w1)}</span><span>Mesiac ${pc(p.m1)}</span></div></button>`;
  }).join("");
  return head + err + `<div class="tots">${tots}</div><div class="pills">${pills}</div><div class="sort">${chips}</div><div class="list">${cards}</div>` +
    `<div class="foot">Len orientačné odporúčanie, nie investičné poradenstvo.</div>`;
}

function chart(series, color) {
  if (!series || series.length < 2) return "";
  const W = 340, H = 120, v = series.map((x) => x[1]), lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1;
  const pts = v.map((y, i) => [i / (v.length - 1) * W, H - 8 - (y - lo) / r * (H - 16)]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".30"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>` +
    `<path d="${line} L${W} ${H} L0 ${H} Z" fill="url(#g)"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>` +
    `<div class="axis"><span>${esc(series[0][0])} · ${nf(v[0])}</span><span>${esc(series[series.length - 1][0])} · ${nf(v[v.length - 1])}</span></div>`;
}
const scoreStyle = (s) => s > 0 ? `background:rgba(37,99,235,${0.14 + 0.1 * Math.min(Math.abs(s), 2)});color:var(--buy)` :
  s < 0 ? `background:rgba(234,88,12,${0.14 + 0.1 * Math.min(Math.abs(s), 2)});color:var(--sell)` : "background:var(--line)";

function detailView() {
  const p = state.snap && state.snap.positions.find((x) => x.tk === state.tk);
  if (!p) return `<button class="back" data-act="back">‹ Späť</button><div class="empty">Akcia sa nenašla.</div>`;
  const [color, label] = SIG[p.sig] || [HOLD, "–"], up = p.series && p.series.length > 1 && p.series[p.series.length - 1][1] >= p.series[0][1];
  const kv = (k, v) => `<div class="kv"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  const facs = (p.factors || []).map((f) => `<div class="f"><div class="f-row"><div><b>${esc(f.name)}</b><div class="f-txt">${esc(f.txt)}</div></div><div style="text-align:right"><span class="score" style="${scoreStyle(f.score)}">${sg(f.score, 1)}</span><div class="f-txt">váha ${nf(f.weight, 2).replace(/,?0+$/, "")}</div></div></div>${f.note ? `<div class="f-note">${esc(f.note)}</div>` : ""}</div>`).join("");
  return `<button class="back" data-act="back">‹ Späť</button><div class="hdr"><span class="hn">${esc(p.name)}</span><span class="ht">${esc(p.tk)}</span></div>` +
    (SIG[p.sig] ? `<div class="verdict" style="--c:${color}"><div class="v-main">${label.toUpperCase()}</div><div class="v-sub">Skóre <b>${sg(p.score)}</b> (−2 predať · 0 držať · +2 dokúpiť) · istota: <b>${esc(p.conf || "–")}</b></div></div>` : "") +
    (p.notes || []).map((n) => `<div class="note">${esc(n)}</div>`).join("") +
    `<div class="grid">${kv("Hodnota", `${nf(p.value)} ${esc(p.ccy)}`)}${kv("Zisk / strata", `<span class="${cls(p.pl)}">${sg(p.pl)} (${sg(p.plpct, 1)} %)</span>`)}${kv("Množstvo", nf(p.qty, 4).replace(/,?0+$/, ""))}${kv("Priem. nákup / cena", `${nf(p.avg)} / ${nf(p.cur)}`)}</div>` +
    `<div class="box"><h3>Vývoj ceny (rok)</h3>${chart(p.series, up ? "#22c55e" : "#ef4444")}</div>` +
    `<div class="box"><h3>Z čoho vzniklo odporúčanie</h3>${facs || '<span class="muted">Bez dát.</span>'}</div>` +
    `<div class="foot">Len orientačné odporúčanie, nie investičné poradenstvo.</div>`;
}

function rulesView() {
  const s = state.snap || { rules: [], settings: {} }, st = s.settings || {};
  const rules = (s.rules || []).map((r) => `<div class="rule"><div class="${r.enabled ? "" : "off"}"><b>${r.enabled ? "✅" : "⏸️"} ${esc(r.name)}</b> <span class="f-txt">· váha ${nf(r.weight, 2).replace(/,?0+$/, "")}</span><div class="f-txt">${esc(r.metric)}</div><div class="f-txt">${esc(r.bands)}</div></div></div>`).join("");
  return `<button class="back" data-act="back">‹ Späť</button><div class="hdr"><span class="hn">Pravidlá signálov</span></div>` +
    `<div class="box"><h3>Prahy</h3><div class="f-txt">Dokúpiť od skóre ≥ ${nf(st.buy_threshold, 1)} · Predať od skóre ≤ ${nf(st.sell_threshold, 1)}<br>Max. podiel akcie ${nf(st.max_weight_pct, 0)} % · upozornenie na zisk od ${nf(st.profit_note_pct, 0)} % a stratu od ${nf(st.loss_note_pct, 0)} %</div></div>` +
    `<div class="box"><h3>Pravidlá (úpravy robíš v aplikácii na Macu)</h3>${rules || '<span class="muted">Bez dát.</span>'}</div>` +
    `<div class="foot">Aplikácia <button data-act="reset" style="text-decoration:underline">odhlásiť / zmeniť heslo</button></div>`;
}

function setupView() {
  return `<div class="setup"><h2>📈 Moje akcie</h2><p>Zadaj heslo, ktoré si nastavil v aplikácii na Macu (záložka Mobil). Údaje sú šifrované, heslo ostáva len v tomto zariadení.</p>` +
    (state.error ? `<p class="err">${esc(state.error)}</p>` : "") +
    `<input id="pass" type="password" placeholder="Heslo" autocomplete="current-password"><button class="btn" data-act="login">Pokračovať</button></div>`;
}

function render() {
  $app.innerHTML = !LS.get("akcie.pass") ? setupView() : state.view === "detail" ? detailView() : state.view === "rules" ? rulesView() : homeView();
  if (state.view === "home") window.scrollTo(0, state.scroll);
  else window.scrollTo(0, 0);
}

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
    state.snap = snap; state.offline = false; LS.set("akcie.snap", JSON.stringify(snap));
  } catch (e) {
    state.offline = true;
    if (manual) state.error = e.message === "none" ? "Mac ešte nič nenahral. Spusti Synchronizovať teraz v aplikácii." : "Nepodarilo sa načítať nové dáta (si offline?). Zobrazujem posledné uložené.";
  }
  state.busy = false; state.last = Date.now(); render();
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act]");
  if (!t) return;
  const a = t.dataset.act;
  if (a === "refresh") refresh(true);
  else if (a === "sort") { state.sort = t.dataset.v; LS.set("akcie.sort", state.sort); render(); }
  else if (a === "dir") { state.dir = state.dir === "↓" ? "↑" : "↓"; LS.set("akcie.dir", state.dir); render(); }
  else if (a === "open") { state.scroll = window.scrollY; state.tk = t.dataset.tk; state.view = "detail"; history.pushState({ v: 1 }, ""); render(); }
  else if (a === "rules") { state.scroll = window.scrollY; state.view = "rules"; history.pushState({ v: 1 }, ""); render(); }
  else if (a === "back") history.back();
  else if (a === "login") { const v = document.getElementById("pass").value; if (v) { LS.set("akcie.pass", v); state.error = ""; refresh(true); } }
  else if (a === "reset") { LS.del("akcie.pass"); LS.del("akcie.snap"); state.snap = null; state.view = "home"; render(); }
});
window.addEventListener("popstate", () => { state.view = "home"; render(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - state.last > 60000) refresh(false); });
window.addEventListener("online", () => refresh(false));
window.addEventListener("offline", () => { state.offline = true; render(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
render();
refresh(false);
