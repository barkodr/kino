"""Library Health: only real problems with the files the Library keeps, not the difference between the Library and everything that streams.
Shapes taken from Reece's page (Dec 2026): shows downloaded in part, a season with holes, a missing season between two kept ones, seasons after
the kept ones, unmatched catalogue-numbered films, and one show split in two by a release name with no separators"""
import time

import httpx
import pytest

from conftest import run
from helpers import DAY, episodes

T0 = time.time() - 3000 * DAY
FUTURE = time.time() + 30 * DAY


def put_show(k, tid, mid, name, kept, videos):
    """A Library show with files for kept = {season: [episodes]} and its cached episode list"""
    files = []
    for s, eps in kept.items():
        for e in eps:
            fid = f"{tid}-{s}-{e}"
            k.LIB["files"][fid] = {"id": fid, "rel": f"{name}/S{s:02d}E{e:02d}.mkv", "path": f"/nope/{fid}.mkv", "name": f"{name} S{s:02d}E{e:02d}.mkv",
                                   "size": 1, "mtime": 0, "title_id": tid, "season": s, "episode": e, "quality": None, "ext_subs": []}
            files.append(fid)
    key = f"series:{name.lower()}"
    k.LIB["titles"][tid] = {"id": tid, "key": key, "kind": "series", "guess_name": name, "year": None, "files": files, "added": 0, "size": len(files)}
    k.meta_put(key, {"id": mid, "kind": "series", "name": name, "videos": videos})


def put_movie(k, tid, name, year, fname, mid=None, matched=None, kind="movie"):
    fid = tid + "-f"
    k.LIB["files"][fid] = {"id": fid, "rel": fname, "path": f"/nope/{fid}", "name": fname, "size": 1, "mtime": 0, "title_id": tid,
                           "season": None, "episode": None, "quality": None, "ext_subs": []}
    key = f"{kind}:{name.lower()}:{year}"
    k.LIB["titles"][tid] = {"id": tid, "key": key, "kind": kind, "guess_name": name, "year": year, "files": [fid], "added": 0, "size": 1}
    k.meta_put(key, {"id": mid, "kind": kind, "name": matched or name, "videos": []} if mid else None)


def seasons(mid, counts, first=T0):
    out = []
    for i, (s, n) in enumerate(counts.items()):
        out += episodes(mid, s, n, first + i * 100 * DAY, gap_days=3)
    return out


def seed(k):
    # All Creatures: S1 has 6 of 7, seasons 2 to 7 exist and are streamed
    put_show(k, "ac", "tt01", "All Creatures Great and Small", {1: range(1, 7)}, seasons("tt01", {s: 7 for s in range(1, 8)}))
    # Yellowstone: only S1, all of it, seasons 2 to 5 are streamed
    put_show(k, "ys", "tt02", "Yellowstone", {1: range(1, 10)}, seasons("tt02", {1: 9, 2: 10, 3: 10, 4: 10, 5: 14}))
    # Breaking Bad: only two episodes of S5 kept, S5 has a hole of 14 below them
    put_show(k, "bb", "tt03", "Breaking Bad", {5: [15, 16]}, seasons("tt03", {1: 7, 2: 13, 3: 13, 4: 13, 5: 16}))
    # Tracker: S1 whole and S4 in part, S2 and S3 missing between them, S4 episodes 6 to 8 are in the future
    v = seasons("tt04", {1: 13, 2: 20, 3: 20})
    v += episodes("tt04", 4, 5, time.time() - 60 * DAY) + episodes("tt04", 4, 3, FUTURE)
    for x in v:
        if x["season"] == 4 and x["episode"] > 5:
            x["episode"] = x["number"] = x["episode"] + 5
    put_show(k, "tr", "tt04", "Tracker", {1: range(1, 14), 4: range(1, 6)}, v)
    # Grey's Anatomy: S23 kept 1, 2, 4, 5; 3 is a hole, 6 has no date (an addon listed it) so it does not count
    v = seasons("tt05", {s: 6 for s in range(1, 23)}) + episodes("tt05", 23, 5, time.time() - 50 * DAY)
    v.append({"id": "tt05:23:6", "season": 23, "episode": 6, "name": "Addon only"})
    put_show(k, "ga", "tt05", "Grey's Anatomy", {23: [1, 2, 4, 5]}, v)
    # Unmatched films with a catalogue number, and a matched film
    put_movie(k, "m1", "M1 The Matrix", 1999, "M1 The Matrix (1999).mkv")
    put_movie(k, "ws", "WS09 Othello", 1995, "WS09 Othello (1995).mkv")
    put_movie(k, "zg", "Zeitgeist Addendum", 2008, "Zeitgeist.Addendum.2008.1080p.WEBRip.x264-[YTS.MX].mp4", mid="tt0332379")
    # East of Eden: 22 episodes as a show, and one episode read as a film with the same match
    put_show(k, "ee", "tt06", "East of Eden", {1: range(1, 8)}, seasons("tt06", {1: 7}))
    put_movie(k, "ee2", "eastofedens01e03multi2160pnfweb-dlddp51atmosdvhdrh265-ozw", None,
              "eastofedens01e03multi2160pnfweb-dlddp51atmosdvhdrh265-ozw.mkv", mid="tt06", matched="East of Eden")


@pytest.fixture
def h(k):
    k.db().q("DELETE FROM health_ignore")
    seed(k)
    return k


def health(k, whole=0):
    return run(k.library_health(whole=whole, admin="reece"))


def by_name(r):
    return {g["name"]: g for g in r["series_gaps"]}


def test_seasons_after_the_kept_ones_are_not_reported(h):
    g = by_name(health(h))
    assert "Yellowstone" not in g  # only S1, all of it
    ac = g["All Creatures Great and Small"]
    assert [(x["season"], x["missing"]) for x in ac["seasons"]] == [(1, [7])]
    gr = g["Grey's Anatomy"]
    assert [(x["season"], x["missing"]) for x in gr["seasons"]] == [(23, [3])]  # no seasons 1 to 22, and the undated 6 does not count


def test_holes_inside_a_kept_season_are_reported(h):
    bb = by_name(health(h))["Breaking Bad"]
    assert [(x["season"], x["ranges"], x["whole"]) for x in bb["seasons"]] == [(5, "1-14", False)]
    assert bb["missing"] == 14


def test_a_season_between_kept_ones_is_reported_and_unaired_never_counts(h):
    tr = by_name(health(h))["Tracker"]
    got = {x["season"]: x for x in tr["seasons"]}
    assert sorted(got) == [2, 3]  # season 4 episodes 6 to 8 have not aired
    assert got[2]["whole"] and len(got[2]["missing"]) == 20


def test_sorted_by_missing_count(h):
    r = health(h)
    counts = [g["missing"] for g in r["series_gaps"]]
    assert counts == sorted(counts, reverse=True)
    assert r["series_gaps"][0]["name"] == "Tracker"


def test_toggle_brings_back_whole_missing_seasons(h):
    g = by_name(health(h, whole=1))
    assert [x["season"] for x in g["Yellowstone"]["seasons"]] == [2, 3, 4, 5]
    assert [x["season"] for x in g["Grey's Anatomy"]["seasons"]] == list(range(1, 24))
    assert 4 not in [x["season"] for x in g["Tracker"]["seasons"] if x["whole"]]


def test_ignore_and_undo(h):
    run(h.library_health_ignore(FakeReq({"show": "tt03", "name": "Breaking Bad"}), admin="reece"))
    r = health(h)
    assert "Breaking Bad" not in by_name(r)
    assert [(x["show"], x["name"], x["missing"]) for x in r["ignored"]] == [("tt03", "Breaking Bad", 14)]
    run(h.library_health_unignore("tt03", admin="reece"))
    r = health(h)
    assert "Breaking Bad" in by_name(r) and r["ignored"] == []


def test_unmatched_and_same_show(h):
    r = health(h)
    assert [u["name"] for u in r["unmatched"]] == ["M1 The Matrix", "WS09 Othello"]
    assert len(r["same_show"]) == 1
    pair = r["same_show"][0]
    assert pair["why"] == "kind" and [t["files"] for t in pair["titles"]] == [7, 1]


def test_the_page_never_goes_online(h, stub, monkeypatch):
    def boom(*a, **kw):
        raise AssertionError("Library Health made a network call")
    monkeypatch.setattr(httpx.AsyncClient, "send", boom)
    stub.hits.clear()
    health(h)
    health(h, whole=1)
    assert stub.hits == []


class FakeReq:
    def __init__(self, body):
        self.body = body

    async def json(self):
        return self.body


# ---- the rules on their own

def test_gap_rules_table():
    import app as k
    eps = lambda s, n, ts=T0: episodes("x", s, n, ts)  # noqa: E731
    # nothing kept: nothing to say
    assert k.health_gaps({}, eps(1, 5)) == []
    # whole season kept
    assert k.health_gaps({1: {1, 2, 3}}, eps(1, 3)) == []
    # specials never count
    assert k.health_gaps({1: {1}}, eps(0, 4) + eps(1, 1)) == []
    # a season the list doesnt know, between two kept ones, is still reported
    out = k.health_gaps({1: {1}, 3: {1}}, eps(1, 1) + eps(3, 1))
    assert [(x["season"], x["whole"], x["missing"]) for x in out] == [(2, True, [])]
    # an undated episode below the last file counts, after it does not
    v = [{"season": 1, "episode": e} for e in range(1, 6)]
    assert k.health_gaps({1: {1, 3}}, v)[0]["missing"] == [2]
