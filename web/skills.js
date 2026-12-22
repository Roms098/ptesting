/* DualDesk — 🧠 Agent Skills tab: every check the bots use, run on one coin (app/skills.py). Reads only, never buys. */
(function () {
  "use strict";
  // The skills on gmgn.ai/ai (owner's video, 2026-12-22): [icon, name, group, status, what you get here, where].
  // Status: check = the box on top runs it; desk = another tab does it; part = only partly; key = needs GMGN or a paid key;
  // real = real money, never on this paper desk; chain = not Solana.
  var GROUPS = ["All", "In my desk", "Trading", "Data", "Monitor", "News", "Cooking"];
  var ST = { check: "Use it here", desk: "In your desk", part: "Partly", key: "Needs a key", real: "Real money", chain: "Not Solana" };
  var NOKEY = "GMGN's own data. Its free key asked for a $100 balance.", REAL = "Launches a real coin with real money. Never on this desk.";
  var MARKET = [
    ["🔥", "5-Min Trending", "Data", "desk", "Heaters and Trending on Pulse show what is hot now.", "pulse"],
    ["🌶️", "Cross-Chain Hot List", "Data", "part", "Solana only: Trending and Gainers on Discover.", "discover"],
    ["🛒", "Buy by Token Name", "Trading", "check", "Finds the real coin among copies, then checks it. No order is placed."],
    ["🏆", "Pump.fun Trending", "Data", "part", "Trending shows all Solana coins, not only Pump.fun.", "pulse"],
    ["🔬", "Token Due-Diligence", "Data", "check", "One score, 0 to 100: contract, holders and price. Every lost point says why."],
    ["🧭", "Wallet Analysis", "Data", "check", "Four checks: real record, still working, can you get its price, does it cut losses. Plus what it buys now."],
    ["🪪", "Token Basic Info", "Data", "check", "Market cap, liquidity, volume and age."],
    ["🕯️", "Chart Pattern Reading", "Data", "check", "Names the pattern and scores it 0 to 100."],
    ["🔨", "Dev Score", "Data", "check", "Conduct and power, 0 to 100, from the dev's newest trades. Pump.fun coins only."],
    ["🌱", "Pump.fun New", "Data", "desk", "New column on Pulse.", "pulse"],
    ["🌡️", "Hot Searches", "Data", "key", NOKEY],
    ["🍀", "Bankr New Tokens", "Data", "chain", "Bankr is on Base."],
    ["🌿", "Fourmeme New Tokens", "Data", "chain", "Fourmeme is on BSC."],
    ["🐣", "Newly Created Tokens", "Data", "desk", "New column on Pulse.", "pulse"],
    ["👑", "KOL-Bought New Tokens", "Data", "key", NOKEY],
    ["🎓", "Migrated Tokens", "Data", "desk", "Migrated column on Pulse.", "pulse"],
    ["🔍", "Migrated, Filtered", "Data", "desk", "Cap, liquidity, top 10, bundles and new wallets, with your own limits in Chat. Or use the filter button on Pulse.", "pulse"],
    ["🌗", "Near Completion", "Data", "desk", "Final Stretch column on Pulse.", "pulse"],
    ["🛡️", "Token Security Check", "Data", "check", "Mint, freeze, liquidity lock, top holders, rug signs."],
    ["📊", "Token Kline Data", "Data", "desk", "The chart on every coin page.", "trade"],
    ["🧐", "Dev Info Analysis", "Data", "check", "What the dev holds and whether they sold."],
    ["💧", "Liquidity Pool Analysis", "Data", "check", "All pools: liquidity, exchange, both sides, supply, age and lock."],
    ["👥", "Top 100 Holders", "Data", "part", "The biggest 25 holders on every coin page.", "trade"],
    ["🥇", "Top 100 Traders", "Data", "key", "Best traders of one coin: " + NOKEY],
    ["👨‍🍳", "Dev Created Tokens", "Data", "part", "A count: made, graduated, dead.", "check"],
    ["🧠", "Smart Money Holders", "Data", "part", "Only the wallets you track.", "check"],
    ["🌟", "KOL Holders Analysis", "Data", "key", NOKEY],
    ["💵", "Wallet P&L Stats", "Data", "desk", "Agent, Traders: profit and win rate per wallet.", "agent"],
    ["💎", "Wallet Holdings", "Data", "part", "Only coins it bought lately and still holds, not old ones.", "check"],
    ["📝", "Wallet Trade History", "Data", "part", "Recent trades of the wallets you track.", "agent"],
    ["🪙", "Wallet Token Balance", "Data", "key", NOKEY],
    ["⚖️", "Wallet Copy Trade Assessment", "Data", "check", "Win rate, money back, trading style and holdings, then copy or not."],
    ["🧮", "Wallet Address Score", "Data", "check", "Two scores, 0 to 100: is the trader good, and can you copy it. Plus what you might keep."],
    ["⚡", "Market Buy", "Trading", "desk", "On paper, with play money.", "trade"],
    ["💸", "Market Sell", "Trading", "desk", "On paper, with play money.", "trade"],
    ["🔱", "Multi-Wallet Buy", "Trading", "real", "Buys from many real wallets. Never on this desk."],
    ["⛽", "Real-Time Gas", "Trading", "key", NOKEY + " Paper trades need no gas."],
    ["⏳", "Limit Buy", "Trading", "real", "GMGN's places a real order. The desk has no paper version yet."],
    ["🤖", "Limit Buy with TP/SL", "Trading", "real", "GMGN's places a real order. The desk has no paper version yet."],
    ["🎯", "Limit Sell", "Trading", "part", "The Agent's take profit does this on paper.", "agent"],
    ["🦺", "Buy with TP/SL", "Trading", "desk", "Say it in Chat: it buys with play money and sells at your levels. Your Agent has its own.", "chat"],
    ["📈", "Trailing Take Profit", "Trading", "part", "The Agent's trailing stop follows the price up, on paper.", "agent"],
    ["📉", "Trailing Stop Loss", "Trading", "desk", "Set it in Chat on a coin you bought, on paper. Your Agent has its own.", "chat"],
    ["📋", "Query Open Orders", "Trading", "part", "Your paper take profit and stop loss orders, in Chat.", "chat"],
    ["⛔", "Cancel Strategy Order", "Trading", "part", "Cancels your paper orders, in Chat.", "chat"],
    ["❤️", "Tracked Wallets", "Monitor", "desk", "Buys and sells of the wallets you track.", "agent"],
    ["📡", "KOL Trades", "Monitor", "key", NOKEY],
    ["👁️", "Smart Money Trades", "Monitor", "part", "Only the wallets you track, not all of GMGN's.", "agent"],
    ["📣", "KOL Call Signal", "Monitor", "key", NOKEY],
    ["⭐", "Query Watchlist", "Monitor", "part", "Your agent's watchlist and open coins, not a GMGN account's.", "chat"],
    ["🔔", "Scan Watchlist", "Monitor", "part", "Big moves on your agent's watchlist and open coins, with a safety check. No groups.", "chat"],
    ["🎁", "Pump Claim Signal", "Monitor", "key", NOKEY],
    ["💰", "Smart Money Buy Signal", "Monitor", "part", "Coins several of your tracked wallets bought together, with market cap then and now. Not all of GMGN's wallets.", "chat"],
    ["💹", "Price Surge Signal", "Monitor", "desk", "Heaters on Pulse.", "pulse"],
    ["🚀", "Price Surge, Solana", "Monitor", "desk", "Heaters on Pulse.", "pulse"],
    ["🚨", "Smart Money Exit", "Monitor", "part", "Group sells by your tracked wallets, any coin. Vega also votes EXIT on coins you hold. Not all of GMGN's wallets.", "chat"],
    ["🕊️", "OpenTwitter", "News", "key", "X profiles and posts. Needs a free token from 6551.io."],
    ["📰", "OpenNews", "News", "key", "Crypto news and exchange listings. Needs a free token from 6551.io."],
    ["🐦", "Twitter Following Posts", "News", "key", "Posts from people you follow. Needs X's paid access."],
    ["🗂️", "Launchpad Stats", "Cooking", "key", NOKEY],
    ["💊", "Launch on Pump.fun", "Cooking", "real", REAL],
    ["🧤", "Launch on FourMeme", "Cooking", "real", REAL],
    ["📶", "Launch on Clanker", "Cooking", "real", REAL],
    ["🧾", "Launch Tax Token, FourMeme", "Cooking", "real", REAL],
    ["🔄", "Launch on Pump.fun, second type", "Cooking", "real", REAL],
    ["🏷️", "Launch Tax Token, Flap", "Cooking", "real", REAL]
  ];
  // Prompts for an outside AI that has GMGN's tool and the owner's own key. OWN = GMGN's words, pasted by the owner. The others use the same
  // layout with the commands from GMGN's public guide. Skills that spend real money have one only if the owner pasted it, with a warning.
  var OWN = {
    "Buy by Token Name": ["gmgn-cli market search -q <token_name> --order-by weight", "-q (token name, symbol, or contract address), --order-by weight (rank by weighted relevance and drop honeypots), --chain (optional, scope to one chain). Once a single contract is locked, run gmgn-cli token info, gmgn-cli token security and gmgn-cli gas-price, then show me the order card. Never place the order without my explicit confirmation."],
    "Wallet Analysis": ["gmgn-cli portfolio stats --chain sol --wallet <wallet_address> --period 7d\ngmgn-cli portfolio profits --chain sol --wallet <wallet_address> --period 30d\ngmgn-cli portfolio activity --chain sol --wallet <wallet_address>\ngmgn-cli portfolio holdings --chain sol --wallet <wallet_address>", "--wallet (wallet address), --period (stats: 7d / 30d; profits: 1d / 7d / 30d / all), --chain (chain). The holdings command additionally needs GMGN_PRIVATE_KEY configured for signature auth; the other three run on the API key alone."],
    "Liquidity Pool Analysis": ["gmgn-cli token pool --chain sol --address <token_address>", "--address (token contract address), --chain (chain: sol/bsc/base/eth)"],
    "Dev Score": ["gmgn-cli token info --chain sol --address <token_address>\ngmgn-cli portfolio created-tokens --chain sol --wallet <dev_wallet_address> --order-by token_ath_mc\ngmgn-cli portfolio activity --chain sol --wallet <dev_wallet_address>", "--wallet (creator address; when you only have the token address, take the creator address from token info first), --order-by (market_cap / token_ath_mc), --chain (chain)"]
  };
  var T = " --chain sol --address <token_address>", W = " --chain sol --wallet <wallet_address>", G = "gmgn-cli ", TR = "market trenches --chain ";
  // Pasted prompts with their own layout (no GMGN tool).
  var FULL = {
    "Wallet Address Score": "Learn the Wallet Address Score skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following commands:\n```\ngmgn-cli portfolio stats --chain sol --wallet <wallet_address> --period 7d\ngmgn-cli portfolio activity --chain sol --wallet <wallet_address>\ngmgn-cli portfolio created-tokens --chain sol --wallet <wallet_address>\ngmgn-cli token security --chain sol --address <token_address>\n```\nKey parameters: --period (7d/30d), --wallet (wallet address); optionally --latency (seconds) / --slippage (%) / --gas (USD) to customize the copy-trade backtest. The created-tokens and security commands only apply once the wallet turns out to be a token creator.",
    "Wallet Copy Trade Assessment": "Learn the Wallet Copy Trade Assessment skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following commands:\n```\ngmgn-cli portfolio stats --chain sol --wallet <wallet_address> --period 30d\ngmgn-cli portfolio holdings --chain sol --wallet <wallet_address>\ngmgn-cli portfolio activity --chain sol --wallet <wallet_address>\n```\nUse these three commands together for a comprehensive assessment of the wallet's trading style and copy-trade value.",
    "Token Due-Diligence": "Learn the Token Due-Diligence Score skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following commands:\n```\ngmgn-cli token info --chain sol --address <token_address>\ngmgn-cli token security --chain sol --address <token_address>\ngmgn-cli market kline --chain sol --address <token_address> --resolution 15m\n```\nKey parameters: --address (token contract address), --chain (chain). The kline call feeds the price-action section; with fewer than 8 candles that section is dropped from the composite rather than scored as clean. The rug label is not on the address endpoints, so the skill also scans gmgn-cli market trenches and gmgn-cli market trending for this address to read it.",
    "Multi-Wallet Buy": "Learn the Multi-Wallet Buy skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command:\n```\ngmgn-cli multi-swap --chain sol --accounts <addr1>,<addr2> --input-token So11111111111111111111111111111111111111112 --output-token <token_address> --input-amount '{\"<addr1>\":\"100000000\",\"<addr2>\":\"200000000\"}' --slippage 0.01\n```\nKey parameters: --accounts (comma-separated wallet address list, up to 100), --input-amount (JSON of buy amount per wallet in smallest unit, 0.1 SOL = 100000000 lamports)",
    "Trailing Stop Loss": "Learn the Trailing Stop Loss skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command:\n```\ngmgn-cli order strategy create --chain sol --from <wallet_address> --base-token <token_address> --quote-token So11111111111111111111111111111111111111112 --order-type limit_order --sub-order-type stop_loss --check-price <initial_price> --amount-in-percent 100 --condition-orders '[{\"order_type\":\"loss_stop_trace\",\"side\":\"sell\",\"sell_ratio\":\"100\",\"drawdown_rate\":\"30\"}]'\n```\nKey parameters: drawdown_rate (pullback % from peak to trigger stop-loss, e.g. 30 = trigger at -30% from peak), amount-in-percent (stop-loss sell percentage, 100 = sell all)",
    "OpenTwitter": "Learn the OpenTwitter MCP skill.\n\nFirst, install the OpenTwitter Skill:\n```\nnpx skills add 6551Team/opentwitter-mcp\n```\nAfter installation, check whether the environment variable TWITTER_TOKEN exists. If not, prompt me to visit https://6551.io/mcp to register and get a free API Token.",
    "Buy with TP/SL": "Learn the Buy with Take Profit & Stop Loss skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command:\n```\ngmgn-cli swap --chain sol --from <wallet_address> --input-token So11111111111111111111111111111111111111112 --output-token <token_address> --amount 100000000 --slippage 0.3 --anti-mev --condition-orders '[{\"order_type\":\"profit_stop\",\"side\":\"sell\",\"price_scale\":\"100\",\"sell_ratio\":\"50\"},{\"order_type\":\"profit_stop\",\"side\":\"sell\",\"price_scale\":\"300\",\"sell_ratio\":\"100\"},{\"order_type\":\"loss_stop\",\"side\":\"sell\",\"price_scale\":\"65\",\"sell_ratio\":\"100\"}]' --sell-ratio-type hold_amount\n```\nKey parameters: In --condition-orders, price_scale (trigger % change, e.g. 100 = triggers at +100%, 65 = triggers at -65%), sell_ratio (sell percentage on trigger, 100 = sell all)",
    "Migrated Tokens": "Learn the Migrated Tokens skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command:\n```\ngmgn-cli market trenches --chain sol --type completed\n```\nReplace --chain with sol/bsc/base to query other chains.",
    "Migrated, Filtered": "Learn the Migrated Token Quality Screener skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command:\n```\ngmgn-cli market trenches --chain sol --type completed --min-marketcap 50000 --max-marketcap 200000 --min-liquidity 10000 --max-top-holder-rate 0.2 --max-bundler-rate 0.2 --max-fresh-wallet-rate 0.2\n```\nKey parameters: --min-marketcap / --max-marketcap (market cap range in USD), --min-liquidity (minimum pool liquidity in USD), --max-top-holder-rate (top-10 concentration cap, 0.2 = 20%), --max-bundler-rate (bundle rate cap), --max-fresh-wallet-rate (fresh wallet holding rate cap)",
    "Smart Money Exit": "Learn the Smart Money Exit Signal skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command:\n```\ngmgn-cli track smartmoney --chain sol --side sell\n```\nKey parameters: --side (sell = sells only), --chain (chain: sol/bsc/base/eth)",
    "Scan Watchlist": "Learn the Scan Watchlist Price Swings skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately follow these three steps:\n\n**Step 1: Fetch watchlist tokens and filter by price swing**\n```\ngmgn-cli track follow-tokens --chain sol --wallet <wallet_address> --interval <time_window> --order-by market_cap --direction desc --raw\n```\nKey parameters: --interval (price change time window: 1m / 5m / 1h / 6h / 24h), --group-id (optional, specify group ID; omit to query all watchlist tokens)\n\nEach token in the response includes a price_change_percent field (price change % for the specified --interval window). Filter tokens where the absolute value is ≥ <threshold>%, e.g. ≥ 20%.\n\n**Step 2: Fetch token info for each flagged token**\n```\ngmgn-cli token info --chain sol --address <token_address>\n```\n\n**Step 3: Run security check for each swing token**\n```\ngmgn-cli token security --chain sol --address <token_address>\n```",
    "Smart Money Buy Signal": "Learn the Smart Money Buy Signal skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command:\n```\ngmgn-cli market signal --chain sol --signal-type 12\n```\nReplace --chain with sol/bsc to query other chains.",
    "Launch on Pump.fun": "Learn the Launch on Pump.fun skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n```\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command:\n```\ngmgn-cli cooking create --chain sol --dex pump --from <wallet_address> --name <token_name> --symbol <SYMBOL> --buy-amt 0.1 --image-url <logo_url> --auto-slippage\n```\nKey parameters: --buy-amt (initial buy amount in SOL, e.g. 0.1 = 0.1 SOL), --image-url (logo image URL)",
    "OpenNews": "Learn the OpenNews MCP skill.\n\nFirst, install the OpenNews Skill:\n```\nnpx skills add 6551Team/opennews-mcp\n```\nAfter installation, check whether the environment variable OPENNEWS_TOKEN exists. If not, prompt me to visit https://6551.io/mcp to register and get a free API Token.",
    "Twitter Following Posts": "Learn the Get X Following Posts skill.\n\n**Step 1: Create an X developer app and get OAuth 2.0 credentials**\n\n1. Go to https://developer.x.com and log in with your X account\n2. Click \"Apps\" on the left sidebar\n3. Click \"Create App\" in the top right, enter an Application Name (e.g. my-mcp-app), select Development as environment, click \"Create New Client Application\"\n4. The credentials popup (Consumer Key / Secret Key / Bearer Token) are OAuth 1.0a credentials — xurl does not use these, close it\n5. Click the newly created app, go to \"Keys & Tokens\", find \"User authentication settings\" at the bottom, click \"Set up\":\n   - App permissions: select \"Read\"\n   - Type of App: select \"Native App\" (Public client)\n   - Callback URI / Redirect URL: enter http://localhost:8080/callback\n   - Website URL: enter any URL, e.g. https://example.com\n   - Click \"Save Changes\"\n6. After saving, a popup shows Client ID and Client Secret — copy and save both, they cannot be viewed again after closing\n\n**Step 2:** Once the user provides Client ID and Client Secret, run the following command to complete setup:\n```\nclaude mcp add xapi -s user -e CLIENT_ID=<Client_ID> -e CLIENT_SECRET=<Client_Secret> -- npx -y @xdevplatform/xurl mcp https://api.x.com/mcp\n```\n\n**Step 3:** Ask the user to restart Claude for the config to take effect:\n- VS Code: close the current window and reopen it\n- Claude CLI: close the terminal and open a new one\n\nOn first use after restart, a browser will open automatically for X OAuth authorization — no re-authorization needed afterwards."
  };
  var CMD = {
    "5-Min Trending": "market trending --chain sol --interval 5m --order-by volume --limit 50",
    "Cross-Chain Hot List": "market trending --chain sol --interval 24h --limit 100|market trending --chain bsc --interval 24h --limit 100|market trending --chain base --interval 24h --limit 100",
    "Pump.fun Trending": "market trending --chain sol --interval 1h --platform Pump.fun --order-by volume --limit 20",
    "Token Basic Info": "token info" + T, "Chart Pattern Reading": "market kline" + T + " --resolution 15m",
    "Pump.fun New": TR + "sol --type new_creation --launchpad-platform Pump.fun", "Hot Searches": "market hot-searches --chain sol --interval 5m",
    "Bankr New Tokens": TR + "base --type new_creation --launchpad-platform bankr", "Fourmeme New Tokens": TR + "bsc --type new_creation --launchpad-platform fourmeme",
    "Newly Created Tokens": TR + "sol --type new_creation", "KOL-Bought New Tokens": TR + "sol --type new_creation --min-renowned-count 1",
    "Near Completion": TR + "sol --type near_completion",
    "Token Security Check": "token security" + T, "Token Kline Data": "market kline" + T + " --resolution 1h", "Dev Info Analysis": "token info" + T + "|token holders" + T + " --tag dev",
    "Top 100 Holders": "token holders" + T + " --limit 100", "Top 100 Traders": "token traders" + T + " --limit 100",
    "Dev Created Tokens": "portfolio created-tokens" + W, "Smart Money Holders": "token holders" + T + " --tag smart_degen", "KOL Holders Analysis": "token holders" + T + " --tag renowned",
    "Wallet P&L Stats": "portfolio stats" + W + " --period 30d", "Wallet Holdings": "portfolio holdings" + W, "Wallet Trade History": "portfolio activity" + W,
    "Wallet Token Balance": "portfolio token-balance" + W + " --token <token_address>",
    "Real-Time Gas": "gas-price --chain sol",
    "Tracked Wallets": "track follow-wallet --chain sol", "KOL Trades": "track kol --chain sol --limit 10", "Smart Money Trades": "track smartmoney --chain sol --limit 10",
    "KOL Call Signal": "callout global --chain sol --only-kol", "Query Watchlist": "track follow-tokens" + W,
    "Pump Claim Signal": "market signal --chain sol --signal-type 18",
    "Price Surge Signal": "market signal --chain sol --signal-type 6", "Price Surge, Solana": "market signal --chain sol --signal-type 6",
    "Launchpad Stats": "cooking stats"
  };
  // Lines the desk's own Chat answers (app/chat.py). NAME is swapped for the coin.
  var SAY = {
    "Buy by Token Name": ["Is $NAME the real one?", "Should I buy $NAME"], "Token Due-Diligence": ["Score $NAME on SOL and tell me whether it is safe to buy", "Run due diligence on $NAME"], "Token Security Check": ["Is $NAME safe?"],
    "Chart Pattern Reading": ["Chart $NAME"], "Dev Score": ["Score the dev behind $NAME. Is the next launch safe to buy?", "Has the dev of $NAME dumped on holders before?"],
    "Wallet Analysis": ["Can I copy WALLET on SOL, and what is it buying right now?", "Is WALLET on SOL still working this week, or is it done?"],
    "Liquidity Pool Analysis": ["Check the liquidity pool for $NAME on SOL"],
    "Smart Money Buy Signal": ["Show smart money cluster-buy signals on Solana"],
    "Migrated, Filtered": ["Screen migrated tokens on SOL: market cap $50K–$200K, liquidity above $10K, top-10 concentration below 20%, bundle rate below 20%, fresh wallet rate below 20%"],
    "Smart Money Exit": ["Show smart money sell activity on SOL"],
    "Wallet Address Score": ["Score WALLET on SOL", "Is WALLET on SOL worth copy-trading?", "Check the Dev reputation of WALLET on SOL"],
    "Wallet Copy Trade Assessment": ["Analyze whether WALLET on SOL is worth copy-trading, including win rate, trading style, and holdings"],
    "Query Watchlist": ["Show my watchlist"],
    "Scan Watchlist": ["Scan all my SOL watchlist tokens and find those with a 1h price change over 20%, then run info and security checks on each", "Scan my watchlist for a 5m price change over 30%"],
    "Query Open Orders": ["Show my open orders"], "Cancel Strategy Order": ["cancel order $NAME"],
    "Trailing Stop Loss": ["Set a trailing stop loss on my $NAME on SOL: sell all when it drops 30% from the peak"],
    "Buy with TP/SL": ["Buy $NAME on SOL with 0.1 SOL: sell 50% at +100%, sell remaining at +300%, stop-loss all at -65%"],
    "Migrated Tokens": ["Show tokens that have just migrated to a DEX on SOL"]
  };
  function prompt(name) {
    if (FULL[name]) return FULL[name];
    var p = OWN[name], c = p ? p[0] : CMD[name] && CMD[name].split("|").map(function (x) { return G + x; }).join("\n"); if (!c) return "";
    var f = "```", many = c.indexOf("\n") > 0;
    return "Learn the " + name + (name === "Buy by Token Name" ? " (Copycat & Risk Check)" : "") + " skill.\n\nFirst, install the GMGN Skill:\n" + f + "\nnpm install -g gmgn-cli\nnpx skills add GMGNAI/gmgn-skills\n" + f +
      "\nAfter installation, check whether the environment variable GMGN_API_KEY exists. If not, prompt me to visit https://gmgn.ai/ai to register and get a free API KEY.\nIf GMGN_API_KEY exists, immediately run the following command" + (many ? "s" : "") + ":\n" +
      f + "\n" + c + "\n" + f + (p ? "\nKey parameters: " + p[1] : "\nOnly read data. Never place an order.");
  }
  function extras(m) {
    var say = (SAY[m[1]] || []).map(function (x) { return '<button type="button" class="sk-say" data-sksay="' + esc(x) + '">💬 ' + esc(x) + "</button>"; }).join(""), p = prompt(m[1]);
    return (say ? '<p class="muted">Just say in Chat' + (/^(Buy with TP|Trailing Stop|Cancel)/.test(m[1]) ? " (paper, play money)" : "") + ':</p>' + say : "") +
      (p ? '<details class="sk-pr"><summary>Prompt</summary><p class="muted">' + (OWN[m[1]] || FULL[m[1]] ? "GMGN's own prompt." : "Same layout, commands from GMGN's guide.") + (p.indexOf("PRIVATE_KEY") > 0 ? " Never paste a private key into a chat." : p.indexOf("cooking create") > 0 ? " Real money: it launches a coin and spends your SOL right away. Your desk never runs it." : /gmgn-cli multi-swap/.test(p) ? " Real money: it buys from many real wallets right away. Your desk never runs it." : /gmgn-cli (swap|order strategy create)/.test(p) ? " Real money: another AI would trade with your wallet right away. The Chat line above is play money." : p.indexOf("CLIENT_SECRET") > 0 ? " For a computer. X charges for this, and the Client Secret is private." : "") + '</p><pre>' + esc(p) + '</pre></details><button type="button" class="sk-go" data-skcopy="' + esc(m[1]) + '">Copy prompt</button>'
        : '<p class="muted">' + (m[2] === "News" ? "Prompt not added yet." : "No prompt: GMGN's uses real money.") + "</p>");
  }
  function toast(m, k) { if (DD().toast) DD().toast(m, k); }
  function copy(text) {
    function old() {                                   // plain http on a phone has no clipboard API
      var a = document.createElement("textarea"), ok = false; a.value = text; a.style.position = "fixed"; a.style.opacity = "0"; document.body.appendChild(a); a.select();
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      a.remove(); toast(ok ? "Prompt copied" : "Could not copy. Open Prompt and hold the text.", ok ? "" : "bad");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast("Prompt copied"); }, old); else old();
  }
  function sayIt(text) {
    var i = document.getElementById("chatText"); if (!i) return;
    var sym = res && res.state === "ok" && res.coin && res.coin.symbol; if (sym && /^[A-Za-z0-9]{2,44}$/.test(sym)) text = text.replace("NAME", sym);
    if (res && res.state === "wallet") text = text.replace("WALLET", res.wallet);
    location.hash = "chat"; i.value = text;
    setTimeout(function () { i.focus(); var h = /NAME|WALLET/.exec(text); if (h) i.setSelectionRange(h.index, h.index + h[0].length); }, 60);
  }
  var group = "All";
  var MINE = { check: 1, desk: 1, part: 1 };
  function market() {
    var rows = MARKET.filter(function (m) { return group === "All" || (group === "In my desk" ? MINE[m[3]] : m[2] === group); });
    return '<h2>Skills market</h2><p class="muted">The skills from GMGN, and what your desk does for each one. The prompts are for another AI with your own GMGN key. Your desk does not need them.</p><div class="sk-tabs">' + GROUPS.map(function (g) {
      return '<button type="button" data-skg="' + g + '" aria-pressed="' + (g === group) + '">' + g + "</button>";
    }).join("") + '</div><p class="muted">' + rows.length + " skills</p>" + '<div class="sk-grid">' + rows.map(function (m) {
      var go = m[3] === "check" ? "check" : m[5];
      return '<div class="sk-card"><div class="sk-top"><b><span aria-hidden="true">' + m[0] + "</span> " + esc(m[1]) + '</b><span class="sk-m s-' + m[3] + '">' + ST[m[3]] + "</span></div><p>" + esc(m[4]) + "</p>" +
        (go === "check" ? '<button type="button" class="sk-go" data-skbox>Check a ' + (/^Wallet/.test(m[1]) ? "wallet" : "coin") + "</button>" : go ? '<button type="button" class="sk-go" data-go="' + go + '">Open ' + cap(go) + "</button>" : "") + extras(m) + "</div>";
    }).join("") + "</div>";
  }
  var list = [], res = null, busy = false, err = "", last = "";
  function DD() { return window.DD || {}; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function on() { return location.hash.replace(/^#/, "") === "skills"; }
  function usd(v) { return v == null ? "?" : "$" + (v >= 1e9 ? (v / 1e9).toFixed(1) + "B" : v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? Math.round(v / 1e3) + "K" : Math.round(v)); }
  function age(ms) { if (!ms) return "?"; var h = (Date.now() - ms) / 36e5; return h < 1 ? Math.round(h * 60) + "m" : h < 48 ? Math.round(h) + "h" : Math.round(h / 24) + "d"; }
  function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }
  function nameOf(id) { var s = list.filter(function (x) { return x.id === id; })[0]; return s ? s.name.toLowerCase() : id; }
  var MARK = { ok: "Good", bad: "Bad", meh: "Neutral", unknown: "Not known" };
  var V = { ok: ["LOOKS OK", "No skill found a problem. This is not a promise that it goes up."], skip: ["SKIP", "Problem in: "], wait: ["WAIT", "Not known yet: "] };
  function coinLine(c) { return "MC " + usd(c.mc) + " · Liq " + usd(c.liq) + " · 24h vol " + usd(c.vol) + " · Age " + age(c.created_ms); }
  function pick(c) {
    return '<button type="button" class="sk-pick" data-skq="' + esc(c.mint) + '"><b>$' + esc(c.symbol) + "</b> <small>" + esc(c.mint.slice(0, 4) + "…" + c.mint.slice(-4)) + "</small><span>" + esc(coinLine(c)) + "</span></button>";
  }
  function dur(s) { return s < 120 ? Math.round(s) + "s" : s < 7200 ? Math.round(s / 60) + "m" : s < 172800 ? Math.round(s / 3600) + "h" : Math.round(s / 86400) + "d"; }
  function coinRow(c, tail) { return '<button type="button" class="sk-pick" data-skq="' + esc(c.mint) + '"><b>' + (c.symbol ? "$" + esc(c.symbol) : esc(c.mint.slice(0, 4) + "…" + c.mint.slice(-4))) + "</b><span>" + esc(tail) + "</span></button>"; }
  function walletHtml(w) {
    var r = w.report, id = w.wallet.slice(0, 4) + "…" + w.wallet.slice(-4);
    if (!r) return '<p class="sk-err">No coin found at ' + esc(id) + ", and its trades could not be read as a wallet. That needs the Helius key, with daily credits left.</p>";
    var cls = { ok: "ok", bad: "skip", meh: "wait", none: "wait" }[r.state];
    return '<div class="sk-res ' + cls + '"><div class="sk-top"><b>Wallet ' + esc(id) + '</b><span class="sk-v">' + esc(r.verdict) + "</span></div><p>" + esc(r.why) + "</p>" +
      (r.gates.length ? '<p class="muted">Read: ' + r.coins + " coins over " + dur(r.read_s) + ". It can't see fake trading between its own wallets.</p>" : "") +
      (r.size_sol ? "<p>Size limit: " + r.size_sol + " SOL a trade, half of its own average buy.</p>" : "") + "</div>" +
      (r.score_text ? '<div class="sk-card"><b>Its score</b><p>' + esc(r.score_text) + "</p></div>" : "") +
      (r.record ? '<div class="sk-card"><b>Its record</b><p>' + esc(r.record.text) + "</p></div>" : "") +
      r.gates.map(function (g) { return '<div class="sk-card"><div class="sk-top"><b>' + esc(g.name) + '</b><span class="sk-m ' + esc(g.state) + '">' + MARK[g.state] + "</span></div><p>" + esc(g.text) + "</p></div>"; }).join("") +
      (r.gates.length ? '<div class="sk-card"><b>Buying now, last 24h</b>' + (r.buying.map(function (b) { return coinRow(b, "Put in " + b.sol + " SOL · " + dur(b.ago_s) + " ago"); }).join("") || "<p>Nothing.</p>") + "</div>" +
      '<div class="sk-card"><b>Still holding</b><p>Only coins it bought in this period.</p>' + (r.holding.map(function (h) { return coinRow(h, h.sol == null ? "Price not known" : "Worth " + h.sol + " SOL · " + (h.pct > 0 ? "+" : "") + h.pct + "%"); }).join("") || "<p>Nothing.</p>") + "</div>" : "");
  }
  function top() {
    if (busy) return '<p class="muted" role="status">Checking ' + esc(last) + "…</p>";
    if (err) return '<p class="sk-err" role="alert">' + esc(err) + "</p>";
    if (!res) return "";
    if (res.state === "none") return '<p class="sk-err">No Solana coin found for ' + esc(last) + ". Check the name, or paste its address.</p>";
    if (res.state === "wallet") return walletHtml(res);
    if (res.state === "choose") return "<p>" + res.n + " coins use this name and none is clearly the real one. Pick yours:</p>" + res.rows.map(pick).join("");
    var v = V[res.verdict], c = res.coin, ids = res.verdict === "skip" ? res.bad : res.missing;
    return '<div class="sk-res ' + esc(res.verdict) + '"><div class="sk-top"><b>$' + esc(c.symbol) + '</b><span class="sk-v">' + v[0] + "</span></div>" +
      "<p>" + esc(coinLine(c)) + "</p>" + (res.note ? "<p>" + esc(res.note) + "</p>" : "") +
      "<p>" + esc(v[1] + (res.verdict === "ok" ? "" : ids.map(nameOf).join(", ") + ".")) + "</p>" +
      (res.dd ? '<div class="sk-dd"><b>Due diligence</b><p>' + esc(res.dd.text) + '</p><p class="muted">It says if you can buy and sell back, not if the price goes up.</p></div>' : "") +
      '<button type="button" class="sk-open" data-open="' + esc(c.mint) + '">Open coin</button></div>';
  }
  function card(s) {
    var r = !busy && res && res.state === "ok" ? res.rows.filter(function (x) { return x.id === s.id; })[0] : null;
    return '<div class="sk-card"><div class="sk-top"><b>' + esc(s.name) + "</b><small>" + esc(cap(s.bot)) + "</small>" +
      (r ? '<span class="sk-m ' + esc(r.state) + '">' + MARK[r.state] + "</span>" : "") + "</div><p>" + esc(r ? r.text : s.about) + "</p>" +
      (r && r.of ? "<p>The bigger one:</p>" + pick(r.of) : "") + "</div>";
  }
  function paint() {
    var o = document.getElementById("skillsOut"); if (!o) return;
    o.innerHTML = top() + (!busy && res && res.state === "ok" ? list.map(card).join("") : "");
    document.getElementById("skillsMarket").innerHTML = market();
  }
  // 📝 Thesis check (app/thesis.py): bullish or not, next to the real numbers. Information only.
  var TH = { bullish: ["🟢 Bullish", "ok"], neutral: ["⚪ Neutral", "wait"], bearish: ["🔴 Bearish", "skip"] }, thBusy = false;
  function crowdHtml(c) {
    function n(v, w) { return Number(v).toLocaleString("en-US") + " " + w + (v === 1 ? "" : "s"); }
    var h = c.listed == null ? "<p>FOMO holders: not known. " + esc(c.error) + "</p>" :
      "<p><b>" + (c.more ? "At least " : "") + n(c.listed, "FOMO trader") + "</b> found holding it" + (c.usd ? ", worth " + usd(c.usd) + " together" : "") + "." + (c.old ? " An older saved list." : "") + "</p>" +
      (c.total != null ? "<p>FOMO's own holder count: " + Number(c.total).toLocaleString("en-US") + ". It may include people outside FOMO.</p>" : "");
    return '<div class="sk-card"><b>👥 FOMO traders on this coin</b>' + h + (c.live ? "<p>Big trades in the last " + c.minutes + " min: <b>" + c.live.buy + " bought</b>, " + c.live.sell + " sold.</p>" : "<p>Buying now: not known, the live feed is not connected.</p>") + "</div>";
  }
  function thesisHtml(d) {
    if (d.error) return '<p class="sk-err" role="alert">' + esc(d.error) + "</p>";
    var t = d.thesis || { verdict: "neutral" }, v = TH[t.verdict], c = d.coin, f = d.fomo, h = !d.thesis ? "" : '<div class="sk-res ' + v[1] + '"><div class="sk-top"><b>The thesis</b><span class="sk-v">' + v[0] + "</span></div><p>" + esc(t.reason) + "</p>" +
      (t.facts === false ? "<p>It gives no facts you can check, only hype.</p>" : "") + (t.note ? '<p class="muted">' + esc(t.note) + "</p>" : "") + "</div>";
    if (!c) return h + '<p class="muted">Add the coin to compare it with the real numbers.</p>';
    if (c.state === "none") return h + '<p class="sk-err">No Solana coin found with that name. Check it, or paste its address.</p>';
    if (c.state === "choose") return h + "<p>" + c.n + " coins use this name. Pick yours:</p>" + c.rows.map(function (r) { return pick(r).replace("data-skq", "data-thq"); }).join("");
    if (d.crowd) h = crowdHtml(d.crowd) + h;
    if (f && !f.n) h += '<div class="sk-card"><b>Their theses</b><p>' + esc(f.error || "Nobody on FOMO wrote a thesis about this coin yet.") + "</p></div>";
    else if (f) h += '<div class="sk-card"><b>What the holders think</b>' + ["bullish", "neutral", "bearish"].map(function (k) {
      var x = f.tally[k]; return "<p><b>" + TH[k][0] + ": " + x.n + "</b>" + (x.usd ? ", holding " + usd(x.usd) : "") + "</p>";
    }).join("") + (f.n > f.holding ? "<p>" + (f.n - f.holding) + " more wrote a thesis but " + (f.n - f.holding === 1 ? "was" : "were") + " not found holding it now. Not counted.</p>" : "") + (f.old ? "<p>An older saved copy.</p>" : "") + "</div>" +
      '<details class="sk-card sk-pr"><summary>Read their theses (' + f.rows.length + ")</summary>" + f.rows.map(function (r) {
        return "<p>" + TH[r.verdict][0].split(" ")[0] + " <b>" + esc(r.name) + (r.dev ? " (the coin's dev)" : "") + "</b> " + (r.holds ? r.usd ? "holds " + usd(r.usd) : "holds it" : "not found holding") + ": " + esc(r.text) + "</p>";
      }).join("") + "</details>";
    return h + '<div class="sk-res ' + esc(c.end.state) + '"><div class="sk-top"><b>$' + esc(c.coin.symbol) + '</b></div><p><b class="sk-end">' + esc(c.end.title) + "</b></p><p>" + esc(c.end.text) + "</p>" + (c.note ? "<p>" + esc(c.note) + "</p>" : "") +
      '<button type="button" class="sk-open" data-open="' + esc(c.coin.mint) + '">Open coin</button></div>' + c.rows.map(function (r) {
        return '<div class="sk-card"><div class="sk-top"><b>' + esc(r.name) + '</b><span class="sk-m ' + esc(r.state) + '">' + MARK[r.state] + "</span></div><p>" + esc(r.text) + "</p></div>";
      }).join("");
  }
  var thFomo = false;
  function thesis(fomo) {
    thFomo = !!fomo;
    var o = document.getElementById("thesisOut"), b = document.getElementById("thesisGo"), g = document.getElementById("thesisFomo"), text = document.getElementById("thesisText").value.trim();
    if (thBusy) return;
    if (fomo && !document.getElementById("thesisCoin").value.trim()) { o.innerHTML = '<p class="sk-err" role="alert">Type a coin name or address first.</p>'; return; }
    if (!fomo && !text) { o.innerHTML = '<p class="sk-err" role="alert">Paste a thesis first.</p>'; return; }
    thBusy = b.disabled = g.disabled = true; o.innerHTML = '<p class="muted" role="status">Reading… with a coin this can take up to 30 seconds.</p>';
    DD().api("/api/thesis", { method: "POST", body: JSON.stringify({ text: fomo ? "" : text, fomo: !!fomo, coin: document.getElementById("thesisCoin").value.trim() }) }).then(function (d) { o.innerHTML = thesisHtml(d); })
      .catch(function (e) { o.innerHTML = '<p class="sk-err" role="alert">' + esc(e.message || "The check failed. Try again.") + "</p>"; }).then(function () { thBusy = b.disabled = g.disabled = false; });
  }
  // 👥 FOMO live (app/fomolive.py): coins that several FOMO traders buy or sell. Read only.
  function liveHtml(d) {
    if (!d.key) return "<p>Not on yet. Put your key in the .env file on your phone as FOMO_API_KEY=your key, then restart the desk. Never paste the key in a chat.</p>";
    var h = '<p class="muted">' + (d.connected ? "🟢 Connected" + (d.delay_s ? ", " + d.delay_s + " seconds late" : "") : "🔴 Not connected") + " · " + d.events + " big trades and theses on " + d.coins + " Solana coins in " + d.minutes + " min" +
      (d.credits != null ? " · " + Number(d.credits).toLocaleString("en-US") + " credits left" : "") + "</p>" + (d.error ? '<p class="sk-err">' + esc(d.error) + "</p>" : "");
    if (!d.rows.length) return h + "<p>No coin yet with 2 or more FOMO traders on it.</p>";
    return h + d.rows.map(function (r) {
      return '<div class="sk-card"><div class="sk-top"><b>$' + esc(r.symbol || "?") + '</b><small>' + dur(r.ago_s) + ' ago</small><span class="sk-m ' + (r.sellers > r.buyers ? "bad" : r.buyers > r.sellers ? "ok" : "") + '">' + r.buyers + " bought · " + r.sellers + " sold</span></div>" +
        (r.names.length ? "<p>Buyers: " + r.names.map(esc).join(", ") + (r.buyers > r.names.length ? " and more" : "") + "</p>" : "") + (r.text ? "<p>“" + esc(r.text) + "”</p>" : "") +
        '<button type="button" class="sk-go" data-open="' + esc(r.mint) + '">Open coin</button> <button type="button" class="sk-go" data-thf="' + esc(r.mint) + '">What holders think</button></div>';
    }).join("");
  }
  var liveLast = "";
  function live() {
    if (!on() || document.hidden || !document.getElementById("fomoLive")) return;
    DD().api("/api/fomo/live").then(function (d) { var h = liveHtml(d); if (h !== liveLast) document.getElementById("fomoLive").innerHTML = liveLast = h; }).catch(function () {});
  }
  setInterval(live, 10000);
  function check(q) {
    q = String(q || "").trim(); if (!q || busy) return;
    last = q.length > 20 ? q.slice(0, 4) + "…" + q.slice(-4) : q; busy = true; err = ""; res = null; paint();
    DD().api("/api/skills/check?q=" + encodeURIComponent(q)).then(function (d) { res = d; })
      .catch(function (e) { err = e.message || "The check failed. Try again."; }).then(function () { busy = false; paint(); });
  }
  function build() {
    var root = document.getElementById("skillsRoot"); if (!root || root.dataset.ready) return;
    root.dataset.ready = "1";
    root.innerHTML = '<h1>Agent Skills</h1><p class="muted">The checks your bots use when they vote. Type a coin to run them all, or paste a wallet address to check that wallet. It only checks, it never buys. To run them before each Agent buy, turn on Agent Skills check in the Agent settings.</p>' +
      '<form class="sk-form" id="skillsForm"><label class="sr" for="skillsQ">Coin name, coin address or wallet address</label>' +
      '<input id="skillsQ" type="text" maxlength="64" placeholder="Coin name, or address" autocomplete="off" autocapitalize="off" enterkeyhint="search"><button type="submit">Check</button></form><div id="skillsOut"></div>' +
      '<section id="thesisBox"><h2>📝 Thesis check</h2><p class="muted">See how many FOMO traders hold a coin, and how many of them are bullish or bearish. Then it looks at the real numbers. Holders often sound bullish because they want others to buy. It never buys. With a Gemini key, the theses are sent to Google Gemini.</p>' +
      '<form class="sk-form" id="thesisForm"><label class="sr" for="thesisCoin">Coin name or address</label><input id="thesisCoin" type="text" maxlength="64" placeholder="Coin name, or address" autocomplete="off" autocapitalize="off"><button type="submit" id="thesisFomo">Ask FOMO</button></form>' +
      '<p class="muted">It needs your FOMO key. The free plan is enough for about 160 coins a month.</p>' +
      '<details class="sk-pr"><summary>Paste a thesis instead</summary><label class="sr" for="thesisText">Thesis text</label><textarea id="thesisText" class="sk-area" rows="4" maxlength="4000" placeholder="Paste one or more theses"></textarea><button type="button" class="sk-go" id="thesisGo">Read the pasted text</button></details><div id="thesisOut"></div></section>' +
      '<section><h2>👥 FOMO live</h2><p class="muted">Coins that several traders in the FOMO app bought or sold. It shows only big trades, about $1,400 and up. The data comes from fomoapi.io, not from the FOMO app itself.</p><div id="fomoLive"></div></section><div id="skillsMarket"></div>';
    document.getElementById("thesisForm").addEventListener("submit", function (e) { e.preventDefault(); thesis(true); });
    document.getElementById("thesisGo").addEventListener("click", function () { thesis(); });
    document.getElementById("skillsForm").addEventListener("submit", function (e) { e.preventDefault(); check(document.getElementById("skillsQ").value); });
    root.addEventListener("click", function (e) {
      var g = e.target.closest("[data-skg]"); if (g) { group = g.dataset.skg; paint(); return; }
      var c = e.target.closest("[data-skcopy]"); if (c) { copy(prompt(c.dataset.skcopy)); return; }
      var s = e.target.closest("[data-sksay]"); if (s) { sayIt(s.dataset.sksay); return; }
      if (e.target.closest("[data-skbox]")) { var i = document.getElementById("skillsQ"); i.scrollIntoView({ block: "center" }); i.focus(); return; }
      var h = e.target.closest("[data-thq]"); if (h) { document.getElementById("thesisCoin").value = h.dataset.thq; thesis(thFomo); return; }
      var lf = e.target.closest("[data-thf]"); if (lf) { document.getElementById("thesisCoin").value = lf.dataset.thf; document.getElementById("thesisBox").scrollIntoView(); thesis(true); return; }
      var b = e.target.closest("[data-skq]"); if (!b) return;
      document.getElementById("skillsQ").value = b.dataset.skq; check(b.dataset.skq);
    });
    paint();
  }
  function open() {
    if (!on()) return;
    build(); live();
    if (!list.length && DD().api) DD().api("/api/skills").then(function (d) { list = d.skills || []; paint(); }).catch(function (e) { err = e.message; paint(); });
  }
  window.addEventListener("hashchange", open);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", open); else open();
})();
