# Add-on (Stremio protocol) checks. No network: every outside request goes to an httpx mock.
# Run: python -m pytest tests/test_addon_protocol.py  (with the app's requirements installed)
import asyncio
import json
import os
import sys
import tempfile
import time
from pathlib import Path

import httpx
import pytest

TMP = tempfile.mkdtemp(prefix="kino-test-")
os.environ.update({"MEDIA_DIR": TMP + "/media", "DATA_DIR": TMP + "/data", "KINO_SECRET": "testsecret", "COOKIE_SECURE": "0",
                   "ASSUME_MOUNTED": "1", "ADDON_ALLOW_PRIVATE": "1", "OFFLINE_META": "1", "TORBOX_API_KEY": ""})
Path(TMP, "media").mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "app"))
import app as kino  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from starlette.requests import Request  # noqa: E402

BASE = "http://addon.test/x"
SEEN = []  # the requests the mock got


def mock(handler):
    def make(key="", **kw):
        kw.pop("transport", None)
        return httpx.AsyncClient(transport=httpx.MockTransport(handler), **kw)
    return make


def run(coro):
    return asyncio.run(coro)


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    kino.ADDON_CACHE.clear()
    getattr(kino, "SRC_HEADERS", {}).clear()
    kino.SRC_PROBE.clear()
    kino.INFLIGHT.clear()
    kino.db().q("DELETE FROM addons")
    kino.db().q("DELETE FROM streams")
    SEEN.clear()
    yield


def test_refresh_catalogs_runs_again_for_an_addon_added_during_a_run(monkeypatch):
    runs = []

    async def once():
        runs.append(time.time())
        await asyncio.sleep(0.05)
    monkeypatch.setattr(kino, "refresh_catalogs_once", once)

    async def go():
        first = asyncio.ensure_future(kino.refresh_catalogs())
        await asyncio.sleep(0.01)
        await kino.refresh_catalogs()  # an install while the first run is going
        await first
    run(go())
    assert len(runs) == 2


def test_unreachable_addon_gives_a_clear_error_not_a_server_error(monkeypatch):
    def handler(req):
        raise httpx.ConnectError("refused", request=req)
    monkeypatch.setattr(kino, "ac", mock(handler))
    with pytest.raises(HTTPException) as e:
        run(kino.fetch_manifest(BASE + "/manifest.json"))
    assert e.value.status_code == 502
    assert "Couldn't connect" in e.value.detail


def test_refresh_with_a_broken_manifest_is_refused(monkeypatch):
    monkeypatch.setattr(kino, "ac", mock(lambda req: httpx.Response(200, json={"err": "rate limited"})))
    with pytest.raises(HTTPException) as e:
        run(kino.fetch_manifest(BASE + "/manifest.json"))
    assert e.value.status_code == 400


def test_proxy_headers_are_cleaned():
    st = {"behaviorHints": {"notWebReady": True, "proxyHeaders": {"request": {
        "User-Agent": "Stremio", "Referer": "https://site.test/", "Host": "evil.test", "Range": "bytes=0-", "Bad Name": "x",
        "X-Inject": "a\r\nb", "X-Num": 5, "X-Bool": True}}}}
    assert kino.proxy_headers(st) == {"User-Agent": "Stremio", "Referer": "https://site.test/", "X-Num": "5"}
    assert kino.proxy_headers({"behaviorHints": {"proxyHeaders": "nope"}}) == {}
    assert kino.proxy_headers({}) == {}


def test_pd_open_sends_the_addons_headers(monkeypatch):
    def handler(req):
        SEEN.append(dict(req.headers))
        ok = req.headers.get("x-token") == "ok"
        return httpx.Response(206 if ok else 403, headers={"content-type": "video/mp4"}, content=b"\0" * 10)
    monkeypatch.setattr(kino, "ac", mock(handler))
    url = "http://cdn.test/v.mp4"
    kino.set_src_headers(url, {"X-Token": "ok"})

    async def go():
        client, up = await kino.pd_open(url, {"Range": "bytes=0-9"})
        st = up.status_code
        await up.aclose(); await client.aclose()
        return st
    assert run(go()) == 206
    assert SEEN[0]["x-token"] == "ok" and SEEN[0]["range"] == "bytes=0-9"


def add_addon(manifest):
    kino.db().q("INSERT INTO addons (url, manifest, enabled, hidden, added, updated) VALUES (?,?,1,'[]',?,?)",
                (BASE + "/manifest.json", json.dumps(manifest), time.time(), time.time()))


def fake_request():
    return Request({"type": "http", "method": "GET", "path": "/", "headers": [], "query_string": b""})


def test_streams_keep_headers_and_drop_what_cant_be_opened(monkeypatch):
    add_addon({"id": "t", "name": "T", "version": "1", "types": ["movie"], "catalogs": [],
               "resources": [{"name": "stream", "types": ["movie"], "idPrefixes": ["tt"]}]})
    streams = [
        {"name": "A", "title": "Needs headers 720p", "url": "http://cdn.test/a.mp4",
         "behaviorHints": {"notWebReady": True, "proxyHeaders": {"request": {"Referer": "https://site.test/"}}}},
        {"name": "B", "title": "Relative 480p", "url": "/b.mp4"},
        {"name": "C", "title": "Magnet", "url": "magnet:?xt=urn:btih:" + "a" * 40},
        {"name": "D", "title": "Torrent only", "infoHash": "b" * 40, "fileIdx": 1},
    ]

    def handler(req):
        if req.url.path.startswith("/x/stream/"):
            return httpx.Response(200, json={"streams": streams})
        return httpx.Response(206, headers={"content-type": "video/mp4", "content-range": "bytes 0-1023/99999999"}, content=b"\0" * 1024)
    monkeypatch.setattr(kino, "ac", mock(handler))
    p = kino.db().q("SELECT * FROM profiles LIMIT 1")
    pid = p[0]["id"] if p else 1
    res = run(kino.streams_for("movie", "tt1234567", fake_request(), 0, {"id": pid, "kids": False, "prefs": {}}))
    labels = [s["label"] for s in res["streams"]]
    assert labels == ["Needs headers 720p"]
    sid = res["streams"][0]["id"]
    row = kino.stream_row(sid)
    assert json.loads(row["headers"]) == {"Referer": "https://site.test/"}
    # After a restart the headers come back from the database
    kino.SRC_HEADERS.clear()
    kino.stream_row(sid)
    assert kino.SRC_HEADERS["http://cdn.test/a.mp4"] == {"Referer": "https://site.test/"}


def test_sources_are_split_by_language(monkeypatch):
    """English first. German and French sources stay but come after, marked alt (only played when picked). Other languages are hidden. A profile whose
    Audio Language is German gets the German ones first and not marked"""
    kino.db().q("INSERT INTO addons (url, manifest, enabled, hidden, added, updated) VALUES (?,?,1,'[]',?,?)",
                (BASE + "/y/manifest.json", json.dumps({"id": "t2", "name": "T2", "version": "1", "types": ["movie"], "catalogs": [],
                                                        "resources": [{"name": "stream", "types": ["movie"], "idPrefixes": ["tt"]}]}), time.time(), time.time()))
    streams = [{"name": "A", "title": f"{t} 1080p", "url": f"http://cdn.test/{i}.mp4"} for i, t in enumerate(
        ["Movie 2020 GERMAN", "Movie 2020 RUS", "Movie 2020 TRUEFRENCH", "Movie 2020 ENG", "Movie 2020"])]

    def handler(req):
        if "/y/stream/" in req.url.path:
            return httpx.Response(200, json={"streams": streams})
        return httpx.Response(206, headers={"content-type": "video/mp4", "content-range": "bytes 0-1023/99999999"}, content=b"\0" * 1024)
    monkeypatch.setattr(kino, "ac", mock(handler))
    pid = (kino.db().q("SELECT * FROM profiles LIMIT 1") or [{"id": 1}])[0]["id"]
    res = run(kino.streams_for("movie", "tt7654321", fake_request(), 0, {"id": pid, "kids": False, "prefs": {}}))
    got = [(s["label"], s["lang"], s["alt"]) for s in res["streams"]]
    assert {g[1] for g in got[:2]} == {None, "en"} and {g[1] for g in got[2:]} == {"de", "fr"}, got
    assert all(g[2] for g in got if g[1] in ("de", "fr")) and not any(g[2] for g in got if g[1] in ("en", None))
    assert res["hidden_lang"] == 1 and not any("RUS" in g[0] for g in got)
    # A German profile: the German source first and not marked, the French one apart
    kino.SRC_HEADERS.clear()
    res = run(kino.streams_for("movie", "tt7654321", fake_request(), 0, {"id": pid, "kids": False, "prefs": {"audio_lang": "German"}}))
    first = res["streams"][0]
    assert first["lang"] == "de" and first["alt"] is False and [s["alt"] for s in res["streams"] if s["lang"] == "fr"] == [True]
