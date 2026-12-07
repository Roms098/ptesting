/* DualDesk — Smart wallets on Pulse. Public addresses only; never paste a private key or seed. */
(function () {
  "use strict";
  var st = null;
  function DD() { return window.DD || {}; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(m, k) { if (DD().toast) DD().toast(m, k); }
  function short(a) { return a.slice(0, 4) + "…" + a.slice(-4); }
  function render() {
    var b = $("smartBody"), s = $("smartSum"); if (!b || !st) return;
    var ws = st.wallets || [], sig = st.signals || [];
    if (s) s.textContent = ws.length + "/" + st.max + (sig.length ? " · " + sig.length + " signal" + (sig.length > 1 ? "s" : "") : "") + (st.enabled ? "" : " · Helius key needed");
    b.innerHTML = (st.enabled ? "" : '<p class="sw-note">Helius key needed (HELIUS_API_KEY in .env). Tracking is off; you can still save wallets.</p>') +
      (st.backoff ? '<p class="sw-note">Helius rate limited, backing off.</p>' : "") +
      '<form id="swForm"><input id="swAddr" placeholder="Public wallet address" maxlength="44" autocomplete="off" spellcheck="false">' +
      '<input id="swLabel" placeholder="Label (optional)" maxlength="32" autocomplete="off"><button type="submit" class="add">Add</button></form>' +
      (ws.length ? ws.map(function (w) {
        return '<div class="sw-row"><b>' + esc(w.label || short(w.address)) + "</b><code>" + esc(w.address) + '</code><button type="button" data-swdel="' + esc(w.address) + '">Remove</button></div>';
      }).join("") : '<p class="sw-note">No wallets yet. Signals need ' + st.cfg.min_wallets + "+ wallets buying the same token.</p>") +
      (sig.length ? '<p class="sw-note">' + sig.map(function (x) { return "🧠 " + x.count + " " + esc(x.symbol || short(x.mint)); }).join(" · ") + "</p>" : "") +
      '<div class="sw-cfg"><label>Min wallets<input type="number" min="1" max="20" step="1" data-swc="min_wallets" value="' + st.cfg.min_wallets + '"></label>' +
      '<label>Window (min)<input type="number" min="1" max="1440" step="1" data-swc="window_min" value="' + st.cfg.window_min + '"></label>' +
      '<label>Score bonus<input type="number" min="0" max="50" step="1" data-swc="bonus" value="' + st.cfg.bonus + '"></label></div>';
  }
  function load() {
    if (!DD().api) return;
    DD().api("/api/smart").then(function (d) { st = d; render(); }).catch(function () {});
  }
  document.addEventListener("submit", function (e) {
    if (!e.target || e.target.id !== "swForm") return;
    e.preventDefault();
    var a = $("swAddr").value.trim(), l = $("swLabel").value.trim();
    if (!a) return;
    DD().api("/api/smart/wallets", { method: "POST", body: JSON.stringify({ address: a, label: l }) })
      .then(function (d) { st = d; render(); toast("Wallet added."); })
      .catch(function (err) { $("swAddr").value = ""; toast(err.message, "bad"); });
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-swdel]"); if (!b) return;
    DD().api("/api/smart/wallets/" + encodeURIComponent(b.dataset.swdel), { method: "DELETE" })
      .then(function (d) { st = d; render(); }).catch(function (err) { toast(err.message, "bad"); });
  });
  document.addEventListener("change", function (e) {
    var k = e.target && e.target.dataset && e.target.dataset.swc; if (!k) return;
    var body = {}; body[k] = e.target.value;
    DD().api("/api/smart/cfg", { method: "POST", body: JSON.stringify(body) })
      .then(function (d) { st = d; render(); }).catch(function (err) { toast(err.message, "bad"); });
  });
  function boot() { load(); setInterval(function () { if (!document.hidden) load(); }, 20000); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
