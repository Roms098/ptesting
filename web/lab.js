/* DualDesk — 🧪 Lab tab: the paper trader lab (quality / momentum / scalper, champion + challenger) running inside the
   desk. Read-only: GET /api/lab. PAPER only; it never trades and never touches the agent's settings. */
(function () {
  "use strict";
  var data = null, err = null, timer = null, sub = {};
  var arena = null;
  var ofarena = null, ofShowAll = false, ofShowBest = false;    // 📊 20-bot Orderflow arena
  var feat = null;                                                // 🧬 Feature of the day pair (control vs test)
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
  var ICON = { quality: "🧪", momentum: "📈", scalper: "⚡", copy: "🪞", heaters: "🔥", early: "💎", of1m: "📊", of15m: "📊", of1h: "📊", dip: "🪂", runner: "🚀", grad: "🎓", safe: "🛡", dexlab: "🧬", dexearly: "🌱", dexfinal: "🎯", dexmig: "🚚", fomo: "🔥", fomocrowd: "👥", nextup: "👀", runner2: "🚀", runner3: "🪜", quickdip: "🎣", ofall: "🧭" };
  var ABOUT = {
    dip: "Buys a coin that is up in the last hour but just dropped, once the price turns up again.",
    runner: "Buys strong coins and has no fixed profit target. It sells when the price falls back from its top.",
    grad: "Buys coins that moved from Pump.fun to a real pool a short time ago, while buyers are still strong.",
    safe: "Buys only older coins with a big pool, many holders and no RED rug check. Few trades. It can still lose.",
    dexlab: "Uses the settings from your screenshot: sells half at +36%, the rest at +100% or 15 points under its top, stop loss 18%, 320 min at most. Up to 7 coins. Its settings never change by themselves.",
    dexearly: "The Early page from your screenshots: brand-new coins up to 12 min old. Sells half at +60%, the rest at +160% or 22 points under its top, stop loss 25%, 8 min at most. Very risky coins. Its settings never change by themselves.",
    dexfinal: "The Final stretch page from your screenshots: coins close to leaving Pump.fun. Sells half at +35%, the rest at +90% or 14 points under its top, stop loss 16%, 20 min at most. Its settings never change by themselves.",
    dexmig: "The Migration page from your screenshots: coins that moved to a real pool 2 min to 10 h ago. Sells half at +25%, the rest at +70% or 10 points under its top, stop loss 12%, 45 min at most. Its settings never change by themselves.",
    fomo: "Buys when a crowd suddenly rushes in: price up fast in 5 min, volume at least double its usual, far more buyers than sellers. Starts with +25% profit, 12% stop loss, 10 min at most. It buys late, so it can lose often.",
    fomocrowd: "Buys when 3 or more traders in the FOMO app bought the same coin within 10 min and the rug check is not RED. Starts with +25% profit, 12% stop loss, 15 min at most. It needs your FOMO key. The feed shows only big buys, so it may trade rarely.",
    nextup: "Buys early: when 2 or more other Lab bots are about to buy the same coin and it keeps getting closer to their rules. The rug check must be OK. Starts with +25% profit, 12% stop loss, 15 min at most. The other bots may never buy the coin, so an early buy can lose.",
    runner2: "A test of Runner: same buy rules, stop loss and time limits, always kept the same as Runner's. Only its trailing stop differs: it sells 12% under the top until +60%, then 20% under, and the stop never moves down. So a coin that reached +25% should not end as a loss, unless the price drops too fast. The tight stop can also sell a big winner too early.",
    runner3: "A test of Runner: same buy rules, stop loss and time limits, always kept the same as Runner's. It sells half at +20%, then the rest when the price falls 20% from its top, and never waits below break-even. So a coin that reached +20% should end as a win, unless the price drops too fast. Big winners pay less, because half is already sold.",
    quickdip: "Buys a coin that fell 8 to 25% from its highest price of the last 10 minutes and is turning up again. Starts with +30% profit, 15% stop loss, 10 min at most. In a small test this kind of buy lost less than the others, but it still lost after fees. This bot is here to find out more.",
    ofall: "Uses only order flow and anti-rug checks. It buys when real trades show BUY NOW on the 1m chart while buyers also lead over the last 15 min and the last hour, even without the biggest wallet. Anti-rug: coin at least 1 h old, pool of $15K or more, rug check OK. Sells on SELL NOW once the 15 min turn too, or at +30% profit, 15% stop loss, 60 min. Its settings never change by themselves. Not tested on old prices, so nobody knows yet if it wins."
  };
  var COPY_ONLY = { fomocrowd: "the Agent can't see FOMO traders", nextup: "the Agent can't see how close the other Lab bots are", quickdip: "the Agent can't see a coin's 10-minute high", ofall: "the Agent looks at one order flow timeframe at a time" };
  var REASON = { "of-sell": "SELL NOW (orderflow)", tp: "take profit", half: "sold half", sl: "stop loss", time: "max hold", trail: "trailing stop", "copy-sell": "copy sell", stale: "no price (stale)", rug: "rug", drop: "dropped", retired: "variant retired" };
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
  // Ranking of every bot shown on this tab, best paper PnL first. Bots without trades go last.
  // Tap a row: its details (stats, positions, Copy to Agent, Copy buys) open right under it; tap again to hide them.
  var openBots = {};
  function overviewCard(traders) {
    var rows = traders.map(function (t) {
      return { id: "lab-" + t.trader, nm: (ICON[t.trader] || "🧪") + " " + t.label, st: t.stats || {}, open: (t.open || []).length, on: labMirrors().indexOf(t.trader) >= 0, body: function () { return traderCard(t); } };
    });
    var top = arena && arena.enabled !== false ? (arena.leaderboard || []).filter(function (r, i) { return i < 3 || (arena.pinned && Number(r.bot) === Number(arena.pinned.slot)); }) : [], seats = data.mirror_arena ? mirrorSeats() : [];
    top.forEach(function (r) {
      rows.push({ id: "lab-arena" + r.bot, nm: "🏁 Scalper #" + r.bot, st: r, open: r.open || 0, on: seats.indexOf(Number(r.bot)) >= 0, body: function () { return arenaBotCard(r); } });
    });
    if (data.arena_rug) rows.push({ id: "lab-arenarug", nm: "🏁🛡 Arena #1 + rug", st: data.arena_rug.stats || {}, open: (data.arena_rug.open || []).length, on: labMirrors().indexOf("arenarug") >= 0, body: arenaRugCard });
    // seats the Agent still copies that are not listed above: keep their switch so they can be turned off
    var extra = seats.filter(function (x) { return !top.some(function (r) { return Number(r.bot) === x; }); });
    if (!rows.length && !extra.length) return "";
    rows.sort(function (a, b) { return (!!b.st.trades - !!a.st.trades) || (b.st.pnl_sol || 0) - (a.st.pnl_sol || 0); });
    return '<section class="lab-card lab-over"><h2>Ranking <small class="muted">tap a bot to open or hide it</small></h2>' + rows.map(function (r, i) {
      var on = !!openBots[r.id];
      return '<button type="button" class="lo-row' + (on ? " on" : "") + '" data-labtoggle="' + esc(r.id) + '" aria-expanded="' + on + '"><i>' + (i + 1) + '</i><span class="lo-nm">' + esc(r.nm) + "<small>" +
        (r.st.trades ? r.st.trades + " trades · " + (r.st.win_rate == null ? "—" : Math.round(r.st.win_rate) + "% win") : "no trades yet") +
        (r.open ? " · " + r.open + " open" : "") + (r.on ? ' · <b class="lo-copy">copying</b>' : "") + "</small></span>" + pnlTag(r.st.trades ? r.st.pnl_sol : null) +
        '<span class="lo-arr" aria-hidden="true">▾</span></button>' + (on ? '<div class="lo-body">' + r.body() + "</div>" : "");
    }).join("") + (extra.length ? '<p class="lab-note">Agent is also copying: ' + extra.map(function (x) { return mirrorBtn(x).replace("Copy buys: ON", "#" + x + " Copy buys: ON"); }).join(" ") + "</p>" : "") +
      ((data.left_out || {}).trades ? '<p class="lab-note muted">' + data.left_out.trades + " old rug and no-price sales (" + sol(data.left_out.pnl_sol, true) + ") are left out of the scores. They were sold at the last price seen, which an empty pool can't pay.</p>" : "") + "</section>";
  }

  var NO_TUNE = /^(dex|runner[23]$|ofall$)/;      // fixed settings, or settings that follow another bot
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
      '<div class="lab-acts">' + (COPY_ONLY[t.trader] ? "" : '<button type="button" class="lab-apply" data-labapply="' + esc(t.trader) + '">Copy to Agent</button>' +
      '<button type="button" class="lab-sync' + (isSync ? " on" : "") + '" data-labsync="' + esc(t.trader) + '" aria-pressed="' + (isSync ? "true" : "false") + '" title="Auto-apply newly promoted champions to Paper Agent">' + (isSync ? "Auto-sync: ON" : "Auto-sync") + "</button>") +
      labMirrorBtn(t.trader) + "</div></div></header>";
    if (ABOUT[t.trader]) h += '<p class="lab-about">' + ABOUT[t.trader] + (COPY_ONLY[t.trader] ? " Copy buys follows it exactly. It has no Copy to Agent, because " + COPY_ONLY[t.trader] + ".</p>" : " Copy buys follows it exactly. Copy to Agent is only close, because the Agent does not have all of its rules.</p>");
    h += statStrip(st, t.champion_balance);
    if (t.low_wr && !t.removed) h += '<p class="lab-about"><b class="down">Low win rate</b>: ' + Math.round(st.win_rate) + "% after " + st.trades + " trades. You can remove this bot below.</p>";
    h += '<p class="lab-note muted">Champion stats since it was promoted. ' + (/^(runner[23]|ofall)$/.test(t.trader) ? 'At 0.5 SOL or less it gets 1 SOL again and keeps its settings. ' : NO_TUNE.test(t.trader) ? '' : 'At 0.5 SOL or less it starts again with new settings and 1 SOL. ') + 'All variants of this trader: ' + (all.trades || 0) +
      " trades · " + (all.win_rate == null ? "—" : all.win_rate.toFixed(0) + "%") + ' win · <span class="' + cls(all.pnl_sol) + '">' + sol(all.pnl_sol, true) + "</span></p>";
    var rs = t.exit_reasons || {}, rk = Object.keys(rs).sort(function (a, b) { return rs[b] - rs[a]; });
    var fl = t.trader === "ofall" && (data.status || {}).of_all;
    if (fl) h += '<p class="lab-note muted">Last 3 min: <b>' + fl.checked + "</b> coins checked · <b>" + fl.full_hour + "</b> with a full hour of trades · <b>" + fl.buy + "</b> showing buy.</p>";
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
    h += '<div class="lab-acts lab-del"><button type="button" class="lab-sync" data-labremove="' + esc(t.trader) + '">' + (askDel === t.trader ? "Tap again to remove" : "Remove bot") + "</button></div>";
    return h + "</section>";
  }
  // Bots the owner removed: out of the Ranking, history kept, one tap brings them back
  var askDel = "", askT = 0;
  function removedCard(list) {
    if (!list.length) return "";
    return '<section class="lab-card"><h2>Removed bots</h2>' + list.map(function (t) {
      var n = (t.open || []).length, st = t.stats_all_variants || {};
      return '<p class="lab-about"><b>' + (ICON[t.trader] || "🧪") + " " + esc(t.label) + "</b> · " + (st.trades || 0) + " trades" + (st.win_rate == null ? "" : " · " + Math.round(st.win_rate) + "% win") +
        (n ? " · still selling " + n + (n > 1 ? " coins" : " coin") : "") + '</p><div class="lab-acts"><button type="button" class="lab-sync" data-labback="' + esc(t.trader) + '">Bring back</button>' +
        (labMirrors().indexOf(t.trader) >= 0 ? labMirrorBtn(t.trader) : "") + "</div>";
    }).join("") + "</section>";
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

  // Hidden from the Lab tab on purpose (display only; the simulator still runs them)
  var HIDE_TRADERS = ["quality", "copy"];

  // 📋 Lab report: a verdict per bot that luck can't buy, and one tap to copy all of it as text
  var report = null, reportAll = false;
  function reportCard() {
    var r = report;
    if (!r || !r.bots) return "";
    var c = r.count || {}, rows = r.bots.filter(function (b) { return b.trades; });
    var NAME = { proven: "Proven", "not proven": "Not proven", losing: "Losing" };
    var h = '<section class="lab-card" id="lab-report"><header class="lab-head"><div class="lab-head-left"><h2>📋 Lab report</h2></div></header>' +
      '<p class="lab-about"><b>' + (c.proven || 0) + "</b> proven · <b>" + (c["not proven"] || 0) + "</b> not proven yet · <b>" + (c.losing || 0) + "</b> losing. A high win rate is not enough: big losses can eat many small wins.</p>";
    if (!rows.length) return h + '<p class="muted lab-empty">No closed trades yet.</p></section>';
    h += '<table class="lab-tbl"><thead><tr><th>Bot</th><th>Wins</th><th>Per coin</th></tr></thead><tbody>' + (reportAll ? rows : rows.slice(0, 6)).map(function (b) {
      return "<tr><td>" + esc(b.name) + '<small class="lab-var' + (b.result === "proven" ? " up" : b.result === "losing" ? " down" : "") + '">' + NAME[b.result] + " · " + b.coins + " coins</small></td><td>" + b.win + "%" +
        (b.need == null ? "" : '<small class="lab-var">needs ' + b.need + "%</small>") + '</td><td class="' + cls(b.avg) + '">' + pct(b.avg, true) + "</td></tr>";
    }).join("") + "</tbody></table>";
    if (rows.length > 6) h += '<div class="lab-acts"><button type="button" class="lab-sync" data-labreport="all">' + (reportAll ? "Show fewer" : "Show all " + rows.length) + "</button></div>";
    return h + '<p class="lab-note muted">After fees. "Needs" is the win rate that bot must reach with its own average win and loss. Proven = 50 or more coins and a profit too steady to be luck. Losing = 30 or more coins and a loss too steady to be luck.</p></section>';
  }

  // ⏱ Signal test: bots buy at once; this only compares what coins with and without each signal did later
  function signalCard(w) {
    var RES = { collecting: "Collecting", wins: "Wins", worse: "Worse", "no clear difference": "No clear difference" };
    var val = function (r) { return r.n ? '<b class="' + cls(r.avg) + '">' + pct(r.avg, true) + "</b> <small>" + r.n + "</small>" : "—"; };
    return '<section class="lab-card" id="lab-watch"><header class="lab-head"><div class="lab-head-left"><h2>⏱ Signal test</h2></div><div class="lab-head-right"><span class="lab-champ"><b>' + (w.coins || 0) + "</b> of " + w.need + " coins</span></div></header>" +
      '<p class="lab-about">Bots buy at once. This only takes notes: each coin that passes a bot\'s rules is watched for ' + esc(w.min_s) + " seconds, then its price is checked " + w.check_m + " minutes later. It changes no buys.</p>" +
      '<table class="lab-tbl"><thead><tr><th>Signal</th><th>With it</th><th>Without</th></tr></thead><tbody>' + (w.signals || []).map(function (s) {
        return "<tr><td>" + esc(s.label) + '<small class="lab-var' + (s.result === "wins" ? " up" : s.result === "worse" ? " down" : "") + '">' + esc(RES[s.result] || s.result) + "</small></td><td>" + val(s.yes) + "</td><td>" + val(s.no) + "</td></tr>";
      }).join("") + "</tbody></table>" +
      '<p class="lab-note muted">' + (w.signals || []).map(function (s) { return "<b>" + esc(s.label) + "</b>: " + esc(s.about); }).join(". ") + ". The small number is how many coins. Before fees: a coin must rise about 8% to cover them." +
      (w.lost ? " " + w.lost + " more had no price to check." : "") + "</p></section>";
  }

  // ⏱ Watch before buying: which coins wait now, and what bought and skipped coins did 5 minutes later
  function watchCard() {
    var w = data && data.watch;
    if (!w) return "";
    if (w.mode === "log") return signalCard(w);
    var res = w.result || {}, cell = function (label, r) {
      return "<div><span>" + label + '</span><b class="' + (r && r.n ? cls(r.avg) : "") + '">' + (r && r.n ? pct(r.avg, true) : "—") + "</b><small>" + (r && r.n ? r.n + " coins · " + r.up + "% went up" : "no results yet") + "</small></div>";
    };
    var h = '<section class="lab-card" id="lab-watch"><header class="lab-head"><div class="lab-head-left"><h2>⏱ Watch before buying</h2></div><div class="lab-head-right"><span class="lab-champ">watching <b>' + (w.total || 0) + "</b></span></div></header>" +
      '<p class="lab-about">When a coin passes a bot\'s rules, the bot watches its price for at least ' + esc(w.min_s) + " seconds. It buys once the price holds or rises, and skips the coin if it falls, jumps too fast or loses its pool. Bot #11 and the feature test bots buy at once, as before.</p>" +
      '<div class="lab-stats">' + cell("Bought, " + w.check_m + " min later", res.buy) + cell("Skipped, " + w.check_m + " min later", res.skip) + "</div>";
    if ((w.now || []).length) h += '<table class="lab-tbl"><thead><tr><th>Coin</th><th>Watched</th><th>Move</th><th>Bots</th></tr></thead><tbody>' + w.now.map(function (r) {
      return "<tr><td>" + coin(r.mint, r.symbol) + "</td><td>" + r.age_s + 's</td><td class="' + cls(r.move_pct) + '">' + pct(r.move_pct, true) + "</td><td>" + r.bots + "</td></tr>";
    }).join("") + "</tbody></table>";
    return h + '<p class="lab-note muted">The watch helps only if bought coins do better than skipped ones. Wait for 50 or more of each. Fees are not taken off here.</p></section>';
  }

  // 🛡 Rug guard: what the Lab does AFTER a buy when a coin starts to rug (exits at the first sign, then bans the coin for every bot)
  function rugGuardCard() {
    var g = data && data.rug_guard;
    if (!g) return "";
    var r = g.rules || {};
    var h = '<section class="lab-card"><header class="lab-head"><div class="lab-head-left"><h2>🛡 Rug guard (after buy)</h2></div>' +
      '<div class="lab-head-right"><span class="lab-champ">' + (g.enabled ? "<b>ON</b>" : "OFF") + "</span></div></header>" +
      '<label class="ag-toggle"><span>Sell at the first rug signs<br><small class="muted">For all Lab bots. Developer bans before a buy stay on either way.</small></span>' +
      '<input type="checkbox" data-labrugguard="1"' + (g.enabled ? " checked" : "") + "></label>";
    h += '<div class="lab-stats"><div><span>Guard exits</span><b>' + (g.guard_exits || 0) + "</b></div>" +
      '<div><span>Rug losses</span><b class="' + ((g.rug_losses || 0) ? "down" : "") + '">' + (g.rug_losses || 0) + "</b></div>" +
      '<div><span>Banned coins</span><b>' + (g.banned || 0) + "</b></div>" +
      '<div><span>Dev bans</span><b>' + (g.dev_bans || 0) + "</b></div>" +
      '<div><span>New-wallet bans</span><b>' + (g.fresh_bans || 0) + "</b></div></div>";
    h += '<p class="lab-note muted">' + (g.enabled ? "Sells" : "When on, it sells") + ' everything at once when, after a buy: liquidity falls ' + esc(r.liq_drop_pct) + "% · market cap drops " + esc(r.dump_pct) +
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
  // 🏁 One of the 3 best scalper arena bots (shown in the Ranking). The arena keeps running all 16 in the background; the
  // Orderflow bots copy Bot #11's settings, and these bots' buys / sells feed the Agent through Copy buys
  function arenaBotCard(r) {
    var d = (arena.top || []).concat(arena.pins || [], arena.pinned ? [arena.pinned] : []).filter(function (x) { return x && Number(x.slot) === Number(r.bot); })[0];
    return '<section class="lab-card"><div class="lab-acts"><button type="button" class="lab-apply" data-arenaapply="1" data-arenaslot="' + esc(r.bot) + '">Copy to Agent</button>' +
      mirrorBtn(Number(r.bot)) + "</div>" + statStrip(r, r.balance) + '<small class="arena-diff">' + esc(r.diff) + "</small>" +
      miniTrades("arena" + r.bot, d ? d.open : [], d ? d.recent : []) + "</section>";
  }

  // 🧬 Feature of the day: 2 bots on a frozen copy of bot #11; the test bot adds one feature of the Agent's own strategy per day
  function featLine(name, b) {
    if (!b) return "";
    return '<div class="arena-round"><b>' + name + "</b> · " + (b.trades || 0) + " trades · " +
      (b.win_rate == null ? "—" : b.win_rate.toFixed(0) + "% win") + ' · <span class="' + cls(b.pnl_sol) + '">' + sol(b.pnl_sol, true) + "</span>" +
      " · " + (b.open || 0) + " open</div>";
  }
  function featVerdict(c, t) {
    if (!c || !t) return "";
    if ((c.trades || 0) < 30 || (t.trades || 0) < 30) return "too few trades";
    var better = (t.pnl_sol || 0) > (c.pnl_sol || 0) && (t.win_rate || 0) >= (c.win_rate || 0);
    return better ? "✅ helped" : "❌ didn't help";
  }
  function featCard() {
    var f = feat;
    if (!f || f.enabled === false) return "";
    var bots = f.bots || {};
    var h = '<section class="lab-card arena featcard"><header class="lab-head"><div class="lab-head-left"><h2>🧬 Feature of the day</h2>' +
      '<span class="lab-pill">paper only</span></div><div class="lab-head-right"><span class="lab-champ">' + esc(f.day) + "</span></div></header>";
    h += '<div class="arena-best"><b>' + esc(f.label) + "</b> · " + esc(f.about) + "</div>";
    h += '<p class="lab-note muted">Two bots, 1 SOL each, on a frozen copy of bot #11 (' + esc(f.base) + "). The test bot adds today's feature. " +
      "Both restart at " + esc(f.switch_hour) + ":00 Manila when the feature changes. A day counts with 30+ trades on each bot: the feature helped when the test bot made more and its win rate was not lower.</p>";
    h += featLine("Control", bots.control) + featLine("Test", bots.test);
    if (f.next && f.next.length) h += '<div class="arena-round muted">Next: ' + f.next.map(function (n) { return esc(n.label); }).join(" → ") + "</div>";
    var hist = f.history || [];
    if (hist.length) {
      h += '<table class="lab-tbl"><thead><tr><th>Day</th><th>Feature</th><th>Control</th><th>Test</th><th></th></tr></thead><tbody>';
      hist.forEach(function (r) {
        var c = r.control || {}, t = r.test || {};
        h += "<tr><td>" + esc((r.day || "").slice(5)) + "</td><td>" + esc(r.label) + "</td>" +
          '<td class="' + cls(c.pnl_sol) + '">' + sol(c.pnl_sol, true) + "<br><small>" + (c.trades || 0) + " · " + (c.win_rate == null ? "—" : c.win_rate.toFixed(0) + "%") + "</small></td>" +
          '<td class="' + cls(t.pnl_sol) + '">' + sol(t.pnl_sol, true) + "<br><small>" + (t.trades || 0) + " · " + (t.win_rate == null ? "—" : t.win_rate.toFixed(0) + "%") + "</small></td>" +
          "<td>" + featVerdict(r.control, r.test) + "</td></tr>";
      });
      h += "</tbody></table>";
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
      '<p class="muted lab-intro">📊 Orderflow 1m / 15m / 1h (Bot #11 rules + BUY NOW or copy buy, by coin age), Quality, Alert momentum, Scalper, Copy Trade, Heaters, Early, Dip Bounce, Runner, New Graduate, Safe and Slow &amp; Dex and FOMO traders with champion/challenger auto-tuning (promotes only &gt;40% WR, PF ≥ 1.2 &amp; ≤35% stale exits after 10 trades). ' +
      "1 SOL each · 0.1 SOL per entry · 1% fee + 3% slippage. Tap Copy to Agent or enable Auto-sync on one trader for your paper agent.</p>";
    if (!data && err) { lastLabHtml = ""; root.innerHTML = h + '<p class="muted">Lab unavailable: ' + esc(err) + "</p>"; return; }
    if (!data) { lastLabHtml = ""; root.innerHTML = h + '<p class="muted">Loading…</p>'; return; }
    if (data.enabled === false) { lastLabHtml = ""; root.innerHTML = h + '<p class="muted">The lab is turned off on this desk (LAB_IN_DESK=0).</p>'; return; }
    var s = data.status || {};
    h += '<p class="muted lab-status">' + (s.last_tick ? "Updated " + ago(s.last_tick) : "Starting…") + " · " + (s.candidates || 0) + " coins scanned" +
      (s.error ? ' · <span class="down">error: ' + esc(s.error) + "</span>" : "") + "</p>";
    var shown = (data.traders || []).filter(function (t) { return HIDE_TRADERS.indexOf(t.trader) < 0; });
    if (report && report.text) h += '<div class="lab-acts"><button type="button" class="lab-apply" data-labreport="copy">📋 Copy report</button></div>';
    h += overviewCard(shown.filter(function (t) { return !t.removed; }));
    h += reportCard();
    h += removedCard(shown.filter(function (t) { return t.removed; }));
    h += featCard();
    h += ofArenaCard();
    h += watchCard();
    h += rugGuardCard();
    if (h === lastLabHtml && root.firstChild) return;    // FPS: same data, keep the DOM (and its images) as is
    lastLabHtml = h;
    root.innerHTML = h;
  }

  function load() {
    var api = DD().api;
    if (!api) return;
    api("/api/lab").then(function (d) { data = d; err = null; render(); }).catch(function (e) { err = e.message || "error"; render(); });
    if (!report || Date.now() / 1000 - (report.now || 0) > 300) api("/api/lab/report").then(function (d) { report = d; render(); }).catch(function () {});
    api("/api/lab/arena").then(function (d) { arena = d; render(); }).catch(function () { arena = null; });
    api("/api/lab/ofarena").then(function (d) { ofarena = d; render(); }).catch(function () { ofarena = null; });
    api("/api/lab/featuretest").then(function (d) { feat = d; render(); }).catch(function () { feat = null; });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-labreport]"), say = function (m) { if (DD().toast) DD().toast(m); };
    if (!b || !report) return;
    if (b.dataset.labreport === "all") { reportAll = !reportAll; render(); return; }
    (navigator.clipboard ? navigator.clipboard.writeText(report.text) : Promise.reject()).then(function () { say("Report copied. Paste it in your chat with Claude."); }, function () { say("Copy failed. Take a screenshot instead."); });
  });
  document.addEventListener("click", function (e) {
    var j = e.target.closest && e.target.closest("[data-labtoggle]");
    if (!j) return;
    openBots[j.dataset.labtoggle] = !openBots[j.dataset.labtoggle];
    render();
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-labremove],[data-labback]");
    if (!b || b.disabled) return;
    var back = b.dataset.labback, tr = back || b.dataset.labremove, say = function (m) { if (DD().toast) DD().toast(m); };
    clearTimeout(askT);
    if (!back && askDel !== tr) {
      askDel = tr; askT = setTimeout(function () { askDel = ""; render(); }, 6000);
      render();
      return;
    }
    askDel = ""; b.disabled = true;
    DD().api("/api/lab/bot", { method: "POST", body: JSON.stringify({ trader: tr, on: !!back }) }).then(function (r) {
      (data.traders || []).forEach(function (t) { if (t.trader === tr) t.removed = !r.on; });
      render();
      say(r.on ? r.label + " is back. It buys again from now." : r.label + " removed. It stops buying and still sells the coins it holds.");
    }).catch(function (ex) { b.disabled = false; render(); say("Not changed: " + (ex.message || "error")); });
  });
  // 🛡 Rug guard switch: one setting for every Lab bot, saved on the desk
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (!t || !t.dataset || !t.dataset.labrugguard) return;
    var on = t.checked, say = function (m) { if (DD().toast) DD().toast(m); };
    var show = function (v) { if (data && data.rug_guard) data.rug_guard.enabled = v; render(); };
    t.disabled = true;
    DD().api("/api/lab/rugguard", { method: "POST", body: JSON.stringify({ on: on }) }).then(function (r) {
      show(r.enabled);
      say(r.enabled ? "Rug guard ON. Lab bots sell at the first rug signs." : "Rug guard OFF. Lab bots use only their normal sell rules.");
    }).catch(function (ex) { show(!on); say("Rug guard not changed: " + (ex.message || "error")); });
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
    var cp = e.target.closest && e.target.closest("[data-labapply],[data-arenaapply],[data-ofaapply]");
    if (cp) {
      var apiC = DD().api, ds = cp.dataset, slotN = Number(ds.arenaslot) || null, idle = cp.textContent;
      if (!apiC || !window.DDAgent || cp.disabled) return;
      var back = function () { cp.disabled = false; cp.textContent = idle; };
      cp.disabled = true;
      window.DDAgent.swap("Copy this bot to your Agent", false, function () {
        var url = ds.labapply ? "/api/lab/apply" : ds.ofaapply ? "/api/lab/ofarena/apply" : "/api/lab/arena/apply";
        return apiC(url, { method: "POST", body: JSON.stringify(ds.labapply ? { trader: ds.labapply } : slotN ? { slot: slotN } : {}) }).then(function (r) {
          return ds.labapply ? "Copied " + (r.label || ds.labapply) + " #" + r.pid + " to Paper Agent"
            : ds.ofaapply ? "Copied Orderflow arena bot #" + r.bot + " to Paper Agent (📊 Orderflow preset, buys on BUY NOW)"
            : "Copied arena bot #" + r.bot + " to Paper Agent";
        });
      }).then(function (done) {
        if (!done) return back();
        cp.textContent = "Copied ✓";
        setTimeout(back, 2500);
      }).catch(function (ex) { back(); if (DD().toast) DD().toast("Copy failed: " + (ex.message || "error"), "bad"); });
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
          var nm = { of1m: "Orderflow 1m", of15m: "Orderflow 15m", of1h: "Orderflow 1h", arenarug: "Arena #1 + rug", quality: "Quality", momentum: "Alert momentum", scalper: "Scalper", copy: "Copy Trade", heaters: "Heaters", early: "Early", dip: "Dip Bounce", runner: "Runner", grad: "New Graduate", safe: "Safe & Slow", dexlab: "DexLab", dexearly: "Dex Early", dexfinal: "Dex Final", dexmig: "Dex Migration", fomo: "FOMO", fomocrowd: "FOMO Crowd", nextup: "Next Up", runner2: "Runner 2", runner3: "Runner 3", quickdip: "Quick Dip", ofall: "Orderflow 1m+15m+1h" }[tr] || tr;
          if (DD().toast) DD().toast(wantL ? "Copy buys ON for " + nm + ". The Agent copies its next buys and sells" + (r.cfg && r.cfg.guide_on ? " and keeps looking for GMGN Guide coins" : " instead of scanning") + ". Make sure the Agent is started." : "Copy buys OFF for " + nm);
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
