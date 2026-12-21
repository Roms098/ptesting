"""Paper wallet sheet: opens from the balance pill, paper only (no Send/Receive, no key or address input)."""
from pathlib import Path

JS = (Path(__file__).resolve().parent.parent / "web" / "app.js").read_text()


def test_balance_pill_opens_wallet():
    assert '$("balPill").addEventListener("click", openWallet)' in JS
    assert "function walletHtml(" in JS


def test_wallet_is_paper_only():
    body = JS[JS.index("function walletHtml("):JS.index("function openWallet(")]
    assert 'data-wl="send"' not in body and 'data-wl="receive"' not in body
    assert "<input" not in body                       # never asks for an address, key or seed
    assert "Play money only" in body
