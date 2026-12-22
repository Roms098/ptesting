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
  var FEEDS = [   // the desk's live feeds: [name, 24px icon path, x position]
    ["PumpPortal", "M12 12v8M8.5 15.5a5 5 0 1 1 7 0M5.6 18.4a9 9 0 1 1 12.8 0", 0.08],
    ["DexScreener", "M7 4v16M4.8 8h4.4v7H4.8zM17 4v16M14.8 6.5h4.4v6h-4.4z", 0.92]];
  var DEX_COL = { pumpswap: "#2ee6c1", pumpfun: "#22c55e", raydium: "#7c6cf2", meteora: "#f0663c", letsbonk: "#f5a524", orca: "#f3d34a", moonshot: "#a3e635", other: "#5c6778" };
  // Our own drawings, not the platforms' logos. 24px, one stroke weight.
  var DEX_ICO = {
    pumpswap: '<g transform="rotate(45 12 12)"><rect x="9" y="5" width="6" height="14" rx="3"/><path d="M9 12h6"/></g><path d="M3.5 11A8.6 8.6 0 0 1 9 3.9M6.4 2.8l2.8 1-1 2.8M20.5 13a8.6 8.6 0 0 1-5.5 7.1M17.6 21.2l-2.8-1 1-2.8"/>',
    pumpfun: '<g transform="rotate(45 12 12)"><rect x="8" y="3" width="8" height="18" rx="4"/><path d="M8 12h8v5a4 4 0 0 1-8 0z" fill="currentColor"/></g>',
    raydium: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><path d="M13 7.5l-3.4 4.7h4.8L11 16.5"/>',
    meteora: '<circle cx="8.5" cy="15.5" r="4.5" fill="currentColor"/><path d="M12.8 11.2L20 4M9.5 8L13.5 4M16 14.5l4-4"/>',
    letsbonk: '<path transform="rotate(-45 12 12)" d="M7 10.2a2.3 2.3 0 1 0-2.6 1.8A2.3 2.3 0 1 0 7 13.8h10a2.3 2.3 0 1 0 2.6-1.8 2.3 2.3 0 1 0-2.6-1.8z"/>',
    orca: '<path d="M12 20c0-5-1-7-3-8.5C6.5 10 4 9 3 5c3.5 0 7 1 9 4 2-3 5.5-4 9-4-1 4-3.5 5-6 6.5-2 1.5-3 3.5-3 8.5z" fill="currentColor"/>',
    moonshot: '<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z" fill="currentColor"/>',
    other: '<circle cx="6" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18" cy="12" r="1.4" fill="currentColor"/>'
  };
  var RATE_MS = 60000;
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var C = { teal: "#2ee6c1", green: "#22c55e", red: "#f05656", yellow: "#e3b341", muted: "#8b97a8", line: "#1c2230", text: "#e8edf5" };

  var el = null, cv = null, ctx = null, tip = null, data = null, nodes = {}, imgs = {}, sel = null, firstSeen = {}, seeded = false, copies = {}, subs = {};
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
  function band(c, min) { return c.band ? c.band : c.pass ? "pass" : (!c.hopeless && c.score >= min - NEAR_GAP) ? "near" : "rej"; }
  // 🪞 Copy Lab: the copied bots' coins. Centre = a bot holds it, middle = it might buy next, outside = might buy next with a RED rug check.
  function copyCoins(cl) {
    var put = function (x, b, say) {
      var red = !!x.rug && x.rug.level === "rug";
      return { mint: x.mint, symbol: x.symbol, image: x.image, dex: x.dex, mc_usd: x.mc, liq_usd: x.liq, score: 0, red: red, copy: say, rug: x.rug, band: b === "near" && red ? "rej" : b };
    };
    return (cl.holds || []).map(function (x) { return put(x, "pass", x.bots.join(", ") + (x.bots.length > 1 ? " hold it" : " holds it") + (x.mine ? ", you too" : ", you don’t")); })
      .concat((cl.next || []).map(function (x) { return put(x, "near", x.bot + (x.ready ? ": passes every rule" : ": " + x.why)); }));
  }
  function rugText(r) { return !r ? "no data" : r.level === "rug" ? "RED" : r.level !== "ok" ? "caution" : r.partial ? "not fully checked" : "clean"; }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return h >>> 0; }

  function build() {
    el = document.createElement("div");
    el.className = "ag-card vz";
    el.innerHTML = '<div class="vz-top"><h3>Agent vision <small class="vz-live">live</small></h3><div class="vz-chips"></div></div>' +
      '<div class="vz-rej"></div><div class="vz-stage"><canvas aria-label="Map of coins the Agent is scanning"></canvas>' +
      '<div class="vz-tip" hidden></div>' +
      '<button type="button" class="vz-fs" aria-label="Full screen" aria-pressed="false"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div><div class="vz-dex"></div><div class="vz-act"></div>';
    cv = el.querySelector("canvas");
    ctx = cv.getContext("2d");
    tip = el.querySelector(".vz-tip");
    cv.addEventListener("click", onTap);
    tip.addEventListener("click", function () { sel = null; tip.hidden = true; });
    var fs = el.querySelector(".vz-fs");
    fs.addEventListener("click", function () { full(!el.classList.contains("vz-full")); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && el.classList.contains("vz-full")) full(false); });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) loop(); }).observe(el);
    }
    document.addEventListener("visibilitychange", function () { if (!document.hidden) loop(); });
    window.addEventListener("resize", size);
    return el;
  }

  function size() {
    if (!cv) return;
    var w = cv.clientWidth || 360, h = el.classList.contains("vz-full") ? Math.max(260, el.querySelector(".vz-stage").clientHeight)
      : Math.round(Math.min(340, Math.max(240, w * 0.78)));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === W && h === H) return;
    W = w; H = h;
    cv.style.height = h + "px";
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  }

  function full(on) {
    el.classList.toggle("vz-full", on);
    var b = el.querySelector(".vz-fs");
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("aria-label", on ? "Exit full screen" : "Full screen");
    document.body.classList.toggle("vz-lock", on);
    W = 0; size(); loop();
  }

  // Pictures are loaded with CORS so they can be compared; hosts that refuse it still draw, just without a print.
  function loadImg(url) {
    var im = imgs[url] = new Image();
    im.crossOrigin = "anonymous";
    im.onload = function () { im.fp = print(im); };
    im.onerror = function () { im.onerror = null; im.removeAttribute("crossorigin"); im.src = url; };
    im.src = url;
  }
  function print(im) {                 // 16x16 thumbnail, so size and compression don't matter
    try {
      var c = document.createElement("canvas"); c.width = c.height = 16;
      var x = c.getContext("2d"); x.fillRect(0, 0, 16, 16); x.drawImage(im, 0, 0, 16, 16);
      return x.getImageData(0, 0, 16, 16).data;
    } catch (e) { return null; }
  }
  function ident(c) {
    var f = function (s) { return String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""); }, a = f(c.symbol), b = f(c.name);
    return a && b && !/^(unknown|unnamed|none|null|na|token|newtoken)$/.test(b) ? a + "|" + b : null;
  }
  // "Sub-meta": same picture, but BOTH ticker and name are its own ("Cat 2", "Official Cat" are still plain copies).
  function ownName(a, b) {
    var f = function (s) { return String(s || "").toLowerCase().replace(/\b(the|official|real|original|new|cto|v?\d+)\b|\d+/g, "").replace(/[^\p{L}\p{N}]/gu, ""); };
    return !!(ident(a) && ident(b) && f(a.symbol) && f(a.name)) && f(a.symbol) !== f(b.symbol) && f(a.name) !== f(b.name);
  }
  function samePic(a, b) {
    if (a.image && a.image === b.image) return true;
    var p = (imgs[a.image] || {}).fp, q = (imgs[b.image] || {}).fp, d = 0;
    if (!p || !q) return false;
    for (var i = 0; i < p.length; i++) d += Math.abs(p[i] - q[i]);
    return d / p.length < 6;
  }
  function same(a, b) { return (ident(a) && ident(a) === ident(b)) || (samePic(a, b) && !ownName(a, b)); }
  // Copycat launches (same avatar, or same symbol and name) show as one coin: the oldest. Passing coins and the open one always show.
  // Same avatar with its own ticker and name stays on the radar, tagged SUB (subs[mint] = the older coin's ticker).
  function collapse(cands) {
    var keep = [], shown = {}, must = function (c) { return c.pass || c.copy || c.mint === sel; };
    copies = {}; subs = {};
    cands.slice().sort(function (a, b) { return must(b) - must(a) || (a.created_ms || 9e15) - (b.created_ms || 9e15); }).forEach(function (c) {
      var o = !must(c) && keep.find(function (k) { return same(k, c); });
      if (o) copies[o.mint] = (copies[o.mint] || 0) + 1;
      else { keep.push(c); shown[c.mint] = 1; }
    });
    keep.forEach(function (c) {
      var main = keep.find(function (k) { return (k.created_ms || 9e15) < (c.created_ms || 0) && samePic(k, c) && ownName(k, c); });
      if (main) subs[c.mint] = main.symbol;
    });
    return cands.filter(function (c) { return shown[c.mint]; });
  }

  function counts(cands, min) {
    var o = { pass: 0, near: 0, rej: 0 };
    cands.forEach(function (c) { o[band(c, min)]++; });
    return o;
  }

  function update(d) {
    data = d;
    if (!el) return;
    var cl = d.cfg && d.cfg.mirror_only ? d.copylab || {} : null;
    var cands = cl ? copyCoins(cl) : d.candidates || [], cfg = d.cfg || {}, s = d.stats || {}, min = cfg.min_score || 0;
    var ss = d.src_stats || [], act = ss.filter(function (x) { return x.active; });
    var scanned = ss.reduce(function (a, x) { return a + (x.found || 0); }, 0);
    var k = counts(cands, min);
    el.querySelector(".vz-chips").innerHTML = (cl ? [
      [(cl.bots || []).length, (cl.bots || []).length === 1 ? "bot copied" : "bots copied"], [cl.scanned || 0, "scanned"], [(cl.holds || []).length, "bot holds"],
      [cl.next_total || 0, "might buy"], [s.open || 0, "you hold"]
    ] : [
      [act.length + "/" + ss.length, "sources"], [scanned, "scanned"], [k.pass, "pass"], ["≥" + min, "score"],
      [(s.closed || 0) + (s.open || 0), "entries"], [(s.open || 0) + "/" + (s.max_open || 0), "open", (s.open || 0) >= (s.max_open || 1)]
    ]).map(function (x) { return '<span class="vz-chip' + (x[2] ? " full" : "") + '"><b>' + esc(x[0]) + "</b> " + x[1] + "</span>"; }).join("");
    var rej = {};
    cands.forEach(function (c) { (c.checks || []).forEach(function (ch) { if (ch.ok === false) rej[ch.label] = (rej[ch.label] || 0) + 1; }); });
    var top = Object.keys(rej).sort(function (a, b) { return rej[b] - rej[a]; }).slice(0, 4);
    el.querySelector(".vz-rej").innerHTML = top.length ? '<span class="vz-lab">Top rejections</span>' + top.map(function (l) {
      return '<span class="vz-x">✗ ' + esc(l) + " " + rej[l] + "</span>";
    }).join("") : "";
    var dc = {}, rate = {}, now = Date.now();
    cands.forEach(function (c) {
      var kk = dexKey(c.dex); dc[kk] = (dc[kk] || 0) + 1;
      if (!(c.mint in firstSeen)) firstSeen[c.mint] = seeded ? now : 0;   // the first batch is not "new this minute"
      if (firstSeen[c.mint] && now - firstSeen[c.mint] <= RATE_MS) rate[kk] = (rate[kk] || 0) + 1;
    });
    seeded = true;
    Object.keys(firstSeen).forEach(function (m) { if (firstSeen[m] && now - firstSeen[m] > RATE_MS * 30) delete firstSeen[m]; });
    el.querySelector(".vz-dex").innerHTML = DEXES.filter(function (x) { return dc[x[0]] || x[0] === "pumpfun" || x[0] === "pumpswap"; }).map(function (x) {
      var k2 = x[0];
      return '<span class="vz-src' + (dc[k2] ? " on" : "") + '" style="--dc:' + DEX_COL[k2] + '"><i class="vz-badge" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + DEX_ICO[k2] + "</svg></i>" +
        '<span class="vz-sn">' + x[1] + "</span><b>" + (dc[k2] || 0) + "</b>" + (rate[k2] ? '<small class="vz-rate">+' + rate[k2] + "/min</small>" : "") + "</span>";
    }).join("");
    var logs = (d.log || []).filter(function (l) { return /enter|tp|sl|trail|stop|rug|skip|sell/.test(l.kind || ""); }).slice(0, 2);
    el.querySelector(".vz-act").innerHTML = logs.map(function (l) {
      var t = new Date(l.ts * 1000);
      return '<div class="vz-line ' + esc(l.kind) + '"><time>' + ("0" + t.getHours()).slice(-2) + ":" + ("0" + t.getMinutes()).slice(-2) + "</time>" + esc(l.msg || l.text || "") + "</div>";
    }).join("") || '<div class="vz-line">' + (d.running ? "Scanning…" : "Agent stopped. Press Start to scan.") + "</div>";
    var seen = {}, idx = Object.keys(nodes).length;
    cands.forEach(function (c) { if (c.image && !imgs[c.image]) loadImg(c.image); });
    collapse(cands).slice(0, MAX_NODES).forEach(function (c) {
      seen[c.mint] = 1;
      var n = nodes[c.mint];
      if (!n) {
        var h = hash(c.mint);
        n = nodes[c.mint] = { a: (idx++ * 2.39996 + (h % 100) / 50) % 6.283, r: 1.1, sp: 0.04 + (h % 7) / 140, born: performance.now() };
      }
      n.c = c; n.band = band(c, min); n.gone = false;
    });
    Object.keys(nodes).forEach(function (m) { if (!seen[m]) nodes[m].gone = true; });
    if (sel && nodes[sel]) showTip(nodes[sel]);
    else if (sel) { sel = null; tip.hidden = true; }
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
    [0.3, 0.6, 0.92].forEach(function (f, i) {                                 // same 0.82 squash as the coin orbits
      ctx.strokeStyle = i === 0 ? "rgba(46,230,193,0.45)" : "rgba(139,151,168,0.18)";
      ctx.setLineDash(i === 2 ? [3, 6] : []);
      ctx.beginPath(); ctx.ellipse(cx, cy, R * f, R * f * 0.82, 0, 0, 6.283); ctx.stroke();
    });
    ctx.setLineDash([]);
    var on = !!(data && data.running);
    feeds(cx, cy, t, on);
    core(cx, cy, R * 0.16, reduced ? 0.6 : t, on);
    if (!reduced) {
      ctx.strokeStyle = "rgba(46,230,193,0.5)"; ctx.lineWidth = 2;             // radar sweep
      var sw = t * 0.9;
      ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.92, R * 0.92 * 0.82, 0, sw, sw + 0.5); ctx.stroke(); ctx.lineWidth = 1;
    }
    var min = (data && data.cfg && data.cfg.min_score) || 0, k = { pass: 0, near: 0, rej: 0 }, best = null;
    Object.keys(nodes).forEach(function (m) {
      var n = nodes[m], c = n.c;
      if (n.gone) { n.r += 0.02; if (n.r > 1.6) { delete nodes[m]; if (sel === m) { sel = null; tip.hidden = true; } return; } }
      else { k[n.band]++; if (best == null || c.score > best) best = c.score; }
      var target = n.gone ? n.r : ringR(n.band) / R;
      n.r += (target - n.r) * 0.08;
      if (!reduced) n.a += n.sp * (n.band === "pass" ? 1.6 : 1) / 30;
      var x = cx + Math.cos(n.a) * n.r * R, y = cy + Math.sin(n.a) * n.r * R * 0.82;
      n.x = x; n.y = y;
      var rad = n.band === "pass" ? 13 : n.band === "near" ? 10 : 7, col = c.red ? C.red : n.band === "pass" ? C.teal : n.band === "near" ? C.yellow : C.red;
      ctx.globalAlpha = n.gone ? Math.max(0, 1.6 - n.r) : n.band === "rej" ? 0.6 : 1;
      var im = c.image && imgs[c.image];
      if (im && im.complete && im.naturalWidth) {
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.283); ctx.clip();
        ctx.drawImage(im, x - rad, y - rad, rad * 2, rad * 2); ctx.restore();
      } else { ctx.fillStyle = "#1a2130"; ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.283); ctx.fill(); }
      ctx.strokeStyle = col; ctx.lineWidth = sel === m ? 2.5 : 1.5;
      ctx.beginPath(); ctx.arc(x, y, rad + 1.5, 0, 6.283); ctx.stroke(); ctx.lineWidth = 1;
      if (sel === m) brackets(x, y, rad + 6);
      if (n.band === "pass") { ctx.fillStyle = C.text; ctx.font = "600 10px system-ui"; ctx.textAlign = "center"; ctx.fillText((c.symbol || "?") + (subs[c.mint] ? " · SUB" : ""), x, y + rad + 12); }
      else if (subs[c.mint]) { ctx.fillStyle = C.yellow; ctx.font = "700 10px system-ui"; ctx.textAlign = "center"; ctx.fillText("SUB", x, y + rad + 11); }
      ctx.globalAlpha = 1;
    });
    ctx.textAlign = "center"; ctx.font = "600 11px ui-monospace, monospace";
    var ty = H - 22;                                                          // below the outer ring, clear of the coins
    ctx.fillStyle = C.muted;
    var cp = data && data.cfg && data.cfg.mirror_only, bn = (cp && data.copylab && data.copylab.bots) || [];
    ctx.fillText(cp ? "COPYING " + (bn.length === 1 ? bn[0].name.toUpperCase() : bn.length + " BOTS") : "SCORE " + (best == null ? "—" : best) + " / MIN " + min, cx, ty);
    var s = (data && data.stats) || {};
    ctx.fillText("BUDGET " + (+(s.deployed_sol || 0)).toFixed(2) + "/" + (+(s.budget_sol || 0)).toFixed(0) + " SOL", cx, ty + 14);
    ctx.font = "700 10px ui-monospace, monospace"; ctx.textAlign = "left";
    ctx.fillStyle = C.teal; ctx.fillText((cp ? "HOLDS " : "PASS ") + k.pass, 8, H - 22);
    ctx.fillStyle = C.yellow; ctx.fillText((cp ? "NEXT " : "NEAR ") + k.near, 8, H - 8);
    ctx.fillStyle = C.red; ctx.textAlign = "right"; ctx.fillText((cp ? "RUG RED " : "REJECTED ") + k.rej, W - 8, H - 8);
  }

  // Feed nodes in the top corners, with a dashed link and a travelling dot into the core while the Agent runs.
  function feeds(cx, cy, t, on) {
    FEEDS.forEach(function (f, i) {
      var x = W * f[2], y = 26;
      ctx.strokeStyle = on ? "rgba(46,230,193,0.28)" : "rgba(139,151,168,0.14)"; ctx.setLineDash([2, 5]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(cx, cy); ctx.stroke(); ctx.setLineDash([]);
      if (on && !reduced) {
        var p = (t * 0.35 + i * 0.5) % 1;
        ctx.fillStyle = C.teal; ctx.beginPath(); ctx.arc(x + (cx - x) * p, y + (cy - y) * p, 2, 0, 6.283); ctx.fill();
      }
      ctx.fillStyle = "#0e1a1c"; ctx.strokeStyle = on ? C.teal : C.line; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, 14, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.lineWidth = 1;
      ctx.save(); ctx.translate(x - 8, y - 8); ctx.scale(16 / 24, 16 / 24);
      ctx.strokeStyle = on ? C.teal : C.muted; ctx.lineWidth = 2; ctx.lineCap = ctx.lineJoin = "round"; ctx.stroke(new Path2D(f[1])); ctx.restore();
      ctx.fillStyle = on ? C.text : C.muted;
      ctx.font = "600 9.5px system-ui"; ctx.textAlign = i ? "right" : "left";
      ctx.fillText(f[0], i ? x + 14 : x - 14, y + 27);
    });
  }

  // Wireframe cube at the centre: turns while scanning, still when stopped.
  function core(cx, cy, s, t, on) {
    var a = on ? t * 0.5 : 0.6, b = 0.5, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), P = [];
    for (var i = 0; i < 8; i++) {
      var x = i & 1 ? 1 : -1, y = i & 2 ? 1 : -1, z = i & 4 ? 1 : -1;
      var x1 = x * ca - z * sa, z1 = x * sa + z * ca, y1 = y * cb - z1 * sb;
      P.push([cx + x1 * s * 0.62, cy + y1 * s * 0.62]);
    }
    ctx.strokeStyle = on ? "rgba(46,230,193,0.75)" : "rgba(139,151,168,0.4)";
    ctx.beginPath();
    [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]].forEach(function (e) {
      ctx.moveTo(P[e[0]][0], P[e[0]][1]); ctx.lineTo(P[e[1]][0], P[e[1]][1]);
    });
    ctx.stroke();
  }

  function brackets(x, y, r) {
    var l = 5;
    ctx.strokeStyle = C.yellow; ctx.lineWidth = 1.5; ctx.beginPath();
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (d) {
      var px = x + d[0] * r, py = y + d[1] * r;
      ctx.moveTo(px, py - d[1] * l); ctx.lineTo(px, py); ctx.lineTo(px - d[0] * l, py);
    });
    ctx.stroke(); ctx.lineWidth = 1;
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
    var val = function (k) { var h = (c.checks || []).find(function (x) { return x.k === k; }); return h && h.value != null ? h.value : null; };
    if (c.copy) tip.innerHTML = "<b>$" + esc(c.symbol || "?") + '</b><div class="vz-tm">MC ' + usd(c.mc_usd) + " · liq " + usd(c.liq_usd) + "</div><div>" + esc(c.copy) + '</div><div class="' +
      (c.red ? "bad" : rugText(c.rug) === "clean" ? "ok" : "") + '">Rug check: ' + rugText(c.rug) + '</div><div class="vz-verdict ' + n.band + '">' + (n.band === "pass" ? "Bot holds now" : "Might buy next") + "</div>";
    else tip.innerHTML = "<b>$" + esc(c.symbol || "?") + "</b> · score " + esc(c.score) +
      '<div class="vz-tm">MC ' + usd(c.mc_usd) + " · liq " + usd(c.liq_usd) + "</div>" +
      (subs[c.mint] ? '<div class="vz-copies">SUB: same picture as older $' + esc(subs[c.mint]) + ", own name</div>" +
        '<div class="vz-tm">holders ' + esc(val("holders") == null ? "—" : val("holders")) + " · vol 5m " + usd(val("vol")) + " · socials " + esc(val("socials") || "—") + "</div>" : "") +
      (copies[c.mint] ? '<div class="vz-copies">+' + copies[c.mint] + (copies[c.mint] > 1 ? " copies" : " copy") + " hidden</div>" : "") +
      bad.map(function (k) { return '<div class="bad">✗ ' + esc(k.label) + "</div>"; }).join("") +
      ok.map(function (k) { return '<div class="ok">✓ ' + esc(k.label) + "</div>"; }).join("") +
      '<div class="vz-verdict ' + n.band + '">' + (n.band === "pass" ? "Entry candidate" : (n.band === "near" ? "Near · " : "") + "Fails " +
        esc(((c.fails && c.fails.length ? c.fails : (c.checks || []).filter(function (k) { return k.ok === false; }).map(function (k) { return k.label; })).slice(0, 2).join(", ") || "score").toLowerCase())) + "</div>";
    tip.hidden = false;
    var tr = ringR(n.band), tx = W / 2 + Math.cos(n.a) * tr, ty = H / 2 + Math.sin(n.a) * tr * 0.82;   // where the coin settles
    var px = W < 500 ? (tx > W / 2 ? 8 : W - 180) : Math.min(tx + 28, W - 180), py = Math.max(8, Math.min(ty - 20, H - 36 - tip.offsetHeight));
    tip.style.left = px + "px"; tip.style.top = py + "px";
  }

  window.DDVision = {
    node: function () { return el || build(); },
    update: update,
    _nodes: function () { return nodes; },
    _collapse: collapse
  };
})();
