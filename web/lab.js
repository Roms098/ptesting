/* DualDesk — 🧪 Lab tab: the paper trader lab (quality / momentum / scalper, champion + challenger) running inside the
   desk. Read-only: GET /api/lab. PAPER only; it never trades and never touches the agent's settings. */
(function () {
  "use strict";
  var data = null, err = null, timer = null, sub = {};
  var arena = null, showAll = false, showBest = false;
  var ofarena = null, ofShowAll = false, ofShowBest = false;    // 📊 20-bot Orderflow arena
  var REFRESH_MS = 8000;
  var lastLabHtml = "";   // last Lab HTML written (skip identical redraws)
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
  var ICON = { quality: "🧪", momentum: "📈", scalper: "⚡", copy: "🪞", heaters: "🔥", early: "💎", of1m: "📊", of15m: "📊", of1h: "📊" };
  var REASON = { "of-sell": "SELL NOW (orderflow)", tp: "take profit", sl: "stop loss", time: "max hold", trail: "trailing stop", "copy-sell": "copy sell", stale: "no price (stale)", rug: "rug", drop: "dropped", retired: "variant retired" };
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

  function pnlTag(v) { return '<b class="lab-pnl ' + cls(v) + '">' + sol(v, true) + "</b>"; }
  function statStrip(st, bal) {
    return '<div class="lab-stats four">' +
      '<div><span>Win rate</span><b>' + (st.win_rate == null ? "—" : st.win_rate.toFixed(0) + "%") + "</b></div>" +
      '<div><span>Profit factor</span><b class="' + pfCls(st.profit_factor) + '">' + pfStr(st.profit_factor) + "</b></div>" +
      '<div><span>Trades</span><b>' + (st.trades || 0) + "</b></div>" +
      '<div><span>Balance</span><b>' + sol(bal) + "</b></div></div>";
  }
  // Ranking of every bot shown on this tab, best paper PnL first. Bots without trades go last. Tap a row to jump to its card.
  function overviewCard(traders) {
    var rows = traders.map(function (t) { return { id: "lab-" + t.trader, nm: (ICON[t.trader] || "🧪") + " " + t.label, st: t.stats || {}, open: (t.open || []).length }; });
    if (arena && arena.enabled !== false) (arena.leaderboard || []).slice(0, 3).forEach(function (r) {
      rows.push({ id: "lab-arena" + r.bot, nm: "🏁 Scalper #" + r.bot, st: r, open: r.open || 0 });
    });
    if (data.arena_rug) rows.push({ id: "lab-arenarug", nm: "🏁🛡 Arena #1 + rug", st: data.arena_rug.stats || {}, open: (data.arena_rug.open || []).length });
    if (rows.length < 2) return "";
    rows.sort(function (a, b) { return (!!b.st.trades - !!a.st.trades) || (b.st.pnl_sol || 0) - (a.st.pnl_sol || 0); });
    return '<section class="lab-card lab-over"><h2>Ranking</h2>' + rows.map(function (r, i) {
      return '<button type="button" class="lo-row" data-labjump="' + esc(r.id) + '"><i>' + (i + 1) + '</i><span class="lo-nm">' + esc(r.nm) + "<small>" +
        (r.st.trades ? r.st.trades + " trades · " + (r.st.win_rate == null ? "—" : Math.round(r.st.win_rate) + "% win") : "no trades yet") +
        (r.open ? " · " + r.open + " open" : "") + "</small></span>" + pnlTag(r.st.trades ? r.st.pnl_sol : null) + "</button>";
    }).join("") + "</section>";
  }

  function traderCard(t) {
    var st = t.stats || {}, all = t.stats_all_variants || {};
    var view = sub[t.trader] || "open";
    var ico = ICON[t.trader] || "🧪";
    var isSync = data && data.autosync_trader === t.trader;
    var staleWarn = (st.trades > 0 && st.stale_rate != null && st.stale_rate >= 30)
      ? '<span class="lab-warn" title="High share of exits closed with no live price (stale feed drop)">⚠ ' + Math.round(st.stale_rate) + '% stale exits</span>'
      : "";
    var h = '<section class="lab-card" id="lab-' + esc(t.trader) + '"><header class="lab-head"><div class="lab-head-left"><h2>' + ico + " " + esc(t.label) + "</h2>" + pnlTag(st.pnl_sol) + staleWarn + "</div>" +
      '<div class="lab-head-right"><span class="lab-champ">champion <b>#' + esc(t.champion_pid == null ? "—" : t.champion_pid) + "</b>" +
      (t.challenger_pid ? ' · challenger #' + esc(t.challenger_pid) : " · no challenger") + "</span>" +
      '<div class="lab-acts"><button type="button" class="lab-apply" data-labapply="' + esc(t.trader) + '">Copy to Agent</button>' +
      '<button type="button" class="lab-sync' + (isSync ? " on" : "") + '" data-labsync="' + esc(t.trader) + '" aria-pressed="' + (isSync ? "true" : "false") + '" title="Auto-apply newly promoted champions to Paper Agent">' + (isSync ? "Auto-sync: ON" : "Auto-sync") + "</button>" +
      labMirrorBtn(t.trader) + "</div></div></header>";
    h += statStrip(st, t.champion_balance);
    h += '<p class="lab-note muted">Champion stats since it was promoted. All variants of this trader: ' + (all.trades || 0) +
      " trades · " + (all.win_rate == null ? "—" : all.win_rate.toFixed(0) + "%") + ' win · <span class="' + cls(all.pnl_sol) + '">' + sol(all.pnl_sol, true) + "</span></p>";
    var rs = t.exit_reasons || {}, rk = Object.keys(rs).sort(function (a, b) { return rs[b] - rs[a]; });
    if (["of1m", "of15m", "of1h"].indexOf(t.trader) >= 0) {
      var ofn = (data.status || {}).of_calls, ofc = (data.status || {}).of_checked;
      var BAND = { of1m: "Coins under 30 min old, 1m footprint bars.", of15m: "Coins 30 min to 6 h old, 15m footprint bars.", of1h: "Coins older than 6 h, 1h footprint bars. Filters on the last hour (1h volume, 1h trades, 1h move) instead of Bot #11's 5m ones (only its TP / SL), and can trade the same coin again 10 min after selling (not after 2 losses on it)." };
      h += '<p class="lab-note muted">' + BAND[t.trader] + ' Bot #11 rules + BUY NOW: a coin must first pass arena Bot #11\'s scalper rules (5m volume, trades, buy share, 5m move), then it buys when the Trade screen shows ▲ BUY NOW on the real swap footprint or a smart wallet just bought (👛 copy buy). Sells on ▼ SELL NOW, stop loss, take profit or max hold. Strongest 5m move first.' +
        (ofn != null ? " Footprints checked (last 3 min): <b>" + (ofc || 0) + "</b> · showing BUY NOW: <b>" + ofn + "</b>." : "") + "</p>";
      var cp = t.champion_params || {}, cOn = cp.copy_buy == null || !!Number(cp.copy_buy);
      h += '<p class="lab-note lab-copybuy' + (cOn ? " on" : "") + '">👛 Copy buy: <b>' + (cOn ? "ON" : "OFF") + "</b> · " +
        (cOn ? "also buys when a smart wallet bought in the last " + Math.round((cp.copy_max_age_s || 180) / 60) + " min (Bot #11 rules still apply)."
             : "this champion buys on ▲ BUY NOW only (the tuner turned copy buy off).") + "</p>";
    }
    if (rk.length) h += '<p class="lab-note muted">Champion exits: ' + rk.map(function (k) { return esc(reason(k)) + " " + rs[k]; }).join(" · ") + "</p>";
    h += '<div class="lab-sub">' +
      '<button type="button" data-labsub="' + esc(t.trader) + ':open" class="' + (view === "open" ? "on" : "") + '">Open (' + (t.open || []).length + ")</button>" +
      '<button type="button" data-labsub="' + esc(t.trader) + ':closed" class="' + (view === "closed" ? "on" : "") + '">Recent closed</button></div>';
    if (view === "open") {
      if (!(t.open || []).length) h += '<p class="muted lab-empty">No open paper trades.</p>';
      else {
        h += '<table class="lab-tbl"><thead><tr><th>Coin</th><th>Entry MC</th><th>Move</th><th>Held</th></tr></thead><tbody>';
        t.open.forEach(function (o) {
          var via = o.trigger === "copy" ? " · 👛 copy buy" : o.trigger === "buynow" ? " · ▲ BUY NOW" : o.trigger === "flow" ? " · 🌊 live flow" : "";
          h += "<tr><td>" + coin(o.mint, o.symbol) + '<small class="lab-var">' + esc(o.role) + " #" + esc(o.pid) + esc(via) + "</small></td><td>" + usd(o.entry_mc) + "</td>" +
            '<td class="' + cls(o.move_pct) + '">' + (o.suspect ? "⚠ " : "") + pct(o.move_pct, true) + "</td><td>" + dur(o.age_s) + "</td></tr>";
        });
        h += "</tbody></table>";
      }
    } else {
      if (!(t.recent || []).length) h += '<p class="muted lab-empty">No closed trades yet.</p>';
      else {
        h += '<table class="lab-tbl"><thead><tr><th>Coin</th><th>PnL</th><th>Exit</th><th>When</th></tr></thead><tbody>';
        t.recent.forEach(function (c) {
          h += "<tr><td>" + coin(c.mint, c.symbol) + '<small class="lab-var">' + esc(c.role) + " #" + esc(c.pid) + '</small></td><td class="' + cls(c.pnl) + '">' +
            sol(c.pnl, true) + '<small> ' + pct(c.pnl_pct, true) + "</small></td><td>" + esc(reason(c.reason)) + "</td><td>" + ago(c.exit_ts) + "</td></tr>";
        });
        h += "</tbody></table>";
      }
    }
    return h + "</section>";
  }

  // shared by the two cards above Quality: Auto-sync button + Open / Recent closed tabs
  function syncBtn(key) {
    var on = data && data.autosync_trader === key;
    return '<button type="button" class="lab-sync' + (on ? " on" : "") + '" data-labsync="' + key + '" aria-pressed="' + (on ? "true" : "false") +
      '" title="Keep the Paper Agent on these settings automatically">' + (on ? "Auto-sync: ON" : "Auto-sync") + "</button>";
  }
  // 📊 Copy buys for the Orderflow bots: the Paper Agent buys and sells the same coins as that bot's champion
  var OF_IDS = ["of1m", "of15m", "of1h"];
  function labMirrors() { return (data && data.mirror_lab) || []; }
  function labMirrorBtn(tr) {
    var on = labMirrors().indexOf(tr) >= 0;
    return '<button type="button" class="lab-sync' + (on ? " on" : "") + '" data-labmirrorof="' + esc(tr) + '" aria-pressed="' + (on ? "true" : "false") +
      '" title="Paper Agent buys and sells the same coins as this bot (its champion). Works together with Copy buys on arena bots">' + (on ? "Copy buys: ON" : "Copy buys") + "</button>";
  }
  function mirrorSeats() {   // the top-5 seats the Agent is copying (several can be on at once)
    var s = data && data.mirror_slots;
    return (s && s.length) ? s.map(Number) : [Number(data && data.mirror_slot) || 11];
  }
  function mirrorBtn(slot) {
    slot = slot || 11;
    var on = !!(data && data.mirror_arena && mirrorSeats().indexOf(slot) >= 0);
    return '<button type="button" class="lab-sync' + (on ? " on" : "") + '" data-labmirror="' + slot + '" aria-pressed="' + (on ? "true" : "false") +
      '" title="Paper Agent buys and sells the same coins as this bot. Turn it on for several top bots to copy them all at once">' + (on ? "Copy buys: ON" : "Copy buys") + "</button>";
  }
  function miniTrades(key, open, recent) {
    open = open || []; recent = recent || [];
    var view = sub[key] || "open";
    var h = '<div class="lab-sub"><button type="button" data-labsub="' + key + ':open" class="' + (view === "open" ? "on" : "") + '">Open (' + open.length + ")</button>" +
      '<button type="button" data-labsub="' + key + ':closed" class="' + (view === "closed" ? "on" : "") + '">Recent closed</button></div>';
    if (view === "open") {
      if (!open.length) return h + '<p class="muted lab-empty">No open paper trades right now.</p>';
      h += '<table class="lab-tbl"><thead><tr><th>Coin</th><th>Entry MC</th><th>Move</th><th>Held</th></tr></thead><tbody>';
      open.forEach(function (o) {
        h += "<tr><td>" + coin(o.mint, o.symbol) + (o.rebuy ? " <small>re-buy</small>" : "") + "</td><td>" + usd(o.entry_mc) + "</td>" +
          '<td class="' + cls(o.move_pct) + '">' + pct(o.move_pct, true) + "</td><td>" + dur(o.age_s) + "</td></tr>";
      });
      return h + "</tbody></table>";
    }
    if (!recent.length) return h + '<p class="muted lab-empty">No closed trades yet.</p>';
    h += '<table class="lab-tbl"><thead><tr><th>Coin</th><th>PnL</th><th>Exit</th><th>When</th></tr></thead><tbody>';
    recent.forEach(function (c) {
      h += "<tr><td>" + coin(c.mint, c.symbol) + '</td><td class="' + cls(c.pnl) + '">' + sol(c.pnl, true) + "<small> " + pct(c.pnl_pct, true) + "</small></td><td>" +
        esc(reason(c.reason)) + "</td><td>" + ago(c.exit_ts) + "</td></tr>";
    });
    return h + "</tbody></table>";
  }

  // 🏁🛡 Arena #1 + rug: bot #11's entries + the Quality rug checks, run as a variant of the Quality trader (just above it)
  function arenaRugCard() {
    var a = data && data.arena_rug;
    if (!a) return "";
    var st = a.stats || {}, p = a.params || {};
    var roleTxt = a.role === "challenger" ? "testing as challenger vs champion #" + esc(a.champion_pid)
      : a.role === "champion" ? "promoted to Quality champion" : a.role === "rejected" ? "rejected" : esc(a.role);
    var h = '<section class="lab-card" id="lab-arenarug"><header class="lab-head"><div class="lab-head-left"><h2>🏁🛡 Arena #1 + rug</h2>' + pnlTag(st.pnl_sol) + "</div>" +
      '<div class="lab-head-right"><span class="lab-champ">#' + esc(a.pid) + " · <b>" + roleTxt + '</b></span><div class="lab-acts">' + syncBtn("arenarug") + labMirrorBtn("arenarug") + "</div></div></header>";
    h += statStrip(st, a.balance);
    h += '<p class="lab-note muted">Arena top-1 bot #11 entries (age ' + esc(p.age_min_m) + "-" + esc(p.age_max_m) + "m · MC $" + esc(p.mc_min) + "-" + esc(p.mc_max) +
      " · liq ≥ $" + esc(p.liq_min) + " · vol ≥ $" + esc(p.vol_m5_min) + " · ≥ " + esc(p.min_tx_m5) + " tx · buys ≥ " + Math.round((p.buy_ratio_min || 0) * 100) +
      "% · chg ≥ +" + esc(p.chg_m5_min) + "%) · TP +" + esc(p.tp_pct) + "% · SL −" + esc(p.sl_pct) + "% · hold " + esc(p.max_hold_m) +
      "m. Rug checks: no rug/dropped coins, dev ≤ 15%, holders ≥ " + esc(p.holders_min) + ", top-10 ≤ " + esc(p.top10_max) + "% (when known).</p>";
    if (a.note) h += '<p class="lab-note muted">' + esc(a.note) + "</p>";
    h += miniTrades("arenarug", a.open, a.recent);
    return h + "</section>";
  }

  // 🏁 Arena bot #11: pinned card for the arena's long-running top bot, just above Quality (stats come from /api/lab/arena)
  var PINNED_SLOT = 11;
  function botCard(slot, pin, sync) {
    if (!arena || arena.enabled === false) return "";
    var r = (arena.leaderboard || []).filter(function (x) { return x.bot === slot; })[0];
    if (!r) return "";
    var p = r.params || {};
    var h = '<section class="lab-card"><header class="lab-head"><div class="lab-head-left"><h2>🏁 Arena bot #' + slot + "</h2>" + pnlTag(r.pnl_sol) + "</div>" +
      '<div class="lab-head-right"><span class="lab-champ">rank <b>' + esc(r.rank) + "</b>" + (r.gen > 1 ? " · gen " + esc(r.gen) + " (replaced)" : "") + "</span>" +
      '<div class="lab-acts"><button type="button" class="lab-apply" data-arenaapply="1" data-arenaslot="' + slot + '">Copy to Agent</button>' + (sync || "") + mirrorBtn(slot) + "</div></div></header>";
    h += statStrip(r, r.balance);
    h += '<p class="lab-note muted">' + esc(r.rebuys || 0) + " of its trades are re-buys after a take profit. Entries: age " + esc(p.age_min_m) + "-" + esc(p.age_max_m) +
      "m · MC $" + esc(p.mc_min) + "-" + esc(p.mc_max) + " · liq ≥ $" + esc(p.liq_min) + " · vol ≥ $" + esc(p.vol_m5_min) + " · ≥ " + esc(p.min_tx_m5) +
      " tx · buys ≥ " + Math.round((p.buy_ratio_min || 0) * 100) + "% · chg ≥ +" + esc(p.chg_m5_min) + "% · TP +" + esc(p.tp_pct) + "% · SL −" + esc(p.sl_pct) +
      "% · hold " + esc(p.max_hold_m) + "m. Basic rug check only (rug/dropped coins, dev ≤ 15%).</p>";
    pin = pin || {};
    h += miniTrades("arena" + slot, pin.open, pin.recent);
    return h + "</section>";
  }

  function pinnedBotCard() { return botCard(PINNED_SLOT, arena && arena.pinned, syncBtn("arena11")); }
  // Hidden from the Lab tab on purpose (display only; the simulator still runs them)
  var HIDE_TRADERS = ["quality", "copy"];
  var HIDE_RANKS = [10, 11, 12, 13, 14, 15, 16];   // scalper arena ranks 10-16 (table and pinned cards)
  function rankOf(slot) {
    var r = arena && (arena.leaderboard || []).filter(function (x) { return x.bot === slot; })[0];
    return r ? r.rank : null;
  }

  // ranks 2-5: the next 4 best bots the arena keeps in their seats, each with its own trades, win rate and Copy buys
  function pinCards() {
    if (!arena || arena.enabled === false) return "";
    return (arena.pins || []).filter(function (pn) { return HIDE_RANKS.indexOf(rankOf(pn.slot)) < 0; })
      .map(function (pn) { return botCard(pn.slot, pn, ""); }).join("");
  }

  // 🛡 Rug guard: what the Lab does AFTER a buy when a coin starts to rug (exits at the first sign, then bans the coin for every bot)
  function rugGuardCard() {
    var g = data && data.rug_guard;
    if (!g) return "";
    var r = g.rules || {};
    var h = '<section class="lab-card"><header class="lab-head"><div class="lab-head-left"><h2>🛡 Rug guard (after buy)</h2></div>' +
      '<div class="lab-head-right"><span class="lab-champ">' + (g.enabled ? "<b>ON</b>" : "OFF") + "</span></div></header>";
    h += '<div class="lab-stats"><div><span>Guard exits</span><b>' + (g.guard_exits || 0) + "</b></div>" +
      '<div><span>Rug losses</span><b class="' + ((g.rug_losses || 0) ? "down" : "") + '">' + (g.rug_losses || 0) + "</b></div>" +
      '<div><span>Banned coins</span><b>' + (g.banned || 0) + "</b></div>" +
      '<div><span>Dev bans</span><b>' + (g.dev_bans || 0) + "</b></div>" +
      '<div><span>New-wallet bans</span><b>' + (g.fresh_bans || 0) + "</b></div></div>";
    h += '<p class="lab-note muted">Sells everything at once when, after a buy: liquidity falls ' + esc(r.liq_drop_pct) + "% · market cap drops " + esc(r.dump_pct) +
      "% within " + esc(r.dump_s) + "s · sells flood in (buys ≤ " + Math.round((r.br_max || 0) * 100) + "% while price is down) · holders fall " + esc(r.holders_drop_pct) +
      "%. A coin that rugs (or loses " + esc(Math.abs(g.loss_pct || 60)) + "%+) is banned for every bot for 24h. A coin whose dev rugged before (or launches coin after dead coin), or with 5+ brand-new wallets in its top 10 holders, is banned before any bot buys it. Paper only.</p>";
    var ev = g.events || [];
    if (!ev.length) return h + '<p class="muted lab-empty">No rug exits yet.</p></section>';
    h += '<table class="lab-tbl rg"><thead><tr><th>Coin</th><th>Exit</th><th>Loss</th><th>Held</th><th>When</th></tr></thead><tbody>';
    ev.forEach(function (e) {
      if (e.reason === "dev") {
        h += "<tr><td>" + coin(e.mint, e.symbol) + '</td><td>dev ban<small class="arena-diff">' + esc(e.why || "") + '</small></td><td>not bought</td><td>—</td><td>' + ago(e.ts) + "</td></tr>";
        return;
      }
      var last = (e.trace || []).slice(-1)[0] || {}, first = (e.trace || [])[0] || {};
      var why = (first.liq && last.liq != null ? "liq " + usd(first.liq) + "→" + usd(last.liq) + " · " : "") + (first.mc && last.mc ? "mc " + usd(first.mc) + "→" + usd(last.mc) : "no samples");
      h += "<tr><td>" + coin(e.mint, e.symbol) + (e.rebuy ? " <small>re-buy</small>" : "") + (e.bots > 1 ? " <small>" + e.bots + " bots</small>" : "") + "</td><td>" + esc(e.reason) +
        '<small class="arena-diff">' + esc(why) + '</small></td><td class="' + cls(e.worst_pct) + '">' + pct(e.worst_pct, true) + "</td><td>" + dur(e.held_s) + "</td><td>" + ago(e.ts) + "</td></tr>";
    });
    return h + "</tbody></table></section>";
  }

  function arenaCard() {
    if (!arena || arena.enabled === false) return "";
    var rows = arena.leaderboard || [], best = arena.best;
    var h = '<section class="lab-card arena"><header class="lab-head"><div class="lab-head-left"><h2>🏁 Scalper arena</h2>' +
      '<span class="lab-pill">paper only</span></div><div class="lab-head-right"><span class="lab-champ">' + (arena.active || 0) +
      " bots · " + (arena.start_sol || 1) + " SOL each · eliminated " + (arena.eliminated_total || 0) + "</span></div></header>";
    var ru = arena.rules || {};
    h += '<p class="lab-note muted">16 scalper bots with different filters compete on paper. Ranked by realized PnL (tie: win rate, profit factor). ' +
      "After a take-profit sell, a bot may re-buy the same token after " + (ru.rebuy_cooldown_s || 60) + "s if it still passes its filters and is not a rug. " +
      "After each 100 trades, the best bot is chosen, then losers are removed: a bot with " + (ru.elim_min_trades || 10) + "+ trades in the round at ≤" + (ru.elim_max_wr || 40) + "% win rate, or with negative PnL in the bottom " +
      (ru.elim_bottom_n || 5) + "; its seat gets a mutated copy of a top bot, fresh at " + (arena.start_sol || 1) + " SOL.</p>";
    var rd = arena.round || 1, lr = arena.last_round, ld = arena.leader, hist = arena.history || [];
    function botTag(w) { return "bot #" + esc(w.slot) + (w.gen > 1 ? " g" + esc(w.gen) : ""); }
    function wr(w) { return w.win_rate == null ? "—" : Number(w.win_rate).toFixed(0) + "%"; }
    h += '<div class="arena-round"><b>Round ' + esc(rd) + "</b> · Trades this round: " + (arena.round_trades || 0) + "/" + (arena.round_size || 100) +
      (ld ? " · Leader: " + botTag(ld) + ' <span class="' + cls(ld.pnl_sol) + '">' + sol(ld.pnl_sol, true) + "</span>" : " · Leader: —") + "</div>";
    if (lr) {
      var w = lr.winner;
      h += '<div class="arena-round">Last round ' + esc(lr.round) + " winner: " + (w ? "🏆 " + botTag(w) + ' · <span class="' + cls(w.pnl_sol) + '">' +
        sol(w.pnl_sol, true) + "</span> · " + wr(w) + " win · " + w.trades + " trades" + '<small class="arena-diff">' + esc(w.diff) + "</small>"
        : "no bot had " + (arena.round_min_trades || 3) + "+ trades") + "</div>";
    }
    if (hist.length > 1) {
      h += '<details class="arena-log"><summary>Past round winners <small>(' + hist.length + ')</small></summary><ul>';
      hist.forEach(function (x) { h += "<li>Round " + esc(x.round) + ": " + (x.winner ? botTag(x.winner) + ' <span class="' + cls(x.winner.pnl_sol) + '">' +
        sol(x.winner.pnl_sol, true) + "</span> · " + wr(x.winner) + " win · " + x.winner.trades + " trades" : "no winner") + "</li>"; });
      h += "</ul></details>";
    }
    if (best) {
      h += '<div class="arena-best"><b>🏆 Best: bot #' + esc(best.bot) + (best.gen > 1 ? " <small>gen " + esc(best.gen) + "</small>" : "") + "</b> · " +
        '<span class="' + cls(best.pnl_sol) + '">' + sol(best.pnl_sol, true) + "</span> · " + (best.trades || 0) + " trades · " +
        (best.win_rate == null ? "—" : best.win_rate.toFixed(0) + "%") + " win" +
        '<div class="arena-acts"><button type="button" class="lab-sync" data-arenabest="1">' + (showBest ? "Hide settings" : "Best bot settings") + "</button>" +
        '<button type="button" class="lab-apply" data-arenaapply="1">Copy best to Agent</button></div></div>"'
      if (showBest) {
        var bp = best.params || {}, d = arena.defaults || {};
        h += '<table class="lab-tbl arena-params"><thead><tr><th>Setting</th><th>Best #' + esc(best.bot) + "</th><th>Lab default</th></tr></thead><tbody>";
        Object.keys(d).forEach(function (k) {
          var ch = bp[k] !== d[k];
          h += "<tr" + (ch ? ' class="arena-chg"' : "") + "><td>" + esc(k) + "</td><td>" + esc(bp[k]) + "</td><td>" + esc(d[k]) + "</td></tr>";
        });
        h += "</tbody></table>";
      }
    }
    if (!rows.length) return h + '<p class="muted lab-empty">Arena starting…</p></section>';
    var shown = rows.filter(function (r) { return HIDE_RANKS.indexOf(r.rank) < 0; });
    var list = showAll ? shown : shown.slice(0, 10);
    h += '<div class="arena-scroll"><table class="lab-tbl arena-tbl"><thead><tr><th>#</th><th>Bot</th><th>Trades</th><th>Win</th><th>PnL</th><th>Balance</th></tr></thead><tbody>';
    list.forEach(function (r) {
      h += '<tr' + (r.rank === 1 ? ' class="arena-top"' : "") + "><td>" + r.rank + "</td><td><b>#" + esc(r.bot) + "</b>" +
        (r.gen > 1 ? ' <small>g' + esc(r.gen) + "</small>" : "") + '<small class="arena-diff">' + esc(r.diff) + "</small></td><td>" + (r.trades || 0) +
        (r.rebuys ? ' <small>↻' + r.rebuys + "</small>" : "") + "</td><td>" + (r.win_rate == null ? "—" : r.win_rate.toFixed(0) + "%") +
        '</td><td class="' + cls(r.pnl_sol) + '">' + sol(r.pnl_sol, true) + "</td><td>" + sol(r.balance) + "</td></tr>";
    });
    h += "</tbody></table></div>";
    if (rows.length > 10) h += '<button type="button" class="lab-sync arena-more" data-arenaall="1">' + (showAll ? "Show top 10" : "Show all " + rows.length) + "</button>";
    var lg = arena.log || [];
    if (lg.length) {
      h += '<details class="arena-log"><summary>Arena log <small>(' + (arena.eliminated_total || 0) + ')</small></summary><ul>';
      lg.forEach(function (e) { h += "<li><i>" + ago(e.ts) + "</i> " + esc(e.msg) + "</li>"; });
      h += "</ul></details>";
    }
    return h + "</section>";
  }

  // 📊 Orderflow arena: 20 bots, different filters, all buying only on BUY NOW (or a copy buy); ranked like the scalper arena
  function ofArenaCard() {
    var a = ofarena;
    if (!a || a.enabled === false) return "";
    var rows = a.leaderboard || [], best = a.best, ru = a.rules || {};
    var h = '<section class="lab-card arena ofarena"><header class="lab-head"><div class="lab-head-left"><h2>📊 Orderflow arena</h2>' +
      '<span class="lab-pill">paper only</span></div><div class="lab-head-right"><span class="lab-champ">' + (a.active || 0) +
      " bots · " + (a.start_sol || 1) + " SOL each · eliminated " + (a.eliminated_total || 0) + "</span></div></header>";
    h += '<p class="lab-note muted">' + (a.size || 20) + " bots with different filters (coin age, market cap, liquidity, 5m volume, trades, buy share, 5m move, take profit, stop loss, hold time). " +
      "Every bot buys only when its coin shows ▲ BUY NOW on the real swap footprint (timeframe by coin age), or a smart wallet just bought when its copy buy is on, and sells on ▼ SELL NOW, stop loss, take profit or max hold. " +
      "Ranked by realized PnL. After each 100 trades the losers (≤" + (ru.elim_max_wr || 40) + "% win rate with " + (ru.elim_min_trades || 10) + "+ trades, or losing money in the bottom " + (ru.elim_bottom_n || 5) +
      ") are replaced by mutated copies of the top 3.</p>";
    var ld = a.leader, lr = a.last_round;
    h += '<div class="arena-round"><b>Round ' + esc(a.round || 1) + "</b> · Trades this round: " + (a.round_trades || 0) + "/" + (a.round_size || 100) +
      (ld ? " · Leader: bot #" + esc(ld.slot) + ' <span class="' + cls(ld.pnl_sol) + '">' + sol(ld.pnl_sol, true) + "</span>" : " · Leader: —") + "</div>";
    if (lr && lr.winner) h += '<div class="arena-round">Last round ' + esc(lr.round) + " winner: 🏆 bot #" + esc(lr.winner.slot) + ' · <span class="' + cls(lr.winner.pnl_sol) + '">' + sol(lr.winner.pnl_sol, true) + "</span></div>";
    if (best) {
      h += '<div class="arena-best"><b>🏆 Best: bot #' + esc(best.bot) + (best.gen > 1 ? " <small>gen " + esc(best.gen) + "</small>" : "") + "</b> · " +
        '<span class="' + cls(best.pnl_sol) + '">' + sol(best.pnl_sol, true) + "</span> · " + (best.trades || 0) + " trades · " +
        (best.win_rate == null ? "—" : best.win_rate.toFixed(0) + "%") + " win" +
        '<div class="arena-acts"><button type="button" class="lab-sync" data-ofabest="1">' + (ofShowBest ? "Hide settings" : "Best bot settings") + "</button>" +
        '<button type="button" class="lab-apply" data-ofaapply="1">Copy best to Agent</button></div></div>';
      if (ofShowBest) {
        var bp = best.params || {}, d = a.defaults || {};
        h += '<table class="lab-tbl arena-params"><thead><tr><th>Setting</th><th>Best #' + esc(best.bot) + "</th><th>Start</th></tr></thead><tbody>";
        Object.keys(d).forEach(function (k) {
          h += "<tr" + (bp[k] !== d[k] ? ' class="arena-chg"' : "") + "><td>" + esc(k) + "</td><td>" + esc(bp[k]) + "</td><td>" + esc(d[k]) + "</td></tr>";
        });
        h += "</tbody></table>";
      }
    }
    if (!rows.length) return h + '<p class="muted lab-empty">Orderflow arena starting…</p></section>';
    var list = ofShowAll ? rows : rows.slice(0, 10);
    h += '<div class="arena-scroll"><table class="lab-tbl arena-tbl"><thead><tr><th>#</th><th>Bot</th><th>Trades</th><th>Win</th><th>PnL</th><th>Balance</th></tr></thead><tbody>';
    list.forEach(function (r) {
      h += '<tr' + (r.rank === 1 ? ' class="arena-top"' : "") + "><td>" + r.rank + "</td><td><b>#" + esc(r.bot) + "</b>" +
        (r.gen > 1 ? ' <small>g' + esc(r.gen) + "</small>" : "") + '<small class="arena-diff">' + esc(r.diff) + "</small></td><td>" + (r.trades || 0) +
        (r.rebuys ? ' <small>↻' + r.rebuys + "</small>" : "") + (r.open ? '<small class="arena-diff">' + r.open + " open</small>" : "") +
        "</td><td>" + (r.win_rate == null ? "—" : r.win_rate.toFixed(0) + "%") +
        '</td><td class="' + cls(r.pnl_sol) + '">' + sol(r.pnl_sol, true) + "</td><td>" + sol(r.balance) + "</td></tr>";
    });
    h += "</tbody></table></div>";
    if (rows.length > 10) h += '<button type="button" class="lab-sync arena-more" data-ofaall="1">' + (ofShowAll ? "Show top 10" : "Show all " + rows.length) + "</button>";
    var lg = a.log || [];
    if (lg.length) {
      h += '<details class="arena-log"><summary>Orderflow arena log <small>(' + (a.eliminated_total || 0) + ')</small></summary><ul>';
      lg.forEach(function (e) { h += "<li><i>" + ago(e.ts) + "</i> " + esc(e.msg) + "</li>"; });
      h += "</ul></details>";
    }
    return h + "</section>";
  }
  // 🏁 Scalper top 3: the scalper arena keeps running in the background (the Orderflow bots copy Bot #11's settings); the Lab
  // shows only its 3 best bots, each with Copy to Agent and Copy buys (their buys/sells feed the Agent)
  function scalperTop3Card() {
    if (!arena || arena.enabled === false) return "";
    var rows = (arena.leaderboard || []).slice(0, 3), medal = ["🥇", "🥈", "🥉"];
    var h = '<section class="lab-card arena top3"><header class="lab-head"><div class="lab-head-left"><h2>🏁 Scalper top 3</h2>' +
      '<span class="lab-pill">paper only</span></div></header>';
    h += '<p class="lab-note muted">The 3 best of the 16 scalper arena bots (ranked by profit). The arena keeps running and replacing weak bots in the background; only the top 3 are shown.</p>';
    if (!rows.length) return h + '<p class="muted lab-empty">Arena starting…</p></section>';
    rows.forEach(function (r, i) {
      h += '<div class="top3-row" id="lab-arena' + esc(r.bot) + '"><div class="top3-main"><div class="lab-head-left"><b class="top3-nm">' + medal[i] + " Bot #" + esc(r.bot) + (r.gen > 1 ? " <small>g" + esc(r.gen) + "</small>" : "") +
        "</b>" + pnlTag(r.pnl_sol) + "</div>" + statStrip(r, r.balance) + '<small class="arena-diff">' + esc(r.diff) + "</small></div>" +
        '<div class="lab-acts"><button type="button" class="lab-apply" data-arenaapply="1" data-arenaslot="' + esc(r.bot) + '">Copy to Agent</button>' +
        mirrorBtn(Number(r.bot)) + "</div></div>";
      // current entries + recent closed trades, same Open / Recent closed tabs as the other Lab cards
      var d = (arena.top || []).concat(arena.pins || [], arena.pinned ? [arena.pinned] : []).filter(function (x) { return x && Number(x.slot) === Number(r.bot); })[0];
      h += miniTrades("arena" + r.bot, d ? d.open : [], d ? d.recent : []);
    });
    // seats the Agent still copies that dropped out of the top 3: keep their switch so they can be turned off
    var top = rows.map(function (r) { return Number(r.bot); });
    var extra = (data && data.mirror_arena) ? mirrorSeats().filter(function (x) { return top.indexOf(x) < 0; }) : [];
    if (extra.length) {
      h += '<p class="lab-note">Agent is also copying: ' + extra.map(function (x) { return mirrorBtn(x).replace("Copy buys: ON", "#" + x + " Copy buys: ON"); }).join(" ") + "</p>";
    }
    return h + "</section>";
  }

  // long explanations (intro and each card's notes) are hidden until the user taps "Show info"; remembered on this phone
  function notesOn() { try { return localStorage.getItem("ddp_lab_notes") === "1"; } catch (e) { return false; } }
  function render() {
    var root = document.getElementById("labRoot");
    if (!root) return;
    root.classList.toggle("lab-quiet", !notesOn());
    var h = '<div class="lab-top"><h1>🧪 Lab</h1><span class="lab-pill">paper only</span>' +
      '<button type="button" class="lab-notes-btn" data-labnotes="1" aria-pressed="' + (notesOn() ? "true" : "false") + '">' +
      (notesOn() ? "ℹ️ Hide info" : "ℹ️ Show info") + "</button></div>" +
      '<p class="muted lab-intro">📊 Orderflow 1m / 15m / 1h (Bot #11 rules + BUY NOW or copy buy, by coin age), Quality, Alert momentum, Scalper, Copy Trade, Heaters &amp; Early traders with champion/challenger auto-tuning (promotes only &gt;40% WR, PF ≥ 1.2 &amp; ≤35% stale exits after 10 trades). ' +
      "1 SOL each · 0.1 SOL per entry · 1% fee + 3% slippage. Tap Copy to Agent or enable Auto-sync on one trader for your paper agent.</p>";
    if (!data && err) { lastLabHtml = ""; root.innerHTML = h + '<p class="muted">Lab unavailable: ' + esc(err) + "</p>"; return; }
    if (!data) { lastLabHtml = ""; root.innerHTML = h + '<p class="muted">Loading…</p>'; return; }
    if (data.enabled === false) { lastLabHtml = ""; root.innerHTML = h + '<p class="muted">The lab is turned off on this desk (LAB_IN_DESK=0).</p>'; return; }
    var s = data.status || {};
    h += '<p class="muted lab-status">' + (s.last_tick ? "Updated " + ago(s.last_tick) : "Starting…") + " · " + (s.candidates || 0) + " coins scanned" +
      (s.error ? ' · <span class="down">error: ' + esc(s.error) + "</span>" : "") + "</p>";
    // 📊 Orderflow 1m / 15m / 1h first: the lab bots that buy on the Trade screen's BUY NOW call, one per coin-age band
    var trs = data.traders || [];
    var OFT = ["of1m", "of15m", "of1h"];
    h += overviewCard(trs.filter(function (t) { return HIDE_TRADERS.indexOf(t.trader) < 0; }));
    trs.filter(function (t) { return OFT.indexOf(t.trader) >= 0; }).forEach(function (t) { h += traderCard(t); });
    h += ofArenaCard();
    h += scalperTop3Card();
    h += rugGuardCard();
    h += arenaRugCard();
    trs.forEach(function (t) { if (HIDE_TRADERS.indexOf(t.trader) < 0 && OFT.indexOf(t.trader) < 0) h += traderCard(t); });
    if (h === lastLabHtml && root.firstChild) return;    // FPS: same data, keep the DOM (and its images) as is
    lastLabHtml = h;
    root.innerHTML = h;
  }

  function load() {
    var api = DD().api;
    if (!api) return;
    api("/api/lab").then(function (d) { data = d; err = null; render(); }).catch(function (e) { err = e.message || "error"; render(); });
    api("/api/lab/arena").then(function (d) { arena = d; render(); }).catch(function () { arena = null; });
    api("/api/lab/ofarena").then(function (d) { ofarena = d; render(); }).catch(function () { ofarena = null; });
  }
  document.addEventListener("click", function (e) {
    var j = e.target.closest && e.target.closest("[data-labjump]");
    var to = j && document.getElementById(j.dataset.labjump);
    if (to) to.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  function onLab() { return location.hash.replace(/^#/, "") === "lab"; }
  function startTimer() {
    if (timer) return;
    timer = setInterval(function () { if (onLab() && !document.hidden) load(); }, REFRESH_MS);
  }
  window.addEventListener("hashchange", function () { if (onLab()) { render(); load(); startTimer(); } });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && onLab()) load(); });
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("[data-ofabest]")) { ofShowBest = !ofShowBest; render(); return; }
    if (e.target.closest && e.target.closest("[data-ofaall]")) { ofShowAll = !ofShowAll; render(); return; }
    var oc = e.target.closest && e.target.closest("[data-ofaapply]");
    if (oc) {
      var apiO = DD().api;
      if (!apiO || oc.disabled) return;
      oc.disabled = true; oc.textContent = "Copying…";
      apiO("/api/lab/ofarena/apply", { method: "POST", body: JSON.stringify({}) })
        .then(function (r) {
          oc.textContent = "Copied ✓";
          if (DD().toast) DD().toast("Copied Orderflow arena bot #" + r.bot + " to Paper Agent (📊 Orderflow preset, buys on BUY NOW)");
          setTimeout(function () { oc.disabled = false; oc.textContent = "Copy best to Agent"; }, 2500);
        })
        .catch(function (ex) { oc.disabled = false; oc.textContent = "Copy best to Agent"; if (DD().toast) DD().toast("Copy failed: " + (ex.message || "error")); });
      return;
    }
    var bb = e.target.closest && e.target.closest("[data-arenabest]");
    if (bb) { showBest = !showBest; render(); return; }
    var ba = e.target.closest && e.target.closest("[data-arenaall]");
    if (ba) { showAll = !showAll; render(); return; }
    var bc = e.target.closest && e.target.closest("[data-arenaapply]");
    if (bc) {
      var api3 = DD().api;
      if (!api3 || bc.disabled) return;
      bc.disabled = true;
      var slotN = bc.dataset.arenaslot ? Number(bc.dataset.arenaslot) : null, idleTxt = slotN ? "Copy to Agent" : "Copy best to Agent";
      bc.textContent = "Copying…";
      api3("/api/lab/arena/apply", { method: "POST", body: JSON.stringify(slotN ? { slot: slotN } : {}) })
        .then(function (r) {
          bc.textContent = "Copied ✓";
          if (DD().toast) DD().toast("Copied arena bot #" + r.bot + " to Paper Agent");
          setTimeout(function () { bc.disabled = false; bc.textContent = idleTxt; }, 2500);
        })
        .catch(function (ex) {
          bc.disabled = false;
          bc.textContent = idleTxt;
          if (DD().toast) DD().toast("Copy failed: " + (ex.message || "error"));
        });
      return;
    }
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
    if (e.target.closest && e.target.closest("[data-labnotes]")) {
      try { localStorage.setItem("ddp_lab_notes", notesOn() ? "0" : "1"); } catch (ex) {}
      render();
      return;
    }
    var lb = e.target.closest && e.target.closest("[data-labmirrorof]");
    if (lb) {
      var apiL = DD().api, tr = lb.dataset.labmirrorof;
      if (!apiL || lb.disabled) return;
      var curL = labMirrors().slice(), wantL = curL.indexOf(tr) < 0;
      var nextL = wantL ? curL.concat([tr]) : curL.filter(function (x) { return x !== tr; });
      lb.disabled = true;
      apiL("/api/agent/settings", { method: "POST", body: JSON.stringify({ mirror_lab: nextL }) })
        .then(function (r) {
          if (data) data.mirror_lab = (r.cfg && r.cfg.mirror_lab) || nextL;
          render();
          var nm = { of1m: "Orderflow 1m", of15m: "Orderflow 15m", of1h: "Orderflow 1h", arenarug: "Arena #1 + rug", quality: "Quality", momentum: "Alert momentum", scalper: "Scalper", copy: "Copy Trade", heaters: "Heaters", early: "Early" }[tr] || tr;
          if (DD().toast) DD().toast(wantL ? "Copy buys ON for " + nm + ". The Agent now copies its buys and sells instead of scanning. Make sure the Agent is started." : "Copy buys OFF for " + nm);
        })
        .catch(function (ex) { lb.disabled = false; if (DD().toast) DD().toast("Copy buys failed: " + (ex.message || "error")); });
      return;
    }
    var mb = e.target.closest && e.target.closest("[data-labmirror]");
    if (mb) {
      var apiM = DD().api;
      if (!apiM || mb.disabled) return;
      var mslot = Number(mb.dataset.labmirror) || 11;
      var cur = (data && data.mirror_arena) ? mirrorSeats() : [];
      var want = cur.indexOf(mslot) < 0;
      var next = want ? cur.concat([mslot]) : cur.filter(function (x) { return x !== mslot; });
      mb.disabled = true;
      apiM("/api/agent/settings", { method: "POST", body: JSON.stringify(next.length ? { mirror_arena: true, mirror_slot: next[0], mirror_slots: next } : { mirror_arena: false, mirror_slots: [] }) })
        .then(function (r) {
          if (data) { data.mirror_arena = !!(r.cfg && r.cfg.mirror_arena); data.mirror_slot = (r.cfg && r.cfg.mirror_slot) || mslot; data.mirror_slots = (r.cfg && r.cfg.mirror_slots) || next; }
          render();
          if (DD().toast) DD().toast(want ? "Copy buys ON for bot #" + mslot + (next.length > 1 ? " (copying " + next.length + " bots; raise Max open on the Agent so they can all hold)" : "") + ". Make sure the Agent is started." : (next.length ? "Copy buys OFF for bot #" + mslot : "Copy buys OFF"));
        })
        .catch(function (ex) { mb.disabled = false; if (DD().toast) DD().toast("Mirror failed: " + (ex.message || "error")); });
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
