/* Site guide: a floating helper that answers "how do I…" questions about this desk from a local topic list.
   No API calls of its own; anything it can't answer is handed to the desk Chat. Hide is remembered per device. */
(function () {
  "use strict";
  var LS = window.localStorage, KEY = "ddp_guide_hidden";
  var ICON = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><rect x="5" y="8" width="14" height="10" rx="3" fill="none" stroke="currentColor" stroke-width="2"/>' +
    '<circle cx="9.5" cy="13" r="1.3" fill="currentColor"/><circle cx="14.5" cy="13" r="1.3" fill="currentColor"/><path d="M12 8V5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="4" r="1.2" fill="currentColor"/></svg>';
  // [keywords, answer, tab to open, button label]
  var TOPICS = [
    [["buy more", "hold longer", "agent decides", "bot sells"], "After a copy buy your Agent decides itself. If the bot sells but the coin is up 10%+ and still strong, the Agent keeps it and sells when that fades or 20% under its high. A strong coin at a new high is bought once more. Rug signs and the stop loss always sell. Switch: Agent decides after a copy buy.", "agent", "Open Agent"],
    [["chat", "vote", "says buy", "order flow"], "A BUY in the chat never buys by itself. Flow (order flow) votes in the automatic posts too, when it can read the swaps. With the switch Watch coins chat says BUY on (Agent, Strategy), a coin must pass the filters of the preset you chose, then the chat vote, then order flow must say BUY NOW and the rug checks must pass. Then the running Agent buys it once. This works while Copy buys is on too. A yellow (risky) coin can be bought at half size, a red one never. Ask real $NAME to find the real coin among copies, or chart $NAME for its chart pattern. The Skills tab runs every check on one coin. With Chat votes on coins I hold on, the bots also vote HOLD, BUY MORE or EXIT on every open trade.", "agent", "Open Agent"],
    [["both", "together", "copy buys", "lab bot"], "Copy buys stays on when you pick another preset. With the GMGN Guide preset the Agent does both: it copies the Lab bots and looks for its own coins. With any other preset it only copies. Only a bot's next buys are copied, not coins it already holds.", "agent", "Open Agent"],
    [["gmgn", "guide", "filter", "step", "journal", "skipped"], "The GMGN Guide preset (Agent, Strategy, Presets) checks each trending coin in steps and stops at the first one that fails. Tap a coin on the Live tab to see its steps. The Journal on the Log tab counts what each rule skipped and what those coins did next.", "agent", "Open Agent"],
    [["real", "money", "wallet", "safe", "seed", "key", "phantom"], "Paper is the default: play money, no wallet, nothing on-chain. The Real switch is optional and only builds a trade for your own Phantom wallet to sign; the desk never holds keys or seed phrases. The Agent always stays paper. Never give anyone your seed phrase.", null],
    [["sol", "refill", "balance", "more", "money", "broke"], "Tap Get SOL at the top to refill your paper balance. Tap the balance pill to open your paper wallet: equity, open profit and loss, Swap, Buy, and Show in SOL or USD.", null],
    [["pulse", "new pair", "pairs", "final", "stretch", "migrated", "new coin", "scanner"], "Pulse is the live scanner: New Pairs, Final Stretch (close to migrating) and Migrated. Use the filter button on each column to narrow it down.", "pulse", "Open Pulse"],
    [["quick", "preset", "p1", "p2", "p3", "lightning", "fast buy"], "Quick buy is the ⚡ button on each coin. P1, P2 and P3 are your saved presets for amount and slippage; set them on the Trade screen.", "pulse", "Open Pulse"],
    [["buy", "sell", "trade", "chart", "slippage", "entry"], "Open a coin (tap it, or search its symbol or mint) to get the Trade screen: chart, Buy and Sell, presets and slippage. Your entry shows on the chart while you hold.", "trade", "Open Trade"],
    [["search", "find", "mint", "ca", "contract", "address", "paste"], "Use the search box at the top: type a symbol or paste a mint (contract address).", null],
    [["portfolio", "position", "pnl", "profit", "loss", "history", "close", "reset"], "Portfolio shows open positions, profit and loss, achievements, your equity curve and trade history. Sell 50% or all from a position, export trades as CSV, or reset your paper account.", "portfolio", "Open Portfolio"],
    [["vision", "radar", "orbit", "circle", "map", "sub", "meta", "copycat"], "Agent vision is the radar on the Agent tab. Coins near the centre pass the Agent's checks, the middle ring is near-misses, the outer ring is rejected. In the Copy Lab preset it shows the copied bots' coins instead: centre = the bot holds it, middle = it might buy next, outer = might buy next but its rug check is RED. Tap a coin to see its score and checks; the badges below count coins per DEX. Plain copies of a coin are folded into the oldest one. SUB marks a coin that reuses an older coin's picture but has its own name (a possible sub-meta): check it yourself, it can still rug.", "agent", "Open Agent"],
    [["feature", "day", "daily", "a/b", "test", "control"], "🧬 Feature of the day in the Lab: two paper bots start each day on a frozen copy of bot #11. The test bot adds one feature of your Agent's own strategy (pump cap, breakeven stop, flat exit and more) and the card compares it with the control bot. The feature changes by itself at 9:00 Manila; past days stay in the table.", "lab", "Open Lab"],
    [["race", "strategy", "use", "leader"], "The Ranking card in the Lab orders the test traders by profit. Tap a bot to see its stats, positions and Copy buys; tap it again to hide them. Copy to Agent puts a trader's settings on your Agent; it asks first if you would lose your own, and you can undo it.", "lab", "Open Lab"],
    [["shield", "scam", "rug", "junk", "honeypot"], "Scam shield counts coins the Agent skipped on its rug check that later rugged, and the SOL that would have been lost. Rug checks run before every Agent buy.", "agent", "Open Agent"],
    [["agent", "bot", "auto", "automatic", "start", "stop", "tp", "sl"], "The Agent paper-trades for you by rules: it scans, scores each coin and buys the ones that pass, with take-profit and stop-loss. Press Start or Stop at the top of the Agent tab. After Stop it buys nothing new, but open trades still sell by their stop-loss and take-profit.", "agent", "Open Agent"],
    [["mirror", "copied", "careful", "clean", "split", "investigate"], "Before copying a Lab bot's buy, the Agent checks the coin. Clean coins get the full copy size, doubtful ones a smaller size, bad ones are skipped, and the Log says why. Copied buys are split into more, smaller trades. A doubtful coin gives your cost back at the first take profit.", "agent", "Open Agent"],
    [["lab", "test", "backtest", "arena", "copy"], "The Lab runs test traders side by side on live data so you can compare strategies before using one.", "lab", "Open Lab"],
    [["discover", "trending", "hot", "top"], "Discover lists trending coins with market cap, liquidity, volume and price change. Each row has a quick buy.", "discover", "Open Discover"],
    [["footprint", "orderflow", "delta", "poc", "volume profile"], "On the Trade screen, switch Chart to Footprint to see bought and sold volume at each price. Orderflow overlays show the volume profile and big trades on the chart.", "trade", "Open Trade"],
    [["chat", "talk", "assistant", "gemini", "grok", "question"], "Chat is the desk room: assistants post about real desk events and answer questions about your balance, positions, the Agent and coins.", "chat", "Open Chat"],
    [["telegram", "command", "/buy", "/sell", "/start"], "In the Telegram bot: /start opens the desk, plus /balance, /positions, /buy <mint> <sol>, /sell <mint> <pct> and /reset. Pasting a mint shows quick-buy buttons.", null]
  ];
  var CHIPS = ["How do I buy?", "What is Agent vision?", "Is this real money?", "How do I get more SOL?"];
  var fab, tab, panel, log, input;

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function answer(q) {
    var t = " " + q.toLowerCase().replace(/[^a-z0-9/ ]+/g, " ") + " ", best = null, bs = 0;
    TOPICS.forEach(function (tp) {
      var sc = 0;
      tp[0].forEach(function (k) { if (t.indexOf(" " + k) >= 0) sc += k.length > 3 ? 2 : 1; });
      if (sc > bs) { bs = sc; best = tp; }
    });
    return best;
  }

  function say(html, me) {
    var d = document.createElement("div");
    d.className = "gd-msg" + (me ? " me" : "");
    d.innerHTML = html;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }

  function go(name) {
    if (window.DD && DD.go) DD.go(name); else location.hash = name;
    close();
  }

  function ask(q) {
    q = (q || "").trim();
    if (!q) return;
    say(esc(q), true);
    var tp = answer(q);
    if (tp) {
      var d = say(esc(tp[1]) + (tp[2] ? '<br><button type="button" class="gd-go">' + esc(tp[3]) + "</button>" : ""));
      var b = d.querySelector(".gd-go");
      if (b) b.addEventListener("click", function () { go(tp[2]); });
    } else {
      var d2 = say("I only know how this desk works. The desk Chat can answer questions about coins, your positions and the market." +
        '<br><button type="button" class="gd-go">Ask in Chat</button>');
      d2.querySelector(".gd-go").addEventListener("click", function () {
        go("chat");
        var ct = document.getElementById("chatText");
        if (ct) { ct.value = q; ct.focus(); }
      });
    }
  }

  function open() {
    if (!panel) build();
    panel.hidden = false;
    fab.setAttribute("aria-expanded", "true");
    input.focus();
  }
  function close() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    fab.setAttribute("aria-expanded", "false");
    fab.focus();
  }
  function hide(on) {
    LS.setItem(KEY, on ? "1" : "0");
    if (on) close();
    fab.hidden = on;
    tab.hidden = !on;
    (on ? tab : fab).focus();
  }

  function build() {
    panel = document.createElement("section");
    panel.className = "gd-panel";
    panel.id = "gdPanel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Site guide");
    panel.hidden = true;
    panel.innerHTML = '<div class="gd-head"><h2>Guide<small>How this desk works</small></h2>' +
      '<button type="button" class="gd-btn" data-act="hide">Hide</button>' +
      '<button type="button" class="gd-btn" data-act="close" aria-label="Close guide"><svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></button></div>' +
      '<div class="gd-log" role="log" aria-live="polite"></div>' +
      '<div class="gd-chips">' + CHIPS.map(function (c) { return '<button type="button" class="gd-chip">' + esc(c) + "</button>"; }).join("") + "</div>" +
      '<form class="gd-form"><input type="text" maxlength="200" placeholder="Ask how to do something…" aria-label="Ask the guide" autocomplete="off">' +
      '<button type="submit">Ask</button></form>';
    document.body.appendChild(panel);
    log = panel.querySelector(".gd-log");
    input = panel.querySelector("input");
    say("Hi! Ask me how anything on this desk works, or tap a question below.");
    panel.querySelector('[data-act="hide"]').addEventListener("click", function () { hide(true); });
    panel.querySelector('[data-act="close"]').addEventListener("click", close);
    panel.querySelectorAll(".gd-chip").forEach(function (b) { b.addEventListener("click", function () { ask(b.textContent); }); });
    panel.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); ask(input.value); input.value = ""; });
    panel.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }

  function init() {
    fab = document.createElement("button");
    fab.type = "button"; fab.className = "gd-fab"; fab.innerHTML = ICON;
    fab.setAttribute("aria-label", "Open site guide");
    fab.setAttribute("aria-controls", "gdPanel");
    fab.setAttribute("aria-expanded", "false");
    fab.addEventListener("click", function () { if (panel && !panel.hidden) close(); else open(); });
    tab = document.createElement("button");
    tab.type = "button"; tab.className = "gd-tab"; tab.setAttribute("aria-label", "Show site guide");
    tab.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
    tab.addEventListener("click", function () { hide(false); });
    var hidden = LS.getItem(KEY) === "1";
    fab.hidden = hidden; tab.hidden = !hidden;
    document.body.appendChild(fab);
    document.body.appendChild(tab);
  }

  window.DDGuide = { answer: answer };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
