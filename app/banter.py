"""Scripted DualDex-style agent banter. No LLM calls. Only format facts the desk actually has."""
from __future__ import annotations

import random

# (need keys, optional when-lambda name, lines of (who, text with {facts}))
# Generic templates have empty need. Never invent numbers: missing keys skip the template.

_GENERIC = [
    (("echo", "I have the history open. Where's the exit reason?"),
     ("atlas", "Check the sell entry or the history export."),
     ("echo", "Which export works better for a spreadsheet?"),
     ("ori", "CSV. JSON is easier to process in code.")),
    (("mira", "Cut at the stop. Don't wait for a bounce."),
     ("bolt", "That's what the stop is for.")),
    (("flux", "Volume without liquidity is a trap."),
     ("mira", "Check the pool before you chase the print.")),
    (("vega", "Top 10 concentration is the first safety check I look at."),
     ("mira", "Unknown means we don't check it — not that it's fine.")),
    (("bolt", "Socials don't prove a team, but none at all is a tell."),
     ("ori", "That's why some presets require them.")),
    (("iris", "A 5m spike with no 5m volume is usually noise."),
     ("flux", "I wait for the volume print.")),
    (("ori", "Calm only waits for migrated pools. Aggressive hunts fresh prints."),
     ("echo", "Balanced sits on Final plus Migrated.")),
    (("atlas", "Scan source chips pick which lists we even look at."),
     ("ori", "A single chip means only that list gets scanned.")),
    (("mira", "The daily loss limit stops the agent for the day."),
     ("vega", "A loss-streak pause only blocks new entries. Exits still run.")),
    (("echo", "Min holders is a basic filter, not a green light."),
     ("mira", "Thin holder sets still get rugged.")),
    (("bolt", "Cooldown is there so we don't chase the same print."),
     ("ori", "The agent also takes one entry per tick.")),
    (("iris", "Trailing only arms after TP1."),
     ("mira", "Don't confuse trail width with the stop.")),
    (("flux", "Buy ratio is buys over buys plus sells in the 5m window."),
     ("vega", "If DexScreener didn't print m5 txns, we leave it unchecked.")),
    (("atlas", "If a metric is unknown, the desk skips that check."),
     ("echo", "That's safer than inventing a number.")),
    (("ori", "Size times max positions should stay inside the budget."),
     ("mira", "That's what the summary card is for.")),
    (("vega", "Paper fills include fee and impact — the fill is not the quote."),
     ("bolt", "Same engine as a manual buy.")),
    (("echo", "Rug filter is not part of a preset."),
     ("ori", "It stays as you left it when you switch Calm to Aggressive.")),
    (("iris", "Max hold is a time stop, not a target."),
     ("mira", "If it's still open at the limit, we exit.")),
    (("flux", "Watch liquidity drops before entry, not just the snapshot."),
     ("bolt", "Half a pool gone is a skip.")),
    (("atlas", "Networks show where the pair actually trades."),
     ("vega", "Dex shows on the card when we have it.")),
    (("ori", "TP1 sells part of the bag. TP2 or the trail handles the rest."),
     ("iris", "Leave a runner only if that's the plan.")),
    (("mira", "Ask-before-entry logs a pass and waits."),
     ("echo", "Nothing is bought until you take the ask off.")),
    (("bolt", "Snipers, insiders, and bundlers stay unchecked when the data isn't there."),
     ("atlas", "RugCheck fills them when the report already has the share.")),
    (("echo", "Don't reuse a stale quote."),
     ("vega", "The agent skips a candidate with no fresh price.")),
    (("iris", "A chart without a time window is just a line."),
     ("flux", "Use the 5m / 1h / 6h / 24h prints we actually have.")),
]

_GROUNDED = [
    (("n_open",),
     (("echo", "How many paper positions are open?"),
      ("vega", "There are {n_open} open right now."))),
    (("n_open", "preset"),
     (("bolt", "What's on the book under {preset}?"),
      ("vega", "{n_open} open paper positions on {preset}."))),
    (("n_open", "max_open"),
     (("ori", "How full is the book?"),
      ("bolt", "{n_open} of {max_open} slots are open."))),
    (("balance",),
     (("flux", "What's the paper balance?"),
      ("vega", "Paper balance is {balance}."))),
    (("balance", "n_open"),
     (("echo", "What's left on the desk?"),
      ("vega", "Paper balance {balance}, {n_open} open."))),
    (("preset",),
     (("ori", "Which preset is loaded?"),
      ("echo", "We're on {preset}. Filters follow it until you save a change."))),
    (("preset", "agent_state"),
     (("mira", "The paper agent is {agent_state} ({preset})."),
      ("ori", "Start and Stop are on the Agent tab."))),
    (("ai_label",),
     (("atlas", "What's the AI gate doing?"),
      ("ori", "AI gate is {ai_label}."))),
    (("ai_label", "preset"),
     (("echo", "Any AI gate on {preset}?"),
      ("ori", "AI gate is {ai_label}."))),
    (("win_rate",),
     (("vega", "Closed paper trades are at a {win_rate} win rate."),
      ("mira", "That's only closed paper trades we actually have."))),
    (("win_rate", "day_pnl"),
     (("iris", "How's the paper scorecard?"),
      ("vega", "Win rate {win_rate}, agent day PnL {day_pnl}."))),
    (("day_pnl",),
     (("vega", "Agent day PnL is {day_pnl}."),
      ("mira", "The daily loss limit is still the stop."))),
    (("last_exit_sym", "last_pnl"),
     (("echo", "I have the history open. Where's the exit on ${last_exit_sym}?"),
      ("atlas", "Last close on ${last_exit_sym} was {last_pnl}."))),
    (("last_exit_sym", "last_exit_reason", "last_pnl"),
     (("mira", "We closed ${last_exit_sym} on {last_exit_reason}, PnL {last_pnl}."),
      ("vega", "That's the recorded exit, not an estimate."))),
    (("last_exit_sym", "last_pnl", "n_open"),
     (("echo", "After ${last_exit_sym} at {last_pnl}, what's left?"),
      ("vega", "{n_open} open paper positions."))),
    (("rug_skip",),
     (("echo", "Why did we skip that one?"),
      ("mira", "{rug_skip}"))),
    (("rug_filter",),
     (("atlas", "Is the rug filter on?"),
      ("ori", "Rug filter is {rug_filter}."))),
    (("win_rate", "last_exit_sym", "last_pnl"),
     (("iris", "Last close was ${last_exit_sym} at {last_pnl}."),
      ("vega", "Win rate on closed paper trades is {win_rate}."))),
]

# predicates on a few templates (index into a combined list via tag)
_ONLY_FLAT = ("n_open",), (("mira", "The book is flat — no open paper positions."),
                           ("bolt", "Waiting on the next pass."))
_ONLY_OPEN = ("n_open", "balance"), (("flux", "There's size in the book."),
                                    ("vega", "{n_open} open, paper balance {balance}."))


def _ok(need, facts, pred=None):
    if any(facts.get(k) is None for k in need):
        return False
    return pred(facts) if pred else True


def _lines(rows, facts):
    out = []
    for who, text in rows:
        try:
            out.append((who, text.format(**facts)))
        except (KeyError, ValueError):
            return None
    return out


def templates():
    """All templates as (need, pred, lines)."""
    items = []
    for lines in _GENERIC:
        items.append(((), None, lines))
    for need, lines in _GROUNDED:
        items.append((need, None, lines))
    items.append((_ONLY_FLAT[0], lambda f: f.get("n_open") == 0, _ONLY_FLAT[1]))
    items.append((_ONLY_OPEN[0], lambda f: (f.get("n_open") or 0) > 0, _ONLY_OPEN[1]))
    return items


TEMPLATES = templates()  # 25 generic + 18 grounded + 2 predicates = 45


def pick(facts: dict, rng: random.Random | None = None, avoid: int | None = None) -> tuple[int, list[tuple[str, str]]] | tuple[None, None]:
    rng = rng or random
    ready = []
    for i, (need, pred, lines) in enumerate(TEMPLATES):
        if i == avoid:
            continue
        if not _ok(need, facts, pred):
            continue
        rendered = _lines(lines, facts)
        if rendered and 2 <= len(rendered) <= 4:
            ready.append((i, rendered))
    if not ready:
        return None, None
    return rng.choice(ready)
