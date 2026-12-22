/* DualDesk — 🧠 Agent Skills tab: every check the bots use, run on one coin (app/skills.py). Reads only, never buys. */
(function () {
  "use strict";
  // The skills on gmgn.ai/ai (owner's video, 2026-12-22): [icon, name, group, status, what you get here, where].
  // Status: check = the box on top runs it; desk = another tab does it; part = only partly; key = needs GMGN or a paid key;
  // real = real money, never on this paper desk; chain = not Solana.
  var GROUPS = ["All", "In my desk", "Trading", "Data", "Monitor", "News", "Cooking"];
  var ST = { check: "Check a coin", desk: "In your desk", part: "Partly", key: "Needs a key", real: "Real money", chain: "Not Solana" };
  var NOKEY = "GMGN's own data. Its free key asked for a $100 balance.", REAL = "Launches a real coin with real money. Never on this desk.";
  var MARKET = [
    ["🔥", "5-Min Trending", "Data", "desk", "Heaters and Trending on Pulse show what is hot now.", "pulse"],
    ["🌶️", "Cross-Chain Hot List", "Data", "part", "Solana only: Trending and Gainers on Discover.", "discover"],
    ["🛒", "Buy by Token Name", "Trading", "check", "Finds the real coin among copies, then checks it. No order is placed."],
    ["🏆", "Pump.fun Trending", "Data", "part", "Trending shows all Solana coins, not only Pump.fun.", "pulse"],
    ["🔬", "Token Due-Diligence", "Data", "check", "All checks on one coin with a clear result."],
    ["🧭", "Wallet Analysis", "Data", "part", "Win rate, profit, bots and one lucky win are checked. Copy delay is not.", "agent"],
    ["🪪", "Token Basic Info", "Data", "check", "Market cap, liquidity, volume and age."],
    ["🕯️", "Chart Pattern Reading", "Data", "check", "Names the pattern and scores it 0 to 100."],
    ["🔨", "Dev Score", "Data", "part", "Shows how the dev's other coins ended. No 0 to 100 score.", "check"],
    ["🌱", "Pump.fun New", "Data", "desk", "New column on Pulse.", "pulse"],
    ["🌡️", "Hot Searches", "Data", "key", NOKEY],
    ["🍀", "Bankr New Tokens", "Data", "chain", "Bankr is on Base."],
    ["🌿", "Fourmeme New Tokens", "Data", "chain", "Fourmeme is on BSC."],
    ["🐣", "Newly Created Tokens", "Data", "desk", "New column on Pulse.", "pulse"],
    ["👑", "KOL-Bought New Tokens", "Data", "key", NOKEY],
    ["🎓", "Migrated Tokens", "Data", "desk", "Migrated column on Pulse.", "pulse"],
    ["🔍", "Migrated, Filtered", "Data", "desk", "Use the filter button on the Migrated column.", "pulse"],
    ["🌗", "Near Completion", "Data", "desk", "Final Stretch column on Pulse.", "pulse"],
    ["🛡️", "Token Security Check", "Data", "check", "Mint, freeze, liquidity lock, top holders, rug signs."],
    ["📊", "Token Kline Data", "Data", "desk", "The chart on every coin page.", "trade"],
    ["🧐", "Dev Info Analysis", "Data", "check", "What the dev holds and whether they sold."],
    ["💧", "Liquidity Pool Analysis", "Data", "part", "Liquidity and its lock, not every pool.", "check"],
    ["👥", "Top 100 Holders", "Data", "part", "The biggest 25 holders on every coin page.", "trade"],
    ["🥇", "Top 100 Traders", "Data", "key", "Best traders of one coin: " + NOKEY],
    ["👨‍🍳", "Dev Created Tokens", "Data", "part", "A count: made, graduated, dead.", "check"],
    ["🧠", "Smart Money Holders", "Data", "part", "Only the wallets you track.", "check"],
    ["🌟", "KOL Holders Analysis", "Data", "key", NOKEY],
    ["💵", "Wallet P&L Stats", "Data", "desk", "Agent, Traders: profit and win rate per wallet.", "agent"],
    ["💎", "Wallet Holdings", "Data", "key", NOKEY],
    ["📝", "Wallet Trade History", "Data", "part", "Recent trades of the wallets you track.", "agent"],
    ["🪙", "Wallet Token Balance", "Data", "key", NOKEY],
    ["⚖️", "Wallet Copy Trade Score", "Data", "part", "A quality score per wallet, without copy delay.", "agent"],
    ["🧮", "Wallet Address Score", "Data", "desk", "Score 0 to 100 on every tracked wallet.", "agent"],
    ["⚡", "Market Buy", "Trading", "desk", "On paper, with play money.", "trade"],
    ["💸", "Market Sell", "Trading", "desk", "On paper, with play money.", "trade"],
    ["🔱", "Multi-Wallet Buy", "Trading", "real", "Buys from many real wallets. Never on this desk."],
    ["⛽", "Real-Time Gas", "Trading", "key", NOKEY + " Paper trades need no gas."],
    ["⏳", "Limit Buy", "Trading", "real", "GMGN's places a real order. The desk has no paper version yet."],
    ["🤖", "Limit Buy with TP/SL", "Trading", "real", "GMGN's places a real order. The desk has no paper version yet."],
    ["🎯", "Limit Sell", "Trading", "part", "The Agent's take profit does this on paper.", "agent"],
    ["🦺", "Buy with TP/SL", "Trading", "desk", "Every Agent trade has take profit and stop loss, on paper.", "agent"],
    ["📈", "Trailing Take Profit", "Trading", "part", "The Agent's trailing stop follows the price up, on paper.", "agent"],
    ["📉", "Trailing Stop Loss", "Trading", "desk", "The Agent's trailing stop, on paper.", "agent"],
    ["📋", "Query Open Orders", "Trading", "part", "Open positions, on paper. There are no waiting orders.", "portfolio"],
    ["⛔", "Cancel Strategy Order", "Trading", "real", "For real GMGN orders only."],
    ["❤️", "Tracked Wallets", "Monitor", "desk", "Buys and sells of the wallets you track.", "agent"],
    ["📡", "KOL Trades", "Monitor", "key", NOKEY],
    ["👁️", "Smart Money Trades", "Monitor", "part", "Only the wallets you track, not all of GMGN's.", "agent"],
    ["📣", "KOL Call Signal", "Monitor", "key", NOKEY],
    ["⭐", "Query Watchlist", "Monitor", "key", "Reads the watchlist of a GMGN account."],
    ["🔔", "Scan Watchlist", "Monitor", "key", "Reads the watchlist of a GMGN account."],
    ["🎁", "Pump Claim Signal", "Monitor", "key", NOKEY],
    ["💰", "Smart Money Buy Signal", "Monitor", "part", "Vega posts in Chat when your tracked wallets buy.", "chat"],
    ["💹", "Price Surge Signal", "Monitor", "desk", "Heaters on Pulse.", "pulse"],
    ["🚀", "Price Surge, Solana", "Monitor", "desk", "Heaters on Pulse.", "pulse"],
    ["🚨", "Smart Money Exit", "Monitor", "part", "Vega votes EXIT when tracked wallets sell a coin you hold.", "chat"],
    ["🕊️", "OpenTwitter", "News", "key", "Reading X posts needs its own key."],
    ["📰", "OpenNews", "News", "key", "News feed with its own key."],
    ["🐦", "Twitter Following Posts", "News", "key", "Reading X posts needs its own key."],
    ["🗂️", "Launchpad Stats", "Cooking", "key", NOKEY],
    ["💊", "Launch on Pump.fun", "Cooking", "real", REAL],
    ["🧤", "Launch on FourMeme", "Cooking", "real", REAL],
    ["📶", "Launch on Clanker", "Cooking", "real", REAL],
    ["🧾", "Launch Tax Token, FourMeme", "Cooking", "real", REAL],
    ["🔄", "Launch on Pump.fun, second type", "Cooking", "real", REAL],
    ["🏷️", "Launch Tax Token, Flap", "Cooking", "real", REAL]
  ];
  var group = "All";
  var MINE = { check: 1, desk: 1, part: 1 };
  function market() {
    var rows = MARKET.filter(function (m) { return group === "All" || (group === "In my desk" ? MINE[m[3]] : m[2] === group); });
    return '<h2>Skills market</h2><p class="muted">The skills from GMGN, and what your desk does for each one.</p><div class="sk-tabs">' + GROUPS.map(function (g) {
      return '<button type="button" data-skg="' + g + '" aria-pressed="' + (g === group) + '">' + g + "</button>";
    }).join("") + '</div><p class="muted">' + rows.length + " skills</p>" + '<div class="sk-grid">' + rows.map(function (m) {
      var go = m[3] === "check" ? "check" : m[5];
      return '<div class="sk-card"><div class="sk-top"><b><span aria-hidden="true">' + m[0] + "</span> " + esc(m[1]) + '</b><span class="sk-m s-' + m[3] + '">' + ST[m[3]] + "</span></div><p>" + esc(m[4]) + "</p>" +
        (go === "check" ? '<button type="button" class="sk-go" data-skbox>Check a coin</button>' : go ? '<button type="button" class="sk-go" data-go="' + go + '">Open ' + cap(go) + "</button>" : "") + "</div>";
    }).join("") + "</div>";
  }
  var list = [], res = null, busy = false, err = "", last = "";
  function DD() { return window.DD || {}; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function on() { return location.hash.replace(/^#/, "") === "skills"; }
  function usd(v) { return v == null ? "?" : "$" + (v >= 1e9 ? (v / 1e9).toFixed(1) + "B" : v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? Math.round(v / 1e3) + "K" : Math.round(v)); }
  function age(ms) { if (!ms) return "?"; var h = (Date.now() - ms) / 36e5; return h < 1 ? Math.round(h * 60) + "m" : h < 48 ? Math.round(h) + "h" : Math.round(h / 24) + "d"; }
  function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }
  function nameOf(id) { var s = list.filter(function (x) { return x.id === id; })[0]; return s ? s.name.toLowerCase() : id; }
  var MARK = { ok: "Good", bad: "Bad", meh: "Neutral", unknown: "Not known" };
  var V = { ok: ["LOOKS OK", "No skill found a problem. This is not a promise that it goes up."], skip: ["SKIP", "Problem in: "], wait: ["WAIT", "Not known yet: "] };
  function coinLine(c) { return "MC " + usd(c.mc) + " · Liq " + usd(c.liq) + " · 24h vol " + usd(c.vol) + " · Age " + age(c.created_ms); }
  function pick(c) {
    return '<button type="button" class="sk-pick" data-skq="' + esc(c.mint) + '"><b>$' + esc(c.symbol) + "</b> <small>" + esc(c.mint.slice(0, 4) + "…" + c.mint.slice(-4)) + "</small><span>" + esc(coinLine(c)) + "</span></button>";
  }
  function top() {
    if (busy) return '<p class="muted" role="status">Checking ' + esc(last) + "…</p>";
    if (err) return '<p class="sk-err" role="alert">' + esc(err) + "</p>";
    if (!res) return "";
    if (res.state === "none") return '<p class="sk-err">No Solana coin found for ' + esc(last) + ". Check the name, or paste its address.</p>";
    if (res.state === "choose") return "<p>" + res.n + " coins use this name and none is clearly the real one. Pick yours:</p>" + res.rows.map(pick).join("");
    var v = V[res.verdict], c = res.coin, ids = res.verdict === "skip" ? res.bad : res.missing;
    return '<div class="sk-res ' + esc(res.verdict) + '"><div class="sk-top"><b>$' + esc(c.symbol) + '</b><span class="sk-v">' + v[0] + "</span></div>" +
      "<p>" + esc(coinLine(c)) + "</p>" + (res.note ? "<p>" + esc(res.note) + "</p>" : "") +
      "<p>" + esc(v[1] + (res.verdict === "ok" ? "" : ids.map(nameOf).join(", ") + ".")) + "</p>" +
      '<button type="button" class="sk-open" data-open="' + esc(c.mint) + '">Open coin</button></div>';
  }
  function card(s) {
    var r = !busy && res && res.state === "ok" ? res.rows.filter(function (x) { return x.id === s.id; })[0] : null;
    return '<div class="sk-card"><div class="sk-top"><b>' + esc(s.name) + "</b><small>" + esc(cap(s.bot)) + "</small>" +
      (r ? '<span class="sk-m ' + esc(r.state) + '">' + MARK[r.state] + "</span>" : "") + "</div><p>" + esc(r ? r.text : s.about) + "</p>" +
      (r && r.of ? "<p>The bigger one:</p>" + pick(r.of) : "") + "</div>";
  }
  function paint() {
    var o = document.getElementById("skillsOut"); if (!o) return;
    o.innerHTML = top() + (!busy && res && res.state === "ok" ? list.map(card).join("") : "") + market();
  }
  function check(q) {
    q = String(q || "").trim(); if (!q || busy) return;
    last = q.length > 20 ? q.slice(0, 4) + "…" + q.slice(-4) : q; busy = true; err = ""; res = null; paint();
    DD().api("/api/skills/check?q=" + encodeURIComponent(q)).then(function (d) { res = d; })
      .catch(function (e) { err = e.message || "The check failed. Try again."; }).then(function () { busy = false; paint(); });
  }
  function build() {
    var root = document.getElementById("skillsRoot"); if (!root || root.dataset.ready) return;
    root.dataset.ready = "1";
    root.innerHTML = '<h1>Agent Skills</h1><p class="muted">The checks your bots use when they vote. Type a coin to run them all. It only checks, it never buys.</p>' +
      '<form class="sk-form" id="skillsForm"><label class="sr" for="skillsQ">Coin name or address</label>' +
      '<input id="skillsQ" type="text" maxlength="64" placeholder="Coin name or address" autocomplete="off" autocapitalize="off" enterkeyhint="search"><button type="submit">Check</button></form><div id="skillsOut"></div>';
    document.getElementById("skillsForm").addEventListener("submit", function (e) { e.preventDefault(); check(document.getElementById("skillsQ").value); });
    root.addEventListener("click", function (e) {
      var g = e.target.closest("[data-skg]"); if (g) { group = g.dataset.skg; paint(); return; }
      if (e.target.closest("[data-skbox]")) { var i = document.getElementById("skillsQ"); i.scrollIntoView({ block: "center" }); i.focus(); return; }
      var b = e.target.closest("[data-skq]"); if (!b) return;
      document.getElementById("skillsQ").value = b.dataset.skq; check(b.dataset.skq);
    });
    paint();
  }
  function open() {
    if (!on()) return;
    build();
    if (!list.length && DD().api) DD().api("/api/skills").then(function (d) { list = d.skills || []; paint(); }).catch(function (e) { err = e.message; paint(); });
  }
  window.addEventListener("hashchange", open);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", open); else open();
})();
