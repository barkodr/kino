import asyncio
import importlib.util
import json
import os
import subprocess
import time
from pathlib import Path

import httpx
import pytest
from starlette.requests import Request

import app as kino

H = {"X-Kino": "1"}


@pytest.fixture(scope="module")
def fid():
    kino.db()
    files, titles = kino.scan_fs()
    kino.LIB.update(files=files, titles=titles)
    return next(iter(files))


async def client():
    c = httpx.AsyncClient(transport=httpx.ASGITransport(app=kino.app), base_url="http://kino.test", headers=H)
    r = await c.post("/api/profiles/1/select")
    assert r.status_code == 200
    return c


def test_slow_storage_does_not_freeze_the_server(fid, monkeypatch):
    """Looking up the size of a file on the Storage Box ran on the event loop, so a slow or frozen sshfs stopped every
    other request (healthz included) until it answered"""
    real = os.path.getsize

    def slow(p):
        if str(p).endswith(".mp4"):
            time.sleep(1.5)
        return real(p)
    monkeypatch.setattr(os.path, "getsize", slow)

    async def go():
        c = await client()
        gaps, stop = [0.0], asyncio.Event()

        async def ticker():
            # How long the event loop went without getting to run anything else
            last = time.time()
            while not stop.is_set():
                await asyncio.sleep(0.02)
                gaps[0] = max(gaps[0], time.time() - last)
                last = time.time()
        tk = asyncio.create_task(ticker())
        r = await c.get(f"/api/stream/{fid}/direct", headers={"Range": "bytes=0-99"})
        stop.set()
        await tk
        await c.aclose()
        return gaps[0], r.status_code, len(r.content)
    gap, ps, n = asyncio.run(go())
    assert ps == 206 and n == 100
    assert gap < 0.8, f"the event loop stood still for {gap:.1f}s behind a slow file lookup"


def test_outside_player_link_counts_as_library_playing(fid):
    """Open in VLC (/api/x) reads the library file like a direct play, the background jobs have to know about it"""
    url = kino.ext_link(fid, "127.0.0.1", "film")
    path, _, query = url.partition("?")
    scope = {"type": "http", "method": "GET", "path": path, "raw_path": path.encode(), "query_string": query.encode(),
             "headers": [(b"range", b"bytes=0-")], "client": ("127.0.0.1", 1), "server": ("kino.test", 80), "scheme": "http"}

    async def go():
        resp = await kino.ext_play(fid, path.rsplit("/", 1)[1], Request(scope))
        if asyncio.iscoroutine(resp):
            resp = await resp
        it = resp.body_iterator
        await it.__anext__()
        during = kino.WATCH["direct"]
        await it.aclose()
        return during, kino.WATCH["direct"]
    during, after = asyncio.run(go())
    assert during == 1 and after == 0


def test_recording_worker_survives_a_bad_path_at_start():
    """A recording left at 'recording' whose file can't be looked at (a dropped Storage Box) stopped the recording worker for good"""
    d = kino.db()
    d.q("DELETE FROM recordings")
    d.q("INSERT INTO recordings (profile_id, cid, channel, title, start, stop, state, path, size, created) VALUES (1,'c','C','old',0,1,'recording',?,0,0)",
        ("/" + "a" * 5000,))  # a name too long to stat raises, like ENOTCONN from a dead sshfs
    d.q("INSERT INTO recordings (profile_id, cid, channel, title, start, stop, state, path, size, created) VALUES (1,'c','C','missed',?,?,'scheduled',NULL,0,0)",
        (time.time() - 100, time.time() - 50))

    async def go():
        t = asyncio.create_task(kino.rec_worker())
        await asyncio.sleep(0.5)
        died = t.done()
        t.cancel()
        return died
    died = asyncio.run(go())
    assert not died, "the recording worker stopped"
    row = d.q("SELECT state, error FROM recordings WHERE title = 'missed'")[0]
    assert row["state"] == "failed" and "Missed" in row["error"]


@pytest.mark.parametrize("path,body", [("/api/watched", {"title_id": [1]}), ("/api/watched", {"file_id": {"a": 1}}),
                                       ("/api/rate", {"title_id": [1], "value": 1}), ("/api/mylist", {"title_id": {"a": 1}})])
def test_odd_ids_are_a_client_error_not_a_crash(fid, path, body):
    async def go():
        c = await client()
        r = await c.post(path, json=body)
        await c.aclose()
        return r.status_code
    assert 400 <= asyncio.run(go()) < 500


def test_profile_prefs_that_are_not_an_object_are_a_400(fid):
    async def go():
        c = await client()
        r = await c.put("/api/profile", json={"prefs": "str"})
        await c.aclose()
        return r.status_code
    assert 400 <= asyncio.run(go()) < 500


def load_watchdog(tmp_path):
    spec = importlib.util.spec_from_file_location("kino_watchdog", Path(__file__).resolve().parent.parent / "deploy" / "kino-watchdog.py")
    w = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(w)
    w.STATUS = tmp_path / "status.json"
    return w


def test_watchdog_writes_its_status_when_a_remount_hangs(tmp_path, monkeypatch):
    """systemctl restart of the mount timing out raised out of main, so the status the Server page shows was never updated"""
    w = load_watchdog(tmp_path)
    w.STATUS.write_text(json.dumps({"ok": True, "remounts": 0}))
    monkeypatch.setattr(w, "responsive", lambda: False)
    monkeypatch.setattr(w.time, "sleep", lambda s: None)

    def run(cmd, **kw):
        if cmd[0] == "systemctl":
            raise subprocess.TimeoutExpired(cmd, kw.get("timeout"))
        if cmd[0] == "systemd-escape":
            return subprocess.CompletedProcess(cmd, 0, "srv-torbox.mount\n", "")
        return subprocess.CompletedProcess(cmd, 1, "", "mount: failed")
    monkeypatch.setattr(w.subprocess, "run", run)
    w.main()
    st = json.loads(w.STATUS.read_text())
    assert st["ok"] is False and st["remounts"] == 1 and st["last_error"]
