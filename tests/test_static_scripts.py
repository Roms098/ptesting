"""Every script index.html loads must have a route, or the feature silently never appears."""
import re
from pathlib import Path

from app.main import app

WEB = Path(__file__).resolve().parent.parent / "web"


def test_every_local_script_is_routed():
    srcs = re.findall(r'<script src="([\w.-]+\.js)"', (WEB / "index.html").read_text())
    routes = {getattr(r, "path", None) for r in app.routes}
    assert srcs and [s for s in srcs if "/" + s not in routes] == []
