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
    ["🔨", "Dev Score", "Data", "check", "Conduct and power, 0 to 100, from the dev's newest trades. Pump.fun coins only."],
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
  // Prompts for an outside AI that has GMGN's tool and the owner's own key. OWN = GMGN's words, pasted by the owner. The others use the same
  // layout with the commands from GMGN's public guide. Skills that spend real money have none on purpose.
  var OWN = {
    "Buy by Token Name": ["gmgn-cli market search -q <token_name> --order-by weight", "-q (token name, symbol, or contract address), --order-by weight (rank by weighted relevance and drop honeypots), --chain (optional, scope to one chain). Once a single contract is locked, run gmgn-cli token info, gmgn-cli token security and gmgn-cli gas-price, then show me the order card. Never place the order without my explicit confirmation."],
    "Dev Score": ["gmgn-cli token info --chain sol --address <token_address>\ngmgn-cli portfolio created-tokens --chain sol --wallet <dev_wallet_address> --order-by token_ath_mc\ngmgn-cli portfolio activity --chain sol --wallet <dev_wallet_address>", "--wallet (creator address; when you only have the token address, take the creator address from token info first), --order-by (market_cap / token_ath_mc), --chain (chain)"]
  };
  var T = " --chain sol --address <token_address>", W = " --chain sol --wallet <wallet_address>", G = "gmgn-cli ", TR = "market trenches --chain ";
  var CMD = {
    "5-Min Trending": "market trending --chain sol --interval 5m --order-by volume --limit 50",
    "Cross-Chain Hot List": "market trending --chain sol --interval 24h --limit 100|market trending --chain bsc --interval 24h --limit 100|market trending --chain base --interval 24h --limit 100",
    "Pump.fun Trending": "market trending --chain sol --interval 1h --platform Pump.fun --order-by volume --limit 20",
    "Token Due-Diligence": "token info" + T + "|token security" + T + "|market kline" + T + " --resolution 15m",
    "Wallet Analysis": "portfolio stats" + W + " --period 7d|portfolio activity" + W + "|portfolio holdings" + W,
    "Token Basic Info": "token info" + T, "Chart Pattern Reading": "market kline" + T + " --resolution 15m",
    "Pump.fun New": TR + "sol --type new_creation --launchpad-platform Pump.fun", "Hot Searches": "market hot-searches --chain sol --interval 5m",
    "Bankr New Tokens": TR + "base --type new_creation --launchpad-platform bankr", "Fourmeme New Tokens": TR + "bsc --type new_creation --launchpad-platform fourmeme",
    "Newly Created Tokens": TR + "sol --type new_creation", "KOL-Bought New Tokens": TR + "sol --type new_creation --min-renowned-count 1",
    "Migrated Tokens": TR + "sol --type completed", "Migrated, Filtered": TR + "sol --type completed --filter-preset safe", "Near Completion": TR + "sol --type near_completion",
    "Token Security Check": "token security" + T, "Token Kline Data": "market kline" + T + " --resolution 1h", "Dev Info Analysis": "token info" + T + "|token holders" + T + " --tag dev",
    "Liquidity Pool Analysis": "token pool" + T, "Top 100 Holders": "token holders" + T + " --limit 100", "Top 100 Traders": "token traders" + T + " --limit 100",
    "Dev Created Tokens": "portfolio created-tokens" + W, "Smart Money Holders": "token holders" + T + " --tag smart_degen", "KOL Holders Analysis": "token holders" + T + " --tag renowned",
    "Wallet P&L Stats": "portfolio stats" + W + " --period 30d", "Wallet Holdings": "portfolio holdings" + W, "Wallet Trade History": "portfolio activity" + W,
    "Wallet Token Balance": "portfolio token-balance" + W + " --token <token_address>", "Wallet Copy Trade Score": "portfolio stats" + W + " --period 30d|portfolio activity" + W,
    "Wallet Address Score": "portfolio stats" + W + " --period 30d|portfolio created-tokens" + W, "Real-Time Gas": "gas-price --chain sol",
    "Tracked Wallets": "track follow-wallet --chain sol", "KOL Trades": "track kol --chain sol --limit 10", "Smart Money Trades": "track smartmoney --chain sol --limit 10",
    "KOL Call Signal": "callout global --chain sol --only-kol", "Query Watchlist": "track follow-tokens" + W, "Scan Watchlist": "track follow-tokens" + W + "|token security" + T,
    "Pump Claim Signal": "market signal --chain sol --signal-type 18", "Smart Money Buy Signal": "market signal --chain sol --signal-type 12",
    "Price Surge Signal": "market signal --chain sol --signal-type 6", "Price Surge, Solana": "market signal --chain sol --signal-type 6",
    "Smart Money Exit": "track smartmoney --chain sol --side sell --limit 10", "Launchpad Stats": "cooking stats"
  };
  // Lines the desk's own Chat answers (app/chat.py). NAME is swapped for the coin.
  var SAY = {
    "Buy by Token Name": ["Is $NAME the real one?", "Should I buy $NAME"], "Token Due-Diligence": ["Should I buy $NAME"], "Token Security Check": ["Is $NAME safe?"],
    "Chart Pattern Reading": ["Chart $NAME"], "Dev Score": ["Score the dev behind $NAME. Is the next launch safe to buy?", "Has the dev of $NAME dumped on holders before?"],
    "Query Open Orders": ["my open positions"]
  };
  function prompt(name) {
    var p = OWN[name], c = p ? p[0] : CMD[name] && CMD[name].split("|").map(function (x) { return G + x; }).join("\n"); if (!c) return "";
    var f = "```", many = c.indexOf("\n") > 0;
    return "Learn the " + name + (name === "Buy by Token Name" ? " (Copycat & Risk Check)" : "") + " skill.\n\nFirst, install the GMGN Skill:\n" + f + "\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n" + f +
      "\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command" + (many ? "s" : "") + ":\n" +
      f + "\n" + c + "\n" + f + (p ? "\nKey parameters: " + p[1] : "\nOnly read data. Never place an order.");
  }
  function extras(m) {
    var say = (SAY[m[1]] || []).map(function (x) { return '<button type="button" class="sk-say" data-sksay="' + esc(x) + '">💬 ' + esc(x) + "</button>"; }).join(""), p = prompt(m[1]);
    return (say ? '<p class="muted">Just say in Chat:</p>' + say : "") +
      (p ? '<details class="sk-pr"><summary>Prompt</summary><p class="muted">' + (OWN[m[1]] ? "GMGN's own prompt." : "Same layout, commands from GMGN's guide.") + '</p><pre>' + esc(p) + '</pre></details><button type="button" class="sk-go" data-skcopy="' + esc(m[1]) + '">Copy prompt</button>'
        : '<p class="muted">' + (m[2] === "News" ? "Prompt not added yet." : "No prompt: GMGN's uses real money.") + "</p>");
  }
  function toast(m, k) { if (DD().toast) DD().toast(m, k); }
  function copy(text) {
    function old() {                                   // plain http on a phone has no clipboard API
      var a = document.createElement("textarea"), ok = false; a.value = text; a.style.position = "fixed"; a.style.opacity = "0"; document.body.appendChild(a); a.select();
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      a.remove(); toast(ok ? "Prompt copied" : "Could not copy. Open Prompt and hold the text.", ok ? "" : "bad");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast("Prompt copied"); }, old); else old();
  }
  function sayIt(text) {
    var i = document.getElementById("chatText"); if (!i) return;
    var sym = res && res.state === "ok" && res.coin && res.coin.symbol; if (sym && /^[A-Za-z0-9]{2,44}$/.test(sym)) text = text.replace("NAME", sym);
    location.hash = "chat"; i.value = text;
    setTimeout(function () { i.focus(); var at = text.indexOf("NAME"); if (at >= 0) i.setSelectionRange(at, at + 4); }, 60);
  }
  var group = "All";
  var MINE = { check: 1, desk: 1, part: 1 };
  function market() {
    var rows = MARKET.filter(function (m) { return group === "All" || (group === "In my desk" ? MINE[m[3]] : m[2] === group); });
    return '<h2>Skills market</h2><p class="muted">The skills from GMGN, and what your desk does for each one. The prompts are for another AI with your own GMGN key. Your desk does not need them.</p><div class="sk-tabs">' + GROUPS.map(function (g) {
      return '<button type="button" data-skg="' + g + '" aria-pressed="' + (g === group) + '">' + g + "</button>";
    }).join("") + '</div><p class="muted">' + rows.length + " skills</p>" + '<div class="sk-grid">' + rows.map(function (m) {
      var go = m[3] === "check" ? "check" : m[5];
      return '<div class="sk-card"><div class="sk-top"><b><span aria-hidden="true">' + m[0] + "</span> " + esc(m[1]) + '</b><span class="sk-m s-' + m[3] + '">' + ST[m[3]] + "</span></div><p>" + esc(m[4]) + "</p>" +
        (go === "check" ? '<button type="button" class="sk-go" data-skbox>Check a coin</button>' : go ? '<button type="button" class="sk-go" data-go="' + go + '">Open ' + cap(go) + "</button>" : "") + extras(m) + "</div>";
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
      var c = e.target.closest("[data-skcopy]"); if (c) { copy(prompt(c.dataset.skcopy)); return; }
      var s = e.target.closest("[data-sksay]"); if (s) { sayIt(s.dataset.sksay); return; }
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
