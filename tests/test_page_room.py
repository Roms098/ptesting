"""The round site guide button must not cover the last row, and Paper mode shows positions before the wallet (owner: improve the pages, Dec 24)."""
import re

CSS = open("web/app.css", encoding="utf-8").read()


def test_the_last_row_clears_the_round_button():
    fab = re.search(r"\.gd-fab \{[^}]*\+ (\d+)px\);\s*width: (\d+)px", CSS)
    room = re.search(r"#view-pulse \.col-scroll \{ padding-bottom: (\d+)px", CSS)
    assert int(room[1]) >= int(fab[1]) + int(fab[2]) + 8


def test_paper_mode_shows_positions_before_the_wallet():
    assert "body:not(.real-mode) #rbWallet { order: 1; }" in CSS and "body:not(.real-mode) #view-portfolio > .pad { order: 2; }" in CSS
