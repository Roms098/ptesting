/* PYDEX — Portfolio → Routine: today against your limits, a daily checklist and a weekly review.
   GET/POST /api/routine. Display only: it never places or blocks a trade. */
(function () {
  "use strict";
  var data = null, lastHtml = "", editing = false, seq = 0;
  function DD() { return window.DD || {}; }
  function esc(s) { return DD().esc(s); }
  function box() { return document.getElementById("pfRoutine"); }
  function r3(v) { v = Number(v) || 0; return Math.abs(v) < 0.0005 ? 0 : v; }     // what shows as 0.000 counts as 0, colour included
  function cls(v) { v = r3(v); return v > 0 ? "up" : v < 0 ? "down" : ""; }
  function sol(v) { v = r3(v); return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(3) + " SOL"; }
  function rate(x) { return x.win_rate == null ? "—" : x.win_rate + "%"; }
  function hr(h) { h = h % 24; return (h % 12 || 12) + (h < 12 ? " AM" : " PM"); }
  function sells(n) { return n + (n === 1 ? " sell" : " sells"); }
  function row(name, sub, pnl) {
    return '<div class="rtn-row"><span><b>' + esc(name) + "</b><small>" + esc(sub) + '</small></span><b class="' + cls(pnl) + '">' + sol(pnl) + "</b></div>";
  }
  function meter(name, used, max, text) {
    var p = max ? Math.max(0, Math.min(100, used / max * 100)) : 0;
    return '<div class="rtn-meter"><div><span>' + name + "</span><b>" + text + "</b></div>" +
      (max ? '<i class="' + (p >= 100 ? "bad" : p >= 50 ? "warn" : "") + '"><u style="width:' + p.toFixed(0) + '%"></u></i>' : "") + "</div>";
  }
  function field(k, name, step) {
    return "<label>" + name + '<input type="number" inputmode="decimal" min="0" step="' + step + '" data-rtlim="' + k + '" value="' + esc(data.limits[k]) + '"></label>';
  }
  function checks(when) {
    return data.checks.filter(function (c) { return c.when === when; }).map(function (c) {
      return '<label class="rtn-check"><input type="checkbox" data-rtcheck="' + esc(c.id) + '"' + (c.done ? " checked" : "") + "><span>" + esc(c.text) + "</span></label>";
    }).join("");
  }
  function html() {
    var d = data, h = d.hand, a = d.agent, L = d.limits, s = d.status, w = d.week;
    var title = { ok: "Within your limits", careful: "Close to a limit", stop: "Stop trading by hand today" }[s.level];
    var out = '<div class="rtn-status ' + s.level + '" role="status"><b>' + title + "</b><span>" +
      esc(s.why.length ? s.why.join(" · ") : "Hand trades today, " + d.day) + "</span></div>";
    out += '<div class="rtn-head"><h3>By hand today</h3><button type="button" class="btn" data-rtedit>' + (editing ? "Cancel" : "Edit limits") + "</button></div>";
    if (editing) {
      out += '<form class="rtn-form" id="rtForm">' + field("loss_sol", "Max loss (SOL)", "any") + field("max_coins", "Max coins", "1") +
        field("streak", "Losses in a row", "1") + '<button type="submit" class="btn solid">Save limits</button><p class="hint">0 turns a limit off. Limits only warn you; they do not block trades.</p></form>';
    } else {
      out += meter("Loss", -h.pnl_sol, L.loss_sol, sol(h.pnl_sol) + (L.loss_sol ? " · limit " + L.loss_sol : "")) +
        meter("Coins bought", h.coins, L.max_coins, h.coins + (L.max_coins ? " of " + L.max_coins : "")) +
        meter("Losses in a row", h.streak, L.streak, h.streak + (L.streak ? " of " + L.streak : ""));
    }
    out += row("Agent today", sells(a.sells) + " · win rate " + rate(a) + " · uses its own limits", a.pnl_sol);
    out += "<h3>Before you trade</h3>" + checks("before") + "<h3>Before you stop</h3>" + checks("after");
    out += "<h3>Last 7 days</h3>" + row("Total", sells(w.sells) + " · win rate " + rate(w), w.pnl_sol) +
      w.days.map(function (x) { return row(x.today ? "Today" : x.day, x.sells ? sells(x.sells) + " · win rate " + rate(x) : "No sells", x.pnl_sol); }).join("");
    if (w.costs.length) out += "<h3>What cost you most this week</h3>" + w.costs.map(function (x) { return row(x.reason, sells(x.sells), x.pnl_sol); }).join("");
    out += "<h3>Your hours, last " + d.hours_days + " days</h3>";
    out += d.hours.length ? d.hours.map(function (x) { return row(hr(x.from) + " to " + hr(x.to), sells(x.sells) + " · win rate " + rate(x), x.pnl_sol); }).join("")
      : '<p class="hint">Shows once a 4-hour block has ' + d.hours_min + " sells.</p>";
    return out + '<p class="hint">Paper results from closed sells, hand and Agent together unless it says otherwise. Open positions are not counted.</p>';
  }
  function render(force) {
    var el = box();
    if (!el || !data || (editing && !force)) return;     // never redraw over limits being typed
    var h = html();
    if (h === lastHtml) return;
    lastHtml = h;
    el.innerHTML = h;
  }
  function call(opts) {
    var n = ++seq;
    return DD().api("/api/routine", opts).then(function (d) { if (n === seq) { data = d; } });
  }
  function load() {
    return call().then(function () { render(); }).catch(function (e) {
      if (!data && box()) { lastHtml = ""; box().innerHTML = '<p class="empty">Could not load the routine: ' + esc(e.message) + "</p>"; }
    });
  }
  function save(body) { return call({ method: "POST", body: JSON.stringify(body) }); }
  document.addEventListener("click", function (e) {
    if (!e.target.closest("[data-rtedit]") || !data) return;
    editing = !editing;
    render(true);
  });
  document.addEventListener("change", function (e) {
    var id = e.target.dataset && e.target.dataset.rtcheck;
    if (!id) return;
    save({ check: id, done: e.target.checked }).then(function () { render(); }).catch(function (er) {
      e.target.checked = !e.target.checked;
      DD().toast(er.message, "bad");
      load();       // an earlier save's answer may have been skipped for this one: read the saved state again
    });
  });
  document.addEventListener("submit", function (e) {
    if (e.target.id !== "rtForm") return;
    e.preventDefault();
    var lim = {};
    e.target.querySelectorAll("[data-rtlim]").forEach(function (i) { lim[i.dataset.rtlim] = i.value === "" ? 0 : Number(i.value); });
    save({ limits: lim }).then(function () { editing = false; render(true); DD().toast("Limits saved."); })
      .catch(function (er) { DD().toast(er.message, "bad"); });
  });
  window.DDRoutine = { load: load };
})();
