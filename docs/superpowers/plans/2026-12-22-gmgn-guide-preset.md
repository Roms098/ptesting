# GMGN Guide Preset Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A paper Agent preset that applies the GMGN article's filters in order, shows the step that stopped a coin, and keeps a journal of outcomes.

**Architecture:** `app/guide.py` holds the pure rule walk; `evaluate()` calls it when `guide_on` is set. `app/journal.py` stores decisions and what the price did next. The Agent only wires them in.

**Tech Stack:** Python 3, sqlite3, pytest; plain JS in `web/`.

**Spec:** docs/superpowers/specs/2026-12-22-gmgn-guide-preset-design.md

## Global Constraints
- Paper only. No keys, no real orders, no network calls in tests.
- Existing presets, Copy buys and open positions behave exactly as before.
- Limits: 24 h, 30 SOL, tax 5%, lock 90%, top wallet 15%, top 10 25%, 50 holders, bundlers 30%, snipers 20%, 3 smart wallets; +60 / -25 / -15% in 5 min; 0.1 SOL x 5.
- Phone layout first (412 px).

## Review Focus
- RugCheck or the chain is down: the coin waits and is asked again; it is never bought and the loop never stalls.
- Preset switched while trades are open: old trades must not gain the 5-minute exit.
- A pool's own wallet looks like a 40% "top wallet": it must not fail the coin.
- A coin fails, then later passes and is bought: the journal keeps both.
- Owner has a saved take-profit ladder: +60% must still sell everything under this preset.

### Task 1: Safety data
**Files:** Modify `app/rugfilter.py`, `app/coin.py`; Test `tests/test_guide.py`
**Interfaces:** Produces token fields `sell_tax_pct: float|None`, `no_sell: str|None` ("" = checked, fine); `coin.report_facts(rep, tok) -> {"top1", "top10", "lp_locked_pct"}` (None = unknown, pools excluded).
- [ ] Tests: classic SPL mint gives tax 0; Token-2022 fee 700 bps gives 7.0; `nonTransferable`, frozen default state and `permanentDelegate` set `no_sell`; pool wallets are excluded from top1/top10.
- [ ] See them fail, implement in `_parse_mint` / `apply` and `report_facts`, see them pass, commit.

### Task 2: Rule walk and preset
**Files:** Create `app/guide.py`; Modify `app/agent.py`, `app/smart.py`, `tests/test_presets.py`; Test `tests/test_guide.py`
**Interfaces:** Produces `guide.walk(t, cfg, sol_usd, now=None) -> {"steps": [{"n", "title", "status", "rules": [{"k","label","value","status","why"}]}], "pass": bool, "stop": None | {"n","k","label","status","why","text"}}`; `guide.wants_data(t, w, now) -> bool`; `SmartTracker.holding_counts(now) -> {mint: n}`; preset key `gmgn`; settings `guide_on`, `bleed_pct`, `bleed_min`; `AgentEngine.guide_fetch(mint)`, `AgentEngine.guide_report`.
- [ ] Tests: a clean coin passes; each rule fails alone with its number in the text; missing data waits; known failure beats wait; bundlers/snipers unknown pass; 3 holders raise the score, 0 do not block; every other preset's `evaluate` result has no `steps`.
- [ ] Tests on the engine: buys a clean coin; does not buy while waiting; fetch failure keeps waiting; +60 sells all even with a saved ladder; -15% at 2 min sells, at 6 min does not; -25% sells; old positions get no 5-minute exit.
- [ ] See them fail, implement, see them pass, commit.

### Task 3: Journal
**Files:** Create `app/journal.py`; Modify `app/agent.py`; Test `tests/test_journal.py`
**Interfaces:** Produces `Journal(store)` with `note(uid, mint, sym, verdict, step, rule, why, mc, now)`, `track(tokens, now, rugged)`, `view(uid, now)`; table `guide_journal`, key (user_id, mint, rule); `/api/agent` field `journal`.
- [ ] Tests: one row per coin and rule; a decision removes that coin's waits; first of +60% / -25% decides the outcome; nothing after 6 h; rows older than 14 days go; skip then buy keeps both.
- [ ] See them fail, implement, see them pass, commit.

### Task 4: Screen
**Files:** Modify `web/agent.js`, `web/app.css`, `web/guide.js`, `app/main.py` (scan fetches the data first); Test `tests/test_guide_ui.py`
- [ ] Preset chip and description; step list in an opened candidate and in the coin scan; Journal card on the Log tab; site-guide topic.
- [ ] Check in Chromium at 412 px against the real server with a seeded desk, no page errors. Commit.

### Task 5: Finish
- [ ] Full suite: only the 19 known failures. Independent read of the diff. Update `AI_HANDOFF.md`. Push, PR, merge.
