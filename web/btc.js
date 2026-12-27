/* DualDesk — ₿ BTC tab: chart, score, replay, news and the paper trades of the score (app/btcdesk.py). Never places an order.
   The server judges every bar; this file only draws bar `at` and what was known by then. */
(function () {
  "use strict";
  var POLL_MS = 15000, NEWS_MS = 300000, RIGHT = 62, BOTTOM = 22, MIN_BARS = 20;
  var C = { bg: "#0d111b", grid: "#1a2030", text: "#8d97ab", up: "#22dd98", down: "#f43f66", e20: "#eba06d", e50: "#d8c08f", e200: "#8f7cf5", white: "#eef2fa" };
  var CHECKS = ["Trend", "Momentum", "Strength", "Volume", "4h chart"];
  var TOOLS = [["cross", "Crosshair", "M12 3v18M3 12h18"], ["line", "Trend line", "M4 20L20 4"], ["level", "Price level", "M3 12h18M3 12v.01M21 12v.01"],
    ["box", "Box", "M5 5h14v14H5z"], ["clear", "Clear drawings", "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"], ["in", "Zoom in", "M11 5a6 6 0 1 0 0 12a6 6 0 0 0 0-12M16 16l5 5M8.500 11h5M11 8.500v5"], ["out", "Zoom out", "M11 5a6 6 0 1 0 0 12a6 6 0 0 0 0-12M16 16l5 5M8.500 11h5"]];
  var NAMES = { BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", XRP: "XRP", DOGE: "Dogecoin", BNB: "BNB", SUI: "Sui", LINK: "Chainlink", AVAX: "Avalanche", ADA: "Cardano", LTC: "Litecoin", BCH: "Bitcoin Cash", TRX: "TRON", DOT: "Polkadot", NEAR: "NEAR", HBAR: "Hedera", XLM: "Stellar", UNI: "Uniswap", AAVE: "Aave" }, coin = load("coin", "BTC"); if (!NAMES[coin]) coin = "BTC";
  // Three extra indicators (app/btcind.py): our own versions of popular TradingView ideas. One at a time, instead of the averages.
  var PICKS = {
    sniper: ["Sniper 9/21", "Buys when the 9 average crosses above the 21, sells the other way round. Out at the stop, or when a candle closes back through the 21. White line: average price of the day (VWAP). Orange candle: price came back to touch the averages.", "Sniper Entry/Exit V.02"],
    precision: ["Precision Sniper", "Signals when at least 7 of 10 checks agree: averages, RSI, MACD, volume, trend strength and the day's average price. A means 9 or more. The dotted line is the stop: it steps up as the price gains.", "Precision Sniper"],
    aware: ["Self-Aware Trend", "One line that follows the price. It moves close in a clean trend and stays far away in a choppy market. A close through the line turns the trend. The number is the trend quality, 0 to 100.", "Self-Aware Trend System"]
  }, pick = load("pick", ""); if (!PICKS[pick]) pick = "";
  var flow = null, flowErr = "", flowBusy = false, flowOn = load("flow", "1") === "1", flowShown = "";
  var copyText = "", ai = null, aiErr = "", brk = null, brkErr = "", d = null, tf = load("tf", "15m"), overlays = load("ind", "1") === "1", alertOn = load("alert", "0") === "1";
  var at = 0, replay = false, playing = false, speed = 4, playT = null, span = window.innerWidth < 700 ? 52 : 76, right = 0, phase = "", holdT = 0, tool = "cross", draft = null, hover = null;
  var news = null, newsErr = "", err = "", drawings = [], lastSignal = null, busy = false, built = false, raf = 0, stampT = 0, seq = 0;
  try { drawings = JSON.parse(load("draw", "[]")) || []; } catch (e) { drawings = []; }

  function load(k, v) { try { return localStorage.getItem("ddp_btc_" + k) || v; } catch (e) { return v; } }
  function save(k, v) { try { localStorage.setItem("ddp_btc_" + k, v); } catch (e) { /* private mode */ } }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function on() { return location.hash.replace(/^#/, "") === "btc"; }
  function px(v, n) { return Number(v).toLocaleString("en-US", { minimumFractionDigits: n || 0, maximumFractionDigits: n || 0 }); }
  function price(v) { return px(v, v >= 1000 ? 0 : v >= 10 || !(v > 0) ? 2 : Math.min(6, 3 - Math.floor(Math.log10(v)))); }
  function clock(t) { var x = new Date(t * 1000); return ("0" + x.getHours()).slice(-2) + ":" + ("0" + x.getMinutes()).slice(-2); }
  function day(t) { return new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
  function dayKey(t) { return new Date(t * 1000).toDateString(); }
  function signed(v, n) { return (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(n); }

  // ---------- what was known at bar i
  function sideOf(i) {
    var l = 0, h = 0;
    points(i, "L").forEach(function (x) { l += x; }); points(i, "S").forEach(function (x) { h += x; });
    var side = l >= d.rules.signal ? "L" : h >= d.rules.signal ? "S" : "-";
    return { l: l, s: h, raw: side, wild: d.wild[i] > d.rules.wild, side: d.wild[i] > d.rules.wild ? "-" : side };
  }
  function points(i, side) { var p = d.pts[i], m = side === "L" ? 1 : -1; return [side === "L" ? p[0] : p[1]].concat(p.slice(2).map(function (x) { return Math.max(0, x * m); })); }
  function openTrade(i) {
    for (var k = d.trades.length - 1; k >= 0; k--) { var t = d.trades[k]; if (t.i <= i) return t.out_i === null || t.out_i > i ? t : null; }
    return null;
  }
  function closedBy(i) { return d.trades.filter(function (t) { return t.out_i !== null && t.out_i <= i; }); }
  function word(side) { return side === "L" ? "LONG" : side === "S" ? "SHORT" : "WAIT"; }
  function cls(side) { return side === "L" ? "up" : side === "S" ? "dn" : ""; }
  function money(v) { return (v >= 0 ? "+$" : "−$") + px(Math.abs(v)); }
  function why(i, side) {
    var p = points(i, side), up = side === "L", r = d.rsi[i], v = d.vol[i], who = up ? "buyers" : "sellers", hot = up ? r > 70 : r < 30;
    return [
      p[0] === 20 ? (up ? "above" : "below") + " all 3 averages" : p[0] === 0 ? (up ? "below" : "above") + " all 3 averages" : p[0] === 13 ? (up ? "above" : "under") + " the fast averages" : "mixed averages",
      "RSI " + Math.round(r) + (hot ? ", running hot" : p[1] ? ", " + who + " pushing" : ", " + (up ? "sellers" : "buyers") + " ahead"),
      !p[2] ? (up ? "sellers" : "buyers") + " are in control" : p[2] === 20 ? "trend is strong enough" : "trend is still weak",
      !p[3] ? "went the other way" : v >= d.rules.vol ? v.toFixed(1) + "x more than normal" : v < 0.65 ? "only half of normal" : v < 1 ? "below normal" : "close to normal",
      d.pts[i][5] === 0 ? "not enough data" : p[4] ? "points " + (up ? "up" : "down") + " too" : "still points " + (up ? "down" : "up")
    ];
  }
  function risk(t) {     // the weakest check when the trade opened
    var up = t.side === "L", p = points(t.i, t.side), r = d.rsi[t.i], k = p.indexOf(Math.min.apply(null, p));
    if (up ? r > 70 : r < 30) return "The move is already hot";
    return ["Price is not past every average", "Momentum is weak", "The trend is still weak", "Volume is weak", "The 4h trend still points " + (up ? "down" : "up")][k];
  }

  // ---------- page
  function build() {
    if (built) return; built = true;
    var b = function (id, label, extra) { return '<button type="button" id="' + id + '" ' + (extra || "") + ">" + label + "</button>"; };
    $("btcRoot").innerHTML =
      '<h1 class="sr">Crypto chart and score</h1>' +
      '<div class="bt-bar"><label class="sr" for="btCoin">Coin</label><select id="btCoin">' + Object.keys(NAMES).map(function (c) { return '<option value="' + c + '">' + c + "/USDT</option>"; }).join("") + "</select>" +
      '<label class="sr" for="btTf">Candle size</label><select id="btTf"><option>5m</option><option>15m</option><option>1h</option></select>' +
      '<label class="sr" for="btPick">Extra indicator</label><select id="btPick"><option value="">Score view</option>' + Object.keys(PICKS).map(function (k) { return '<option value="' + k + '">' + PICKS[k][0] + "</option>"; }).join("") + "</select>" + b("btInd", "Indicators") + b("btFlow", "Footprint") + b("btAlert", "Alert") + b("btReplay", "◀◀ Replay", 'class="bt-rp"') + '<time id="btClock"></time></div>' +
      '<div class="bt-chart"><div class="bt-tools" role="toolbar" aria-label="Chart tools">' + TOOLS.map(function (t) {
        return '<button type="button" data-bttool="' + t[0] + '" aria-label="' + t[1] + '" title="' + t[1] + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + t[2] + '"/></svg></button>';
      }).join("") + '</div><div class="bt-plot" id="btPlot"><canvas id="btCv" role="img" aria-label="Candles"></canvas>' +
      '<div class="bt-legend" id="btLegend"></div><div class="bt-card" id="btCard"></div><div class="bt-stamp" id="btStamp" hidden></div><p class="bt-msg" id="btMsg">Loading candles…</p></div></div>' +
      '<div class="bt-rpbar" id="btRp" hidden>' + b("btPlay", "Play") + b("btStep", "Step") + b("btNext", "Next signal") +
      '<label class="sr" for="btSpeed">Speed</label><select id="btSpeed"><option value="2">Slow</option><option value="4" selected>Normal</option><option value="12">Fast</option></select>' +
      '<label class="sr" for="btSeek">Position</label><input type="range" id="btSeek" min="0" value="0">' + b("btLive", "Back to live") + "</div>" +
      '<section class="bt-p bt-bo bt-pk" id="btPk" aria-label="Extra indicator" hidden></section>' +
      '<section class="bt-p bt-bo bt-fp" id="btFp" aria-label="Footprint" hidden></section>' +
      '<div class="bt-panels"><section class="bt-p bt-score" id="btScore" aria-label="Score"></section><section class="bt-p" id="btNews" aria-label="News"></section><section class="bt-p" id="btPaper" aria-label="Paper trading"></section></div>' +
      '<section class="bt-p bt-bo bt-ai" id="btAi" aria-label="Claude decides"></section>' +
      '<section class="bt-p bt-bo" id="btBo" aria-label="4h breakout test"></section>' +
      '<p class="bt-foot">Play money, separate from your SOL balance. The score is five fixed rules, not a prediction. <b>Do not trade real money on it:</b> over the year to Dec 26, 2026 it lost on every candle size after 0.1% fees per side. On BTC, $10,000 became about $5,300 on 1h, $230 on 15m and nothing on 5m. On 15m, ETH ended at about $130 and SOL at $360.</p>';
    $("btTf").value = tf; $("btCoin").value = coin; $("btPick").value = pick;
    $("btPick").addEventListener("change", function () { pick = this.value; save("pick", pick); clearTimeout(holdT); phase = ""; if (playing) play(true); lastSignal = null; paint(); });
    $("btCoin").addEventListener("change", function () { coin = this.value; save("coin", coin); copyText = ""; live(); d = null; news = null; newsErr = ""; lastSignal = null; hover = draft = null; say("Loading candles…"); paintNews(); drawSoon(); pull(true); pullNews(); });
    $("btTf").addEventListener("change", function () { tf = this.value; save("tf", tf); live(); d = null; lastSignal = null; say("Loading candles…"); drawSoon(); pull(true); });
    $("btInd").addEventListener("click", function () { overlays = !overlays; save("ind", overlays ? "1" : "0"); paint(); });
    $("btFlow").addEventListener("click", function () { flowOn = !flowOn; save("flow", flowOn ? "1" : "0"); paint(); pullFlow(); });
    $("btAlert").addEventListener("click", function () {
      alertOn = !alertOn; save("alert", alertOn ? "1" : "0"); paint();
      if (window.DD) window.DD.toast(alertOn ? "Alert on. You get a message here when a new LONG or SHORT starts, while the desk is open." : "Alert off");
    });
    $("btReplay").addEventListener("click", function () { if (!d) return; if (replay) live(); else startReplay(); });
    $("btLive").addEventListener("click", live);
    $("btPlay").addEventListener("click", function () { play(!playing); });
    $("btStep").addEventListener("click", function () { play(false); step(); });
    $("btNext").addEventListener("click", nextSignal);
    $("btSpeed").addEventListener("change", function () { speed = Number(this.value); if (playing) play(true); });
    $("btSeek").addEventListener("input", function () { var v = Number(this.value); play(false); at = v; right = 0; paint(); }   /* read it first: play() repaints the slider */);
    $("btcRoot").addEventListener("click", function (e) {
      var q = e.target.closest("[data-btai]");
      if (q && q.dataset.btai === "copy") { copyAsk(); return; }
      if (q) { pullAi(q.dataset.btai === "ask" ? { ask: coin } : { on: !ai.on }); return; }
      var t = e.target.closest("[data-bttool]"); if (!t) return;
      var k = t.dataset.bttool;
      if (k === "in" || k === "out") zoom(k === "in" ? 0.75 : 1.33);
      else if (k === "clear") { drawings = drawings.filter(function (s) { return (s.c || "BTC") !== coin; }); save("draw", JSON.stringify(drawings)); }
      else { tool = k; draft = null; }
      paint();
    });
    pointer();
    new ResizeObserver(drawSoon).observe($("btPlot"));
  }

  function paint() {
    if (!built) return;
    $("btInd").setAttribute("aria-pressed", overlays); $("btFlow").setAttribute("aria-pressed", flowOn); $("btAlert").setAttribute("aria-pressed", alertOn); $("btReplay").setAttribute("aria-pressed", replay);
    document.querySelectorAll("[data-bttool]").forEach(function (b) { b.classList.toggle("on", b.dataset.bttool === tool); });
    $("btRp").hidden = !replay; $("btPlay").textContent = playing ? "Pause" : "Play";
    paintNews(); if (flowShown !== flowKey()) paintFlow(); paintBreakout(); paintAi();
    if (!d) { $("btCard").hidden = $("btPk").hidden = true; $("btScore").innerHTML = '<h2>Score</h2><p class="bt-empty">' + esc(err || "Loading…") + "</p>"; $("btPaper").innerHTML = "<h2>Paper trading</h2>"; $("btClock").textContent = ""; drawSoon(); return; }
    var i = at, b = d.bars[i], s = sideOf(i), t = openTrade(i), texts = why(i), best = s.s > s.l ? "S" : "L", score = Math.max(s.l, s.s);
    $("btSeek").max = d.bars.length - 1; $("btSeek").value = i;
    var closeT = replay || d.closed ? b[0] + d.tf_s : Date.now() / 1000;
    $("btClock").innerHTML = day(closeT) + " <b>" + clock(closeT) + "</b>";
    paintCard(i, b, s, phase ? null : t); paintPick(i);
    paintScore(i, b, s, t);
    paintPaper(i);
    drawSoon();
  }

  // The middle panel is one of: deciding (rows appear one by one), the decision, the open trade, the summary, or watching
  function paintScore(i, b, s, t) {
    var state, body, fresh = t && i - t.i < 3, blocked = !t && s.wild && s.raw !== "-", end = replay && i === d.bars.length - 1;
    if (end) {
      var done = closedBy(i), won = done.filter(function (x) { return x.pnl > 0; }).length, sum = done.reduce(function (a, x) { return a + x.pnl; }, 0), longs = done.filter(function (x) { return x.side === "L"; }).length;
      state = "done";
      body = '<div class="bt-end"><p>' + Math.max(1, Math.round(d.bars.length * d.tf_s / 86400)) + " days, " + done.length + " trades</p><p>" + won + " won, " + (done.length - won) + ' lost</p><p class="bt-big ' + (sum >= 0 ? "up" : "dn") + '">' + money(sum) + "</p><p>risk: " + d.rules.risk * 100 + "% per trade</p><p>" + longs + " longs, " + (done.length - longs) + " shorts</p></div>";
    } else if (t && (fresh || phase)) {
      var texts = why(t.i, t.side), p = points(t.i, t.side), c = cls(t.side);
      state = phase ? "deciding" : "in a trade";
      body = '<dl class="' + (phase ? "bt-reveal" : "") + '">' + CHECKS.map(function (n, k) { return "<div><dt>" + n + "</dt><dd>" + texts[k] + '</dd><b class="' + (p[k] > 10 ? c : p[k] ? "warn" : "") + '">+' + p[k] + "</b></div>"; }).join("") + "</dl>" +
        '<div class="bt-total"><span>Score<strong class="' + c + '">' + t.score + "<small>/100</small></strong></span>" + (phase ? '<i class="bt-think">deciding…</i>' : '<em class="bt-call ' + c + '">' + word(t.side) + "</em>") + "</div>";
    } else if (t) {
      var pnl = d.bal[i] - d.bal[t.i] - t.fee;
      state = "in a trade";
      body = '<div class="bt-open"><em class="bt-call ' + cls(t.side) + '">' + word(t.side) + "</em><span>" + t.qty.toFixed(3) + ' ' + d.coin + '</span></div><p class="bt-big ' + (pnl >= 0 ? "up" : "dn") + '">' + money(pnl) + "</p>" +
        '<dl class="bt-kv"><div><dt>Entry</dt><dd>$' + price(t.entry) + '</dd></div><div><dt>Stop</dt><dd class="dn">$' + price(t.stop) + '</dd></div><div><dt>Target 2</dt><dd class="up">$' + price(t.t2) + "</dd></div></dl>" +
        '<p class="bt-fail">Could fail because<b>' + risk(t) + "</b></p>";
    } else if (blocked) {
      state = "watching";
      body = '<dl class="bt-kv bt-stop"><div><dt>' + (s.raw === "L" ? "Long" : "Short") + ' score</dt><dd class="' + cls(s.raw) + '">' + Math.max(s.l, s.s) + ' of 100, looks great</dd></div><div><dt>Swings</dt><dd class="warn">wilder than ' + Math.min(99, d.wild[i]) + "% of candles</dd></div><div><dt>Rule</dt><dd>no new trades when it is this wild</dd></div></dl>" +
        '<div class="bt-total"><strong class="bt-good">Good score,<br>bad moment</strong><em class="bt-call warn">WAIT</em></div>';
    } else {
      var bar = function (n, v, c) { return '<div class="bt-meter"><p>' + n + ' score<b class="' + (v >= d.rules.signal ? c : "") + '">' + v + '</b></p><div class="' + c + (v >= d.rules.signal ? " full" : "") + '"><i style="width:' + v + '%"></i><u style="left:' + d.rules.signal + '%"></u></div></div>'; };
      state = "watching";
      body = "<h3>Reading every candle</h3><p class=\"bt-when\">" + day(b[0]) + " " + clock(b[0] + (replay || d.closed ? d.tf_s : 0)) + (replay || d.closed ? " candle closed" : " candle still open") + "</p>" + bar("LONG", s.l, "up") + bar("SHORT", s.s, "dn") +
        '<p class="bt-need">needs ' + d.rules.signal + ' to trade</p><p class="bt-wait">' + (s.raw !== "-" ? "Waiting for a new signal" : s.wild ? "Too wild right now" : "No setup yet") + "</p>";
    }
    $("btScore").innerHTML = '<h2><i class="bt-dot" aria-hidden="true"></i>Score <small>' + state + "</small></h2>" + body;
  }

  function paintCard(i, b, s, t) {
    var a = [d.e20[i], d.e50[i], d.e200[i]], strong = Math.abs(d.pts[i][3]) >= 16;
    var regime = s.wild ? "High volatility" : strong && a[0] > a[1] && b[4] > a[2] ? "Trend up" : strong && a[0] < a[1] && b[4] < a[2] ? "Trend down" : "Range";
    var row = function (k, v, c) { return "<div><dt>" + k + '</dt><dd class="' + (c || "") + '">' + v + "</dd></div>"; }, last = closedBy(i).pop(), top = s.l > s.s ? "L" : "S";
    var r = t ? (b[4] - t.entry) * (t.side === "S" ? -1 : 1) / Math.abs(t.entry - t.stop) : 0;
    $("btCard").hidden = false;
    $("btCard").innerHTML = '<p class="bt-who"><b>Signal</b><span>' + d.coin + " " + d.tf + '</span></p><p class="bt-call ' + (t ? cls(t.side) : "") + '">' + (t ? word(t.side) + " " + t.score : "WAIT") + "</p>" +
      '<p class="bt-state">' + (phase ? "Deciding…" : t ? "Setup active" : s.raw === "-" ? "No setup yet" : s.wild ? "Blocked: high volatility" : (top === "L" ? "Long" : "Short") + " score " + Math.max(s.l, s.s) + ", needs a new signal") + "</p><dl>" +
      row("Regime", regime, regime === "Trend up" ? "up" : regime === "Trend down" ? "dn" : s.wild ? "warn" : "") + row("Long / Short", s.l + " / " + s.s, cls(top)) +
      (t ? row("Entry", price(t.entry)) + row("Stop", price(t.stop), "dn") + row("Targets", price(t.t1) + " / " + price(t.t2), "up") + row("Open P&amp;L", signed(r, 2) + "R", r >= 0 ? "up" : "dn") :
        last ? row("Last trade", (last.side === "L" ? "Long" : "Short") + ", " + last.why, last.pnl > 0 ? "up" : "dn") : "") + "</dl>";
  }

  function paintPaper(i) {
    var bal = d.bal[i], pc = (bal / d.rules.start - 1) * 100, done = closedBy(i);
    var won = done.filter(function (t) { return t.pnl > 0; }).length, sum = done.reduce(function (a, t) { return a + t.r; }, 0);
    var pts = d.bal.slice(0, i + 1), lo = Math.min.apply(null, pts.concat(d.rules.start)), hi = Math.max.apply(null, pts.concat(d.rules.start)), w = 300, h = 64, n = Math.max(1, d.bars.length - 1);
    var y = function (v) { return hi === lo ? h / 2 : 5 + (1 - (v - lo) / (hi - lo)) * (h - 10); }, col = pc >= 0 ? C.up : C.down;
    var path = pts.map(function (v, k) { return (k ? "L" : "M") + (k / n * w).toFixed(1) + " " + y(v).toFixed(1); }).join("");
    $("btPaper").innerHTML = "<h2>Paper trading <small>" + d.rules.risk * 100 + '% risk</small></h2><div class="bt-bal"><span>Balance<strong>$' + px(bal) + '</strong></span><b class="' + (pc >= 0 ? "up" : "dn") + '">' + signed(pc, 1) + "%</b></div>" +
      '<svg class="bt-eq" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none" role="img" aria-label="Balance over time"><path d="' + path + "L" + (i / n * w).toFixed(1) + " " + h + "L0 " + h + 'Z" fill="' + col + '" opacity=".16"/><path d="M0 ' + y(d.rules.start).toFixed(1) + "H" + w + '" stroke="#38435a" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/><path d="' + path + '" fill="none" stroke="' + col + '" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>' +
      '<p class="bt-wl"><span>Closed trades</span><b class="up">' + won + ' won</b><b class="dn">' + (done.length - won) + ' lost</b></p><div class="bt-trades">' +
      done.slice(-12).map(function (t) { return '<span class="' + (t.pnl > 0 ? "up" : "dn") + '" title="' + word(t.side) + " " + day(d.bars[t.i][0]) + " " + clock(d.bars[t.i][0]) + ", " + t.why + '">' + money(t.pnl) + "</span>"; }).join("") + "</div>" +
      '<p class="bt-hint">' + (done.length ? "Average " + signed(sum / done.length, 2) + "R a trade after fees. " : "") + "Started with $" + px(d.rules.start) + " on " + day(d.bars[0][0]) + ".</p>";
  }

  function paintNews() {
    var t = d ? (replay ? d.bars[at][0] + d.tf_s : Infinity) : Infinity, list = ((news && news.items) || []).filter(function (n) { return n.ts <= t; }).slice(0, 6);
    var old = replay && news && news.items.length && !list.length;
    $("btNews").innerHTML = "<h2>News <small>" + (news && news.failed.length && news.items.length ? esc(news.failed.join(", ")) + " did not answer" : "tags match words in the headline") + "</small></h2>" + (list.length ? '<div class="bt-nlist">' + list.map(function (n) {
      return '<a href="' + esc(n.link) + '" target="_blank" rel="noopener noreferrer"><small><span>' + day(n.ts) + " " + clock(n.ts) + "</span><span>" + esc(n.source) + "</span></small><strong>" + esc(n.title) + "</strong>" +
        (n.note ? "<q>" + esc(n.note) + '</q><em class="' + (n.tag === "Helps longs" ? "up" : n.tag === "Helps shorts" ? "dn" : "warn") + '">' + esc(n.tag) + "</em>" : "") + "</a>";
    }).join("") + "</div>" : '<p class="bt-empty">' + (old ? "The news feeds only keep recent days, so there is none for this moment." : esc(newsErr || (news ? "No " + NAMES[coin] + " news right now." : "Loading news…"))) + "</p>");
  }

  function pickTrades(i) { return d.ind[pick].trades.filter(function (t) { return t.i <= i; }); }
  function paintPick(i) {
    var el = $("btPk"), k = pick && d.ind[pick]; el.hidden = !k; if (!k) return;
    $("btCard").hidden = true;
    var all = pickTrades(i), t = all[all.length - 1], open = t && (t.out_i === null || t.out_i > i), done = all.filter(function (x) { return x.out_i !== null && x.out_i <= i; });
    var kv = function (n, v, c) { return "<div><dt>" + n + '</dt><dd class="' + (c || "") + '">' + v + "</dd></div>"; }, sum = 0, won = 0, p = k.past;
    done.forEach(function (x) { sum += x.r; won += x.r > 0; });
    var now = pick === "sniper" ? kv("Bull / bear score", k.bull[i] + "% / " + (100 - k.bull[i]) + "%", k.bull[i] > 50 ? "up" : k.bull[i] < 50 ? "dn" : "") :
      pick === "precision" ? kv("Checks for long / short", k.up[i] + " / " + k.dn[i] + " of 10") :
      kv("Trend", k.way[i] > 0 ? "Up" : "Down", k.way[i] > 0 ? "up" : "dn") + kv("Trend quality", k.quality[i] + " of 100");
    el.innerHTML = "<h2>" + PICKS[pick][0] + " <small>paper only</small></h2><p>" + PICKS[pick][1] + '</p><dl class="bt-kv">' + now +
      kv("Last signal", t ? (t.side === "L" ? "BUY" : "SELL") + " at " + price(t.entry) + ", " + day(d.bars[t.i][0] + d.tf_s) + " " + clock(d.bars[t.i][0] + d.tf_s) : "none yet", t ? cls(t.side) : "") +
      kv("Now", open ? "still in this trade" : "no trade open") +
      kv("On this chart", done.length ? done.length + " trades, " + won + " won, average " + signed(sum / done.length, 2) + "R" : "no finished trades yet") +
      (p ? kv("Past year, " + Object.keys(NAMES).length + " coins", px(p[0]) + " trades, " + p[1] + "% won, average " + signed(p[2], 2) + "R", p[2] >= 0 ? "up" : "dn") : "") + "</dl>" +
      '<p class="bt-hint">After 0.12% cost per side. 1R is the amount risked. Our own version of the idea behind "' + PICKS[pick][2] + '" on TradingView, so its signals will differ from the original.' + (p && p[2] < 0 ? " <b>It lost money over the past year</b>, because costs ate it: before costs it was about " + signed(p[3], 2) + "R a trade. Do not use real money on it." : "") + "</p>";
  }

  // Footprint (app/btcflow.py): dollars sold x bought at each price inside each candle. Live candles only.
  function usd(v) { var a = Math.abs(v); return a >= 1e9 ? (a / 1e9).toFixed(1) + "B" : a >= 1e6 ? (a / 1e6).toFixed(1) + "M" : a >= 1e3 ? Math.round(a / 1e3) + "k" : a > 0 ? "<1k" : "0"; }
  function dusd(v) { return (v < 0 ? "−" : "+") + usd(v); }
  function flowKey() { return [flowOn, replay, coin, tf].join(); }
  function paintFlow() {
    flowShown = flowKey();
    var el = $("btFp"), head = "<h2>Footprint <small>sold × bought, in dollars</small></h2>", f = flow;
    el.hidden = !flowOn; if (!flowOn) return;
    if (replay) { el.innerHTML = head + '<p class="bt-empty">The footprint shows live candles only. Go back to live to see it.</p>'; return; }
    if (!f || f.coin !== coin || f.tf !== tf || !f.bars.length) { el.innerHTML = head + '<p class="bt-empty">' + esc(flowErr || "Loading trades…") + "</p>"; return; }
    if (el.clientWidth < 700 && f.bars.length > 5) {     // a phone gets the last 5, or it would open on empty rows
      var base = f.bars[f.bars.length - 6].run;
      f = Object.assign({}, f, { bars: f.bars.slice(-5).map(function (b) { return Object.assign({}, b, { run: b.run - base }); }) });
    }
    var old = $("btFpBox"), end = !old || old.scrollLeft + old.clientWidth > old.scrollWidth - 30, left = old ? old.scrollLeft : 0;
    var at = {}, lo = Infinity, hi = -Infinity, max = 0, rows = "";
    var dec = String(f.tick).indexOf(".") < 0 ? 0 : String(f.tick).split(".")[1].length;
    f.bars.forEach(function (b, k) { b.levels.forEach(function (l) { var q = Math.round(l[0] / f.tick); at[k + "," + q] = l; lo = Math.min(lo, q); hi = Math.max(hi, q); max = Math.max(max, l[1] + l[2]); }); });
    var last = f.bars[f.bars.length - 1], open = last.t + f.tf_s > Date.now() / 1000, done = open ? f.bars[f.bars.length - 2] : last;
    var line = function (name, get, color) { return '<tr class="sum"><th scope="row">' + name + "</th>" + f.bars.map(function (b) { var v = get(b); return '<td class="' + (color ? v < 0 ? "dn" : "up" : "") + '">' + (color ? dusd(v) : usd(v)) + "</td>"; }).join("") + "</tr>"; };
    for (var q = hi; q >= lo; q--) {
      rows += '<tr><th scope="row">' + px(q * f.tick, dec) + "</th>" + f.bars.map(function (b, k) {
        var l = at[k + "," + q], p = q * f.tick, body = Math.floor(Math.min(b.o, b.c) / f.tick) <= q && Math.floor(Math.max(b.o, b.c) / f.tick) >= q ? b.c >= b.o ? " bu" : " bd" : "";
        if (!l) return "<td></td>";
        var net = l[2] - l[1], a = Math.min(0.5, Math.abs(net) / max * 0.8).toFixed(2);
        return '<td class="c' + body + (b.poc === l[0] ? " poc" : "") + '" style="--a:' + a + ";--c:" + (net < 0 ? "244,63,102" : "34,221,152") + '" title="' + clock(b.t) + ", " + px(p, dec) + ": sold $" + px(l[1]) + ", bought $" + px(l[2]) + '">' +
          (l[4] ? '<b class="dn">' + usd(l[1]) + "</b>" : usd(l[1])) + "<i>×</i>" + (l[3] ? '<b class="up">' + usd(l[2]) + "</b>" : usd(l[2])) + "</td>";
      }).join("") + "</tr>";
    }
    el.innerHTML = head + (done ? '<p class="bt-fpsay">Last closed candle, ' + clock(done.t) + ": <b>" + (done.delta < 0 ? "sellers" : "buyers") + " led</b> by $" + usd(done.delta) + " (" + Math.round(Math.abs(done.delta) / done.total * 100) + "% of $" + usd(done.total) + "). Busiest price: " + px(done.poc, dec) + ".</p>" : "") +
      '<div class="bt-fpbox" id="btFpBox" tabindex="0" role="region" aria-label="Footprint table, scrolls sideways"><table><thead><tr><th scope="col">Price</th>' +
      f.bars.map(function (b) { return '<th scope="col">' + clock(b.t) + (b === last && open ? " live" : "") + "</th>"; }).join("") + "</tr></thead><tbody>" +
      line("Delta", function (b) { return b.delta; }, true) + line("Sum", function (b) { return b.run; }, true) + line("Volume", function (b) { return b.total; }) + rows + "</tbody></table></div>" +
      '<p class="bt-hint">Left: sold at the bid. Right: bought at the ask. Bold: 3× more than the other side, one price step away. White frame: busiest price. Edge line: candle body. Delta: bought minus sold; Sum adds it up from the left. ' +
      (flowErr ? "Update failed, showing the last good data. " : "") + "Real Binance spot trades. It shows what traded, not what comes next, and it does not change the score.</p>";
    var box = $("btFpBox"); box.scrollLeft = end ? box.scrollWidth : left;
  }
  function pullFlow() {
    if (!flowOn || replay || flowBusy || !on() || !window.DD || !window.DD.api) return;
    var c = coin, z = tf; flowBusy = true;
    window.DD.api("/api/btc/flow?tf=" + z + "&coin=" + c).then(function (r) { flow = r; flowErr = ""; }, function (e) { flowErr = e.message; })
      .then(function () { flowBusy = false; if (built) paintFlow(); if (c !== coin || z !== tf) pullFlow(); });
  }

  // The 4h breakout test (app/breakout.py). Always live, also during a replay.
  function paintBreakout() {
    var b = brk, p = function (v) { return "$" + price(v); }, kv = function (k, v, c) { return "<div><dt>" + k + '</dt><dd class="' + (c || "") + '">' + v + "</dd></div>"; };
    var head = "<h2>4h breakout, unproven <small>paper only</small></h2>";
    if (!b) { $("btBo").innerHTML = head + '<p class="bt-empty">' + esc(brkErr || "Loading…") + "</p>"; return; }
    var began = day(b.begin) + " " + clock(b.begin), avg = b.closed ? ", average " + signed(b.avg, 2) + "R after fees" : "";
    $("btBo").innerHTML = head +
      '<p class="bt-bosum"><b>' + (b.verdict === "passed" ? "Passed" : b.verdict === "failed" ? "Failed" : Math.min(b.closed, b.need) + " of " + b.need + " trades closed") + "</b>" +
      (b.verdict === "collecting" ? avg : ": first " + b.need + " trades averaged " + signed(b.avg, 2) + "R after fees, random entries " + signed(b.random, 2) + "R") + "</p>" +
      '<progress max="' + b.need + '" value="' + Math.min(b.closed, b.need) + '" aria-label="Closed trades in the test"></progress><div class="bt-coins">' +
      b.coins.map(function (c) {
        var o = c.open, side = o && (o.side > 0 ? "up" : "dn");
        return '<article><header><strong>' + esc(c.coin) + "</strong><span>" + p(c.price) + '</span><em class="bt-call ' + (side || "") + '">' + (o ? (o.side > 0 ? "LONG" : "SHORT") : "WAIT") + '</em></header><dl class="bt-kv">' +
          (o ? kv("Entry", p(o.entry)) + kv("Stop, follows price", p(o.stop), "dn") + kv("Open result", signed(o.r, 2) + "R", o.r >= 0 ? "up" : "dn")
            : kv("Long if 4h closes above", p(c.above), "up") + kv("Short if 4h closes below", p(c.below), "dn")) + kv("Paper balance", p(c.bal)) + "</dl>" +
          (c.trades.length ? '<div class="bt-trades">' + c.trades.map(function (t) { return '<span class="' + (t.r > 0 ? "up" : "dn") + '" title="' + (t.side > 0 ? "Long " : "Short ") + day(t.t) + '">' + signed(t.r, 1) + "R</span>"; }).join("") + "</div>" : "") + "</article>";
      }).join("") + "</div>" +
      '<p class="bt-hint">Counts candles from ' + began + ". Each coin has its own play $10,000 and risks 1% (1R) a trade. Checked when a 4h candle closes. In past data it broke even on BTC from 2024, so do not use real money. It passes only if the first " + b.need + " trades make money by more than luck explains and beat random entries. Expect about a year." +
      (b.age_s > 600 ? ' <b class="dn">' + Math.round(b.age_s / 60) + " min old.</b>" : "") + "</p>";
  }

  // ---------- replay
  function startReplay() { replay = true; at = Math.min(d.bars.length - 1, Math.max(span, Math.floor(d.bars.length * 0.4))); right = 0; paint(); play(true); }
  function live() { play(false); replay = false; right = 0; if (d) at = d.bars.length - 1; paint(); if (built) pull(); }
  function play(go) {
    clearInterval(playT); clearTimeout(holdT); phase = ""; playing = go && replay;
    if (playing) playT = setInterval(function () { if (!on() || document.hidden) return; step(); }, 1000 / speed);
    if (built) paint();
  }
  function step() {
    if (!d) return;
    if (at >= d.bars.length - 1) { play(false); return; }
    at++; right = 0; moment();
  }
  function moment() {     // what just happened on this bar: a result, a new trade, or a blocked signal
    if (pick) {
      var got = d.ind[pick].trades, end = got.filter(function (x) { return x.out_i === at; })[0], fresh = got.filter(function (x) { return x.i === at; })[0];
      if (fresh) stamp(fresh.side === "L" ? "BUY" : "SELL", cls(fresh.side)); else if (end) stamp(signed(end.r, 2) + "R", end.r > 0 ? "win" : "loss", "TRADE CLOSED");
      paint(); return;
    }
    var t = openTrade(at), out = d.trades.filter(function (x) { return x.out_i === at; })[0], s = sideOf(at), p = at ? sideOf(at - 1) : s;
    if (out) stamp(money(out.pnl), out.pnl > 0 ? "win" : "loss", out.why === "target" ? "TARGET HIT" : "STOPPED OUT");
    if (t && t.i === at) {
      var again = playing; clearInterval(playT); phase = "deciding";
      holdT = setTimeout(function () { phase = ""; stamp(word(t.side), cls(t.side)); paint(); if (again) holdT = setTimeout(function () { play(true); }, 1100); }, out ? 2100 : 1100);
    } else if (!t && s.wild && s.raw !== "-" && !(p.wild && p.raw === s.raw)) stamp("WAIT", "warn");
    paint();
  }
  function nextSignal() {
    var t = d && (pick ? d.ind[pick] : d).trades.filter(function (x) { return x.i > at; })[0];
    play(false);
    if (!t) { window.DD.toast("No more signals in this stretch"); return; }
    at = t.i; right = 0; moment();
  }
  function stamp(text, look, sub) {
    var s = $("btStamp"); clearTimeout(stampT);
    s.innerHTML = text + (sub ? "<small>" + sub + "</small>" : ""); s.className = "bt-stamp " + look; s.hidden = true; void s.offsetWidth; s.hidden = false;
    stampT = setTimeout(function () { s.hidden = true; }, 1300);
  }

  // ---------- chart
  function drawSoon() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; draw(); }); }
  function zoom(k) { span = Math.max(MIN_BARS, Math.min(400, Math.round(span * k))); drawSoon(); }
  function geo() {
    var el = $("btPlot"), w = el.clientWidth, h = el.clientHeight, pad = Math.max(4, Math.round(span * (w > 620 ? 0.34 : 0.14)));   // free room for the trade box and the card
    var last = at - right, first = last + pad - span, slot = (w - RIGHT) / span, lo = Infinity, hi = -Infinity, vmax = 0, t = openTrade(at);
    for (var i = Math.max(0, first); i <= Math.min(at, last + pad); i++) { var b = d.bars[i]; lo = Math.min(lo, b[3]); hi = Math.max(hi, b[2]); vmax = Math.max(vmax, b[5]); if (overlays && !pick) { lo = Math.min(lo, d.e200[i]); hi = Math.max(hi, d.e200[i]); } }
    if (t && !pick && right < span / 2) { lo = Math.min(lo, t.stop, t.t2); hi = Math.max(hi, t.stop, t.t2); }
    if (lo === Infinity) { lo = d.bars[at][3]; hi = d.bars[at][2]; }
    var m = (hi - lo) * 0.06 || 1, top = 30, ph = h - BOTTOM - top, base = ph * 0.86; lo -= m; hi += m;
    return { w: w, h: h, first: first, last: last, slot: slot, pad: pad, vmax: vmax, top: top, bottom: h - BOTTOM,
      x: function (i) { return (i - first + 0.5) * slot; }, y: function (p) { return top + (hi - p) / (hi - lo) * base; },
      i: function (x) { return Math.round(x / slot - 0.5 + first); }, p: function (y) { return hi - (y - top) / base * (hi - lo); }, lo: lo, hi: hi };
  }
  function draw() {
    var cv = $("btCv"); if (!cv || !on()) return;
    var el = $("btPlot"), r = Math.min(window.devicePixelRatio || 1, 2.5), w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
    var g = cv.getContext("2d"); g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, w, h);
    $("btMsg").hidden = !!d; if (!d) { $("btLegend").textContent = ""; return; }
    var q = geo(), plotW = w - RIGHT, a = Math.max(0, q.first), z = Math.min(at, q.last + q.pad), i, b;
    g.font = "11px " + getComputedStyle(document.body).fontFamily; g.textBaseline = "middle";
    // price grid
    var step = nice((q.hi - q.lo) / 7);
    g.strokeStyle = C.grid; g.lineWidth = 1; g.textAlign = "center";
    for (var p = Math.ceil(q.lo / step) * step; p < q.hi; p += step) { var yy = Math.round(q.y(p)) + 0.5; line(g, 0, yy, plotW, yy); g.fillStyle = C.text; g.fillText(price(p), plotW + RIGHT / 2, yy); }
    // time grid: round clock hours, more apart as you zoom out
    var gaps = [900, 1800, 3600, 7200, 14400, 28800, 86400, 172800, 604800], want = 78 / q.slot * d.tf_s, gap = gaps.filter(function (x) { return x >= want; })[0] || 604800;
    for (i = Math.ceil(q.first); i <= q.last + q.pad; i++) {
      if (i < 0) continue;
      var t = d.bars[0][0] + i * d.tf_s, off = new Date(t * 1000).getTimezoneOffset() * 60;
      if ((t - off) % gap) continue;
      var xx = Math.round(q.x(i)) + 0.5, mid = (t - off) % 86400 === 0;
      if (xx < 24 || xx > plotW - 20) continue;
      g.strokeStyle = C.grid; line(g, xx, q.top, xx, q.bottom); g.fillStyle = mid ? C.white : C.text; g.fillText(mid ? day(t) : clock(t), xx, h - BOTTOM / 2);
    }
    g.save(); g.beginPath(); g.rect(0, 0, plotW, q.bottom); g.clip();
    if (pick) pickLines(g, q, a, z);
    else if (overlays) { dayLevels(g, q, a, z); band(g, q, a, z); curve(g, q, d.e200, a, z, C.e200, 2); curve(g, q, d.e50, a, z, C.e50, 1.4); curve(g, q, d.e20, a, z, C.e20, 1.4); }
    if (!pick) signals(g, q, a, z, true);
    var bw = Math.max(1, Math.floor(q.slot * 0.68));
    for (i = a; i <= z; i++) {
      b = d.bars[i]; var up = b[4] >= b[1], x = q.x(i), y1 = q.y(Math.max(b[1], b[4])), y2 = q.y(Math.min(b[1], b[4]));
      g.fillStyle = up ? "rgba(34,221,152,.5)" : "rgba(244,63,102,.45)"; var vh = q.vmax ? b[5] / q.vmax * (q.bottom - q.top) * 0.13 : 0; g.fillRect(x - bw / 2, q.bottom - vh, bw, vh);
      g.fillStyle = pick === "sniper" && d.ind.sniper.mark[i] ? "#f5a524" : up ? C.up : C.down; g.fillRect(x - 0.5, q.y(b[2]), 1, Math.max(1, q.y(b[3]) - q.y(b[2]))); g.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    }
    if (pick) pickLabels(g, q, a, z);
    else { if (overlays) breaks(g, q, a, z); signals(g, q, a, z, false); }
    drawings.concat(draft ? [draft] : []).forEach(function (s) { shape(g, q, s, plotW); });
    g.restore();
    var last = d.bars[at][4]; g.setLineDash([2, 3]); g.strokeStyle = "#7f8aa0"; line(g, 0, q.y(last), plotW, q.y(last)); g.setLineDash([]);
    var tr = openTrade(at), tags = [[last, price(last), d.bars[at][4] >= d.bars[at][1] ? "#15a672" : C.down, "#fff"]];
    if (tr && !pick && !(phase && tr.i === at)) tags.push([tr.t2, "T2", C.up, "#04150e"], [tr.stop, "STOP", C.down, "#fff"], [tr.t1, "T1", "#14895f", "#fff"]);
    axisTags(g, q, tags, plotW);
    if (hover) cross(g, q, plotW);
    legend(hover ? Math.max(0, Math.min(at, q.i(hover.x))) : at);
  }
  function nice(v) { var e = Math.pow(10, Math.floor(Math.log10(v))), m = v / e; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * e; }
  function line(g, x1, y1, x2, y2) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  function curve(g, q, v, a, z, col, w) { g.beginPath(); for (var i = a; i <= z; i++) g[i === a ? "moveTo" : "lineTo"](q.x(i), q.y(v[i])); g.strokeStyle = col; g.lineWidth = w; g.stroke(); g.lineWidth = 1; }
  function band(g, q, a, z) {     // between the 20 and 50 average: green when the fast one leads
    for (var i = a + 1; i <= z; i++) {
      g.fillStyle = d.e20[i] >= d.e50[i] ? "rgba(34,221,152,.13)" : "rgba(244,63,102,.20)"; g.beginPath();
      g.moveTo(q.x(i - 1), q.y(d.e20[i - 1])); g.lineTo(q.x(i), q.y(d.e20[i])); g.lineTo(q.x(i), q.y(d.e50[i])); g.lineTo(q.x(i - 1), q.y(d.e50[i - 1])); g.fill();
    }
  }
  function pickLines(g, q, a, z) {
    var k = d.ind[pick], l = k.lines, i, c;
    if (l.a) for (i = a + 1; i <= z; i++) {
      g.fillStyle = l.a[i] >= l.b[i] ? "rgba(34,221,152,.28)" : "rgba(244,63,102,.30)"; g.beginPath();
      g.moveTo(q.x(i - 1), q.y(l.a[i - 1])); g.lineTo(q.x(i), q.y(l.a[i])); g.lineTo(q.x(i), q.y(l.b[i])); g.lineTo(q.x(i - 1), q.y(l.b[i - 1])); g.fill();
    }
    if (l.a) { curve(g, q, l.a, a, z, C.up, 1.3); curve(g, q, l.b, a, z, C.down, 1.3); curve(g, q, l.c, a, z, "#cfd6e4", 1.3); }
    if (!k.stop) return;
    g.lineWidth = 2; if (pick === "precision") g.setLineDash([3, 3]);
    for (i = a + 1; i <= z; i++) {
      if (k.stop[i] === null || k.stop[i - 1] === null || (k.way && k.way[i] !== k.way[i - 1])) continue;
      c = (k.way ? k.way[i] > 0 : k.stop[i] < d.bars[i][4]) ? C.up : C.down; g.strokeStyle = c;
      if (!k.way && (k.stop[i - 1] < d.bars[i - 1][4]) !== (k.stop[i] < d.bars[i][4])) continue;
      line(g, q.x(i - 1), q.y(k.stop[i - 1]), q.x(i), q.y(k.stop[i]));
    }
    g.setLineDash([]); g.lineWidth = 1;
  }
  function pickLabels(g, q, a, z) {
    g.save(); g.font = "700 11px system-ui, sans-serif"; g.textAlign = "center";
    pickTrades(at).forEach(function (t) {
      if (t.i < a || t.i > z) return;
      var up = t.side === "L", b = d.bars[t.i], text = pick === "precision" ? (up ? "Long " : "Short ") + (t.score >= 9 ? "A" : "B") : (up ? "BUY " : "SELL ") + t.score + (pick === "sniper" ? "%" : "");
      var w = g.measureText(text).width + 12, x = q.x(t.i), y = up ? q.y(b[3]) + 18 : q.y(b[2]) - 18;
      g.fillStyle = up ? C.up : C.down; round(g, x - w / 2, y - 9, w, 18, 3); g.fill(); g.fillStyle = up ? "#04150e" : "#fff"; g.fillText(text, x, y + 0.5);
    });
    g.restore();
  }
  function dayLevels(g, q, a, z) {     // dotted: the day before's high and low
    var prev = null, cur = null, key = "", from = a;
    function dots(to) { if (!prev) return; g.fillStyle = "#78839a"; [prev[0], prev[1]].forEach(function (p) { for (var x = q.x(from); x < q.x(to); x += 9) g.fillRect(x, q.y(p), 1.5, 1.5); }); }
    for (var i = 0; i <= z; i++) {
      var b = d.bars[i], k = dayKey(b[0]);
      if (k !== key) { if (i > a) dots(i); prev = cur; cur = [b[2], b[3]]; key = k; from = Math.max(a, i); }
      else { cur[0] = Math.max(cur[0], b[2]); cur[1] = Math.min(cur[1], b[3]); }
    }
    dots(z + 1);
  }
  function breaks(g, q, a, z) {
    g.textAlign = "center"; g.save(); g.font = "600 9px system-ui, sans-serif";
    d.bos.forEach(function (s) { if (s[0] < a || s[0] > z) return; var up = s[1] === "L", b = d.bars[s[0]]; g.fillStyle = up ? C.up : C.down; g.fillText("BOS", q.x(s[0]), up ? q.y(b[3]) + 11 : q.y(b[2]) - 10); });
    g.restore();
  }
  function signals(g, q, a, z, zones) {     // zones go behind the candles, labels on top
    d.trades.forEach(function (t) {
      if (t.i > at || (phase && t.i === at)) return;
      var end = t.out_i !== null && t.out_i <= at ? t.out_i : null, x = q.x(t.i), up = t.side === "L", b = d.bars[t.i];
      if (end === null) {
        if (!zones) { label(); return; }
        var bx = x + q.slot * 0.5, bw = Math.max(26, q.slot * Math.max(5, at - t.i)), ye = q.y(t.entry);
        box(g, bx, ye, bw, q.y(t.t2), "rgba(34,221,152,.30)", C.up); box(g, bx, ye, bw, q.y(t.stop), "rgba(244,63,102,.32)", C.down);
        g.setLineDash([4, 4]); [[t.t2, C.up], [t.t1, C.up], [t.stop, C.down]].forEach(function (k) { g.strokeStyle = k[1]; g.globalAlpha = 0.6; line(g, bx + bw, q.y(k[0]), q.w - RIGHT, q.y(k[0])); }); g.setLineDash([]); g.globalAlpha = 1;
      } else if (end >= a) {     // a finished trade keeps its zones, faded, and shows what it made
        var xe = q.x(end), wz = Math.max(2, xe - x), win = t.pnl > 0, text = money(t.pnl), tw, ye2 = q.y(t.out);
        if (zones) { g.globalAlpha = 0.6; box(g, x, q.y(t.entry), wz, q.y(t.t2), "rgba(34,221,152,.18)", "rgba(34,221,152,.5)"); box(g, x, q.y(t.entry), wz, q.y(t.stop), "rgba(244,63,102,.18)", "rgba(244,63,102,.5)"); g.globalAlpha = 1; return; }
        g.beginPath(); g.arc(xe, ye2, 4, 0, 7); g.fillStyle = win ? C.up : C.down; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke(); g.lineWidth = 1;
        g.save(); g.font = "700 11px system-ui, sans-serif"; tw = g.measureText(text).width + 12; var yl = ye2 + ((t.out > t.entry) ? -17 : 17);
        g.fillStyle = C.bg; g.strokeStyle = win ? C.up : C.down; round(g, xe - tw / 2, yl - 9, tw, 18, 4); g.fill(); g.stroke(); g.fillStyle = win ? C.up : C.down; g.textAlign = "center"; g.fillText(text, xe, yl + 0.5); g.restore();
      }
      if (!zones) label();
      function label() {
      if (t.i < a || t.i > z) return;
      var text = (up ? "▲ LONG " : "▼ SHORT ") + t.score, w; g.save(); g.font = "700 11px system-ui, sans-serif"; w = g.measureText(text).width + 14;
      var ly = up ? q.y(b[3]) + 20 : q.y(b[2]) - 20; g.fillStyle = up ? C.up : C.down; round(g, x - w / 2, ly - 10, w, 20, 3); g.fill(); g.fillStyle = up ? "#04150e" : "#fff"; g.textAlign = "center"; g.fillText(text, x, ly + 0.5); g.restore();
      }
    });
  }
  function box(g, x, y1, w, y2, fill, edge) { g.fillStyle = fill; g.fillRect(x, Math.min(y1, y2), w, Math.abs(y2 - y1)); g.strokeStyle = edge; g.globalAlpha = 0.7; g.strokeRect(x + 0.5, Math.min(y1, y2) + 0.5, w - 1, Math.max(0, Math.abs(y2 - y1) - 1)); g.globalAlpha = 1; }
  function round(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  function axisTags(g, q, tags, x) {     // push labels apart so none hides another
    g.save(); g.font = "700 11px system-ui, sans-serif"; g.textAlign = "center";
    var list = tags.map(function (t) { return { y: q.y(t[0]), t: t }; }).sort(function (m, n) { return m.y - n.y; });
    list.forEach(function (o, k) { if (k) o.y = Math.max(o.y, list[k - 1].y + 20); });
    list.forEach(function (o) { g.fillStyle = o.t[2]; round(g, x + 1, o.y - 9, RIGHT - 3, 18, 2); g.fill(); g.fillStyle = o.t[3]; g.fillText(o.t[1], x + RIGHT / 2, o.y + 0.5); });
    g.restore();
  }
  function cross(g, q, plotW) {
    if (hover.x > plotW || hover.y > q.bottom) return;
    g.strokeStyle = "#5d687d"; g.setLineDash([4, 4]); line(g, hover.x, q.top, hover.x, q.bottom); line(g, 0, hover.y, plotW, hover.y); g.setLineDash([]);
    g.fillStyle = "#2b3448"; round(g, plotW + 1, hover.y - 9, RIGHT - 3, 18, 2); g.fill(); g.fillStyle = C.white; g.textAlign = "center"; g.fillText(price(q.p(hover.y)), plotW + RIGHT / 2, hover.y);
    var t = d.bars[0][0] + q.i(hover.x) * d.tf_s, s = day(t) + " " + clock(t), w = g.measureText(s).width + 12, x = Math.max(w / 2, Math.min(plotW - w / 2, hover.x));
    g.fillStyle = "#2b3448"; round(g, x - w / 2, q.bottom + 2, w, 18, 2); g.fill(); g.fillStyle = C.white; g.fillText(s, x, q.bottom + 11);
  }
  function legend(i) {
    var b = d.bars[i], c = b[4] >= b[1] ? "up" : "dn", v = function (n) { return '<b class="' + c + '">' + price(n) + "</b>"; };
    $("btLegend").innerHTML = "<strong>" + NAMES[d.coin] + " / TetherUS</strong> <span>" + d.tf + ", Binance</span> " + (hover ? "O " + v(b[1]) + " H " + v(b[2]) + " L " + v(b[3]) + " " : "") + "C " + v(b[4]) +
      (d.age_s > 90 ? ' <span class="dn">' + Math.round(d.age_s / 60) + " min old</span>" : "") + "<small>Real prices, simulated trades</small>";
  }
  function shape(g, q, s, plotW) {
    if ((s.c || "BTC") !== d.coin) return;
    if (s.tf && s.k !== "level" && s.tf !== d.tf) return;     // lines and boxes belong to the candle size they were drawn on
    var X = function (t) { return q.x((t - d.bars[0][0]) / d.tf_s); };
    g.strokeStyle = "#6aa0ff"; g.lineWidth = 1.5;
    if (s.k === "level") line(g, 0, q.y(s.p1), plotW, q.y(s.p1));
    else if (s.k === "line") line(g, X(s.t1), q.y(s.p1), X(s.t2), q.y(s.p2));
    else { g.fillStyle = "rgba(106,160,255,.12)"; var x = Math.min(X(s.t1), X(s.t2)), y = Math.min(q.y(s.p1), q.y(s.p2)), w = Math.abs(X(s.t2) - X(s.t1)), h = Math.abs(q.y(s.p2) - q.y(s.p1)); g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); }
    g.lineWidth = 1;
  }

  // ---------- mouse and touch: drag moves, pinch or wheel zooms, tools draw
  function pointer() {
    var cv = $("btCv"), pts = {}, from = null, pinch = 0;
    function pos(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function gap() { var k = Object.keys(pts); return Math.abs(pts[k[0]].x - pts[k[1]].x) || 1; }
    cv.addEventListener("pointerdown", function (e) {
      if (!d) return; cv.setPointerCapture(e.pointerId); pts[e.pointerId] = pos(e);
      if (Object.keys(pts).length === 2) { pinch = gap(); from = null; draft = null; return; }
      var p = pos(e), q = geo(); from = { x: p.x, right: right };
      if (tool !== "cross") { var t = d.bars[0][0] + q.i(p.x) * d.tf_s; draft = { k: tool, c: d.coin, tf: d.tf, t1: t, t2: t, p1: q.p(p.y), p2: q.p(p.y) }; }
      hover = p; drawSoon();
    });
    cv.addEventListener("pointermove", function (e) {
      if (!d) return; var p = pos(e); hover = p;
      if (pts[e.pointerId]) pts[e.pointerId] = p;
      if (Object.keys(pts).length === 2) { var n = gap(); zoom(pinch / n); pinch = n; hover = null; }
      else if (draft) { var q = geo(); draft.t2 = d.bars[0][0] + q.i(p.x) * d.tf_s; draft.p2 = q.p(p.y); if (draft.k === "level") draft.p1 = draft.p2; }
      else if (from && pts[e.pointerId]) right = Math.max(0, Math.min(at - 5, Math.round(from.right + (p.x - from.x) / geo().slot)));
      drawSoon();
    });
    function up(e) {
      delete pts[e.pointerId]; from = null;
      if (draft && e.type === "pointerup") { if (draft.k === "level" || draft.t1 !== draft.t2) { drawings = drawings.concat(draft).slice(-40); save("draw", JSON.stringify(drawings)); } tool = "cross"; paint(); }
      draft = null; if (e.pointerType !== "mouse") hover = null; drawSoon();
    }
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", function () { hover = null; drawSoon(); });
    cv.addEventListener("wheel", function (e) { e.preventDefault(); zoom(e.deltaY > 0 ? 1.12 : 0.89); }, { passive: false });
  }

  // ---------- data
  function say(t) { if (built) $("btMsg").textContent = t; }
  function pull(force) {
    if (!window.DD || !window.DD.api || (busy && !force)) return;
    pullFlow();
    if (replay) return;                             // replay runs on the candles it started with
    busy = true; var my = ++seq;
    window.DD.api("/api/btc?tf=" + tf + "&coin=" + coin).then(function (r) {
      if (my !== seq || replay) return;
      if (!r.bars.length) throw new Error("Binance sent no candles. Trying again soon.");
      d = r; err = ""; at = d.bars.length - 1;
      var list = (pick ? d.ind[pick] : d).trades, t = list[list.length - 1], id = t ? pick + d.tf + d.bars[t.i][0] : "";
      if (lastSignal !== null && id && id !== lastSignal && t.out_i === null) {
        if (on() && built) stamp(word(t.side), cls(t.side));
        if (alertOn) { window.DD.toast(d.coin + " " + d.tf + ": " + (pick ? PICKS[pick][0] + " " : "") + word(t.side) + " " + t.score + " at " + price(t.entry) + ", stop " + price(t.stop)); if (navigator.vibrate) navigator.vibrate([120, 60, 120]); }
      }
      lastSignal = id; paint();
    }).catch(function (e) { if (my !== seq) return; err = e.message; if (!d) say(err); paint(); }).then(function () { if (my === seq) busy = false; });
  }
  function pullNews() {
    if (!window.DD || !window.DD.api) return;
    var c = coin;
    window.DD.api("/api/btc/news?coin=" + c).then(function (r) { if (c !== coin) return; news = r; newsErr = r.items.length || !r.failed.length ? "" : "The news sites did not answer. Trying again soon."; if (built) paintNews(); })
      .catch(function (e) { newsErr = e.message; if (built) paintNews(); });
  }
  // Claude decides (app/btcai.py): off until switched on, live candles only
  function paintAi() {
    var a = ai, when = function (t) { return day(t + 900) + " " + clock(t + 900); };
    if (!a) { $("btAi").innerHTML = "<h2>Claude decides</h2><p class=\"bt-empty\">" + esc(aiErr || "Loading…") + "</p>"; return; }
    var head = "<h2>" + (a.key ? esc(a.model) : "Claude") + " decides <small>paper only</small></h2>";
    if (!a.key) {
      $("btAi").innerHTML = head + '<div class="bt-aibar"><button type="button" class="bt-copy" data-btai="copy">Copy ' + coin + ' for Claude</button></div>' + copyBox() +
        '<p class="bt-empty">Copies the live chart, score and news as a question. Paste it into the Claude app: it uses your Claude plan, no API key. For automatic decisions the desk needs your own ANTHROPIC_API_KEY in the .env file, which is paid separately.</p>';
      return;
    }
    var live = a.log[0], x = a.test && (!live || a.test.t >= live.t) ? a.test : live, c = x && (x.call === "LONG" ? "up" : x.call === "SHORT" ? "dn" : "");
    var rec = function (n, r) { return n ? n + ", average " + signed(r, 2) + "R" : "none yet"; };
    $("btAi").innerHTML = head + '<div class="bt-aibar"><button type="button" data-btai="on" aria-pressed="' + a.on + '">' + (a.on ? "On: decides new BTC, ETH and SOL signals" : "Off: switch on") + '</button><button type="button" data-btai="ask"' + (a.busy ? " disabled" : "") + ">" + (a.busy ? "Thinking…" : "Ask about " + coin) + '</button><button type="button" data-btai="copy">Copy for Claude</button></div>' + copyBox() +
      (a.error || aiErr ? '<p class="bt-aierr">' + esc(a.error || aiErr) + "</p>" : "") +
      (x ? '<div class="bt-aicall"><em class="bt-call ' + c + '">' + esc(x.call) + "</em><div><p><b>" + esc(x.by) + "</b> on " + esc(x.coin) + ", " + when(x.t) + (x === a.test ? ", test, not traded" : "") + "</p><p>" + esc(x.reason) + '</p><p class="bt-hint">Could fail because: ' + esc(x.risk) + "</p></div></div>"
        : '<p class="bt-empty">' + (a.on ? "Waiting for the next 15m signal on BTC, ETH or SOL." : "Switch it on, or tap Ask for one opinion on this coin.") + "</p>") +
      '<dl class="bt-kv"><div><dt>Trades it took</dt><dd>' + rec(a.taken, a.taken_r) + "</dd></div><div><dt>Signals it skipped</dt><dd>" + rec(a.skipped, a.skipped_r) + "</dd></div><div><dt>Paper balance</dt><dd>$" + px(a.bal) + "</dd></div><div><dt>Spent on Claude, about</dt><dd>$" + px(a.spent, 2) + "</dd></div></dl>" +
      (a.log.length ? '<div class="bt-trades">' + a.log.map(function (l) { return '<span class="' + (l.r == null ? "" : l.r > 0 ? "up" : "dn") + '" title="' + when(l.t) + '">' + esc(l.coin + " " + l.call) + " " + (l.r == null ? "open" : signed(l.r, 1) + "R") + "</span>"; }).join("") + "</div>" : "") +
      '<p class="bt-hint">Works while the desk is running. Uses your Anthropic credit, ' + a.left + " of " + a.cap + " calls left today. It helps only if the trades it took do better than the ones it skipped, over 50 or more.</p>";
  }
  // The question as text for the Claude app. If the browser blocks copying, it is shown to copy by hand.
  function copyBox() { return copyText ? '<label class="bt-hint" for="btCopy">Copying was blocked. Hold on the text, select all and copy.</label><textarea id="btCopy" readonly rows="4">' + esc(copyText) + "</textarea>" : ""; }
  function copyAsk() {
    if (!window.DD || !window.DD.api) return;
    copyText = "";
    window.DD.api("/api/btc/prompt?coin=" + coin).then(function (r) {
      return (navigator.clipboard ? navigator.clipboard.writeText(r.text) : Promise.reject()).then(function () { window.DD.toast("Copied. Paste it into the Claude app."); }, function () { copyText = r.text; }).then(paintAi);
    }).catch(function (e) { window.DD.toast(e.message); });
  }
  function pullAi(body) {
    if (!window.DD || !window.DD.api) return;
    if (body && body.ask && ai) { ai.busy = true; paintAi(); }
    window.DD.api("/api/btc/ai", body ? { method: "POST", body: JSON.stringify(body) } : undefined).then(function (r) { ai = r; aiErr = ""; if (built) paintAi(); })
      .catch(function (e) { aiErr = e.message; if (ai) ai.busy = false; if (built) paintAi(); });
  }
  function pullBreakout() {
    if (!window.DD || !window.DD.api) return;
    window.DD.api("/api/btc/breakout").then(function (r) { brk = r; brkErr = ""; if (built) paintBreakout(); })
      .catch(function (e) { brkErr = e.message; if (built) paintBreakout(); });
  }
  function open() { if (!on()) return; build(); paint(); pull(); if (!news || newsErr) pullNews(); if (!brk || brkErr) pullBreakout(); pullAi(); }
  setInterval(function () { if (!document.hidden && (on() || alertOn)) pull(); }, POLL_MS);
  setInterval(function () { if (!document.hidden && on()) { pullNews(); pullBreakout(); } }, NEWS_MS);
  setInterval(function () { if (!document.hidden && on() && ai && ai.key && !ai.busy) pullAi(); }, 30000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && on()) pull(); });
  window.addEventListener("hashchange", open);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", open); else open();
})();
