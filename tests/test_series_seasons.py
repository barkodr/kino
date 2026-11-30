"""Issue 3: a show has fewer seasons in Kino than in Stremio with the same addons. Generic cases first, then the Tracker regression"""
import time

from starlette.requests import Request

from conftest import PROFILE, add_addon, run
from helpers import DAY, episodes, iso, meta_addon_manifest, series_meta, stream_addon_manifest


def req():
    return Request({"type": "http", "headers": [], "method": "GET", "path": "/", "query_string": b""})


def seasons_of(videos):
    return sorted({v["season"] for v in videos if v.get("season")})


def cinemeta(stub, mid, name, videos):
    stub.set(f"/cinemeta/meta/series/{mid}.json", series_meta(mid, name, videos))


def meta_addon(k, stub, mid, name, videos, base="/meta1"):
    add_addon(k, stub.base + base, meta_addon_manifest())
    stub.set(f"{base}/meta/series/{mid}.json", series_meta(mid, name, videos))


def lib_show(k, tid, mid, name, seasons, meta_videos, fetched=None):
    """A show in the Library with files for `seasons` (season -> episode count) and its cached details"""
    files = []
    for s, n in seasons.items():
        for e in range(1, n + 1):
            fid = f"{tid}-{s}-{e}"
            k.LIB["files"][fid] = {"id": fid, "rel": f"{name}/S{s:02d}E{e:02d}.mkv", "path": f"/nope/{fid}.mkv", "name": f"S{s:02d}E{e:02d}.mkv", "size": 1,
                                   "mtime": 0, "title_id": tid, "season": s, "episode": e, "quality": None, "ext_subs": []}
            files.append(fid)
    k.LIB["titles"][tid] = {"id": tid, "key": f"series:{name.lower()}", "kind": "series", "guess_name": name, "year": None, "files": files, "added": time.time(), "size": len(files)}
    m = k.slim_meta(series_meta(mid, name, meta_videos)["meta"], "series")
    k.meta_put(f"series:{name.lower()}", m)
    if fetched:
        k.db().q("UPDATE meta SET fetched = ? WHERE key = ?", (fetched, f"series:{name.lower()}"))
        k.META_FULL.clear()
    return k.LIB["titles"][tid]


# ---- generic cases

def test_addon_with_a_newer_season_is_merged(k, stub):
    """Cinemeta says 3 seasons, an installed meta addon says 4: the show page has all 4"""
    mid, t0 = "tt0000101", time.time() - 400 * DAY
    old = episodes(mid, 1, 8, t0) + episodes(mid, 2, 8, t0 + 100 * DAY) + episodes(mid, 3, 8, t0 + 200 * DAY)
    cinemeta(stub, mid, "Show A", old)
    meta_addon(k, stub, mid, "Show A", old + episodes(mid, 4, 6, time.time() - 20 * DAY))
    r = run(k.external_title("series", mid, 1, "", PROFILE))
    assert r["season_list"] == [1, 2, 3, 4]
    assert len([v for v in r["videos"] if v["season"] == 4]) == 6


def test_future_season_from_cinemeta_is_kept_and_marked_upcoming(k, stub):
    """Cinemeta lists S4 with air dates still to come: it is shown, each episode marked upcoming, older ones not"""
    mid, t0 = "tt0000102", time.time() - 400 * DAY
    vids = episodes(mid, 1, 5, t0) + episodes(mid, 2, 5, t0 + 100 * DAY) + episodes(mid, 3, 5, t0 + 200 * DAY) + episodes(mid, 4, 5, time.time() + 30 * DAY)
    cinemeta(stub, mid, "Show B", vids)
    r = run(k.external_title("series", mid, 1, "", PROFILE))
    assert r["season_list"] == [1, 2, 3, 4]
    s4 = [v for v in r["videos"] if v["season"] == 4]
    assert len(s4) == 5 and all(v.get("upcoming") for v in s4)
    assert not any(v.get("upcoming") for v in r["videos"] if v["season"] < 4)


def test_library_show_never_drops_a_season_that_has_not_aired(k, stub):
    """A show in the Library with files for S1 to S3: S4 with future dates (and one with no dates at all) still shows in the season list"""
    mid, t0 = "tt0000103", time.time() - 400 * DAY
    add_addon(k, stub.base + "/streams", stream_addon_manifest())
    vids = episodes(mid, 1, 3, t0) + episodes(mid, 2, 3, t0 + 100 * DAY) + episodes(mid, 3, 3, t0 + 200 * DAY) \
        + episodes(mid, 4, 3, time.time() + 30 * DAY) + episodes(mid, 5, 2, 0, dates=False)
    t = lib_show(k, "lib103", mid, "Show C", {1: 3, 2: 3, 3: 3}, vids)
    cinemeta(stub, mid, "Show C", vids)
    r = run(k.title(t["id"], req(), PROFILE))
    shown = sorted(set(r["more_seasons"]) | set(r.get("upcoming_seasons") or []))
    assert shown == [4, 5]
    assert 4 in (r.get("upcoming_seasons") or [])


def test_truncated_cinemeta_episode_list_is_filled_from_the_addon(k, stub):
    """Cinemeta only sends part of the list (cut off at S1E5), the addon sends the lot: every episode shows"""
    mid, t0 = "tt0000104", time.time() - 300 * DAY
    full = episodes(mid, 1, 10, t0) + episodes(mid, 2, 10, t0 + 100 * DAY)
    cinemeta(stub, mid, "Show D", full[:5])
    meta_addon(k, stub, mid, "Show D", full)
    r = run(k.external_title("series", mid, 1, "", PROFILE))
    assert r["season_list"] == [1, 2]
    assert len(r["videos"]) == 20


def test_richer_episode_entry_wins_and_cinemeta_ids_stay(k, stub):
    """The same episode from two sources: names, thumbnails and dates come from whichever has them, the id stays the Cinemeta one"""
    mid, t0 = "tt0000105", time.time() - 100 * DAY
    bare = episodes(mid, 1, 3, t0, names=False, thumbs=False)
    rich = [{**v, "id": f"other:{v['season']}:{v['episode']}"} for v in episodes(mid, 1, 3, t0)]
    cinemeta(stub, mid, "Show E", bare)
    meta_addon(k, stub, mid, "Show E", rich)
    r = run(k.external_title("series", mid, 1, "", PROFILE))
    e1 = next(v for v in r["videos"] if v["season"] == 1 and v["episode"] == 1)
    assert e1["name"] == "S1 Episode 1 title" and e1["thumbnail"]
    assert e1["id"] == f"{mid}:1:1"


def test_series_details_are_fetched_again_after_six_hours(k, stub):
    """Details kept from 7 hours ago with 3 seasons, Cinemeta now has 4: opening the show gets the new season"""
    mid, t0 = "tt0000106", time.time() - 400 * DAY
    old = episodes(mid, 1, 4, t0) + episodes(mid, 2, 4, t0 + 100 * DAY) + episodes(mid, 3, 4, t0 + 200 * DAY)
    cinemeta(stub, mid, "Show F", old)
    run(k.external_title("series", mid, 1, "", PROFILE))
    k.db().q("UPDATE meta SET fetched = ? WHERE key = ?", (time.time() - 7 * 3600, f"ext:series:{mid}"))
    m = k.cached_meta(f"ext:series:{mid}")[0]
    if m.get("merged_at"):
        m["merged_at"] = time.time() - 7 * 3600
        k.db().q("UPDATE meta SET data = ? WHERE key = ?", (k.json.dumps(m), f"ext:series:{mid}"))
    k.META_FULL.clear()
    cinemeta(stub, mid, "Show F", old + episodes(mid, 4, 4, time.time() - 10 * DAY))
    r = run(k.external_title("series", mid, 1, "", PROFILE))
    assert r["season_list"] == [1, 2, 3, 4]


def test_a_source_that_forgets_a_season_does_not_take_it_away(k, stub):
    """Once a season is known it stays, even when the next answer leaves it out"""
    mid, t0 = "tt0000107", time.time() - 400 * DAY
    four = episodes(mid, 1, 2, t0) + episodes(mid, 2, 2, t0 + 50 * DAY) + episodes(mid, 3, 2, t0 + 100 * DAY) + episodes(mid, 4, 2, time.time() - 5 * DAY)
    cinemeta(stub, mid, "Show G", four)
    run(k.external_title("series", mid, 1, "", PROFILE))
    m = k.cached_meta(f"ext:series:{mid}")[0]
    m["merged_at"] = 0
    k.db().q("UPDATE meta SET data = ?, fetched = 0 WHERE key = ?", (k.json.dumps(m), f"ext:series:{mid}"))
    k.META_FULL.clear()
    cinemeta(stub, mid, "Show G", four[:6])
    r = run(k.external_title("series", mid, 1, "", PROFILE))
    assert r["season_list"] == [1, 2, 3, 4]


def test_next_episode_after_a_season_finale_is_the_next_season(k, stub):
    """Finished S3's last episode: what comes next is S4E1 when S4 exists in any source"""
    mid, t0 = "tt0000108", time.time() - 400 * DAY
    add_addon(k, stub.base + "/streams", stream_addon_manifest())
    old = episodes(mid, 1, 3, t0) + episodes(mid, 2, 3, t0 + 100 * DAY) + episodes(mid, 3, 3, t0 + 200 * DAY)
    cinemeta(stub, mid, "Show H", old)
    meta_addon(k, stub, mid, "Show H", old + episodes(mid, 4, 3, time.time() - 30 * DAY), base="/meta2")
    run(k.external_title("series", mid, 1, "", PROFILE))
    sp = {f"{mid}:3:3": {"watched": 1}}
    eps = k.series_eps(None, mid, {}, sp, k.addon_rows())
    i = next(n for n, e in enumerate(eps) if e[3] == f"{mid}:3:3")
    assert (eps[i + 1][0], eps[i + 1][1]) == (4, 1)


def test_library_show_page_refreshes_old_details(k, stub):
    """A Library show whose details are older than the series time to live gets the addon's newer season when its page opens"""
    mid, t0 = "tt0000109", time.time() - 400 * DAY
    add_addon(k, stub.base + "/streams", stream_addon_manifest())
    old = episodes(mid, 1, 3, t0) + episodes(mid, 2, 3, t0 + 100 * DAY) + episodes(mid, 3, 3, t0 + 200 * DAY)
    t = lib_show(k, "lib109", mid, "Show I", {1: 3, 2: 3, 3: 3}, old, fetched=time.time() - 2 * DAY)
    cinemeta(stub, mid, "Show I", old)
    meta_addon(k, stub, mid, "Show I", old + episodes(mid, 4, 3, time.time() - 14 * DAY))
    r = run(k.title(t["id"], req(), PROFILE))
    assert 4 in r["more_seasons"]
    assert any(e["season"] == 4 for e in r["future"])


def test_an_addon_meta_for_a_different_show_is_not_merged(k, stub):
    """An addon that answers the id with some other show (wrong id mapping) doesnt add its seasons"""
    mid, t0 = "tt0000110", time.time() - 400 * DAY
    cinemeta(stub, mid, "Show J", episodes(mid, 1, 3, t0))
    meta_addon(k, stub, mid, "Completely Different Concert", episodes(mid, 1, 3, t0) + episodes(mid, 2, 3, t0))
    r = run(k.external_title("series", mid, 1, "", PROFILE))
    assert r["season_list"] == [1]


# ---- the named regression: Tracker (tt13875494). Real shape: S1 13 episodes, S2 20, S3 22, S4 started airing in October 2026.
# Cinemeta here is stale (3 seasons), a meta addon like the ones used in Stremio has S4 with some episodes out and some still to come

def tracker_seasons(mid):
    t0 = time.time() - 1000 * DAY
    return (episodes(mid, 1, 13, t0) + episodes(mid, 2, 20, t0 + 240 * DAY) + episodes(mid, 3, 22, t0 + 600 * DAY),
            episodes(mid, 4, 10, time.time() - 50 * DAY))


def test_tracker_shows_four_seasons_on_its_page(k, stub):
    mid = "tt13875494"
    old, s4 = tracker_seasons(mid)
    cinemeta(stub, mid, "Tracker", old)
    meta_addon(k, stub, mid, "Tracker", old + s4)
    r = run(k.external_title("series", mid, 1, "", PROFILE))
    assert r["season_list"] == [1, 2, 3, 4]
    assert r["seasons"] == 4 and r["episodes"] == 65
    four = [v for v in r["videos"] if v["season"] == 4]
    assert [v["episode"] for v in four] == list(range(1, 11))
    assert any(v.get("upcoming") for v in four) and not four[0].get("upcoming")


def test_tracker_in_the_library_offers_season_four(k, stub):
    mid = "tt13875494"
    old, s4 = tracker_seasons(mid)
    add_addon(k, stub.base + "/streams", stream_addon_manifest())
    t = lib_show(k, "libtracker", mid, "Tracker", {1: 13, 2: 20, 3: 22}, old, fetched=time.time() - 3 * DAY)
    cinemeta(stub, mid, "Tracker", old)
    meta_addon(k, stub, mid, "Tracker", old + s4)
    r = run(k.title(t["id"], req(), PROFILE))
    assert 4 in r["more_seasons"]
    # S3 finale watched leads to S4E1
    wm = {f"libtracker-3-22": {"watched": 1}}
    eps = k.series_eps(k.LIB["titles"]["libtracker"], mid, wm, {}, k.addon_rows())
    i = next(n for n, e in enumerate(eps) if e[2] == "libtracker-3-22")
    assert (eps[i + 1][0], eps[i + 1][1]) == (4, 1)


def test_tracker_season_picker_counts_every_episode_the_same_way(k, stub):
    """One season list for the picker: S3 half in the Library still counts all 22, S4 (not in the Library) counts its 8 aired episodes,
    a season with nothing out yet has 0 and the day it starts"""
    mid = "tt13875494"
    old, s4 = tracker_seasons(mid)
    s5 = [{"id": f"{mid}:5:1", "season": 5, "episode": 1, "released": iso(time.time() + 60 * DAY)}]
    add_addon(k, stub.base + "/streams", stream_addon_manifest())
    t = lib_show(k, "libtracker", mid, "Tracker", {1: 13, 2: 20, 3: 10}, old + s4 + s5)
    r = run(k.title(t["id"], req(), PROFILE))
    rows = {x["season"]: x for x in r["season_info"]}
    assert [x["season"] for x in r["season_info"]] == [1, 2, 3, 4, 5]
    assert [rows[s]["episodes"] for s in (1, 2, 3, 4)] == [13, 20, 22, 8]
    assert rows[5]["episodes"] == 0 and rows[5]["date"] == iso(time.time() + 60 * DAY)[:10]
    # S4 episodes are listed on the page like any other
    assert sorted(m["episode"] for m in r["missing"] if m["season"] == 4) == list(range(1, 9))


def test_season_picker_without_a_source_addon_only_has_library_seasons(k, stub):
    """No addon can play episodes: only the seasons with files are offered, counted by their files"""
    mid, t0 = "tt0000111", time.time() - 400 * DAY
    old = episodes(mid, 1, 3, t0) + episodes(mid, 2, 5, t0 + 100 * DAY)
    t = lib_show(k, "lib111", mid, "Show K", {1: 3, 2: 2}, old)
    r = run(k.title(t["id"], req(), PROFILE))
    assert r["season_info"] == [{"season": 1, "episodes": 3, "date": None}, {"season": 2, "episodes": 2, "date": None}]


# ---- Continue Watching

def watched_stream(k, mid, s, e):
    k.db().q("INSERT INTO streams (id, url, kind, video_id, name, label, addon, poster, year, added) VALUES (?,?,?,?,?,?,?,?,?,?)",
             (f"s{mid}{s}{e}", "https://x.example/v.mkv", "series", f"{mid}:{s}:{e}", "Show", "", "Streams", None, "2024", time.time()))
    k.db().q("INSERT INTO watch (profile_id, file_id, pos, dur, watched, updated) VALUES (1,?,?,?,1,?)", (f"s{mid}{s}{e}", 2500, 2500, time.time()))


def test_continue_watching_goes_on_to_the_new_season(k, stub):
    mid, t0 = "tt0000120", time.time() - 400 * DAY
    add_addon(k, stub.base + "/streams", stream_addon_manifest())
    old = episodes(mid, 1, 2, t0) + episodes(mid, 2, 2, t0 + 100 * DAY) + episodes(mid, 3, 2, t0 + 200 * DAY)
    cinemeta(stub, mid, "Show K", old)
    meta_addon(k, stub, mid, "Show K", old + episodes(mid, 4, 2, time.time() - 9 * DAY))
    run(k.external_title("series", mid, 1, "", PROFILE))
    watched_stream(k, mid, 3, 2)

    async def go():
        return k.continue_list([], k.watch_map(1), 1)
    cards = run(go())
    assert [(c["season"], c["episode"], c["next_episode"]) for c in cards] == [(4, 1, True)]


def test_continue_watching_past_the_known_end_asks_the_show_again(k, stub, monkeypatch):
    mid, t0 = "tt0000121", time.time() - 400 * DAY
    add_addon(k, stub.base + "/streams", stream_addon_manifest())
    old = episodes(mid, 1, 2, t0) + episodes(mid, 2, 2, t0 + 100 * DAY)
    cinemeta(stub, mid, "Show L", old)
    run(k.external_title("series", mid, 1, "", PROFILE))
    watched_stream(k, mid, 2, 2)
    asked = []
    monkeypatch.setattr(k, "refresh_series_soon", lambda t, show: asked.append(show))

    async def go():
        return k.continue_list([], k.watch_map(1), 1)
    run(go())
    assert asked == [mid]


def test_refresh_series_soon_gets_the_new_season(k, stub):
    mid, t0 = "tt0000122", time.time() - 400 * DAY
    old = episodes(mid, 1, 2, t0)
    cinemeta(stub, mid, "Show M", old)
    run(k.external_title("series", mid, 1, "", PROFILE))
    cinemeta(stub, mid, "Show M", old + episodes(mid, 2, 2, time.time() - DAY))

    async def go():
        k.refresh_series_soon(None, mid)
        for _ in range(50):
            await k.asyncio.sleep(0.05)
            m = k.cached_meta(f"ext:series:{mid}")[0]
            if any(v["season"] == 2 for v in m["videos"]):
                return True
        return False
    assert run(go())
