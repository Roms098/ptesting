/* DualDesk — 🏆 Top traders (Agent → Top). Public wallet addresses only. PAPER desk. */
(function () {
  "use strict";
  var el = null, sub = "top", period = "24h", rows = [], total = 0, meta = null, me = null, openA = {}, det = {}, loading = false, timer = null;
  var PAGE = 25;
  var TAGS = { Conviction: "📶", Swing: "〜", Scalper: "🪜", Sniper: "→" };
  var PER = [["24h", "24H"], ["7d", "7D"], ["14d", "14D"], ["30d", "30D"], ["all", "All"]];
  function DD() { return window.DD || {}; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function usd(v, plus) {
    if (v == null) return "—";
    var a = Math.abs(v), s = a >= 1000 ? a.toLocaleString("en-US", { maximumFractionDigits: 0 }) : a.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (v < 0 ? "-" : plus ? "+" : "") + "$" + s;
  }
  function cls(v) { return v == null ? "" : v > 0 ? "up" : v < 0 ? "dn" : ""; }
  function dur(s) { if (s == null) return "—"; if (s < 90) return Math.round(s) + "s"; if (s < 5400) return Math.round(s / 60) + "m"; if (s < 172800) return (s / 3600).toFixed(1) + "h"; return Math.round(s / 86400) + "d"; }
  function ago(ts) { return ts ? dur(Date.now() / 1000 - ts) + " ago" : "—"; }
  function hue(a) { var h = 0; for (var i = 0; i < a.length; i++) h = (h * 31 + a.charCodeAt(i)) % 360; return h; }
  function avatar(a) { var h = hue(a); return '<span class="ld-av" style="background:linear-gradient(135deg,hsl(' + h + ',60%,45%),hsl(' + ((h + 60) % 360) + ',60%,30%))">' + esc(a.slice(0, 2)) + "</span>"; }
  function chg(c) {
    if (!c || c.dir === "same") return '<span class="ld-chg">=</span>';
    if (c.dir === "new") return '<span class="ld-chg new">new</span>';
    return '<span class="ld-chg ' + (c.dir === "up" ? "up" : "dn") + '">' + (c.dir === "up" ? "▲" : "▼") + c.n + "</span>";
  }
  function badge(r) { return r <= 3 ? '<span class="ld-rk m' + r + '">' + r + "</span>" : '<span class="ld-rk">' + r + "</span>"; }

  // GMGN-style copy: picked wallets live in the Agent's copy_wallets (paper). null = not loaded yet.
  var copyList = null;
  function loadCopy() {
    return DD().api("/api/agent").then(function (v) { copyList = ((v && v.cfg) || {}).copy_wallets || []; }).catch(function () { copyList = copyList || []; });
  }
  function copyBtn(a) {
    if (copyList === null) return "";
    var on = copyList.indexOf(a) >= 0;
    return '<button type="button" class="ld-add ld-copyw' + (on ? " on" : "") + '" data-ldcopyw="' + esc(a) + '">' + (on ? "✓ Copying this wallet · tap to stop" : "🪞 Copy this wallet (paper)") + "</button>";
  }
  function toggleCopy(a, row) {
    var on = copyList.indexOf(a) >= 0;
    var next = on ? copyList.filter(function (x) { return x !== a; }) : copyList.concat([a]);
    var track = on || (row && row.tracked) ? Promise.resolve() : DD().api("/api/leaders/add", { method: "POST", body: JSON.stringify({ address: a }) })
      .then(function () { if (row) row.tracked = true; });
    return track.then(function () {
      return DD().api("/api/agent/settings", { method: "POST", body: JSON.stringify({ copy_wallets: next }) });
    }).then(function (r) {
      copyList = ((r && r.cfg) || {}).copy_wallets || next;
      if (DD().toast) DD().toast(on ? "Stopped copying." : copyList.indexOf(a) >= 0 ? "Copying. Agent buys when Copy Trade is on." : "Copy list is full (10).", copyList.indexOf(a) >= 0 || on ? undefined : "bad");
      render();
    }).catch(function (er) { if (DD().toast) DD().toast(er.message, "bad"); });
  }
  function rowHtml(r) {
    var o = openA[r.address];
    var h = '<div class="ld-row' + (o ? " open" : "") + '" data-ldrow="' + esc(r.address) + '" role="button" tabindex="0">' +
      badge(r.rank) + chg(r.chg) + avatar(r.address) +
      '<div class="ld-who"><b>' + esc(r.short) + "</b><small>" + (r.tag ? (TAGS[r.tag] || "") + " " + esc(r.tag) : "") + (r.tracked ? " · 🧠" : "") + "</small></div>" +
      '<div class="ld-pnl"><b class="' + cls(r.pnl_usd) + '">' + usd(r.pnl_usd, true) + "</b><small class=\"" + cls(r.ret_pct) + "\">" + (r.ret_pct == null ? "" : (r.ret_pct > 0 ? "+" : "") + Math.round(r.ret_pct) + "% return") + "</small></div></div>";
    if (o) {
      var d = det[r.address];
      h += '<div class="ld-det"><div class="ld-addr"><code>' + esc(r.address) + '</code><button type="button" data-ldcopy="' + esc(r.address) + '">Copy address</button></div>' +
        '<div class="ld-kv"><span>Win rate<b>' + (r.win_rate == null ? "—" : r.win_rate + "%") + "</b></span><span>Trades<b>" + (r.trades == null ? "—" : r.trades) + "</b></span>" +
        "<span>Avg hold<b>" + dur(r.avg_hold_s) + "</b></span><span>Top win<b class=\"up\">" + (r.top_win ? esc(r.top_win.symbol) + " " + usd(r.top_win.pnl_usd, true) : "—") + "</b></span></div>" +
        '<div class="ld-rec">' + (d ? (d.recent && d.recent.length ? d.recent.slice(0, 8).map(function (t) {
          return '<div class="ld-tr ' + t.side + '"><i>' + (t.side === "buy" ? "BUY" : "SELL") + "</i> " + esc(t.symbol) + " <span>" + usd(t.usd) + " · " + ago(t.ts) + "</span></div>";
        }).join("") : '<p class="ld-note">No recent trades stored.</p>') : '<p class="ld-note">Loading trades…</p>') + "</div>" +
        (r.tracked ? '<p class="ld-note">🧠 Already in your Smart wallets.</p>' : '<button type="button" class="ld-add" data-ldadd="' + esc(r.address) + '">+ Add to Smart wallets</button>') +
        copyBtn(r.address) + "</div>";
    }
    return h;
  }

  function topHtml() {
    var h = '<div class="ld-chips">' + PER.map(function (p) { return '<button type="button" data-ldper="' + p[0] + '" class="' + (period === p[0] ? "on" : "") + '">' + p[1] + "</button>"; }).join("") + "</div>";
    if (meta && !meta.enabled) h += '<p class="ld-note">Helius key needed (HELIUS_API_KEY in .env) to compute PnL. Nothing is ranked yet.</p>';
    h += rows.length ? rows.map(rowHtml).join("") : '<p class="ld-note">' + (loading ? "Loading…" : "No ranked traders for this period yet. The desk is still reading wallet histories; the list fills in over the next hours.") + "</p>";
    if (rows.length < total) h += '<button type="button" class="ld-more" data-ldmore="1">Load more (' + rows.length + "/" + total + ')</button><div id="ldSentinel" style="height:1px"></div>';
    if (meta) h += '<p class="ld-foot">Pool ' + meta.pool.total + "/" + meta.pool.max + " wallets · " + meta.pool.tracked + " tracked · Helius " + meta.credits.used_today + "/" + meta.credits.daily + " credits today (≈" + meta.credits.calls_per_hour + " calls/h)" + (meta.credits.backoff ? " · backing off" : "") + "</p>";
    return h + mePill();
  }
  function mePill() {
    if (!me) return "";
    var p = me.periods[period] || {};
    return '<div class="ld-me" data-ldsub="me">' + (p.rank ? "You're #" + p.rank + " of " + p.of + " · " + usd(p.pnl_usd, true) : "You're not ranked yet") + ' <b>My Paper ›</b></div>';
  }
  function meHtml() {
    var h = '<div class="ld-chips">' + PER.map(function (p) { return '<button type="button" data-ldper="' + p[0] + '" class="' + (period === p[0] ? "on" : "") + '">' + p[1] + "</button>"; }).join("") + "</div>";
    if (!me) return h + '<p class="ld-note">Loading…</p>';
    var p = me.periods[period];
    h += '<div class="ld-mecard"><div><span>Desk agent PnL</span><b class="' + cls(p.pnl_usd) + '">' + usd(p.pnl_usd, true) + "</b></div>" +
      "<div><span>Return</span><b class=\"" + cls(p.ret_pct) + "\">" + (p.ret_pct == null ? "—" : Math.round(p.ret_pct) + "%") + "</b></div>" +
      "<div><span>Win rate</span><b>" + (p.win_rate == null ? "—" : p.win_rate + "%") + "</b></div>" +
      "<div><span>Rank</span><b>" + (p.rank ? "#" + p.rank + " / " + p.of : "—") + "</b></div></div>";
    var mx = Math.max.apply(null, me.days.map(function (d) { return Math.abs(d.pnl_usd); }).concat([1]));
    h += '<p class="ld-note">Daily PnL (Asia/Manila)</p><div class="ld-days">' + me.days.map(function (d) {
      return '<div><i class="' + cls(d.pnl_usd) + '" style="height:' + Math.max(3, Math.round(Math.abs(d.pnl_usd) / mx * 60)) + 'px"></i><small>' + esc(d.day) + "</small><b class=\"" + cls(d.pnl_usd) + "\">" + usd(d.pnl_usd, true) + "</b></div>";
    }).join("") + "</div>";
    return h + '<p class="ld-note">Paper trades by the desk agent only. Ranked against the wallets on the board for the same period.</p>';
  }
  function render() {
    if (!el) return;
    var y = window.scrollY;
    el.innerHTML = '<div class="ld-tabs"><button type="button" data-ldsub="top" class="' + (sub === "top" ? "on" : "") + '">Top traders to follow</button>' +
      '<button type="button" data-ldsub="me" class="' + (sub === "me" ? "on" : "") + '">My Paper</button></div>' + (sub === "top" ? topHtml() : meHtml());
    window.scrollTo(0, y);
    watch();
  }
  function watch() {
    var s = document.getElementById("ldSentinel");
    if (s && "IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); more(); } }, { rootMargin: "200px" });
      io.observe(s);
    }
  }
  function load(reset) {
    if (!DD().api) return;
    if (reset) { rows = []; total = 0; }
    loading = true;
    var off = reset ? 0 : rows.length;
    return DD().api("/api/leaders?period=" + period + "&offset=" + off + "&limit=" + PAGE).then(function (d) {
      if (d.period !== period) return;
      rows = reset ? d.rows : rows.concat(d.rows); total = d.total; meta = d; loading = false; render();
    }).catch(function (e) { loading = false; if (DD().toast) DD().toast(e.message, "bad"); });
  }
  function more() { if (!loading && rows.length < total) load(false); }
  function loadMe() { return DD().api("/api/leaders/me").then(function (d) { me = d; render(); }).catch(function () {}); }
  function mount(node) {
    el = node; render(); load(true); loadMe();
    clearInterval(timer);
    timer = setInterval(function () { if (!document.hidden && el && document.body.contains(el) && rows.length <= PAGE) { load(true); loadMe(); } }, 60000);
  }
  document.addEventListener("click", function (e) {
    if (!el || !el.contains(e.target)) return;
    var t = e.target.closest("[data-ldper],[data-ldsub],[data-ldrow],[data-ldcopy],[data-ldcopyw],[data-ldadd],[data-ldmore]");
    if (!t) return;
    var d = t.dataset;
    if (d.ldper) { period = d.ldper; openA = {}; if (sub === "top") { render(); load(true); } else render(); return; }
    if (d.ldsub) { sub = d.ldsub; render(); if (sub === "me") loadMe(); return; }
    if (d.ldmore) { more(); return; }
    if (d.ldcopy) { (navigator.clipboard ? navigator.clipboard.writeText(d.ldcopy) : Promise.reject()).then(function () { DD().toast && DD().toast("Address copied."); }, function () { DD().toast && DD().toast(d.ldcopy); }); return; }
    if (d.ldcopyw) { toggleCopy(d.ldcopyw, rows.filter(function (r) { return r.address === d.ldcopyw; })[0]); return; }
    if (d.ldadd) {
      DD().api("/api/leaders/add", { method: "POST", body: JSON.stringify({ address: d.ldadd }) }).then(function () {
        DD().toast && DD().toast("Added to Smart wallets."); rows.forEach(function (r) { if (r.address === d.ldadd) r.tracked = true; }); render();
      }).catch(function (er) { DD().toast && DD().toast(er.message, "bad"); });
      return;
    }
    if (d.ldrow) {
      var a = d.ldrow; openA[a] = !openA[a]; render();
      if (openA[a] && copyList === null) loadCopy().then(render);
      if (openA[a] && !det[a]) DD().api("/api/leaders/wallet/" + encodeURIComponent(a)).then(function (x) { det[a] = x; render(); }).catch(function () {});
    }
  });
  window.DDLeaders = { mount: mount };
})();
