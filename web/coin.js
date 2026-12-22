/* DualDesk Paper — coin detail (chart, metrics, clusters, activity, holders). Reads only our own /api/coin/* endpoints. */
(function () {
  "use strict";
  var tfPicked = false;   // false = timeframe follows the coin's age (server's auto_tf) until the user taps one
  var mint = "", tf = "15", ov = null, ch = null, tr = null, timers = [], busy = {};
  function DD() { return window.DD || {}; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function api(p) { return DD().api(p); }
  function usd(v) {
    v = Number(v); if (!isFinite(v) || !v) return "—";
    if (v >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (v >= 1e3) return "$" + (v / 1e3).toFixed(v >= 1e5 ? 0 : 1) + "K";
    return "$" + v.toFixed(v >= 100 ? 0 : 2);
  }
  function pct(v, d) { return v == null || !isFinite(v) ? "—" : Number(v).toFixed(d == null ? 1 : d) + "%"; }

  // ---------------------------------------------------------------- chart (live + interactive)
  var view = { count: 80, right: null, touch: false };
  // Desk vs GeckoTerminal chart switch
  var PREF_KEY = "ddp_chart_src";
  // Desk chart always first: the GeckoTerminal embed is a heavy page that lagged the phone; it loads only when tapped.
  function pref() { return "desk"; }
  var slowDesk = false;
  var chId = 0, tfTold = "";
  var viewSrc = pref(), autoWhy = "", loadStart = 0, lastOk = 0, chErr = false, loaded = false, autoOff = false;
  var gestures = [];
  function allCandles() { return (ch && ch.candles) || []; }
  function liveMc() {
    var st = DD().state || {}, t = st.token;
    if (t && String(t.mint) === mint && t.mc_usd) return Number(t.mc_usd);   // same value the header shows
    return ch && ch.mc ? Number(ch.mc) : null;
  }
  function series() {
    // copy + live last candle (moves between server polls using the header's current MC)
    var cs = allCandles().map(function (c) { return c.slice(); });
    var mc = liveMc();
    if (!cs.length) return cs;
    if (mc) {
      var step = (ch.step || parseInt(tf, 10) * 60), cur = Math.floor(Date.now() / 1000 / step) * step, last = cs[cs.length - 1];
      if (cur > last[0]) cs.push([cur, last[4], Math.max(last[4], mc), Math.min(last[4], mc), mc, 0]);
      else { last[2] = Math.max(last[2], mc); last[3] = Math.min(last[3], mc); last[4] = mc; }
    }
    return cs;
  }
  function fmtTime(ts) {
    var d = new Date(ts * 1000), p = function (n) { return (n < 10 ? "0" : "") + n; };
    return p(d.getHours()) + ":" + p(d.getMinutes());
  }
  var geo = null;
  function drawChart() {
    var box = $("cdChart"); if (!box) return;
    var body = $("tradeBody");
    var cs = series();
    if (body) body.classList.add("has-cd");   // the old embedded chart lower on the page never shows
    if (!cs.length) { box.innerHTML = '<div class="cd-empty">' + (ch ? "No candle data yet" : "Loading chart…") + "</div>"; geo = null; return; }
    var W = box.clientWidth || 320, H = 280, PR = 58, PT = 10, PB = 18, VH = 46, dpr = window.devicePixelRatio || 1;
    var cv = box.querySelector("canvas");
    if (!cv) { box.innerHTML = '<canvas></canvas>'; cv = box.querySelector("canvas"); bindGestures(cv); }
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
    cv.style.touchAction = "none";
    var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    var n = cs.length, cnt = Math.max(10, Math.min(view.count, n)), right = view.right == null ? n - 1 : Math.max(cnt - 1, Math.min(view.right, n - 1));
    var left = Math.max(0, right - cnt + 1); right = Math.min(n - 1, left + cnt - 1);
    var vis = cs.slice(left, right + 1);
    var al = ch && ch.alert, lo = Infinity, hi = -Infinity, vmax = 0;
    vis.forEach(function (c) { lo = Math.min(lo, c[3]); hi = Math.max(hi, c[2]); vmax = Math.max(vmax, c[5] || 0); });
    var cur = liveMc() || cs[n - 1][4];
    if (right === n - 1) { lo = Math.min(lo, cur); hi = Math.max(hi, cur); }
    if (al && al.mc && al.mc > lo * 0.2 && al.mc < hi * 3) { lo = Math.min(lo, al.mc); hi = Math.max(hi, al.mc); }
    var pad = (hi - lo) * 0.08 || hi * 0.05; lo -= pad; hi += pad;
    var iw = W - PR, nb = right - left + 1, slot = iw / nb, bw = Math.max(1, Math.min(18, slot * 0.7));
    var priceH = H - PT - PB - VH - 6, volTop = PT + priceH + 6;
    function y(v) { return PT + (hi - v) / (hi - lo) * priceH; }
    function x(i) { return (i - left + 0.5) * slot; }
    geo = { left: left, slot: slot, cs: cs, x: x, y: y, W: W, H: H, iw: iw, PR: PR, lo: lo, hi: hi };
    g.font = "10px system-ui,sans-serif"; g.textBaseline = "middle";
    g.strokeStyle = "rgba(255,255,255,.06)"; g.fillStyle = "#6b7686"; g.lineWidth = 1; g.setLineDash([]);
    for (var k = 0; k <= 4; k++) {
      var v = lo + (hi - lo) * k / 4, yy = y(v);
      g.beginPath(); g.moveTo(0, yy); g.lineTo(iw, yy); g.stroke(); g.fillText(usd(v), iw + 4, yy);
    }
    vis.forEach(function (c, j) {
      var i = left + j, up = c[4] >= c[1], col = up ? "#2ee6c1" : "#f07178";
      g.strokeStyle = col; g.fillStyle = col;
      g.beginPath(); g.moveTo(x(i), y(c[2])); g.lineTo(x(i), y(c[3])); g.stroke();
      var top = y(Math.max(c[1], c[4])), h = Math.max(1, Math.abs(y(c[1]) - y(c[4])));
      g.fillRect(x(i) - bw / 2, top, bw, h);
      if (vmax > 0 && c[5]) {   // volume bars under the candles
        var vh = (c[5] / vmax) * VH;
        g.globalAlpha = 0.55; g.fillRect(x(i) - bw / 2, volTop + VH - vh, bw, vh); g.globalAlpha = 1;
      }
    });
    // time labels
    g.fillStyle = "#6b7686"; g.textAlign = "center";
    var every = Math.max(1, Math.round(nb / 4));
    for (var j2 = 0; j2 < nb; j2 += every) g.fillText(fmtTime(cs[left + j2][0]), x(left + j2), H - 8);
    g.textAlign = "left";
    if (al && al.mc && al.mc >= lo && al.mc <= hi) {
      var ay = y(al.mc);
      g.strokeStyle = "#f5c451"; g.lineWidth = 1.2; g.setLineDash([5, 4]);
      g.beginPath(); g.moveTo(0, ay); g.lineTo(iw, ay); g.stroke(); g.setLineDash([]);
      var lab = al.label + " alerted " + usd(al.mc), tw = g.measureText(lab).width + 10;
      g.fillStyle = "rgba(9,12,18,.85)"; g.fillRect(4, ay - 17, tw, 15);
      g.fillStyle = "#f5c451"; g.fillText(lab, 9, ay - 9.5);
    }
    if (right === n - 1) {
      var cy = Math.max(PT + 8, Math.min(PT + priceH - 8, y(cur)));
      g.fillStyle = "#2ee6c1"; g.fillRect(iw, cy - 9, PR - 2, 18);
      g.fillStyle = "#04120e"; g.font = "bold 11px system-ui,sans-serif"; g.fillText(usd(cur), iw + 4, cy);
    }
    if (window.DDOrderflow) { try { window.DDOrderflow.overlay(g, geo, { PT: PT, priceH: priceH }); } catch (e) { console.warn("orderflow overlay", e); } }
    // BUY / SELL signals (server: app/signals.py, closed bars only, alternating)
    var sigOn = !window.DDOrderflow || !window.DDOrderflow.signalsOn || window.DDOrderflow.signalsOn();
    var sigs = sigOn && viewSrc !== "gt" ? ((ch && ch.signals) || []) : [];
    if (sigs.length) {
      var byT = {}; cs.forEach(function (c, ii) { byT[c[0]] = ii; });
      var stepS = ch.step || parseInt(tf, 10) * 60;
      g.save(); g.textBaseline = "middle";
      var placed = [];
      sigs.forEach(function (sg) {
        var i = byT[sg.time];
        if (i == null) {   // tolerate a bar start offset
          for (var q = left; q <= right; q++) if (cs[q][0] <= sg.time && sg.time < cs[q][0] + stepS) { i = q; break; }
        }
        if (i == null || i < left || i > right) return;
        var buy = sg.side === "buy", col = buy ? "#19c79a" : "#ff5c6c", xx = geo.x(i);
        var c = cs[i], lab = buy ? "BUY" : "SELL";
        g.font = "bold 9px system-ui,sans-serif";
        var pw = g.measureText(lab).width + 8, ph = 13, tri = 5;
        var showLab = slot >= 7;
        var need = tri + 3 + (showLab ? ph + 2 : 0);
        var yTip, yBase, ly;
        if (buy) {
          yTip = y(c[3]) + 3; yBase = yTip + tri;
          ly = yBase + 2 + ph / 2;
          if (ly + ph / 2 > volTop - 1) { ly = volTop - 1 - ph / 2; }
        } else {
          yTip = y(c[2]) - 3; yBase = yTip - tri;
          ly = yBase - 2 - ph / 2;
          if (ly - ph / 2 < PT) ly = PT + ph / 2;
        }
        g.fillStyle = col; g.strokeStyle = "#090c12"; g.lineWidth = 1;
        g.beginPath();
        if (buy) { g.moveTo(xx, yTip); g.lineTo(xx - tri, yBase); g.lineTo(xx + tri, yBase); }
        else { g.moveTo(xx, yTip); g.lineTo(xx - tri, yBase); g.lineTo(xx + tri, yBase); }
        g.closePath(); g.fill();
        if (showLab) {
          var lx = Math.max(pw / 2 + 1, Math.min(iw - pw / 2 - 1, xx));
          var clash = placed.some(function (p) { return Math.abs(p.x - lx) < (p.w + pw) / 2 + 2 && Math.abs(p.y - ly) < ph + 1; });
          if (!clash) {
            g.fillStyle = col;
            if (g.roundRect) { g.beginPath(); g.roundRect(lx - pw / 2, ly - ph / 2, pw, ph, 3); g.fill(); }
            else g.fillRect(lx - pw / 2, ly - ph / 2, pw, ph);
            g.fillStyle = "#04120e"; g.textAlign = "center"; g.fillText(lab, lx, ly + 0.5);
            placed.push({ x: lx, y: ly, w: pw });
          }
        }
      });
      g.restore(); g.textAlign = "left";
    }
    if (gestures.length) drawCross(g);
  }
  function drawCross(g) {
    var cx = gestures[0].x, i = Math.round(geo.left + cx / geo.slot - 0.5);
    i = Math.max(0, Math.min(geo.cs.length - 1, i));
    var c = geo.cs[i], px = geo.x(i);
    g.save(); g.strokeStyle = "rgba(255,255,255,.55)"; g.setLineDash([3, 3]); g.lineWidth = 1;
    g.beginPath(); g.moveTo(px, 0); g.lineTo(px, geo.H); g.stroke();
    var hy = geo.y(c[4]); g.beginPath(); g.moveTo(0, hy); g.lineTo(geo.iw, hy); g.stroke(); g.restore();
    var lines = [fmtTime(c[0]), "O " + usd(c[1]) + "  H " + usd(c[2]), "L " + usd(c[3]) + "  C " + usd(c[4]), "Vol " + usd(c[5])];
    var sigHit = null, sigOn2 = !window.DDOrderflow || !window.DDOrderflow.signalsOn || window.DDOrderflow.signalsOn();
    if (sigOn2) ((ch && ch.signals) || []).forEach(function (sg) { var st2 = ch.step || 60; if (sg.time <= c[0] && c[0] < sg.time + st2 || sg.time === c[0]) sigHit = sg; });
    if (sigHit) lines.push((sigHit.side === "buy" ? "BUY" : "SELL") + " · " + sigHit.reason);
    g.font = "10px system-ui,sans-serif";
    var w = Math.min(geo.iw - 4, Math.max.apply(null, lines.map(function (l) { return g.measureText(l).width; })) + 12), bh = 6 + lines.length * 13;
    var bx = px > geo.iw / 2 ? px - w - 8 : px + 8;
    g.fillStyle = "rgba(9,12,18,.92)"; g.strokeStyle = "#2a3344"; g.fillRect(bx, 8, w, bh); g.strokeRect(bx, 8, w, bh);
    g.fillStyle = "#e8ecf3"; g.textBaseline = "top";
    lines.forEach(function (l, k) { g.fillText(l, bx + 6, 12 + k * 13); });
    g.textBaseline = "middle";
  }
  function bindGestures(cv) {
    if (cv._bound) return;
    cv._bound = 1;
    var pts = {}, startN = 0, startCount = 0, startRight = 0, startX = 0, moved = false, mode = null, holdT = null, lastTap = 0, pinchD = 0;
    function local(e) { var r = cv.getBoundingClientRect(); return { id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top }; }
    function list() { return Object.keys(pts).map(function (k) { return pts[k]; }); }
    cv.addEventListener("pointerdown", function (e) {
      pts[e.pointerId] = local(e);
      var L = list();
      moved = false; startN = L.length;
      if (L.length === 1) {
        startX = L[0].x; mode = "pending";
        var now = Date.now();
        if (now - lastTap < 320) { view.right = null; view.touch = false; gestures = []; drawChart(); lastTap = 0; mode = null; return; }
        lastTap = now;
        holdT = setTimeout(function () { if (mode === "pending") { mode = "cross"; gestures = [L[0]]; drawChart(); } }, 280);
      } else if (L.length === 2) {
        clearTimeout(holdT); mode = "pinch"; gestures = [];
        pinchD = Math.abs(L[0].x - L[1].x) || 1; startCount = view.count;
      }
      try { cv.setPointerCapture(e.pointerId); } catch (er) {}
    });
    cv.addEventListener("pointermove", function (e) {
      if (!pts[e.pointerId] || !geo) return;
      pts[e.pointerId] = local(e);
      var L = list();
      if (mode === "pinch" && L.length === 2) {
        var d = Math.abs(L[0].x - L[1].x) || 1;
        view.count = Math.max(10, Math.min(300, Math.round(startCount * pinchD / d)));
        drawChart(); return;
      }
      if (L.length !== 1) return;
      var dx = L[0].x - startX;
      if (mode === "pending" && Math.abs(dx) > 6) { clearTimeout(holdT); mode = "pan"; startRight = view.right == null ? geo.cs.length - 1 : view.right; }
      if (mode === "pan") {
        var r = Math.round(startRight - dx / geo.slot);
        view.right = r >= geo.cs.length - 1 ? null : Math.max(1, r);
        drawChart();
      } else if (mode === "cross") { gestures = [L[0]]; drawChart(); }
    });
    function up(e) {
      delete pts[e.pointerId]; clearTimeout(holdT);
      if (mode === "pending" && startN === 1) {   // tap = crosshair on that candle (tap again to hide)
        var r = cv.getBoundingClientRect(), p = { x: e.clientX - r.left };
        gestures = gestures.length ? [] : [p];
        drawChart();
      }
      if (!list().length) mode = null;
    }
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", function (e) { delete pts[e.pointerId]; clearTimeout(holdT); mode = null; });
    cv.addEventListener("wheel", function (e) {
      e.preventDefault();
      view.count = Math.max(10, Math.min(300, Math.round(view.count * (e.deltaY > 0 ? 1.15 : 0.87))));
      drawChart();
    }, { passive: false });
  }
  function renderVol() {
    var el = $("cdVol"); if (!el) return;
    if (!ch || ch.vol1m == null) { el.innerHTML = "<span>1 Minute Volume</span><b>—</b>"; return; }
    var lab = ch.unit === "5m" ? "5 Minute Volume" : "1 Minute Volume", chg = "";
    if (ch.vol1m_prev) {
      var c = (ch.vol1m / ch.vol1m_prev - 1) * 100;
      chg = ' <i class="' + (c >= 0 ? "up" : "down") + '">' + (c >= 0 ? "▲" : "▼") + Math.abs(c).toFixed(0) + "%</i>";
    }
    el.innerHTML = "<span>" + lab + "</span><b>" + usd(ch.vol1m) + chg + "</b>";
  }
  function fillHeader(d) {
    var l = $("tLiq"), h = $("tHolders"), dash = function (e) { return e && /^\s*(—|-)?\s*$/.test(e.textContent); };
    if (l && dash(l) && d.liq_usd) l.textContent = usd(d.liq_usd);
    if (h && dash(h) && d.holder_count != null) h.textContent = String(d.holder_count);
  }
  // ---------------------------------------------------------------- metrics
  function cell(label, v) { return "<div><span>" + label + "</span><b>" + v + "</b></div>"; }
  function renderMetrics() {
    var el = $("cdMetrics"); if (!el) return;
    if (!ov) { el.innerHTML = '<div class="cd-empty">Loading metrics…</div>'; return; }
    var r = ov.rug || {}, sh = ov.supply_held || {}, tp = ov.top || {};
    var rug = r.status ? '<b class="' + (r.status === "Clean" ? "up" : "down") + '">' + (r.status === "Clean" ? "✓ " : "⚠ ") + r.status + "</b>" +
      (r.reasons && r.reasons.length ? "<small>" + esc(r.reasons.join(", ")) + "</small>" : "") : "<b>—</b>";
    var h = '<div class="cd-card"><span>Rug check</span>' + rug + "</div>";
    var sf = ov.safety;
    if (sf) {
      var yn = function (on, okWord, badWord) { return on == null ? '<b>—</b>' : '<b class="' + (on ? "down" : "up") + '">' + (on ? badWord : okWord) + "</b>"; };
      var lp = sf.lp_locked_pct == null ? "<b>—</b>" : '<b class="' + (sf.lp_locked_pct >= 95 ? "up" : sf.lp_locked_pct >= 50 ? "" : "down") + '">' + pct(sf.lp_locked_pct, 0) + "</b>";
      h += '<div class="cd-card wide"><span>Safety</span><div class="cd-4 cd-3">' + "<div><span>LP locked/burned</span>" + lp + "</div>" +
        "<div><span>Mint authority</span>" + yn(sf.mint_auth, "Off", "On") + "</div><div><span>Freeze authority</span>" + yn(sf.freeze_auth, "Off", "On") + "</div></div></div>";
    }
    var rr = ov.rug_risk;
    if (rr) h += '<div class="cd-card wide cd-rugrisk"><span>Rug risk</span><b class="' + (rr.level === "ok" ? "up" : "down") + '">' +
      (rr.level === "rug" ? "☠ RUG" : rr.level === "risky" ? "⚠ Risky" : "✓ OK") + " · " + esc(rr.score) + '/100' + (rr.partial ? "*" : "") + "</b><small>" +
      esc((rr.reasons || []).join(" · ")) + "</small></div>";
    var rn = ov.runner;
    if (rn && rn.score != null) h += '<div class="cd-card wide cd-runner' + (rn.tag ? " hot" : "") + '"><span>🚀 Runner score' + (rn.tier === "ultra" ? " · 🔭 Ultra early" : "") + (rn.at_alert ? " (at alert)" : " (live)") +
      '</span><b>' + Math.round(rn.score) + '/100' + (rn.tag ? " · Runner-like" : "") + "</b><small>" + esc(rn.why || "") + "</small></div>";
    if (ov.fees_sol != null) h += '<div class="cd-card"><span>Fees paid</span><b>' + Number(ov.fees_sol).toFixed(1) + " SOL</b></div>";
    if (ov.track_record != null) h += '<div class="cd-card"><span>Track record</span><b>' + pct(ov.track_record, 0) + " of wallets winning</b></div>";
    h += '<div class="cd-card wide"><span>Supply held by</span><div class="cd-5">' +
      cell("Dev", pct(sh.dev)) + cell("Bundles", pct(sh.bundles)) + cell("Snipers", pct(sh.snipers)) + cell("Insiders", pct(sh.insiders)) +
      cell("Fresh", pct(sh.fresh)) + '</div></div>';
    h += '<div class="cd-card wide"><span>Top wallets hold</span><div class="cd-4">' +
      cell("Top 1", pct(tp.top1)) + cell("Top 3", pct(tp.top3)) + cell("Top 5", pct(tp.top5)) + cell("Top 10", pct(tp.top10)) + "</div></div>";
    el.innerHTML = h;
  }

  // ---------------------------------------------------------------- clusters (bubbles)
  function renderClusters() {
    var el = $("cdClusters"); if (!el) return;
    var cl = ov && ov.clusters;
    var sec = el.closest ? el.closest(".cd-sec") : null;
    if (sec) sec.classList.toggle("is-empty", !!(ov && (!cl || !cl.bubbles.length)));   // phone hides an empty Clusters box
    if (!cl || !cl.bubbles.length) { el.innerHTML = '<div class="cd-empty">' + (ov ? "No holder data for this token" : "Loading…") + "</div>"; return; }
    var W = el.clientWidth || 320, H = 230, cx = W / 2, cy = H / 2, k = Math.min(W, H) / 11, placed = [];
    var bs = cl.bubbles.slice().sort(function (a, b) { return b.pct - a.pct; });
    var svg = bs.map(function (b) {
      var r = Math.max(9, Math.min(60, Math.sqrt(Math.max(b.pct, 0.1)) * k * 0.9));
      var px = cx, py = cy;
      for (var s = 0; s < 900; s++) {
        var a = s * 0.55, d = s * 0.5;
        px = cx + Math.cos(a) * d * 1.25; py = cy + Math.sin(a) * d;
        var ok = px - r > 2 && px + r < W - 2 && py - r > 2 && py + r < H - 2;
        for (var i = 0; ok && i < placed.length; i++) {
          var dx = px - placed[i].x, dy = py - placed[i].y;
          if (Math.sqrt(dx * dx + dy * dy) < r + placed[i].r + 2) ok = false;
        }
        if (ok) break;
      }
      placed.push({ x: px, y: py, r: r });
      var col = b.tags.indexOf("Smart") >= 0 ? "#f5c451" : b.group === "insider" ? "#a78bfa" : b.tags.indexOf("Dev") >= 0 ? "#f07178" : "#2a7f73";
      return '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + col + '" fill-opacity=".75" stroke="' + col + '"/>' +
        (r > 15 ? '<text x="' + px.toFixed(1) + '" y="' + (py + 3).toFixed(1) + '" text-anchor="middle" font-size="10" fill="#fff">' + b.pct.toFixed(1) + "%</text>" : "");
    }).join("");
    el.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" height="' + H + '">' + svg + "</svg>";
    var lb = $("cdClustered");
    if (lb) lb.textContent = cl.grouped ? pct(cl.clustered_pct) + " clustered (insider-linked)" : "no linked groups found";
  }

  // ---------------------------------------------------------------- activity
  function renderActivity() {
    var el = $("cdActivity"); if (!el) return;
    if (!tr) { el.innerHTML = '<div class="cd-empty">Loading trades…</div>'; return; }
    var p = tr.pressure, bar = "";
    if (p && p.buy_pct != null) {
      bar = '<div class="cd-press"><div class="g" style="width:' + p.buy_pct + '%"></div></div><div class="cd-presst"><b>' + p.buy_pct + '% buying</b> <small>last ' +
        Math.round(p.window_s / 60) + "m · " + p.n + " trades</small></div>";
    } else bar = '<div class="cd-presst"><small>No recent trades</small></div>';
    var rows = (tr.trades || []).slice(0, 15).map(function (t) {
      var age = t.ts ? Math.max(0, Math.round(Date.now() / 1000 - clockOff - t.ts)) : t.age;
      var nw = t._new && Date.now() - t._new < 1500 ? " new" : "";
      return '<div class="cd-tr ' + t.side + nw + '"><b>' + usd(t.usd) + "</b><span>" + (t.mc ? "at " + usd(t.mc) + " MC" : "") + "</span><span>" + esc(t.w || "") + "</span><em>" + age + "s</em></div>";
    }).join("");
    el.innerHTML = bar + (rows ? '<div class="cd-trl">' + rows + "</div>" : "");
  }

  // ---------------------------------------------------------------- holders
  function renderHolders() {
    var el = $("cdHolders"); if (!el) return;
    if (!ov || !ov.holders || !ov.holders.length) { el.innerHTML = '<div class="cd-empty">' + (ov ? "No holder data for this token" : "Loading…") + "</div>"; return; }
    var s = ov.stack, h = "";
    if (s) h += '<div class="cd-stack"><i style="width:' + s.top3 + '%" class="a"></i><i style="width:' + s.mid + '%" class="b"></i><i style="width:' + s.rest + '%" class="c"></i></div>' +
      '<div class="cd-stackt"><span class="a">Top 3 ' + pct(s.top3, 0) + '</span><span class="b">4-10 ' + pct(s.mid, 0) + '</span><span class="c">Rest ' + pct(s.rest, 0) + "</span></div>";
    var max = Math.max.apply(null, ov.holders.map(function (x) { return x.pct; })) || 1;
    h += ov.holders.map(function (x, i) {
      return '<div class="cd-h"><span class="rk">' + (i + 1) + '</span><span class="w">' + esc(x.w) +
        (x.age && x.age !== "—" ? ' <small class="age-w" title="Wallet age">' + esc(x.age) + "</small>" : "") + "</span>" +
        '<span class="tgs">' + x.tags.map(function (t) { return '<em class="tg ' + t.toLowerCase() + '">' + esc(t) + "</em>"; }).join("") + "</span>" +
        '<span class="bar"><i style="width:' + (x.pct / max * 100).toFixed(0) + '%"></i></span><b>' + x.pct.toFixed(2) + "%</b></div>";
    }).join("");
    el.innerHTML = h;
  }

  // ---------------------------------------------------------------- loading
  function load(kind, url, set) {
    if (busy[kind]) return;
    busy[kind] = 1;
    var m = mint;
    api(url).then(function (d) { if (m === mint) { set(d); } }).catch(function (e) { console.warn("coin " + kind, e && e.message); }).then(function () { busy[kind] = 0; });
  }
  function loadChart() {
    if (viewSrc === "gt") return;   // no Desk polling while GeckoTerminal is shown
    // first load: the server picks the timeframe by coin age ("auto"), so 15m is not loaded first and then 1h
    var ask = !tfPicked && !ch ? "auto" : tf, want = mint + "|" + ask;
    if (busy.ch === want) return;
    busy.ch = want;
    var id = ++chId;            // a late answer for another coin or timeframe is ignored
    api("/api/coin/" + mint + "/chart?tf=" + ask).then(function (d) {
      if (id !== chId) return;
      chErr = false; loaded = true;
      if (ask === "auto" && !tfPicked && d && d.tf) { tf = d.tf; tfBar(); }
      if (d && d.candles && d.candles.length) lastOk = Date.now();
      ch = d; drawChart(); renderVol(); checkAuto(); tfReady();
    }).catch(function (e) { if (id === chId) { chErr = true; checkAuto(); tfReady(); } })
      .then(function () { if (id === chId) busy.ch = 0; });
  }
  // The footprint waits until the timeframe is known, then loads once.
  function tfKnown() { return tfPicked || !!ch || chErr || !!(ov && ov.auto_tf); }
  function tfReady() {
    if (tfTold === mint || !tfKnown()) return;
    tfTold = mint;
    if (window.DDOrderflow) window.DDOrderflow.reload();
  }
  function poolOf() {
    var t = (DD().state || {}).token || {};
    return { pool: String(t.pool || "").replace(/^solana_/, ""), ds: t.ds_pair || "" };
  }
  function embedSrc() {
    var p = poolOf();
    if (p.pool) return "https://www.geckoterminal.com/solana/pools/" + encodeURIComponent(p.pool) + "?embed=1&info=0&swaps=0&grayscale=0&light_chart=0";
    if (p.ds) return "https://dexscreener.com/solana/" + encodeURIComponent(p.ds) + "?embed=1&theme=dark&info=0";
    return "";
  }
  function srcBar() {
    var el = $("cdSrc"); if (!el) return;
    el.innerHTML = [["desk", "Desk"], ["gt", "GeckoTerminal"]].map(function (o) {
      return '<button type="button" data-cdsrc="' + o[0] + '" class="' + (viewSrc === o[0] ? "on" : "") + '">' + o[1] + "</button>";
    }).join("");
    var tfEl = $("cdTf"); if (tfEl) tfEl.hidden = viewSrc === "gt";
  }
  function alertChip() {
    var el = $("cdAlertChip"); if (!el) return;
    var al = (ch && ch.alert) || (ov && ov.alert);
    if (viewSrc === "gt" && al && al.mc) { el.hidden = false; el.textContent = al.label + " alerted " + usd(al.mc); }
    else el.hidden = true;
  }
  function applySrc() {
    var desk = $("cdChart"), emb = $("cdEmbed"), fr = $("cdEmbedFrame"), body = $("tradeBody");
    srcBar();
    if (viewSrc === "gt") {
      if (desk) desk.hidden = true;
      var src = embedSrc();
      if (emb) emb.hidden = !src;
      if (fr && src && fr.dataset.src !== src) { fr.dataset.src = src; fr.src = src; }
      if (body) body.classList.add("has-cd");   // hide the old embedded chart lower on the page
    } else {
      if (desk) desk.hidden = false;
      if (emb) emb.hidden = true;
      if (fr && fr.getAttribute("src")) { fr.removeAttribute("src"); fr.dataset.src = ""; }   // stop the embed using the phone
    }
    renderNote();
    alertChip();
  }
  function renderNote() {
    var el = $("cdNote");
    if (!el) {
      var box = document.querySelector(".cd-chartbox"); if (!box) return;
      el = document.createElement("p"); el.id = "cdNote"; el.className = "cd-note";
      box.insertBefore(el, $("cdChart"));
    }
    if (viewSrc === "desk" && slowDesk) { el.hidden = false; el.textContent = (ch && ch.paused_s ? "GeckoTerminal paused your desk for about " + ch.paused_s + " s (too many requests)." : "Desk chart is slow to load right now.") + " Tap GeckoTerminal above to open that chart."; }
    else el.hidden = true;
  }
  function setSrc(src, why, remember) {
    viewSrc = src; autoWhy = why || "";
    if (remember) autoOff = src === "desk";   // user picked Desk: don't auto-switch again on this token
 { try { localStorage.setItem(PREF_KEY, src); } catch (e) {} }
    applySrc();
    if (src === "desk") { loadStart = Date.now(); lastOk = 0; chErr = false; loaded = false; loadChart(); drawChart(); }
  }
  function checkAuto() {
    if (viewSrc !== "desk" || autoOff) return;
    if (!embedSrc()) return;   // nothing to fall back to
    var n = allCandles().length, now = Date.now();
    // once loaded: request failed with nothing to show, or fewer than 3 candles
    // slow or empty desk chart: say so and offer GeckoTerminal (one tap) instead of loading the heavy embed by itself
    var slow = (chErr && !n) || (loaded && n < 3) || (loadStart && now - Math.max(loadStart, lastOk) > 15000 && (!loaded || chErr));
    if (slow) { slowDesk = true; renderNote(); }
    else if (!slow && slowDesk) { slowDesk = false; renderNote(); }
  }
  function loadOv() { load("ov", "/api/coin/" + mint, function (d) {
    ov = d;
    if (!tfPicked && d && d.auto_tf && d.auto_tf !== tf) {   // 1m young coin, 15m a few hours old, 1h older
      tf = d.auto_tf; ch = null; view.right = null; tfBar(); drawChart(); loadChart();
    }
    tfReady(); fillHeader(d); renderMetrics(); renderClusters(); renderHolders(); if (ch && !ch.alert) { ch.alert = d.alert; } alertChip(); }); }
  // Live trades feed: GT snapshot every 10s (pressure bar + older swaps) merged with live tape swaps every 2s.
  var liveTs = 0, clockOff = 0;
  function trKey(t) { return t.tx || (t.ts + ":" + t.side + ":" + t.usd); }
  function mergeTr(rows, fresh) {
    var seen = {}, out = [];
    (rows || []).concat((tr && tr.trades) || []).forEach(function (t) {
      var k = trKey(t); if (seen[k]) return; seen[k] = 1;
      if (fresh) t._new = t._new || Date.now();
      out.push(t);
    });
    return out.sort(function (a, b) { return b.ts - a.ts; }).slice(0, 40);
  }
  function loadTr() {
    load("tr", "/api/coin/" + mint + "/trades", function (d) {
      if (d.ts) clockOff = Date.now() / 1000 - d.ts;
      var live = mergeTr(d.trades, false);
      tr = d; tr.trades = live; renderActivity();
    });
  }
  function loadLive() {
    load("live", "/api/coin/" + mint + "/live?since=" + liveTs, function (d) {
      if (!d.trades || !d.trades.length) { if (tr) renderActivity(); return; }   // still tick the ages
      if (d.ts) clockOff = Date.now() / 1000 - d.ts;
      var fresh = liveTs > 0;          // first call fills the list; later ones are new swaps and flash
      d.trades.forEach(function (t) { if (t.ts > liveTs) liveTs = t.ts; });
      var rows = mergeTr(d.trades.map(function (t) { if (fresh) t._new = Date.now(); return t; }), false);
      tr = tr || { trades: [], pressure: null };
      tr.trades = rows; renderActivity();
    });
  }
  function inTrade() { return (location.hash || "").indexOf("#trade/") === 0; }
  function stop() { timers.forEach(clearInterval); timers = []; }
  function tfBar() {
    var el = $("cdTf"); if (!el) return;
    el.innerHTML = [["1", "1m"], ["5", "5m"], ["15", "15m"], ["60", "1h"], ["240", "4h"], ["1440", "1d"]].map(function (o) {
      var auto = !tfPicked && ov && ov.auto_tf === o[0];
      return '<button type="button" data-cdtf="' + o[0] + '" class="' + (tf === o[0] ? "on" : "") + '"' +
        (auto ? ' title="Picked by coin age (1m under 30 min, 15m under 6h, 1h older). Tap another to change."' : "") + ">" + o[1] + (auto ? " ·auto" : "") + "</button>";
    }).join("");
  }
  function show(m) {
    if (!m || String(m).indexOf("SAMPLE") === 0 || String(m).indexOf("PREVIEW") === 0) { $("tradeBody") && $("tradeBody").classList.remove("has-cd"); return; }
    if (m === mint) return;
    stop(); mint = m; tfTold = ""; ov = ch = tr = null; tfPicked = false; busy = {}; liveTs = 0; view.right = null; view.count = 80; gestures = [];
    viewSrc = pref(); autoWhy = ""; slowDesk = false; autoOff = false; loadStart = Date.now(); lastOk = 0; chErr = false; loaded = false;
    tfBar(); applySrc(); drawChart(); renderVol(); renderMetrics(); renderClusters(); renderActivity(); renderHolders();
    loadChart(); loadOv(); loadTr(); loadLive();
    timers.push(setInterval(function () { if (inTrade() && !document.hidden) loadLive(); }, 2000));   // live trades feed (no outside API call)
    timers.push(setInterval(function () { if (!inTrade()) { stop(); mint = ""; return; } if (!document.hidden) loadTr(); }, 10000));
    timers.push(setInterval(function () { if (inTrade() && !document.hidden) loadChart(); }, 5000));   // server caches ~30s; between polls live MC moves the last candle
    timers.push(setInterval(function () { if (inTrade() && !document.hidden && viewSrc === "desk") drawChart(); }, 2000));
    timers.push(setInterval(function () { if (inTrade() && !document.hidden) checkAuto(); }, 3000));
    timers.push(setInterval(function () { if (inTrade() && !document.hidden) loadOv(); }, 60000));
  }
  document.addEventListener("click", function (e) {
    var sb = e.target.closest("[data-cdsrc]");
    if (sb) { setSrc(sb.dataset.cdsrc, "", true); return; }
    var b = e.target.closest("[data-cdtf]");
    if (!b) return;
    tf = b.dataset.cdtf; tfPicked = true; ch = null; view.right = null; gestures = []; tfBar(); drawChart(); loadChart();
  });
  window.addEventListener("resize", function () { if (mint) { drawChart(); renderClusters(); } });
  window.DDCoin = { show: show, _fmt: usd, _redraw: drawChart, _signals: function () { return (ch && ch.signals) || []; }, state: function () { return { mint: mint, tf: tf, view: viewSrc, ready: tfKnown() }; } };
  document.addEventListener("ddtoken", function (e) { try { show(e.detail); } catch (er) { console.error("coin show", er); } });
})();
