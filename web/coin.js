/* DualDesk Paper — coin detail (chart, metrics, clusters, activity, holders). Reads only our own /api/coin/* endpoints. */
(function () {
  "use strict";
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

  // ---------------------------------------------------------------- chart
  function drawChart() {
    var box = $("cdChart"); if (!box) return;
    var body = $("tradeBody");
    var cs = (ch && ch.candles) || [];
    if (body) body.classList.toggle("has-cd", cs.length > 1);
    if (cs.length < 2) { box.innerHTML = '<div class="cd-empty">' + (ch ? "No candle data for this pool yet" : "Loading chart…") + "</div>"; return; }
    var W = box.clientWidth || 320, H = 250, PR = 58, PT = 10, PB = 16, dpr = window.devicePixelRatio || 1;
    var cv = box.querySelector("canvas");
    if (!cv) { box.innerHTML = '<canvas></canvas>'; cv = box.querySelector("canvas"); }
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
    var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    var al = ch.alert, lo = Infinity, hi = -Infinity;
    cs.forEach(function (c) { lo = Math.min(lo, c[3]); hi = Math.max(hi, c[2]); });
    if (al && al.mc) { lo = Math.min(lo, al.mc); hi = Math.max(hi, al.mc); }
    var cur = ch.mc || cs[cs.length - 1][4];
    lo = Math.min(lo, cur); hi = Math.max(hi, cur);
    var pad = (hi - lo) * 0.06 || hi * 0.05; lo -= pad; hi += pad;
    var iw = W - PR, n = cs.length, bw = Math.max(2, iw / n * 0.7), ih = H - PT - PB;
    function y(v) { return PT + (hi - v) / (hi - lo) * ih; }
    function x(i) { return (i + 0.5) * iw / n; }
    g.font = "10px system-ui,sans-serif"; g.textBaseline = "middle";
    g.strokeStyle = "rgba(255,255,255,.06)"; g.fillStyle = "#6b7686"; g.lineWidth = 1; g.setLineDash([]);
    for (var k = 0; k <= 4; k++) {
      var v = lo + (hi - lo) * k / 4, yy = y(v);
      g.beginPath(); g.moveTo(0, yy); g.lineTo(iw, yy); g.stroke(); g.fillText(usd(v), iw + 4, yy);
    }
    cs.forEach(function (c, i) {
      var up = c[4] >= c[1], col = up ? "#2ee6c1" : "#f07178";
      g.strokeStyle = col; g.fillStyle = col;
      g.beginPath(); g.moveTo(x(i), y(c[2])); g.lineTo(x(i), y(c[3])); g.stroke();
      var top = y(Math.max(c[1], c[4])), h = Math.max(1, Math.abs(y(c[1]) - y(c[4])));
      g.fillRect(x(i) - bw / 2, top, bw, h);
    });
    if (al && al.mc) {
      var ay = y(al.mc);
      g.strokeStyle = "#f5c451"; g.fillStyle = "#f5c451"; g.lineWidth = 1.2; g.setLineDash([5, 4]);
      g.beginPath(); g.moveTo(0, ay); g.lineTo(iw, ay); g.stroke(); g.setLineDash([]);
      var lab = al.label + " alerted " + usd(al.mc), tw = g.measureText(lab).width + 10;
      g.fillStyle = "rgba(9,12,18,.85)"; g.fillRect(4, ay - 17, tw, 15);
      g.fillStyle = "#f5c451"; g.textBaseline = "middle"; g.fillText(lab, 9, ay - 9.5);
    }
    var cy = Math.max(PT + 8, Math.min(H - PB - 8, y(cur)));
    g.fillStyle = "#2ee6c1"; g.fillRect(iw, cy - 9, PR - 2, 18);
    g.fillStyle = "#04120e"; g.font = "bold 11px system-ui,sans-serif"; g.fillText(usd(cur), iw + 4, cy);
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

  // ---------------------------------------------------------------- metrics
  function cell(label, v) { return "<div><span>" + label + "</span><b>" + v + "</b></div>"; }
  function renderMetrics() {
    var el = $("cdMetrics"); if (!el) return;
    if (!ov) { el.innerHTML = '<div class="cd-empty">Loading metrics…</div>'; return; }
    var r = ov.rug || {}, sh = ov.supply_held || {}, tp = ov.top || {};
    var rug = r.status ? '<b class="' + (r.status === "Clean" ? "up" : "down") + '">' + (r.status === "Clean" ? "✓ " : "⚠ ") + r.status + "</b>" +
      (r.reasons && r.reasons.length ? "<small>" + esc(r.reasons.join(", ")) + "</small>" : "") : "<b>—</b>";
    var h = '<div class="cd-card"><span>Rug check</span>' + rug + "</div>";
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
      return '<div class="cd-tr ' + t.side + '"><b>' + usd(t.usd) + "</b><span>" + (t.mc ? "at " + usd(t.mc) + " MC" : "") + "</span><span>" + esc(t.w) + "</span><em>" + t.age + "s</em></div>";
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
      return '<div class="cd-h"><span class="rk">' + (i + 1) + '</span><span class="w">' + esc(x.w) + "</span>" +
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
    api(url).then(function (d) { if (m === mint) { set(d); } }).catch(function () {}).then(function () { busy[kind] = 0; });
  }
  function loadChart() { load("ch", "/api/coin/" + mint + "/chart?tf=" + tf, function (d) { ch = d; drawChart(); renderVol(); }); }
  function loadOv() { load("ov", "/api/coin/" + mint, function (d) { ov = d; renderMetrics(); renderClusters(); renderHolders(); if (ch && !ch.alert) { ch.alert = d.alert; } }); }
  function loadTr() { load("tr", "/api/coin/" + mint + "/trades", function (d) { tr = d; renderActivity(); }); }
  function inTrade() { return (location.hash || "").indexOf("#trade/") === 0; }
  function stop() { timers.forEach(clearInterval); timers = []; }
  function tfBar() {
    var el = $("cdTf"); if (!el) return;
    el.innerHTML = [["1", "1m"], ["5", "5m"], ["15", "15m"], ["60", "1h"]].map(function (o) {
      return '<button type="button" data-cdtf="' + o[0] + '" class="' + (tf === o[0] ? "on" : "") + '">' + o[1] + "</button>";
    }).join("");
  }
  function show(m) {
    if (!m || String(m).indexOf("SAMPLE") === 0 || String(m).indexOf("PREVIEW") === 0) { $("tradeBody") && $("tradeBody").classList.remove("has-cd"); return; }
    if (m === mint) return;
    stop(); mint = m; ov = ch = tr = null; busy = {};
    tfBar(); drawChart(); renderVol(); renderMetrics(); renderClusters(); renderActivity(); renderHolders();
    loadChart(); loadOv(); loadTr();
    timers.push(setInterval(function () { if (!inTrade()) { stop(); mint = ""; return; } if (!document.hidden) loadTr(); }, 8000));
    timers.push(setInterval(function () { if (inTrade() && !document.hidden) loadChart(); }, 45000));
    timers.push(setInterval(function () { if (inTrade() && !document.hidden) loadOv(); }, 60000));
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-cdtf]");
    if (!b) return;
    tf = b.dataset.cdtf; ch = null; tfBar(); drawChart(); loadChart();
  });
  window.addEventListener("resize", function () { if (mint) { drawChart(); renderClusters(); } });
  window.DDCoin = { show: show, _fmt: usd };
})();
