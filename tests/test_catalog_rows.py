"""Issue 1 (Home, browse and search are made from the Cinemeta catalogs, not what is in TorBox or the Library first) and issue 2 (no film or show
without a wide banner picture in those lists)"""
import time

import pytest
from starlette.requests import Request

from conftest import PROFILE, add_addon, run


@pytest.fixture(autouse=True)
def addon_rows_on(monkeypatch):
    """Home leaves the addons' film and show rows off unless HOME_ADDON_ROWS=on, these tests are about those rows"""
    monkeypatch.setenv("HOME_ADDON_ROWS", "on")

def req():
    return Request({"type": "http", "headers": [], "method": "GET", "path": "/", "query_string": b""})


def cinemeta_addon(k, stub, movies=120, series=60, bad_every=3, page=50):
    """The Cinemeta addon: Popular movies and series catalogs with skip and genre, pages of `page` like the real one. Every `bad_every`th title's
    background link answers 404 (Cinemeta gives every title a metahub background link, a missing picture only shows as a 404)"""
    man = {"id": "com.linvo.cinemeta", "name": "Cinemeta", "version": "3.0.0", "resources": ["catalog", "meta"], "types": ["movie", "series"], "idPrefixes": ["tt"],
           "catalogs": [{"type": t, "id": "top", "name": "Popular", "extra": [{"name": "genre", "options": ["Drama", "Comedy"]}, {"name": "skip"}, {"name": "search"}]}
                        for t in ("movie", "series")]}
    add_addon(k, stub.base + "/cinemeta", man)
    good = set()
    for kind, n, pre in (("movie", movies, 1), ("series", series, 2)):
        items = []
        for i in range(n):
            mid = f"tt{pre}{i:06d}"
            bg = f"{stub.base}/img/bg/{mid}.jpg"
            if i % bad_every != bad_every - 1:
                stub.image(f"/img/bg/{mid}.jpg")
                good.add(mid)
            items.append({"id": mid, "type": kind, "name": f"{kind.title()} {i}", "poster": f"{stub.base}/img/p/{mid}.jpg", "background": bg,
                          "genres": ["Drama"] if i % 2 else ["Comedy"], "releaseInfo": "2020", "imdbRating": "7.1"})
        for s in range(0, n, page):
            path = f"/cinemeta/catalog/{kind}/top.json" if s == 0 else f"/cinemeta/catalog/{kind}/top/skip={s}.json"
            stub.set(path, {"metas": items[s:s + page]})
            for g in ("Drama", "Comedy"):
                gp = f"/cinemeta/catalog/{kind}/top/genre={g}.json" if s == 0 else f"/cinemeta/catalog/{kind}/top/genre={g}&skip={s}.json"
                stub.set(gp, {"metas": [m for m in items if g in m["genres"]][s:s + page]})
        stub.set(f"/cinemeta/catalog/{kind}/top/skip={n - n % page + (page if n % page == 0 else 0)}.json", {"metas": []})
    return good


def lib_movie(k, tid, name, imdb, bg=None):
    """A film on the Storage Box (what the TorBox sync downloaded)"""
    fid = tid + "-f"
    k.LIB["files"][fid] = {"id": fid, "rel": f"{name}.mkv", "path": f"/nope/{fid}.mkv", "name": f"{name}.mkv", "size": 1, "mtime": 0, "title_id": tid,
                           "season": None, "episode": None, "quality": None, "ext_subs": []}
    k.LIB["titles"][tid] = {"id": tid, "key": f"movie:{name.lower()}", "kind": "movie", "guess_name": name, "year": "2001", "files": [fid], "added": time.time(), "size": 1}
    k.meta_put(f"movie:{name.lower()}", {"id": imdb, "kind": "movie", "name": name, "genres": ["Drama", "Comedy"], "releaseInfo": "2001", "rating": "9.0",
                                        "poster": "https://p.example/x.jpg", "background": bg, "videos": []})


def shelf(h, sid):
    return next((s for s in h["shelves"] if s["id"] == sid), None)


# ---- issue 2: banners

def test_home_catalog_rows_only_have_titles_with_a_banner_and_stay_full(k, stub):
    good = cinemeta_addon(k, stub)
    run(k.refresh_catalogs())
    h = run(k.home(req(), PROFILE))
    assert not shelf(h, "movies") and not shelf(h, "shows")  # they have their own pages, no row on Home
    addons = tuple(s["id"] for s in h["shelves"] if s["id"].startswith("addon-"))
    assert addons
    for sid in addons:
        row = shelf(h, sid)
        assert row, sid
        assert row["items"], sid
        bad = [x["imdb"] for x in row["items"] if x.get("external") and x["imdb"] not in good]
        assert not bad, (sid, bad)
        assert len(row["items"]) == k.SHELF_FIRST, (sid, len(row["items"]))
    assert all(x["imdb"] in good for x in h["hero"])
    assert k.BANNER_STATS["dropped"] > 0


def test_more_of_a_row_is_filtered_too(k, stub):
    good = cinemeta_addon(k, stub)
    run(k.refresh_catalogs())
    h = run(k.home(req(), PROFILE))
    row = next(s for s in h["shelves"] if s["id"].startswith("addon-") and s["id"].endswith("movie-top"))
    more = run(k.shelf_more(row["id"], 50, PROFILE))
    assert more["items"] and all(x["imdb"] in good for x in more["items"])


def test_browse_pages_are_full_and_banner_only(k, stub):
    good = cinemeta_addon(k, stub, movies=150)
    r = run(k.browse_list(PROFILE, "movie", 0, 60))
    assert len(r["items"]) == 60
    assert all(x["imdb"] in good for x in r["items"])
    r2 = run(k.browse_list(PROFILE, "movie", 0, 30, ["Drama"]))
    assert r2["items"] and all(x["imdb"] in good for x in r2["items"])


def test_search_results_need_a_banner(k, stub):
    good = cinemeta_addon(k, stub)
    hits = [{"id": f"tt3{i:06d}", "type": "movie", "name": f"Needle {i}", "background": f"{stub.base}/img/bg/s{i}.jpg", "releaseInfo": str(2000 + i)} for i in range(6)]
    for i in range(0, 6, 2):
        stub.image(f"/img/bg/s{i}.jpg")
    stub.set("/cinemeta/catalog/movie/top/search=needle.json", {"metas": hits})
    stub.set("/cinemeta/catalog/series/top/search=needle.json", {"metas": []})
    r = run(k.search_addons("needle", 0, PROFILE))
    got = sorted(x["imdb"] for x in r["external"])
    assert got == ["tt3000000", "tt3000002", "tt3000004"]
    assert good  # the catalog was set up


def test_banner_check_is_cached_not_asked_every_time(k, stub):
    cinemeta_addon(k, stub, movies=60, series=10)
    run(k.refresh_catalogs())
    run(k.home(req(), PROFILE))
    first = sum(1 for m, p in stub.hits if m == "HEAD")
    assert first > 0
    run(k.home(req(), PROFILE))
    assert sum(1 for m, p in stub.hits if m == "HEAD") == first


def test_banner_host_trouble_does_not_empty_the_rows(k, stub):
    """A picture host that errors (500) is not the title's fault, those stay. A clear 404 or a non image goes"""
    stub.set("/img/a.jpg", (500, "text/plain", b"oops"))
    stub.set("/img/b.jpg", (200, "text/html", b"<html>" + b"x" * 5000))
    stub.set("/img/c.jpg", (200, "image/jpeg", b"\xff\xd8tiny"))
    stub.image("/img/d.jpg")
    items = [k.ext_preview({"id": f"tt40000{i}", "type": "movie", "name": n, "background": f"{stub.base}/img/{n}.jpg"}, "movie") for i, n in enumerate("abcde")]
    kept = run(k.keep_banners(items))
    assert sorted(x["name"] for x in kept) == ["a", "d"]


def test_setting_off_keeps_every_title(k, stub, monkeypatch):
    cinemeta_addon(k, stub)
    monkeypatch.setattr(k, "HIDE_NO_BANNER", False)
    r = run(k.browse_list(PROFILE, "movie", 0, 60))
    assert len(r["items"]) == 60 and [x["imdb"] for x in r["items"]][:3] == ["tt1000000", "tt1000001", "tt1000002"]


def test_dropped_count_shows_on_the_server_page(k, stub):
    cinemeta_addon(k, stub)
    run(k.browse_list(PROFILE, "movie", 0, 60))
    s = k.up_stats()
    assert s["banners"]["on"] is True and s["banners"]["dropped"] > 0 and s["banners"]["missing"] > 0


# ---- issue 1: Cinemeta first, not TorBox or the Library first

def test_titles_with_no_sources_still_show(k, stub):
    """A catalog title an addon check said had nothing to play used to be hidden from every list, now the catalogs decide"""
    good = cinemeta_addon(k, stub, bad_every=1000)
    first = "tt1000000"
    k.db().q("INSERT OR REPLACE INTO sources_seen VALUES (?,?,?,?)", (first, "movie", 0, time.time()))
    run(k.refresh_catalogs())
    r = run(k.browse_list(PROFILE, "movie", 0, 20))
    assert r["items"][0]["imdb"] == first
    h = run(k.home(req(), PROFILE))
    row = next(s for s in h["shelves"] if s["id"].startswith("addon-") and s["id"].endswith("movie-top"))
    assert row["items"][0]["imdb"] == first and first in good


def test_browse_is_catalog_order_not_library_first(k, stub):
    cinemeta_addon(k, stub, bad_every=1000)
    lib_movie(k, "lib1", "Zzz Library Film", "tt7777777", "https://bg.example/l.jpg")
    r = run(k.browse_list(PROFILE, "movie", 0, 20))
    assert [x["imdb"] for x in r["items"][:3]] == ["tt1000000", "tt1000001", "tt1000002"]
    assert "tt7777777" not in [x["imdb"] for x in r["items"]]
    # Asking for the Library on its own still lists it
    r = run(k.browse_list(PROFILE, "movie", 0, 20, src="lib"))
    assert [x["imdb"] for x in r["items"]] == ["tt7777777"]


def test_home_rows_and_hero_come_from_the_catalogs(k, stub):
    cinemeta_addon(k, stub, bad_every=1000)
    lib_movie(k, "lib1", "Zzz Library Film", "tt7777777", "https://bg.example/l.jpg")
    run(k.refresh_catalogs())
    h = run(k.home(req(), PROFILE))
    assert h["hero"] and all(x.get("external") for x in h["hero"])
    movie_row = next(s for s in h["shelves"] if s["id"].startswith("addon-") and s["id"].endswith("movie-top"))
    assert [x["imdb"] for x in movie_row["items"][:3]] == ["tt1000000", "tt1000001", "tt1000002"]
    for sid in ("acclaimed",) + tuple(s["id"] for s in h["shelves"] if s["id"].startswith("g-")):
        row = shelf(h, sid)
        if row:
            assert row["items"][0].get("external"), sid
    # The Library still has its own row
    assert any(x.get("id") == "lib1" for x in shelf(h, "recent")["items"])


def test_british_rows_dont_need_sources(k, stub):
    meta = {"id": "tt5000001", "type": "series", "name": "A British Show", "imdbRating": 7.5}
    assert run(k.uk_check("series", (meta, "tt5000001", "tt5000001:1:1"))) == meta


def test_library_search_results_dont_get_a_push(k, stub):
    lib_movie(k, "lib1", "Needle Film", "tt7777777")
    r = run(k.search("needle film", PROFILE))
    s = r["titles"][0]
    assert s["score"] == round(k.name_score("needle film", "Needle Film") + 9.0, 2)


def test_popular_and_featured_rows_are_off_on_home_unless_asked_for(k, stub, monkeypatch):
    cinemeta_addon(k, stub)
    run(k.refresh_catalogs())
    monkeypatch.delenv("HOME_ADDON_ROWS", raising=False)
    h = run(k.home(req(), PROFILE))
    assert not [s for s in h["shelves"] if s["id"].startswith("addon-")]
    monkeypatch.setenv("HOME_ADDON_ROWS", "on")
    h = run(k.home(req(), PROFILE))
    assert [s for s in h["shelves"] if s["id"].startswith("addon-")]


def test_a_filter_few_titles_pass_keeps_paging_past_the_scan_limit(k, monkeypatch):
    """Movies and TV Shows with a filter (genre plus decade): the scan used to start again from the first catalog page for each page and stop after 40
    rounds, so only the first page or two ever came and the grid never loaded more. Now it carries on from where it stopped"""
    PAGE, TOTAL = 20, 6000

    def metas(off):
        out = []
        for i in range(off, min(off + PAGE, TOTAL)):
            out.append({"id": f"tt{i:07d}", "type": "movie", "name": f"Film {i}", "poster": "https://p.example/p.jpg", "background": "https://p.example/b.jpg",
                        "genres": ["Drama"], "releaseInfo": "1995" if i % 50 == 0 else "2020", "imdbRating": "7.0"})
        return out

    async def fake_page(a, c, skip, genre=None):
        return metas(skip)

    async def banners(x):
        return x
    cat = ({"m": {"id": "fake", "name": "Fake"}}, {"type": "movie", "id": "top"})
    monkeypatch.setattr(k, "catalog_page", fake_page)
    monkeypatch.setattr(k, "home_catalogs", lambda: [cat])
    monkeypatch.setattr(k, "catalog_genres", lambda c: [])
    monkeypatch.setattr(k, "keep_banners", banners)
    getattr(k, "BROWSE_SCAN", {}).clear()
    seen, skip, pages = [], 0, 0
    while pages < 40:
        r = run(k.browse_list(PROFILE, "movie", skip, 10, decade=1990))
        seen += [x["name"] for x in r["items"]]
        pages += 1
        if r["next"] is None:
            break
        skip = r["next"]
    # 6000 titles, one in 50 is from the 90s: 120 of them, far more than one scan of 40 rounds (800 titles) finds
    assert len(seen) == 120 and len(set(seen)) == 120, (len(seen), pages)


def test_a_catalog_page_that_fails_once_does_not_end_the_list(k, monkeypatch):
    """One failed answer from an addon used to end that catalog for the whole scan (kept ten minutes since the paging fix), so the list stopped at the first
    bad page. It is tried again by the next ask now, three times at most"""
    PAGE, TOTAL = 20, 200
    calls = {"n": 0}

    async def fake_page(a, c, skip, genre=None):
        calls["n"] += 1
        if skip == 40 and calls["n"] < 5:
            return None   # the page at 40 fails twice (two asks), then answers
        return [{"id": f"tt{i:07d}", "type": "movie", "name": f"Film {i}", "poster": "https://p.example/p.jpg", "background": "https://p.example/b.jpg", "genres": ["Drama"],
                 "releaseInfo": "2020", "imdbRating": "7.0"} for i in range(skip, min(skip + PAGE, TOTAL))]

    async def banners(x):
        return x
    cat = ({"m": {"id": "fake", "name": "Fake"}}, {"type": "movie", "id": "top"})
    monkeypatch.setattr(k, "catalog_page", fake_page)
    monkeypatch.setattr(k, "home_catalogs", lambda: [cat])
    monkeypatch.setattr(k, "catalog_genres", lambda c: [])
    monkeypatch.setattr(k, "keep_banners", banners)
    k.BROWSE_SCAN.clear()
    seen, skip, rounds = [], 0, 0
    while rounds < 30:
        r = run(k.browse_list(PROFILE, "movie", skip, 30))
        seen += [x["name"] for x in r["items"]]
        rounds += 1
        if r["next"] is None:
            break
        skip = r["next"]
    assert len(seen) == TOTAL == len(set(seen)), (len(seen), rounds)
