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

## Rug handling (paper)
- A rug write-off needs TWO sources: DexScreener says dead/drained AND GeckoTerminal agrees (`_rug_confirmed` in `app/agent.py`). One source alone never writes a position off (`tests/test_agent.py`).
- A sell blocked by >= 90% simulated impact (`RUG_SELL_IMPACT_PCT`) sets a drained-pool hint for 10 minutes (`RUG_HINT_S`); with the hint, ONE GeckoTerminal reading is enough instead of two 20 s apart.
- `Store.write_off(..., drained=True)` books a drained pool at **0 proceeds** (full loss), because the last quote is stale and `simulate_impact` treats missing liquidity as only 0.5% impact. Never credit a stale quote for a rug.

## Latest updates (newest first)
- 2026-12-21: **Honest rug write-offs + faster rug confirmation.** KVEIK showed +0.0121 SOL on a drained pool (a live account would have lost ~all of 0.1505 SOL). Files: `app/store.py` (`write_off` drained logic), `app/agent.py` (`_rug(drained=)`, `_rug_hint`, hint in `_rug_confirmed`), `tests/test_rug_writeoff.py`, `tests/test_agent.py` (one assertion changed: with the hint one GeckoTerminal reading is enough). Zip: `ptesting-main-rug-fix.zip` (cumulative: includes the copy-buys files).
- 2026-12-21: **Copy buys for several top-5 lab bots at once.** Files: `app/agent.py` (`mirror_slots`, `_mirror_slots`, multi-seat `_mirror`), `app/main.py` (`/api/lab` returns `mirror_slots`), `web/lab.js` (each top-bot card toggles its own Copy buys), `tests/test_mirror_multi.py`. Zip: `ptesting-main-copy-multi.zip`.
- 2026-12-21: Added this file (`AI_HANDOFF.md`).
