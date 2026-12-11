"""The server's one play call (POST /api/play2): finds the sources, picks one, gets its file ready, gives back what the player needs; moves on to the
next source when one fails and to the next episode on the same play; cancels once. The lookups are faked here (they have their own tests), this is about
what the call does with them"""
import asyncio

import httpx
import pytest

import app as kino

H = {"X-Kino": "1"}


def stream(sid, lang=None, alt=False, health="good", **kw):
    return {"id": sid, "lang": lang, "alt": alt, "health": health, "label": f"src {sid}", "quality": "1080p", "addon": "A", "sound": "", "progress": None, **kw}


@pytest.fixture
def play2(monkeypatch):
    kino.db()
    st = {"streams": [], "bad_prepare": {}, "bad_info": set(), "prepared": [], "bads": [], "info_next": None}

    async def fake_streams(kind, vid, request, quick, p):
        st["asked"] = (kind, vid)
        return {"streams": st["streams"]}

    async def fake_info(fid, request, p):
        if fid in st["bad_info"]:
            raise kino.HTTPException(502, "That source didn't open")
        return {"id": fid, "next": st["info_next"], "duration": 3600}

    async def fake_prepare(job, sid, request, p):
        st["prepared"].append(sid)
        await asyncio.sleep(0)
        return st["bad_prepare"].get(sid)
    monkeypatch.setattr(kino, "streams_for", fake_streams)
    monkeypatch.setattr(kino, "file_info", fake_info)
    monkeypatch.setattr(kino, "play2_prepare", fake_prepare)
    monkeypatch.setattr(kino, "mark_stream_bad", lambda sid, why="": (st["bads"].append(sid), st.get("bad_result", {}))[1])
    monkeypatch.setattr(kino, "stream_row", lambda sid: {"id": sid, "url": "https://x.test/" + sid})
    monkeypatch.setattr(kino, "stream_row_or_none", lambda sid: {"kind": "movie", "video_id": "tt9", "name": "x"} if sid.startswith("s") else None)
    kino.PLAYS.clear()
    monkeypatch.setattr(kino, "PLAY2_GAP", 0)
    return st


async def client():
    c = httpx.AsyncClient(transport=httpx.ASGITransport(app=kino.app), base_url="http://kino.test", headers=H)
    assert (await c.post("/api/profiles/1/select")).status_code == 200
    return c


async def settle(c, pid, want=("ready", "failed", "cancelled")):
    for _ in range(60):
        v = (await c.get(f"/api/play2/{pid}?wait=1")).json()
        if v["state"] in want:
            return v
    raise AssertionError("never settled: " + str(v))


def run(coro):
    return asyncio.run(coro)


def test_plays_the_first_english_source_and_reports_the_steps(play2):
    play2["streams"] = [stream("s1", "de", alt=True), stream("s2", "en"), stream("s3", None)]

    async def go():
        c = await client()
        v = (await c.post("/api/play2", json={"kind": "series", "id": "tt1:2:3"})).json()
        assert [x["text"] for x in v["lines"]] == ["Finding S2, E3", "Getting the file ready", "Starting"] and v["state"] == "working"
        v = await settle(c, v["id"])
        await c.aclose()
        return v
    v = run(go())
    assert v["state"] == "ready" and v["ready"]["fid"] == "s2" and [x["state"] for x in v["lines"]] == ["done"] * 3
    assert [s["id"] for s in v["ready"]["sources"]] == ["s1", "s2", "s3"] and play2["prepared"] == ["s2"]


def test_a_source_that_will_not_get_ready_moves_on_to_the_next(play2):
    play2["streams"] = [stream("s1"), stream("s2"), stream("s3")]
    play2["bad_prepare"] = {"s1": ("The source is gone", True, 0)}
    play2["bad_info"] = {"s2"}

    async def go():
        c = await client()
        v = await settle(c, (await c.post("/api/play2", json={"kind": "movie", "id": "tt9"})).json()["id"])
        await c.aclose()
        return v
    v = run(go())
    assert v["ready"]["fid"] == "s3" and play2["bads"] == ["s1", "s2"]


def test_nothing_plays_ends_with_one_message_and_a_retry(play2):
    play2["streams"] = [stream("s1"), stream("s2")]
    play2["bad_prepare"] = {"s1": ("Source one is broken", True, 0), "s2": ("Source two is broken", True, 0)}

    async def go():
        c = await client()
        v = await settle(c, (await c.post("/api/play2", json={"kind": "movie", "id": "tt9"})).json()["id"])
        await c.aclose()
        return v
    v = run(go())
    assert v["state"] == "failed" and v["retry"] is True and "broken" in v["error"] and v["ready"] is None


def test_german_and_french_only_when_asked_for(play2):
    play2["streams"] = [stream("sg", "de", alt=True), stream("sf", "fr", alt=True)]

    async def go():
        c = await client()
        a = await settle(c, (await c.post("/api/play2", json={"kind": "movie", "id": "tt9"})).json()["id"])
        b = await settle(c, (await c.post("/api/play2", json={"kind": "movie", "id": "tt9", "lang": "fr"})).json()["id"])
        await c.aclose()
        return a, b
    a, b = run(go())
    assert a["ready"]["fid"] == "sg"       # only alt ones exist, so they are all there is
    assert b["ready"]["fid"] == "sf"       # asked for French: the French one


def test_no_sources_and_not_out_yet_say_so(play2, monkeypatch):
    async def go():
        c = await client()
        v = await settle(c, (await c.post("/api/play2", json={"kind": "series", "id": "tt1:1:1"})).json()["id"])
        await c.aclose()
        return v
    assert "no public domain copy" in run(go())["error"]


def test_the_next_episode_and_a_broken_source_use_the_same_play(play2):
    play2["streams"] = [stream("s1"), stream("s2")]
    play2["info_next"] = {"id": None, "video_id": "tt1:1:2", "season": 1, "episode": 2}

    async def go():
        c = await client()
        v = await settle(c, (await c.post("/api/play2", json={"kind": "series", "id": "tt1:1:1"})).json()["id"])
        pid = v["id"]
        assert v["ready"]["next"]["video_id"] == "tt1:1:2"
        # the source breaks half way: the next one, from the same place
        play2["streams"] = [stream("s1"), stream("s2")]
        r = (await c.post(f"/api/play2/{pid}/source-failed", json={"fid": "s1", "pos": 600, "why": "broke"})).json()
        assert r["state"] == "working" and r["step"] == 2
        v2 = await settle(c, pid)
        # then the next episode
        n = (await c.post(f"/api/play2/{pid}/next")).json()
        assert [x["text"] for x in n["lines"]][0] == "Finding S1, E2" and n["state"] == "working"
        v3 = await settle(c, pid)
        await c.aclose()
        return v2, v3
    v2, v3 = run(go())
    assert v2["ready"]["fid"] == "s2" and v2["ready"]["from"] == 600 and "s1" in play2["bads"]
    assert v3["state"] == "ready" and play2["asked"] == ("series", "tt1:1:2")


def test_cancel_stops_it_and_only_the_owner_can_see_it(play2):
    play2["streams"] = [stream("s1")]

    async def slow(job, sid, request, p):
        await asyncio.sleep(30)

    async def go():
        kino.play2_prepare = slow
        c = await client()
        pid = (await c.post("/api/play2", json={"kind": "movie", "id": "tt9"})).json()["id"]
        await asyncio.sleep(0.2)
        assert (await c.delete(f"/api/play2/{pid}")).status_code == 200
        v = (await c.get(f"/api/play2/{pid}")).json()
        miss = await c.get("/api/play2/nope")
        await c.aclose()
        return v, miss.status_code
    v, miss = run(go())
    assert v["state"] == "cancelled" and miss == 404


def test_a_picked_source_plays_first_and_the_rest_are_there_for_when_it_breaks(play2):
    """The Sources list and every card that knows its stream start with {file: sid}: that source first, the others as fallbacks (a German or French pick only
    falls back to its own language), the whole list for the player's Sources menu"""
    play2["streams"] = [stream("s1"), stream("s2"), stream("sg", "de", alt=True), stream("sg2", "de", alt=True)]
    play2["bad_prepare"] = {"sg": ("gone", True, 0)}

    async def go():
        c = await client()
        a = await settle(c, (await c.post("/api/play2", json={"file": "s2"})).json()["id"])
        b = await settle(c, (await c.post("/api/play2", json={"file": "sg"})).json()["id"])
        await c.aclose()
        return a, b
    a, b = run(go())
    assert a["ready"]["fid"] == "s2" and [s["id"] for s in a["ready"]["sources"]] == ["s1", "s2", "sg", "sg2"] and a["ready"]["play"] == {"kind": "movie", "id": "tt9"}
    assert b["ready"]["fid"] == "sg2"          # sg would not get ready, the other German one is next and never an English one


def test_exclude_skips_sources_already_tried(play2):
    play2["streams"] = [stream("s1"), stream("s2"), stream("s3")]

    async def go():
        c = await client()
        v = await settle(c, (await c.post("/api/play2", json={"kind": "movie", "id": "tt9", "exclude": ["s1", "s2"]})).json()["id"])
        await c.aclose()
        return v
    assert run(go())["ready"]["fid"] == "s3" and play2["prepared"] == ["s3"]


def test_a_busy_host_goes_last_and_the_note_says_what_is_happening(play2):
    play2["streams"] = [stream("s1", host="busy.test"), stream("s2", host="busy.test"), stream("s3", host="other.test")]
    play2["bad_prepare"] = {"s1": ("the source is busy (too many requests)", True, 5)}
    seen = []

    async def go():
        c = await client()
        pid = (await c.post("/api/play2", json={"kind": "movie", "id": "tt9"})).json()["id"]
        v = await settle(c, pid)
        await c.aclose()
        return v
    v = run(go())
    # s1 was busy, so s2 (same host) is behind s3 (another host)
    assert play2["prepared"] == ["s1", "s3"] and v["ready"]["fid"] == "s3" and play2["bads"] == []


def test_the_daily_bandwidth_limit_stops_it_with_one_message(play2):
    play2["streams"] = [stream("s1"), stream("s2")]
    play2["bad_prepare"] = {"s1": ("something", True, 0)}
    play2["bad_result"] = {"busy": True, "limit": "TorBox's daily bandwidth limit is used up"}

    async def go():
        c = await client()
        v = await settle(c, (await c.post("/api/play2", json={"kind": "movie", "id": "tt9"})).json()["id"])
        await c.aclose()
        return v
    v = run(go())
    assert v["state"] == "failed" and "daily bandwidth" in v["error"] and v["retry"] is False and play2["prepared"] == ["s1"]


def test_source_failed_with_the_limit_and_busy_answers(play2):
    play2["streams"] = [stream("s1", host="h.test"), stream("s2", host="h.test"), stream("s3", host="o.test")]

    async def go():
        c = await client()
        pid = (await c.post("/api/play2", json={"kind": "movie", "id": "tt9"})).json()["id"]
        await settle(c, pid)
        play2["bad_result"] = {"busy": True, "host": "h.test"}
        await c.post(f"/api/play2/{pid}/source-failed", json={"fid": "s1", "pos": 10, "why": "429"})
        v = await settle(c, pid)
        play2["bad_result"] = {"busy": True, "limit": "daily bandwidth"}
        await c.post(f"/api/play2/{pid}/source-failed", json={"fid": "s3", "pos": 10, "why": "x"})
        w = await settle(c, pid)
        await c.aclose()
        return v, w
    v, w = run(go())
    assert v["ready"]["fid"] == "s3"          # s2 is on the busy host, so the other host first
    assert w["state"] == "failed" and "daily bandwidth" in w["error"]


def test_source_failed_twice_and_poll_contract_the_app_relies_on(play2):
    """What the Android player does after a source breaks: POST source-failed {fid, pos, why}, then poll GET /api/play2/{id}?wait=8&v=N until ready. A second
    source-failed for the same source (a double press) must not break it, and the view after it must be working (step 2) and then ready with the next source,
    where to start from and the list for the Sources menu"""
    play2["streams"] = [stream("s1"), stream("s2"), stream("s3")]

    async def go():
        c = await client()
        v = await settle(c, (await c.post("/api/play2", json={"kind": "movie", "id": "tt9"})).json()["id"])
        pid = v["id"]
        a = (await c.post(f"/api/play2/{pid}/source-failed", json={"fid": "s1", "pos": 321.5, "why": "stalled"})).json()
        b = (await c.post(f"/api/play2/{pid}/source-failed", json={"fid": "s1", "pos": 321.5, "why": "stalled"})).json()
        w = await settle(c, pid)
        await c.aclose()
        return a, b, w
    a, b, w = run(go())
    assert a["state"] == "working" and a["step"] == 2 and b["state"] in ("working", "ready")
    assert w["state"] == "ready" and w["ready"]["fid"] == "s2" and w["ready"]["from"] == 321.5
    assert [s["id"] for s in w["ready"]["sources"]] == ["s1", "s2", "s3"] and play2["bads"].count("s1") == 1
