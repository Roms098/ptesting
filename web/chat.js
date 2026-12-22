/* DualDesk — Agent chat. Messages come from the server (feed + paper agent + answers). */
(function () {
  "use strict";
  var stick = true, P = {}, logEl, msgs = [], seenKey = "ddp_chat_seen";
  function DD() { return window.DD || {}; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function hhmm(ts) { var d = new Date(ts * 1000), p = function (n) { return n < 10 ? "0" + n : n; }; return p(d.getHours()) + ":" + p(d.getMinutes()); }
  function onChat() { var v = $("view-chat"); return v && v.classList.contains("on"); }
  function unread() {
    if (onChat()) return 0;
    var since = Number(localStorage.getItem(seenKey) || 0);
    return msgs.filter(function (m) { return m.who !== "you" && m.ts * 1000 > since; }).length;
  }
  function markSeen() { localStorage.setItem(seenKey, String(Date.now())); if (DD().state) { /* badge via app */ } renderBadge(); }
  function renderBadge() {
    if (typeof window.renderChatBadge === "function") return window.renderChatBadge();
    var n = unread();
    ["badge", "badgeDesk"].forEach(function (id) {
      var b = $(id); if (!b) return; b.hidden = n <= 0; b.textContent = n > 9 ? "9+" : String(n);
    });
  }
  var ICON = {
    chart: '<path fill="none" stroke="currentColor" stroke-width="1.8" d="M5 16V9m4.5 7V6m4.5 10v-5m4.5 5V4"/>',
    shield: '<path fill="none" stroke="currentColor" stroke-width="1.8" d="M12 3 5 6.5v5c0 4.2 2.8 7.2 7 8.5 4.2-1.3 7-4.3 7-8.5v-5z"/>',
    bolt: '<path fill="currentColor" d="M13 2 4 13h7l-1 9 9-11h-7z"/>',
    search: '<circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    grok: '<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M16.4 5.6A7.6 7.6 0 0 0 5.4 16.2"/><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M18.7 8.9a7.6 7.6 0 0 1-9.6 10"/><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M19.6 4.4 4.4 19.6"/>',
    globe: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 12h16M12 4c2.8 3 2.8 13 0 16M12 4C9.2 7 9.2 17 12 20" fill="none" stroke="currentColor" stroke-width="1.8"/>'
  };
  function ICONS(p) {
    return ICON[p.icon] || ICON[{ teal: "chart", purple: "shield", gold: "bolt" }[p.tint]] || '<circle cx="12" cy="12" r="4" fill="currentColor"/>';
  }
  function bubbleText(m) {
    var t = esc(m.text);
    if (m.mint && m.symbol) {
      var re = new RegExp("\\$" + m.symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "gi");
      t = t.replace(re, '<a class="chat-tok" href="#trade/' + encodeURIComponent(m.mint) + '">$' + esc(m.symbol) + "</a>");
    }
    return t;
  }
  var LABEL = { min_vol: "Min volume $", min_mc: "Min MC $", max_mc: "Max MC $", min_fees: "Min fees SOL (est.)",
    mc_min: "Min MC $", mc_max: "Max MC $", liq_min: "Min liquidity $", min_holders: "Min holders", min_vol_m5: "Min 5m volume $",
    min_buy_ratio: "Min buy ratio %", chg_m5_min: "Min 5m change %", chg_m5_max: "Max 5m change %", max_top10: "Max top-10 %",
    min_age_s: "Min age (s)", max_age_min: "Max age (min)" };
  var COLN = { "new": "New Pairs", stretch: "Final Stretch", migrated: "Migrated" };
  function suggHtml(m) {
    var list = (m.data && m.data.suggestions) || [];
    return list.map(function (s, i) {
      var vals = Object.keys(s.filters).map(function (k) {
        return esc(LABEL[k] || k) + " " + Number(s.filters[k]).toLocaleString();
      }).join(" · ");
      var head = s.target === "pulse" ? "Pulse · " + (COLN[s.column] || s.column) : "Agent filters";
      return '<div class="chat-sugg"><b>' + esc(head) + '</b><div class="sg-vals">' + vals + "</div>" +
        (s.why ? '<div class="sg-why">' + esc(s.why) + "</div>" : "") +
        '<button type="button" data-apply="' + m.id + ":" + i + '">Apply</button></div>';
    }).join("");
  }
  function applySugg(btn) {
    var parts = btn.dataset.apply.split(":"), id = Number(parts[0]), i = Number(parts[1]);
    var m = msgs.filter(function (x) { return x.id === id; })[0];
    var s = m && m.data && m.data.suggestions && m.data.suggestions[i]; if (!s) return;
    var done = function () { btn.textContent = "Applied ✓"; btn.disabled = true; if (DD().toast) DD().toast("Filters applied"); };
    if (s.target === "pulse") {
      var cf = {}; cf[s.column] = s.filters;
      Promise.resolve(DD().patchSettings({ col_filters: cf })).then(function () { if (DD().renderPulse) DD().renderPulse(); done(); });
    } else {
      DD().api("/api/agent/settings", { method: "POST", body: JSON.stringify(s.filters) }).then(done)
        .catch(function (err) { if (DD().toast) DD().toast(err.message, "bad"); });
    }
  }
  var TALLY = /\b(BUY MORE|BUY|SKIP|HOLD|EXIT)(?: \([^)]*\))?\.$/;     // Ori's closing vote line (app/deskroom.py)
  var GROUP_S = 300, pending = "", lastHtml = "";
  // Quick questions: data-chatq sends as is, data-chatfill puts the start in the box so the coin can be typed
  var QUICK = [["My balance", "what is my balance?"], ["My positions", "my open positions"], ["Agent status", "is the agent running?"]];
  var FILL = [["Buy or skip…", "should I buy $"], ["Orderflow…", "flow $"], ["Real or copy…", "real $"], ["Chart…", "chart $"]];
  function quickHtml() {
    return FILL.map(function (q) { return '<button type="button" data-chatfill="' + esc(q[1]) + '">' + esc(q[0]) + "</button>"; }).join("") +
      QUICK.map(function (q) { return '<button type="button" data-chatq="' + esc(q[1]) + '">' + esc(q[0]) + "</button>"; }).join("");
  }
  function rowHtml(m, prev) {
    var p = P[m.who] || { name: m.who, role: "", tint: "teal" };
    var same = prev && prev.who === m.who && m.ts - prev.ts < GROUP_S;
    if (m.who === "you") {
      return '<div class="chat-row you' + (same ? " same" : "") + '"><div class="chat-body"><div class="chat-bub">' + bubbleText(m) + "</div>" +
        '<time>' + hhmm(m.ts) + "</time></div></div>";
    }
    var v = m.who === "ori" && TALLY.exec(m.text || "");
    return '<div class="chat-row' + (same ? " same" : "") + '">' +
      '<span class="chat-av ' + esc(p.tint) + '" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18">' + ICONS(p) + "</svg></span>" +
      '<div class="chat-body"><div class="chat-meta"><b>' + esc(p.name) + "</b>" +
      (p.role ? '<span class="chat-role ' + esc(p.tint) + '">' + esc(p.role) + "</span>" : "") +
      "<time>" + hhmm(m.ts) + "</time></div>" +
      '<div class="chat-bub' + (v ? " verdict " + v[1].toLowerCase() : "") + '">' + (v ? '<b class="chat-v">' + v[1] + "</b>" : "") + "<span>" + bubbleText(m) + "</span></div>" +
      suggHtml(m) + "</div></div>";
  }
  function atEnd() { return logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 80; }
  function toEnd() { logEl.scrollTop = logEl.scrollHeight; showNew(false); }
  function showNew(on) { var b = $("chatNew"); if (b) b.hidden = !on; }
  function render(scroll) {
    logEl = $("chatLog"); if (!logEl) return;
    var html = msgs.map(function (m, i) { return rowHtml(m, msgs[i - 1]); }).join("");
    if (pending) html += rowHtml({ who: "you", text: pending, ts: Date.now() / 1000 }) +
      '<div class="chat-wait" role="status"><i></i><i></i><i></i><span class="sr">Waiting for an answer</span></div>';
    if (!html) html = '<div class="chat-empty"><b>Ask your desk</b><p>Your bots post here when coins move or the paper agent trades. Tap a question below, or type your own.</p></div>';
    if (html !== lastHtml) {
      var near = !lastHtml || (onChat() ? atEnd() : stick);     // a hidden log has no size to measure
      lastHtml = html;
      logEl.innerHTML = html;
      if (scroll || near) toEnd(); else showNew(true);     // reading older messages: stay put, offer a button
    } else if (scroll) toEnd();
    renderBadge();
  }
  function load() {
    if (!DD().api) return Promise.resolve();
    return DD().api("/api/chat").then(function (d) {
      P = d.personas || P; msgs = d.messages || [];
      var box = $("chatBanter");
      if (box && d.banter != null) box.checked = !!d.banter;
      render(false);
      if (onChat()) markSeen();
    }).catch(function () { renderBadge(); });
  }
  function send(e, gem) {
    if (e) e.preventDefault();
    var inp = $("chatText"); if (!inp) return;
    var text = inp.value.trim(); if (!text) return;
    if (pending) return;                                   // one question at a time
    inp.value = "";
    pending = text; render(true);
    DD().api("/api/chat", { method: "POST", body: JSON.stringify({ text: text, gemini: !!gem }) }).then(function (d) {
      pending = ""; msgs = d.messages || msgs; render(true); markSeen();
    }).catch(function (err) {
      pending = ""; render(true);
      if (!inp.value) inp.value = text;                    // keep the question so it can be sent again
      if (DD().toast) DD().toast(err.message, "bad");
    });
  }
  function boot() {
    logEl = $("chatLog");
    var f = $("chatForm"); if (f) f.addEventListener("submit", function (e) { send(e, false); });
    var g = $("chatGem"); if (g) g.addEventListener("click", function (e) { send(e, true); });
    if (logEl) logEl.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-apply]"); if (b && !b.disabled) applySugg(b);
    });
    // Grok command chips removed (owner asked, 2026-12-22); typed "grok ..." commands still work.
    var qk = $("chatQuick"), inp = $("chatText");
    if (qk) {
      qk.innerHTML = quickHtml();
      qk.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("button"); if (!b || !inp) return;
        if (b.dataset.chatq) { inp.value = b.dataset.chatq; send(null, false); return; }
        inp.value = b.dataset.chatfill; inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
      });
    }
    var nb = $("chatNew"); if (nb) nb.addEventListener("click", toEnd);
    if (logEl) logEl.addEventListener("scroll", function () {
      if (!onChat()) return;
      stick = atEnd(); if (stick) showNew(false);
    }, { passive: true });
    window.addEventListener("hashchange", function () { setTimeout(function () { if (onChat() && stick) toEnd(); }, 0); });
    var box = $("chatBanter");
    if (box) box.addEventListener("change", function () {
      DD().api("/api/chat/banter", { method: "POST", body: JSON.stringify({ banter: box.checked }) })
        .catch(function (err) { if (DD().toast) DD().toast(err.message, "bad"); });
    });
    load();
  }
  window.DDChat = { load: load, unread: unread, markSeen: function () { markSeen(); renderBadge(); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
