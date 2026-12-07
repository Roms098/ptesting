/* DualDesk — Agent chat. Messages come from the server (feed + paper agent + answers). */
(function () {
  "use strict";
  var P = {}, logEl, msgs = [], seenKey = "ddp_chat_seen";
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
  function render(scroll) {
    logEl = $("chatLog"); if (!logEl) return;
    if (!msgs.length) {
      logEl.innerHTML = '<p class="chat-empty">Feed events and the paper agent will show up here. Ask a question below.</p>';
      renderBadge(); return;
    }
    var near = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 80;
    logEl.innerHTML = msgs.map(function (m) {
      var p = P[m.who] || { name: m.who, role: "", tint: "teal" };
      var you = m.who === "you";
      return '<div class="chat-row' + (you ? " you" : "") + '">' +
        '<span class="chat-av ' + esc(p.tint) + '" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18">' + ICONS(p) + "</svg></span>" +
        '<div class="chat-body"><div class="chat-meta"><b>' + esc(p.name) + "</b>" +
        (p.role ? '<span class="chat-role ' + esc(p.tint) + '">' + esc(p.role) + "</span>" : "") +
        "<time>" + hhmm(m.ts) + "</time></div>" +
        '<div class="chat-bub">' + bubbleText(m) + "</div></div></div>";
    }).join("");
    if (scroll || near || onChat()) logEl.scrollTop = logEl.scrollHeight;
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
  function send(e) {
    if (e) e.preventDefault();
    var inp = $("chatText"); if (!inp) return;
    var text = inp.value.trim(); if (!text) return;
    inp.value = "";
    DD().api("/api/chat", { method: "POST", body: JSON.stringify({ text: text }) }).then(function (d) {
      msgs = d.messages || msgs; render(true); markSeen();
    }).catch(function (err) { if (DD().toast) DD().toast(err.message, "bad"); });
  }
  function boot() {
    logEl = $("chatLog");
    var f = $("chatForm"); if (f) f.addEventListener("submit", send);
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
