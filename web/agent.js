/* DualDesk Paper — Agent tab (server-side PAPER auto-trader UI). No wallets, no real trades. */
(function () {
  "use strict";
  var lastHtml = "";   // last Agent tab HTML written (skip identical redraws)
  var root, data = null, tab = "live", open = {}, draft = null, timer = null;
  var PRESET_NAMES = { calm: "Calm", balanced: "Balanced", aggressive: "Aggressive", alert: "⚡ Alert", scalper: "🧪 Scalper (lab)", quality: "🧪 Quality (lab)", arena1: "🏁 Arena #1 (lab)", arena1rug: "🏁🛡 Arena #1 + rug", orderflow: "📊 Orderflow", copy: "🪞 Copy Trade", gmgn: "📘 GMGN Guide", copylab: "🪞 Copy Lab" };
  var SRC_NAMES = { scan: "🔎 Scanned", "new": "New", stretch: "Final", migrated: "Migrated", smart: "Smart", trending: "Trending", momentum: "Momentum", whale: "Whale buys", volume: "Volume breakout", liquidity: "Liquidity inflow", social: "Socials", top_volume: "Top 24h volume", heaters: "🔥 Heaters", early: "💎 Early", "alert:early": "⚡ on 💎 Early alert", "alert:heaters": "⚡ on 🔥 Heaters alert", "alert:smart": "⚡ on 🧠 Smart alert" };
  var SCAN_SRC = ["new", "stretch", "migrated", "smart", "trending", "momentum", "heaters", "liquidity", "social", "early"];   // chips (alert:* rows are not scan sources)
  var ALERT_SRC = { early: "💎 Early", heaters: "🔥 Heaters", smart: "🧠 Smart" };
  // Grok mark: a ring broken by the signature diagonal slash (inline, currentColor, like the chat persona icons)
  var GROK_SVG = '<svg class="grok-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">' +
    '<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M16.4 5.6A7.6 7.6 0 0 0 5.4 16.2"/>' +
    '<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M18.7 8.9a7.6 7.6 0 0 1-9.6 10"/>' +
    '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M19.6 4.4 4.4 19.6"/></svg>';
  var grok = null;
  var grokLogOpen = false, grokLog = null;
  function DD() { return window.DD || {}; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function api(p, o) { return DD().api(p, o); }
  function toast(m, k, act) { if (DD().toast) DD().toast(m, k, act); }
  function num(v, d) { return v == null || isNaN(v) ? "—" : Number(v).toFixed(d == null ? 3 : d); }
  function sol(v) { return v == null ? "—" : (v >= 0 ? "+" : "") + Number(v).toFixed(3); }
  function usd(v) { if (v == null) return "—"; v = Number(v); return "$" + (v >= 1e6 ? (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? (v / 1e3).toFixed(1) + "K" : v.toFixed(0)); }
  function cls(v) { return v == null ? "" : v >= 0 ? "up" : "down"; }
  function t(ts) { var d = new Date(ts * 1000); return d.toTimeString().slice(0, 8); }
  function age(ms) { if (!ms) return "—"; var m = (Date.now() - ms) / 60000; return m < 60 ? Math.round(m) + "m" : (m / 60).toFixed(1) + "h"; }
  function visible() { var v = document.getElementById("view-agent"); return v && v.classList.contains("on"); }

  function load(force) {
    root = document.getElementById("agentRoot");
    if (!root) return;
    loadGrok();
    return api("/api/agent").then(function (d) {
      var prev = data && data.cfg;
      data = d; okAt = Date.now() / 1000; offline = false;
      var first = !draft;
      if (!draft) draft = JSON.parse(JSON.stringify(d.cfg));
      else if (prev) {
        // keep the draft in step with the server for every key you haven't edited here: settings changed elsewhere
        // (Lab "Copy buys" off, budget, presets) must not come back when Start saves the draft
        Object.keys(d.cfg).forEach(function (k) {
          if (JSON.stringify(draft[k]) === JSON.stringify(prev[k])) draft[k] = JSON.parse(JSON.stringify(d.cfg[k]));
        });
      }
      if (force || first || (tab !== "strategy" && tab !== "traders")) render();
    }).catch(function (e) {
      if (data) { offline = true; if (tab !== "strategy" && tab !== "traders") render(); return; }   // keep the last good data on screen
      lastHtml = ""; root.innerHTML = '<div class="ag-empty">' + esc(e.message || "Could not load agent") + ". Trying again…</div>";
    });
  }
  var okAt = 0, offline = false;

  // A redraw replaces the text box and closes the phone keyboard: wait until typing has paused for HOLD_MS.
  var HOLD_MS = 12000, holdUntil = 0, holdT = 0;
  function typing() {
    var el = document.activeElement;
    return Date.now() < holdUntil && el && root.contains(el) && /^(text|number|textarea)$/.test(el.type || "");
  }
  ["focusin", "input"].forEach(function (ev) {
    document.addEventListener(ev, function (e) { if (root && root.contains(e.target)) holdUntil = Date.now() + HOLD_MS; });
  });
  document.addEventListener("pointerdown", function (e) { if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) holdUntil = 0; }, true);

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function dirty() {
    return !!(draft && data) && Object.keys(data.cfg).some(function (k) { return JSON.stringify(draft[k]) !== JSON.stringify(data.cfg[k]); });
  }
  // Anything that replaces the Agent's settings goes through here: ask when your own edits would be lost, then offer Undo.
  // run() returns a promise of the message to show. Also used by the Lab's "Copy to Agent" buttons.
  function swap(what, always, run) {
    return api("/api/agent").then(function (d) {
      if (always !== null && (always || d.custom || dirty()) && !window.confirm(what + "?\n\nThis replaces your own Agent settings. You can undo it right after.")) {
        if (data) render();
        return false;
      }
      return run().then(function (msg) {
        toast(msg, "", { label: "Undo", fn: function () { putBack(d.cfg); } });
        load(true);
        return true;
      });
    });
  }
  // 🪞 Copy buys, chosen on the Lab tab: which bots, and whether the Agent also looks for its own coins
  var COPY_KEYS = ["mirror_arena", "mirror_slot", "mirror_slots", "mirror_lab", "mirror_gate", "mirror_risky_x", "mirror_rug_ban_h", "copy_check", "copy_smart_tp", "copy_split", "copy_manage"];
  var LAB_NAMES = { of1m: "Orderflow 1m", of15m: "Orderflow 15m", of1h: "Orderflow 1h", arenarug: "Arena #1 + rug", quality: "Quality", momentum: "Alert momentum", scalper: "Scalper", copy: "Copy Trade", heaters: "Heaters", early: "Early", dip: "Dip Bounce", runner: "Runner", grad: "New Graduate", safe: "Safe & Slow", dexlab: "DexLab", dexearly: "Dex Early", dexfinal: "Dex Final", dexmig: "Dex Migration", fomo: "FOMO", fomocrowd: "FOMO Crowd", nextup: "Next Up", runner2: "Runner 2", runner3: "Runner 3", quickdip: "Quick Dip", ofall: "Orderflow 1m+15m+1h", deeppool: "Deep Pool", claudedip: "Claude's Dip" };
  function copyNames(c) {
    var seats = !c.mirror_arena ? [] : (c.mirror_slots && c.mirror_slots.length) ? c.mirror_slots : [c.mirror_slot || 11];
    return seats.map(function (s) { return "arena bot #" + s; }).concat((c.mirror_lab || []).map(function (k) { return LAB_NAMES[k] || k; })).join(", ");
  }
  function copyLine(c) {
    var n = copyNames(c);
    if (c.mirror_only) return '<p class="ag-copyline">🪞 Copy Lab: ' + (n ? "copying " + esc(n) + " exactly. It sells when the bot sells." : "no Lab bot has Copy buys on. Turn it on in the Lab tab.") + "</p>";
    return n ? '<p class="ag-copyline">🪞 Copy buys is on: ' + esc(n) + (c.guide_on ? ". Also looking for GMGN Guide coins." : ". The Agent only copies, it does not look for its own coins.") + (c.copy_manage === false ? " It sells when the bot sells." : " Your Agent decides when to sell, hold longer or buy more.") + "</p>" : "";
  }
  function putBack(cfg) {
    var save = function () { return api("/api/agent/settings", { method: "POST", body: JSON.stringify(cfg) }); };
    save().then(function (r) { return cfg.prompt ? save() : r; })     // the first save re-picks sources from the prompt; the second sets yours
      .then(function (r) { draft = r.cfg; toast("Your settings are back."); return load(true); })
      .catch(function (er) { toast(er.message, "bad"); });
  }

  function loadGrok() {
    return api("/api/grok").then(function (g) {
      grok = g;
      var el = document.getElementById("grokCard");
      if (el) el.outerHTML = grokCard();
      if (grokLogOpen && el) loadGrokLog();
    }).catch(function () { /* Grok Core optional: the desk works without it */ });
  }
  // 📊 last orderflow call on a held coin, from real swaps: SELL / HOLD / NO DATA (+ the reason)
  function ofCallHtml(c) {
    if (!c) return "";
    var lab = { sell: "SELL", hold: "HOLD", nodata: "NO DATA" }[c.action] || c.action;
    return '<div class="ag-ofc ' + esc(c.action) + '">📊 <b>' + lab + "</b> " + esc(c.why || "") + "</div>";
  }
  function ofSwitchHtml(c) {
    var on = !!(c.of_gate && c.of_exit);
    return '<div class="ag-row ag-ofsw"><div class="nm"><b>📊 Orderflow</b><small>' +
      (on ? "On: buys only when real swaps show buyers in control, sells when sellers take over" : "Off: tap to check real swaps before each buy and while holding") +
      '</small></div><div class="rt"><button type="button" class="agb ' + (on ? "pass" : "") + '" data-agof="' + (on ? "off" : "on") + '">' + (on ? "ON" : "OFF") + "</button></div></div>";
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-agof]");
    if (!b || !draft) return;
    var on = b.dataset.agof === "on";
    saveAlert({ of_gate: on, of_exit: on }).then(function () { toast(on ? "📊 Orderflow on: entries and holds follow real swaps." : "📊 Orderflow off."); });
  });

  // Report / Strategy race / Scam shield (DualDex-style cards; display only except "Use", which the user taps)
  var raceD = null, raceAt = 0;
  function loadRace() {
    if (Date.now() - raceAt < 30000) return;
    raceAt = Date.now();
    api("/api/lab").then(function (d) { raceD = d; if (tab === "live") render(false); }).catch(function () {});
  }
  function shieldCard() {
    var sh = data.shield || {}, dr = data.dev_record || {}, rg = (raceD && raceD.rug_guard) || {};
    var cell = function (v, k) { return "<div><b>" + v + "</b><span>" + k + "</span></div>"; };
    var rec = (sh.recent || []).slice(0, 3).map(function (r) { return '<span class="sh-tag">$' + esc(r.symbol) + "</span>"; }).join("");
    return '<div class="ag-card ag-shield"><h3>Scam shield</h3><small class="ag-muted">Coins with rug signals are never bought. If one we skipped later rugs, it shows here.</small>' +
      '<div class="sh-grid">' + cell(sh.later_rugged || 0, "skipped, then rugged") + cell("≈" + num(sh.sol_kept || 0, 2), "SOL not lost") +
      cell(dr.rugs_seen || 0, "rugs seen") + cell((rg.dev_bans || 0) + (rg.fresh_bans || 0), "Lab dev bans") + "</div>" +
      (rec ? '<div class="sh-rec">Dodged: ' + rec + "</div>" : "") + "</div>";
  }

  function grokLogHtml() {
    var body = "";
    if (grokLogOpen) {
      if (!grokLog) body = '<div class="ag-empty">Loading…</div>';
      else if (!grokLog.length) body = '<div class="ag-empty">No Grok activity yet.</div>';
      else body = '<div class="ag-log grok-log-list">' + grokLog.map(function (l) {
        var col = { entry: "up", exit: "", review: "", tune: "", state: "", error: "down", chat: "", x: "" };
        return "<div><time>" + t(l.ts) + '</time><i class="' + (col[l.kind] || "") + '">' + esc(l.kind) + "</i><span>" + esc(l.msg) + "</span></div>";
      }).join("") + "</div>";
    }
    return '<details class="grok-log" id="grokLog"' + (grokLogOpen ? " open" : "") + '><summary>' + esc(((grok && grok.name) || "Grok Core").replace(" Core", "")) + ' log <small>history · free to view</small></summary>' +
      (grokLogOpen ? '<div class="ag-actions" style="margin:6px 0"><button type="button" data-groklog="refresh">Refresh</button></div>' : "") +
      body + "</details>";
  }
  function loadGrokLog() {
    return api("/api/grok/log?limit=100").then(function (d) {
      grokLog = (d && d.log) || [];
      var el = document.getElementById("grokCard");
      if (el) el.outerHTML = grokCard();
    }).catch(function () { grokLog = grokLog || []; });
  }
  document.addEventListener("toggle", function (e) {
    var d = e.target;
    if (!d || d.id !== "grokLog") return;
    if (d.open !== grokLogOpen) { grokLogOpen = d.open; if (d.open) loadGrokLog(); }
  }, true);
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-aacw]");
    if (!b || !draft) return;
    var left = (draft.copy_wallets || []).filter(function (a) { return a !== b.dataset.aacw; });
    saveAlert({ copy_wallets: left }).then(function () { toast("Stopped copying that wallet."); });
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-groklog]");
    if (b) { e.preventDefault(); loadGrokLog(); }
  });

  // Claude / Grok Core card removed from the Agent tab (owner asked, 2026-12-22). Typed "grok ..." chat commands still work.
  var SHOW_CORE_CARD = false;
  function grokCard() {
    if (!grok || !SHOW_CORE_CARD) return '<div id="grokCard"></div>';
    var st = grok.has_key ? grok.state : "nokey";
    var nm = grok.name || "Grok Core", kn = grok.key_name || "XAI_API_KEY", claude = grok.provider === "claude";
    var pill = { running: "Running", paused: "Paused", stopped: "Stopped", nokey: "No " + kn }[st];
    var btn = function (state, label) {
      return '<button type="button" data-grok="' + state + '"' + (grok.state === state ? ' class="on" disabled' : "") + ">" + label + "</button>";
    };
    var tg = function (k, label) {
      return '<label class="ag-toggle grok-tg"><span>' + label + '</span><input type="checkbox" data-grokt="' + k + '"' + (grok[k] ? " checked" : "") + "></label>";
    };
    return '<div class="ag-card grok-card" id="grokCard"><h3 class="grok-h">' + (claude ? '<span class="claude-mark" aria-hidden="true">✳</span>' : GROK_SVG) + " " + esc(nm) + ' <span class="grok-pill ' + st + '">' + pill + "</span>" +
      "<small>" + grok.calls_today + "/" + grok.max_per_day + " calls today</small></h3>" +
      '<div class="ag-actions grok-btns">' + btn("running", grok.state === "stopped" ? "Start" : "Resume") + btn("paused", "Pause") + btn("stopped", "Stop") + "</div>" +
      '<div class="grok-tgs">' + tg("entry_gate", "Entry gate") + tg("exit_gate", "Exit checks") + tg("auto_tune", "Auto-tune") + tg("x_search", claude ? "Web search" : "X search") + "</div>" +
      (grok.state === "running" && grok.has_key ? '<div class="ag-actions" style="margin-top:8px"><button type="button" data-grok="tune">Review now</button></div>' : "") +
      (grok.last_action ? '<div class="ag-muted grok-last">Last: ' + esc(grok.last_action) + "</div>" : "") +
      (grok.last_error ? '<div class="ag-warn bad">' + esc(grok.last_error) + "</div>" : "") +
      grokLogHtml() +
      '<div class="ag-muted grok-note">Stopping or pausing ' + esc(nm) + " leaves the paper desk running normally." +
      (claude ? " Web search finds public posts and news about a coin (no live X feed)." : "") +
      (grok.has_key ? "" : " Add " + kn + " to .env to let it act" + (claude ? "" : " (or ANTHROPIC_API_KEY to use Claude Core instead)") + ".") + "</div></div>";
  }

  function render(full) {
    if (!data) return;
    var s = data.stats, run = data.running;
    var dayLim = s.day_limit_sol || 0, dayUsed = Math.max(0, -(s.day_pnl_sol || 0));
    var head = '<div class="ag-head v2"><div class="agh-top"><div class="agh-name"><b>Agent</b><small>' + esc(PRESET_NAMES[data.cfg.preset] || data.cfg.preset) + " · Solana · paper</small></div>" +
      '<span class="agh-pill' + (run ? " on" : "") + '">' + (run ? "Running" : "Stopped") + "</span>" +
      '<button type="button" class="ag-go' + (run ? " stop" : "") + '" data-ag="toggle">' + (run ? "Stop" : "Start") + "</button></div>" +
      '<div class="ag-stats">' +
      '<div><span>PnL</span><b class="' + cls(s.pnl_sol) + '">' + sol(s.pnl_sol) + "<i>SOL</i></b></div>" +
      "<div><span>Win rate</span><b>" + (s.win_rate == null ? "—" : Math.round(s.win_rate) + "%") + "<i>" + (s.closed || 0) + " closed</i></b></div>" +
      '<div><span>Open</span><b class="' + (s.open >= s.max_open ? "full" : "") + '">' + s.open + "/" + s.max_open + "</b></div>" +
      '<div><span>Day loss</span><b class="' + (dayLim && dayUsed >= dayLim * 0.8 ? "down" : "") + '">' + (dayLim ? Math.round(dayUsed / dayLim * 100) + "%" : "—") + "<i>of " + num(dayLim, 2) + "</i></b></div></div>" +
      '<div class="agh-sub">Today ' + sol(s.day_pnl_sol) + " · closed " + sol(s.realized_sol) + " · open " + sol(s.unrealized_sol) + " SOL</div>" + copyLine(data.cfg) +
      (offline ? '<div class="ag-warn bad" role="status">Can’t reach the desk. Showing data from ' + t(okAt) + ", trying again…</div>" : "") + "</div>" +
      '<div class="ag-tabs">' + ["live", "strategy", "log", "hitrate", "traders"].map(function (k) {
        return '<button type="button" data-agtab="' + k + '" class="' + (tab === k ? "on" : "") + '">' + (k === "traders" ? "🏆 Top" : k === "hitrate" ? "💎 Alerts" : k[0].toUpperCase() + k.slice(1)) + "</button>";
      }).join("") + "</div>";
    var body = tab === "live" ? renderLive() : tab === "log" ? renderLog() : tab === "hitrate" ? renderHitrate() : tab === "traders" ? '<details class="smartw tt-smart" id="smartTop"><summary>🧠 Smart wallets <span id="smartSum" class="smartw-sum"></span></summary><div id="smartBody"></div></details><div id="ldRoot"></div>' : renderStrategy();
    var html = head + '<div class="ag-body">' + body + "</div>";
    // FPS: the 4s refresh often brings the same page; rebuilding it re-decodes every image and drops frames
    if (window.DDVision) window.DDVision.update(data);
    if (tab !== "traders" && html === lastHtml && root.firstChild) return;
    clearTimeout(holdT);
    if (typing()) { holdT = setTimeout(render, holdUntil - Date.now() + 50); return; }
    lastHtml = html;
    var keep = tab === "traders" ? document.getElementById("smartTop") : null;   // reuse the node: keep form text + open state
    if (keep) keep.remove();
    root.innerHTML = html;
    if (keep) { var fresh = document.getElementById("smartTop"); if (fresh) fresh.replaceWith(keep); }
    var vslot = document.getElementById("agVisionSlot");
    if (vslot && window.DDVision) { vslot.replaceWith(window.DDVision.node()); window.DDVision.update(data); }
    if (tab === "traders" && window.DDLeaders) window.DDLeaders.mount(document.getElementById("ldRoot"));
    if (tab === "traders" && window.DDSmart) window.DDSmart.refresh();
  }

  // 🔎 Coin scanner: paste a CA, get the Agent's own verdict with your current settings (/api/agent/scan, read-only)
  var MINT_RX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, scanRes = null, scanBusy = "", scanQ = "";
  // 📘 GMGN Guide: the ordered filter steps of one coin (app/guide.py)
  var STEP_ICO = { ok: "✓", fail: "✗", wait: "⏳", none: "–" };
  function stepRule(r) {
    if (r.status === "fail" || r.status === "wait") return r.why;
    if (r.value == null) return r.label + " not known";
    var v = r.k === "age" ? age(Date.now() - r.value * 6e4) : typeof r.value !== "number" ? r.value :
      r.k === "holders" || r.k === "smart_hold" ? Math.round(r.value) : +r.value.toFixed(1) + "%";
    return r.label + " " + v;
  }
  function stepsHtml(steps) {
    return '<ol class="ag-steps">' + steps.map(function (s) {
      var bits = s.rules.map(function (r) { return '<span class="' + esc(r.status) + '">' + esc(stepRule(r)) + "</span>"; }).join("");
      return '<li class="' + esc(s.status) + '"><i aria-hidden="true">' + (STEP_ICO[s.status] || "") + "</i><div><b>" + s.n + " " + esc(s.title) +
        (s.n === 4 ? " <small>bonus</small>" : "") + "</b><div>" + (bits || '<span class="ok">all clear</span>') + "</div></div></li>";
    }).join("") + "</ol>";
  }
  function journalCard() {
    var j = data.journal;
    if (!j && !data.cfg.guide_on) return "";
    var head = '<div class="ag-card ag-jr"><h3>📓 Journal <small>GMGN Guide · last 14 days</small></h3>';
    if (!j) return head + '<div class="ag-empty">' + (data.running ? "Nothing judged yet. Coins appear here as they are checked." : "Press Start: every buy and skip is written here with its reason.") + "</div></div>";
    var rows = j.rules.filter(function (g) { return g.verdict !== "wait"; }).map(function (g) {
      return "<tr><td>" + esc(g.rule) + " <small>step " + g.step + "</small></td><td>" + g.n + '</td><td class="up">' + g.up + '</td><td class="down">' + g.down + "</td><td>" + (g.flat + g.open + g.unknown) + "</td></tr>";
    }).join("");
    var rec = j.recent.map(function (r) {
      var o = r.outcome === "up" ? '<b class="up">then +60%</b>' : r.outcome === "down" ? '<b class="down">then -25%</b>' : r.outcome === "flat" ? "no big move" : !r.outcome && r.mc ? "tracking" : "";
      var v = r.verdict === "buy" ? '<span class="agb pass">BUY</span>' : r.verdict === "wait" ? '<span class="agb">WAIT</span>' : '<span class="agb fail">SKIP</span>';
      return '<div class="jr-row"><time>' + t(r.ts) + "</time><div><b>" + esc(r.symbol) + "</b> " + v + "<small>" + esc(r.why || "") + (o ? " · " + o : "") + "</small></div></div>";
    }).join("");
    return head + '<p class="ag-muted">' + j.buy + " bought · " + j.skip + " skips · " + j.wait + " waiting for data</p>" +
      (rows ? '<table class="jr-tab"><thead><tr><th>Rule</th><th>Coins</th><th>+60% first</th><th>-25% first</th><th>Other</th></tr></thead><tbody>' + rows + "</tbody></table>" +
      '<p class="ag-muted">What the market cap did in the 6 hours after. A skip rule with many “+60% first” is filtering out winners; many “-25% first” means it saves you.</p>' : "") +
      '<details class="jr-rec"' + (jrOpen ? " open" : "") + "><summary>Newest decisions</summary>" + rec + "</details></div>";
  }
  var jrOpen = false;   // kept across the 4 s redraws
  document.addEventListener("toggle", function (e) { if (e.target.classList && e.target.classList.contains("jr-rec")) jrOpen = e.target.open; }, true);
  function checkChips(checks) {
    return (checks || []).map(function (k) {
      var v = k.value == null ? "—" : k.k === "mc" || k.k === "liq" || k.k === "vol" ? usd(k.value) :
        k.k === "age" ? Math.round(k.value) + "m" : typeof k.value === "number" ? k.value.toFixed(k.k === "holders" ? 0 : 1) + (k.k === "holders" ? "" : "%") : k.value;
      return '<span class="' + (k.ok === true ? "ok" : k.ok === false ? "bad" : "") + '">' + esc(k.label) + " " + esc(v) + "</span>";
    }).join("");
  }
  function scanHtml() {
    if (scanBusy) return '<div class="ag-scanres"><small class="ag-muted">Scanning ' + esc(scanBusy.slice(0, 4) + "…" + scanBusy.slice(-4)) + "…</small></div>";
    if (!scanRes) return "";
    if (scanRes.error) return '<div class="ag-scanres"><div class="ag-warn bad">' + esc(scanRes.error) + "</div></div>";
    var d = scanRes, t = d.token || {}, rug = d.rug || {};
    var rl = rug.level ? '<span class="agb ' + (rug.level === "ok" ? "pass" : "fail") + '">rug: ' + esc(rug.level) + "</span>" : "";
    return '<div class="ag-scanres"><div class="ag-row" data-scanopen="' + esc(t.mint) + '"><img src="' + esc(t.image || "") + '" alt="" onerror="this.className=\'ph\';this.removeAttribute(\'src\')">' +
      '<div class="nm"><b>' + esc(t.symbol || "?") + "</b><small>" + usd(t.mc_usd) + " MC · " + esc(PRESET_NAMES[d.preset] || d.preset || "") + " settings</small></div>" +
      '<div class="rt"><span class="agb ' + (d.pass ? "pass" : "fail") + '">' + (d.pass ? "PASS" : "FAIL") + "</span> " + rl + "<br><small>" + d.score + "/100 (needs " + d.min_score + ")</small></div></div>" +
      (d.steps ? stepsHtml(d.steps) : '<div class="ag-chips">' + checkChips(d.checks) + "</div>") +
      (d.fail_why && d.fail_why.length ? '<p class="ag-muted" style="margin:6px 0 0">Why not: ' + esc(d.fail_why.join(" · ")) + "</p>" : '<p class="ag-muted" style="margin:6px 0 0">The Agent would buy this coin with your current settings.</p>') +
      (rug.reasons && rug.reasons.length ? '<p class="ag-muted" style="margin:4px 0 0">Rug signs: ' + esc(rug.reasons.slice(0, 4).join(" · ")) + "</p>" : "") +
      rcHtml(d.rugcheck, t.mint) +
      '<div class="ag-actions"><button type="button" data-scanopen="' + esc(t.mint) + '">Open coin</button>' +
      '<button type="button" class="' + (d.watching ? "" : "save") + '" data-scanwatch="' + esc(t.mint) + '" data-on="' + (d.watching ? "0" : "1") + '">' +
      (d.watching ? "Stop watching" : "👀 Watch &amp; buy when it passes") + "</button></div>" +
      '<p class="ag-muted" style="margin:4px 0 0">' + (d.watching ? "Watching for 2 h as a 🔎 Scanned source: same filters, watch timer and rug checks as any coin." +
        (d.running ? "" : " Press Start so the Agent can buy it.") : "Watching adds it to the Agent's sources for 2 h. It only buys if every check passes.") + "</p></div>";
  }
  function rcHtml(rc, mint) {   // RugCheck.xyz summary, like pasting the CA on rugcheck.xyz
    var link = ' <a href="https://rugcheck.xyz/tokens/' + esc(mint || "") + '" target="_blank" rel="noopener">full report ↗</a>';
    if (!rc) return '<p class="ag-muted" style="margin:6px 0 0">RugCheck: no report yet (very new coin or RugCheck unavailable).' + link + "</p>";
    var yn = function (bad) { return bad ? '<b class="bad">yes ✗</b>' : '<b class="ok">no ✓</b>'; };
    var sc = rc.score == null ? "—" : Math.round(rc.score);
    var risks = (rc.risks || []).map(function (r) {
      return '<span class="' + (r.level === "danger" ? "bad" : r.level === "warn" ? "" : "ok") + '" title="' + esc(r.desc || "") + '">' + esc(r.name) + "</span>";
    }).join("");
    return '<div class="rc-box"><div><b>RugCheck</b> score ' + esc(String(sc)) + (rc.rugged ? ' · <b class="bad">RUGGED</b>' : "") +
      " · LP locked " + (rc.lp_locked_pct == null ? "—" : Math.round(rc.lp_locked_pct) + "%") +
      " · mint authority " + yn(rc.mint_auth) + " · freeze authority " + yn(rc.freeze_auth) + link + "</div>" +
      (risks ? '<div class="ag-chips">' + risks + "</div>" : '<small class="ag-muted">No risks listed.</small>') + "</div>";
  }
  function scanCoin(mint) {
    mint = (mint || "").trim();
    if (!MINT_RX.test(mint) || scanBusy === mint) return;
    scanBusy = mint; scanRes = null; paintScan();
    api("/api/agent/scan/" + encodeURIComponent(mint)).then(function (d) { scanRes = d; })
      .catch(function (e) { scanRes = { error: e.message || "Scan failed" }; })
      .then(function () { scanBusy = ""; paintScan(); });
  }
  function paintScan() { if (!root) return; root.querySelectorAll("[data-scanbox]").forEach(function (el) { el.innerHTML = scanHtml(); }); }
  function scanCard() {
    return '<div class="ag-card"><h3>🔎 Scan a coin</h3><input type="text" class="ag-scanin" data-agscan="1" inputmode="text" autocomplete="off" spellcheck="false" ' +
      'placeholder="Paste a token CA (mint address)" aria-label="Token contract address to scan" value="' + esc(scanQ) + '"><div data-scanbox="1">' + scanHtml() + "</div></div>";
  }

  function renderLive() {
    var lb = data.low_balance;
    var lowBal = lb
      ? '<div class="ag-card"><div class="ag-warn bad">⚠ Paper balance ' + num(lb.balance) + " SOL is below the " + lb.size + " SOL entry size" +
        (lb.entry ? ": entries shrink to " + lb.entry + " SOL." : ", so the agent cannot buy.") +
        ' Tap Get SOL (+1 paper SOL per tap).</div><div class="ag-actions"><button type="button" class="save" data-ag="refill">Get SOL +1 (paper)</button></div></div>' : "";
    var ps = data.paused;
    if (ps) {
      var left = ps.resume_at ? Math.max(0, Math.round((ps.resume_at - Date.now() / 1000) / 60)) : null;
      lowBal = '<div class="ag-card"><div class="ag-warn bad">⏸ Paused new entries after ' + ps.losses + " losses in a row. Open positions still exit normally." +
        (left != null ? " Auto-resume in " + left + "m." : "") + '</div><div class="ag-actions"><button type="button" class="save" data-ag="resume">Resume</button></div></div>' + lowBal;
    }
    var s = data.stats;
    var pos = data.positions.length ? data.positions.map(function (p) {
      return '<div class="ag-row"><img data-open="' + esc(p.mint) + '" src="' + esc(p.image || "") + '" alt="" onerror="this.className=\'ph\';this.removeAttribute(\'src\')">' +
        '<div class="nm" data-open="' + esc(p.mint) + '" role="link" tabindex="0"><b>' + esc(p.symbol || "?") + "</b><small>" + num(p.cost_sol) + " SOL in · " + age(p.opened_at * 1000) + (p.tp1_done ? " · TP1 done" : "") + (p.suspect ? ' · <span class="hr-rug" title="sources disagree: no stop/TP until confirmed">price?</span>' : "") + (p.alert ? " · ⚡ " + esc(ALERT_SRC[p.alert] || p.alert) + " alert" + (p.alert_mc ? " " + usd(p.alert_mc) : "") : "") + "</small></div>" +
        '<div class="rt"><b class="' + cls(p.pnl_pct) + '">' + (p.pnl_pct == null ? "—" : (p.pnl_pct >= 0 ? "+" : "") + p.pnl_pct.toFixed(1) + "%") + "</b><br><small>" + num(p.value_sol) + " SOL</small></div></div>" +
        ofCallHtml(p.of_call);
    }).join("") : '<div class="ag-empty">' + (data.running ? "Watching for entries…" : "Press Start to run the agent") + "</div>";
    var allC = data.candidates || [];
    var hiddenN = allC.filter(function (c) { return c.hopeless && !c.pass; }).length;
    var shownC = showAllCands ? allC : allC.filter(function (c) { return !(c.hopeless && !c.pass); });
    var cands = shownC.length ? shownC.map(function (c) {
      var row = '<div class="ag-row" data-cand="' + esc(c.mint) + '"><img data-open="' + esc(c.mint) + '" src="' + esc(c.image || "") + '" alt="" onerror="this.className=\'ph\';this.removeAttribute(\'src\')">' +
        '<div class="nm" data-open="' + esc(c.mint) + '" role="link" tabindex="0"><b>' + esc(c.symbol || "?") + '</b><small>' + usd(c.mc_usd) + " · " + age(c.created_ms) + " · " + esc(SRC_NAMES[c.source] || c.source) + "</small></div>" +
        '<div class="rt"><span class="agb ' + (c.pass ? "pass" : "fail") + '">' + (c.pass ? "PASS" : "FAIL") + "</span>" + (c.running ? ' <span class="agb pass" title="Keeps making new highs">Running ↗</span>' : "") + "<br><small>" + c.score + "/100</small></div></div>";
      if (c.steps && c.fail_why && c.fail_why.length) row += '<div class="ag-stop" data-cand="' + esc(c.mint) + '">' + esc(c.fail_why[0]) + "</div>";
      if (open[c.mint] && c.steps) row += stepsHtml(c.steps);
      else if (open[c.mint]) {
        row += '<div class="ag-chips">' + c.checks.map(function (k) {
          var v = k.value == null ? "—" : k.k === "mc" || k.k === "liq" || k.k === "vol" ? usd(k.value) :
            k.k === "age" ? Math.round(k.value) + "m" : typeof k.value === "number" ? k.value.toFixed(k.k === "holders" ? 0 : 1) + (k.k === "holders" ? "" : "%") : k.value;
          return '<span class="' + (k.ok === true ? "ok" : k.ok === false ? "bad" : "") + '">' + esc(k.label) + " " + esc(v) + "</span>";
        }).join("") + (c.fails.length ? '<span class="bad">' + esc(c.fails.join(", ")) + "</span>" : "") + "</div>";
      }
      return row;
    }).join("") : '<div class="ag-empty">' + (hiddenN ? "Only hopeless fails right now (8h+ old, under the desk min MC, too old or rugs)" : "No candidates in the selected sources yet") + "</div>";
    if (hiddenN) cands += '<button type="button" class="ag-more" data-ag="showall">' + (showAllCands ? "Hide hopeless fails" : "Show all (" + hiddenN + " hopeless hidden)") + "</button>";
    var wl = (data.watchlist || []).map(function (w) {
      var lab = w.state === "ready" ? "READY" : w.state === "confirming" ? "WATCHING" : "WAITING";
      var cl = w.state === "ready" ? "pass" : w.state === "waiting" ? "fail" : "";
      var mins = Math.max(0, Math.round((Date.now() / 1000 - w.added) / 60));
      return '<div class="ag-row"><img data-open="' + esc(w.mint) + '" src="' + esc(w.image || "") + '" alt="" onerror="this.className=\'ph\';this.removeAttribute(\'src\')">' +
        '<div class="nm" data-open="' + esc(w.mint) + '" role="link" tabindex="0"><b>' + esc(w.symbol || "?") + "</b><small>" + usd(w.mc_usd) + " · " + esc(SRC_NAMES[w.source] || w.source) +
        (w.match ? " · matches scanner" : "") + " · on list " + mins + "m" + (w.why ? " · " + esc(w.why) : "") +
        (w.peak_mc && w.off_peak_pct >= 20 ? " · peak " + usd(w.peak_mc) : "") + "</small></div>" +
        '<div class="rt"><span class="agb ' + cl + '">' + lab + "</span>" + (w.running ? ' <span class="agb pass" title="Keeps making new highs">Running ↗</span>' : "") +
        "<br><small" + (w.blocked ? ' class="ag-blk" title="Real score ' + w.raw_score + ', blocked: fails a hard filter or already peaked"' : "") + ">" +
        (w.blocked ? w.raw_score + "/100 · blocked" : w.score + "/100") + "</small></div></div>";
    }).join("") || '<div class="ag-empty">' + (data.cfg.watch_max ? (data.running ? "No candidates worth waiting on yet" : "Press Start to build the watchlist") : "Watchlist is off (size 0)") + "</div>";
    var ss = (data.src_stats || []).map(function (x) {
      return '<div class="ag-row"><div class="nm"><b>' + esc(SRC_NAMES[x.src] || x.src) + (x.active ? "" : " (off)") + "</b><small>" +
        x.found + " found · " + x.pass + " pass now</small></div>" +
        '<div class="rt"><b class="' + cls(x.trades ? x.pnl_sol : null) + '">' + (x.trades ? sol(x.pnl_sol) : "—") + "</b><br><small>" +
        x.trades + " trades · " + (x.win_rate == null ? "—" : x.win_rate + "% win") + "</small></div></div>";
    }).join("");
    loadRace();
    var onlyCopy = data.cfg.mirror_only, noBots = onlyCopy && !(data.copylab && data.copylab.bots.length);
    // 🪞 Copy Lab: the picture shows the bots' coins (vision.js); sources, watchlist and candidates mean nothing here
    var vision = noBots ? "" : '<div id="agVisionSlot"></div>', held = data.positions.length > 0;
    return (held ? "" : vision) + (onlyCopy ? copyNowCard() : "") + lowBal +      // coins you hold come before the picture
      '<div class="ag-card"><h3>Positions <small>' + data.positions.length + " · " + num(s.deployed_sol, 2) + " / " + num(s.budget_sol, 2) + " SOL</small></h3>" + pos +
      (!data.running && data.positions.length ? '<small class="ag-muted">Agent stopped: no new buys. These still sell by your stop loss and take profit.</small>' : "") + "</div>" + (held ? vision : "") +
      shieldCard() + scanCard() + grokCard() + (onlyCopy ? "" : '<div class="ag-card"><h3>Sources <small>' + esc(PRESET_NAMES[data.cfg.preset] || data.cfg.preset) + " preset</small></h3>" + (ss || '<div class="ag-empty">No sources</div>') + ofSwitchHtml(data.cfg) + "</div>" +
      '<div class="ag-card"><h3>Watchlist <small>' + (data.cfg.prompt ? "best match for \u201c" + esc(data.cfg.prompt) + "\u201d" : "best scores") + "</small></h3>" + wl + "</div>" +
      '<div class="ag-card"><h3>Candidates <small>min score ' + data.cfg.min_score + "</small></h3>" + cands + "</div>") +
      '<button type="button" class="ag-more" data-aglab="1">Strategy ranking is in Lab ›</button>';
  }

  var showAllCands = false;
  var feedD = null, feedAt = 0, feedKey = "", feedSrc = "all", feedSort = "new", feedDrop = 0, feedRun = 0, hitView = "feed";
  var hit = null, hitAt = 0, hitWin = "24h", hitSrc = "all", hitMin = 0, hitSort = "new", hitOpen = {};
  function usd(v) {
    v = Number(v); if (!v) return "$?";
    if (v >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (v >= 1e3) return "$" + Math.round(v / 1e3) + "K";
    return "$" + Math.round(v);
  }
  function ago(ts) {
    var s = Math.max(0, Date.now() / 1000 - ts);
    if (s < 60) return Math.round(s) + "s ago";
    if (s < 3600) return Math.round(s / 60) + "m ago";
    if (s < 86400) return Math.round(s / 3600) + "h ago";
    return Math.round(s / 86400) + "d ago";
  }
  function pct(v) { return v == null ? "–" : v + "%"; }
  function loadHit() {
    if (Date.now() - hitAt < 30000) return;
    hitAt = Date.now();
    api("/api/alerts/hitrate").then(function (d) { hit = d; if (tab === "hitrate") render(false); }).catch(function () {});
  }
  function dur(sec) {
    if (sec == null) return "–";
    if (sec < 60) return sec + "s";
    if (sec < 3600) return Math.round(sec / 60) + "m";
    return (sec / 3600).toFixed(1) + "h";
  }
  function mx(v) { return v == null ? "–" : Number(v).toFixed(1) + "x"; }
  function spark(pts, mult) {
    if (!pts || pts.length < 2) return '<span class="al-nochart">–</span>';
    var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var W = 64, H = 26, dx = (x1 - x0) || 1, dy = (y1 - y0) || 1, ai = 0, best = 1e12;
    var P = pts.map(function (p, i) {
      if (Math.abs(p[0]) < best) { best = Math.abs(p[0]); ai = i; }
      return [2 + (p[0] - x0) / dx * (W - 4), H - 3 - (p[1] - y0) / dy * (H - 6)];
    });
    var up = pts[pts.length - 1][1] >= (pts[ai] ? pts[ai][1] : pts[0][1]);
    var col = up ? "#2ee6c1" : "#f07178";
    return '<svg class="al-spark" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '"><polyline fill="none" stroke="' + col + '" stroke-width="1.6" points="' +
      P.map(function (q) { return q[0].toFixed(1) + "," + q[1].toFixed(1); }).join(" ") + '"/><circle cx="' + P[ai][0].toFixed(1) + '" cy="' + P[ai][1].toFixed(1) + '" r="2.6" fill="#fff" stroke="' + col + '"/></svg>';
  }
  function pill(icon, m) {
    if (m == null) return '<span class="al-pill none">' + icon + " —</span>";
    return '<span class="al-pill' + (m >= 2 ? " hot" : "") + '">' + icon + " " + m.toFixed(1) + "x</span>";
  }
  function runnerLine(r) {
    if (r.runner_score == null) return "";
    return '<small class="al-rwhy' + (r.runner_tag ? " hot" : "") + '">🚀 ' + Math.round(r.runner_score) + "/100" + (r.runner_why ? " · " + esc(r.runner_why) : "") + "</small>";
  }
  function loadFeed() {
    var key = feedSrc + "|" + feedSort + "|" + feedDrop + "|" + feedRun;
    if (key === feedKey && Date.now() - feedAt < 30000) return;
    feedKey = key; feedAt = Date.now();
    api("/api/alerts/feed?src=" + feedSrc + "&sort=" + feedSort + "&dropped=" + feedDrop + (feedRun ? "&min_runner=" + feedRun : "")).then(function (d) { feedD = d; if (tab === "hitrate" && hitView === "feed") render(false); }).catch(function () {});
  }
  function renderFeed() {
    loadFeed();
    if (!feedD) return '<div class="ag-card"><div class="ag-empty">Loading alerts…</div></div>';
    var st = feedD.strip, chips = function (attr, cur, opts) {
      return opts.map(function (o) { return '<button type="button" ' + attr + '="' + o[0] + '" class="' + (cur === o[0] ? "on" : "") + '">' + o[1] + "</button>"; }).join("");
    };
    var strip = '<div class="al-strip"><span><small>Today</small></span>' +
      "<span>💎 Early <b>" + pct(st.early_pct) + "</b></span><span>⚡ Regular <b>" + pct(st.reg_pct) + "</b></span>" +
      '<span class="al-top"' + (st.top_mint ? ' data-open="' + esc(st.top_mint) + '"' : "") + ">Top alert <b>" + (st.top_symbol ? esc(st.top_symbol) + " " + st.top_mult.toFixed(1) + "x" : "–") + "</b></span></div>";
    var filt = '<div class="hr-filters"><div class="hr-win">' + chips("data-feedsrc", feedSrc, [["all", "All"], ["early", "💎 Early"], ["heaters", "🔥 Heaters"], ["smart", "🧠 Smart"]]) + "</div>" +
      '<div class="hr-win">' + chips("data-feedsort", feedSort, [["new", "Newest"], ["best", "Best"], ["runner", "🚀 Runner score"]]) + "</div>" +
      '<div class="hr-win"><button type="button" data-feedrun="' + (feedRun ? 0 : 70) + '" class="' + (feedRun ? "on" : "") + '">🚀 Runner-like only</button></div>' +
      '<div class="hr-win"><button type="button" data-feeddrop="' + (feedDrop ? 0 : 1) + '" class="' + (feedDrop ? "on" : "") + '">Show dropped' + (!feedDrop && feedD.hidden_dropped ? " (" + feedD.hidden_dropped + ")" : "") + "</button></div></div>";
    var rows = feedD.rows.map(function (r) {
      var ages = (r.early_ts ? "💎 " + ago(r.early_ts).replace(" ago", "") : "") + (r.early_ts && r.reg_ts ? " " : "") + (r.reg_ts ? "⚡ " + ago(r.reg_ts).replace(" ago", "") : "");
      return '<div class="al-row" data-open="' + esc(r.mint) + '" role="link" tabindex="0">' +
        '<div class="al-tok"><b>' + esc(r.label || r.symbol) + (r.rug ? ' <span class="hr-rug">rug</span>' : "") + (r.rug_risk && window.rugBadge ? " " + window.rugBadge({ mint: r.mint, rug: r.rug_risk }) : "") + (r.tier === "ultra" ? ' <span class="al-ultra" title="Ultra early: $2.5K-$8K, only on a strong runner score">🔭 Ultra</span>' : "") + (r.runner_tag ? ' <span class="al-runner">🚀 Runner-like</span>' : "") + (r.state === "dropped" ? ' <span class="hr-rug" title="' + esc(r.drop_reason || "") + '">Dropped (dead)</span>' : r.state === "recovering" ? ' <span style="color:#4ade80;font-size:10px;font-weight:700">Recovering ↗</span>' : "") + "</b><span>" + usd(r.mc) + "</span><small>" + ages + "</small></div>" +
        '<div class="al-vol">' + (r.vol == null ? "–" : usd(r.vol)) + "</div>" +
        '<div class="al-pk">' + pill("💎", r.early_mult) + pill("⚡", r.reg_mult) + "</div>" +
        '<div class="al-ch">' + spark(r.pts) + "</div>" + runnerLine(r) + "</div>";
    }).join("") || '<div class="ag-empty">No alerts yet. 💎 Early fires on very young low-cap tokens with first buying pressure; ⚡ is Heaters / Smart.</div>';
    return '<div class="ag-card">' + strip + filt +
      '<div class="al-head"><span>Token</span><span>5m vol</span><span>Peak since alert</span><span>Chart</span></div><div class="hr-list">' + rows + "</div></div>";
  }
  function renderHitrate() {
    var seg = '<div class="hr-win hr-seg">' + [["feed", "💎 Alerts"], ["stats", "🎯 Hit rate"]].map(function (o) {
      return '<button type="button" data-hitview="' + o[0] + '" class="' + (hitView === o[0] ? "on" : "") + '">' + o[1] + "</button>";
    }).join("") + "</div>";
    return seg + (hitView === "feed" ? renderFeed() : renderHitStats());
  }
  function renderHitStats() {
    loadHit();
    if (!hit) return '<div class="ag-card"><div class="ag-empty">Loading hit rate…</div></div>';
    var winS = hitWin === "7d" ? 7 * 86400 : 86400, nowS = Date.now() / 1000;
    // summary rings: 2x hit rate per source
    var rings = Object.keys(hit.sources).map(function (k) {
      var s = hit.sources[k], w = s[hitWin] || {}, v = w.x2 == null ? 0 : w.x2;
      return '<div class="hr-ring-card"><div class="hr-ring" style="--p:' + v + '"><b>' + (w.x2 == null ? "–" : Math.round(w.x2) + "%") + '</b></div>' +
        '<span>' + esc(s.label) + '</span><small>' + (w.n || 0) + (w.n === 1 ? ' alert' : ' alerts') + ' · 2x+</small></div>';
    }).join("");
    var cols = ["x1.5", "x2", "x5", "x10"];
    var apnl = (hit.agent_pnl || []).map(function (x) {
      return '<div class="ag-row"><div class="nm"><b>' + esc(SRC_NAMES[x.src] || x.src) + "</b><small>" + x.trades + " closed · " + (x.win_rate == null ? "–" : x.win_rate + "% wins") + '</small></div><div class="rt"><b class="' + cls(x.pnl_sol) + '">' + sol(x.pnl_sol) + " SOL</b></div></div>";
    }).join("");
    var tbl = '<table class="hr-tbl"><thead><tr><th>Source</th><th>Alerts</th><th>1.5x</th><th>2x</th><th>5x</th><th>10x</th><th>Median peak</th><th>Rugged</th></tr></thead><tbody>' +
      Object.keys(hit.sources).map(function (k) {
        var s = hit.sources[k], w = s[hitWin] || {};
        return "<tr><td>" + esc(s.label) + "</td><td>" + (w.n || 0) + "</td>" + cols.map(function (c) { return "<td>" + pct(w[c]) + "</td>"; }).join("") +
          "<td>" + (w.median_peak == null ? "–" : w.median_peak + "x") + "</td><td>" + pct(w.rugged_pct) + "</td></tr>";
      }).join("") + "</tbody></table>";
    var chips = function (attr, cur, opts) {
      return opts.map(function (o) { return '<button type="button" ' + attr + '="' + o[0] + '" class="' + (cur === o[0] ? "on" : "") + '">' + o[1] + "</button>"; }).join("");
    };
    var filt = '<div class="hr-filters">' +
      '<div class="hr-win">' + chips("data-hitwin", hitWin, [["24h", "24h"], ["7d", "7d"]]) + "</div>" +
      '<div class="hr-win">' + chips("data-hitsrc", hitSrc, [["all", "All"], ["early", "💎"], ["heaters", "🔥"], ["smart", "🧠"], ["agent_entry", "🤖"]]) + "</div>" +
      '<div class="hr-win">' + chips("data-hitmin", String(hitMin), [["0", "Any"], ["1.5", "≥1.5x"], ["2", "≥2x"], ["5", "≥5x"], ["10", "≥10x"]]) + "</div>" +
      '<div class="hr-win">' + chips("data-hitsort", hitSort, [["new", "Newest"], ["best", "Best multiple"]]) + "</div></div>";
    var list = (hit.recent || []).filter(function (r) {
      return r.alert_ts >= nowS - winS && (hitSrc === "all" || (r.sources || [r.source]).indexOf(hitSrc) >= 0) && (!hitMin || (r.mult || 0) >= hitMin);
    });
    if (hitSort === "best") list = list.slice().sort(function (a, b) { return (b.mult || 0) - (a.mult || 0); });
    var rows = list.map(function (r) {
      var m = r.mult, hot = m && m >= 2, open = !!hitOpen[r.mint + r.source + r.alert_ts];
      var bs = (r.buys == null && r.sells == null) ? "–" : ((r.buys || 0) + " / " + (r.sells || 0));
      var det = open ? '<div class="hr-det">' +
        "<div><small>Alert MC</small><b>" + usd(r.alert_mc) + "</b></div>" +
        "<div><small>Peak MC (ATH since alert)</small><b>" + usd(r.peak_mc) + "</b></div>" +
        "<div><small>Peak multiple</small><b>" + mx(m) + "</b></div>" +
        "<div><small>Now</small><b>" + usd(r.last_mc) + " · " + mx(r.cur_mult) + "</b></div>" +
        "<div><small>Time to 2x</small><b>" + dur(r.t2x_s) + "</b></div>" +
        "<div><small>5m buys / sells at alert</small><b>" + bs + "</b></div>" +
        "<div><small>Heat score at alert</small><b>" + (r.heat_score == null ? "–" : Math.round(r.heat_score)) + "</b></div>" +
        "<div><small>Status</small><b>" + esc(r.status === "rug" ? "rugged" : r.status === "done" ? "24h done" : "tracking") + "</b></div>" +
        '<button type="button" class="hr-open" data-open="' + esc(r.mint) + '">Open token ›</button></div>' : "";
      return '<div class="hr-item' + (hot ? " hot" : "") + '"><div class="hr-row" data-hitdetail="' + esc(r.mint + r.source + r.alert_ts) + '" role="button" tabindex="0">' +
        '<span class="hr-txt">' + esc(r.icons || r.icon) + " <b>" + esc(r.label || r.symbol) + "</b> alerted at " + usd(r.alert_mc) + " → peak " + usd(r.peak_mc) +
        (m ? " (" + m.toFixed(1) + "x)" : "") + " · " + ago(r.alert_ts) + (r.status === "rug" ? ' <span class="hr-rug">rug</span>' : "") + "</span>" +
        (hot ? '<span class="hr-badge">2x+</span>' : "") + "</div>" + det + "</div>";
    }).join("") || '<div class="ag-empty">' + ((hit.recent || []).length ? "No alerts match these filters." :
      "No alerts yet. Alerts are recorded when a token enters 🔥 Heaters (score ≥ " + hit.heat_alert_min + "), shows up in 🧠 Smart buys, or the agent makes a paper buy.") + "</div>";
    return '<div class="ag-card"><h3>🎯 Hit rate <small>peak MC ÷ alert MC · each alert tracked 24h</small></h3>' +
      '<div class="hr-rings">' + rings + "</div>" + '<div class="hr-scroll">' + tbl + "</div>" + (apnl ? '<h3 style="margin-top:12px">🤖 Agent PnL on alerts <small>paper</small></h3>' + apnl : "") + "</div>" +
      '<div class="ag-card"><h3>Alerts <small>' + list.length + ' · tap a row for details</small></h3>' + filt + '<div class="hr-list">' + rows + "</div></div>";
  }
  function renderLog() {
    if (!data.log.length) return journalCard() + '<div class="ag-card"><div class="ag-empty">No decisions yet. Press Start.</div></div>';
    var col = { watch: "", enter: "up", tp1: "up", tp2: "up", trail: "", sl: "down", timeout: "", skip: "", scan: "", error: "down", rug: "down", start: "up", stop: "down", pause: "down", resume: "up", balance: "down", rug_early: "down", rug_guard: "down", free_ride: "up", hold: "up", fade: "", stale: "", preset: "", of_exit: "down", chat_exit: "down", chat_add: "up", copy_sell: "" };
    return journalCard() + '<div class="ag-card ag-log">' + data.log.map(function (l) {
      var parts = String(l.msg || "").split("\n"), body = esc(parts[0]);
      if (parts.length > 1)   // compact SCAN line: tap to expand per-source counts, top rejects, near misses
        body = '<details class="ag-scan"><summary>' + body + "</summary>" + parts.slice(1).map(function (x) { return "<div>" + esc(x) + "</div>"; }).join("") + "</details>";
      return "<div><time>" + t(l.ts) + '</time><i class="' + (col[l.kind] || "") + '">' + esc(l.kind) + "</i><span>" + body + "</span></div>";
    }).join("") + "</div>";
  }

  function ladderText(l) { return (l || []).map(function (x) { return x[0] + ":" + x[1]; }).join(", "); }
  function tpSummary(c) {
    if ((c.tp_ladder || []).length && !c.guide_on) {
      return c.tp_ladder.map(function (x) { return "+" + x[0] + "% (sell " + x[1] + "%)"; }).join(", ") + " (ladder)";
    }
    if (c.tp_again) {   // the engine sells tp_again_sell_pct at each TP level; TP1 sell % is not used
      var p = Math.round(c.tp_again_sell_pct);
      return "+" + c.tp1 + "% (sell " + p + "%), +" + c.tp2 + "% (sell " + p + "%), then " + p + "% every +" + c.tp_again_step_pct + "% (take profit again)";
    }
    if (Number(c.tp1_sell) >= 100) return "+" + c.tp1 + "% (sell 100%)";
    return "+" + c.tp1 + "% (sell " + c.tp1_sell + "%), +" + c.tp2 + "% rest";
  }
  function summary(c) {
    var fee = 0.01, prio = 0.0005;
    var per = c.size + prio;
    var fees = c.size * fee * 2 + prio * 2;
    var loss = c.size * c.sl / 100 + fees;
    // with "Take profit again" each TP level sells tp_again_sell_pct (TP1 sell % is ignored by the engine)
    var part = (c.tp_again ? c.tp_again_sell_pct : c.tp1_sell) / 100;
    var win = (part >= 1 && !c.tp_again) ? c.size * c.tp1 / 100 - fees
      : c.size * part * c.tp1 / 100 + c.size * (1 - part) * c.tp2 / 100 - fees;
    if ((c.tp_ladder || []).length) {   // every ladder step filled; whatever the steps leave rides at the last level
      var left = 1;
      win = -fees;
      c.tp_ladder.forEach(function (x) { win += c.size * (x[1] / 100) * x[0] / 100; left -= x[1] / 100; });
      if (left > 0) win += c.size * left * c.tp_ladder[c.tp_ladder.length - 1][0] / 100;
    }
    var rr = loss > 0 ? win / loss : 0;
    var day = c.budget_sol * c.day_loss_pct / 100;
    var warn = [];
    if (c.tp2 <= c.tp1 && !tp2Unused(c) && !(c.tp_ladder || []).length) warn.push("TP2 should be above TP1");   // TP1 sells the whole bag: TP2 unused
    if (c.size * c.max_open > c.budget_sol) warn.push("size × max positions exceeds budget");
    if (c.trail && c.trail >= c.tp1) warn.push("trail is wider than TP1 gain");
    if (rr < 1) warn.push("reward:risk below 1");
    if (!c.sources.length && !c.alert_mode) warn.push("pick at least one scan source or turn on Trade on alerts");
    if (c.alert_mode && !(c.alert_sources || []).length) warn.push("Trade on alerts needs an alert source");
    return '<div class="ag-card"><div class="ag-sum">' +
      "<div><span>Per entry</span><b>" + per.toFixed(4) + "</b></div>" +
      '<div><span>Loss at SL</span><b class="down">-' + loss.toFixed(4) + "</b></div>" +
      '<div><span>Win TP1+TP2</span><b class="up">+' + win.toFixed(4) + "</b></div>" +
      "<div><span>Reward:risk</span><b>" + rr.toFixed(2) + "</b></div>" +
      "<div><span>Fees round trip</span><b>" + fees.toFixed(4) + "</b></div>" +
      "<div><span>Day limit</span><b>" + day.toFixed(2) + " SOL</b></div></div>" +
      '<div class="ag-warn' + (warn.length ? " bad" : "") + '">' + (warn.length ? "⚠ " + esc(warn.join(" · ")) : "✓ Settings are consistent") + "</div></div>";
  }

  function hintAmt(k) {
    var px = (data && data.sol_usd) || 0, sz = Number(draft && draft.size) || 0;
    if (k === "size" && sz && px) return "≈ $" + (sz * px).toFixed(1);
    if (k === "tp1" && sz && draft.tp1) return "+" + (sz * draft.tp1 / 100).toFixed(3) + " SOL";
    if (k === "tp2" && sz && draft.tp2) return "+" + (sz * draft.tp2 / 100).toFixed(3) + " SOL";
    if (k === "sl" && sz && draft.sl) return "-" + (sz * draft.sl / 100).toFixed(3) + " SOL";
    return "";
  }
  function effHint(k) {   // USD limits scale with the SOL price: show what is applied right now
    var L = data && data.limits, e = L && L.keys && L.keys[k];
    if (!e || e.now == null || e.set == null || Number(draft[k]) !== Number(e.set) || e.now === e.set) return "";
    return "now " + usd(e.now) + " (x" + L.k + " at SOL $" + Math.round(L.sol_usd || 0) + ")";
  }
  // TP2 only matters while TP1 sells part of the bag; at TP1 sell 100% the position is already closed, so grey it out.
  // TP2 is unused only when TP1 closes the whole position: TP1 sell 100% and "Take profit again" off (with TP-again on,
  // each TP level sells tp_again_sell_pct and TP1 sell % is ignored).
  function tp2Unused(c) { return Number(c.tp1_sell) >= 100 && !c.tp_again; }
  function tp1SellField(c) {
    if (!c.tp_again) return field("tp1_sell", "TP1 sell %", "of the bag at TP1");
    return '<label class="ag-off" style="opacity:.45" title="Unused while Take profit again is on">TP1 sell %<input type="number" data-f="tp1_sell" value="' + esc(draft.tp1_sell) + '" disabled><em>unused: Take profit again sells ' + Math.round(c.tp_again_sell_pct) + '% at each TP</em></label>';
  }
  function tp2Field(c) {
    if (!tp2Unused(c)) return field("tp2", "TP2 %", "sell the rest");
    return '<label class="ag-off" style="opacity:.45" title="Unused: TP1 already sells 100%">TP2 %<input type="number" data-f="tp2" value="' + esc(draft.tp2) + '" disabled><em>unused: TP1 sells 100%</em></label>';
  }
  function field(k, label, hint, step) {
    var extra = [hintAmt(k), effHint(k)].filter(Boolean).join(" · ");
    var h = [extra, hint].filter(Boolean).join(" · ");
    return '<label>' + esc(label) + '<input type="number" inputmode="decimal" step="' + (step || "any") + '" data-f="' + k + '" value="' + esc(draft[k]) + '"><em>' + esc(h) + "</em></label>";
  }

  function aiHint() {
    var ai = (data && data.ai) || {};
    if (!ai.has_key) return ' <small class="ag-muted">no key</small>';
    return "";
  }
  function aiStatus() {
    var ai = (data && data.ai) || {}, on = !!(draft && draft.ai_gate);
    if (!on) return "AI off";
    if (!ai.has_key) return "AI off (no key)";
    if (ai.status === "quota") return "AI quota reached (rules only)";
    return "AI active";
  }
  var ADVANCED = false;   // true shows the manual fields (prompt, sources, entries, filters, limits); toggled by the Edit settings button
  try { ADVANCED = localStorage.getItem("ag_adv") === "1"; } catch (e) {}
  function setAdvanced(v) { ADVANCED = v; try { localStorage.setItem("ag_adv", v ? "1" : "0"); } catch (e) {} }
  var PRESET_INFO = {
    copylab: "Only copies the Lab bots that have Copy buys on. Your Agent buys when the bot buys and sells when the bot sells. Every other setting is ignored: filters, rug checks, stop loss, chat votes and the skills check",
    gmgn: "Filters from the GMGN sniper guide, in order: 1) trending, under 24h old, 30+ SOL liquidity. 2) no mint or freeze authority, no honeypot sign, sell tax ≤ 5%, liquidity ≥ 90% locked, top wallet ≤ 15%. 3) top 10 ≤ 25%, 50+ holders, bundlers < 30%, snipers ≤ 20% of supply (estimated from when the 20 biggest wallets first got the coin). 4) 3+ smart wallets holding = bought first. Missing safety data = wait. Sells at +60%, -25%, -15% in the first 5 minutes, or when a tracked wallet sells. Your take-profit ladder and strong-coin hold pause while this is on. Every decision is in Log → Journal",
    arena1rug: "Arena #1 entries and exits plus the rug filters: mint/freeze + RugCheck, ≥ 50 holders, top-10 ≤ 35%, dev ≤ 10%, entry verification and auto-sell on a rug. Fewer trades; not what the arena measured",
    arena1: "Lab arena top bot #11 (79% win, +5.7 SOL): coins 4-90m old, $5-60K MC, liquidity ≥ $6K, 5m vol ≥ $6.5K, ≥ 80 trades in 5m, buy ratio ≥ 74%, 5m change ≥ +4%; exits on price: TP +30%, SL -14%, 15m max hold",
    calm: "Just-migrated tokens, small size, -8% stop, +15% take profit (net)",
    balanced: "Final stretch + migrated, -10% stop, +15% take profit (net, after fees)",
    scalper: "Lab Scalper champion #5, pure lab: coins 1-30m old, $8-70K MC, liquidity ≥ $4K, 5m vol ≥ $2K, buy ratio ≥ 62%, 5m change ≥ +8%; exits on price: TP +30%, SL -15%, 10m max hold",
    quality: "Lab Quality champion #6, pure lab: coins 10-60m old, $10-80K MC, liquidity ≥ $10K, holders ≥ 50, top10 ≤ 35%, buy ratio 60-85%, ≥ 15 trades in 5m, 5m change 0..+60%; scalper exits on price: TP +30%, SL -15%, 10m max hold",
    aggressive: "More sources, bigger size, $ take-profit + re-entry",
    orderflow: "Footprint of real swaps (1m): scans migrated/trending + momentum pools and buys on aggressive buying (delta ≥ +8%, 2+ buy imbalances) or buy absorption above the POC; sells on aggressive selling, a 2-bar delta flip, or a break under POC support. SL -12%, TP +25% (net), 15m max hold; rug filter and entry checks stay on",
    copy: "Paper copy trade of tracked smart wallets only: buys a coin when 1+ tracked wallets bought it in the last 180s (Min copy wallets / Copy freshness adjustable), sells when a tracked wallet sells it after our entry (Mirror wallet sells). Rug filter, liquidity, SL/TP/trail stay on",
    alert: "Buys right when a 💎 Early / 🔥 Heaters / 🧠 Smart alert fires. 0.1 SOL, -30% stop, half off at 2x, rest at 3x, 25% trail, 60m hold",
  };
  function copyCard(c) {
    var st = (data && data.smart) || null;
    var note = "";
    if (st && (!st.helius || !st.wallets)) {
      note = !st.helius && !st.wallets ? "Helius key missing (HELIUS_API_KEY) and no tracked smart wallets: nothing to copy yet."
        : !st.helius ? "Helius key missing (HELIUS_API_KEY): tracked wallet buys and sells are not being recorded."
        : "No tracked smart wallets yet: add wallets in the Smart wallets tab.";
    }
    return fold("copy", "🪞 Copy Trade", c.copy_mode || c.mirror_arena ? "copying" : "not copying",
      pmToggle(c, "copy_mode", "Copy tracked smart-wallet buys", "Buy a coin when tracked wallets bought it recently (works with 1 wallet)") +
      pmToggle(c, "mirror_arena", "🪞 Mirror Lab arena bot #11", "Paper-buy a coin when the arena's bot #11 buys it and sell when it sells (stop loss / take profit stay as a backstop). The Agent's own scanning is off while this is on, except with the GMGN Guide preset, which does both") +
      pmToggle(c, "mirror_gate", "🛡 Copy gate (skip the worst coins)", "Before copying a bot buy, skip coins with a high rug level or mint/freeze authority on. Trading stays frequent. Off = copy everything.") +
      pmToggle(c, "copy_manage", "Agent decides after a copy buy", "When the bot sells, a coin that is up 10%+ and still strong is kept, and sold when that fades or 20% under its high. A strong coin at a new high, 15-40% above the first buy, is bought once more, same size; a bigger dip after that closes the trade around zero. Off = sell whenever the bot sells, never buy more") +
      pmToggle(c, "copy_check", "Check the coin before copying", "Clean coins get the full copy size, doubtful ones a smaller size, bad ones are skipped (up over 100% in 5 min, liquidity under $5K, a sell-off, or a price that is not confirmed). The Log shows the reason.") +
      pmToggle(c, "copy_smart_tp", "Smart take profit on copies", "A doubtful coin, or one that is losing its buyers, gives your whole cost back at the first take profit. Clean coins follow your own steps.") +
      pmToggle(c, "post_guard", "🛡 Post-buy rug guard (copies)", "Sell a copied position at once when liquidity or price collapses after the buy. Off = copied positions are held without this guard.") +
      pmToggle(c, "copy_sell", "Mirror wallet sells", "Paper-sell when a tracked wallet sells the coin after our entry. Stop loss / take profit stay as backstops") +
      '<div class="ag-fields" style="margin-top:8px"><label>Min copy wallets<input type="number" inputmode="numeric" step="1" min="1" data-aaln="copy_min_wallets" value="' + esc(c.copy_min_wallets) + '"><em>tracked wallets that bought</em></label>' +
      '<label>Copy freshness (s)<input type="number" inputmode="numeric" step="1" min="15" data-aaln="copy_max_age_s" value="' + esc(c.copy_max_age_s) + '"><em>skip buys older than this</em></label>' +
      '<label>Split copied buys<input type="number" inputmode="numeric" step="1" min="1" max="4" data-aaln="copy_split" value="' + esc(c.copy_split) + '"><em>2 = up to ' + (c.max_open * 2) + " open at half size, 1 = off</em></label></div>" +
      copyWalletsHtml(c) +
      (note ? '<p class="ag-muted" style="margin:8px 0 0;color:#f5a623">⚠️ ' + esc(note) + "</p>" : "") +
      '<small class="ag-muted">Saves as you change it. Wallet checks run about every 18s, so copies follow with a short delay.</small>');
  }
  // 🕶 Shadow live: what the same trades would really have given (Jupiter quotes). Sends nothing, needs no wallet
  var shadowD = null, shadowAt = 0;
  function loadShadow() {
    if (Date.now() - shadowAt < 20000) return;
    shadowAt = Date.now();
    api("/api/shadow").then(function (d) { shadowD = d; if (tab === "strategy") render(false); }).catch(function () {});
  }
  function shadowCard(c) {
    loadShadow();
    var d = shadowD, body = "";
    if (d && d.trades) {
      var g = function (v) { return v == null ? "–" : (v > 0 ? "+" : "") + v + "%"; };
      body = '<div class="ag-sum" style="grid-template-columns:1fr 1fr;margin-top:8px">' +
        "<div><span>Quoted</span><b>" + d.quoted + " / " + d.trades + "</b></div>" +
        "<div><span>Round-trip cost vs paper</span><b>" + (d.round_trip_drag_pct == null ? "–" : d.round_trip_drag_pct + "%") + "</b></div>" +
        "<div><span>Buy fills vs paper</span><b>" + g(d.buy_gap_pct) + "</b></div>" +
        "<div><span>Sell fills vs paper</span><b>" + g(d.sell_gap_pct) + "</b></div></div>" +
        '<small class="ag-muted">Negative = the real swap would give less than paper. Fee per trade about ' + d.fee_per_trade_sol + " SOL. Needs about 50 quoted trades to mean anything.</small>";
    } else if (d && d.enabled) {
      body = '<p class="ag-muted" style="margin:8px 0 0">Waiting for the Agent to trade. Start it and the first quotes show here.</p>';
    }
    return fold("shadow", "🕶 Shadow live", "sends nothing",
      pmToggle(c, "shadow_live", "Quote every paper trade as a real swap", "Asks Jupiter what the same buy or sell would really give and logs the gap. No wallet, no key, no money. First step before any real auto-trading") +
      body);
  }
  function alertCard(c) {
    var chips = Object.keys(ALERT_SRC).map(function (k) {
      return '<button type="button" data-aalsrc="' + k + '" class="' + ((c.alert_sources || []).indexOf(k) >= 0 ? "on" : "") + '">' + ALERT_SRC[k] + "</button>";
    }).join("");
    return fold("alerts", "⚡ Trade on alerts", "",
      '<label class="ag-toggle"><span>Buy when an alert fires</span><input type="checkbox" data-aal="alert_mode"' + (c.alert_mode ? " checked" : "") + "></label>" +
      '<div class="ag-chipsel" style="margin-top:8px">' + chips + "</div>" +
      '<div class="ag-fields" style="margin-top:8px"><label>Min alert score<input type="number" inputmode="numeric" step="1" data-aaln="alert_min_score" value="' + esc(c.alert_min_score) + '"><em>0–100</em></label>' +
      '<label>Alert window (s)<input type="number" inputmode="numeric" step="1" data-aaln="alert_window_s" value="' + esc(c.alert_window_s) + '"><em>buy only this soon after the alert</em></label></div>' +
      '<small class="ag-muted">Saves as you change it. Entries still use the preset size, exits, Max MC, Min liquidity, safety caps, rug filter and re-entry rules.</small>');
  }
  function saveAlert(patch) {
    return api("/api/agent/settings", { method: "POST", body: JSON.stringify(patch) }).then(function (r) {
      Object.keys(patch).forEach(function (k) { draft[k] = r.cfg[k]; });
      draft.sources = r.cfg.sources; return load(true);
    }).catch(function (er) { toast(er.message, "bad"); return load(true); });
  }
  // GMGN-style "copy this wallet": the picked wallets (empty = every tracked wallet). Pick them in Agent → Top.
  function copyWalletsHtml(c) {
    var ws = c.copy_wallets || [];
    var sh = function (a) { return a.slice(0, 4) + "…" + a.slice(-4); };
    return '<div class="ag-cw"><b>Copy only these wallets</b>' + (ws.length
      ? ws.map(function (a) { return '<span class="ag-cwc"><code>' + esc(sh(a)) + '</code><button type="button" data-aacw="' + esc(a) + '" aria-label="Stop copying ' + esc(sh(a)) + '">✕</button></span>'; }).join("")
      : '<small class="ag-muted">None picked: every tracked smart wallet is copied. Pick wallets in Top traders → Copy wallet.</small>') + "</div>";
  }
  // Strategy groups fold; the closed line says how many of its switches are on. Open or closed is kept on this phone.
  var folds = {};
  try { folds = JSON.parse(localStorage.getItem("ag_folds")) || {}; } catch (e) {}
  function fold(k, title, sub, body) {
    var all = body.split('type="checkbox"').length - 1, on = body.split(/type="checkbox"[^>]* checked/).length - 1;
    return '<details class="ag-card" data-fold="' + k + '"' + (folds[k] ? " open" : "") + "><summary>" + title + "<small>" + (sub ? sub + " · " : "") + (all === 1 ? (on ? "on" : "off") : on + " of " + all + " on") + "</small></summary>" + body + "</details>";
  }
  document.addEventListener("toggle", function (e) {
    var k = e.target.dataset && e.target.dataset.fold;
    if (!k || !!folds[k] === e.target.open) return;
    folds[k] = e.target.open;
    try { localStorage.setItem("ag_folds", JSON.stringify(folds)); } catch (x) {}
  }, true);
  function pmToggle(c, k, label, hint) {
    var on = !!c[k];
    return '<label class="ag-toggle" style="margin-top:8px"><span>' + label + (hint ? '<small class="ag-muted" style="display:block">' + hint + "</small>" : "") +
      '</span><input type="checkbox" data-ag="pm" data-k="' + k + '" data-on="' + (on ? "1" : "0") + '"' + (on ? " checked" : "") + "></label>";
  }
  function positionCard(c) {
    return fold("manage", "Position management", "",
      pmToggle(c, "scale_in", "Add on strength (scale-in)", "Held coin makes a new high, healthy buys and volume, +" + c.scale_in_gain_pct + "% from the last entry: one more entry. Max " + c.scale_in_max + " adds per coin. Stop moves up.") +
      pmToggle(c, "tp_again", "Take profit again", "Sells " + Math.round(c.tp_again_sell_pct) + "% at TP1 and TP2, then " + Math.round(c.tp_again_sell_pct) + "% every +" + c.tp_again_step_pct + "% above the last TP. Re-armed after an add. After a TP the stop is at least breakeven.") +
      pmToggle(c, "flat_exit", "Sell if flat", "Close all if the price stays within ±" + c.flat_band_pct + "% and trading is quiet for " + c.flat_min + " min (not in the first 3 min).") +
      pmToggle(c, "rug_autosell", "Early rug auto-sell", "Sell 100% at once if liquidity falls " + "≥30% in ~2 min, the dev or a top holder dumps, a sell wave hits, RugCheck flips bad, or the rug badge turns red.") +
      pmToggle(c, "rug_ready", "Rug-ready exits", "Free ride at +" + (c.free_ride_pct || 40) + "% net (take your cost back), 20% trail on the rest (10% when the badge is risky), exit on momentum fade or after 10 min of nothing.") +
      '<div class="ag-toggle" style="margin-top:8px"><span>No-socials coins<small class="ag-muted" style="display:block">Coins with no X, website or Telegram: skip, or enter cautiously (half size, tighter stop, free ride at +25%).</small></span><span class="ag-chipsel">' +
      ["off", "skip", "cautious"].map(function (m) { return '<button type="button" data-ag="pmv" data-k="no_socials_mode" data-v="' + m + '" class="' + ((c.no_socials_mode || "off") === m ? "on" : "") + '">' + m + "</button>"; }).join("") + "</span></div>" +
      '<div class="ag-fields" style="margin-top:8px"><label>Flat after (min)<input type="number" inputmode="numeric" step="1" min="1" data-aaln="flat_min" value="' + esc(c.flat_min) + '"><em>minutes without movement</em></label></div>' +
      '<small class="ag-muted">Saves as you change it.</small>');
  }

  // 🪜 Take-profit ladder, 🛡 rug guard on every trade, thin-liquidity filter and 🚀 hold strong coins
  var LADDERS = [["Off", ""], ["Scalp", "10:40, 20:30, 35:30"], ["Safe 4-step", "20:25, 40:25, 80:25, 150:25"],
    ["Moon", "50:25, 100:25, 200:25, 500:25"]];
  function winCard(c) {
    var cur = ladderText(c.tp_ladder);
    var chips = LADDERS.map(function (l) {
      return '<button type="button" data-ag="pmv" data-k="tp_ladder" data-v="' + esc(l[1]) + '" class="' + (cur === l[1] ? "on" : "") + '">' + esc(l[0]) + "</button>";
    }).join("");
    return fold("win", "🪜 Win rate &amp; rug shield", "",
      '<div class="ag-toggle"><span>Take-profit ladder<small class="ag-muted" style="display:block">Sell in steps: each "gain:sell" sells that % of the bag at that net gain. ' +
      'Replaces TP1 / TP2 while on. Off = TP1 / TP2 rules.</small></span></div>' +
      '<div class="ag-chipsel" style="margin-top:8px">' + chips + "</div>" +
      '<div class="ag-fields" style="margin-top:8px"><label style="grid-column:1/-1">Ladder steps<input type="text" data-aalt="tp_ladder" value="' + esc(cur) +
      '" placeholder="20:25, 40:25, 80:25, 150:25"><em>up to 6 steps, gain%:sell%</em></label></div>' +
      pmToggle(c, "ladder_lock", "Ladder lock (stop climbs)", "After step 2 the rest is sold if profit falls back to the step before, so a winner can't turn into a loss.") +
      pmToggle(c, "guard_all", "🛡 Rug guard on every trade", "Sell at once when the pool's liquidity falls " + c.pg_liq_drop_pct + "% from its high since the buy (" + c.pg_liq_drop_profit_pct + "% once in profit) or vanishes from every feed: the money is leaving the pool.") +
      pmToggle(c, "hold_strong", "🚀 Hold strong coins longer", "A coin up +" + c.hold_min_net + "% net with a clean rug badge and 4+ signs (trending, socials, buyers ahead, volume rising, uptrend, deep liquidity, many holders, near its high) keeps " + c.hold_keep_pct + "% at its last take profit, skips max hold / flat / stale exits and trails " + c.hold_trail_pct + "% off the peak (max " + c.hold_max_h + "h). Stop loss and rug exits stay on.") +
      '<div class="ag-fields" style="margin-top:8px">' +
      '<label>Min liq / MC %<input type="number" inputmode="decimal" step="any" min="0" data-aaln="min_liq_mc_pct" value="' + esc(c.min_liq_mc_pct) + '"><em>skip thin pools (0 = off, try 8)</em></label>' +
      '<label>Runner from net %<input type="number" inputmode="decimal" step="any" min="5" data-aaln="hold_min_net" value="' + esc(c.hold_min_net) + '"><em>profit before holding long</em></label>' +
      '<label>Runner trail %<input type="number" inputmode="decimal" step="any" min="5" data-aaln="hold_trail_pct" value="' + esc(c.hold_trail_pct) + '"><em>off the peak</em></label>' +
      '<label>Runner max hours<input type="number" inputmode="decimal" step="any" min="1" data-aaln="hold_max_h" value="' + esc(c.hold_max_h) + '"><em>hard limit</em></label>' +
      '<label>Runner keep %<input type="number" inputmode="decimal" step="any" min="5" max="90" data-aaln="hold_keep_pct" value="' + esc(c.hold_keep_pct) + '"><em>not sold at the last TP</em></label></div>' +
      pmToggle(c, "chat_watch", "💬 Watch coins chat says BUY", "Steps: 1) the coin passes the filters of the preset you chose, 2) the chat votes BUY, 3) order flow says BUY NOW and the rug checks pass. Then the running Agent buys it once. Works while Copy buys is on too. Watches a coin for up to 2 h; your size, budget and trade limit apply. At most 5 chat coins at a time. A yellow (risky) coin can be bought at half size with a strong vote and a good narrative; a red one never. Off = chat is only an opinion") +
      pmToggle(c, "chat_manage", "💼 Chat votes on coins I hold", "Every few minutes the bots vote HOLD, BUY MORE or EXIT on each open trade. EXIT twice in a row sells it, unless order flow says BUY. BUY MORE adds once, only when the price is 15 to 40% above your last buy, the rug checks pass and the budget allows it. Stop loss, take profit and rug exits never wait for a vote") +
      pmToggle(c, "skill_check", "🧠 Agent Skills check", "Before each buy the Agent runs the checks of the Skills tab: due diligence score, real or copy, Dev Score and liquidity pool. A bad answer blocks the buy. It never buys by itself. A buy can wait up to a minute, and you will get fewer buys. What can't be read is in the log, and your normal rug checks decide. When your tracked wallets sell a coin you hold together, one EXIT vote is enough to sell (needs Chat votes on coins I hold). Tracked wallets are checked once a day and Vega warns you about bad ones. Uses Helius credits.") +
      bnList() +
      '<small class="ag-muted">Saves as you change it. Applies to new positions; open ones keep the rules they were bought with.</small>');
  }
  // 🔔 coins the Agent buys the first time the Trade screen says BUY NOW (added from the coin's footprint strip)
  function bnList() {
    var L = (data && data.buynow) || [];
    var rows = L.map(function (x) {
      var st = x.call === "buy" ? "BUY NOW" : x.call === "blocked" ? "blocked" : x.call === "held" ? "held" : "waiting";
      return '<div class="ag-toggle" style="margin-top:6px"><span>' + esc(x.symbol) + ' <small class="ag-muted">' + (x.chat ? "💬 from chat · " : "") + esc(st) + " · " + Math.ceil(x.left_s / 60) + " min left</small>" +
        '<small class="ag-muted" style="display:block">' + esc(x.why || "") + "</small></span>" +
        '<button type="button" data-agbn="' + esc(x.mint) + '">Stop</button></div>';
    }).join("");
    return '<div style="margin-top:10px"><b>🔔 Buy when BUY NOW shows</b><small class="ag-muted" style="display:block">Open a coin, turn on Footprint and tap "🔔 Agent: buy when BUY NOW shows". ' +
      "The Agent (while running, any preset) buys it once with your size when the orderflow call says BUY NOW and the rug checks pass; then stop loss, take profit and the rug guard manage it. Watches last 2 h.</small>" +
      (rows || '<small class="ag-muted">No coins watched.</small>') + "</div>";
  }

  // The presets the owner picks from. The others stay in the engine: Lab "Copy to Agent" and old open positions use them
  var SHOWN_PRESETS = ["arena1", "orderflow", "gmgn", "copylab"];
  function presetChips(c) {
    return SHOWN_PRESETS.map(function (k) {
      return '<button type="button" data-agpreset="' + k + '" aria-pressed="' + (c.preset === k) + '" class="' + (c.preset === k ? "on" : "") + '">' + PRESET_NAMES[k] + "</button>";
    }).join("");
  }
  function presetHead(c) {
    return "<h3>Presets" + (SHOWN_PRESETS.indexOf(c.preset) < 0 ? ' <small class="ag-custom">Now using ' + esc(PRESET_NAMES[c.preset] || c.preset) + "</small>" : "") + '</h3><div class="ag-chipsel">' + presetChips(c) + '</div><small class="ag-muted">Tap one to see its filters first.</small>';
  }
  function simpleCard(c) {
    var bud = Number(c.budget_sol) || 0, bal = Number(data && data.balance_sol) || 0, base = bud || bal;
    var sz = Number(c.size) || 0, mo = Math.max(1, Number(c.max_open) || 1);
    var line = base ? num(base, 2) + " SOL " + (bud ? "budget" : "balance") + " × " + (sz / base * 100).toFixed(1) + "% = " + num(sz, 3) + " SOL per trade"
                    : num(sz, 3) + " SOL per trade";
    if (c.mirror_only) mo = Math.max(1, Math.floor((base || sz) / (sz || 1) + 1e-6));     // only the budget limits it
    return '<div class="ag-card ag-simple"><h3>Budget</h3>' +
      '<label class="ag-budget">Budget <input type="number" inputmode="decimal" min="0.1" step="0.1" data-agbudget="1" value="' + esc(String(bud || "")) +
      '" aria-label="Strategy budget in SOL"> SOL <small class="ag-muted">most the Agent puts into trades at once · kept when you switch presets</small></label>' +
      '<p class="ag-line">' + esc(line) + "</p>" +
      '<p class="ag-muted">Up to ' + num(sz * mo, 3) + " SOL in " + mo + " open trades · " + (c.mirror_only ? "sells when the Lab bot sells" : "take profit +" + esc(String(c.tp1)) + "% · stop loss -" + esc(String(c.sl)) + "%") +
      (c.day_loss_pct && !c.mirror_only ? " · daily loss limit " + esc(String(c.day_loss_pct)) + "%" : "") + "</p></div>";
  }

  // Tap a preset: every filter it uses, in plain words, before anything changes
  function presetFilters(p) {
    var usd0 = function (v) { return "$" + num(v, 0); }, off = function (v) { return v == null || Number(v) >= 100; }, R = [];
    var add = function (g, name, val, why) { R.push([g, name, val, why]); };
    var g = "Which coins it buys";
    if (p.mirror_only) {
      add(g, "Copies", copyNames(p) || "no bot yet", copyNames(p) ? "The Lab bots with Copy buys on" : "Turn Copy buys on for a bot in the Lab tab first");
      add(g, "Buys", "when the bot buys", "Skipped only if the price is missing, the buy is over 90 s old or the budget is used up");
      add("When it sells", "Sells", "when the bot sells", "Also if you were offline and the bot already sold");
      add("Ignored", "Filters and rug checks", "off", "A coin that rugs can lose the whole trade");
      add("Ignored", "Stop loss, take profit, rug guard", "off", "Only the bot decides");
      add("Ignored", "Chat votes and skills check", "off", "They can still talk, but do not trade");
      add("Ignored", "Daily loss limit and loss pause", "off", "It keeps copying after losses, until you press Stop");
      add("Money", "Each trade", p.size + " SOL", "Your budget stays the same");
      return R;
    }
    add(g, "Looks at", (p.alert_mode ? "alerts: " + (p.alert_sources || []).map(function (s) { return ALERT_SRC[s] || s; }).join(", ") : (p.sources || []).map(function (s) { return SRC_NAMES[s] || s; }).join(", ")) || "none", "Where the coins come from");
    if (p.min_age_s || p.max_age_min) add(g, "Age", (p.min_age_s ? "over " + (p.min_age_s >= 60 ? num(p.min_age_s / 60, 0) + " min" : p.min_age_s + " s") : "") + (p.min_age_s && p.max_age_min ? ", " : "") +
      (p.max_age_min ? "under " + (p.max_age_min >= 120 ? num(p.max_age_min / 60, 0) + " h" : p.max_age_min + " min") : ""), "Skips coins that are too new or too old");
    if (p.mc_min || p.mc_max) add(g, "Market cap", (p.mc_min ? "from " + usd0(p.mc_min) : "") + (p.mc_min && p.mc_max ? " " : "") + (p.mc_max ? "up to " + usd0(p.mc_max) : ""), "How big the coin is");
    var liq = Math.max(Number(p.liq_min) || 0, Number(p.liq_floor) || 0);
    if (liq || p.guide_on) add(g, "Liquidity", (p.guide_on ? "30 SOL and " : "") + usd0(liq) + " or more", "Enough money in the pool to sell again");
    if (p.min_vol_m5) add(g, "5 min volume", usd0(p.min_vol_m5) + " or more", "People are trading it now");
    if (p.min_txns_m5) add(g, "5 min trades", p.min_txns_m5 + " or more", "Real activity, not a few wallets");
    if (p.min_buy_ratio) add(g, "Buys", num(p.min_buy_ratio, 0) + "% or more of trades", "More people buying than selling");
    else if (p.require_more_buys) add(g, "Buys", "more buys than sells", "More people buying than selling");
    if (p.chg_m5_min > -100) add(g, "5 min price", "at least " + (p.chg_m5_min >= 0 ? "+" : "") + num(p.chg_m5_min, 0) + "%", "Skips coins falling faster than this");
    if (p.max_pump_m5) add(g, "Pump limit", "up " + num(p.max_pump_m5, 0) + "% in 5 min at most", "Does not chase a coin that already flew");
    if (p.of_gate) add(g, "Order flow", "buyers " + num(p.of_min_delta_pct, 0) + "%+ ahead with " + p.of_min_buy_imb + "+ strong buy levels" + (p.of_absorb ? ", or big selling that did not push the price down" : ""), "Reads the real swaps of the last minutes");
    if (p.min_score) add(g, "Score", p.min_score + " or more", "The desk's own rating out of 100");
    g = "Safety";
    if (p.guide_on) {
      add(g, "Mint and freeze", "must be off", "Nobody can print more coins or freeze yours");
      add(g, "Selling", "must be allowed, tax 5% or less", "Avoids honeypots you cannot sell");
      add(g, "Liquidity lock", "90% or more", "The pool cannot be pulled out");
      add(g, "Biggest wallet", "15% or less", "One wallet cannot crash the price");
    }
    if (p.min_holders) add(g, "Holders", p.min_holders + " or more", "Enough different owners");
    if (!off(p.max_top10)) add(g, "Top 10 wallets", num(p.max_top10, 0) + "% or less", "A few wallets do not own most of it");
    if (!off(p.max_dev)) add(g, "Creator", num(p.max_dev, 0) + "% or less", "The creator cannot dump a big share");
    if (!off(p.max_snipers)) add(g, "Snipers", num(p.max_snipers, 0) + "% or less", "Wallets that bought in the first seconds");
    if (!off(p.max_insiders)) add(g, "Insiders", num(p.max_insiders, 0) + "% or less", "Wallets linked to the creator");
    if (!off(p.max_bundlers)) add(g, "Bundlers", (p.guide_on ? "under " : "") + num(p.max_bundlers, 0) + "%" + (p.guide_on ? "" : " or less"), "Many wallets run by one person");
    if (p.require_socials) add(g, "Socials", "needed", "Must have an X, website or Telegram");
    add(g, "Rug filter", p.rug_filter === false ? "off" : "on", p.rug_filter === false ? "No rug check before buying" : "Checks the coin for rug signs before buying");
    if (p.guide_on) add("Buys first", "Smart wallets", "3 or more holding", "A bonus only, it never blocks a coin");
    g = "When it sells";
    add(g, "Take profit", tpSummary(p), "Sells when you are up this much");
    add(g, "Stop loss", "-" + p.sl + "%" + (p.bleed_pct ? ", or -" + p.bleed_pct + "% in the first " + p.bleed_min + " min" : ""), "Limits what one coin can lose");
    if (p.trail) add(g, "Trailing stop", p.trail + "% under its high", "After a take profit, protects the rest");
    if (p.max_hold_min) add(g, "Longest hold", p.max_hold_min + " min", "Then it sells");
    if (p.of_exit) add(g, "Order flow turns", "sells", "When sellers take over, or the price drops under its busiest level");
    if (p.copy_sell) add(g, "Smart wallet sells", "sells too", "When a wallet you track sells the coin");
    add("Money", "Each trade", p.size + " SOL, " + p.max_open + " open at most", "Your budget stays the same");
    return R;
  }
  function presetSheet(k) {
    var p = presetCfg(k), last = "";
    var rows = presetFilters(p).map(function (r) {
      var h = r[0] === last ? "" : "<h4>" + esc(r[0]) + "</h4>";
      last = r[0];
      return h + '<div class="psf-row"><span>' + esc(r[1]) + "<small>" + esc(r[3]) + "</small></span><b>" + esc(r[2]) + "</b></div>";
    }).join("");
    window.DD.openSheet('<h3 id="sheetTitle">' + PRESET_NAMES[k] + "</h3>" + (draft && draft.preset === k ? '<p class="muted">You are using this preset now. Choosing it again puts back its own values.</p>' : "") +
      '<div class="psf">' + rows + "</div>" + (copyNames(data.cfg) && !p.mirror_only ? '<p class="muted">Copy buys stays on.' + (p.guide_on ? "" : " While it is on, the Agent only copies and these buy filters are not used.") + "</p>" : "") +
      '<p class="muted">' + (ADVANCED ? "This fills in the settings page. Nothing changes until you press Save there." : "This replaces your own Agent settings. You can undo it right after.") + "</p>" +
      '<div class="psf-act"><button type="button" class="btn" data-pfx="1">Cancel</button><button type="button" class="btn solid" data-pfgo="' + k + '">Use this preset</button></div>');
  }
  // what the Agent would really run with: the preset, plus the owner's own choices that a preset never changes
  var KEEP_KEYS = ["budget_sol", "tp_ladder", "ladder_lock", "guard_all", "min_liq_mc_pct", "hold_strong", "hold_min_net", "hold_trail_pct", "hold_max_h", "hold_keep_pct", "chat_watch", "chat_manage", "skill_check"];
  function presetCfg(k) {
    var p = JSON.parse(JSON.stringify(data.presets[k]));
    p.preset = k;
    KEEP_KEYS.concat(COPY_KEYS).forEach(function (x) { if (data.cfg[x] !== undefined) p[x] = data.cfg[x]; });
    return p;
  }
  document.addEventListener("click", function (e) {
    var go = e.target.closest && e.target.closest("[data-pfgo],[data-pfx]");
    if (!go) return;
    window.DD.closeSheet();
    if (go.dataset.pfgo) applyPreset(go.dataset.pfgo);
  });
  function saveBar(reset) {
    return '<div class="ag-savebar' + (dirty() ? " dirty" : "") + '"><span role="status">Not saved yet</span><div class="ag-actions"><button type="button" data-ag="adv">Presets only</button>' + (reset ? '<button type="button" data-ag="reset">Reset</button>' : "") + '<button type="button" class="save" data-ag="save">Save</button></div></div>';
  }
  // 🪞 Copy Lab, Live tab: what the copied bots hold, what they might buy next, and the last copied trades
  var COPY_MSG = /Mirrored bot #|Copied |no longer holds it/;
  function copyNowCard() {
    var d = data.copylab;
    if (!d) return '<div class="ag-card"><h3>🪞 Copying</h3><div class="ag-empty">Can’t read the Lab bots right now</div></div>';
    if (!d.bots.length) return '<div class="ag-card"><h3>🪞 Copying</h3><div class="ag-empty">' + (!d.lab_on ? "The Lab is off, so there is nothing to copy." : "No Lab bot has Copy buys on. Turn it on in the Lab tab. The Agent vision picture comes back then too.") + "</div></div>";
    var rug = function (r) {
      return !r ? "rug check: no data" : '<span class="' + (r.level === "rug" ? "down" : r.level === "ok" && !r.partial ? "up" : "") + '">rug check: ' +
        (r.level === "rug" ? "RED" : r.level !== "ok" ? "caution" : r.partial ? "not fully checked" : "clean") + "</span>";
    };
    var row = function (x, sub, right) {
      return '<div class="ag-row" data-scanopen="' + esc(x.mint) + '"><img ' + (x.image ? 'src="' + esc(x.image) + '"' : 'class="ph"') + ' alt="" onerror="this.className=\'ph\';this.removeAttribute(\'src\')">' +
        '<div class="nm"><b>' + esc(x.symbol) + "</b><small>" + sub + "<br>" + rug(x.rug) + '</small></div><div class="rt">' + right + "</div></div>";
    };
    var one = d.bots.length === 1, off = {};
    d.bots.forEach(function (b) { off[b.name] = !b.can_buy; });
    var h = '<div class="ag-card"><h3>🪞 Copying</h3>' + d.bots.map(function (b) {
      return '<p class="ag-line">' + esc(b.name) + " · " + b.open + " of " + b.max + " coins</p>" +
        (b.can_buy ? "" : '<p class="ag-copyline">' + (b.why === "full" ? "Full. It can buy again only after it sells a coin." : b.why ? "It can’t buy: " + esc(b.why) + "." : "It is not buying now.") + "</p>");
    }).join("") + "</div>";
    h += '<div class="ag-card"><h3>Bot holds now <small>' + d.holds.length + "</small></h3>" + (d.holds.map(function (x) {
      return row(x, (one ? "" : esc(x.bots.join(", ")) + " · ") + (x.since ? age(x.since * 1000) : ""), '<span class="agb ' + (x.mine ? "pass" : "") + '">' + (x.mine ? "YOU TOO" : "BOT ONLY") + '</span><br><b class="' + cls(x.pnl_pct) + '">' + (x.pnl_pct == null ? "—" : (x.pnl_pct >= 0 ? "+" : "") + x.pnl_pct.toFixed(1) + "%") + "</b>");
    }).join("") || '<div class="ag-empty">No coins right now</div>') + "</div>";
    h += '<div class="ag-card"><h3>Might buy next <small>' + d.next_total + " of " + d.scanned + ' coins</small></h3><p class="ag-copyline">Coins that pass the bot’s rules or miss only one, closest first. Not a promise: your Agent buys only if the bot buys. The rug check is for you to read, it does not stop a copy.</p>' + (d.next.slice(0, 8).map(function (x) {
      return row(x, (x.ready ? "passes every rule" : esc(x.why)) + (one ? "" : " · " + esc(x.bot) + (x.n > 1 ? " and " + (x.n - 1) + " more" : "")) +
        (x.ready || off[x.bot] || !x.move ? "" : '<br><span class="ag-move ' + x.move + '">' + (x.move === "closer" ? "↗ getting closer" : "↘ moving away") + "</span>"), '<span class="agb ' + (x.ready && !off[x.bot] ? "pass" : "") + '">' + (off[x.bot] ? "BOT CAN’T BUY" : x.ready ? "READY" : x.gap <= 0.1 ? "VERY CLOSE" : "1 RULE LEFT") + "</span><br><small>" + usd(x.mc) + "</small>");
    }).join("") || '<div class="ag-empty">' + (d.scanned ? "No coin is close to the bot’s rules right now" : "Waiting for the Lab’s first look") + "</div>") + "</div>";
    var last = (data.log || []).filter(function (l) { return ["skip", "start", "scan", "error"].indexOf(l.kind) < 0 && COPY_MSG.test(l.msg); }).slice(0, 5);
    return h + '<div class="ag-card"><h3>Last copied trades</h3>' + (last.map(function (l) { return '<p class="ag-copyline">' + t(l.ts) + " · " + esc(l.msg) + "</p>"; }).join("") || '<div class="ag-empty">None yet. It copies the bot’s next buy.</div>') + "</div>";
  }
  function copyLabCard(c) {
    var n = copyNames(c);
    return '<div class="ag-card"><h3>🪞 Copying</h3><p class="ag-line">' + (n ? esc(n) : "No Lab bot yet") + '</p><p class="ag-muted">' +
      (n ? "Change the bots with their Copy buys buttons in the Lab tab." : "Open the Lab tab and tap Copy buys on the bot you want.") +
      " There is no stop loss or rug check of your own here: a coin that rugs can lose the whole trade.</p></div>";
  }
  function presetOnly(c) {
    if (c.mirror_only) return '<div class="ag-card">' + presetHead(c) + '<p class="ag-muted" style="margin:10px 0 0">' + esc(PRESET_INFO.copylab) + "</p></div>" + copyLabCard(c) + shadowCard(c) +
      '<div class="ag-actions"><button type="button" data-ag="adv">Edit trade size</button></div>';
    var P = (data && data.presets) || {};
    var p = P[c.preset] || {};
    var rows = [
      ["Scans", (c.sources || []).map(function (s) { return SRC_NAMES[s] || s; }).join(", ") || "none"],
      ["Alerts", c.alert_mode ? "buy on " + (c.alert_sources || []).map(function (s) { return ALERT_SRC[s] || s; }).join(", ") + " alerts, score " + c.alert_min_score + "+, within " + c.alert_window_s + "s" : "off"],
      ["Size", c.size + " SOL, max " + c.max_open + " open"],
      ["Take profit", tpSummary(c) + (c.take_profit_usd ? ", or $" + c.take_profit_usd + " gain" : "")],
      ["Slippage", "buy " + c.slippage + "%, sell " + c.exit_slippage + "%"],
      ["Stop loss", "-" + c.sl + "%" + (c.bleed_pct ? ", -" + c.bleed_pct + "% in the first " + c.bleed_min + "m" : "") + ", trail " + c.trail + "%, " + (c.max_hold_min ? "max hold " + c.max_hold_min + "m" : "no max hold")],
      ["Entry", c.guide_on ? "4 filter steps in order, then the desk checks" : "watch " + c.confirm_s + "s, more buys than sells, score " + c.min_score + "+"],
      ["Re-entry", c.reentry ? "on after a win (" + c.reentry_cooldown_s + "s)" : "off"]
    ].map(function (r) { return "<div><span>" + r[0] + "</span><b>" + esc(r[1]) + "</b></div>"; }).join("");
    return '<div class="ag-card">' + presetHead(c) +
      '<p class="ag-muted" style="margin:10px 0 0">' + esc(PRESET_INFO[c.preset] || "") + "</p>" +
      '<h3 style="margin-top:12px">Scan source</h3><div class="ag-chipsel">' + SCAN_SRC.map(function (k) {
        return '<button type="button" data-agsrc="' + k + '" class="' + ((c.sources || []).indexOf(k) >= 0 ? "on" : "") + '">' + SRC_NAMES[k] + "</button>";
      }).join("") + '</div><small class="ag-muted">Tap to add or remove. Choosing a preset again resets these.</small></div>' + alertCard(c) + copyCard(c) + shadowCard(c) +
      positionCard(c) + winCard(c) +
      '<div class="ag-card"><div class="ag-sum" style="grid-template-columns:1fr">' + rows + "</div></div>" +
      '<div class="ag-actions"><button type="button" data-ag="adv">Edit settings (stop loss, take profit, slippage...)</button></div>';
  }
  function renderStrategy() {
    var c = draft;
    var prompt = '<div class="ag-card"><h3>Coin scanner</h3><textarea class="ag-prompt" data-p="prompt" rows="2" maxlength="200" ' +
      'placeholder="e.g. dog, pepe, socials, whale buys, volume breakout">' + esc(c.prompt || "") + '</textarea>' +
      '<div data-scanbox="1">' + scanHtml() + '</div>' +
      '<small class="ag-muted">Paste a token CA here to scan that coin now. Or type what to scan for. Source words (trending, new, final, migrated, smart; whale or volume = Momentum) pick the scan sources, "socials" turns on Require socials, other words (like dog or pepe) match coin names. Applies when you press Save at the bottom.</small></div>';
    var presets = '<div class="ag-card">' + presetHead(c) + '<h3 style="margin-top:10px">Scan source</h3><div class="ag-chipsel">' + SCAN_SRC.map(function (k) {
      return '<button type="button" data-agsrc="' + k + '" class="' + (c.sources.indexOf(k) >= 0 ? "on" : "") + '">' + SRC_NAMES[k] + "</button>";
    }).join("") + "</div></div>" + alertCard(c);
    var entries = '<div class="ag-card"><h3>Entries &amp; exits</h3><div class="ag-fields">' +
      field("size", "Size (SOL)", "per entry") + field("max_open", "Max positions", "open at once", "1") +
      field("tp1", "TP1 %", "first take profit") + tp1SellField(c) +
      tp2Field(c) + field("sl", "Stop loss %", "from entry") +
      field("take_profit_usd", "Take profit ($)", "sell all at this USD gain, 0 = off") + field("trail", "Trailing %", "off peak, after TP1") + field("max_hold_min", "Max hold (min)", "then exit", "1") +
      field("min_score", "Min score", "0–100", "1") + field("cooldown_s", "Cooldown (s)", "between entries", "1") +
      field("watch_max", "Watchlist size", "best matches to wait on, 0 = off", "1") + field("slippage", "Buy slippage %", "max price impact on entry") + field("exit_slippage", "Sell slippage %", "max price impact on exit") +
      field("reentry_cooldown_s", "Re-entry cooldown (s)", "after a winning close", "1") +
      field("confirm_s", "Watch before buy (s)", "must hold filters this long, 0 = off", "1") + field("max_run_pct", "Max run while watched %", "spiked = restart") + field("max_drop_pct", "Max drop from high %", "dumping = restart") +
      '</div><label class="ag-toggle" style="margin-top:10px"><span>Ask before each entry</span><input type="checkbox" data-b="ask_before"' + (c.ask_before ? " checked" : "") + "></label>" +
      '<label class="ag-toggle" style="margin-top:8px"><span>Re-entry</span><input type="checkbox" data-b="reentry"' + (c.reentry ? " checked" : "") + "></label></div>";
    var mf = '<details class="ag-card"><summary>Market filters</summary><div class="ag-fields">' +
      field("mc_min", "Min MC ($)", "0 = off") + field("mc_max", "Max MC ($)", "0 = off") +
      field("liq_min", "Min liquidity ($)", "0 = off") + field("min_holders", "Min holders", "0 = off", "1") +
      field("min_vol_m5", "Min 5m volume ($)", "0 = off") + field("min_buy_ratio", "Min buy ratio 5m (%)", "buys/(buys+sells)") +
      field("chg_h1_min", "Min 1h change %", "-100 = off") + field("chg_m5_min", "Min 5m change %") + field("chg_m5_max", "Max 5m change %") +
      field("min_age_s", "Min age (sec)", "0 = off", "1") + field("max_age_min", "Max age (min)", "0 = off", "1") + "</div></details>";
    var sf = '<details class="ag-card"><summary>Safety</summary><div class="ag-fields">' +
      field("max_top10", "Max top 10 %", "unknown = not checked") + field("max_dev", "Max dev %", "unknown = not checked") +
      field("max_snipers", "Max snipers %", "unknown = not checked") + field("max_insiders", "Max insiders %", "unknown = not checked") +
      field("max_bundlers", "Max bundlers %", "unknown = not checked") + field("min_txns_m5", "Min 5m transactions", "buys + sells, 0 = off", "1") +
      '</div><label class="ag-toggle" style="margin-top:10px"><span>Need more buys than sells (5m)</span><input type="checkbox" data-b="require_more_buys"' + (c.require_more_buys ? " checked" : "") + '></label><label class="ag-toggle" style="margin-top:8px"><span>Require socials</span><input type="checkbox" data-b="require_socials"' + (c.require_socials ? " checked" : "") + '></label>' +
      '<label class="ag-toggle" style="margin-top:8px"><span>Smart wallets only</span><input type="checkbox" data-b="smart_only"' + (c.smart_only ? " checked" : "") + "></label>" +
      '<label class="ag-toggle" style="margin-top:8px"><span>Rug filter</span><input type="checkbox" data-b="rug_filter"' + (c.rug_filter !== false ? " checked" : "") + "></label>" +
      '<label class="ag-toggle" style="margin-top:8px"><span>AI gate (Gemini)' + aiHint() + "</span><input type=\"checkbox\" data-b=\"ai_gate\"" + (c.ai_gate ? " checked" : "") + "></label>" +
      (aiStatus() ? '<p class="ag-ai">' + aiStatus() + "</p>" : "") + "</details>";
    var mg = '<details class="ag-card"><summary>Momentum gate (EMA + RSI)</summary><label class="ag-toggle" style="margin-top:4px"><span>Use momentum gate</span><input type="checkbox" data-b="ind_gate"' + (c.ind_gate ? " checked" : "") + '></label>' +
      '<label style="display:block;margin:8px 0">Mode<select data-m="ind_mode" style="width:100%;margin-top:4px"><option value="trend"' + (c.ind_mode !== "dip" ? " selected" : "") + '>Trend: fast EMA above slow EMA, RSI not overheated</option><option value="dip"' + (c.ind_mode === "dip" ? " selected" : "") + '>Dip recovery: buy a confirmed bounce after a dip</option><option value="pullback"' + (c.ind_mode === "pullback" ? " selected" : "") + '>Pullback: small pullback in an uptrend, then a bounce</option></select></label>' +
      '<p class="ag-muted" style="margin:8px 0">Dip and pullback tokens stay on the Watching list with their status. When the bounce is confirmed they turn Ready and the agent enters. Needs a little price history per token, so it waits before buying.</p><div class="ag-fields">' +
      field("dip_drop_pct", "Dip: min drop %", "from the recent high") + field("dip_bounce_pct", "Dip: min bounce %", "off the low") +
      field("dip_bounce_s", "Dip: bounce held (s)", "low must be this old", "1") + field("dip_window_min", "Dip: look-back (min)", "window for the high", "1") +
      field("pb_min_pct", "Pullback: min %", "from the high") + field("pb_max_pct", "Pullback: max %", "deeper = dip mode") +
      field("pb_bounce_pct", "Pullback: min bounce %", "off the low") + field("pb_hold_s", "Pullback: bounce held (s)", "low must be this old", "1") +
      field("ind_candle_s", "Candle size (s)", "5-300", "1") + field("ind_ema_fast", "Fast EMA", "candles", "1") + field("ind_ema_slow", "Slow EMA", "candles", "1") +
      field("ind_rsi_len", "RSI length", "candles", "1") + field("ind_rsi_max", "RSI max", "skip above this, 80 = default", "1") + "</div></details>";
    var rl = '<details class="ag-card"><summary>Risk limits</summary><div class="ag-fields">' +
      field("budget_sol", "Strategy budget (SOL)", "max deployed") + field("day_loss_pct", "Daily loss limit (%)", "of budget, then Stop") + field("pause_losses", "Pause after N losses", "in a row (net); Resume button", "1") + field("pause_resume_min", "Auto-resume after (min)", "0 = only Resume", "1") +
      field("be_arm_pct", "Breakeven stop after net %", "stop moves to breakeven, 0 = only after a TP") + "</div></details>";
    if (!ADVANCED) return simpleCard(c) + presetOnly(c);
    if (c.mirror_only) return simpleCard(c) + '<div class="ag-card">' + presetHead(c) + "</div>" + copyLabCard(c) + '<div class="ag-card"><h3>Money</h3><div class="ag-fields">' +
      field("size", "Size (SOL)", "per copied buy") + field("budget_sol", "Strategy budget (SOL)", "max deployed") + "</div></div>" + saveBar();
    return simpleCard(c) + prompt + presets + summary(c) + entries + copyCard(c) + positionCard(c) + winCard(c) + mf + sf + mg + rl +
      '<p class="ag-muted" style="margin:6px 64px 6px 2px">Everything here applies when you press Save. Preset-only view and the Trade on alerts card save instantly.</p>' + saveBar(true);
  }

  function saveDraft() {
    return api("/api/agent/settings", { method: "POST", body: JSON.stringify(draft) }).then(function (r) {
      draft = r.cfg; toast("Agent settings saved."); return load(true);
    }).catch(function (e) { toast(e.message, "bad"); });
  }

  document.addEventListener("click", function (e) {
    if (!root || !root.contains(e.target)) return;
    var af = e.target.closest("[data-hitview],[data-feedsrc],[data-feedsort],[data-feeddrop],[data-feedrun]");
    if (af) {
      var q = af.dataset;
      if (q.hitview) hitView = q.hitview;
      if (q.feedsrc) { feedSrc = q.feedsrc; feedD = null; }
      if (q.feedsort) { feedSort = q.feedsort; feedD = null; }
      if (q.feedrun != null) { feedRun = Number(q.feedrun); feedD = null; }
      if (q.feeddrop != null) { feedDrop = Number(q.feeddrop); feedD = null; }
      render(false); return;
    }
    var hf = e.target.closest("[data-hitwin],[data-hitsrc],[data-hitmin],[data-hitsort],[data-hitdetail]");
    if (hf) {
      var d = hf.dataset;
      if (d.hitwin) hitWin = d.hitwin;
      if (d.hitsrc) hitSrc = d.hitsrc;
      if (d.hitmin != null) hitMin = Number(d.hitmin);
      if (d.hitsort) hitSort = d.hitsort;
      if (d.hitdetail) hitOpen[d.hitdetail] = !hitOpen[d.hitdetail];
      render(false); return;
    }
    var gb = e.target.closest("[data-grok]");
    if (gb) {
      if (gb.dataset.grok === "tune") {
        gb.disabled = true; gb.textContent = "Reviewing…";
        api("/api/grok/tune", { method: "POST" }).then(function (r) { grok = r.status; toast(r.reply || "Grok review done."); loadGrok(); })
          .catch(function (er) { toast(er.message, "bad"); loadGrok(); });
        return;
      }
      api("/api/grok", { method: "POST", body: JSON.stringify({ state: gb.dataset.grok }) }).then(function (g) {
        grok = g; loadGrok();
        toast(g.state === "running" ? (g.name || "Grok Core") + " running." : (g.name || "Grok Core") + " " + g.state + ". The paper desk keeps running normally.");
      }).catch(function (er) { toast(er.message, "bad"); });
      return;
    }
    var sw = e.target.closest("[data-scanwatch]");
    if (sw && root && root.contains(sw)) {
      var on = sw.dataset.on === "1"; sw.disabled = true;
      api("/api/agent/scan/" + encodeURIComponent(sw.dataset.scanwatch) + "/watch", { method: "POST", body: JSON.stringify({ on: on }) }).then(function () {
        if (scanRes && !scanRes.error) scanRes.watching = on;
        toast(on ? "Watching " + ((scanRes && scanRes.token && scanRes.token.symbol) || "coin") + " for 2 h." : "Stopped watching.");
        paintScan(); load(true);
      }).catch(function (er) { toast(er.message, "bad"); sw.disabled = false; });
      return;
    }
    var so = e.target.closest("[data-scanopen]");
    if (so && root && root.contains(so)) { location.hash = "#trade/" + so.dataset.scanopen; return; }
    var bnb = e.target.closest && e.target.closest("[data-agbn]");
    if (bnb && root && root.contains(bnb)) {
      api("/api/agent/buynow/" + bnb.dataset.agbn, { method: "POST", body: JSON.stringify({ on: false }) })
        .then(function () { return load(true); }).catch(function (er) { toast(er.message, "bad"); });
      return;
    }
    if (e.target.closest("[data-aglab]")) { DD().go("lab"); return; }
    var b = e.target.closest("[data-ag],[data-agtab],[data-agpreset],[data-agsrc],[data-cand],[data-aalsrc]");
    if (!b) return;
    if (b.dataset.aalsrc) {
      var as = (draft.alert_sources || []).slice(), ai = as.indexOf(b.dataset.aalsrc);
      if (ai >= 0) as.splice(ai, 1); else as.push(b.dataset.aalsrc);
      draft.alert_sources = as; render(); saveAlert({ alert_sources: as }); return;
    }
    if (b.dataset.agtab) { tab = b.dataset.agtab; render(); return; }
    if (b.dataset.cand && e.target.closest("[data-open]")) return;      // picture or name: app.js opens the coin in Trade
    if (b.dataset.cand) { open[b.dataset.cand] = !open[b.dataset.cand]; render(); return; }
    if (b.dataset.agpreset) { if (data && data.presets && data.presets[b.dataset.agpreset]) presetSheet(b.dataset.agpreset); return; }
    if (b.dataset.agsrc) {
      var k = b.dataset.agsrc, i = draft.sources.indexOf(k);
      if (i >= 0) { if (draft.sources.length > 1 || draft.alert_mode) draft.sources.splice(i, 1); else { toast("Keep at least one source.", "bad"); return; } }
      else draft.sources.push(k);
      if (!ADVANCED) {
        render();
        api("/api/agent/settings", { method: "POST", body: JSON.stringify({ sources: draft.sources }) }).then(function (r) {
          draft = r.cfg; return load(true);
        }).catch(function (er) { toast(er.message, "bad"); });
        return;
      }
      render(); return;
    }
    var a = b.dataset.ag;
    if (a === "showall") { showAllCands = !showAllCands; render(); return; }
    if (a === "pm") {
      var pk = b.dataset.k, pv = b.dataset.on !== "1", pp = {};
      pp[pk] = pv; draft[pk] = pv;
      api("/api/agent/settings", { method: "POST", body: JSON.stringify(pp) }).then(function (r) { draft = r.cfg; load(true); })
        .catch(function (er) { toast(er.message, "bad"); });
      return;
    }
    if (a === "pmv") {
      var qv = {}; qv[b.dataset.k] = b.dataset.v; draft[b.dataset.k] = b.dataset.v;
      api("/api/agent/settings", { method: "POST", body: JSON.stringify(qv) }).then(function (r) { draft = r.cfg; load(true); })
        .catch(function (er) { toast(er.message, "bad"); });
      return;
    }
    if (a === "adv") { setAdvanced(!ADVANCED); draft = JSON.parse(JSON.stringify(data.cfg)); render(); return; }
    if (a === "toggle") {
      var go = function () {
        return api("/api/agent/" + (data.running ? "stop" : "start"), { method: "POST" }).then(function (d) {
          data = d; render(); toast(d.running ? "Paper agent running on the server." : "Paper agent stopped." + (d.positions.length ? " Open trades still sell by your stop loss and take profit." : ""));
        }).catch(function (er) { toast(er.message, "bad"); });
      };
      // starting with unsaved strategy edits saves them first
      if (!data.running && JSON.stringify(draft) !== JSON.stringify(data.cfg)) saveDraft().then(go); else go();
    } else if (a === "resume") {
      api("/api/agent/resume", { method: "POST" }).then(function (d) { data = d; render(); toast("Entries resumed."); })
        .catch(function (er) { toast(er.message, "bad"); });
    } else if (a === "refill") {
      var rb = document.getElementById("refillBtn");   // the header "Get SOL" pill: adds +1 paper SOL and refreshes the balance
      if (rb) rb.click();
      setTimeout(function () { load(true); }, 900);
    } else if (a === "save") saveDraft();
    else if (a === "reset") swap("Reset to the " + (PRESET_NAMES[data.cfg.preset] || data.cfg.preset) + " defaults", true, function () {
      return api("/api/agent/reset", { method: "POST" }).then(function (r) { draft = r.cfg; return "Reset to preset defaults."; });
    }).catch(function (er) { toast(er.message, "bad"); });
  });
  function markDirty() { var sb = root.querySelector(".ag-savebar"); if (sb) sb.classList.toggle("dirty", dirty()); }
  function applyPreset(k) {
    if (!ADVANCED) {
      swap("Switch to " + PRESET_NAMES[k], null, function () {     // null: the preset sheet already asked
        return api("/api/agent/settings", { method: "POST", body: JSON.stringify({ preset: k }) }).then(function (r) {
          draft = r.cfg; return PRESET_NAMES[r.cfg.preset] + " preset applied." + (r.cfg.mirror_only ? (copyNames(r.cfg) ? " Copying " + copyNames(r.cfg) + "." : " Now turn Copy buys on for a bot in the Lab tab.") : copyNames(r.cfg) ? " Copy buys stays on." : "");
        });
      }).catch(function (er) { toast(er.message, "bad"); });
      return;
    }
    draft = presetCfg(k);         // replaces every setting except KEEP_KEYS and Copy buys, the same as the server does
    render();
    toast(PRESET_NAMES[k] + " loaded. Press Save to use it.");
  }
  document.addEventListener("change", function (e) {
    if (root && root.contains(e.target) && e.target.dataset && e.target.dataset.agbudget) {
      var bv = parseFloat(e.target.value);
      if (isNaN(bv) || bv < 0.1) { toast("Budget must be at least 0.1 SOL.", "bad"); return; }
      if (draft) draft.budget_sol = bv;     // advanced view: a later Save keeps it too
      api("/api/agent/settings", { method: "POST", body: JSON.stringify({ budget_sol: bv }) }).then(function (r) {
        if (r && r.cfg) draft = ADVANCED ? Object.assign(draft || {}, { budget_sol: r.cfg.budget_sol }) : r.cfg;
        toast("Budget set to " + bv + " SOL."); return load(true);
      }).catch(function (er) { toast(er.message, "bad"); });
      return;
    }
    if (root && root.contains(e.target) && e.target.dataset && e.target.dataset.grokt) {
      var gp = {}; gp[e.target.dataset.grokt] = e.target.checked;
      api("/api/grok", { method: "POST", body: JSON.stringify(gp) }).then(function (g) { grok = g; loadGrok(); })
        .catch(function (er) { toast(er.message, "bad"); loadGrok(); });
      return;
    }
    if (!root || !root.contains(e.target) || !draft) return;
    var el = e.target;
    if (el.dataset.aal) { draft[el.dataset.aal] = el.checked; var p = {}; p[el.dataset.aal] = el.checked; saveAlert(p); }
    else if (el.dataset.aaln) { var v = parseFloat(el.value); if (isNaN(v)) return; var q = {}; q[el.dataset.aaln] = v; saveAlert(q); }
    else if (el.dataset.aalt) { var tq = {}; tq[el.dataset.aalt] = el.value; saveAlert(tq); }
  });
  document.addEventListener("input", function (e) {
    if (!root || !root.contains(e.target) || !draft) return;
    var el = e.target;
    if (el.dataset.agscan) { scanQ = el.value.trim(); scanCoin(scanQ); return; }   // kept across the 4 s Live redraws
    if (el.dataset.p === "prompt" && MINT_RX.test(el.value.trim())) { scanCoin(el.value); return; }   // a CA = scan it, not a keyword   // a CA = scan it, not a keyword
    if (el.dataset.p) { draft[el.dataset.p] = el.value; markDirty(); return; }
    if (el.dataset.m) { draft[el.dataset.m] = el.value; markDirty(); return; }
    if (el.dataset.f) { var v = parseFloat(el.value); if (!isNaN(v)) draft[el.dataset.f] = v; }
    else if (el.dataset.b) draft[el.dataset.b] = el.checked;
    else return;
    markDirty();
    var sumEl = root.querySelector(".ag-sum");
    if (sumEl) sumEl.parentNode.outerHTML = summary(draft);
    if (el.dataset.f === "tp1_sell") {   // grey out / restore the TP2 field live
      var t2 = root.querySelector('[data-f="tp2"]'), lab = t2 && t2.closest("label");
      if (lab) { var off = v >= 100 && !draft.tp_again; lab.style.opacity = off ? ".45" : ""; t2.disabled = off; var em = lab.querySelector("em"); if (em) em.textContent = off ? "unused: TP1 sells 100%" : "sell the rest"; }
    }
  });

  window.DDAgent = { load: load, swap: swap };
  timer = setInterval(function () { if (visible() && tab !== "strategy" && tab !== "traders") load(); }, 4000);
  document.addEventListener("DOMContentLoaded", function () {
    var m = /[?&]agtab=(\w+)/.exec(location.search); if (m) tab = m[1];
    if (visible() || /agent/.test(location.hash)) load();
    if (/[?&]probe=1/.test(location.search)) setTimeout(function () {
      document.body.setAttribute("data-sw", document.documentElement.scrollWidth + "/" + window.innerWidth);
    }, 1500);
  });
})();
