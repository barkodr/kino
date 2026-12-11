import asyncio
import importlib.util
import json
import os
import random
import shutil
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


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_offline_copy_of_a_damaged_file_does_not_hang(tmp_path, monkeypatch):
    """offline_make read ffmpeg's progress to the end before it read any of its errors. A damaged file gives more errors than
    the pipe holds (64 KB), ffmpeg then waits for its errors to be read and the copy stood still for ever"""
    # The shared conftest points Cinemeta at the local stub (tests need it); this test only needs the copy, so no meta lookups
    monkeypatch.setattr(kino, "OFFLINE_META", True)
    folder = kino.MEDIA_DIR / "Movies" / "Broken (2021)"
    folder.mkdir(parents=True, exist_ok=True)
    clean, bad = tmp_path / "clean.ts", folder / "Broken (2021).ts"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=25", "-t", "120", "-c:v", "libx264",
                    "-preset", "ultrafast", "-f", "mpegts", str(clean)], check=True)
    b = bytearray(clean.read_bytes())
    rnd = random.Random(1)
    for _ in range(30000):
        b[rnd.randrange(1000, len(b) - 10)] ^= 0xFF
    bad.write_bytes(bytes(b))
    # The file has to be damaged enough for ffmpeg to say more than a pipe holds, or this tests nothing
    err = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-i", str(bad), "-f", "null", "-"], capture_output=True).stderr
    assert len(err) > 256 * 1024, len(err)
    files, titles = kino.scan_fs()
    kino.LIB.update(files=files, titles=titles)
    bid = next(k for k, f in files.items() if f["path"] == str(bad))
    kino.OFFLINE_DIR.mkdir(parents=True, exist_ok=True)
    job = {"id": "hangtest", "file_id": bid, "quality": "720p", "audio": 0, "subs": "[]"}

    async def go():
        try:
            return await asyncio.wait_for(kino.offline_make(job), 90)
        except RuntimeError:
            return "ffmpeg gave up on it, fine, it did not hang"
    try:
        assert asyncio.run(go())
    finally:
        for f in kino.OFFLINE_DIR.glob("hangtest*"):
            f.unlink()
        shutil.rmtree(folder)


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


def test_an_addon_episode_can_be_marked_watched(fid):
    """Moving on from an addon episode at its credits left it half watched (the mark was refused for stream ids), so Play offered it again"""
    sid = "s_test_watch"
    kino.db().q("INSERT OR REPLACE INTO streams (id, kind, video_id, name, url) VALUES (?,?,?,?,?)", (sid, "series", "tt0000009:1:1", "x", "https://example.com/a.mp4"))

    async def go():
        c = await client()
        await c.post("/api/progress", json={"file_id": sid, "pos": 1500, "dur": 3000})
        r = await c.post("/api/watched", json={"file_id": sid, "watched": True})
        bad = await c.post("/api/watched", json={"file_id": "s_nope", "watched": True})
        await c.aclose()
        return r.status_code, bad.status_code
    ok, bad = asyncio.run(go())
    assert ok == 200 and bad == 404
    row = kino.db().q("SELECT watched FROM watch WHERE file_id = ?", (sid,))
    assert row and row[0]["watched"] == 1


def test_the_next_episode_log_reads_back_whatever_was_sent(fid):
    big = {"stage": "chain_start", "caps": "x" * 2000, "why": "y" * 500}
    assert json.loads(kino.playlog_json(big))["stage"] == "chain_start"
    assert json.loads(kino.playlog_json({"stage": "a" * 5000, "k": [1] * 2000}))
    kino.playlog("handoff", "s_test_watch", "addon", "TV app", None, None, {"stage": "player_waiting", "app": "5.9"})
    kino.db().q("INSERT INTO playlog (at, kind, data) VALUES (?, 'handoff', ?)", (time.time(), '{"broken'))   # a row cut off by the old limit

    async def go():
        c = await client()
        r = await c.get("/api/admin/playlog/handoff")
        await c.aclose()
        return r.status_code
    # Needs the admin login, which this client doesn't have: refused, not a crash
    assert asyncio.run(go()) in (401, 403)
    assert kino.playlog_loads('{"broken')["raw"]


def test_error_report_is_kept_scrubbed_and_limited(fid):
    assert kino.scrub("opened https://user.example.com/secret/path?token=abc123 and token=zzz key: k9") == "opened user.example.com and token=… key=…"

    async def go():
        c = await client()
        out = []
        r = await c.post("/api/error-report", json={"stage": "start failed", "message": "The source took too long https://cdn.example.com/a/b.mkv?sig=xyz", "fid": "s123",
                                                    "title": "Dunkirk", "app": "5.8", "events": ["chain_start ep=tt1:1:2", "lookup_ok n=3 https://x.example.com/y?token=1"], "state": "native"})
        out.append(r.status_code)
        for i in range(25):
            r = await c.post("/api/error-report", json={"message": f"again {i}"})   # the same message is counted on one row, so each is different
            out.append(r.status_code)
        out.append((await c.get("/api/admin/error-reports")).status_code)   # not the admin
        await c.aclose()
        return out
    codes = asyncio.run(go())
    assert codes[0] == 200 and 429 in codes and codes[-1] in (401, 403)
    row = kino.db().q("SELECT * FROM error_reports WHERE title = 'Dunkirk' ORDER BY id DESC LIMIT 1")[0]
    d = json.loads(row["detail"])
    assert "cdn.example.com" in row["message"] and "sig=xyz" not in row["message"] and "token=1" not in " ".join(d["client"])
    assert row["stage"] == "start failed" and row["app"] == "5.8" and row["media"] == "s123"


def test_automatic_error_reports_are_counted_and_can_be_switched_off(fid):
    async def go():
        c = await client()
        a = (await c.post("/api/error-report", json={"auto": True, "kind": "api", "stage": "api", "message": "GET /api/home 500 boom"})).json()
        b = (await c.post("/api/error-report", json={"auto": True, "kind": "api", "stage": "api", "message": "GET /api/home 500 boom"})).json()
        prof = (await c.get("/api/profile")).json() if False else None
        await c.aclose()
        return a, b
    a, b = asyncio.run(go())
    assert a == {"ok": True} and b.get("counted") is True
    rows = kino.db().q("SELECT n, auto, kind FROM error_reports WHERE message = 'GET /api/home 500 boom'")
    assert len(rows) == 1 and rows[0]["n"] == 2 and rows[0]["auto"] == 1 and rows[0]["kind"] == "api"
    # Switched off for the profile: nothing is kept
    p = kino.db().q("SELECT * FROM profiles LIMIT 1")[0]
    prefs = json.loads(p["prefs"] or "{}")
    kino.db().q("UPDATE profiles SET prefs = ? WHERE id = ?", (json.dumps({**prefs, "auto_error_reports": False}), p["id"]))
    try:
        async def off():
            c = await client()
            r = (await c.post("/api/error-report", json={"auto": True, "kind": "script", "stage": "script", "message": "never kept"})).json()
            await c.aclose()
            return r
        assert asyncio.run(off()).get("skipped") is True
        assert not kino.db().q("SELECT 1 FROM error_reports WHERE message = 'never kept'")
    finally:
        kino.db().q("UPDATE profiles SET prefs = ? WHERE id = ?", (p["prefs"], p["id"]))
