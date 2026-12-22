/* DualDesk Paper — orderflow: Footprint view + chart overlays (volume profile, large trades, imbalance zones,
   entry/SL/TP of an open paper position). Reads only /api/coin/{mint}/orderflow, which is built from real pool swaps.
   "sell x buy" = USD of swaps that sold into the pool x swaps that bought from it at that price level. */
(function () {
  "use strict";
  var PREF = "ddp_of";   // {fp: bool, ov: bool, sig: bool}
  var pref = (function () { try { return JSON.parse(localStorage.getItem(PREF) || "{}") || {}; } catch (e) { return {}; } })();
  if (pref.ov == null) pref.ov = true;
  if (pref.sig == null) pref.sig = true;   // BUY / SELL chart signals, on by default
  function save() { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (e) {} }
  var data = null, key = "", busy = false, timer = null, scrolled = "";
  var bn = null, bnAt = 0, bnRun = true;   // 🔔 Agent auto-buy-on-BUY-NOW watches ({mint: entry}) and whether the Agent runs
  var C = { buy: "#2ee6c1", sell: "#f07178", imb: "#4ea1ff", txt: "#c9d3e0", mute: "#6b7686", poc: "#e8edf5", amber: "#f5c451" };

  function DC() { return window.DDCoin || null; }
  function chartSignals() { var d = DC(); return d && d._signals ? d._signals() : []; }   // was missing: footprint crashed with signals on
  function st() { var d = DC(); return d && d.state ? d.state() : {}; }
  function money(v) { var d = DC(); return d && d._fmt ? d._fmt(v) : String(Math.round(v)); }
  function k(v) {
    v = Number(v) || 0; var a = Math.abs(v), s = v < 0 ? "-" : "";
    if (a >= 1e6) return s + (a / 1e6).toFixed(1) + "M";
    if (a >= 1e4) return s + Math.round(a / 1e3) + "k";
    if (a >= 1e3) return s + (a / 1e3).toFixed(1) + "k";
    return s + (a >= 10 ? Math.round(a) : a.toFixed(a >= 1 ? 0 : 1));
  }
  function signed(v) { return (v > 0 ? "+" : "") + k(v); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function inTrade() { return (location.hash || "").indexOf("#trade/") === 0; }
  function ofTf(tf) { return tf === "1" || tf === "5" || tf === "15" || tf === "60" ? tf : "15"; }

  // ------------------------------------------------------------ UI scaffold
  function ensure() {
    var box = document.querySelector(".cd-chartbox"), chart = document.getElementById("cdChart");
    if (!box || !chart) return null;
    var bar = document.getElementById("ofBar");
    if (!bar) {
      bar = document.createElement("div"); bar.id = "ofBar"; bar.className = "of-bar";
      chart.parentNode.insertBefore(bar, chart);
      var foot = document.createElement("div"); foot.id = "ofFoot"; foot.className = "of-foot"; foot.hidden = true;
      foot.innerHTML = '<div class="of-scroll"><canvas></canvas></div><p class="of-legend">Cells: <b class="s">sold</b> × <b class="b">bought</b> swap $ per price level · <b class="i">blue</b> = aggressive imbalance (≥ 3× diagonal) · outlined = POC · <b style="color:#f5c451">amber</b> = exhaustion (◆ sellers out at a low = bullish, ◆ buyers out at a high = bearish) · Δ buy − sell · Σ total. A DEX pool has no order book: this is executed swap flow.</p>';
      chart.parentNode.insertBefore(foot, chart.nextSibling);
      var now = document.createElement("div"); now.id = "ofNow"; now.className = "of-now"; now.hidden = true;
      now.setAttribute("role", "status"); now.setAttribute("aria-live", "polite");
      foot.parentNode.insertBefore(now, foot);
      var stats = document.createElement("p"); stats.id = "ofStats"; stats.className = "of-stats";
      foot.parentNode.insertBefore(stats, foot.nextSibling);
    }
    return bar;
  }
  function renderBar() {
    var bar = ensure(); if (!bar) return;
    var s = st(), gt = s.view === "gt";
    bar.hidden = gt;
    bar.innerHTML = '<div class="of-seg"><button type="button" data-of="chart" class="' + (!pref.fp ? "on" : "") + '">Chart</button>' +
      '<button type="button" data-of="fp" class="' + (pref.fp ? "on" : "") + '">Footprint</button></div>' +
      '<button type="button" data-of="ov" class="of-chip' + (pref.ov ? " on" : "") + '" title="Volume profile, large trades, imbalance zones, entry/SL/TP">Orderflow ' + (pref.ov ? "on" : "off") + "</button>" +
      '<button type="button" data-of="sig" class="of-chip of-sig' + (pref.sig ? " on" : "") + '" title="BUY / SELL signals on closed candles (orderflow swaps, or EMA 9/21 + RSI + volume)">Signals ' + (pref.sig ? "on" : "off") + "</button>";
    var box = document.querySelector(".cd-chartbox");
    if (box) box.classList.toggle("of-fp", !!pref.fp && !gt);
    var foot = document.getElementById("ofFoot"); if (foot) foot.hidden = !pref.fp || gt;
    renderStats();
  }
  // ▲ BUY NOW / ▼ SELL NOW / WAIT: the Orderflow preset's own entry/exit rules on this footprint (server: _of_now)
  function renderNow() {
    var el = document.getElementById("ofNow"); if (!el) return;
    var s = st(), n = data && data.now;
    if (s.view === "gt" || !pref.fp || !n) { el.hidden = true; return; }
    var lab = n.action === "buy" ? "▲ BUY NOW" : n.action === "sell" ? "▼ SELL NOW" : "WAIT";
    var held = data.position ? (n.action === "sell" ? " · you hold this coin" : "") : (n.action === "sell" ? " · don't buy now" : "");
    el.hidden = false; el.className = "of-now " + n.action;
    el.innerHTML = "<b>" + lab + "</b><span>" + esc(n.why || "") + esc(held) + "</span><small>Orderflow preset rules · paper signal, not advice</small>" + bnButton(s.mint);
  }
  // 🔔 Agent auto-buy: watch this coin and let the Paper Agent buy it the first time this strip says BUY NOW
  function bnButton(mint) {
    if (!mint || data && data.position) return "";
    var w = bn && bn[mint];
    if (!w) return '<button type="button" class="of-bn" data-ofbn="1">🔔 Agent: buy when BUY NOW shows</button>';
    var note = !bnRun ? " · start the Agent for this to work" : w.call === "blocked" ? " · " + w.why : "";
    return '<button type="button" class="of-bn on" data-ofbn="0">🔔 Agent watching for BUY NOW (' + Math.ceil((w.left_s || 0) / 60) + " min left) · tap to stop" + esc(note) + "</button>";
  }
  function loadBn(force) {
    var api = (window.DD || {}).api;
    if (!api || (!force && Date.now() - bnAt < 10000)) return;
    bnAt = Date.now();
    api("/api/agent/buynow").then(function (d) { setBn(d); }).catch(function () {});
  }
  function setBn(d) {
    bn = {}; (d.buynow || []).forEach(function (x) { bn[x.mint] = x; });
    bnRun = d.running !== false; renderNow();
  }
  function renderStats() {
    renderNow();
    var el = document.getElementById("ofStats"); if (!el) return;
    var s = st();
    if (s.view === "gt" || (!pref.fp && !pref.ov)) { el.hidden = true; return; }
    el.hidden = false;
    if (!data) { el.textContent = "Orderflow: loading swaps…"; return; }
    var cv = data.coverage || {}, x = data.stats || {}, parts = [];
    if (cv.note) parts.push(cv.note);
    if (x.bars) {
      parts.push("Δ " + signed(x.cum_delta) + " (last " + signed(x.last_delta) + ")");
      parts.push("imbalances " + x.buy_imb + " buy / " + x.sell_imb + " sell");
      if (x.last_poc != null) parts.push("POC " + money(x.last_poc));
      if (x.aggressive && x.aggressive !== "mixed") parts.push("aggressive " + (x.aggressive === "buy" ? "buying" : "selling"));
    }
    parts.push((cv.trades || 0) + " swaps · GeckoTerminal");
    if (cv.unpriced) parts.push(cv.unpriced + " without price skipped");
    var p = data.position;
    if (p) parts.push("Entry " + money(p.entry_mc) + (p.sl_mc ? " · SL " + money(p.sl_mc) : "") + (p.tp_mc ? " · TP " + money(p.tp_mc) : "") + (p.basis === "net" ? " (net-based, approx.)" : ""));
    el.innerHTML = parts.map(esc).join(" · ");
  }

  // ------------------------------------------------------------ data
  function load(force) {
    var s = st(); if (!s.mint || !inTrade() || document.hidden || s.view === "gt" || s.ready === false) return;   // coin.js calls reload() once the timeframe is known
    if (!pref.fp && !pref.ov) return;
    var tf = ofTf(s.tf), kk = s.mint + "|" + tf;
    if (kk !== key) { data = null; key = kk; draw(); }
    if (busy && !force) return;
    busy = true;
    var api = (window.DD || {}).api;
    if (!api) { busy = false; return; }
    loadBn(false);
    api("/api/coin/" + s.mint + "/orderflow?tf=" + tf + "&bars=30").then(function (d) {
      if (key !== kk) return;
      data = d; draw();
    }).catch(function (e) { console.warn("orderflow", e && e.message); }).then(function () { busy = false; });
  }
  function draw() {
    renderBar();
    if (pref.fp) drawFootprint();
    var d = DC(); if (d && d._redraw && pref.ov) d._redraw();
  }

  // ------------------------------------------------------------ footprint canvas
  function drawFootprint() {
    var foot = document.getElementById("ofFoot"); if (!foot || foot.hidden) return;
    var sc = foot.querySelector(".of-scroll"), cv = foot.querySelector("canvas");
    var bars = (data && data.bars) || [], tick = data && data.tick;
    var g = cv.getContext("2d"), dpr = window.devicePixelRatio || 1, W0 = sc.clientWidth || 320;
    if (!bars.length || !tick) {
      cv.width = W0 * dpr; cv.height = 120 * dpr; cv.style.width = W0 + "px"; cv.style.height = "120px";
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W0, 120);
      g.fillStyle = C.mute; g.font = "12px system-ui,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(data ? "No swaps on the tape yet: bars fill in as real trades arrive" : "Loading footprint…", W0 / 2, 60);
      return;
    }
    bars = bars.slice(-14);
    var hiP = -Infinity, loP = Infinity, maxAbs = 0;
    bars.forEach(function (b) { (b.levels || []).forEach(function (lv) { hiP = Math.max(hiP, lv.p); loP = Math.min(loP, lv.p); maxAbs = Math.max(maxAbs, Math.abs(lv.buy - lv.sell)); }); });
    if (!isFinite(hiP)) { hiP = loP = 0; }
    var rows = Math.round((hiP - loP) / tick) + 1;
    var RH = 17, HD = 34, colW = Math.max(86, Math.floor((W0 - 54) / Math.max(1, bars.length))), AX = 54;
    var W = Math.max(W0, bars.length * colW + AX), H = HD * 2 + rows * RH + 14;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    function yOf(p) { return HD + Math.round((hiP - p) / tick) * RH; }
    function yPx(p) { return HD + (hiP + tick - p) / tick * RH; }   // continuous (candle body/wick)
    g.textBaseline = "middle";
    // price axis on the right
    g.font = "10px system-ui,sans-serif"; g.textAlign = "left"; g.fillStyle = C.mute;
    var every = Math.max(1, Math.round(rows / 10));
    for (var r = 0; r < rows; r += every) g.fillText(money(hiP - r * tick), bars.length * colW + 4, HD + r * RH + RH / 2);
    bars.forEach(function (b, j) {
      var x0 = j * colW, cx = x0 + 12, cw = colW - 16;
      // candle body on the left of the column
      if (b.o != null && b.c != null) {
        var up = b.c >= b.o, col = up ? C.buy : C.sell, top = Math.max(HD, yPx(Math.max(b.o, b.c))), bot = Math.min(H - HD - 14, yPx(Math.min(b.o, b.c)));
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
        g.beginPath(); g.moveTo(x0 + 5, Math.max(HD, yPx(b.h))); g.lineTo(x0 + 5, Math.min(H - HD - 14, yPx(b.l))); g.stroke();
        g.fillRect(x0 + 3, top, 5, Math.max(2, bot - top));
      }
      // header / footer: delta and total
      var dc = b.delta > 0 ? C.buy : b.delta < 0 ? C.sell : C.mute;
      g.textAlign = "center"; g.font = "bold 11px system-ui,sans-serif";
      [[10, 24], [H - HD + 4, H - HD + 18]].forEach(function (yy, idx) {
        var a = idx === 0 ? ["Δ " + signed(b.delta), "Σ " + k(b.total)] : ["Σ " + k(b.total), "Δ " + signed(b.delta)];
        g.fillStyle = a[0].charAt(0) === "Δ" ? dc : C.txt; g.fillText(b.no_ticks ? "—" : a[0], cx + cw / 2, yy[0]);
        g.fillStyle = a[1].charAt(0) === "Δ" ? dc : C.txt; g.font = "10px system-ui,sans-serif"; g.fillText(b.no_ticks ? "" : a[1], cx + cw / 2, yy[1]);
        g.font = "bold 11px system-ui,sans-serif";
      });
      g.fillStyle = C.mute; g.font = "10px system-ui,sans-serif";
      var d = new Date(b.t * 1000), pz = function (n) { return (n < 10 ? "0" : "") + n; };
      g.fillText(pz(d.getHours()) + ":" + pz(d.getMinutes()), cx + cw / 2, H - 6);
      if (pref.sig) {
        var fsg = null; chartSignals().forEach(function (z) { if (z.time === b.t) fsg = z; });
        if (fsg) {
          var fb = fsg.side === "buy";
          g.fillStyle = fb ? C.buy : C.sell; g.font = "bold 10px system-ui,sans-serif"; g.textAlign = "left";
          g.fillText(fb ? "▲ BUY" : "▼ SELL", x0 + 2, 4);
        }
      }
      if (b.no_ticks) {
        g.fillStyle = C.mute; g.fillText("no swaps", cx + cw / 2, HD + rows * RH / 2);
        return;
      }
      // finished auction: amber outline on the exhausted extreme level + a label on the bar
      var trd = (b.levels || []).filter(function (lv) { return lv.buy || lv.sell; });
      var exP = b.exhaust === "sell" && trd.length ? trd[trd.length - 1].p : b.exhaust === "buy" && trd.length ? trd[0].p : null;
      if (exP != null) {   // label just under the low (sellers out) or just over the high (buyers out)
        g.fillStyle = C.amber; g.font = "bold 9px system-ui,sans-serif"; g.textAlign = "center";
        g.fillText(b.exhaust === "sell" ? "◆ sellers out" : "◆ buyers out", cx + cw / 2, b.exhaust === "sell" ? yOf(exP) + RH + 7 : yOf(exP) - 6);
      }
      (b.levels || []).forEach(function (lv) {
        var yy = yOf(lv.p), net = lv.buy - lv.sell, a = maxAbs ? 0.1 + 0.55 * Math.abs(net) / maxAbs : 0.1;
        if (lv.buy || lv.sell) {
          g.fillStyle = net >= 0 ? "rgba(46,230,193," + a.toFixed(3) + ")" : "rgba(240,113,120," + a.toFixed(3) + ")";
          g.fillRect(cx, yy + 1, cw, RH - 2);
        } else {
          g.fillStyle = "rgba(255,255,255,.03)"; g.fillRect(cx, yy + 1, cw, RH - 2);
        }
        if (b.poc === lv.p) { g.strokeStyle = C.poc; g.lineWidth = 1.6; g.strokeRect(cx + 0.5, yy + 0.8, cw - 1, RH - 1.6); }
        if (exP === lv.p) { g.strokeStyle = C.amber; g.lineWidth = 2; g.strokeRect(cx + 1, yy + 1.2, cw - 2, RH - 2.4); }
        var sTxt = k(lv.sell), bTxt = k(lv.buy), mid = cx + cw / 2;
        g.font = (lv.sell_imb ? "bold " : "") + "10px system-ui,sans-serif"; g.textAlign = "right";
        g.fillStyle = lv.sell_imb ? C.imb : C.txt; g.fillText(sTxt, mid - 5, yy + RH / 2);
        g.textAlign = "center"; g.fillStyle = C.mute; g.font = "10px system-ui,sans-serif"; g.fillText("×", mid, yy + RH / 2);
        g.font = (lv.buy_imb ? "bold " : "") + "10px system-ui,sans-serif"; g.textAlign = "left";
        g.fillStyle = lv.buy_imb ? C.imb : C.txt; g.fillText(bTxt, mid + 5, yy + RH / 2);
      });
    });
    var mk = key + "|" + bars.length;
    if (scrolled !== mk) { sc.scrollLeft = sc.scrollWidth; scrolled = mk; }
  }

  // ------------------------------------------------------------ overlays on the desk chart (called by coin.js)
  function pill(g, x, y, text, bg, fg, alignRight) {
    g.font = "bold 10px system-ui,sans-serif";
    var w = g.measureText(text).width + 8, xx = alignRight ? x - w : x;
    g.fillStyle = bg; g.fillRect(xx, y - 7, w, 14);
    g.fillStyle = fg; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(text, xx + 4, y);
    return w;
  }
  function overlay(g, geo, o) {
    if (!pref.ov || !data || !geo || pref.fp) return;
    var s = st(); if (!s.mint || key.indexOf(s.mint + "|") !== 0) return;
    var cs = geo.cs, top = o.PT, bot = o.PT + o.priceH, iw = geo.iw, tick = data.tick;
    function inY(v) { return v >= geo.lo && v <= geo.hi; }
    function idxOf(ts) {   // candle index containing ts
      var lo = 0, hi = cs.length - 1, ans = -1;
      while (lo <= hi) { var m = (lo + hi) >> 1; if (cs[m][0] <= ts) { ans = m; lo = m + 1; } else hi = m - 1; }
      return ans;
    }
    var nVis = Math.round(iw / geo.slot), right = geo.left + nVis - 1;
    g.save(); g.beginPath(); g.rect(0, top, iw, bot - top); g.clip();
    // 1) imbalance / high-volume zones
    (data.zones || []).forEach(function (z) {
      if (z.hi < geo.lo || z.lo > geo.hi) return;
      var y1 = geo.y(Math.min(z.hi, geo.hi)), y2 = geo.y(Math.max(z.lo, geo.lo)), x1 = 0;
      if (z.t != null) { var i = idxOf(z.t); if (i < geo.left) i = geo.left; if (i > right) return; x1 = geo.x(i) - geo.slot / 2; }
      var col = z.kind === "buy_imb" ? "46,230,193" : z.kind === "sell_imb" ? "240,113,120" : "245,196,81";
      g.fillStyle = "rgba(" + col + ",.13)"; g.fillRect(x1, y1, iw - x1, Math.max(2, y2 - y1));
      pill(g, Math.max(2, x1 + 2), (y1 + y2) / 2, z.label, "rgba(9,12,18,.8)", "rgb(" + col + ")");
    });
    // 2) volume profile (traded volume per level, right side)
    var pr = data.profile || {}, lv = pr.levels || [];
    if (lv.length && tick) {
      var vmax = 0; lv.forEach(function (l) { vmax = Math.max(vmax, l.buy + l.sell); });
      var PW = Math.min(90, iw * 0.24);
      lv.forEach(function (l) {
        if (!inY(l.p) && !inY(l.p + tick)) return;
        var ya = geo.y(l.p + tick), yb = geo.y(l.p), h = Math.max(1, yb - ya - 1), ws = PW * l.sell / vmax, wb = PW * l.buy / vmax;
        g.fillStyle = "rgba(240,113,120,.45)"; g.fillRect(iw - ws - wb, ya, ws, h);
        g.fillStyle = "rgba(46,230,193,.45)"; g.fillRect(iw - wb, ya, wb, h);
        if (pr.poc === l.p) { g.strokeStyle = C.poc; g.lineWidth = 1; g.strokeRect(iw - ws - wb, ya, ws + wb, h); }
      });
    }
    // 3) large-trade bubbles
    var big = (data.big || {}).trades || [], bmax = 0;
    big.forEach(function (t) { bmax = Math.max(bmax, t.usd); });
    big.forEach(function (t) {
      var i = idxOf(t.ts); if (i < geo.left || i > right || !inY(t.mc)) return;
      var r = 5 + 9 * Math.sqrt(t.usd / (bmax || 1)), x = geo.x(i), y = geo.y(t.mc), c = t.side === "buy" ? "46,230,193" : "240,113,120";
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = "rgba(" + c + ",.28)"; g.fill();
      g.lineWidth = 1.5; g.strokeStyle = "rgb(" + c + ")"; g.stroke();
      if (r >= 10) { g.fillStyle = "#e8edf5"; g.font = "bold 9px system-ui,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(k(t.usd), x, y); }
    });
    g.restore();
    // 4) open paper position: entry / SL / TP
    var p = data.position;
    if (p) {
      var approx = p.basis === "net" ? "≈" : "";
      [["TP2", p.tp2_mc, C.buy], ["TP", p.tp_mc, C.buy], ["Entry", p.entry_mc, "#9fb3ff"], [p.breakeven ? "SL (BE)" : "SL", p.sl_mc, C.sell]].forEach(function (L) {
        if (L[1] == null) return;
        var v = L[1], yy = geo.y(Math.max(geo.lo, Math.min(geo.hi, v))), off = v > geo.hi ? " ▲" : v < geo.lo ? " ▼" : "";
        yy = Math.max(top + 7, Math.min(bot - 7, yy));
        if (!off) { g.strokeStyle = L[2]; g.lineWidth = 1; g.setLineDash(L[0] === "Entry" ? [] : [4, 3]); g.beginPath(); g.moveTo(0, yy); g.lineTo(iw, yy); g.stroke(); g.setLineDash([]); }
        pill(g, iw - 2, yy, L[0] + " " + approx + money(v) + off, L[2], "#04120e", true);
      });
    }
  }

  // ------------------------------------------------------------ latest BUY / SELL signal line under the chart
  function drawSigLine() {
    var box = document.querySelector(".cd-chartbox"), chart = document.getElementById("cdChart");
    if (!box || !chart) return;
    var el = document.getElementById("sigLine");
    if (!el) {
      el = document.createElement("p"); el.id = "sigLine"; el.className = "of-stats sig-line";
      var st0 = document.getElementById("ofStats");
      var host = (st0 && st0.parentNode) || chart.parentNode;
      if (!host) return;
      host.insertBefore(el, st0 && st0.parentNode ? st0.nextSibling : chart.nextSibling);
    }
    var d = DC(), s = st(), sigs = d && d._signals ? (d._signals() || []) : [];
    if (!pref.sig || s.view === "gt" || pref.fp) { el.hidden = true; return; }
    el.hidden = false;
    if (!sigs.length) { el.textContent = "Signals: none on the closed candles yet"; return; }
    var X = sigs[sigs.length - 1], dt = new Date(X.time * 1000), pz = function (n) { return (n < 10 ? "0" : "") + n; };
    var nb = sigs.filter(function (x) { return x.side === "buy"; }).length;
    el.innerHTML = '<b class="' + (X.side === "buy" ? "sg-b" : "sg-s") + '">Latest ' + (X.side === "buy" ? "▲ BUY" : "▼ SELL") + "</b> " +
      esc(pz(dt.getHours()) + ":" + pz(dt.getMinutes()) + " · " + money(X.price) + " · " + X.reason + " (" + X.source + ")") +
      esc(" · " + nb + " buy / " + (sigs.length - nb) + " sell shown");
  }

  // ------------------------------------------------------------ wiring
  document.addEventListener("click", function (e) {
    var bb = e.target.closest("[data-ofbn]");
    if (bb) {
      var api = (window.DD || {}).api, m = st().mint, on = bb.dataset.ofbn === "1";
      if (!api || !m) return;
      bb.disabled = true;
      api("/api/agent/buynow/" + m, { method: "POST", body: JSON.stringify({ on: on }) }).then(function (d) {
        setBn(d);
        var t = (window.DD || {}).toast;
        if (t) t(on ? (d.running ? "Agent will buy this coin when BUY NOW shows (2 h watch)." : "Watching, but the Agent is stopped: start it in the Agent tab.") : "Stopped watching for BUY NOW.");
      }).catch(function (er) { bb.disabled = false; var t = (window.DD || {}).toast; if (t) t(er.message, "error"); });
      return;
    }
    var b = e.target.closest("[data-of]");
    if (b) {
      var a = b.dataset.of;
      if (a === "fp") pref.fp = true; else if (a === "chart") pref.fp = false; else if (a === "ov") pref.ov = !pref.ov; else if (a === "sig") pref.sig = !pref.sig;
      var dc = DC(); if (a === "sig" && dc && dc._redraw) { renderBar(); dc._redraw(); return; }
      save(); draw(); load(true); return;
    }
    if (e.target.closest("[data-cdtf],[data-cdsrc]")) setTimeout(function () { renderBar(); load(true); }, 0);
  });
  window.addEventListener("resize", function () { if (pref.fp) drawFootprint(); });
  document.addEventListener("ddtoken", function () { data = null; key = ""; scrolled = ""; setTimeout(function () { renderBar(); load(true); }, 50); });
  timer = setInterval(function () { if (inTrade() && !document.hidden) { renderBar(); load(false); } }, 10000);
  window.DDOrderflow = { signalsOn: function () { return !!pref.sig; }, overlay: function (g, geo, o) { overlay(g, geo, o); try { drawSigLine(); } catch (e) { console.warn("signals", e); } }, reload: function () { load(true); }, _data: function () { return data; } };
})();
