"""Checks the sandbox itself works: fakes, behaviour switches, pictures, the remote, focus and visibility, and playback in Edge.
These must pass. If one fails the scenarios after it can't be trusted"""
import httpx

from helpers import to_cw_card
from tv.harness import open_screen


def test_fakes_and_control(sandbox):
    cfg = sandbox.control(torbox={"mode": "slow", "seconds": 3})
    assert cfg["torbox"]["mode"] == "slow"
    sandbox.control(reset=True)
    m = httpx.get(sandbox.fake["cinemeta"] + "/cinemeta/meta/series/tt9900105.json").json()["meta"]
    a = httpx.get(sandbox.fake["addon"] + "/tmdb/meta/series/tt9900105.json").json()["meta"]
    assert len({v["season"] for v in m["videos"]}) == 3 and len({v["season"] for v in a["videos"]}) == 4
    st = httpx.get(sandbox.fake["addon"] + "/torrentio/stream/series/tt9900103:2:5.json").json()["streams"]
    assert len(st) == 3 and "[TB+]" in st[0]["name"] and "[TB download]" in st[2]["name"]


def test_pictures_through_kino(sandbox):
    c = sandbox.client()
    ok = c.get("/api/img", params={"u": "https://images.metahub.space/background/medium/tt9900001/img"})
    missing = c.get("/api/img", params={"u": "https://images.metahub.space/background/medium/tt9900004/img"})
    assert ok.status_code == 200 and ok.headers["content-type"].startswith("image/")
    assert missing.status_code == 404  # Northern Static has no background, like a real metahub gap


def test_home_seeded(sandbox):
    h = sandbox.client().get("/api/home").json()
    cont = next(s for s in h["shelves"] if s["id"] == "continue")
    names = [i["name"] for i in cont["items"] if not i.get("recent")]
    assert names[:3] == ["Night Shift", "Harbor Lights", "Paper Harbor"], names


def test_remote_focus_and_visibility(sandbox, br):
    with open_screen(sandbox.url, "tv", br=br, name="selftest-remote", weak=True) as s:
        f = to_cw_card(s, 0)
        assert f["text"].startswith("Night Shift") and f["vis"]["fully_visible"], f
        # The last card of a long row is cut off by the row's own scroll box: the checker has to see that
        v = s.js("() => { const r = document.querySelector('.row.posters'); const t = r.querySelectorAll('a.tile'); return window.__ks.vis(t[t.length - 1]) }")
        assert v["fraction"] < 1 and (v["clipped_by"] or v["viewport_cut"]["right"] > 0), v
        steps = s.walk(["Right", "Left"], name="selftest")
        assert steps[1]["focus"]["index_in_row"] == 1 and steps[2]["focus"]["index_in_row"] == 0
        s.screenshot("selftest-cw")


def test_playback_in_edge(fresh_sandbox, br):
    with open_screen(fresh_sandbox.url, "tv", br=br, name="selftest-play", weak=True) as s:
        to_cw_card(s, 1)  # Harbor Lights, resume at 10:00
        s.remote.press("Enter", settle=False)
        r = s.wait_for_playback(3, timeout=60, name="selftest-play")
        assert r["from"] >= 590, r  # resumed where it was left
        s.screenshot("selftest-playing")
