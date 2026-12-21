# AI handoff: ptesting (read this first)

Give this file to any AI bot that will change this repo. Keep the "Latest updates" log at the bottom current: add one entry per change, newest first.

## What this is
- A paper-trading desk (PAPER only, no real orders) with a Python backend in `app/`, browser UI in `web/`, tests in `tests/`.
- The owner runs it in **Termux** on a phone and updates it by dropping a zip, not by editing files by hand.

## How the owner applies an update (deliver changes this way)
Deliver a zip whose root folder is `ptesting-main/` and which contains **only the changed files** (plus new tests). The owner runs:

```
cd ~
rm -rf ~/tmp-new
unzip -o ~/storage/downloads/<zipname>*.zip -d ~/tmp-new
cp -r ~/tmp-new/ptesting-main/. ~/ptesting/
cd ~/ptesting
git add app tests web
git commit -m "<message>"
git push
```

Rules: start from the owner's **latest uploaded repo zip**, never from an older copy; do not ship `.bak_*` files; give the owner the Termux block above with the right zip name; restart the desk after app changes.

## Map of the code
- `app/agent.py`: the Paper Agent (`AgentEngine`), presets, settings (`sanitize`, `NUM_KEYS`, `INT_KEYS`), entries/exits, Mirror mode.
- `app/labsim.py`: the lab simulator. Traders: quality, momentum (Alert momentum), scalper, copy, heaters, early. Each has a champion and challengers that auto-tune. Has `rug_guard` (exit on first sign of a rug, off switch `LAB_RUG_GUARD=0`).
- `app/labarena.py`: the arena of 16 bots (`ARENA_SIZE`). Seat 11 is the pinned bot (`PINNED_SLOT`); 4 more pinned seats (`EXTRA_PINS`) make the **top 1-5** cards in the Lab tab. `events_since(seq, slot)` returns their buys and sells.
- `app/lablive.py`: runs the lab inside the desk and builds candidates from the live feed.
- `app/labpresets.py`, `app/lab_presets.json`, `app/lab_seed.db`: map lab champions to Agent presets, plus seed data.
- `app/footprint.py`, `app/orderflow.py`: order-flow footprint. The Agent uses it (`of_gate`, `of_exit`). The lab simulator (`labsim`, `lablive`) has **no** order-flow gate in the current repo.
- `app/main.py`: API routes and wiring. `web/lab.js` is the Lab tab, `web/agent.js` the Agent tab.
- Tests are plain pytest-style files in `tests/`. Some need `fastapi`/`httpx`; run what the environment allows and say what could not be run.

## Mirror ("Copy buys") settings
- `mirror_arena` (bool): copy arena bots instead of the Agent's own scanning.
- `mirror_slot` (int 1-16): single seat to copy (default 11).
- `mirror_slots` (list, max 5): several seats at once; empty list means use `mirror_slot`.
- The Agent skips a bot buy older than 90 s, never replays old trades when seats change, and only the bot a coin was copied from closes it (after a restart any copied bot's sell closes it).
- Copied positions count against the Agent's `max_open`: raise it when copying several bots.

## Things to be careful about
- `apply_of_fast.py` once patched `app/agent.py` and `app/coin.py` (order-flow fast mode) and left `app/agent.py.bak_offast` and `app/coin.py.bak_offast`. Do not commit those backups (`git add app` would pick them up; add `*.bak_offast` to `.gitignore`).
- An earlier "Bot#11 + orderflow" lab trader was built on an **older** copy of the repo and then dropped by the owner. It is **not** part of the current lab. Leftovers may exist in the repo: `bot11of` mappings in `app/labpresets.py`, `tests/test_bot11of.py`, and an edited `tests/test_lab_traders_and_apply.py`. Those tests fail against the current `labsim.py`. Check with the owner before removing or reviving them.
- Never add real-money trading, keys, or network calls to tests.

## Post-buy rug guard for copied positions (paper)
- `post_guard` (bool, default on, copied positions only): every 3 s tick a copied position is checked by `_post_guard` in `app/agent.py`; it sells 100% (reason `rug_guard`, slip 95) when liquidity falls `pg_liq_drop_pct` (default 25) from its high since the buy, when liquidity that was known is missing for `PG_UNKNOWN_TICKS` ticks, or when price falls `pg_dump_pct` (default 25) inside `PG_DUMP_S` (30 s). State is in memory (`_pg`), seeded at the buy. Once a copied position is up `pg_profit_pct` (10) net the limits tighten (`pg_liq_drop_profit_pct` 10, `pg_dump_profit_pct` 12) and, with `pg_warn`, the `rugrisk.early_exit` warning signs also sell it, so winners are ridden but profit is locked before a rug. It never blocks a buy: an earlier entry gate (liquidity floor) stopped the desk trading and was removed.
- Why: the lab sells a drained pool at the last quote (no impact model), but the Agent simulates impact, so by the time the mirrored bot's own `rug-liq` sell arrives the Agent's sell is blocked and the position is written off at 0. The guard sells earlier, on the Agent's own ticks.
- Lab numbers for the rug guard (`rug-liq` +28% on tracking coins, -27.5% on real rugs) assume a sell at the last quote, so they are optimistic.

## Rug handling (paper)
- A rug write-off needs TWO sources: DexScreener says dead/drained AND GeckoTerminal agrees (`_rug_confirmed` in `app/agent.py`). One source alone never writes a position off (`tests/test_agent.py`).
- A sell blocked by >= 90% simulated impact (`RUG_SELL_IMPACT_PCT`) sets a drained-pool hint for 10 minutes (`RUG_HINT_S`); with the hint, ONE GeckoTerminal reading is enough instead of two 20 s apart.
- `Store.write_off(..., drained=True)` books a drained pool at **0 proceeds** (full loss), because the last quote is stale and `simulate_impact` treats missing liquidity as only 0.5% impact. Never credit a stale quote for a rug.

## Latest updates (newest first)
- 2026-12-21: **Copy buys: loss-streak pause now works, and no re-copying a coin we sold as a rug.** (1) In Copy mode (`mirror_arena`) the "Pause after N losses" setting never started a pause: the check lived only in the scanning entry path, which Copy mode returns before. A pause set earlier also never auto-resumed in Copy mode. Both paths now share `_entries_paused` (`app/agent.py`): after `pause_losses` (default 4) losing sells in a row, copy buys wait `pause_resume_min` (default 30) minutes; copy sells and all exits keep running; skipped buys log `Mirror: skipped X (paused ...)`. (2) New `mirror_rug_ban_h` (default 24, 0 = off, max 168): a coin we sold as a rug (`RUG` write-off, `rug_guard`, `rug_early`) is not copied again for that many hours (`_rug_exit_age`); scalper bots often re-buy the same dying coin. A plain stop loss does not ban. Files: `app/agent.py`, `tests/test_mirror_streak_ban.py`, `AI_HANDOFF.md`. Suite: 422 pass, same 20 known failures as below.
- 2026-12-21: **Smoother long runs on the phone.** (1) `Feed._gc` (`app/feeds.py`) now also empties 9 per-mint side tables (`holders_checked`, `gt_px`, `supply`, `xflag`, `quote_cache`, ...) for coins that left `tokens` and aren't held; they used to keep one entry per coin ever seen. (2) `AgentEngine._prune_logs` (`app/agent.py`, every 10 min in `run`) drops log/skip throttle entries older than 1 h and expired skips. (3) `web/app.js` `paintList` skips hidden Pulse columns/views (was rebuilding ~900 rows every 5 s on a phone that shows one column); column toggles moved before the paint loop and `showView("pulse")` repaints. (4) `web/orderflow.js` stops polling while the screen is off. (5) `.gitignore` ignores `*.bak_*` and `*.zip`. Tests: `tests/test_feed_gc.py`, `tests/test_agent_prune.py`; `tests/test_gt_throttle.py` (default 6/min, `sys.executable` instead of `.venv/bin/python`) and `tests/test_post_buy_guard.py` (`mirror_gate` default on) updated to today's behaviour. Checked in headless Chrome at 412 px and 1400 px: hidden columns stay empty until tapped, then fill; no page errors. Suite: 413 pass; the 20 still failing are `test_bot11of.py`, `test_footprint_agent.py`, `test_lab_arena.py` (pinned role), `test_lab_traders_and_apply.py::test_seeding_fresh_and_existing_3_trader_db`, which expect lab features not in the current code (owner to decide). Async tests need `pytest-asyncio` with `-o asyncio_mode=auto`.
- 2026-12-21: **Smaller size for risky copy buys.** `mirror_risky_x` (default 0.5, 1 = off): a mirrored buy rated `risky` by `rugrisk` is still bought, at that fraction of the size. Files: `app/agent.py`, `tests/test_mirror_risky_size.py`, `AI_HANDOFF.md`.
- 2026-12-21: **Switches for the copy gate and post-buy guard.** `web/agent.js` Copy Trade card now shows on/off switches for `mirror_gate` and `post_guard` (same settings endpoint as the other switches). Files: `web/agent.js`, `AI_HANDOFF.md`.
- 2026-12-21: **GeckoTerminal window refresh limited to held positions.** `gt_windows_once` (the `/tokens/multi` call that hit 429) used to refresh every listed coin, about 370 a minute, whenever DexScreener was down. It now refreshes only held positions. Set `GT_WINDOWS_ALL=1` to restore the old behaviour. Side effect: while DexScreener is down, Pulse and Heaters have no 5m/1h windows for coins you don't hold. Files: `app/feeds.py`, `AI_HANDOFF.md`.
- 2026-12-21: **GeckoTerminal rate limit lowered.** The 429 hit at 12 calls/min on the phone's IP, so the default `GT_CALLS_PER_MIN` is now 6 (`app/feeds.py`, `RateLimiter`). Override with the env var. Files: `app/feeds.py`, `AI_HANDOFF.md`. Watch for `GeckoTerminal 429` in the server log.
- 2026-12-21: **Lab arena: ranks 10-16 hidden (display only).** `web/lab.js` `HIDE_RANKS` now covers ranks 10 to 16, for the arena leaderboard table (filtered before the top-10 cut) and the pinned bot cards. The arena is all scalper bots, so this hides scalper ranks 10-16. Simulator unchanged. Files: `web/lab.js`, `AI_HANDOFF.md`.
- 2026-12-21: **Lab tab: hidden cards (display only).** `web/lab.js` no longer shows the Quality and Copy Trade trader cards, or the arena cards for ranks 14 and 15 (`HIDE_TRADERS`, `HIDE_RANKS`). The simulator still runs them; only the display changed. Files: `web/lab.js`, `AI_HANDOFF.md`. To bring them back, empty those two lists.
- 2026-12-21: **Post-buy guard: profit tier recomputed every tick.** The tight winner limits (liquidity -10%, price -12%) used to stick after a copied position had been up 10%, so a losing position that dipped 12% was sold as 'in profit (-3% net)' (Ratbrain, -0.0035 SOL). Now the tier follows the current net (`won = net >= pg_profit_pct` in `_post_guard`, `app/agent.py`). Checked with stubbed imports: a winner at +12% still sells on a 13% drop, a loser at -3% sells on a 30% drop, and holds on a 12% dip. Files: `app/agent.py`, `AI_HANDOFF.md`.
- 2026-12-21: **Copy-buy gate (`mirror_gate`, default on).** Most copied coins rugged, so a copy buy is skipped when the rug level is `rug` or mint or freeze authority is on (`_mirror_gate` in `app/agent.py`). RugCheck is not a copy-gate reason: it flagged too many coins and stopped all copies. Top-10 concentration and softer risk levels still copy, so trading stays frequent. Skips show as `copy gate: ...`. Files: `app/agent.py`, `AI_HANDOFF.md`. Not yet run: `httpx` was missing in the test sandbox, so `tests/test_post_buy_guard.py` and the rest of the suite still need a run.
- 2026-12-21: **Post-buy rug guard for copied positions** (sell or hold on every tick after a copy buy). Most copied coins rugged (SOLCODE, VADUCK, AIDEN). Files: `app/agent.py` (`post_guard`, `_post_guard`, `_pg_seed`, hook in `tick_user` before `rug_autosell`, new sell kind `rug_guard`), `web/agent.js` (log colour), `tests/test_post_buy_guard.py`. Profit tier + early warning added. Zip: `ptesting-main-post-buy-guard-v3.zip`. No entry gate.
- 2026-12-21: **Honest rug write-offs + faster rug confirmation.** KVEIK showed +0.0121 SOL on a drained pool (a live account would have lost ~all of 0.1505 SOL). Files: `app/store.py` (`write_off` drained logic), `app/agent.py` (`_rug(drained=)`, `_rug_hint`, hint in `_rug_confirmed`), `tests/test_rug_writeoff.py`, `tests/test_agent.py` (one assertion changed: with the hint one GeckoTerminal reading is enough). Zip: `ptesting-main-rug-fix.zip` (cumulative: includes the copy-buys files).
- 2026-12-21: **Copy buys for several top-5 lab bots at once.** Files: `app/agent.py` (`mirror_slots`, `_mirror_slots`, multi-seat `_mirror`), `app/main.py` (`/api/lab` returns `mirror_slots`), `web/lab.js` (each top-bot card toggles its own Copy buys), `tests/test_mirror_multi.py`. Zip: `ptesting-main-copy-multi.zip`.
- 2026-12-21: Added this file (`AI_HANDOFF.md`).
