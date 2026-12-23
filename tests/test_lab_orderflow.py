import pytest
"""📊 Orderflow lab trader: buys only on the desk's BUY NOW call, sells on SELL NOW / SL / TP / time; footprints come
from the live tape first and GeckoTerminal only with spare calls. Local only, no network."""
import asyncio
import os
import random
import sqlite3
import tempfile
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")

from app import labpresets, labsim, lablive, orderflow
from app.agent import sanitize
