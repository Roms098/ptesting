/* DualDesk — 🧪 Lab tab: the paper trader lab (quality / momentum / scalper, champion + challenger) running inside the
   desk. Read-only: GET /api/lab. PAPER only; it never trades and never touches the agent's settings. */
(function () {
  "use strict";
  var data = null, err = null, timer = null, sub = {};
  var REFRESH_MS = 8000;
  function DD() { return window.DD || {}; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function sol(v, plus) {
    if (v == null || isNaN(v)) return "—";
    var a = Math.abs(v), sign = (v > 0 && plus ? "+" : v < 0 ? "−" : "");
    // compact for big values so the stat cards never overflow on a phone
    var num = a >= 1e9 ? (a / 1e9).toFixed(2) + "B" : a >= 1e6 ? (a / 1e6).toFixed(2) + "M"
      : a >= 1e4 ? (a / 1e3).toFixed(1) + "K" : a.toFixed(3);
    return sign + num + " SOL";
  }
  function pct(v, plus) {
    if (v == null || isNaN(v)) return "—";
    return (v > 0 && plus ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + "%";
  }
  function cls(v) { return v == null ? "" : v > 0 ? "up" : v < 0 ? "down" : ""; }
  function usd(v) {
    if (v == null || isNaN(v)) return "—";
    var a = Math.abs(v);
    if (a >= 1e6) return "$" + (a / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return "$" + (a / 1e3).toFixed(1) + "K";
    return "$" + a.toFixed(0);
  }
  function ago(ts) {
    if (!ts) return "—";
    var s = Math.max(0, Date.now() / 1000 - ts);
    if (s < 90) return Math.round(s) + "s ago";
    if (s < 5400) return Math.round(s / 60) + "m ago";
    if (s < 172800) return Math.round(s / 3600) + "h ago";
    return Math.round(s / 86400) + "d ago";
  }
  function dur(s) {
    if (s == null) return "—";
    if (s < 90) return Math.round(s) + "s";
    if (s < 5400) return Math.round(s / 60) + "m";
    return (s / 3600).toFixed(1) + "h";
  }
  var ICON = { quality: "🧪", momentum: "📈", scalper: "⚡", copy: "🪞", heaters: "🔥", early: "💎" };
  var REASON = { tp: "take profit", sl: "stop loss", time: "max hold", trail: "trailing stop", "copy-sell": "copy sell", stale: "no price (stale)", rug: "rug", drop: "dropped", retired: "variant retired" };
  function reason(r) { return REASON[r] || String(r || "—").replace(/_/g, " "); }

  function pfStr(v) {
    if (v == null || isNaN(v)) return "—";
    return v >= 999 ? "∞" : Number(v).toFixed(2);
  }
  function pfCls(v) {
    if (v == null || isNaN(v)) return "";
    return v >= 1.2 ? "up" : v < 1.0 ? "down" : "";
  }
  function coin(mint, sym) {
    return '<button type="button" class="lab-coin" data-open="' + esc(mint) + '" title="Open token">' + esc(sym || (mint || "").slice(0, 5)) + "</button>";
  }

  function traderCard(t) {
    var st = t.stats || {}, all = t.stats_all_variants || {};
    var view = sub[t.trader] || "open";
    var ico = ICON[t.trader] || "🧪";
    var isSync = data && data.autosync_trader === t.trader;
    var staleWarn = (st.trades > 0 && st.stale_rate != null && st.stale_rate >= 30)
      ? '<span class="lab-warn" title="High share of exits closed with no live price (stale feed drop)">⚠ ' + Math.round(st.stale_rate) + '% stale exits</span>'
      : "";
    var h = '<section class="lab-card"><header class="lab-head"><div class="lab-head-left"><h2>' + ico + " " + esc(t.label) + "</h2>" + staleWarn + "</div>" +
      '<div class="lab-head-right"><span class="lab-champ">champion <b>#' + esc(t.champion_pid == null ? "—" : t.champion_pid) + "</b>" +
      (t.challenger_pid ? ' · challenger #' + esc(t.challenger_pid) : " · no challenger") + "</span>" +
      '<div class="lab-acts"><button type="button" class="lab-apply" data-labapply="' + esc(t.trader) + '">Copy to Agent</button>' +
      '<button type="button" class="lab-sync' + (isSync ? " on" : "") + '" data-labsync="' + esc(t.trader) + '" aria-pressed="' + (isSync ? "true" : "false") + '" title="Auto-apply newly promoted champions to Paper Agent">' + (isSync ? "Auto-sync: ON" : "Auto-sync") + "</button></div></div></header>";
    h += '<div class="lab-stats">' +
      '<div><span>Win rate</span><b>' + (st.win_rate == null ? "—" : st.win_rate.toFixed(0) + "%") + "</b></div>" +
      '<div><span>Profit factor</span><b class="' + pfCls(st.profit_factor) + '">' + pfStr(st.profit_factor) + "</b></div>" +
      '<div><span>PnL</span><b class="' + cls(st.pnl_sol) + '">' + sol(st.pnl_sol, true) + "</b></div>" +
      '<div><span>Trades</span><b>' + (st.trades || 0) + "</b></div>" +
      '<div><span>Balance</span><b>' + sol(t.champion_balance) + "</b></div></div>";
    h += '<p class="lab-note muted">Champion stats since it was promoted. All variants of this trader: ' + (all.trades || 0) +
      " trades · " + (all.win_rate == null ? "—" : all.win_rate.toFixed(0) + "%") + ' win · <span class="' + cls(all.pnl_sol) + '">' + sol(all.pnl_sol, true) + "</span></p>";
    var rs = t.exit_reasons || {}, rk = Object.keys(rs).sort(function (a, b) { return rs[b] - rs[a]; });
    if (rk.length) h += '<p class="lab-note muted">Champion exits: ' + rk.map(function (k) { return esc(reason(k)) + " " + rs[k]; }).join(" · ") + "</p>";
    h += '<div class="lab-sub">' +
      '<button type="button" data-labsub="' + esc(t.trader) + ':open" class="' + (view === "open" ? "on" : "") + '">Open (' + (t.open || []).length + ")</button>" +
      '<button type="button" data-labsub="' + esc(t.trader) + ':closed" class="' + (view === "closed" ? "on" : "") + '">Recent closed</button></div>';
    if (view === "open") {
      if (!(t.open || []).length) h += '<p class="muted lab-empty">No open paper trades.</p>';
      else {
        h += '<table class="lab-tbl"><thead><tr><th>Coin</th><th>Variant</th><th>Entry MC</th><th>Move</th><th>Held</th></tr></thead><tbody>';
        t.open.forEach(function (o) {
          h += "<tr><td>" + coin(o.mint, o.symbol) + "</td><td>" + esc(o.role) + " #" + esc(o.pid) + "</td><td>" + usd(o.entry_mc) + "</td>" +
            '<td class="' + cls(o.move_pct) + '">' + (o.suspect ? "⚠ " : "") + pct(o.move_pct, true) + "</td><td>" + dur(o.age_s) + "</td></tr>";
        });
        h += "</tbody></table>";
      }
    } else {
      if (!(t.recent || []).length) h += '<p class="muted lab-empty">No closed trades yet.</p>';
      else {
        h += '<table class="lab-tbl"><thead><tr><th>Coin</th><th>Variant</th><th>PnL</th><th>Exit</th><th>When</th></tr></thead><tbody>';
        t.recent.forEach(function (c) {
          h += "<tr><td>" + coin(c.mint, c.symbol) + '</td><td>' + esc(c.role) + " #" + esc(c.pid) + '</td><td class="' + cls(c.pnl) + '">' +
            sol(c.pnl, true) + '<small> ' + pct(c.pnl_pct, true) + "</small></td><td>" + esc(reason(c.reason)) + "</td><td>" + ago(c.exit_ts) + "</td></tr>";
        });
        h += "</tbody></table>";
      }
    }
    return h + "</section>";
  }

  function render() {
    var root = document.getElementById("labRoot");
    if (!root) return;
    var h = '<div class="lab-top"><h1>🧪 Lab</h1><span class="lab-pill">paper only</span></div>' +
      '<p class="muted lab-intro">Quality, Alert momentum, Scalper, Copy Trade, Heaters &amp; Early traders with champion/challenger auto-tuning (promotes only &gt;40% WR, PF ≥ 1.2 &amp; ≤35% stale exits after 10 trades). ' +
      "1 SOL each · 0.1 SOL per entry · 1% fee + 3% slippage. Tap Copy to Agent or enable Auto-sync on one trader for your paper agent.</p>";
    if (!data && err) { root.innerHTML = h + '<p class="muted">Lab unavailable: ' + esc(err) + "</p>"; return; }
    if (!data) { root.innerHTML = h + '<p class="muted">Loading…</p>'; return; }
    if (data.enabled === false) { root.innerHTML = h + '<p class="muted">The lab is turned off on this desk (LAB_IN_DESK=0).</p>'; return; }
    var s = data.status || {};
    h += '<p class="muted lab-status">' + (s.last_tick ? "Updated " + ago(s.last_tick) : "Starting…") + " · " + (s.candidates || 0) + " coins scanned" +
      (s.error ? ' · <span class="down">error: ' + esc(s.error) + "</span>" : "") + "</p>";
    (data.traders || []).forEach(function (t) { h += traderCard(t); });
    root.innerHTML = h;
  }

  function load() {
    var api = DD().api;
    if (!api) return;
    api("/api/lab").then(function (d) { data = d; err = null; render(); }).catch(function (e) { err = e.message || "error"; render(); });
  }
  function onLab() { return location.hash.replace(/^#/, "") === "lab"; }
  function startTimer() {
    if (timer) return;
    timer = setInterval(function () { if (onLab() && !document.hidden) load(); }, REFRESH_MS);
  }
  window.addEventListener("hashchange", function () { if (onLab()) { render(); load(); startTimer(); } });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && onLab()) load(); });
  document.addEventListener("click", function (e) {
    var ab = e.target.closest && e.target.closest("[data-labapply]");
    if (ab) {
      var tr = ab.dataset.labapply;
      var api = DD().api;
      if (!api || !tr || ab.disabled) return;
      ab.disabled = true;
      ab.textContent = "Copying…";
      api("/api/lab/apply", { method: "POST", body: JSON.stringify({ trader: tr }) })
        .then(function (r) {
          ab.textContent = "Copied ✓";
          ab.classList.add("ok");
          if (DD().toast) DD().toast("Copied " + (r.label || tr) + " #" + r.pid + " to Paper Agent");
          setTimeout(function () { ab.disabled = false; ab.textContent = "Copy to Agent"; ab.classList.remove("ok"); }, 2500);
        })
        .catch(function (ex) {
          ab.disabled = false;
          ab.textContent = "Failed";
          if (DD().toast) DD().toast("Copy failed: " + (ex.message || "error"));
          setTimeout(function () { ab.textContent = "Copy to Agent"; }, 2500);
        });
      return;
    }
    var sb = e.target.closest && e.target.closest("[data-labsync]");
    if (sb) {
      var trs = sb.dataset.labsync;
      var api2 = DD().api;
      if (!api2 || !trs || sb.disabled) return;
      var next = (data && data.autosync_trader === trs) ? null : trs;
      sb.disabled = true;
      api2("/api/lab/autosync", { method: "POST", body: JSON.stringify({ trader: next }) })
        .then(function (r) {
          if (data) data.autosync_trader = r.trader || null;
          render();
          if (DD().toast) {
            DD().toast(r.trader ? ("Auto-sync ON: " + (r.label || r.trader) + " → Paper Agent") : "Lab Auto-sync turned OFF");
          }
        })
        .catch(function (ex) {
          sb.disabled = false;
          if (DD().toast) DD().toast("Auto-sync failed: " + (ex.message || "error"));
        });
      return;
    }
    var b = e.target.closest && e.target.closest("[data-labsub]");
    if (!b) return;
    var p = b.dataset.labsub.split(":");
    sub[p[0]] = p[1];
    render();
  });
  if (onLab()) { load(); startTimer(); }
})();
