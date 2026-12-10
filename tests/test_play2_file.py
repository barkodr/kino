"""/api/play2 with a source picked by hand (a stream id, from the Sources list or the app's player): the other sources for the same title come along behind it so
that when it breaks the next one can be tried, and a German or French pick only falls back to its own language"""
import asyncio

import httpx
import pytest

import app as kino

H = {"X-Kino": "1"}


def stream(sid, lang=None, alt=False, **kw):
    return {"id": sid, "lang": lang, "alt": alt, "health": "good", "label": f"src {sid}", "quality": "1080p", "addon": "A", "sound": "", "progress": None, **kw}


@pytest.fixture
def play2(monkeypatch):
    kino.db()
    for sid in ("sf1", "sf2", "sf3", "sfg"):
        kino.db().q("INSERT OR REPLACE INTO streams (id, kind, video_id, name, url) VALUES (?,?,?,?,?)", (sid, "movie", "tt0000077", "x", "https://x.test/" + sid))
    st = {"streams": [stream("sf1", "en"), stream("sf2", "en"), stream("sf3", None), stream("sfg", "de", alt=True)], "prepared": [], "bad": {}}

    async def fake_streams(kind, vid, request, quick, p):
        return {"streams": st["streams"]}

    async def fake_info(fid, request, p):
        return {"id": fid, "next": None}

    async def fake_prepare(job, sid, request, p):
        st["prepared"].append(sid)
        return st["bad"].get(sid)
    monkeypatch.setattr(kino, "streams_for", fake_streams)
    monkeypatch.setattr(kino, "file_info", fake_info)
    monkeypatch.setattr(kino, "play2_prepare", fake_prepare)
    monkeypatch.setattr(kino, "mark_stream_bad", lambda sid, why="": None)
    monkeypatch.setattr(kino, "stream_row", lambda sid: {"id": sid, "url": "https://x.test/" + sid})
    kino.PLAYS.clear()
    return st


async def client():
    c = httpx.AsyncClient(transport=httpx.ASGITransport(app=kino.app), base_url="http://kino.test", headers=H)
    assert (await c.post("/api/profiles/1/select")).status_code == 200
    return c


async def settle(c, pid):
    for _ in range(60):
        v = (await c.get(f"/api/play2/{pid}?wait=1")).json()
        if v["state"] != "working":
            return v
    raise AssertionError("never settled")


def test_a_picked_source_has_the_others_behind_it(play2):
    play2["bad"] = {"sf2": ("broken", True, 0)}

    async def go():
        c = await client()
        v = await settle(c, (await c.post("/api/play2", json={"file": "sf2"})).json()["id"])
        await c.aclose()
        return v
    v = asyncio.run(go())
    # sf2 was picked and will not get ready, so the next English source plays, not the German one
    assert v["state"] == "ready" and v["ready"]["fid"] == "sf1" and play2["prepared"] == ["sf2", "sf1"]
    assert [s["id"] for s in v["ready"]["sources"]] == ["sf1", "sf2", "sf3", "sfg"]


def test_a_german_pick_falls_back_to_german_only(play2):
    play2["streams"].append(stream("sg2", "de", alt=True))
    kino.db().q("INSERT OR REPLACE INTO streams (id, kind, video_id, name, url) VALUES (?,?,?,?,?)", ("sg2", "movie", "tt0000077", "x", "https://x.test/sg2"))
    play2["bad"] = {"sfg": ("broken", True, 0), "sf1": ("must not be tried", True, 0)}

    async def go():
        c = await client()
        v = await settle(c, (await c.post("/api/play2", json={"file": "sfg"})).json()["id"])
        await c.aclose()
        return v
    v = asyncio.run(go())
    assert v["ready"]["fid"] == "sg2" and "sf1" not in play2["prepared"]
