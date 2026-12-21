"""Every script and stylesheet index.html loads must have a server route (a missing one 404s and the feature silently vanishes)."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_every_local_asset_in_index_has_a_route():
    html = (ROOT / "web" / "index.html").read_text()
    main = (ROOT / "app" / "main.py").read_text()
    assets = re.findall(r'<script[^>]+src="([^"]+)"', html) + re.findall(r'<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"', html)
    local = [a.split("?")[0].lstrip("/") for a in assets if not a.startswith(("http", "//"))]
    assert "vision.js" in local
    missing = [a for a in local if f'@app.get("/{a}")' not in main]
    assert missing == []


def test_vision_gets_data_right_after_it_is_mounted():
    js = (ROOT / "web" / "agent.js").read_text()
    mount = js.index("vslot.replaceWith(window.DDVision.node())")
    assert "window.DDVision.update(data)" in js[mount:mount + 120]
