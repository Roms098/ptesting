/* Agent vision: a live map of what the Agent is scanning. Display only; reads /api/agent data, never trades.
   Passing coins orbit the core, near-misses sit on the middle ring, rejected coins drift on the outside.
   One persistent node (so the canvas keeps animating across Agent re-renders). Pauses when hidden. */
(function () {
  "use strict";
  var FPS_MS = 1000 / 30;
  var MAX_NODES = 28;
  var NEAR_GAP = 15;                 // score within this of the minimum = "near"
  var DEXES = [["pumpswap", "PumpSwap"], ["pumpfun", "Pump.fun"], ["raydium", "Raydium"], ["meteora", "Meteora"],
    ["letsbonk", "LetsBonk"], ["orca", "Orca"], ["moonshot", "Moonshot"], ["other", "Other"]];
  var C = { teal: "#2ee6c1", green: "#22c55e", red: "#f05656", yellow: "#e3b341", muted: "#8b97a8", line: "#1c2230", text: "#e8edf5" };

  var el = null, cv = null, ctx = null, tip = null, data = null, nodes = {}, imgs = {}, sel = null;
  var raf = 0, last = 0, t0 = performance.now(), visible = true, W = 0, H = 0, dpr = 1;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function usd(v) { if (v == null) return "—"; var a = Math.abs(v); return "$" + (a >= 1e6 ? (v / 1e6).toFixed(2) + "M" : a >= 1e3 ? (v / 1e3).toFixed(1) + "K" : Math.round(v)); }
  function dexKey(d) {
    d = (d || "").toLowerCase();
    if (!d) return "other";
    if (d.indexOf("bonk") >= 0 || d === "raydium-launchlab") return "letsbonk";
    for (var i = 0; i < DEXES.length; i++) if (d.indexOf(DEXES[i][0]) === 0) return DEXES[i][0];
    return "other";
  }
  function band(c, min) { return c.pass ? "pass" : (!c.hopeless && c.score >= min - NEAR_GAP) ? "near" : "rej"; }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return h >>> 0; }

  function build() {
    el = document.createElement("div");
    el.className = "ag-card vz";
    el.innerHTML = '<div class="vz-top"><h3>Agent vision <small class="vz-live">live</small></h3><div class="vz-chips"></div></div>' +
      '<div class="vz-rej"></div><div class="vz-stage"><canvas aria-label="Map of coins the Agent is scanning"></canvas>' +
      '<div class="vz-tip" hidden></div></div><div class="vz-dex"></div><div class="vz-act"></div>';
    cv = el.querySelector("canvas");
    ctx = cv.getContext("2d");
    tip = el.querySelector(".vz-tip");
    cv.addEventListener("click", onTap);
    tip.addEventListener("click", function () { sel = null; tip.hidden = true; });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) loop(); }).observe(el);
    }
    document.addEventListener("visibilitychange", function () { if (!document.hidden) loop(); });
    window.addEventListener("resize", size);
    return el;
  }

  function size() {
    if (!cv) return;
    var w = cv.clientWidth || 360, h = Math.round(Math.min(340, Math.max(240, w * 0.78)));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === W && h === H) return;
    W = w; H = h;
    cv.style.height = h + "px";
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  }

  function counts(cands, min) {
    var o = { pass: 0, near: 0, rej: 0 };
    cands.forEach(function (c) { o[band(c, min)]++; });
    return o;
  }

  function update(d) {
    data = d;
    if (!el) return;
    var cands = d.candidates || [], cfg = d.cfg || {}, s = d.stats || {}, min = cfg.min_score || 0;
    var ss = d.src_stats || [], act = ss.filter(function (x) { return x.active; });
    var scanned = ss.reduce(function (a, x) { return a + (x.found || 0); }, 0);
    var k = counts(cands, min);
    el.querySelector(".vz-chips").innerHTML = [
      [act.length + "/" + ss.length, "sources"], [scanned, "scanned"], [k.pass, "pass"], ["≥" + min, "score"],
      [(s.closed || 0) + (s.open || 0), "entries"], [(s.open || 0) + "/" + (s.max_open || 0), "open", (s.open || 0) >= (s.max_open || 1)]
    ].map(function (x) { return '<span class="vz-chip' + (x[2] ? " full" : "") + '"><b>' + esc(x[0]) + "</b> " + x[1] + "</span>"; }).join("");
    var rej = {};
    cands.forEach(function (c) { (c.checks || []).forEach(function (ch) { if (ch.ok === false) rej[ch.label] = (rej[ch.label] || 0) + 1; }); });
    var top = Object.keys(rej).sort(function (a, b) { return rej[b] - rej[a]; }).slice(0, 4);
    el.querySelector(".vz-rej").innerHTML = top.length ? '<span class="vz-lab">Top rejections</span>' + top.map(function (l) {
      return '<span class="vz-x">✗ ' + esc(l) + " " + rej[l] + "</span>";
    }).join("") : "";
    var dc = {};
    cands.forEach(function (c) { var kk = dexKey(c.dex); dc[kk] = (dc[kk] || 0) + 1; });
    el.querySelector(".vz-dex").innerHTML = DEXES.filter(function (x) { return dc[x[0]] || x[0] === "pumpfun" || x[0] === "pumpswap"; }).map(function (x) {
      return '<span class="vz-src' + (dc[x[0]] ? " on" : "") + '"><i class="vz-dot ' + x[0] + '"></i>' + x[1] + "<b>" + (dc[x[0]] || 0) + "</b></span>";
    }).join("");
    var logs = (d.log || []).filter(function (l) { return /enter|tp|sl|trail|stop|rug|skip|sell/.test(l.kind || ""); }).slice(0, 2);
    el.querySelector(".vz-act").innerHTML = logs.map(function (l) {
      var t = new Date(l.ts * 1000);
      return '<div class="vz-line ' + esc(l.kind) + '"><time>' + ("0" + t.getHours()).slice(-2) + ":" + ("0" + t.getMinutes()).slice(-2) + "</time>" + esc(l.msg || l.text || "") + "</div>";
    }).join("") || '<div class="vz-line">' + (d.running ? "Scanning…" : "Agent stopped. Press Start to scan.") + "</div>";
    var seen = {}, idx = Object.keys(nodes).length;
    cands.slice(0, MAX_NODES).forEach(function (c) {
      seen[c.mint] = 1;
      var n = nodes[c.mint];
      if (!n) {
        var h = hash(c.mint);
        n = nodes[c.mint] = { a: (idx++ * 2.39996 + (h % 100) / 50) % 6.283, r: 1.1, sp: 0.04 + (h % 7) / 140, born: performance.now() };
        if (c.image && !imgs[c.image]) { var im = new Image(); im.src = c.image; imgs[c.image] = im; }
      }
      n.c = c; n.band = band(c, min); n.gone = false;
    });
    Object.keys(nodes).forEach(function (m) { if (!seen[m]) nodes[m].gone = true; });
    if (sel && nodes[sel]) showTip(nodes[sel]);
    size();
    loop();
  }

  function ringR(b) { var R = Math.min(W, H) / 2 - 16; return b === "pass" ? R * 0.3 : b === "near" ? R * 0.6 : R * 0.92; }

  function draw(now) {
    var cx = W / 2, cy = H / 2, t = (now - t0) / 1000, R = Math.min(W, H) / 2 - 16;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, "rgba(46,230,193,0.13)"); g.addColorStop(1, "rgba(46,230,193,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.fill();
    [0.3, 0.6, 0.92].forEach(function (f, i) {
      ctx.strokeStyle = i === 0 ? "rgba(46,230,193,0.45)" : "rgba(139,151,168,0.18)";
      ctx.setLineDash(i === 2 ? [3, 6] : []);
      ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, 6.283); ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(46,230,193,0.5)"; ctx.lineWidth = 2;               // radar sweep
    var sw = t * 0.9;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.92, sw, sw + 0.5); ctx.stroke(); ctx.lineWidth = 1;
    var min = (data && data.cfg && data.cfg.min_score) || 0, k = { pass: 0, near: 0, rej: 0 }, best = null;
    Object.keys(nodes).forEach(function (m) {
      var n = nodes[m], c = n.c;
      if (n.gone) { n.r += 0.02; if (n.r > 1.6) { delete nodes[m]; if (sel === m) { sel = null; tip.hidden = true; } return; } }
      else { k[n.band]++; if (best == null || c.score > best) best = c.score; }
      var target = n.gone ? n.r : ringR(n.band) / R;
      n.r += (target - n.r) * 0.08;
      n.a += n.sp * (n.band === "pass" ? 1.6 : 1) / 30;
      var x = cx + Math.cos(n.a) * n.r * R, y = cy + Math.sin(n.a) * n.r * R * 0.82;
      n.x = x; n.y = y;
      var rad = n.band === "pass" ? 13 : n.band === "near" ? 10 : 7, col = n.band === "pass" ? C.teal : n.band === "near" ? C.yellow : C.red;
      ctx.globalAlpha = n.gone ? Math.max(0, 1.6 - n.r) : n.band === "rej" ? 0.6 : 1;
      var im = c.image && imgs[c.image];
      if (im && im.complete && im.naturalWidth) {
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.283); ctx.clip();
        ctx.drawImage(im, x - rad, y - rad, rad * 2, rad * 2); ctx.restore();
      } else { ctx.fillStyle = "#1a2130"; ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.283); ctx.fill(); }
      ctx.strokeStyle = col; ctx.lineWidth = sel === m ? 2.5 : 1.5;
      ctx.beginPath(); ctx.arc(x, y, rad + 1.5, 0, 6.283); ctx.stroke(); ctx.lineWidth = 1;
      if (n.band === "pass") { ctx.fillStyle = C.text; ctx.font = "600 10px system-ui"; ctx.textAlign = "center"; ctx.fillText(c.symbol || "?", x, y + rad + 12); }
      ctx.globalAlpha = 1;
    });
    ctx.textAlign = "center"; ctx.font = "600 11px ui-monospace, monospace";
    ctx.fillStyle = C.muted;
    ctx.fillText("SCORE " + (best == null ? "—" : best) + " / MIN " + min, cx, cy - 4);
    var s = (data && data.stats) || {};
    ctx.fillText("BUDGET " + (+(s.deployed_sol || 0)).toFixed(2) + "/" + (+(s.budget_sol || 0)).toFixed(0) + " SOL", cx, cy + 12);
    ctx.font = "700 10px ui-monospace, monospace"; ctx.textAlign = "left";
    ctx.fillStyle = C.teal; ctx.fillText("PASS " + k.pass, 8, 14);
    ctx.fillStyle = C.yellow; ctx.fillText("NEAR " + k.near, 8, 28);
    ctx.fillStyle = C.red; ctx.textAlign = "right"; ctx.fillText("REJECTED " + k.rej, W - 8, 14);
  }

  function loop() {
    if (raf || !el) return;
    raf = requestAnimationFrame(function step(now) {
      raf = 0;
      if (!visible || document.hidden || !el.isConnected) return;   // paused: restarted by update/observer
      if (now - last >= FPS_MS) { last = now; size(); draw(now); }
      raf = requestAnimationFrame(step);
    });
  }

  function onTap(e) {
    var r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, hit = null, bd = 22 * 22;
    Object.keys(nodes).forEach(function (m) {
      var n = nodes[m]; if (n.gone || n.x == null) return;
      var dd = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y);
      if (dd < bd) { bd = dd; hit = m; }
    });
    sel = hit;
    if (hit) showTip(nodes[hit]); else tip.hidden = true;
  }

  function showTip(n) {
    var c = n.c, ok = (c.checks || []).filter(function (k) { return k.ok === true; }).slice(0, 4),
      bad = (c.checks || []).filter(function (k) { return k.ok === false; }).slice(0, 4);
    tip.innerHTML = "<b>$" + esc(c.symbol || "?") + "</b> · score " + esc(c.score) +
      '<div class="vz-tm">MC ' + usd(c.mc_usd) + " · liq " + usd(c.liq_usd) + "</div>" +
      bad.map(function (k) { return '<div class="bad">✗ ' + esc(k.label) + "</div>"; }).join("") +
      ok.map(function (k) { return '<div class="ok">✓ ' + esc(k.label) + "</div>"; }).join("") +
      '<div class="vz-verdict ' + n.band + '">' + (n.band === "pass" ? "Entry candidate" : n.band === "near" ? "Near: " + esc((c.fails || []).slice(0, 2).join(", ")) : "Rejected") + "</div>";
    tip.hidden = false;
    var px = Math.min(Math.max(n.x + 16, 8), W - 180), py = Math.min(Math.max(n.y - 20, 8), H - 150);
    tip.style.left = px + "px"; tip.style.top = py + "px";
  }

  window.DDVision = {
    node: function () { return el || build(); },
    update: update,
    _nodes: function () { return nodes; }
  };
})();
