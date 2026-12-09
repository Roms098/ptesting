"""Smart-wallet seed list: merged once on startup, only if missing; a removed seed is never re-added."""
import json, os, tempfile
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.store import Store
from app.smart import SmartTracker, SEED_PATH, check_address


class F:
    helius = None
    tokens = {}


def test_seed_file_is_valid_public_addresses():
    ws = json.load(open(SEED_PATH))["wallets"]
    assert [w["address"] for w in ws][:16] == ["DcmLCWx82t67rzCXwH98JiB6AMgweLbNUwQiqusFkQn1",
                                              "6zLffsScmCYnKh78LtteTA53zCQ9WSrEuCMiHVzBU3LR",
                                              "5BrqtHWEmdy59MwENRXyJkmg6e15RkCDc3DxqmtcTEDm",
                                              "dmuXAmcXJcdNuK264vsJQNBpVBPAx4JLujBzBMahJ6C",
                                              "5ei9tMQft2rKHmN2juxe8zQ4XyLa3p6ZqCPqGm391Qp7",
                                              "ELk16ev5Tk4MVWEeXEg1oTcTdFU9ZcosAa9koeEnEXWj", "7iXvfQtjkF1wfziGqmpkXncRsrz4iWgWD1ZyS5kcgfdP", "8zabZnzdTZVyrbpW5Vb5L9SRp4Topki9g9CTrR9BxYFm", "9HvhSPXKAgsgvw3264KtQmpuTm91Urr93SV9kAsioRLU", "AGELaTUbV1zAxRjezv4rvgafpAbjGioFDqn3b1J2UQ4c", "5vKC4XRn98Rx9c8dP7fAZCRBnmTQ1mZu6ysL2JZvtBsr", "GNK5wwYHzBUUpJPzPbZJ8owZVgEy6pmtfkd2QwM27PG6", "3ctCh8gMEGJyMJ4LJVE4ba4TJhxsz66XojUUBRdVc7Lu", "HfN9JFxwS89fERT8of2dt1it6G3P2ia5sJc5J8GkwU5k", "H2G6xK3oHaj7MgmV79nKk1vxh75MwsjvsPbDuHRqNbqF", "8ZVN9Puj6UMPESqFxkYs9PJk9Cf9m1FwZDMo1iAeA62R"]
    assert all(not check_address(w["address"]) and w["source"].startswith("seed:") and len(w["label"]) <= 32 for w in ws)


def test_seed_merges_once_and_respects_removal():
    db = os.path.join(tempfile.mkdtemp(), "t.db")
    st = Store(db)
    tr = SmartTracker(st, F())
    got = {w["address"]: w for w in tr.wallets()}
    a = "DcmLCWx82t67rzCXwH98JiB6AMgweLbNUwQiqusFkQn1"
    assert got[a]["label"] == "Top #1 Conviction" and got[a]["source"] == "seed: Gembot leaderboard #1"
    assert len(got) == len(json.load(open(SEED_PATH))["wallets"])
    tr.remove_wallet(a)
    SmartTracker(st, F())                                   # restart
    assert a not in {w["address"] for w in SmartTracker(st, F()).wallets()}
    assert len(tr.wallets()) == len(json.load(open(SEED_PATH))["wallets"]) - 1


def test_invalid_seed_is_skipped_with_a_log(caplog):
    p = os.path.join(tempfile.mkdtemp(), "seed.json")
    json.dump({"wallets": [{"address": "not-a-key-0OIl", "label": "bad"},
                           {"address": "5BrqtHWEmdy59MwENRXyJkmg6e15RkCDc3DxqmtcTEDm", "label": "ok", "source": "seed: x"}]}, open(p, "w"))
    st = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
    tr = SmartTracker(st, F())
    st.db.execute("DELETE FROM smart_wallets"); st.db.execute("DELETE FROM smart_seed_seen"); st.db.commit()
    with caplog.at_level("WARNING"):
        assert tr.seed_wallets(p) == ["5BrqtHWEmdy59MwENRXyJkmg6e15RkCDc3DxqmtcTEDm"]
    assert any("seed skipped (bad)" in r.getMessage() for r in caplog.records)


def test_seed_quality_weights_until_measured():
    from app.leaders import Leaders
    st = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
    tr = SmartTracker(st, F())
    q = {w["address"]: w["seed_q"] for w in tr.wallets()}
    assert q["DcmLCWx82t67rzCXwH98JiB6AMgweLbNUwQiqusFkQn1"] == 75 and q["dmuXAmcXJcdNuK264vsJQNBpVBPAx4JLujBzBMahJ6C"] == 30
    assert q["6zLffsScmCYnKh78LtteTA53zCQ9WSrEuCMiHVzBU3LR"] == 55
    ld = Leaders.__new__(Leaders)
    ld.smart, ld.view = tr, {"stats": {}}
    assert ld.is_good("DcmLCWx82t67rzCXwH98JiB6AMgweLbNUwQiqusFkQn1") and not ld.is_good("dmuXAmcXJcdNuK264vsJQNBpVBPAx4JLujBzBMahJ6C")
    ld.view["stats"]["dmuXAmcXJcdNuK264vsJQNBpVBPAx4JLujBzBMahJ6C"] = {"q": {"score": 70, "weak": False}}
    assert ld.is_good("dmuXAmcXJcdNuK264vsJQNBpVBPAx4JLujBzBMahJ6C")        # measured quality overrides the seed weight
