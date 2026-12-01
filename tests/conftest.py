"""Loads Kino against a throwaway data folder and the local stub server (tests/stubs.py), never the real Cinemeta or addons.
Run with: ~/.venvs/kino/bin/python -m pytest tests"""
import asyncio
import atexit
import os
import shutil
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, os.environ.get("KINO_APP_DIR") or str(ROOT / "app"))  # KINO_APP_DIR runs the tests against another copy (an older app.py)
sys.path.insert(0, str(ROOT / "tests"))

from stubs import Stub  # noqa: E402

STUB = Stub(tls=True)
os.environ["SSL_CERT_FILE"] = STUB.cert
TMP = tempfile.mkdtemp(prefix="kino-test-")
atexit.register(shutil.rmtree, TMP, True)
os.makedirs(f"{TMP}/media", exist_ok=True)
# A file for the range and file tests (tests/test_server_robustness.py). Any bytes do, they are never decoded.
os.makedirs(f"{TMP}/media/Movies/Big Test (2020)", exist_ok=True)
with open(f"{TMP}/media/Movies/Big Test (2020)/Big Test (2020).mp4", "wb") as _f:
    _f.write(os.urandom(3 * 1024 * 1024 + 123))
os.environ.update({
    "MEDIA_DIR": f"{TMP}/media", "DATA_DIR": f"{TMP}/data", "KINO_SECRET": "testsecret-testsecret", "COOKIE_SECURE": "0",
    "ASSUME_MOUNTED": "1", "ADDON_ALLOW_PRIVATE": "1", "TORBOX_API_KEY": "", "TORBOX_API": "http://127.0.0.1:9", "OFFLINE_META": "0",
    "CINEMETA_URL": f"{STUB.base}/cinemeta", "SEMANTIC_SEARCH": "0", "HOME_SEASON": "off",
})

import socket  # noqa: E402

# Nothing in the tests may reach the internet: any name other than the local stub fails like an unknown host
_real_gai = socket.getaddrinfo


def _local_only(host, *a, **kw):
    if host not in ("127.0.0.1", "localhost", "::1"):
        raise socket.gaierror(f"tests are offline, {host} was asked for")
    return _real_gai(host, *a, **kw)


socket.getaddrinfo = _local_only

import app as kino  # noqa: E402


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def stub():
    STUB.reset()
    return STUB


@pytest.fixture
def k(stub):
    """The app module with an empty database, no addons, no library and empty caches"""
    d = kino.db()
    for t in ("meta", "addons", "sources_seen", "seen", "watch", "streams", "ratings", "mylist"):
        d.q(f"DELETE FROM {t}")
    for t in ("banners",):
        try:
            d.q(f"DELETE FROM {t}")
        except Exception:
            pass
    kino.ADDON_CACHE.clear()
    kino.INFLIGHT.clear()
    kino.META_FULL.clear()
    kino.META_LITE.clear()
    kino.EP_INDEX.clear()
    kino.LIB.update(files={}, titles={})
    kino.HOME_FULL.clear()
    for name in ("BANNER_MEM", "BANNER_INFLIGHT", "SERIES_REFRESH_AT"):
        if hasattr(kino, name):
            getattr(kino, name).clear()
    if hasattr(kino, "BANNER_STATS"):
        for key in kino.BANNER_STATS:
            kino.BANNER_STATS[key] = 0
    kino.UP.clear()
    for name in ("SEASON_POOL", "SEASON_BUILD"):
        if hasattr(kino, name):
            getattr(kino, name).clear()
    return kino


PROFILE = {"id": 1, "name": "Test", "kids": 0, "prefs": {}}


def add_addon(k, base, manifest):
    """Installs an addon the way Settings does, straight into the table"""
    import json
    import time
    k.db().q("INSERT INTO addons (url, manifest, enabled, hidden, added, updated) VALUES (?,?,1,'[]',?,?)",
             (f"{base}/manifest.json", json.dumps(manifest), time.time(), time.time()))
