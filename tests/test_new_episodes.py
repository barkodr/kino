"""New Episodes card and alerts: one rule set (docs/new-episodes.md). A table of cases for episode_news(), then the API with stub data"""
import time

import pytest

from conftest import PROFILE, run
from helpers import DAY, episodes, series_meta

NOW = 1_800_000_000.0


def ep(s, e, aired_days_ago=100, watched=False, played=None, new_ok=True, last=None):
    """One episode for episode_news: aired that many days ago (None: no date, negative: not out yet)"""
    return {"season": s, "episode": e, "aired": None if aired_days_ago is None else NOW - aired_days_ago * DAY, "watched": watched,
            "played": watched if played is None else played, "last": (NOW - 10 * DAY) if (last is None and (watched or played)) else (last or 0),
            "new_ok": new_ok}


def season(s, n, aired=100, watched=True, **kw):
    return [ep(s, e, aired, watched, **kw) for e in range(1, n + 1)]


CASES = [
    # name, episodes, in_list, expected (kind, first season, first episode, count) or None
    ("caught up, one new episode", season(1, 8) + [ep(2, 1, 100, True), ep(2, 2, 2)], True, ("episode", 2, 2, 1)),
    ("not caught up: an earlier episode never played", season(1, 8)[:5] + season(1, 8, watched=False)[5:] + [ep(2, 1, 2)], True, None),
    ("never started", season(1, 8, watched=False) + [ep(2, 1, 2)], True, None),
    ("specials do not block", [ep(0, 1, 50, False, played=False)] + season(1, 4) + [ep(1, 5, 2)], True, ("episode", 1, 5, 1)),
    ("a special is never new", season(1, 4) + [ep(0, 3, 1)], True, None),
    ("no air date never counts", season(1, 4) + [ep(1, 5, None)], True, None),
    ("an episode with no date does not block", season(1, 4) + [ep(1, 5, None, False, played=False), ep(1, 6, 2)], True, ("episode", 1, 6, 1)),
    ("not out yet is not new", season(1, 4) + [ep(1, 5, -3)], True, None),
    ("aired too long ago", season(1, 4) + [ep(1, 5, 40)], True, None),
    ("one skipped episode blocks by default", season(1, 4) + [ep(1, 5, 50, False, played=False), ep(1, 6, 40, True), ep(1, 7, 2)], True, None),
    ("binge drop: one entry, plays the first", season(1, 8) + [ep(2, e, 1) for e in range(1, 9)], True, ("season", 2, 1, 8)),
    ("premiere after a finished season", season(1, 8) + season(2, 8) + [ep(3, 1, 3)], True, ("season", 3, 1, 1)),
    ("premiere with the last season unfinished", season(1, 8) + season(2, 8)[:7] + [ep(2, 8, 100, False, played=False), ep(3, 1, 3)], True, None),
    ("abandoned, not in My List", [ep(1, e, 800, True, last=NOW - 500 * DAY) for e in range(1, 5)] + [ep(1, 5, 2)], False, None),
    ("abandoned but in My List", [ep(1, e, 800, True, last=NOW - 500 * DAY) for e in range(1, 5)] + [ep(1, 5, 2)], True, ("episode", 1, 5, 1)),
    ("rewatching S1 does not block", season(1, 8)[:2] + [ep(1, 3, 100, False, played=True)] + season(1, 8)[3:] + season(2, 8) + [ep(3, 1, 2)], True, ("season", 3, 1, 1)),
    ("already watched on another device", season(1, 8) + [ep(2, 1, 2, True)], True, None),
    ("seen already (file came before the card was seen)", season(1, 8) + [ep(2, 1, 2, new_ok=False)], True, None),
]


@pytest.mark.parametrize("name,eps,in_list,want", CASES, ids=[c[0] for c in CASES])
def test_rule_table(k, name, eps, in_list, want):
    got = k.episode_news(eps, NOW, 30, in_list=in_list, skips=0)
    if want is None:
        assert got is None, got
    else:
        assert got and (got["kind"], got["first"]["season"], got["first"]["episode"], got["count"]) == want


def test_rule_lenient_skip(k):
    """NEW_EPISODE_SKIPS_OK=1 lets one never played earlier episode through when the one right before the new one is watched"""
    eps = season(1, 4) + [ep(1, 5, 50, False, played=False), ep(1, 6, 40, True), ep(1, 7, 2)]
    assert k.episode_news(eps, NOW, 30, skips=1)["first"]["episode"] == 7
    # but not when the episode right before is not watched
    eps2 = season(1, 4) + [ep(1, 5, 50, True), ep(1, 6, 40, False, played=False), ep(1, 7, 2)]
    assert k.episode_news(eps2, NOW, 30, skips=1) is None


def test_aired_at_uses_the_full_time(k):
    """An episode that airs at 01:00 UTC is not out at 23:00 UTC the day before (a date compare was a day off)"""
    t = k.aired_at("2026-12-02T01:00:00.000Z")
    assert t - k.aired_at("2026-12-01T23:00:00.000Z") == 2 * 3600
    assert k.aired_at("2026-12-02") == k.aired_at("2026-12-02T00:00:00.000Z")
    assert k.aired_at("") is None and k.aired_at(None) is None and k.aired_at("soon") is None


# ---- the API, with a Library show and its cached details

def lib_show(k, tid, mid, name, files, videos, mtime=None):
    """(Ids must not start with s, those are addon sources.) A Library show with files for (season, episode) pairs and its cached details (the merged list)"""
    mtime = mtime or time.time()
    ids = []
    for s, e in files:
        fid = f"{tid}-{s}-{e}"
        k.LIB["files"][fid] = {"id": fid, "rel": f"{name}/S{s:02d}E{e:02d}.mkv", "path": f"/nope/{fid}.mkv", "name": f"S{s:02d}E{e:02d}.mkv", "size": 1,
                               "mtime": mtime, "title_id": tid, "season": s, "episode": e, "quality": None, "ext_subs": []}
        ids.append(fid)
    k.LIB["titles"][tid] = {"id": tid, "key": f"series:{name.lower()}", "kind": "series", "guess_name": name, "year": None, "files": ids,
                            "added": mtime, "size": len(ids)}
    m = k.slim_meta(series_meta(mid, name, videos)["meta"], "series")
    m["merged_at"] = time.time()
    k.meta_put(f"series:{name.lower()}", m)
    return k.LIB["titles"][tid]


def watch(k, pid, fid, done=True, pos=None, ago=10 * DAY):
    k.db().q("INSERT OR REPLACE INTO watch VALUES (?,?,?,?,?,?)", (pid, fid, 1500 if done else (pos or 300), 1500, 1 if done else 0, time.time() - ago))


def in_my_list(k, pid, mid, tid, days=20):
    k.db().q("INSERT OR REPLACE INTO mylist VALUES (?,?,?,?,?,?,?,?)", (pid, mid, "series", tid, "x", None, time.time() - days * DAY, time.time() - days * DAY))


@pytest.fixture
def world(k):
    """Show A: season 1 watched, season 2 episodes 1 and 2 aired this week and are in the Library (a new season). In My List"""
    for t in ("alerts", "alert_follow", "cont_hidden"):
        k.db().q(f"DELETE FROM {t}")
    mid = "tt0000501"
    now = time.time()
    vids = episodes(mid, 1, 4, now - 200 * DAY) + episodes(mid, 2, 2, now - 3 * DAY, gap_days=1) + episodes(mid, 2, 4, now + 5 * DAY)[2:]
    t = lib_show(k, "a1show", mid, "Show A", [(1, e) for e in range(1, 5)] + [(2, 1), (2, 2)], vids)
    for e in range(1, 5):
        watch(k, 1, f"a1show-1-{e}")
    in_my_list(k, 1, mid, "a1show")
    return k, t


def fresh_of(k, p=PROFILE):
    r = run(k.home_mine(p))
    s = next((x for x in r["shelves"] if x["id"] == "fresh"), None)
    return s["items"] if s else []


def cont_of(k, p=PROFILE):
    r = run(k.home_mine(p))
    s = next((x for x in r["shelves"] if x["id"] == "continue"), None)
    return s["items"] if s else []


def test_api_caught_up_card_and_one_alert(world):
    k, t = world
    f = fresh_of(k)
    assert [(x["id"], x["season"], x["episode"], x["new_kind"], x["new_count"]) for x in f] == [("a1show", 2, 1, "season", 2)]
    a = run(k.alerts_get(PROFILE))
    assert a["unread"] == 1 and len(a["items"]) == 1
    assert (a["items"][0]["kind"], a["items"][0]["season"], a["items"][0]["episode"], a["items"][0]["count"]) == ("season", 2, 1, 2)
    # Asked again (a restart, another scan): no second alert
    run(k.alerts_get(PROFILE))
    k.make_alerts()
    assert k.db().q("SELECT COUNT(*) AS n FROM alerts")[0]["n"] == 2


def test_api_not_caught_up(world):
    k, t = world
    k.db().q("DELETE FROM watch WHERE file_id = 'a1show-1-3'")
    assert fresh_of(k) == []
    assert run(k.alerts_get(PROFILE))["items"] == []
    # Finishing it brings both, no scan needed
    watch(k, 1, "a1show-1-3", ago=60)
    assert [x["episode"] for x in fresh_of(k)] == [1]
    assert len(run(k.alerts_get(PROFILE))["items"]) == 1


def test_api_never_started(world):
    k, t = world
    k.db().q("DELETE FROM watch")
    assert fresh_of(k) == [] and run(k.alerts_get(PROFILE))["items"] == []


def test_api_watched_new_episode_goes(world):
    k, t = world
    assert run(k.alerts_get(PROFILE))["items"]
    watch(k, 1, "a1show-2-1", ago=60)
    watch(k, 1, "a1show-2-2", ago=30)
    assert fresh_of(k) == []
    assert run(k.alerts_get(PROFILE))["items"] == []


def test_api_continue_watching_card_and_the_dedupe(world):
    """Same episode twice at the top of Home never: not started, New Episodes keeps it (no Continue Watching Next episode card for it).
    Started part way, Continue Watching keeps it (it resumes) and the New Episodes card goes"""
    k, t = world
    assert [x["id"] for x in fresh_of(k)] == ["a1show"]
    assert not [c for c in cont_of(k) if c.get("id") == "a1show" and not c.get("recent")]
    watch(k, 1, "a1show-2-1", done=False, pos=400, ago=60)
    assert fresh_of(k) == []
    assert [(c["season"], c["episode"]) for c in cont_of(k) if c.get("id") == "a1show" and not c.get("recent")] == [(2, 1)]


def test_api_removing_a_continue_watching_film_changes_nothing_in_new_episodes(world):
    """The report: removing a film from Continue Watching does not change New Episodes. The rows don't share anything that a remove changes"""
    k, t = world
    lib = {"id": "b1film", "key": "movie:film b", "kind": "movie", "guess_name": "Film B", "year": None, "files": ["b1film-1"], "added": time.time(), "size": 1}
    k.LIB["titles"]["b1film"] = lib
    k.LIB["files"]["b1film-1"] = {"id": "b1film-1", "rel": "Film B.mkv", "path": "/nope/f.mkv", "name": "Film B.mkv", "size": 1, "mtime": time.time(),
                                 "title_id": "b1film", "season": None, "episode": None, "quality": None, "ext_subs": []}
    watch(k, 1, "b1film-1", done=False, pos=500, ago=100)
    before = fresh_of(k)
    assert [c["id"] for c in cont_of(k) if not c.get("recent")] == ["b1film"]
    k.db().q("INSERT INTO cont_hidden VALUES (?,?,?)", (1, "b1film", time.time()))
    assert fresh_of(k) == before
    # and the film does not come back as a played lately card
    assert [c for c in cont_of(k) if c["id"] == "b1film"] == []


def test_api_stale_meta_still_gives_the_card(world):
    """Cached details older than the 6 hour series refresh: the card does not wait for a refresh, it is there on the first load"""
    k, t = world
    m, _ = k.cached_meta(t["key"])
    m["merged_at"] = time.time() - 30 * 3600
    k.meta_put(t["key"], m)
    k.db().q("UPDATE meta SET fetched = ? WHERE key = ?", (time.time() - 3 * DAY, t["key"]))
    k.META_FULL.clear(); k.META_LITE.clear()
    assert [x["id"] for x in fresh_of(k)] == ["a1show"]


def test_api_removed_from_my_list(world):
    k, t = world
    assert run(k.alerts_get(PROFILE))["items"]
    run(k.mylist_remove("tt0000501", PROFILE))
    assert fresh_of(k) == []
    assert run(k.alerts_get(PROFILE))["items"] == []


def test_api_profiles_are_separate(world):
    k, t = world
    other = {"id": 2, "name": "Other", "kids": 0, "prefs": {}}
    in_my_list(k, 2, "tt0000501", "a1show")
    assert fresh_of(k, other) == [] and run(k.alerts_get(other))["items"] == []
    assert [x["id"] for x in fresh_of(k)] == ["a1show"]


def test_api_kids_profile_does_not_see_a_blocked_show(world):
    k, t = world
    kid = {"id": 3, "name": "Kid", "kids": 1, "prefs": {}}
    k.db().q("INSERT OR REPLACE INTO profiles (id, name, icon, prefs, created, kids) VALUES (3, 'Kid', 1, '{}', ?, 1)", (time.time(),))
    k.db().q("INSERT OR REPLACE INTO kids_rules VALUES (?, 0)", ("tt0000501",))
    k.KIDS_RULES["rules"] = None
    try:
        for e in range(1, 5):
            watch(k, 3, f"a1show-1-{e}")
        in_my_list(k, 3, "tt0000501", "a1show")
        assert fresh_of(k, kid) == []
        assert run(k.alerts_get(kid))["items"] == []
    finally:
        k.db().q("DELETE FROM kids_rules")
        k.db().q("DELETE FROM profiles WHERE id = 3")
        k.KIDS_RULES["rules"] = None


def test_api_refreshing_then_the_next_episode_card(k, stub):
    """The race behind a card that only came after Home was drawn again: a show played from the addons whose cached episode list ends at the
    episode just watched. Home starts a background refresh of the list and can't show the next episode yet. Home now says refreshing, and
    /api/home/mine (what the page asks again a few seconds later) has the card once the refresh is done"""
    import asyncio
    mid, now = "tt0000601", time.time()
    old = episodes(mid, 1, 2, now - 60 * DAY)
    new = old + episodes(mid, 1, 3, now - 2 * DAY)[2:]
    k.meta_put(f"ext:series:{mid}", {**k.slim_meta(series_meta(mid, "Show C", old)["meta"], "series"), "merged_at": now - 30 * 3600})
    stub.set(f"/cinemeta/meta/series/{mid}.json", series_meta(mid, "Show C", new))
    k.db().q("DELETE FROM cont_hidden")
    k.db().q("INSERT INTO streams (id, url, kind, video_id, name, label, addon, poster, year, added) VALUES (?,?,?,?,?,?,?,?,?,?)",
             ("s00000000showc12", "http://127.0.0.1:9/x", "series", f"{mid}:1:2", "Show C", "", "Test", None, "2024", now - DAY))
    k.db().q("INSERT OR REPLACE INTO watch VALUES (?,?,?,?,?,?)", (1, "s00000000showc12", 1500, 1500, 1, now - DAY))

    async def go():
        cards = lambda r: [(c["season"], c["episode"]) for s in r["shelves"] if s["id"] == "continue" for c in s["items"] if not c.get("recent")]
        first = await k.home_mine(PROFILE)
        assert first["refreshing"] is True and cards(first) == []
        for _ in range(100):
            if not k.SERIES_REFRESHING:
                break
            await asyncio.sleep(0.05)
        again = await k.home_mine(PROFILE)
        assert again["refreshing"] is False and cards(again) == [(1, 3)]
    run(go())
