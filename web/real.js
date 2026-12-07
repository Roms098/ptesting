/* DualDesk — Paper/Real switch. REAL trades are built unsigned by the server and signed + sent by the
   user's own Phantom wallet. No keys, seed phrases or server-side signing, ever. The agent stays PAPER. */
(function () {
  "use strict";
  var LS = window.localStorage, WEB3 = "https://cdn.jsdelivr.net/npm/@solana/web3.js@1.98.4/lib/index.iife.min.js";
  var pub = null, walletSol = null, realCount = 0, bar, modal;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function on() { return LS.getItem("ddp_mode") === "real"; }
  function cfg() { return { cap: parseFloat(LS.getItem("ddp_real_cap")) || 0.1, slip: parseFloat(LS.getItem("ddp_real_slip")) || 15, prio: LS.getItem("ddp_real_prio") != null ? parseFloat(LS.getItem("ddp_real_prio")) : 0.0005 }; }
  function toast(m, k) { if (window.DD && DD.toast) DD.toast(m, k); }
  function api(p, o) { return DD.api(p, o); }
  function short(a) { return a ? a.slice(0, 4) + "…" + a.slice(-4) : ""; }
  function provider() {
    var p = window.phantom && window.phantom.solana;
    if (p && p.isPhantom) return p;
    return window.solana && window.solana.isPhantom ? window.solana : null;
  }
  function deeplink() {
    return "https://phantom.app/ul/browse/" + encodeURIComponent(location.href) + "?ref=" + encodeURIComponent(location.origin);
  }

  // ---------------------------------------------------------------- UI
  function build() {
    bar = document.createElement("div");
    bar.id = "realBar";
    bar.innerHTML = '<div class="rb-row"><div class="rb-seg" role="group" aria-label="Trading mode"><button type="button" data-m="paper">Paper</button><button type="button" data-m="real">Real</button></div>' +
      '<span class="rb-note" id="rbNote"></span><button type="button" class="rb-btn" id="rbConn" hidden>Connect Phantom</button><button type="button" class="rb-btn ghost" id="rbSet" hidden aria-label="Real trade settings">⚙</button></div>' +
      '<div class="rb-row rb-set" id="rbSetBox" hidden><label>Cap SOL<input id="rbCap" type="number" step="0.01" min="0.001" inputmode="decimal"></label>' +
      '<label>Slippage %<input id="rbSlip" type="number" step="0.5" min="0.5" inputmode="decimal"></label>' +
      '<label>Priority SOL<input id="rbPrio" type="number" step="0.0001" min="0" inputmode="decimal"></label></div>' +
      '<div class="rb-hint" id="rbHint" hidden></div><div class="rb-last" id="rbLast" hidden></div>';
    var line = document.querySelector(".paperline");
    (line || document.querySelector(".topbar")).insertAdjacentElement("afterend", bar);
    modal = document.createElement("div");
    modal.id = "realModal"; modal.hidden = true;
    document.body.appendChild(modal);
    var pf = $("view-portfolio");
    if (pf && $("pfStats")) {
      var w = document.createElement("div"); w.id = "rbWallet";
      w.innerHTML = '<section class="rw-card"><h3>Solana wallet</h3><div class="rw-chips"><span>Solana</span><span class="dim">SVM</span></div>' +
        '<button type="button" class="rw-conn" id="rwConn">Connect Solana</button></section>' +
        '<div class="rw-banner" id="rwBanner">No balance on Solana</div>' +
        '<div class="cards" id="rwStats" hidden></div>';
      $("pfStats").insertAdjacentElement("beforebegin", w);
      w.addEventListener("click", function (e) {
        if (!e.target.closest("#rwConn")) return;
        if (e.target.closest("#rwDisc")) { var pr = provider(); if (pr && pr.disconnect) pr.disconnect(); pub = null; walletSol = null; sync(); return; }
        if (!pub) connect();
      });
    }
    if (pf) { var d = document.createElement("section"); d.className = "panel"; d.id = "realTrades"; d.hidden = true; pf.appendChild(d); }
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.m) setMode(b.dataset.m);
      else if (b.id === "rbConn") connect();
      else if (b.id === "rbSet") $("rbSetBox").hidden = !$("rbSetBox").hidden;
    });
    ["rbCap:cap", "rbSlip:slip", "rbPrio:prio"].forEach(function (s) {
      var id = s.split(":")[0], k = s.split(":")[1];
      $(id).addEventListener("change", function () { var v = parseFloat(this.value); if (v >= 0) LS.setItem("ddp_real_" + k, v); sync(); });
    });
    var badge = document.querySelector(".brand-words .paper");
    if (badge) badge.addEventListener("click", function () { setMode(on() ? "paper" : "real"); });
    sync();
  }

  function sync() {
    var r = on(), c = cfg();
    document.body.classList.toggle("real-mode", r);
    var badge = document.querySelector(".brand-words .paper");
    if (badge) badge.textContent = r ? "REAL" : "PAPER";
    bar.querySelectorAll("[data-m]").forEach(function (b) { b.classList.toggle("on", (b.dataset.m === "real") === r); });
    $("rbConn").hidden = !r; $("rbSet").hidden = !r;
    $("rbConn").textContent = pub ? short(pub) + (walletSol != null ? " · " + walletSol.toFixed(3) + " SOL" : "") : "Connect Phantom";
    $("rbConn").classList.toggle("ok", !!pub);
    $("rbNote").textContent = r ? "Spends real SOL · cap " + c.cap + " SOL" : "Play money only. No wallet.";
    $("rbCap").value = c.cap; $("rbSlip").value = c.slip; $("rbPrio").value = c.prio;
    if (!r) { $("rbSetBox").hidden = true; $("rbHint").hidden = true; }
    var sh = $("sellHint"); if (sh) sh.textContent = r ? "REAL: you approve every trade in Phantom." : "Paper only. No wallet is used.";
    var rc = $("rwConn");
    if (rc) {
      rc.innerHTML = pub ? '<b>' + esc(short(pub)) + '</b> <span id="rwDisc" class="rw-disc">Disconnect</span>' : "Connect Solana";
      rc.classList.toggle("ok", !!pub);
      $("rwBanner").textContent = !pub ? "No balance on Solana" : walletSol == null ? "Wallet " + short(pub) : walletSol.toFixed(4) + " SOL on Solana";
      var st = $("rwStats"); st.hidden = !r;
      if (r) st.innerHTML = [["Total value", pub && walletSol != null ? walletSol.toFixed(4) + " SOL" : "—"], ["Available", pub && walletSol != null ? walletSol.toFixed(4) + " SOL" : "—"], ["Unrealized PnL", "—"], ["Realized PnL", "—"], ["Win rate", "—"], ["Real trades", String(realCount)]].map(function (x) { return '<div class="card"><span>' + x[0] + "</span><b>" + x[1] + "</b></div>"; }).join("");
    }
    loadTrades();
  }

  function dialog(html, okText) {
    return new Promise(function (res) {
      modal.innerHTML = '<div class="rm-card">' + html + '<div class="rm-act"><button type="button" data-r="0">Cancel</button><button type="button" class="go" data-r="1">' + esc(okText) + "</button></div></div>";
      modal.hidden = false;
      modal.onclick = function (e) { var b = e.target.closest("[data-r]"); if (!b) return; modal.hidden = true; res(b.dataset.r === "1"); };
    });
  }

  function setMode(m) {
    if (m === "real" && !on()) {
      var go = function () { LS.setItem("ddp_mode", "real"); sync(); if (!pub) connect(true); };
      if (LS.getItem("ddp_real_ok") === "1") return go();
      dialog("<h3>Switch to REAL mode?</h3><p>Real mode spends real SOL; every trade is approved in Phantom.</p><p class=\"rm-s\">The Agent keeps trading on paper only.</p>", "Use Real mode").then(function (ok) {
        if (ok) { LS.setItem("ddp_real_ok", "1"); go(); }
      });
    } else { LS.setItem("ddp_mode", m); sync(); }
  }

  // ------------------------------------------------------------ wallet
  function noProvider() {
    var h = $("rbHint");
    h.innerHTML = 'No Phantom wallet found. On your phone open this page inside Phantom: Phantom → Browser → <b>' + esc(location.origin) + '</b>. <a href="' + esc(deeplink()) + '">Open in Phantom</a>';
    h.hidden = false;
  }
  function refreshBalance() {
    if (!pub) return Promise.resolve();
    return api("/api/real/balance?pubkey=" + encodeURIComponent(pub)).then(function (r) { walletSol = r.sol; sync(); }).catch(function () { /* RPC unreachable: keep showing the wallet */ });
  }
  function connect(silent) {
    var p = provider();
    if (!p) { if (!silent) noProvider(); else noProvider(); return Promise.resolve(null); }
    $("rbHint").hidden = true;
    return p.connect().then(function (r) {
      pub = (r && r.publicKey ? r.publicKey : p.publicKey).toString();
      sync(); refreshBalance(); return pub;
    }).catch(function (e) { toast("Phantom: " + (e && e.message || "connection cancelled"), "bad"); return null; });
  }

  // ------------------------------------------------------------- trade
  function b64bytes(b64) { var s = atob(b64), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function bs58(bytes) {
    var A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", d = [0], i, j;
    for (i = 0; i < bytes.length; i++) {
      var c = bytes[i];
      for (j = 0; j < d.length; j++) { c += d[j] << 8; d[j] = c % 58; c = (c / 58) | 0; }
      while (c) { d.push(c % 58); c = (c / 58) | 0; }
    }
    var o = ""; for (i = 0; bytes[i] === 0 && i < bytes.length - 1; i++) o += "1";
    for (i = d.length - 1; i >= 0; i--) o += A[d[i]];
    return o;
  }
  function loadWeb3() {
    if (window.solanaWeb3) return Promise.resolve(window.solanaWeb3);
    return new Promise(function (res) {
      var s = document.createElement("script"); s.src = WEB3; s.onload = function () { res(window.solanaWeb3 || null); }; s.onerror = function () { res(null); };
      document.head.appendChild(s); setTimeout(function () { res(window.solanaWeb3 || null); }, 8000);
    });
  }
  function signAndSend(p, b64) {
    var bytes = b64bytes(b64);
    return loadWeb3().then(function (w3) {
      if (w3 && w3.VersionedTransaction) return p.signAndSendTransaction(w3.VersionedTransaction.deserialize(bytes));
      return p.request({ method: "signAndSendTransaction", params: { message: bs58(bytes) } });
    }).then(function (r) { return typeof r === "string" ? r : r.signature; });
  }

  function trade(side, mint, amount, slip) {
    var c = cfg(), p = provider();
    if (!p) { noProvider(); toast("Open the desk in Phantom's browser to trade for real.", "bad"); return; }
    if (!mint) { toast("Pick a token first.", "bad"); return; }
    var sym = (window.DD && DD.state && DD.state.token && DD.state.token.mint === mint && DD.state.token.symbol) || short(mint);
    if (side === "buy" && !(amount > 0 && amount <= c.cap)) { toast("Amount " + amount + " SOL is over your real per-trade cap of " + c.cap + " SOL (raise it in ⚙).", "bad"); return; }
    (pub ? Promise.resolve(pub) : connect()).then(function (w) {
      if (!w) return;
      var what = side === "buy" ? "Buy <b>" + amount + " SOL</b> of <b>" + esc(sym) + "</b>" : "Sell <b>" + amount + "%</b> of your <b>" + esc(sym) + "</b>";
      return dialog('<h3 class="rm-red">REAL trade</h3><p>' + what + "</p><p class=\"rm-s\">Wallet " + esc(short(w)) + " · slippage " + (slip || c.slip) + "% · priority " + c.prio + " SOL · cap " + c.cap + " SOL. Phantom will ask you to approve.</p>", "Approve in Phantom").then(function (ok) {
        if (!ok) return;
        toast("Building transaction…");
        return api("/api/real/build", { method: "POST", body: JSON.stringify({ side: side, mint: mint, pubkey: w, sol: side === "buy" ? amount : 0, pct: side === "sell" ? amount : 100, slippage: slip || c.slip, priority_fee: c.prio, cap: c.cap, dex: (window.DD && DD.state && DD.state.token && DD.state.token.mint === mint && DD.state.token.dex) || undefined }) })
          .then(function (b) { return signAndSend(p, b.tx).then(function (sig) { return { sig: sig, via: b.via }; }); })
          .then(function (r) {
            var l = $("rbLast");
            l.innerHTML = '<span class="rb-tag">REAL</span> ' + side + " " + esc(sym) + " sent via " + esc(r.via) + ' · <a target="_blank" rel="noopener" href="https://solscan.io/tx/' + encodeURIComponent(r.sig) + '">' + esc(r.sig.slice(0, 10)) + "… Solscan</a>";
            l.hidden = false; toast("REAL " + side + " sent.");
            api("/api/real/record", { method: "POST", body: JSON.stringify({ signature: r.sig, side: side, mint: mint, symbol: sym, sol: side === "buy" ? amount : null, via: r.via, pubkey: w }) }).then(loadTrades);
            setTimeout(refreshBalance, 6000);
          });
      });
    }).catch(function (e) { toast((e && e.message) || "Real trade failed", "bad"); });
  }

  function loadTrades() {
    var box = $("realTrades"); if (!box || !window.DD) return;
    api("/api/real/trades").then(function (r) {
      realCount = r.trades.length; var rs = $("rwStats"); if (rs && !rs.hidden) sync();
      box.hidden = !r.trades.length;
      box.innerHTML = '<h3>Real trades <span class="rb-tag">REAL</span></h3>' + r.trades.map(function (t) {
        return '<div class="rt-row"><span class="rb-tag">REAL</span> <b>' + esc(t.side) + "</b> " + esc(t.symbol || short(t.mint)) + (t.sol ? " " + t.sol + " SOL" : "") +
          ' <a target="_blank" rel="noopener" href="https://solscan.io/tx/' + encodeURIComponent(t.signature) + '">Solscan</a></div>';
      }).join("");
    }).catch(function () {});
  }

  window.DDReal = { on: on, trade: trade, connect: connect, provider: provider, deeplink: deeplink };
  function init() { build(); if (on()) setTimeout(function () { var p = provider(); if (p) p.connect({ onlyIfTrusted: true }).then(function (r) { pub = r.publicKey.toString(); sync(); refreshBalance(); }).catch(function () {}); }, 300); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
