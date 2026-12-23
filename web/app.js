/* DualDesk Paper desk. Paper trades only — no wallets, no keys, no chain. */
(function () {
  "use strict";

  // Pulse layout switch (easy to flip while Romz decides):
  //   "replace-new" — 🧠 Smart buys sits in the first slot; the New pairs column is hidden
  //                   (the New feed still runs for the New scan source).
  //   "own-column"  — Smart is a 4th tab/column after Migrated.
  var PULSE_SMART_LAYOUT = "own-column";

  var DEFAULTS = {
    quick_amount: 0.5,
    preset: "P1",
    presets: {
      P1: { amount: 0.5, slippage: 15 },
      P2: { amount: 1, slippage: 20 },
      P3: { amount: 2, slippage: 30 }
    },
    filters: { min_mc: 0, max_mc: 0, min_holders: 0, max_age_min: 0, socials: false },
    col_filters: {
      "new": { min_vol: 70, min_mc: 0, max_mc: 50000, min_fees: 0 },
      stretch: { min_vol: 70, min_mc: 6000, max_mc: 0, min_fees: 0.5 },
      migrated: { min_vol: 0, min_mc: 0, max_mc: 0, min_fees: 0 }
    },
    agent: {
      enabled: false, tab: "new", amount: 0.2, min_mc: 4000, max_mc: 40000,
      min_holders: 10, max_age_min: 15, require_socials: true, max_top10: 60,
      tp_pct: 50, sl_pct: 25, max_open: 5
    }
  };
  var STRATS = {
    early: { tab: "new", amount: 0.2, min_mc: 4000, max_mc: 40000, min_holders: 10, max_age_min: 15, require_socials: true, max_top10: 60, tp_pct: 50, sl_pct: 25, max_open: 5 },
    stretch: { tab: "stretch", amount: 0.3, min_mc: 8000, max_mc: 80000, min_holders: 30, max_age_min: 60, require_socials: true, max_top10: 40, tp_pct: 40, sl_pct: 20, max_open: 4 },
    migration: { tab: "migrated", amount: 0.5, min_mc: 20000, max_mc: 250000, min_holders: 50, max_age_min: 0, require_socials: false, max_top10: 35, tp_pct: 30, sl_pct: 15, max_open: 3 }
  };

  var state = {
    me: null,
    solUsd: 0,
    showSol: localStorage.getItem("ddp_show_sol") === "1",
    pulse: null,
    list: (PULSE_SMART_LAYOUT === "replace-new" ? "smart" : "new"),
    discover: null,
    discFilter: "bonding", discTf: "h1", discSort: "liq", discDir: "desc", discQ: "", discDex: "all", dcView: "tokens",
    mkCat: "all", mkSort: "gainers", mkQ: "", mkDex: "all", markets: null,
    token: null,
    position: null,
    portfolio: null,
    notes: [],
    route: "pulse",
    mint: "",
    lastMint: localStorage.getItem("ddp_last_mint") || "",
    offline: false,
    apiOk: false,
    offset: 0,
    cache: {},
    agentFilled: false,
    agentLog: [],
    agentOpen: [],
    busy: {},
    tradeSide: "buy",
    sellPct: 100,
    tradeTab: "trades",
    pfTab: "positions",
    strat: "early",
    lastHint: "",
    amtTouched: false
  };

  var ICONS = {
    x: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2L2 10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    web: '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M2 6h8M6 1.8c1.2 1.3 1.2 7.1 0 8.4M6 1.8c-1.2 1.3-1.2 7.1 0 8.4" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
    tg: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 6.2 10.2 2.4 7.4 10 5.6 7.2z" fill="currentColor"/></svg>',
    crown: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 9h9L9.2 4.2 7 6.4 6 3.2 5 6.4 2.8 4.2z" fill="currentColor"/></svg>',
    user: '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="4" r="1.6" fill="currentColor"/><path d="M2.6 10c.3-1.8 1.6-2.6 3.4-2.6S9.1 8.2 9.4 10" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>'
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeUrl(u) {
    if (!u || typeof u !== "string") return "";
    try {
      var x = new URL(u, location.origin);
      if (x.protocol === "http:" || x.protocol === "https:") return esc(x.href);
    } catch (e) { /* ignore */ }
    return "";
  }
  function nowMs() { return Date.now() - (state.offset || 0); }
  function settings() { return (state.me && state.me.settings) || DEFAULTS; }
  function deepMerge(base, patch) {
    var out = Object.assign({}, base || {});
    Object.keys(patch || {}).forEach(function (k) {
      var v = patch[k];
      if (v && typeof v === "object" && !Array.isArray(v)) out[k] = deepMerge(base && base[k], v);
      else out[k] = v;
    });
    return out;
  }
  var DEX_META = {
    pumpfun: { label: "Pump.fun", fam: "pumpfun" },
    pumpswap: { label: "PumpSwap", fam: "pumpswap" },
    raydium: { label: "Raydium", fam: "raydium" },
    meteora: { label: "Meteora", fam: "meteora" },
    orca: { label: "Orca", fam: "orca" },
    phoenix: { label: "Phoenix", fam: "other" },
    lifinity: { label: "Lifinity", fam: "other" },
    launchlab: { label: "LaunchLab", fam: "raydium" },
    letsbonk: { label: "LetsBonk", fam: "other" },
    moonshot: { label: "Moonshot", fam: "other" },
    boop: { label: "Boop", fam: "other" },
    bags: { label: "Bags", fam: "other" }
  };
  function dexNorm(d) {
    d = String(d || "").toLowerCase();
    if (!d) return "";
    if (d === "pump-fun" || d === "pumpfun" || d === "pump") return "pumpfun";
    if (d.indexOf("pumpswap") >= 0 || d.indexOf("pump-amm") >= 0) return "pumpswap";
    if (d.indexOf("launchlab") >= 0) return "launchlab";
    if (d.indexOf("letsbonk") >= 0 || d === "bonk") return "letsbonk";
    if (d === "moonit" || d.indexOf("moonshot") >= 0) return "moonshot";
    if (d.indexOf("boop") >= 0) return "boop";
    if (d.indexOf("bags") >= 0) return "bags";
    if (d.indexOf("raydium") >= 0) return "raydium";
    if (d.indexOf("meteora") >= 0 || d.indexOf("meteor") >= 0) return "meteora";
    if (d === "orca" || d.indexOf("whirlpool") >= 0) return "orca";
    if (d.indexOf("phoenix") >= 0) return "phoenix";
    if (d.indexOf("lifinity") >= 0) return "lifinity";
    return d;
  }
  function dexFam(d) {
    var n = dexNorm(d);
    return (DEX_META[n] && DEX_META[n].fam) || (n ? "other" : "");
  }
  function dexLabel(d) {
    var n = dexNorm(d);
    if (DEX_META[n]) return DEX_META[n].label;
    if (!n) return "";
    return n.replace(/[-_]/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  }
  // Rug-risk badge (level ok / risky / rug + 0-100 score). Tap for the plain-English reasons.
  var RUGS = {};
  function rugBadge(t) {
    var r = t && t.rug; if (!r || !t.mint) return "";
    RUGS[t.mint] = r;
    var lbl = r.level === "rug" ? "☠ RUG" : r.level === "risky" ? "⚠ risky" : "✓ ok";
    return '<span class="rug-b rug-' + esc(r.level) + '" data-rug="' + esc(t.mint) + '" role="button" title="' + esc((r.reasons || []).join("; ")) + '">' + lbl + " " + esc(r.score) + (r.partial ? "*" : "") + "</span>";
  }
  window.rugBadge = rugBadge;
  function showRugPop(mint) {
    var r = RUGS[mint]; if (!r) return;
    var el = document.getElementById("rugPop");
    if (!el) { el = document.createElement("div"); el.id = "rugPop"; el.className = "rug-pop"; document.body.appendChild(el); }
    var paint = function (x) {
      el.innerHTML = '<div class="rug-pop-h"><b class="rug-' + esc(x.level) + '">' + (x.level === "rug" ? "☠ Rug" : x.level === "risky" ? "⚠ Risky" : "✓ OK") + " · " + esc(x.score) + '/100</b>' +
        '<button type="button" data-rugclose="1">✕</button></div><ul>' + (x.reasons || []).map(function (q) { return "<li>" + esc(q) + "</li>"; }).join("") + "</ul>" +
        (x.partial ? '<small>* some checks have no data yet</small>' : "");
      el.hidden = false;
    };
    paint(r);
    el.onclick = function (ev) { if (ev.target.closest("[data-rugclose]")) el.hidden = true; };
    api("/api/rug/" + encodeURIComponent(mint)).then(function (d) { if (!el.hidden) { RUGS[mint] = d; paint(d); } }).catch(function () {});
  }
  function dexBadge(t) {
    var d = t && t.dex;
    if (!d) return "";
    var fam = dexFam(d), label = dexLabel(d);
    if (!label) return "";
    return '<span class="dex ' + esc(fam) + '">' + esc(label) + "</span>";
  }

  function fmtAmt(n) {
    var x = Number(n);
    if (!isFinite(x)) return "0.5";
    return String(Math.round(x * 1000) / 1000);
  }
  function fmtSol(n) {
    var x = Number(n);
    if (!isFinite(x)) return "—";
    return (Math.round(x * 10000) / 10000).toFixed(4);
  }
  function fmtUsd(n) {
    var x = Number(n);
    if (!isFinite(x)) return "—";
    return "$" + x.toFixed(2);
  }
  function fmtCompact(n) {
    var x = Number(n);
    if (n == null || !isFinite(x)) return "—";
    var a = Math.abs(x);
    var sign = x < 0 ? "-" : "";
    if (a >= 1e9) return sign + "$" + (a / 1e9).toFixed(1) + "B";
    if (a >= 1e6) return sign + "$" + (a / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return sign + "$" + (a / 1e3).toFixed(1) + "K";
    if (a >= 1) return sign + "$" + a.toFixed(0);
    return sign + "$" + a.toFixed(2);
  }
  function fmtPrice(n) {
    var x = Number(n);
    if (n == null || !isFinite(x) || x <= 0) return "—";
    if (x >= 1) return "$" + x.toFixed(2);
    if (x >= 0.01) return "$" + x.toFixed(4);
    return "$" + x.toFixed(8);
  }
  function fmtTokens(n) {
    var x = Number(n);
    if (!isFinite(x)) return "—";
    if (x >= 1e6) return (x / 1e6).toFixed(2) + "M";
    if (x >= 1e3) return Math.round(x).toLocaleString();
    return x.toFixed(2);
  }
  function fmtAge(created, now) {
    if (!created) return "—";
    var s = Math.max(0, Math.floor(((now || nowMs()) - Number(created)) / 1000));
    if (s < 60) return s + "s";
    var m = Math.floor(s / 60);
    if (m < 60) return m + "m";
    var h = Math.floor(m / 60);
    if (h < 48) return h + "h";
    return Math.floor(h / 24) + "d";
  }
  function fmtTime(ts) {
    if (!ts) return "";
    try {
      return new Date(ts * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }
  function chgOf(t, keys) {
    if (!t) return null;
    for (var i = 0; i < keys.length; i++) {
      if (t[keys[i]] != null && isFinite(Number(t[keys[i]]))) return Number(t[keys[i]]);
    }
    return null;
  }
  function chgHtml(n) {
    if (n == null || !isFinite(n)) return "—";
    return '<span class="' + (n >= 0 ? "up" : "down") + '">' + (n >= 0 ? "+" : "") + n.toFixed(1) + "%</span>";
  }
  function quickAmount() {
    var n = parseFloat($("quickAmt") && $("quickAmt").value);
    if (n > 0) return n;
    return Number(settings().quick_amount) || 0.5;
  }
  function activeSlip() {
    var s = settings();
    var p = (s.presets && s.presets[s.preset]) || s.presets.P1;
    return Number(p.slippage) || 15;
  }
  function errText(data, status) {
    var d = data && data.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d)) return d.map(function (x) { return x.msg || "Invalid"; }).join(", ");
    if (d && typeof d === "object" && d.msg) return d.msg;
    return "Something went wrong (" + status + ")";
  }

  function toast(msg, kind, act) {   // act: { label, fn } adds a button (Undo) and keeps the message up longer
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.className = "toast" + (kind === "bad" ? " bad" : "") + (act ? " act" : "");
    if (act) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = act.label;
      b.onclick = function () { el.hidden = true; act.fn(); };
      el.appendChild(b);
    }
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.hidden = true; }, act ? 10000 : 4200);
  }
  function haptic(kind) {
    var w = tgApp();
    if (!w || !w.HapticFeedback) return;
    try {
      if (kind === "ok") w.HapticFeedback.notificationOccurred("success");
      else if (kind === "bad") w.HapticFeedback.notificationOccurred("error");
      else w.HapticFeedback.impactOccurred("light");
    } catch (e) { /* older clients */ }
  }

  function tgApp() { return window.Telegram && window.Telegram.WebApp; }
  function applyInsets() {
    var w = tgApp();
    var top = 0, bottom = 0, left = 0, right = 0, h = 0;
    if (w) {
      var inset = w.contentSafeAreaInset || w.safeAreaInset || {};
      top = Number(inset.top) || 0;
      bottom = Number(inset.bottom) || 0;
      left = Number(inset.left) || 0;
      right = Number(inset.right) || 0;
      h = Number(w.viewportStableHeight || w.viewportHeight) || 0;
    }
    var root = document.documentElement.style;
    root.setProperty("--tg-top", top + "px");
    root.setProperty("--tg-bottom", bottom + "px");
    root.setProperty("--tg-left", left + "px");
    root.setProperty("--tg-right", right + "px");
    if (h) root.setProperty("--app-h", h + "px");
    else root.setProperty("--app-h", "100dvh");
  }
  function syncBackButton() {
    var w = tgApp();
    if (!w || !w.BackButton) return;
    try {
      if (state.route === "pulse") w.BackButton.hide();
      else w.BackButton.show();
    } catch (e) { /* ignore */ }
  }
  function initTelegram() {
    var w = tgApp();
    applyInsets();
    if (!w) return;
    try {
      w.ready();
      w.expand();
      if (w.setHeaderColor) w.setHeaderColor("#0b0e14");
      if (w.setBackgroundColor) w.setBackgroundColor("#0b0e14");
      if (!w.__ddpBack && w.BackButton) {
        w.BackButton.onClick(function () {
          if (location.hash && location.hash !== "#pulse") location.hash = "pulse";
        });
        w.__ddpBack = 1;
      }
      if (!w.__ddpView && w.onEvent) {
        w.onEvent("viewportChanged", applyInsets);
        w.onEvent("safeAreaChanged", applyInsets);
        w.onEvent("contentSafeAreaChanged", applyInsets);
        w.__ddpView = 1;
      }
    } catch (e) { /* older clients */ }
    syncBackButton();
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({}, opts.headers || {});
    var w = tgApp();
    var init = w && w.initData ? w.initData : "";
    if (init) headers["X-Telegram-Init-Data"] = init;
    else headers["X-Dev-User"] = localStorage.getItem("ddp_dev_user") || "1000";
    if (opts.body) headers["Content-Type"] = "application/json";
    var t0 = performance.now(), isGet = !opts.method || opts.method === "GET";
    return fetch(path, { method: opts.method || "GET", headers: headers, body: opts.body, cache: "no-store" })
      .then(function (res) {
        if (isGet && speed) { var ms = performance.now() - t0; speed.ms = speed.ms == null ? ms : speed.ms * 0.7 + ms * 0.3; }   // smoothed
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw new Error(errText(data, res.status));
          state.offline = false;
          state.apiOk = true;
          return data;
        });
      });
  }

  function openSheet(html) {
    $("sheet").classList.remove("wl-sheet");
    $("sheetBody").innerHTML = html;
    $("sheet").hidden = false;
    $("backdrop").hidden = false;
  }
  function closeSheet() {
    $("sheet").classList.remove("wl-sheet");
    $("sheet").hidden = true;
    $("backdrop").hidden = true;
    $("sheetBody").innerHTML = "";
  }

  // Paper wallet sheet (DualDex-style). Play money only: no Send/Receive, no keys, nothing on-chain.
  function walletHtml(d) {
    var px = (d && d.sol_usd) || state.solUsd || 0, cash = d ? Number(d.balance_sol) || 0 : Number((state.me || {}).balance_sol) || 0;
    var eq = d ? Number(d.equity_sol) || cash : cash, un = d ? Number(d.unrealized_sol) || 0 : 0;
    var big = state.showSol || !px ? fmtSol(eq) + " SOL" : fmtUsd(eq * px);
    var sub = d ? (un >= 0 ? "+" : "") + (state.showSol || !px ? fmtSol(un) + " SOL" : fmtUsd(un * px)) + " open PnL" : "";
    var pos = (d && d.positions) || [];
    var row = function (img, nm, small, val, chg, cls) {
      return '<div class="wl-row">' + img + '<div class="wl-nm"><b>' + nm + "</b><small>" + small + '</small></div><div class="wl-v"><b>' + val + '</b><small class="' + (cls || "") + '">' + chg + "</small></div></div>";
    };
    return '<h3 id="sheetTitle" class="wl-title">Paper wallet <span class="wl-act">● Account active</span></h3>' +
      '<div class="wl-hero"><b>' + esc(big) + '</b><small class="' + (un >= 0 ? "up" : "down") + '">' + esc(sub) + '</small>' +
      '<button type="button" class="wl-unit" data-wl="unit">Show in ' + (state.showSol ? "USD" : "SOL") + "</button></div>" +
      '<div class="wl-acts"><button type="button" data-wl="swap"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 7h12l-3-3M17 17H5l3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>Swap</button>' +
      '<button type="button" data-wl="buy"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>Buy</button>' +
      '<button type="button" data-wl="refill"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Get SOL</button>' +
      '<button type="button" data-wl="portfolio"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Portfolio</button></div>' +
      '<div class="wl-list"><div class="wl-h">Tokens</div>' +
      row('<span class="wl-ic sol">◎</span>', "Solana", esc(fmtSol(cash)) + " SOL", px ? esc(fmtUsd(cash * px)) : esc(fmtSol(cash)), "available", "") +
      pos.map(function (p) {
        var v = p.value_sol == null ? null : Number(p.value_sol), pc = p.pnl_pct;
        return row(p.image ? '<img class="wl-ic" src="' + esc(p.image) + '" alt="" onerror="this.remove()">' : '<span class="wl-ic"></span>', esc(p.symbol || "Token"),
          esc(fmtSol(p.cost_sol || 0)) + " SOL in", v == null ? "—" : esc(px ? fmtUsd(v * px) : fmtSol(v) + " SOL"),
          pc == null ? "" : (pc >= 0 ? "+" : "") + pc.toFixed(1) + "%", pc == null ? "" : pc >= 0 ? "up" : "down");
      }).join("") + "</div>" +
      '<p class="hint">Play money only. No wallet is connected, no keys, nothing on-chain. Send and Receive are off on purpose.</p>';
  }
  function openWallet() {
    openSheet(walletHtml(state.portfolio));
    $("sheet").classList.add("wl-sheet");
    if (!state.offline) api("/api/portfolio").then(function (d) {
      state.portfolio = d;
      if (!$("sheet").hidden && $("sheet").classList.contains("wl-sheet")) $("sheetBody").innerHTML = walletHtml(d);
    }).catch(function () {});
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-wl]");
    if (!b) return;
    var k = b.dataset.wl;
    if (k === "unit") {
      state.showSol = !state.showSol;
      localStorage.setItem("ddp_show_sol", state.showSol ? "1" : "0");
      renderBalance();
      $("sheetBody").innerHTML = walletHtml(state.portfolio);
      return;
    }
    if (k === "refill") { $("refillBtn").click(); setTimeout(openWallet, 600); return; }
    closeSheet();
    go(k === "swap" ? "trade" : k === "buy" ? "pulse" : "portfolio");
  });

  function renderBalance() {
    var sol = state.me ? Number(state.me.balance_sol) : null;
    var el = $("balText");
    if (!el) return;
    if (sol == null || !isFinite(sol)) { el.textContent = "—"; return; }
    if (state.showSol || !state.solUsd) el.textContent = fmtAmt(sol) + " SOL";
    else el.textContent = fmtUsd(sol * state.solUsd);
    var pill = $("solPill");
    if (pill) pill.textContent = state.solUsd ? ("SOL " + fmtUsd(state.solUsd)) : "SOL —";
  }
  function renderPresets() {
    var name = settings().preset || "P1";
    document.querySelectorAll("[data-preset]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.preset === name);
    });
  }
  function renderQuickLabels() {
    var t = "⚡ " + fmtAmt(quickAmount());
    var amt = fmtAmt(quickAmount());
    document.querySelectorAll(".qbuy").forEach(function (b) {
      var q = b.querySelector(".qamt");
      if (q) q.textContent = amt; else b.textContent = t;
    });
  }
  function sourceLabel() {
    var src = (state.pulse && state.pulse.source) || (state.discover && state.discover.source) || "";
    if (state.offline) return "offline";
    if (src === "sample") return "SAMPLE DATA";
    if (src === "live") return "live";
    if (src) return src;
    return "loading";
  }
  function renderBanner() {
    var b = $("banner");
    if (!b) return;
    var src = sourceLabel();
    if (src === "SAMPLE DATA") {
      b.hidden = false;
      b.textContent = "SAMPLE DATA — live price pages are down. Trades still use paper money only.";
    } else if (src === "offline") {
      b.hidden = false;
      b.textContent = "Desk server is offline — this is a preview. Start the app to paper-trade.";
    } else {
      b.hidden = true;
      b.textContent = "";
    }
  }
  function colOf(el) {
    if (el && el.id === "listFilterBtn") return state.list || "new";   // phone layout: filter the open tab
    var c = el && el.closest ? el.closest("[data-col]") : null;
    return c ? c.dataset.col : "new";
  }
  function colFilter(list) {
    var all = settings().col_filters || {};
    return all[list] || {};
  }
  function filtersOn(list) {
    var f = settings().filters || {}, c = colFilter(list);
    return !!(f.min_mc || f.max_mc || f.min_holders || f.max_age_min || f.socials ||
      c.min_vol || c.min_mc || c.max_mc || c.min_fees || (c.protocols && c.protocols.length));
  }
  function markFilters() {
    document.querySelectorAll(".filter-btn").forEach(function (b) { b.classList.toggle("has", filtersOn(colOf(b))); });
  }
  // Total fees is not in the live feeds, so it is estimated as 1% of traded volume (pump.fun's trade fee) in SOL.
  function estFeesSol(t) {
    var v = Number(t.vol_usd);
    if (!isFinite(v) || !state.solUsd) return null;
    return v * 0.01 / state.solUsd;
  }
  function passColFilter(t, list) {
    var c = colFilter(list);
    var mc = Number(t.mc_usd) || 0;
    if (c.min_mc && mc < c.min_mc) return false;
    if (c.max_mc && mc > c.max_mc) return false;
    // Protocols: none selected = all. A token with no protocol info is not hidden.
    if (c.protocols && c.protocols.length && t.dex &&
        c.protocols.indexOf(dexFam(t.dex)) < 0 && c.protocols.indexOf(dexNorm(t.dex)) < 0) return false;
    // Unknown volume/fees (no data yet) is not hidden, so a missing feed never empties the list.
    if (c.min_vol && t.vol_usd != null && Number(t.vol_usd) < c.min_vol) return false;
    if (c.min_fees) {
      var fees = estFeesSol(t);
      if (fees != null && fees < c.min_fees) return false;
    }
    return true;
  }
  function passFilter(t, list) {
    if (!passColFilter(t, list)) return false;
    var f = settings().filters || {};
    var mc = Number(t.mc_usd) || 0;
    if (f.min_mc && mc < f.min_mc) return false;
    if (f.max_mc && mc > f.max_mc) return false;
    if (f.min_holders && (Number(t.holders) || 0) < f.min_holders) return false;
    if (f.max_age_min && t.created_ms) {
      var age = (nowMs() - Number(t.created_ms)) / 60000;
      if (age > f.max_age_min) return false;
    }
    if (f.socials && !(t.twitter || t.website || t.telegram)) return false;
    return true;
  }

  function tileColor(s) {
    var colors = ["#12352c", "#1a2744", "#2a2412", "#2a1620", "#142832"];
    var h = 0;
    var str = String(s || "?");
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return colors[h % colors.length];
  }
  function letterOf(t) {
    var s = (t.symbol || t.name || "?").trim();
    return esc(s.slice(0, 1).toUpperCase());
  }
  function imgHtml(t) {
    var src = safeUrl(t.image);
    if (!src) return "";
    return '<img src="' + src + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.classList.add(\'bad\')">';
  }
  function socials(t) {
    var out = "";
    var tw = safeUrl(t.twitter), web = safeUrl(t.website), tg = safeUrl(t.telegram);
    if (tw) out += '<a class="soc" href="' + tw + '" target="_blank" rel="noopener noreferrer" aria-label="X">' + ICONS.x + "</a>";
    if (web) out += '<a class="soc" href="' + web + '" target="_blank" rel="noopener noreferrer" aria-label="Website">' + ICONS.web + "</a>";
    if (tg) out += '<a class="soc" href="' + tg + '" target="_blank" rel="noopener noreferrer" aria-label="Telegram">' + ICONS.tg + "</a>";
    return out;
  }
  function bondLabel(t) {
    if (t.complete) return "100%";
    if (t.bonding == null || t.bonding === "") return "—";
    return Math.round(Number(t.bonding)) + "%";
  }
  function cacheToken(t) { if (t && t.mint) state.cache[t.mint] = t; }
  function agoSec(ts) {
    if (!ts) return "";
    var s = Math.max(0, Math.floor((nowMs() / 1000) - Number(ts)));
    if (s < 60) return s + "s ago";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    return Math.floor(s / 86400) + "d ago";
  }
  var SIG_ICON = { whale: ["Whale", "Whale buy (~ = estimated from 5m buy size and flow)"], volume: ["Vol", "Volume vs hourly pace"], liquidity: ["Liq", "Liquidity growth"] };
  function sigBadges(t) {
    var s = t.sig || {}, out = "";
    ["whale", "volume", "liquidity"].forEach(function (k) {
      if (s[k]) out += '<span class="sig-b ' + k + '" title="' + SIG_ICON[k][1] + '">' + SIG_ICON[k][0] + " <b>" + esc(s[k]) + "</b></span>";
    });
    return out;
  }
  function heatLine(t) {
    var h = t.heat; if (!h) return "";
    var b = h.buy_pct == null ? 50 : Number(h.buy_pct);
    var secs = h.heat_age_s != null ? h.heat_age_s : (h.since ? Math.max(0, Date.now() / 1000 - h.since) : null);
    var ago = secs == null ? "" : " · heating " + (secs < 90 ? Math.round(secs) + "s" : Math.round(secs / 60) + "m") + (h.heat_age_s != null ? "" : " ago");
    var fast = h.fast ? ' <span class="heat-fast" title="Hot in the last minute (' + esc(h.tx_min) + ' tx/min, ' + esc(h.fast_buy) + '% buys, ' + (h.px60 >= 0 ? "+" : "") + esc(h.px60) + '% in 60s)">⚡ fast</span>' : "";
    return '<div class="heat-line"><span class="heat-score">🔥 ' + esc(h.score) + '</span>' + fast + ' <span>' + esc(h.accel) + 'x vol</span>' +
      (h.buy_pct == null ? "" : ' <span>' + esc(b) + "% buys</span>") + esc(ago) +
      '<span class="heat-bar" title="Buys vs sells"><i style="width:' + Math.max(0, Math.min(100, b)) + '%"></i></span></div>';
  }
  function smartLine(t) {
    if (!t.smart_n) return "";
    var names = (t.smart_wallets || []).slice(0, 4).join(", ");
    return '<div class="smart-line">🧠 ' + esc(t.smart_n) + (names ? " · " + esc(names) : "") +
      (t.smart_last_ts ? " · " + agoSec(t.smart_last_ts) : "") + "</div>";
  }
  // Pulse row stat strip: label + value, coloured only when the number is a warning (GMGN-style Snp/Ins/Bnd).
  function statCell(label, title, v, digits, warn, bad) {
    if (v == null || v === "" || isNaN(Number(v))) return '<span class="st na" title="' + title + ': no data yet"><i>' + label + "</i>—</span>";
    v = Number(v);
    var cls = v >= bad ? " hot-red" : (v >= warn ? " hot-yel" : "");
    return '<span class="st' + cls + '" title="' + title + " " + v.toFixed(1) + '%"><i>' + label + "</i>" + v.toFixed(v < 1 && v > 0 ? 1 : digits) + "%</span>";
  }
  // Snipers / insiders / bundlers as % of supply; shown only when RugCheck gave us the number.
  function holdPills(t) {
    return [["snipers", "Snp", "Snipers hold"], ["insiders", "Ins", "Insiders hold"], ["bundlers", "Bnd", "Bundlers hold"]].map(function (k) {
      var v = t[k[0]];
      if (v == null || v === "" || isNaN(Number(v))) return "";
      return statCell(k[1], k[2], v, 0, 5, 10);
    }).join("");
  }
  var BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13 2 4 14h7l-1 8 10-14h-7z"/></svg>';
  function rowHtml(t) {
    cacheToken(t);
    var buys = Number(t.buys) || 0, tx = buys + (Number(t.sells) || 0);
    var buyPct = tx ? Math.round(buys / tx * 100) : 50;
    var hold = t.holders == null ? "—" : fmtCompact(t.holders).replace("$", "");
    var bondCls = t.complete || Number(t.bonding) >= 80 ? "bond hi" : "bond";
    var bondW = t.complete ? 100 : Math.max(0, Math.min(100, Number(t.bonding) || 0));
    var sigs = sigBadges(t) + (t.smart ? '<span class="smart-b" title="Tracked wallets that bought">Smart <b>' + esc(t.smart) + "</b></span>" : "");
    return '<div class="trow pr" data-open="' + esc(t.mint) + '" role="link" tabindex="0" aria-label="' + esc((t.symbol || "") + " " + (t.name || "")) + '">' +
      '<div class="av"><div class="tile" style="background:' + tileColor(t.symbol) + '">' + letterOf(t) + imgHtml(t) +
      '<span class="bondbar" aria-hidden="true"><i style="width:' + bondW + '%"></i></span></div>' +
      '<span class="' + bondCls + '" title="Bonding curve progress">' + esc(bondLabel(t)) + "</span></div>" +
      '<div class="mid">' +
      '<div class="l1"><span class="sym">' + esc(t.symbol || "—") + '</span><span class="name">' + esc(t.name || "") + "</span>" + rugBadge(t) + "</div>" +
      '<div class="l2"><span class="age" data-created="' + esc(t.created_ms || "") + '">' + esc(fmtAge(t.created_ms)) + "</span>" +
      '<span class="holders" title="Holders">' + ICONS.user + esc(hold) + "</span>" + socials(t) + dexBadge(t) + "</div>" +
      '<div class="l3 stats">' + statCell("T10", "Top 10 holders own", t.top10, 0, 30, 50) + statCell("Dev", "Dev holds", t.dev_pct, 1, 3, 5) + holdPills(t) + "</div>" +
      (sigs ? '<div class="l4">' + sigs + "</div>" : "") +
      smartLine(t) + heatLine(t) + "</div>" +
      '<div class="right"><div class="mc"><em>MC</em><b>' + esc(fmtCompact(t.mc_usd)) + "</b></div>" +
      '<div class="substat"><em>V</em><b>' + esc(fmtCompact(t.vol_usd)) + "</b></div>" +
      '<div class="txline" title="' + buys + " buys / " + (tx - buys) + ' sells"><span class="ratio"><i style="width:' + buyPct + '%"></i></span><b>' + tx + "</b></div>" +
      '<button type="button" class="qbuy" data-buy="' + esc(t.mint) + '" aria-label="Quick buy ' + esc(t.symbol || "") + '">' + BOLT + '<span class="qamt">' + esc(fmtAmt(quickAmount())) + "</span></button></div></div>";
  }
  function paintList(el, rows, empty) {
    if (!el) return;
    if (el.offsetParent === null) return;   // hidden column/view: skip the rebuild (showView/tab click repaint it when shown)
    var y = el.scrollTop;
    if (!rows || !rows.length) {
      el._sig = "";
      el.innerHTML = '<p class="empty">' + esc(empty || "Nothing here yet.") + "</p>";
      return;
    }
    var html = rows.map(rowHtml).join("");
    // FPS: skip the rebuild when only the ages moved (tick() already updates [data-created] every second)
    var sig = html.replace(/(data-created="[^"]*">)[^<]*/g, "$1");
    if (sig === el._sig && el.firstChild) return;
    el._sig = sig;
    el.innerHTML = html;
    el.scrollTop = y;
  }

  var PREVIEW = [
    { mint: "PREVIEW1", symbol: "TEAL", name: "Teal Desk", mc_usd: 5900, liq_usd: 2100, vol_usd: 47.6, buys: 2, sells: 0, bonding: 18, created_ms: Date.now() - 36000, holders: 42, top10: 22, dev_pct: 1.2, snipers: 2, insiders: 0.4, bundlers: 3, twitter: "https://x.com", source: "preview", chg_m5: 4.2, chg_h24: 11 },
    { mint: "PREVIEW2", symbol: "FROG", name: "Paper Frog", mc_usd: 28400, liq_usd: 9000, vol_usd: 2100, buys: 40, sells: 38, bonding: 72, created_ms: Date.now() - 300000, holders: 180, top10: 54, dev_pct: 6.1, snipers: 9, insiders: 4, bundlers: 14, website: "https://example.com", source: "preview", chg_m5: -1.2, chg_h24: 8.4 },
    { mint: "PREVIEW3", symbol: "MINT", name: "Desk Cat", mc_usd: 120000, liq_usd: 40000, vol_usd: 18400, buys: 220, sells: 140, bonding: 100, complete: true, created_ms: Date.now() - 7200000, migrated_ms: Date.now() - 3600000, holders: 640, top10: 31, dev_pct: 0.4, telegram: "https://t.me", source: "preview", chg_m5: 1.1, chg_h24: 42.5 },
    { mint: "PREVIEW4", symbol: "PULP", name: "Pulp Note", mc_usd: 8100, liq_usd: 900, vol_usd: 90, buys: 3, sells: 1, bonding: 6, created_ms: Date.now() - 14000, holders: 9, top10: 18, dev_pct: 2.4, source: "preview", chg_m5: 0.4, chg_h24: -2 },
    { mint: "PREVIEW5", symbol: "LARK", name: "Lark Coin", mc_usd: 46000, liq_usd: 12000, vol_usd: 8300, buys: 90, sells: 40, bonding: 88, created_ms: Date.now() - 900000, holders: 260, top10: 41, dev_pct: 3.3, twitter: "https://x.com", website: "https://example.com", source: "preview", chg_m5: 6, chg_h24: 12.4 },
    { mint: "PREVIEW6", symbol: "NIB", name: "Nib Paper", mc_usd: 1900, liq_usd: 400, vol_usd: 40, buys: 1, sells: 4, bonding: 3, created_ms: Date.now() - 8000, holders: 4, top10: 70, dev_pct: 8, source: "preview", chg_m5: -3, chg_h24: -6.2 }
  ];
  var NODE_LISTS = ["smart", "whale", "volume", "liquidity", "social", "heaters"];
  // Pulse lists hold 120-250 coins from every Solana DEX (feeds.LIST_CAPS). Only visible columns are painted now
  // (one on a phone), so show the whole list; the cap is the largest server list.
  var PULSE_RENDER_MAX = 400;
  var heatSort = "hot";
  var ALL_LISTS = ["new", "stretch", "migrated"].concat(NODE_LISTS);
  var NODE_EMPTY = {
    smart: "No smart-wallet buys yet",
    whale: "No whale-style buying right now",
    volume: "No volume breakouts right now",
    liquidity: "No liquidity inflow yet (needs a minute of history)",
    social: "No tokens with socials yet",
    heaters: "No heaters right now: nothing is heating up"
  };
  function previewRows(list) {
    if (NODE_LISTS.indexOf(list) >= 0) return [];
    return PREVIEW.filter(function (t) {
      if (list === "stretch") return t.bonding >= 35 && !t.complete;
      if (list === "migrated") return !!t.complete;
      return !t.complete && Number(t.bonding) < 35;
    });
  }
  // Pulse hides coins the rug filter calls RUG (risky ones stay, with their badge). Saved per browser; tap to show.
  var hideRugs = true;
  try { hideRugs = localStorage.getItem("ddp_hide_rugs") !== "0"; } catch (e) { /* storage off: default on */ }
  function rugHidden(t) {
    return !!(hideRugs && t && t.rug && t.rug.level === "rug");
  }
  function rowsFor(list, haveLive, lists) {
    var raw = (lists && lists[list]) || [];
    if (haveLive) {
      var rows = raw.filter(function (t) { return passFilter(t, list) && !rugHidden(t); });
      if (list === "heaters" && heatSort === "new") {
        rows = rows.slice().sort(function (a, b) {
          var sa = (a.heat && a.heat.since) || 0, sb = (b.heat && b.heat.since) || 0;
          return sb - sa || (b.created_ms || 0) - (a.created_ms || 0);
        });
      }
      return { raw: raw, rows: rows };
    }
    return { raw: raw, rows: previewRows(list) };
  }
  document.addEventListener("click", function (e) {
    if (!e.target.closest || !e.target.closest("[data-rugtoggle]")) return;
    hideRugs = !hideRugs;
    try { localStorage.setItem("ddp_hide_rugs", hideRugs ? "1" : "0"); } catch (er) { /* fine */ }
    renderPulse();
  });
  function applyPulseLayout() {
    var replace = PULSE_SMART_LAYOUT === "replace-new";
    var tabs = document.querySelector(".subtabs");
    var cols = document.querySelector(".pulse-cols");
    var newTab = document.querySelector('.sub[data-list="new"]');
    var smartTab = document.querySelector('.sub[data-list="smart"]');
    var newCol = document.querySelector('.col[data-col="new"]');
    var smartCol = document.querySelector('.col[data-col="smart"]');
    if (!tabs || !cols || !newTab || !smartTab || !newCol || !smartCol) return;
    if (replace) {
      tabs.insertBefore(smartTab, tabs.firstElementChild);
      cols.insertBefore(smartCol, cols.firstElementChild);
    } else {
      var migTab = document.querySelector('.sub[data-list="migrated"]');
      var migCol = document.querySelector('.col[data-col="migrated"]');
      if (migTab && migTab.nextSibling !== smartTab) tabs.insertBefore(smartTab, migTab.nextSibling);
      if (migCol && migCol.nextSibling !== smartCol) cols.insertBefore(smartCol, migCol.nextSibling);
    }
    [newTab, newCol].forEach(function (el) { el.classList.toggle("pulse-off", replace); });
    [smartTab, smartCol].forEach(function (el) { el.classList.toggle("pulse-off", false); });
    var title = "🧠 Smart buys";
    smartTab.childNodes[0].nodeValue = title + " ";
    var h2 = smartCol.querySelector("h2");
    if (h2) {
      var cnt = h2.querySelector(".cnt, #cnt-smart-d");
      h2.childNodes[0].nodeValue = title + " ";
      if (cnt && cnt.parentNode !== h2) h2.appendChild(cnt);
    }
    smartTab.setAttribute("aria-label", title);
    smartCol.setAttribute("aria-label", title);
    var filt = document.getElementById("filterBtn");
    var host = (replace ? smartCol : newCol).querySelector(".colhead");
    if (filt && host && filt.parentNode !== host) host.appendChild(filt);
    if (replace && state.list === "new") state.list = "smart";
    if (!replace && state.list === "smart" && !document.querySelector('.sub[data-list="smart"]')) state.list = "new";
  }

  function renderPulse() {
    var lists = (state.pulse && state.pulse.lists) || {};
    var counts = (state.pulse && state.pulse.counts) || {};
    var haveLive = state.apiOk && (ALL_LISTS.some(function (k) {
      return (lists[k] || []).length;
    }) || (state.pulse && state.pulse.source === "live"));
    document.querySelectorAll("[data-list]").forEach(function (btn) {
      var on = btn.dataset.list === state.list;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll("[data-col]").forEach(function (col) {
      col.classList.toggle("on", col.dataset.col === state.list);
    });
    ALL_LISTS.forEach(function (k) {
      var pack = rowsFor(k, haveLive, lists);
      var n = haveLive ? (counts[k] != null ? counts[k] : pack.raw.length) : pack.rows.length;
      var a = $("cnt-" + k);
      var b = $("cnt-" + k + "-d");
      if (a) a.textContent = n;
      if (b) b.textContent = n;
      var empty = "Waiting for live pairs…";
      if (k === "smart" && state.apiOk) empty = (state.pulse && state.pulse.smart_ok === false) ? "Helius key needed" : "No smart-wallet buys yet";
      if (haveLive && pack.raw.length && !pack.rows.length) empty = "No tokens match these filters.";
      else if (haveLive && NODE_LISTS.indexOf(k) >= 0 && k !== "smart") empty = NODE_EMPTY[k];
      else if (haveLive && k !== "smart") empty = "No tokens in this list yet.";
      paintList($("list-" + k), pack.rows.slice(0, PULSE_RENDER_MAX), empty);
    });
    var shown = rowsFor(state.list, haveLive, lists);
    var meta = shown.rows.length + (shown.rows.length === 1 ? " token" : " tokens");
    if (haveLive && shown.raw.length !== shown.rows.length) meta = shown.rows.length + " of " + shown.raw.length + " tokens";
    meta += " · " + (haveLive ? sourceLabel() : (state.offline ? "offline" : "loading"));
    var rugN = haveLive ? shown.raw.filter(function (t) { return t && t.rug && t.rug.level === "rug"; }).length : 0;
    if ($("listMeta")) $("listMeta").innerHTML = esc(meta) + (rugN ? ' · <button type="button" class="rugtog" data-rugtoggle>' +
      (hideRugs ? rugN + " rug" + (rugN === 1 ? "" : "s") + " hidden · show" : "hide " + rugN + " rug" + (rugN === 1 ? "" : "s")) + "</button>" : "");
    markFilters();
    renderBanner();
    renderCandidates();
  }

  function loadDiscPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem("ddp_discover") || "{}");
      if (p.filter) state.discFilter = p.filter;
      if (p.tf) state.discTf = p.tf;
      if (p.sort) state.discSort = p.sort;
      if (p.dir) state.discDir = p.dir;
      if (p.q != null) state.discQ = p.q;
      if (p.dex) state.discDex = p.dex;
      if (p.view) state.dcView = p.view;
    } catch (e) {}
  }
  function saveDiscPrefs() {
    localStorage.setItem("ddp_discover", JSON.stringify({
      filter: state.discFilter, tf: state.discTf, sort: state.discSort, dir: state.discDir, q: state.discQ, dex: state.discDex, view: state.dcView
    }));
  }
  function discAge(created, now) {
    if (!created) return "—";
    var s = Math.max(0, Math.floor(((now || nowMs()) - Number(created)) / 1000));
    if (s < 60) return s + "s";
    var m = Math.floor(s / 60);
    if (m < 60) return m + "m";
    var h = Math.floor(m / 60);
    if (h < 48) return h + "h";
    var d = Math.floor(h / 24);
    if (d < 30) return d + "d";
    return Math.floor(d / 30) + "mo";
  }
  function discCount(n) {
    if (n == null || !isFinite(Number(n))) return "—";
    n = Number(n);
    var a = Math.abs(n);
    if (a >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return String(Math.round(n));
  }
  function sparkSvg(pts) {
    if (!pts || !pts.length) return "";
    var ys = pts.map(function (p) { return Array.isArray(p) ? Number(p[1]) : Number(p); }).filter(isFinite);
    if (!ys.length) return "";
    var w = 88, h = 32, min = Math.min.apply(null, ys), max = Math.max.apply(null, ys);
    var flat = max === min || ys.length === 1;
    var d = "";
    for (var i = 0; i < ys.length; i++) {
      var x = ys.length === 1 ? w / 2 : i * (w / (ys.length - 1));
      var y = flat ? h / 2 : 2 + (1 - (ys[i] - min) / (max - min)) * (h - 4);
      d += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }
    if (flat && ys.length === 1) d = "M0 " + (h / 2) + "H" + w;
    var up = ys[ys.length - 1] >= ys[0];
    return '<svg class="dc-spark" viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" vector-effect="non-scaling-stroke" fill="none" stroke="' + (flat ? "var(--teal)" : up ? "var(--teal)" : "var(--red)") + '" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  }
  function discPool(ignoreDex) {
    var d = state.discover;
    var rows = [], seen = {};
    var src = (d && d.tokens && d.tokens.length) ? d.tokens
      : (d ? (d.trending || []).concat(d.gainers || []) : PREVIEW.slice());
    src.forEach(function (t) {
      if (!t || seen[t.mint] || t.source === "sample") return;
      seen[t.mint] = 1;
      rows.push(t);
      cacheToken(t);
    });
    if (state.discFilter === "migrated") rows = rows.filter(function (t) { return !!t.complete; });
    if (state.discFilter === "bonding") rows = rows.filter(function (t) { return !t.complete; });
    var q = (state.discQ || "").trim().toLowerCase();
    if (q) rows = rows.filter(function (t) {
      return (t.symbol || "").toLowerCase().indexOf(q) >= 0 || (t.name || "").toLowerCase().indexOf(q) >= 0;
    });
    if (!ignoreDex && state.discDex && state.discDex !== "all") {
      rows = rows.filter(function (t) { return dexFam(t.dex) === state.discDex; });
    }
    var tf = state.discTf || "h1";
    var key = state.discSort || "liq";
    rows.sort(function (a, b) {
      function val(t) {
        if (key === "age") return t.created_ms ? (nowMs() - Number(t.created_ms)) : -1;
        if (key === "mc") return Number(t.mc_usd) || 0;
        if (key === "liq") return Number(t.liq_usd) || 0;
        if (key === "vol") return Number(t["vol_" + tf] != null ? t["vol_" + tf] : t.vol_usd) || 0;
        if (key === "trend" || key === "tx") return Number(t["tx_" + tf] != null ? t["tx_" + tf] : ((t.buys || 0) + (t.sells || 0))) || 0;
        if (key === "holders") return t.holders == null ? -1 : Number(t.holders);
        if (key === "m5" || key === "h1" || key === "h6" || key === "h24") {
          var v = chgOf(t, ["chg_" + key]);
          return v == null ? -Infinity : v;
        }
        return 0;
      }
      var dlt = val(a) - val(b);
      return state.discDir === "asc" ? dlt : -dlt;
    });
    return rows;
  }
  function renderDiscover() {
    var box = $("discTable");
    if (!box) return;
    document.querySelectorAll("[data-disc]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.disc === state.discFilter);
    });
    document.querySelectorAll("[data-tf]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.tf === state.discTf);
    });
    document.querySelectorAll("[data-dex]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.dex === (state.discDex || "all"));
    });
    document.querySelectorAll("[data-dcview]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.dcview === (state.dcView || "tokens"));
    });
    var tools = $("dcTools"), table = $("discTable"), mk = $("mkPanel");
    var markets = (state.dcView === "markets");
    if (tools) tools.hidden = markets;
    if (table) table.hidden = markets;
    if (mk) mk.hidden = !markets;
    if (markets) { renderMarkets(); return; }
    var sel = $("dcSort"); if (sel && sel.value !== state.discSort) sel.value = state.discSort;
    var dir = $("dcDir"); if (dir) dir.textContent = state.discDir === "asc" ? "Low → high" : "High → low";
    var q = $("dcQ"); if (q && q !== document.activeElement && q.value !== (state.discQ || "")) q.value = state.discQ || "";
    var tf = state.discTf || "h1";
    // Exchange chips show how many tokens each one has under the current Migrated/Bonding filter and search.
    var counts = { all: 0 };
    discPool(true).forEach(function (t) { var f = dexFam(t.dex) || "other"; counts[f] = (counts[f] || 0) + 1; counts.all++; });
    document.querySelectorAll("[data-dex]").forEach(function (b) {
      if (!b.dataset.label) b.dataset.label = b.textContent;
      b.textContent = b.dataset.label + " " + (counts[b.dataset.dex] || 0);
    });
    var rows = discPool();
    if (!rows.length) {
      box.innerHTML = '<p class="empty">No tokens in this filter yet.</p>';
      return;
    }
    var tfLbl = { m5: "5m", h1: "1h", h6: "6h", h24: "24h" }[tf] || tf;
    var ranked = state.discSort === "trend";
    box.innerHTML = rows.map(function (t, i) {
      var vol = t["vol_" + tf] != null ? t["vol_" + tf] : (tf === "h24" ? t.vol_usd : null);
      var txn = t["tx_" + tf] != null ? t["tx_" + tf] : ((t.buys || 0) + (t.sells || 0) || null);
      var who = t.holders != null
        ? '<span class="holders" title="Holders">' + ICONS.user + esc(discCount(t.holders)) + "</span>"
        : (txn != null ? '<span class="holders" title="Transactions (' + esc(tfLbl) + ')">' + esc(discCount(txn)) + " tx</span>" : "");
      var chg = chgOf(t, ["chg_" + tf]);
      var chgCls = chg == null || !isFinite(chg) ? "flat" : chg > 0 ? "up" : chg < 0 ? "down" : "flat";
      var chgTxt = chg == null || !isFinite(chg) ? "—" : (chg > 0 ? "+" : "") + chg.toFixed(1) + "%";
      return '<article class="trow pr dr" data-open="' + esc(t.mint) + '" role="link" tabindex="0" aria-label="' + esc((t.symbol || "") + " " + (t.name || "")) + '">' +
        '<div class="av"><div class="tile" style="background:' + tileColor(t.symbol) + '">' + letterOf(t) + imgHtml(t) + "</div></div>" +
        '<div class="mid">' +
        '<div class="l1">' + (ranked ? '<span class="rk">#' + (i + 1) + "</span>" : "") + '<span class="sym">' + esc(t.symbol || "—") + '</span><span class="name">' + esc(t.name || "") + "</span>" + rugBadge(t) + "</div>" +
        '<div class="l2"><span class="age">' + esc(discAge(t.created_ms)) + "</span>" + who + dexBadge(t) + "</div>" +
        '<div class="l3 stats"><span class="st"><i>MC</i>' + esc(fmtCompact(t.mc_usd)) + '</span><span class="st"><i>Liq</i>' + esc(fmtCompact(t.liq_usd)) +
        '</span><span class="st"><i>Vol</i>' + (vol == null ? "—" : esc(fmtCompact(vol))) + "</span></div></div>" +
        '<div class="right"><div class="chg ' + chgCls + '"><em>' + esc(tfLbl) + "</em>" + chgTxt + "</div>" +
        (sparkSvg(t.spark) || '<span class="dc-spark"></span>') +
        '<button type="button" class="qbuy dc-buy" data-buy="' + esc(t.mint) + '" aria-label="Quick buy ' + esc(t.symbol || "") + '">' + BOLT + '<span class="qamt">' + esc(fmtAmt(quickAmount())) + "</span></button></div></article>";
    }).join("");
  }

  function chartSrc(t) {
    var pool = String(t.pool || "").replace(/^solana_/, "");
    if (pool) return "https://www.geckoterminal.com/solana/pools/" + encodeURIComponent(pool) + "?embed=1&info=0&swaps=0&grayscale=0&light_chart=0";
    if (t.ds_pair) return "https://dexscreener.com/solana/" + encodeURIComponent(t.ds_pair) + "?embed=1&theme=dark&info=0";
    return "";
  }
  function setChart(t) {
    var src = t ? chartSrc(t) : "";
    var wrap = $("chartWrap");
    var missing = $("chartMissing");
    var link = $("chartLink");
    var frame = $("chart");
    if (!wrap) return;
    if (!src) {
      wrap.hidden = true;
      missing.hidden = false;
      link.hidden = true;
      return;
    }
    wrap.hidden = true;                // old embedded chart: never loaded (lag); the desk chart above replaces it
    missing.hidden = true;
    link.hidden = false;
    link.href = src.replace("?embed=1&info=0&swaps=0&grayscale=0&light_chart=0", "").replace("?embed=1&theme=dark&info=0", "");
    if (frame && frame.getAttribute("src")) { frame.removeAttribute("src"); frame.dataset.src = ""; }
  }
  function setChgEl(id, n) {
    var el = $(id);
    if (!el) return;
    if (n == null || !isFinite(n)) { el.textContent = "—"; el.className = ""; return; }
    el.textContent = (n >= 0 ? "+" : "") + n.toFixed(1) + "%";
    el.className = n >= 0 ? "up" : "down";
  }
  function renderTape() {
    var box = $("tradeTape");
    if (!box) return;
    var trades = ((state.portfolio && state.portfolio.trades) || []).filter(function (t) {
      if (t.mint && state.mint) return t.mint === state.mint;
      var sym = state.token && state.token.symbol;
      return sym && t.symbol === sym;
    });
    if (!trades.length) {
      var tok = state.token || {};
      box.innerHTML = '<p class="empty">No paper trades for this token yet. Buys ' +
        esc(String(tok.buys == null ? "—" : tok.buys)) + " · sells " + esc(String(tok.sells == null ? "—" : tok.sells)) + ".</p>";
      return;
    }
    box.innerHTML = trades.slice(0, 20).map(function (t) {
      var pnl = t.pnl_sol == null ? "" : ((t.pnl_sol >= 0 ? "+" : "") + fmtSol(t.pnl_sol) + " SOL");
      return '<div class="hrow"><span class="side-' + esc(t.side) + '">' + esc((t.side || "").toUpperCase()) + "</span><span>" +
        esc(fmtTime(t.ts)) + "</span><span>" + esc(fmtSol(t.sol)) + " SOL" + (pnl ? "<br>" + esc(pnl) : "") + "</span></div>";
    }).join("");
  }
  function renderPosition(pos) {
    var panel = $("posPanel");
    var hint = $("sellHint");
    if (!panel) return;
    if (!pos) {
      if (state.tradeTab === "pos") panel.hidden = false;
      $("posGrid").innerHTML = '<p class="empty">No open paper position.</p>';
      if (hint) hint.textContent = "No open paper position. Sells use the slippage above.";
      return;
    }
    var pnl = pos.pnl_sol;
    var pct = pos.cost_sol ? (Number(pnl) / Number(pos.cost_sol) * 100) : null;
    var pnlHtml = pnl == null ? "—" : '<span class="' + (pnl >= 0 ? "up" : "down") + '">' + (pnl >= 0 ? "+" : "") + fmtSol(pnl) + " SOL" +
      (pct == null ? "" : " (" + (pct >= 0 ? "+" : "") + pct.toFixed(1) + "%)") + "</span>";
    $("posGrid").innerHTML =
      "<div><span>Tokens</span><b>" + esc(fmtTokens(pos.tokens)) + "</b></div>" +
      "<div><span>Cost</span><b>" + esc(fmtSol(pos.cost_sol)) + " SOL</b></div>" +
      "<div><span>Value</span><b>" + (pos.value_sol == null ? "—" : esc(fmtSol(pos.value_sol)) + " SOL") + "</b></div>" +
      "<div><span>Unrealized</span><b>" + pnlHtml + "</b></div>";
    if (hint) hint.textContent = "Paper only. Sells use the slippage in this panel.";
  }
  function syncTradeSide() {
    var buy = state.tradeSide !== "sell";
    $("sideBuy").classList.toggle("on", buy);
    $("sideSell").classList.toggle("on", !buy);
    $("sideSell").classList.toggle("sell", !buy);
    $("buyChips").hidden = !buy;
    $("sellChips").hidden = buy;
    var label = $("amtLabel");
    if (label) {
      var text = label.querySelector("span");
      if (!text) {
        text = document.createElement("span");
        label.insertBefore(text, label.firstChild);
      }
      text.textContent = buy ? "Amount (SOL)" : "Sell size";
    }
    $("buyAmt").disabled = !buy;
    $("buyBtn").textContent = buy ? "Buy" : ("Sell " + state.sellPct + "%");
    $("buyBtn").classList.toggle("danger", !buy);
  }
  function syncTradeTab() {
    var trades = state.tradeTab !== "pos";
    $("tabTrades").classList.toggle("on", trades);
    $("tabPos").classList.toggle("on", !trades);
    $("tradeTape").hidden = !trades;
    $("posPanel").hidden = trades;
  }
  function showResult(r) {
    var box = $("resultPanel");
    if (!box) return;
    if (!r) { box.hidden = true; return; }
    var pnl = r.pnl_sol == null ? "" : " PnL " + (r.pnl_sol >= 0 ? "+" : "") + fmtSol(r.pnl_sol) + " SOL.";
    box.hidden = false;
    box.innerHTML = "<b>Paper " + esc(r.side) + " " + esc(r.symbol || "") + "</b><br>" +
      esc(fmtSol(r.sol)) + " SOL · " + esc(fmtTokens(r.tokens)) + " tokens<br>" +
      "Fee " + esc(fmtSol(r.fee_sol)) + " SOL · impact " + Number(r.impact_pct).toFixed(2) + "% · fill " +
      esc(fmtPrice(r.fill_price_usd)) + "." + esc(pnl);
  }
  function renderTrade(t, pos) {
    state.token = t || state.token;
    state.position = pos === undefined ? state.position : pos;
    if (!state.mint) {
      $("tradeEmpty").hidden = false;
      $("tradeBody").hidden = true;
      return;
    }
    $("tradeEmpty").hidden = true;
    $("tradeBody").hidden = false;
    t = state.token || { mint: state.mint, symbol: "…" };
    $("tTile").style.background = tileColor(t.symbol);
    if ($("tTile").dataset.mint !== String(t.mint || "")) {
      $("tTile").dataset.mint = String(t.mint || "");
      $("tTile").innerHTML = esc((t.symbol || "?").slice(0, 1).toUpperCase()) + (safeUrl(t.image) ? imgHtml(t) : "");
    }
    $("tSymbol").textContent = t.symbol || "Token";
    if ($("tDex")) $("tDex").innerHTML = dexBadge(t);
    $("tName").textContent = t.name || "";
    if ($("infoDex")) $("infoDex").textContent = dexLabel(t.dex) || "—";
    $("tMint").textContent = t.mint || state.mint;
    $("tPrice").textContent = fmtPrice(t.price_usd);
    $("tMc").textContent = fmtCompact(t.mc_usd);
    $("tLiq").textContent = fmtCompact(t.liq_usd);
    $("tVol").textContent = fmtCompact(t.vol_usd);
    $("tHolders").textContent = t.holders == null ? "—" : String(t.holders);
    $("tFlow").textContent = (t.buys == null ? "—" : t.buys) + " / " + (t.sells == null ? "—" : t.sells);
    setChgEl("tM5", chgOf(t, ["chg_m5", "change_m5"]));
    setChgEl("tH1", chgOf(t, ["chg_h1", "chg_1h", "change_h1"]));
    setChgEl("tH24", chgOf(t, ["chg_h24", "change_h24"]));
    $("infoTop").textContent = t.top10 == null ? "—" : (Number(t.top10).toFixed(1) + "%");
    $("infoDev").textContent = t.dev_pct == null ? "—" : (Number(t.dev_pct).toFixed(1) + "%");
    $("infoHolders").textContent = t.holders == null ? "—" : String(t.holders);
    var created = $("infoCreated");
    created.dataset.created = t.created_ms || "";
    created.textContent = t.created_ms ? fmtAge(t.created_ms) : "—";
    $("infoMigrated").textContent = t.migrated_ms ? fmtAge(t.migrated_ms) : (t.complete ? "Yes" : "—");
    setChart(t);
    if (window.DDCoin) window.DDCoin.show(t.mint || state.mint);
    else document.dispatchEvent(new CustomEvent("ddtoken", { detail: t.mint || state.mint }));
    renderPosition(state.position);
    renderTape();
    syncTradeSide();
    syncTradeTab();
  }

  function winRate(trades) {
    var sells = (trades || []).filter(function (t) { return t.pnl_sol != null && String(t.side) === "sell"; });
    if (!sells.length) return null;
    var wins = sells.filter(function (t) { return Number(t.pnl_sol) > 0; }).length;
    return Math.round(wins / sells.length * 100);
  }
  function tradeLabel(t) {
    var r = t.reason || "";
    if (r === "RUG") return "RUG";
    if (t.side === "buy" && /^add /.test(r)) return "ADD";
    return (t.side || "").toUpperCase();
  }
  function tradeReason(t) {
    var r = t.reason || "";
    if (/^add /.test(r)) return "Add on strength " + r.slice(4);
    if (/^tp\d/.test(r)) return r.toUpperCase().replace("TP", "TP ");
    if (r === "breakeven") return "Breakeven stop";
    if (/^Flat/.test(r)) return r;
    var names = { sl: "Stop loss", trail: "Trailing stop", timeout: "Max hold", tpusd: "Take profit $",
      mirror: "Copied bot", smart_tp: "Smart take profit", price_error: "Wrong price, not counted" };
    return names[r] || r;
  }
  // Portfolio v2: achievements (from your own trade record) and a realized-PnL curve. Display only.
  var PF_ACH = [
    ["First trade", function (a) { return a.n >= 1; }], ["First win", function (a) { return a.w >= 1; }],
    ["10 trades", function (a) { return a.n >= 10; }], ["50 trades", function (a) { return a.n >= 50; }],
    ["100 trades", function (a) { return a.n >= 100; }], ["3 wins in a row", function (a) { return a.best >= 3; }],
    ["5 wins in a row", function (a) { return a.best >= 5; }], ["+0.5 SOL realized", function (a) { return a.r >= 0.5; }],
    ["+1 SOL realized", function (a) { return a.r >= 1; }], ["+5 SOL realized", function (a) { return a.r >= 5; }],
    ["Win rate 50%+ (20+ trades)", function (a) { return a.n >= 20 && a.wr >= 50; }],
    ["Win rate 60%+ (50+ trades)", function (a) { return a.n >= 50 && a.wr >= 60; }],
    ["A 2x trade", function (a) { return a.top >= 100; }], ["Green day", function (a) { return a.greenDays >= 1; }],
    ["5 green days", function (a) { return a.greenDays >= 5; }]
  ];
  function pfClosed(d) { return (d.trades || []).filter(function (t) { return t.pnl_sol != null && t.side !== "buy"; }).sort(function (a, b) { return a.ts - b.ts; }); }
  function pfAchHtml(d, wr) {
    var cl = pfClosed(d), run = 0, best = 0, top = 0, days = {};
    cl.forEach(function (t) {
      run = t.pnl_sol > 0 ? run + 1 : 0; best = Math.max(best, run);
      if (t.sol && t.pnl_sol != null) top = Math.max(top, t.pnl_sol / Math.max(1e-9, t.sol - t.pnl_sol) * 100);
      var k = new Date(t.ts * 1000).toDateString(); days[k] = (days[k] || 0) + t.pnl_sol;
    });
    var green = Object.keys(days).filter(function (k) { return days[k] > 0; }).length;
    var a = { n: d.closed != null ? d.closed : cl.length, w: d.wins != null ? d.wins : cl.filter(function (t) { return t.pnl_sol > 0; }).length,
      best: best, r: Number(d.realized_sol) || 0, wr: wr || 0, top: top, greenDays: green };
    var got = PF_ACH.filter(function (x) { return x[1](a); });
    var next = PF_ACH.filter(function (x) { return !x[1](a); })[0];
    var open = state.pfAchOpen;
    return '<div class="ach-top"><div class="ach-streak"><b>' + run + '</b><span>win streak</span></div><div class="ach-main"><div class="ach-h"><b>Achievements</b><span>' +
      got.length + "/" + PF_ACH.length + '</span></div><div class="ach-bar"><i style="width:' + Math.round(got.length / PF_ACH.length * 100) + '%"></i></div>' +
      '<small>' + (next ? "Next: " + esc(next[0]) : "All done") + '</small></div><button type="button" class="ach-more" data-pfach="1" aria-expanded="' + (open ? "true" : "false") + '">' + (open ? "Hide" : "View all") + "</button></div>" +
      (open ? '<div class="ach-list">' + PF_ACH.map(function (x) { var ok = x[1](a); return '<span class="' + (ok ? "ok" : "") + '">' + (ok ? "✓ " : "") + esc(x[0]) + "</span>"; }).join("") + "</div>" : "");
  }
  function pfChartHtml(d) {
    var cl = pfClosed(d);
    if (cl.length < 2) return '<div class="pfc-h"><b>Equity</b><span>Realized PnL appears after 2 closed trades</span></div>';
    var cum = 0, pts = [0].concat(cl.map(function (t) { cum += t.pnl_sol; return cum; }));
    var mn = Math.min.apply(null, pts), mx = Math.max.apply(null, pts), rng = (mx - mn) || 1, W = 360, H = 110;
    var xy = pts.map(function (v, i) { return [(i / (pts.length - 1) * W).toFixed(1), (H - 6 - (v - mn) / rng * (H - 12)).toFixed(1)]; });
    var line = xy.map(function (p, i) { return (i ? "L" : "M") + p[0] + " " + p[1]; }).join("");
    var z = (H - 6 - (0 - mn) / rng * (H - 12)).toFixed(1), up = cum >= 0;
    return '<div class="pfc-h"><b>Equity</b><span>realized PnL · last ' + cl.length + ' closed trades</span><b class="' + (up ? "up" : "down") + '">' + (up ? "+" : "") + fmtSol(cum) + " SOL</b></div>" +
      '<svg class="pfc ' + (up ? "up" : "down") + '" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" aria-label="Realized PnL curve">' +
      '<line x1="0" x2="' + W + '" y1="' + z + '" y2="' + z + '" class="pfc-zero"/><path d="' + line + "L" + W + " " + H + "L0 " + H + 'Z" class="pfc-fill"/><path d="' + line + '" class="pfc-line"/></svg>';
  }
  function pfExport() {
    var tr = (state.portfolio && state.portfolio.trades) || [];
    if (!tr.length) { toast("No trades to export yet."); return; }
    var rows = [["time", "side", "symbol", "mint", "sol", "pnl_sol", "reason"]].concat(tr.map(function (t) {
      return [new Date(t.ts * 1000).toISOString(), t.side, t.symbol || "", t.mint || "", t.sol, t.pnl_sol == null ? "" : t.pnl_sol, t.reason || ""];
    }));
    var csv = rows.map(function (r) { return r.map(function (v) { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(","); }).join("\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "pydex-paper-trades.csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("[data-pfach]")) { state.pfAchOpen = !state.pfAchOpen; if (state.portfolio) renderPortfolio(state.portfolio); }
    if (e.target.closest && e.target.closest("#pfExport")) pfExport();
  });

  function renderPortfolio(d) {
    state.portfolio = d || state.portfolio;
    var box = $("pfStats");
    if (!box) return;
    if (!d) {
      box.innerHTML = '<div class="card"><span>Total value</span><b>—</b></div>';
      $("pfEquity").innerHTML = "";
      $("pfAch").innerHTML = ""; $("pfChart").innerHTML = "";
      $("pfPositions").innerHTML = '<p class="empty">No open positions</p><button type="button" class="btn solid" data-jump="pulse">Go to Pulse</button>';
      $("pfHistory").innerHTML = '<p class="empty">No paper trades yet.</p>';
      return;
    }
    var px = d.sol_usd || state.solUsd || 0;
    function money(sol) {
      var n = Number(sol) || 0;
      var s = fmtSol(n) + " SOL";
      return px ? s + " · " + fmtUsd(n * px) : s;
    }
    function short(sol) {
      var n = Number(sol) || 0;
      return '<b class="' + (n >= 0 ? "up" : "down") + '">' + (n >= 0 ? "+" : "") + n.toFixed(3) + "</b>" +
        '<em class="pf-sub">SOL' + (px ? " · " + (n >= 0 ? "+" : "") + fmtUsd(n * px) : "") + "</em>";
    }
    var wr = d.closed ? Math.round(d.wins / d.closed * 100) : winRate(d.trades);   // all-time from the server, else last 100 rows
    box.innerHTML =
      '<div class="card"><span>Unrealized</span>' + short(d.unrealized_sol) + "</div>" +
      '<div class="card"><span>Realized</span>' + short(d.realized_sol) + "</div>" +
      '<div class="card"><span>Win rate</span><b>' + (wr == null ? "—" : wr + "%") + "</b>" +
      (d.closed ? '<em class="pf-sub">' + d.wins + "W · " + d.losses + "L</em>" : "") + "</div>" +
      '<div class="card"><span>Closed</span><b>' + (d.closed == null ? "—" : d.closed) + '</b><em class="pf-sub">trades</em></div>';
    $("pfAch").innerHTML = pfAchHtml(d, wr);
    $("pfChart").innerHTML = pfChartHtml(d);
    var cash = Math.max(0, Number(d.balance_sol) || 0);
    var posv = Math.max(0, Number(d.positions_value_sol) || 0);
    var tot = cash + posv || 1;
    // DualDEX-style summary: total equity big, then what's in positions and what's free to trade
    var usdOf = function (sol) { return px ? fmtUsd((Number(sol) || 0) * px) : ""; };
    $("pfEquity").innerHTML =
      '<div class="pf-hero"><div class="pf-total"><span>Total equity</span><b>' + esc(fmtSol(d.equity_sol || 0)) + ' <small>SOL</small></b>' +
      (px ? "<em>" + esc(usdOf(d.equity_sol)) + "</em>" : "") + "</div>" +
      '<div class="pf-split"><div><span>In positions</span><b>' + esc(fmtSol(posv)) + " SOL</b><em>" + (d.positions || []).length + " open</em></div>" +
      '<div><span>Available</span><b>' + esc(fmtSol(cash)) + " SOL</b><em>" + esc(usdOf(cash)) + "</em></div></div></div>" +
      '<div class="equity-bar" aria-hidden="true"><i style="width:' + (cash / tot * 100).toFixed(1) + '%"></i><b style="width:' +
      (posv / tot * 100).toFixed(1) + '%"></b></div>';
    var pos = d.positions || [];
    if (!pos.length) {
      $("pfPositions").innerHTML = '<p class="empty">No open positions</p><button type="button" class="btn solid" data-jump="pulse">Go to Pulse</button>';
    } else {
      $("pfPositions").innerHTML = pos.map(function (p) {
        var pnl = p.pnl_sol == null ? "—" : ((p.pnl_sol >= 0 ? "+" : "") + fmtSol(p.pnl_sol) + " SOL");
        var cls = p.pnl_sol == null ? "" : (p.pnl_sol >= 0 ? "up" : "down");
        var pct = p.pnl_sol != null && p.cost_sol ? (p.pnl_sol / p.cost_sol * 100) : null;
        return '<div class="linkrow pf-row" data-open="' + esc(p.mint) + '">' + (p.image ? '<img class="pf-img" src="' + esc(p.image) + '" alt="" loading="lazy" onerror="this.remove()">' : '<i class="pf-img ph"></i>') +
          '<div class="pf-nm"><b>' + esc(p.symbol || "Token") + "</b><small>" + (p.cost_sol != null ? esc(fmtSol(p.cost_sol)) + " in · " : "") + esc(fmtSol(p.value_sol || 0)) + ' SOL now</small></div>' +
          '<div class="pf-pnl ' + cls + '"><b>' + (pct == null ? "—" : (pct >= 0 ? "+" : "") + pct.toFixed(1) + "%") + "</b><small>" + esc(pnl) + "</small></div><div class=\"pos-actions\">" +
          '<button type="button" class="btn" data-sell="' + esc(p.mint) + '" data-pct="50">50%</button>' +
          '<button type="button" class="btn danger" data-sell="' + esc(p.mint) + '" data-pct="100">Sell all</button>' +
          '<button type="button" class="btn ghost" data-writeoff="' + esc(p.mint) + '">Write off</button></div></div>';
      }).join("");
    }
    var trades = d.trades || [];
    if (!trades.length) $("pfHistory").innerHTML = '<p class="empty">No paper trades yet.</p>';
    else $("pfHistory").innerHTML = trades.map(function (t) {
      var pnl = t.pnl_sol == null ? "" : ((t.pnl_sol >= 0 ? "+" : "") + fmtSol(t.pnl_sol));
      return '<div class="hrow"><span class="side-' + esc(t.side) + '">' + esc(tradeLabel(t)) + "</span><span><b>" +
        esc(t.symbol || "") + "</b>" + (t.reason && t.reason !== "RUG" ? ' <span class="hreason">' + esc(tradeReason(t)) + "</span>" : "") + "<br>" + esc(fmtTime(t.ts)) + "</span><span>" + esc(fmtSol(t.sol)) + " SOL" +
        (pnl ? "<br>" + esc(pnl) : "") + "</span></div>";
    }).join("");
    $("pfPositions").hidden = state.pfTab !== "positions";
    $("pfHistory").hidden = state.pfTab === "positions";
    document.querySelectorAll("[data-pftab]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.pftab === state.pfTab);
    });
    renderAgentStatus();
  }

  function renderLog(log) {
    if (!$("agentForm")) return;
    state.agentLog = log || [];
    var el = $("agLog");
    if (!el) return;
    if (!log || !log.length) { el.innerHTML = '<p class="muted">No agent activity yet.</p>'; return; }
    el.innerHTML = log.map(function (x) {
      return '<div class="log ' + esc(x.kind || "") + '"><time>' + esc(fmtTime(x.ts)) + "</time><span>" + esc(x.msg) + "</span></div>";
    }).join("");
  }
  function renderAgOpen(list) {
    if (!$("agentForm")) return;
    state.agentOpen = list || [];
    var el = $("agOpen");
    if (!el) return;
    if (!list || !list.length) { el.innerHTML = '<p class="empty">No open agent positions.</p>'; renderAgentStatus(); return; }
    el.innerHTML = list.map(function (p) {
      return '<button type="button" class="linkrow" data-open="' + esc(p.mint) + '"><b>' + esc(p.symbol || "Token") +
        "</b><span>" + esc(fmtTokens(p.tokens)) + " · cost " + esc(fmtSol(p.cost_sol)) + " SOL</span></button>";
    }).join("");
    renderAgentStatus();
  }
  function renderAgentStatus() {
    if (!$("agentForm")) return;
    var a = (state.me && state.me.settings && state.me.settings.agent) || DEFAULTS.agent;
    var on = !!a.enabled;
    var st = $("agStatus");
    if (st) {
      st.textContent = on ? "Running" : "Stopped";
      st.className = on ? "up" : "down";
    }
    var openN = (state.agentOpen || []).length;
    if ($("agOpenCount")) $("agOpenCount").textContent = openN + "/" + (a.max_open || 5);
    var pnl = state.portfolio ? state.portfolio.unrealized_sol : null;
    if ($("agPnl")) {
      if (pnl == null) $("agPnl").textContent = "—";
      else {
        $("agPnl").textContent = (pnl >= 0 ? "+" : "") + fmtSol(pnl) + " SOL";
        $("agPnl").className = pnl >= 0 ? "up" : "down";
      }
    }
    var wr = state.portfolio ? winRate(state.portfolio.trades) : null;
    if ($("agWin")) $("agWin").textContent = wr == null ? "—" : (wr + "%");
    document.querySelectorAll("[data-source]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.source === (a.tab || "new"));
    });
    document.querySelectorAll("[data-strat]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.strat === state.strat);
    });
  }
  function agentFails(t, a) {
    var fails = [];
    var mc = Number(t.mc_usd) || 0;
    if (a.min_mc && mc < a.min_mc) fails.push("MC low");
    if (a.max_mc && mc > a.max_mc) fails.push("MC high");
    if (a.min_holders && (Number(t.holders) || 0) < a.min_holders) fails.push("holders");
    if (a.max_age_min && t.created_ms) {
      var age = (nowMs() - Number(t.created_ms)) / 60000;
      if (age > a.max_age_min) fails.push("age");
    }
    if (a.require_socials && !(t.twitter || t.website || t.telegram)) fails.push("socials");
    if (a.max_top10 && t.top10 != null && Number(t.top10) > a.max_top10) fails.push("top 10");
    return fails;
  }
  function renderCandidates() {
    if (!$("agentForm")) return;
    var el = $("agCand");
    if (!el) return;
    var a = readAgent();
    var lists = (state.pulse && state.pulse.lists) || {};
    var rows = lists[a.tab] || [];
    if (!rows.length && !state.apiOk) rows = previewRows(a.tab === "stretch" ? "stretch" : (a.tab === "migrated" ? "migrated" : "new"));
    if (!rows.length) { el.innerHTML = '<p class="empty">No tokens in this scan yet.</p>'; return; }
    el.innerHTML = rows.slice(0, 12).map(function (t) {
      var fails = agentFails(t, a);
      var label = fails.length ? (fails.length + " failed") : "Match";
      var cls = fails.length ? "down" : "up";
      return '<button type="button" class="cand" data-open="' + esc(t.mint) + '"><span><b>' + esc(t.symbol || "Token") +
        "</b> " + esc(fails.join(", ")) + '</span><span class="' + cls + '">' + label + "</span></button>";
    }).join("");
  }
  function fillAgent(a, force) {
    if (!$("agentForm")) return;
    if (!a) return;
    if (state.agentFilled && !force) return;
    if (document.activeElement && $("agentForm") && $("agentForm").contains(document.activeElement) && !force) return;
    $("agEnabled").checked = !!a.enabled;
    $("agTab").value = a.tab || "new";
    $("agAmount").value = a.amount;
    $("agMinMc").value = a.min_mc;
    $("agMaxMc").value = a.max_mc;
    $("agMinHolders").value = a.min_holders;
    $("agMaxAge").value = a.max_age_min;
    $("agMaxTop10").value = a.max_top10;
    $("agTp").value = a.tp_pct;
    $("agSl").value = a.sl_pct;
    $("agMaxOpen").value = a.max_open;
    $("agSocials").checked = !!a.require_socials;
    state.agentFilled = true;
    renderAgentStatus();
  }
  function readAgent() {
    return {
      enabled: $("agEnabled") ? $("agEnabled").checked : false,
      tab: $("agTab") ? $("agTab").value : "new",
      amount: Number($("agAmount") && $("agAmount").value) || 0.2,
      min_mc: Number($("agMinMc") && $("agMinMc").value) || 0,
      max_mc: Number($("agMaxMc") && $("agMaxMc").value) || 0,
      min_holders: Number($("agMinHolders") && $("agMinHolders").value) || 0,
      max_age_min: Number($("agMaxAge") && $("agMaxAge").value) || 0,
      require_socials: $("agSocials") ? $("agSocials").checked : false,
      max_top10: Number($("agMaxTop10") && $("agMaxTop10").value) || 0,
      tp_pct: Number($("agTp") && $("agTp").value) || 50,
      sl_pct: Number($("agSl") && $("agSl").value) || 25,
      max_open: Number($("agMaxOpen") && $("agMaxOpen").value) || 1
    };
  }
  function applyStrat(name) {
    if (!$("agentForm")) return;
    var s = STRATS[name];
    if (!s) return;
    state.strat = name;
    Object.keys(s).forEach(function (k) {
      if (k === "tab") $("agTab").value = s.tab;
      if (k === "amount") $("agAmount").value = s.amount;
      if (k === "min_mc") $("agMinMc").value = s.min_mc;
      if (k === "max_mc") $("agMaxMc").value = s.max_mc;
      if (k === "min_holders") $("agMinHolders").value = s.min_holders;
      if (k === "max_age_min") $("agMaxAge").value = s.max_age_min;
      if (k === "max_top10") $("agMaxTop10").value = s.max_top10;
      if (k === "tp_pct") $("agTp").value = s.tp_pct;
      if (k === "sl_pct") $("agSl").value = s.sl_pct;
      if (k === "max_open") $("agMaxOpen").value = s.max_open;
      if (k === "require_socials") $("agSocials").checked = !!s.require_socials;
    });
    renderAgentStatus();
    renderCandidates();
  }

  function unreadCount() {
    if (window.DDChat) return window.DDChat.unread();
    var since = Number(localStorage.getItem("ddp_chat_seen") || 0);
    return (state.notes || []).filter(function (n) { return (n.ts * 1000) > since; }).length;
  }
  function renderBadge() {
    var n = state.route === "chat" ? 0 : unreadCount();
    ["badge", "badgeDesk"].forEach(function (id) {
      var b = $(id);
      if (!b) return;
      b.hidden = n <= 0;
      b.textContent = n > 9 ? "9+" : String(n);
    });
  }
  function markChatSeen() {
    if (window.DDChat) return window.DDChat.markSeen();
    localStorage.setItem("ddp_chat_seen", String(Date.now()));
    renderBadge();
  }
  function hintFor(text) {
    var t = String(text || "").toLowerCase();
    if (t.indexOf("buy") >= 0) return "Paper buy uses the amount and the active preset slippage. Nothing is sent on a chain.";
    if (t.indexOf("sell") >= 0) return "Sell 25, 50, or 100 percent from Trade, or use Sell 50% and Close in Portfolio.";
    if (t.indexOf("agent") >= 0) return "Start the agent on the Agent tab. It paper-buys on the server from the scan you pick.";
    if (t.indexOf("wallet") >= 0) return "There is no wallet on this desk. Get SOL only adds play money.";
    return "Saved. This desk is paper only — no wallet and no on-chain trade.";
  }
  function renderNotes() {
    var notes = state.notes || [];
    var el = $("noteList");
    if (!el) return;
    if (!notes.length && !state.lastHint) {
      el.innerHTML = '<p class="empty">No notes yet. Ask about a paper trade.</p>';
      return;
    }
    var hint = state.lastHint ? '<p class="reply"><em>Desk</em><br>' + esc(state.lastHint) + "</p>" : "";
    el.innerHTML = hint + notes.map(function (n) {
      return '<article class="note"><p>' + esc(n.text) + "</p><div><time>" + esc(fmtTime(n.ts)) +
        '</time><button type="button" data-delnote="' + Number(n.id) + '">Delete</button></div></article>';
    }).join("");
  }

  function renderNav() {
    document.querySelectorAll("[data-go]").forEach(function (b) {
      var on = b.dataset.go === state.route;
      b.classList.toggle("on", on);
      if (b.classList.contains("navbtn")) {
        if (on) b.setAttribute("aria-current", "page");
        else b.removeAttribute("aria-current");
      }
    });
  }
  function showView(name) {
    state.route = name;
    document.querySelectorAll(".view").forEach(function (v) {
      v.classList.toggle("on", v.id === "view-" + name);
    });
    renderNav();
    renderBadge();
    if (name === "pulse") { try { renderPulse(); } catch (e) { /* not booted yet */ } }   // hidden columns were skipped
    var sc = $("scroller");
    if (sc) sc.scrollTop = 0;
    syncBackButton();
  }
  function applyRoute() {
    var h = (location.hash || "#pulse").replace(/^#/, "");
    if (h.indexOf("trade/") === 0) {
      var mint = decodeURIComponent(h.slice(6));
      var changed = mint !== state.mint;
      state.mint = mint;
      state.lastMint = mint;
      localStorage.setItem("ddp_last_mint", mint);
      showView("trade");
      if (changed) {
        showResult(null);
        var slip = activeSlip();
        if ($("buySlip") && document.activeElement !== $("buySlip")) $("buySlip").value = slip;
        if ($("buyAmt") && document.activeElement !== $("buyAmt")) $("buyAmt").value = fmtAmt(quickAmount());
      }
      var cached = state.cache[mint];
      if (cached) renderTrade(cached, state.position && state.position.mint === mint ? state.position : null);
      else renderTrade({ mint: mint, symbol: "…" }, null);
      loadToken(mint);
      if (!state.portfolio) loadPortfolio();
      return;
    }
    if (h === "trade") {
      state.mint = state.lastMint || "";
      if (state.mint) { location.replace("#trade/" + state.mint); return; }
      showView("trade");
      renderTrade(null, null);
      return;
    }
    var name = h === "notes" ? "chat" : (h === "markets" ? "discover" : h);
    if (h === "markets") state.dcView = "markets";
    if (["discover", "agent", "portfolio", "lab", "skills", "chat"].indexOf(name) === -1) name = "pulse";
    state.mint = name === "trade" ? state.mint : state.mint;
    showView(name);
    if (name === "chat") { markChatSeen(); loadNotes(); }
    if (name === "discover") { loadDiscover(); if (state.dcView === "markets") loadMarkets(); }
    if (name === "agent") { loadAgent(); loadPortfolio(); }
    if (name === "portfolio") loadPortfolio();
    if (name === "pulse") { renderPulse(); if (state.pulse) loadPulse(); }   // boot loads the first one
  }

  function patchSettings(patch) {
    if (!state.me) state.me = { balance_sol: 10, settings: JSON.parse(JSON.stringify(DEFAULTS)) };
    state.me.settings = deepMerge(state.me.settings, patch);
    renderPresets();
    renderQuickLabels();
    markFilters();
    renderAgentStatus();
    return api("/api/settings", { method: "POST", body: JSON.stringify(patch) }).then(function (r) {
      state.me.settings = r.settings;
      renderPresets();
      renderAgentStatus();
      return r;
    }).catch(function (e) {
      if (state.apiOk) toast(e.message, "bad");
      return null;
    });
  }

  function doBuy(mint, sol, slip, btn) {
    if (window.DDReal && window.DDReal.on()) return window.DDReal.trade("buy", mint, Number(sol), Number(slip));
    if (!mint || !(Number(sol) > 0)) { toast("Enter an amount above 0.", "bad"); haptic("bad"); return; }
    if (String(mint).indexOf("PREVIEW") === 0 || state.offline) {
      toast("Start the desk server to paper-buy. This row is only a preview.", "bad");
      haptic("bad");
      return;
    }
    if (state.busy[mint]) return;
    state.busy[mint] = 1;
    if (btn) btn.disabled = true;
    haptic("light");
    api("/api/buy", { method: "POST", body: JSON.stringify({ mint: mint, sol: Number(sol), slippage: Number(slip) }) })
      .then(function (r) {
        if (state.me) state.me.balance_sol = r.balance_sol;
        renderBalance();
        toast("Paper buy " + (r.symbol || "") + ": " + fmtSol(r.sol) + " SOL → " + fmtTokens(r.tokens) +
          " tokens. Fee " + fmtSol(r.fee_sol) + " SOL, impact " + Number(r.impact_pct).toFixed(2) + "%.");
        haptic("ok");
        if (state.route === "trade" && state.mint === mint) showResult(r);
        state.lastMint = mint;
        return loadToken(mint);
      })
      .catch(function (e) { toast(e.message, "bad"); haptic("bad"); })
      .then(function () {
        state.busy[mint] = 0;
        if (btn) btn.disabled = false;
        renderQuickLabels();
      });
  }
  function doSell(mint, pct, slip) {
    if (window.DDReal && window.DDReal.on()) return window.DDReal.trade("sell", mint, Number(pct), Number(slip));
    if (!mint || String(mint).indexOf("PREVIEW") === 0 || state.offline) {
      toast("Nothing to sell in preview mode.", "bad");
      haptic("bad");
      return;
    }
    haptic("light");
    api("/api/sell", { method: "POST", body: JSON.stringify({ mint: mint, pct: Number(pct), slippage: Number(slip) }) })
      .then(function (r) {
        if (state.me) state.me.balance_sol = r.balance_sol;
        renderBalance();
        var pnl = r.pnl_sol == null ? "" : " PnL " + (r.pnl_sol >= 0 ? "+" : "") + fmtSol(r.pnl_sol) + " SOL.";
        toast("Paper sell " + (r.symbol || "") + ": " + fmtSol(r.sol) + " SOL." + pnl);
        haptic("ok");
        if (state.route === "trade" && state.mint === mint) showResult(r);
        loadToken(mint);
        if (state.route === "portfolio" || state.route === "agent") loadPortfolio();
      })
      .catch(function (e) {
        var msg = e.message || "Sell failed";
        var m = /impact ([0-9.]+)%/.exec(msg);
        if (m && Number(m[1]) >= 95) {
          msg += " Liquidity looks drained. Tap Write off to close it at the pool's output.";
        }
        toast(msg, "bad"); haptic("bad");
      });
  }

  function doWriteoff(mint) {
    if (!mint) return;
    api("/api/writeoff", { method: "POST", body: JSON.stringify({ mint: mint, pct: 100 }) })
      .then(function (r) {
        if (state.me) state.me.balance_sol = r.balance_sol;
        renderBalance();
        toast("Wrote off " + (r.symbol || "") + " as RUG. PnL " + (r.pnl_sol >= 0 ? "+" : "") + fmtSol(r.pnl_sol) + " SOL.");
        loadPortfolio();
        if (state.route === "trade" && state.mint === mint) loadToken(mint);
        if (state.route === "agent" && window.DDAgent) window.DDAgent.load();
      })
      .catch(function (e) { toast(e.message, "bad"); });
  }

  function loadMe() {
    return api("/api/me").then(function (me) {
      state.me = me;
      state.solUsd = me.sol_usd || state.solUsd;
      if (!state.amtTouched && $("quickAmt") && document.activeElement !== $("quickAmt")) {
        $("quickAmt").value = fmtAmt(me.settings.quick_amount);
      }
      renderBalance();
      renderPresets();
      renderQuickLabels();
      fillAgent(me.settings.agent, false);
      markFilters();
    }).catch(function () {
      state.offline = !state.apiOk;
      if (!state.me) state.me = { balance_sol: 10, settings: JSON.parse(JSON.stringify(DEFAULTS)), username: "preview" };
      renderBalance();
      renderBanner();
      renderAgentStatus();
    });
  }
  function loadPulse() {
    return api("/api/pulse").then(function (d) {
      state.pulse = d;
      if (d.sol_usd) state.solUsd = d.sol_usd;
      if (d.now_ms) state.offset = Date.now() - d.now_ms;
      ALL_LISTS.forEach(function (k) { (d.lists[k] || []).forEach(cacheToken); });
      renderPulse();
      renderBalance();
    }).catch(function () {
      if (!state.apiOk) { state.offline = true; renderPulse(); renderBanner(); }
    });
  }
  function loadMkPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem("ddp_markets") || "{}");
      if (p.cat) state.mkCat = p.cat;
      if (p.sort) state.mkSort = p.sort;
      if (p.q != null) state.mkQ = p.q;
      if (p.dex) state.mkDex = p.dex;
    } catch (e) {}
  }
  function saveMkPrefs() {
    localStorage.setItem("ddp_markets", JSON.stringify({ cat: state.mkCat, sort: state.mkSort, q: state.mkQ, dex: state.mkDex }));
  }
  function mkPool() {
    var d = state.markets;
    var rows = (d && d.tokens) || (state.discover && state.discover.tokens) || [];
    var cat = state.mkCat || "all";
    var now = nowMs();
    if (cat === "majors") rows = (d && d.majors) || rows.filter(function (t) { return t.major; });
    else if (cat === "fresh") rows = rows.filter(function (t) { return t.created_ms && (now - Number(t.created_ms)) < 86400000; });
    else if (cat === "meme") rows = rows.filter(function (t) {
      var f = dexFam(t.dex);
      return !t.major && (f === "pumpfun" || f === "pumpswap" || (t.mint || "").slice(-4) === "pump");
    });
    else if (cat === "momentum") {
      rows = rows.filter(function (t) { return chgOf(t, ["chg_h1", "chg_m5"]) != null; });
    }
    if (state.mkDex && state.mkDex !== "all") {
      rows = rows.filter(function (t) { return dexFam(t.dex) === state.mkDex; });
    }
    var q = (state.mkQ || "").trim().toLowerCase();
    if (q) rows = rows.filter(function (t) {
      return (t.symbol || "").toLowerCase().indexOf(q) >= 0 || (t.name || "").toLowerCase().indexOf(q) >= 0;
    });
    var key = state.mkSort || "gainers";
    rows = rows.slice();
    rows.sort(function (a, b) {
      function val(t) {
        if (key === "gainers") { var c = chgOf(t, ["chg_h1", "chg_h24", "chg_m5"]); return c == null ? -Infinity : c; }
        if (key === "vol") return Number(t.vol_h24 != null ? t.vol_h24 : t.vol_usd) || 0;
        if (key === "liq") return Number(t.liq_usd) || 0;
        if (key === "mc") return Number(t.mc_usd) || 0;
        if (key === "new") return Number(t.created_ms) || 0;
        return 0;
      }
      return val(b) - val(a);
    });
    return rows;
  }
  function renderMarkets() {
    var box = $("mkTable");
    if (!box) return;
    document.querySelectorAll("[data-mkcat]").forEach(function (b) { b.classList.toggle("on", b.dataset.mkcat === state.mkCat); });
    document.querySelectorAll("[data-mkdex]").forEach(function (b) { b.classList.toggle("on", b.dataset.mkdex === (state.mkDex || "all")); });
    var sel = $("mkSort"); if (sel && sel.value !== state.mkSort) sel.value = state.mkSort;
    var q = $("mkQ"); if (q && q !== document.activeElement && q.value !== (state.mkQ || "")) q.value = state.mkQ || "";
    var rows = mkPool();
    if (!rows.length) { box.innerHTML = '<p class="empty">No markets in this filter yet.</p>'; return; }
    box.innerHTML = rows.map(function (t, i) {
      var chg = chgOf(t, ["chg_h1", "chg_h24", "chg_m5"]);
      var initials = String(t.symbol || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
      var img = '<span class="dc-logo">' + (t.image ? '<img src="' + esc(t.image) + '" alt="" loading="lazy" onerror="this.remove()">' : "") + '<span class="dc-ph">' + esc(initials) + "</span></span>";
      return '<div class="mk-row" data-open="' + esc(t.mint) + '">' +
        '<span class="mk-rank">' + (i + 1) + "</span>" + img +
        '<div class="mk-main"><div class="mk-line1"><b>' + esc(t.symbol || "—") + "</b>" + dexBadge(t) + rugBadge(t) +
        '<div class="mk-px"><b>' + esc(fmtPrice(t.price_usd)) + "</b>" + chgHtml(chg) + "</div></div>" +
        '<div class="mk-line2"><span class="mk-name">' + esc(t.name || "") + "</span>" +
        "<span>Liq " + esc(fmtCompact(t.liq_usd)) + "</span><span>Vol " + esc(fmtCompact(t.vol_h24 != null ? t.vol_h24 : t.vol_usd)) + "</span>" +
        (sparkSvg(t.spark) || '<span class="dc-spark"></span>') + "</div></div>" +
        '<button type="button" class="mk-trade" data-open="' + esc(t.mint) + '">Trade</button></div>';
    }).join("");
  }
  function loadMarkets() {
    return api("/api/markets").then(function (d) {
      state.markets = d;
      if (d.sol_usd) state.solUsd = d.sol_usd;
      if (state.dcView === "markets") renderMarkets();
    }).catch(function () { if (state.dcView === "markets") renderMarkets(); });
  }

  function loadDiscover() {
    return api("/api/discover").then(function (d) {
      state.discover = d;
      if (d.now_ms) state.offset = Date.now() - d.now_ms;
      (d.trending || []).concat(d.gainers || []).forEach(cacheToken);
      renderDiscover();
    }).catch(function () { if (!state.discover) renderDiscover(); });
  }
  function loadToken(mint) {
    if (!mint || String(mint).indexOf("PREVIEW") === 0) return Promise.resolve();
    return api("/api/token/" + encodeURIComponent(mint)).then(function (d) {
      if (state.mint !== mint && state.route === "trade") return;
      if (d.sol_usd) state.solUsd = d.sol_usd;
      if (d.now_ms) state.offset = Date.now() - d.now_ms;
      cacheToken(d.token);
      if (state.route === "trade" && state.mint === mint) renderTrade(d.token, d.position);
      renderBalance();
    }).catch(function (e) {
      if (state.route === "trade" && state.mint === mint && !state.cache[mint]) toast(e.message, "bad");
    });
  }
  function loadPortfolio() {
    return api("/api/portfolio").then(function (d) {
      if (d.sol_usd) state.solUsd = d.sol_usd;
      if (state.me) state.me.balance_sol = d.balance_sol;
      renderBalance();
      renderPortfolio(d);
      if (state.route === "trade") renderTape();
    }).catch(function (e) {
      if (state.route === "portfolio") toast(e.message, "bad");
    });
  }
  function loadAgent() {
    if (window.DDAgent) return window.DDAgent.load();
    return api("/api/agent").then(function (d) {
      fillAgent(d.agent, false);
      renderLog(d.log);
      renderAgOpen(d.open);
      renderCandidates();
    }).catch(function (e) {
      if (state.route === "agent" && state.apiOk) toast(e.message, "bad");
      renderCandidates();
    });
  }
  function loadNotes() {
    if (window.DDChat) return window.DDChat.load();
    return api("/api/notes").then(function (d) {
      state.notes = d.notes || [];
      renderNotes();
      renderBadge();
    }).catch(function () {
      if (!state.notes.length) renderNotes();
      renderBadge();
    });
  }

  function openSearch() {
    openSheet('<h3 id="sheetTitle">Search</h3><label class="field">Symbol, name, or mint<input id="q" type="search" placeholder="Search token or CA" autocomplete="off" enterkeyhint="search"></label><div id="qres" class="qres"></div>');
    var q = $("q");
    q.focus();
    var timer;
    q.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () { runSearch(q.value, $("qres")); }, 250);
    });
  }
  function runSearch(q, box) {
    if (!box) return;
    q = (q || "").trim();
    if (!q) { box.innerHTML = '<p class="muted">Type a symbol, a name, or a mint.</p>'; box.hidden = false; return; }
    if (state.offline) {
      var ql = q.toLowerCase();
      var hit = PREVIEW.filter(function (t) {
        return (t.symbol || "").toLowerCase().indexOf(ql) >= 0 || (t.name || "").toLowerCase().indexOf(ql) >= 0 || String(t.mint).toLowerCase().indexOf(ql) >= 0;
      });
      paintList(box, hit, "No preview match.");
      box.hidden = false;
      return;
    }
    box.hidden = false;
    box.innerHTML = '<p class="muted">Searching…</p>';
    api("/api/search?q=" + encodeURIComponent(q)).then(function (d) {
      if (!box.isConnected) return;
      paintList(box, d.results || [], "No matches.");
    }).catch(function (e) { if (box.isConnected) box.innerHTML = '<p class="empty">' + esc(e.message) + "</p>"; });
  }
  var PROTOCOLS = [["pumpfun", "Pump.fun"], ["pumpswap", "PumpSwap"], ["raydium", "Raydium"], ["meteora", "Meteora"], ["orca", "Orca"], ["other", "Other"]];
  // The six known families, plus any other protocol the feed is actually reporting right now (or already saved).
  function protocolChips(c) {
    var out = PROTOCOLS.slice(), have = {};
    out.forEach(function (p) { have[p[0]] = 1; });
    var lists = (state.pulse && state.pulse.lists) || {};
    var extra = (c.protocols || []).slice();
    Object.keys(lists).forEach(function (k) {
      (lists[k] || []).forEach(function (t) { if (t && t.dex) extra.push(dexNorm(t.dex)); });
    });
    extra.forEach(function (id) {
      if (!id || have[id]) return;
      have[id] = 1;
      out.splice(out.length - 1, 0, [id, dexLabel(id) || id]);   // keep "Other" last
    });
    return out;
  }
  var COL_NAMES = { "new": "New Pairs", stretch: "Final Stretch", migrated: "Migrated", smart: "Smart buys" };
  function openFilter(list) {
    list = list || "new";
    var f = settings().filters || {}, c = colFilter(list);
    openSheet(
      '<h3 id="sheetTitle">Filters</h3>' +
      '<h4 class="hint" style="margin:6px 0">' + esc(COL_NAMES[list] || list) + ' only</h4>' +
      '<div class="fields"><label class="field">Min volume ($)<input id="cVol" type="number" min="0" step="10" value="' + Number(c.min_vol || 0) + '"></label>' +
      '<label class="field">Min total fees (SOL, est.)<input id="cFees" type="number" min="0" step="0.1" value="' + Number(c.min_fees || 0) + '"></label>' +
      '<label class="field">Min MC ($)<input id="cMin" type="number" min="0" step="100" value="' + Number(c.min_mc || 0) + '"></label>' +
      '<label class="field">Max MC ($)<input id="cMax" type="number" min="0" step="100" value="' + Number(c.max_mc || 0) + '"></label></div>' +
      '<p class="hint">Fees are estimated as 1% of volume (not in the live feed). Applies to this column only.</p>' +
      '<h4 class="hint" style="margin:10px 0 6px">Protocols <small>(none selected = all)</small></h4>' +
      '<div class="chips" id="fProto">' + protocolChips(c).map(function (p) {
        return '<button type="button" data-proto="' + p[0] + '" class="' + ((c.protocols || []).indexOf(p[0]) >= 0 ? "on" : "") + '">' + p[1] + "</button>";
      }).join("") + "</div>" +
      '<h4 class="hint" style="margin:10px 0 6px">All columns</h4>' +
      '<div class="fields"><label class="field">Min MC<input id="fMin" type="number" min="0" step="100" value="' + Number(f.min_mc || 0) + '"></label>' +
      '<label class="field">Max MC<input id="fMax" type="number" min="0" step="100" value="' + Number(f.max_mc || 0) + '"></label>' +
      '<label class="field">Min holders<input id="fHold" type="number" min="0" step="1" value="' + Number(f.min_holders || 0) + '"></label>' +
      '<label class="field">Max age (min)<input id="fAge" type="number" min="0" step="1" value="' + Number(f.max_age_min || 0) + '"></label></div>' +
      '<label class="checkline"><input type="checkbox" id="fSoc"' + (f.socials ? " checked" : "") + "> Has socials</label>" +
      '<p class="hint">Zero means no limit. Saved on this paper account.</p>' +
      '<div class="rowgap"><button type="button" class="btn" id="fClear">Clear</button><button type="button" class="btn solid" id="fSave">Save</button></div>'
    );
    document.querySelectorAll("#fProto button").forEach(function (b) {
      b.onclick = function () { b.classList.toggle("on"); };
    });
    $("fClear").onclick = function () {
      closeSheet();
      var cl = {}; cl[list] = { min_vol: 0, min_mc: 0, max_mc: 0, min_fees: 0, protocols: [] };
      patchSettings({ filters: { min_mc: 0, max_mc: 0, min_holders: 0, max_age_min: 0, socials: false }, col_filters: cl });
      renderPulse();
    };
    $("fSave").onclick = function () {
      var cf = {}; cf[list] = {
        min_vol: Number($("cVol").value) || 0, min_fees: Number($("cFees").value) || 0,
        min_mc: Number($("cMin").value) || 0, max_mc: Number($("cMax").value) || 0,
        protocols: Array.prototype.map.call(document.querySelectorAll("#fProto button.on"), function (b) { return b.dataset.proto; })
      };
      var patch = {
        col_filters: cf,
        filters: {
          min_mc: Number($("fMin").value) || 0,
          max_mc: Number($("fMax").value) || 0,
          min_holders: Number($("fHold").value) || 0,
          max_age_min: Number($("fAge").value) || 0,
          socials: $("fSoc").checked
        }
      };
      closeSheet();
      patchSettings(patch);
      renderPulse();
    };
  }
  function openPresetEdit(name) {
    var p = (settings().presets && settings().presets[name]) || { amount: 0.5, slippage: 15 };
    openSheet(
      '<h3 id="sheetTitle">Edit ' + esc(name) + "</h3>" +
      '<p class="hint">A preset is an amount plus a slippage limit. Hold P1, P2 or P3 to open this.</p>' +
      '<label class="field">Amount (SOL)<input id="peAmt" type="number" min="0.001" step="0.1" value="' + Number(p.amount) + '"></label>' +
      '<label class="field">Slippage %<input id="peSlip" type="number" min="0.1" max="100" step="0.5" value="' + Number(p.slippage) + '"></label>' +
      '<button type="button" class="btn solid block" id="peSave">Save ' + esc(name) + "</button>"
    );
    $("peSave").onclick = function () {
      var amount = Math.max(0.001, parseFloat($("peAmt").value) || p.amount);
      var slippage = Math.max(0.1, Math.min(100, parseFloat($("peSlip").value) || p.slippage));
      var patch = { presets: {} };
      patch.presets[name] = { amount: amount, slippage: slippage };
      if (settings().preset === name) {
        patch.quick_amount = amount;
        $("quickAmt").value = fmtAmt(amount);
        if ($("buyAmt")) $("buyAmt").value = fmtAmt(amount);
        if ($("buySlip")) $("buySlip").value = slippage;
      }
      closeSheet();
      patchSettings(patch);
      renderQuickLabels();
    };
  }
  function go(name) {
    if (name === "trade") {
      if (state.lastMint) location.hash = "trade/" + state.lastMint;
      else { location.hash = "trade"; openSearch(); }
      return;
    }
    location.hash = name;
  }

  function bind() {
    initTelegram();
    $("searchBtn").addEventListener("click", openSearch);
    $("tradeSearch").addEventListener("click", openSearch);
    document.querySelectorAll(".filter-btn").forEach(function (b) { b.addEventListener("click", function () { openFilter(colOf(b)); }); });
    $("backdrop").addEventListener("click", closeSheet);
    $("balPill").addEventListener("click", openWallet);
    $("refillBtn").addEventListener("click", function () {
      if (state.offline) { toast("Start the desk to add paper SOL.", "bad"); return; }
      api("/api/refill", { method: "POST", body: JSON.stringify({ amount: 1 }) }).then(function (r) {
        if (state.me) state.me.balance_sol = r.balance_sol;
        renderBalance();
        toast(r.added > 0 ? "Added +1 paper SOL. Balance " + fmtSol(r.balance_sol) + " SOL."
                          : "Paper balance is at the " + (r.cap || 100) + " SOL cap.");
        haptic("ok");
      }).catch(function (e) { toast(e.message, "bad"); });
    });
    $("presetEdit").addEventListener("click", function () { openPresetEdit(settings().preset || "P1"); });
    $("quickAmt").addEventListener("change", function () {
      state.amtTouched = true;
      var n = parseFloat($("quickAmt").value);
      if (n > 0) patchSettings({ quick_amount: n });
      renderQuickLabels();
    });
    document.querySelectorAll("[data-preset]").forEach(function (btn) {
      var timer = 0;
      var held = false;
      btn.addEventListener("pointerdown", function () {
        held = false;
        timer = setTimeout(function () { held = true; openPresetEdit(btn.dataset.preset); }, 550);
      });
      ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) {
        btn.addEventListener(ev, function () { clearTimeout(timer); });
      });
      btn.addEventListener("contextmenu", function (e) { e.preventDefault(); openPresetEdit(btn.dataset.preset); });
      btn.addEventListener("click", function () {
        if (held) { held = false; return; }
        var name = btn.dataset.preset;
        var p = (settings().presets && settings().presets[name]) || { amount: 0.5, slippage: 15 };
        $("quickAmt").value = fmtAmt(p.amount);
        if ($("buyAmt")) $("buyAmt").value = fmtAmt(p.amount);
        if ($("buySlip")) $("buySlip").value = p.slippage;
        patchSettings({ preset: name, quick_amount: p.amount });
        renderQuickLabels();
      });
    });
    document.querySelectorAll("[data-list]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.list = b.dataset.list;
        renderPulse();
      });
    });
    document.querySelectorAll("[data-disc]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.discFilter = b.dataset.disc;
        saveDiscPrefs();
        renderDiscover();
      });
    });
    document.querySelectorAll("[data-tf]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.discTf = b.dataset.tf;
        saveDiscPrefs();
        renderDiscover();
      });
    });
    if ($("dcSort")) $("dcSort").addEventListener("change", function () {
      state.discSort = $("dcSort").value;
      saveDiscPrefs();
      renderDiscover();
    });
    if ($("dcDir")) $("dcDir").addEventListener("click", function () {
      state.discDir = state.discDir === "asc" ? "desc" : "asc";
      saveDiscPrefs();
      renderDiscover();
    });
    if ($("dcQ")) {
      var dcTimer;
      $("dcQ").addEventListener("input", function () {
        state.discQ = $("dcQ").value;
        saveDiscPrefs();
        clearTimeout(dcTimer);
        dcTimer = setTimeout(renderDiscover, 80);
      });
    }
    document.querySelectorAll("[data-dex]").forEach(function (b) {
      b.addEventListener("click", function () { state.discDex = b.dataset.dex; saveDiscPrefs(); renderDiscover(); });
    });
    document.querySelectorAll("[data-dcview]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.dcView = b.dataset.dcview;
        saveDiscPrefs();
        if (state.dcView === "markets") loadMarkets();
        renderDiscover();
      });
    });
    document.querySelectorAll("[data-mkcat]").forEach(function (b) {
      b.addEventListener("click", function () { state.mkCat = b.dataset.mkcat; saveMkPrefs(); renderMarkets(); });
    });
    document.querySelectorAll("[data-mkdex]").forEach(function (b) {
      b.addEventListener("click", function () { state.mkDex = b.dataset.mkdex; saveMkPrefs(); renderMarkets(); });
    });
    if ($("mkSort")) $("mkSort").addEventListener("change", function () {
      state.mkSort = $("mkSort").value; saveMkPrefs(); renderMarkets();
    });
    if ($("mkQ")) {
      var mkTimer;
      $("mkQ").addEventListener("input", function () {
        state.mkQ = $("mkQ").value; saveMkPrefs();
        clearTimeout(mkTimer); mkTimer = setTimeout(renderMarkets, 80);
      });
    }
    document.querySelectorAll("[data-pftab]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.pfTab = b.dataset.pftab;
        renderPortfolio(state.portfolio);
      });
    });
    document.querySelectorAll("[data-strat]").forEach(function (b) {
      b.addEventListener("click", function () { applyStrat(b.dataset.strat); });
    });
    document.querySelectorAll("[data-source]").forEach(function (b) {
      b.addEventListener("click", function () {
        $("agTab").value = b.dataset.source;
        renderAgentStatus();
        renderCandidates();
      });
    });
    $("sideBuy").addEventListener("click", function () { state.tradeSide = "buy"; syncTradeSide(); });
    $("sideSell").addEventListener("click", function () { state.tradeSide = "sell"; syncTradeSide(); });
    $("tabTrades").addEventListener("click", function () { state.tradeTab = "trades"; syncTradeTab(); });
    $("tabPos").addEventListener("click", function () { state.tradeTab = "pos"; syncTradeTab(); renderPosition(state.position); });
    if ($("agStart")) $("agStart").addEventListener("click", function () {
      $("agEnabled").checked = true;
      var agent = readAgent();
      agent.enabled = true;
      patchSettings({ agent: agent }).then(function () { toast("Paper agent running."); loadAgent(); });
    });
    if ($("agStop")) $("agStop").addEventListener("click", function () {
      $("agEnabled").checked = false;
      var agent = readAgent();
      agent.enabled = false;
      patchSettings({ agent: agent }).then(function () { toast("Paper agent stopped."); loadAgent(); });
    });
    var searchTimer;
    $("searchBox").addEventListener("input", function () {
      clearTimeout(searchTimer);
      var v = $("searchBox").value;
      searchTimer = setTimeout(function () { runSearch(v, $("searchDrop")); }, 250);
    });
    $("searchForm").addEventListener("submit", function (e) {
      e.preventDefault();
      runSearch($("searchBox").value, $("searchDrop"));
    });
    document.addEventListener("click", function (e) {
      var hs = e.target.closest("[data-heatsort]");
      if (hs) {
        heatSort = hs.dataset.heatsort;
        document.querySelectorAll("[data-heatsort]").forEach(function (b) { b.classList.toggle("on", b === hs); });
        renderPulse(); return;
      }
      if ($("searchDrop") && !e.target.closest(".searchbar")) $("searchDrop").hidden = true;
      var buy = e.target.closest("[data-buy]");
      if (buy) {
        e.preventDefault();
        e.stopPropagation();
        doBuy(buy.dataset.buy, quickAmount(), activeSlip(), buy);
        return;
      }
      var sell = e.target.closest("[data-sell]");
      if (sell) {
        e.preventDefault();
        e.stopPropagation();
        doSell(sell.dataset.sell, Number(sell.dataset.pct || 100), activeSlip());
        return;
      }
      var wo = e.target.closest("[data-writeoff]");
      if (wo) {
        e.preventDefault();
        e.stopPropagation();
        doWriteoff(wo.dataset.writeoff);
        return;
      }
      var del = e.target.closest("[data-delnote]");
      if (del) {
        var id = Number(del.dataset.delnote);
        api("/api/notes/" + id, { method: "DELETE" }).then(function () {
          state.notes = state.notes.filter(function (n) { return n.id !== id; });
          renderNotes();
          renderBadge();
        }).catch(function (err) { toast(err.message, "bad"); });
        return;
      }
      var chip = e.target.closest("[data-chip]");
      if (chip && $("buyAmt")) { $("buyAmt").value = chip.dataset.chip; return; }
      var sp = e.target.closest("[data-spct]");
      if (sp) {
        state.sellPct = Number(sp.dataset.spct);
        document.querySelectorAll("[data-spct]").forEach(function (b) { b.classList.toggle("on", b === sp); });
        syncTradeSide();
        if (state.mint && e.target.closest("#sellChips")) {
          doSell(state.mint, state.sellPct, Number($("buySlip").value) || activeSlip());
        }
        return;
      }
      var rb = e.target.closest("[data-rug]");
      if (rb) { e.stopPropagation(); e.preventDefault(); showRugPop(rb.dataset.rug); return; }
      var jump = e.target.closest("[data-jump]");
      if (jump) { location.hash = jump.dataset.jump; return; }
      var nav = e.target.closest("[data-go]");
      if (nav && !e.target.closest(".sheet")) { go(nav.dataset.go); return; }
      if (e.target.closest("a")) return;
      var row = e.target.closest("[data-open]");
      if (row && !e.target.closest("[data-buy], [data-sell], button.btn")) {
        closeSheet();
        if ($("searchDrop")) $("searchDrop").hidden = true;
        location.hash = "trade/" + row.dataset.open;
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeSheet();
      if (e.key === "Enter" && e.target.classList && e.target.classList.contains("trow")) {
        location.hash = "trade/" + e.target.dataset.open;
      }
    });
    $("buyForm").addEventListener("submit", function (e) {
      e.preventDefault();
      if (!state.mint) { toast("Pick a token first.", "bad"); return; }
      if (state.tradeSide === "sell") doSell(state.mint, state.sellPct, Number($("buySlip").value) || activeSlip());
      else doBuy(state.mint, Number($("buyAmt").value), Number($("buySlip").value) || activeSlip(), $("buyBtn"));
    });
    $("copyMint").addEventListener("click", function () {
      var m = $("tMint").textContent || "";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(m).then(function () { toast("Mint copied"); }).catch(function () { toast(m); });
      } else toast(m);
    });
    if ($("agentForm")) $("agentForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var agent = readAgent();
      state.agentFilled = true;
      patchSettings({ agent: agent }).then(function () {
        toast(agent.enabled ? "Agent rules saved. Paper buys only." : "Agent rules saved. Agent is off.");
        loadAgent();
      });
    });
    if ($("noteForm")) $("noteForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var text = $("noteText").value.trim();
      if (!text) return;
      state.lastHint = hintFor(text);
      if (state.offline) {
        state.notes.unshift({ id: Date.now(), text: text, ts: Math.floor(Date.now() / 1000) });
        $("noteText").value = "";
        renderNotes();
        toast("Saved on this phone only until the desk is running.");
        return;
      }
      api("/api/notes", { method: "POST", body: JSON.stringify({ text: text }) }).then(function (n) {
        state.notes.unshift(n);
        $("noteText").value = "";
        if (state.route === "chat") markChatSeen();
        renderNotes();
        renderBadge();
      }).catch(function (err) { toast(err.message, "bad"); });
    });
    if ($("noteText")) $("noteText").addEventListener("focus", function () {
      setTimeout(function () { $("noteText").scrollIntoView({ block: "nearest" }); }, 250);
    });
    $("resetBtn").addEventListener("click", function () {
      openSheet('<h3 id="sheetTitle">Reset paper account?</h3><p class="muted">This clears positions and history and sets the balance back to 10 SOL. Nothing on a chain is touched.</p><div class="rowgap"><button type="button" class="btn" id="noReset">Cancel</button><button type="button" class="btn danger" id="yesReset">Reset</button></div>');
      $("noReset").onclick = closeSheet;
      $("yesReset").onclick = function () {
        closeSheet();
        api("/api/reset", { method: "POST" }).then(function (r) {
          if (state.me) state.me.balance_sol = r.balance_sol;
          renderBalance();
          toast("Paper account reset to " + fmtSol(r.balance_sol) + " SOL.");
          loadPortfolio();
        }).catch(function (err) { toast(err.message, "bad"); });
      };
    });
    window.addEventListener("hashchange", applyRoute);
    window.addEventListener("resize", applyInsets);
  }

  // Speed readout (top bar): smoothed desk response time from api() and page fps, sampled 1 s every 5 s
  var speed = { ms: null, fps: null };
  function sampleFps() {
    if (document.hidden) return;
    var n = 0, t0 = performance.now();
    (function f(t) { n++; if (t - t0 < 1000) requestAnimationFrame(f); else { speed.fps = Math.round(n * 1000 / (t - t0)); paintSpeed(); } })(t0);
  }
  function paintSpeed() {
    var el = $("speed"); if (!el) return;
    var ms = speed.ms == null ? null : Math.round(speed.ms);
    el.textContent = (ms == null ? "—" : ms) + " ms · " + (speed.fps == null ? "—" : speed.fps) + " fps";
    el.className = "speed " + (ms == null ? "" : ms < 300 ? "ok" : ms < 1000 ? "slow" : "bad");
  }

  function tick() {
    document.querySelectorAll("[data-created]").forEach(function (el) {
      if (el.dataset.created) el.textContent = fmtAge(el.dataset.created);
    });
  }

  function boot() {
    if (localStorage.getItem("ddp_chat_seen") == null) localStorage.setItem("ddp_chat_seen", String(Date.now()));
    loadDiscPrefs();
    loadMkPrefs();
    initTelegram();
    setTimeout(initTelegram, 400);
    setTimeout(initTelegram, 1200);
    bind();
    renderBalance();
    renderPulse();
    renderDiscover();
    renderPortfolio(null);
    renderNotes();
    renderAgentStatus();
    applyRoute();
    loadMe();
    loadPulse();
    loadNotes();
    setInterval(tick, 1000);
    setInterval(sampleFps, 5000); setTimeout(sampleFps, 1500);
    setInterval(function () {
      if (document.hidden) return;   // phone screen off / app in background: stop polling (saves battery and API calls)
      if (state.route === "pulse") loadPulse();   // ~800 KB, the desk's heaviest answer: only while its page is open
      if (state.route === "trade" && state.mint) loadToken(state.mint);
      if (state.route === "discover") { loadDiscover(); if (state.dcView === "markets") loadMarkets(); }
      if (state.route === "portfolio") loadPortfolio();
      if (state.route === "agent") loadAgent();
      loadNotes();
      loadMe();
    }, 5000);
  }

  document.addEventListener("visibilitychange", function () {   // catch up at once when the app comes back
    if (!document.hidden && state.me !== undefined) { try { if (state.route === "pulse") loadPulse(); loadMe(); } catch (e) { /* not booted yet */ } }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.DD = { api: api, toast: toast, openSheet: openSheet, closeSheet: closeSheet, go: go, esc: esc, state: state, patchSettings: patchSettings, renderPulse: renderPulse, symbolFor: function () { return state.token && state.token.symbol; } };
})();
