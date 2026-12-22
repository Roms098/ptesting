# GMGN Guide preset: design

**Status:** approved by the owner in chat on 2026-12-22 (smart wallets = bonus, not required).

## Why
The owner sent a recording of a Medium article, "24/7 Solana memecoin sniper" (Coinmonks, May 2026), and asked to use its
filters step by step. The article trades real SOL through GMGN keys. This desk is paper only, so only its rules are used.

## Goals
- A new Agent preset, **GMGN Guide**, that runs the article's rules in order and stops at the first one that fails.
- The screen says which step stopped a coin, with the number (`Step 2 ✗ liquidity only 40% locked`).
- A Journal shows which rule skipped the most coins, and how those coins did afterwards.

## Not in scope
Real trades, GMGN keys or API, Claude on a schedule, a server. Existing presets and Copy buys do not change.

## The rules
| Step | Rule | Missing data |
|---|---|---|
| 1 Find | trending source; younger than 24 h; liquidity >= 30 SOL | wait |
| 2 Safety | mint and freeze authority off; no "can't sell" sign; sell tax <= 5%; liquidity >= 90% locked or burned (bonding curve: nothing to lock); top wallet <= 15% | wait |
| 3 Crowd | top 10 <= 25%; >= 50 holders | wait |
| | bundlers < 30%; snipers <= 20% of supply (the article counts 70 snipers, the desk has no count) | shown as "not known", does not block: the desk's sources often never report them |
| 4 Smart money | 3+ tracked wallets still holding = bonus score, so it is bought first | no bonus |
| 5 Desk checks | the desk's own guard rails and entry checks (pump, $10K floor, rug badge, fresh price) stay on | as today |

A known failure in any step beats a wait in an earlier step.

- Size 0.1 SOL, 5 open, day loss 20% of the 5 SOL budget = 1 SOL, then the Agent stops until Start.
- Exits, on the price move: +60%, -25%, -15% within the first 5 minutes, a tracked wallet sells. Plus the rug exits.
- Off for this preset: breakeven stop, take-profit-again, free ride, fade, stale and flat exits, trailing, max hold. The
  owner's saved take-profit ladder and "hold strong coins" pause for trades opened by this preset and come back after it.

## Approaches
1. **New preset with its own ordered check (chosen).** Leaves other presets alone and gives the step display.
2. Only a preset with numbers in existing settings. Smallest, but has no tax / top wallet / lock rules and no order.
3. The article's own setup (Claude + GMGN skills on a timer). Needs keys and real SOL; checks stops every 2 minutes, the
   desk checks every 3 seconds.

## Data
- Sell tax and "can't sell" settings: the token's on-chain record, which the Agent already downloads.
- Top wallet, top 10 without pools, lock %: RugCheck's full report, already used by the token page.
- One coin is looked up at a time, in the background, so a slow answer never delays a sell.
