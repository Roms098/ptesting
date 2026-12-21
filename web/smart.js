/* DualDesk — Smart wallets on Pulse. Public addresses only; never paste a private key or seed. */
(function () {
  "use strict";
  var st = null, filt = "all", win = "24h";
  var WIN = [["1m", 60], ["5m", 300], ["15m", 900], ["1h", 3600], ["6h", 21600], ["24h", 86400]];
  function DD() { return window.DD || {}; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(m, k) { if (DD().toast) DD().toast(m, k); }
  function short(a) { return a.slice(0, 4) + "…" + a.slice(-4); }

  function ago(ts) {
    if (!ts) return "";
    var s = Math.max(0, Math.floor(Date.now() / 1000 - Number(ts)));
    if (s < 60) return s + "s";
    if (s < 3600) return Math.floor(s / 60) + "m";
    if (s < 86400) return Math.floor(s / 3600) + "h";
    return Math.floor(s / 86400) + "d";
  }
  var TAGS = { Conviction: "📶", Swing: "〜", Scalper: "🪜", Sniper: "→" };
  function usd(v, plus) {
    if (v == null) return "—";
    var x = Math.abs(v);
    return (v < 0 ? "-" : plus ? "+" : "") + "$" + (x >= 1000 ? Math.round(x).toLocaleString("en-US") : x.toFixed(x >= 100 ? 0 : 2));
  }
  function cl(v) { return v == null ? "" : v > 0 ? "up" : v < 0 ? "dn" : ""; }
  function actLine(a) {
    var who = a.label || short(a.wallet), sym = a.symbol || short(a.mint), sell = a.side === "sell";
    var pnl = sell && a.pnl_pct != null ? '<em class="' + (a.pnl_pct >= 0 ? "up" : "dn") + '">' + (a.pnl_pct >= 0 ? "+" : "") + Math.round(a.pnl_pct) + "%</em>" : "";
    var amt = a.usd != null ? usd(a.usd) : (a.sol_amount != null ? Number(a.sol_amount).toFixed(2) + " SOL" : "");
    var mc = a.mc ? "MC $" + (a.mc >= 1e6 ? (a.mc / 1e6).toFixed(2) + "M" : Math.round(a.mc / 1e3) + "K") : "";
    return '<div class="sw-ev ' + (sell ? "sell" : "buy") + '"' + (a.mint ? ' data-open="' + esc(a.mint) + '" role="link" tabindex="0"' : "") + ">" +
      (a.image ? '<img src="' + esc(a.image) + '" alt="" onerror="this.style.visibility=\'hidden\'">' : '<span class="ph"></span>') +
      '<div class="ev-m"><b>' + esc(sym) + "</b><small>" + esc(who) + " · " + ago(a.ts) + "</small></div>" +
      '<span class="pill ' + (sell ? "sell" : "buy") + '">' + (sell ? "SELL" : "BUY") + "</span>" +
      '<div class="ev-r"><b>' + amt + "</b><small>" + pnl + " " + mc + "</small></div></div>";
  }
  function walletRow(w, i) {
    var f = w.info, flags = f && f.flags && f.flags.length ? f.flags.join(", ") : "";
    var score = f && f.score != null ? f.score : null;
    return '<div class="sw-w' + (f && f.weak ? " weak" : "") + '"><span class="sw-sc ' + (score == null ? "" : score >= 60 ? "g" : score >= 40 ? "y" : "r") + '" title="Quality score">' + (score == null ? "·" : score) + "</span>" +
      '<div class="sw-id"><b>' + esc(w.label || short(w.address)) + "</b><small>" + (w.label ? short(w.address) + " · " : "") + (f && f.tag ? (TAGS[f.tag] || "") + " " + esc(f.tag) : "") +
      (f && f.last_ts ? " · " + ago(f.last_ts) + " ago" : "") + "</small>" +
      (f && f.weak ? '<span class="sw-weak" title="' + esc(flags) + '">⚠ ' + esc(flags) + "</span>" : "") + "</div>" +
      '<div class="sw-st">' + (f ? '<b class="' + cl(f.pnl24_usd) + '">' + usd(f.pnl24_usd, true) + "</b><small>" + (f.win_rate == null ? "—" : f.win_rate + "%") + " win · 24H</small>" : "<small>no data yet</small>") + "</div>" +
      '<button type="button" class="sw-x" data-swdel="' + esc(w.address) + '" aria-label="Remove">✕</button></div>';
  }
  function toggle(k, label, on) {
    return '<label class="sw-tg"><input type="checkbox" data-swc="' + k + '"' + (on ? " checked" : "") + "> " + label + "</label>";
  }
  function activityHtml() {
    var secs = (WIN.filter(function (w) { return w[0] === win; })[0] || WIN[5])[1], cut = Date.now() / 1000 - secs;
    var inWin = (st.activity || []).filter(function (a) { return Number(a.ts) >= cut; });
    var rows = inWin.filter(function (a) { return filt === "all" || a.side === (filt === "sells" ? "sell" : "buy"); });
    var nb = inWin.filter(function (a) { return a.side !== "sell"; }).length;
    return '<details class="sw-act" open><summary>Wallet activity</summary>' +
      '<div class="sw-chips">' + ["all", "buys", "sells"].map(function (k) {
        return '<button type="button" data-swf="' + k + '" class="' + (filt === k ? "on" : "") + '">' +
          (k === "all" ? "All" : k === "buys" ? "Buys" : "Sells") + "</button>";
      }).join("") + "</div>" +
      '<div class="sw-chips">' + WIN.map(function (w) {
        return '<button type="button" data-swwin="' + w[0] + '" class="' + (win === w[0] ? "on" : "") + '">' + w[0] + "</button>";
      }).join("") + "</div>" +
      '<p class="sw-note">' + win + ": " + nb + " buys · " + (inWin.length - nb) + " sells</p>" +
      (rows.length ? rows.map(actLine).join("") : '<p class="sw-note">No wallet trades in the last ' + win + ".</p>") +
      "</details>";
  }
  function render() {
    var b = $("smartBody"), s = $("smartSum"); if (!b || !st) return;
    var ws = st.wallets || [], sig = st.signals || [], sm = st.summary || {}, c = st.cfg;
    var weakN = ws.filter(function (w) { return w.info && w.info.weak; }).length;
    if (s) s.innerHTML = ws.length + "/" + st.max + (sm.avg_win != null ? " · " + sm.avg_win + "% win" : "") +
      (sm.pnl24_usd != null ? ' · <b class="' + cl(sm.pnl24_usd) + '">' + usd(sm.pnl24_usd, true) + "</b>" : "") +
      (sig.length ? " · " + sig.length + " signal" + (sig.length > 1 ? "s" : "") : "") + (st.enabled ? "" : " · Helius key needed");
    b.innerHTML = (st.enabled ? "" : '<p class="sw-note">Helius key needed (HELIUS_API_KEY in .env). Tracking is off; you can still save wallets.</p>') +
      (st.backoff ? '<p class="sw-note">Helius rate limited, backing off.</p>' : "") +
      '<div class="sw-sum"><div><span>Avg win</span><b>' + (sm.avg_win == null ? "—" : sm.avg_win + "%") + "</b></div>" +
      '<div><span>PnL today</span><b class="' + cl(sm.pnl24_usd) + '">' + usd(sm.pnl24_usd, true) + "</b></div>" +
      '<div><span>Weak</span><b class="' + (weakN ? "dn" : "") + '">' + weakN + "</b></div></div>" +
      '<div class="sw-acts"><button type="button" class="sw-rep" data-swrep="1"' + (weakN ? "" : " disabled") + ">🔄 Replace weak with top earners" + (weakN ? " (" + weakN + ")" : "") + "</button>" +
      toggle("auto_rotate", "Auto-rotate daily", c.auto_rotate) + "</div>" +
      '<form id="swForm"><input id="swAddr" placeholder="Public wallet address" maxlength="44" autocomplete="off" spellcheck="false">' +
      '<input id="swLabel" placeholder="Label (optional)" maxlength="32" autocomplete="off"><button type="submit" class="add">Add</button></form>' +
      (ws.length ? ws.map(walletRow).join("") : '<p class="sw-note">No wallets yet. Signals need ' + c.min_wallets + "+ wallets buying the same token. Add from 🏆 Top in Agent.</p>") +
      (sig.length ? '<p class="sw-note">' + sig.map(function (x) { return "🧠 " + x.count + " " + esc(x.symbol || short(x.mint)); }).join(" · ") + "</p>" : "") +
      activityHtml() +
      '<div class="sw-cfg"><label>Min wallets<input type="number" min="1" max="20" step="1" data-swc="min_wallets" value="' + c.min_wallets + '"></label>' +
      '<label>Window (min)<input type="number" min="1" max="1440" step="1" data-swc="window_min" value="' + c.window_min + '"></label>' +
      '<label>Score bonus<input type="number" min="0" max="50" step="1" data-swc="bonus" value="' + c.bonus + '"></label></div>' +
      '<div class="sw-acts">' + toggle("quality_gate", "Only good wallets count (score ≥ 40)", c.quality_gate) + toggle("solo_top10", "Top-10 earner alone = signal", c.solo_top10) + "</div>";
  }
  function load() {
    if (!DD().api) return;
    DD().api("/api/smart").then(function (d) { st = d; render(); }).catch(function () {});
  }
  document.addEventListener("submit", function (e) {
    if (!e.target || e.target.id !== "swForm") return;
    e.preventDefault();
    var a = $("swAddr").value.trim(), l = $("swLabel").value.trim();
    if (!a) return;
    DD().api("/api/smart/wallets", { method: "POST", body: JSON.stringify({ address: a, label: l }) })
      .then(function (d) { st = d; render(); toast("Wallet added."); })
      .catch(function (err) { $("swAddr").value = ""; toast(err.message, "bad"); });
  });
  document.addEventListener("click", function (e) {
    var rp = e.target.closest && e.target.closest("[data-swrep]");
    if (rp) {
      DD().api("/api/smart/replace-weak", { method: "POST", body: "{}" }).then(function (d) {
        st = d.status; render(); toast(d.swapped ? "Swapped " + d.swapped + " weak wallet" + (d.swapped > 1 ? "s" : "") + " for top earners." : (d.weak ? "No good top earners to swap in yet." : "No weak wallets."));
      }).catch(function (err) { toast(err.message, "bad"); });
      return;
    }
    var f = e.target.closest && e.target.closest("[data-swf]");
    if (f) { filt = f.dataset.swf; render(); return; }
    var w = e.target.closest && e.target.closest("[data-swwin]");
    if (w) { win = w.dataset.swwin; render(); return; }
    var b = e.target.closest && e.target.closest("[data-swdel]"); if (!b) return;
    DD().api("/api/smart/wallets/" + encodeURIComponent(b.dataset.swdel), { method: "DELETE" })
      .then(function (d) { st = d; render(); }).catch(function (err) { toast(err.message, "bad"); });
  });
  document.addEventListener("change", function (e) {
    var k = e.target && e.target.dataset && e.target.dataset.swc; if (!k) return;
    var body = {}; body[k] = e.target.type === "checkbox" ? (e.target.checked ? 1 : 0) : e.target.value;
    DD().api("/api/smart/cfg", { method: "POST", body: JSON.stringify(body) })
      .then(function (d) { st = d; render(); }).catch(function (err) { toast(err.message, "bad"); });
  });
  window.DDSmart = { refresh: function () { if (st) render(); else load(); } };
  function boot() { load(); setInterval(function () { if (!document.hidden) load(); }, 12000); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
