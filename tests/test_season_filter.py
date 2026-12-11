"""The Season filter on Movies and TV Shows (/api/browse?season=christmas): the hand picked lists first, then titles that fit by their own
words, paged without copies, with the other filters, kids profiles and the banner rule applied, and the season it is now by the date"""
import asyncio
import datetime

import pytest
from fastapi import HTTPException

from conftest import PROFILE, add_addon, run
from test_catalog_rows import lib_movie

KIDS = {"id": 1, "name": "Kid", "kids": 1, "prefs": {}}


def addon(k, stub):
    """Cinemeta with a searchable Popular catalog per type, like the real one"""
    man = {"id": "com.linvo.cinemeta", "name": "Cinemeta", "version": "3.0.0", "resources": ["catalog", "meta"], "types": ["movie", "series"], "idPrefixes": ["tt"],
           "catalogs": [{"type": t, "id": "top", "name": "Popular", "extra": [{"name": "genre", "options": ["Drama", "Comedy"]}, {"name": "skip"}, {"name": "search"}]}
                        for t in ("movie", "series")]}
    add_addon(k, stub.base + "/cinemeta", man)


def title(stub, mid, name, kind="movie", genres=("Comedy",), rating="6.5", bg=True, year=2020):
    """A title Cinemeta knows (its details at /meta) with a background that is there (or a 404 when bg=False)"""
    if bg:
        stub.image(f"/img/bg/{mid}.jpg")
    m = {"id": mid, "type": kind, "name": name, "genres": list(genres), "imdbRating": rating, "releaseInfo": str(year),
         "poster": f"{stub.base}/img/p/{mid}.jpg", "background": f"{stub.base}/img/bg/{mid}.jpg"}
    stub.set(f"/cinemeta/meta/{kind}/{mid}.json", {"meta": m})
    return {k_: v for k_, v in m.items() if k_ not in ("genres", "imdbRating")}  # search hits come without genres or a rating


def search(stub, kind, word, hits):
    stub.set(f"/cinemeta/catalog/{kind}/top/search={word}.json", {"metas": hits})


def world(k, stub, monkeypatch, keyword=70):
    """3 hand picked Christmas films, `keyword` more found by search (ratings 5.0 to 8.4), and the ones that must stay out"""
    addon(k, stub)
    monkeypatch.setattr(k, "SEASON_TITLES", {
        "christmas": [("tt0000001", "m", "Elf"), ("tt0000002", "m", "Die Hard"), ("tt0000003", "m", "Krampus"), ("tt0000101", "s", "Dash & Lily")],
        "halloween": [("tt0000201", "m", "Halloween")],
        "valentines": [("tt0000301", "m", "The Notebook"), ("tt0000302", "m", "Titanic")],
        "easter": [],
    })
    title(stub, "tt0000001", "Elf", genres=("Comedy", "Family"), rating="7.1")
    title(stub, "tt0000002", "Die Hard", genres=("Action", "Thriller"), rating="8.2")
    title(stub, "tt0000003", "Krampus", genres=("Comedy", "Horror"), rating="6.2")
    title(stub, "tt0000101", "Dash & Lily", kind="series", genres=("Romance",), rating="7.0")
    title(stub, "tt0000201", "Halloween", genres=("Horror",), rating="7.7")
    title(stub, "tt0000301", "The Notebook", genres=("Romance",), rating="7.8")
    title(stub, "tt0000302", "Titanic", genres=("Romance",), rating="7.9")
    hits = [title(stub, f"tt10{i:05d}", f"Christmas Story {i}", genres=("Romance",) if i % 2 else ("Comedy", "Family"),
                  rating=f"{5.0 + (i % 35) / 10:.1f}", year=1990 + i % 30) for i in range(keyword)]
    hits += [title(stub, "tt2000001", "No Banner Christmas", rating="9.0", bg=False),     # no background: the banner rule drops it
             title(stub, "tt2000002", "Christmas Flop", rating="3.1"),                    # rated too low
             title(stub, "tt2000003", "Santa Clarita Nights", rating="8.0"),              # Santa Clarita is a place
             title(stub, "tt2000004", "Elf", rating="7.1"),                               # the hand picked Elf again
             title(stub, "tt2000005", "Gift Wrap", rating="8.8")]                         # found by search but nothing seasonal in it
    search(stub, "movie", "christmas", hits)
    search(stub, "movie", "santa", [hits[-3]])
    return [h["id"] for h in hits[:keyword]]


def ids(r):
    return [x["imdb"] for x in r["items"]]


def browse(k, **kw):
    args = dict(kind="movie", skip=0, genres="", decade=0, minr=0, src="", sort="added", q="", season="", p=PROFILE)
    args.update(kw)
    return run(k.browse(**args))


# ---- the key

def test_unknown_season_is_a_400_and_case_does_not_matter(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=10)
    with pytest.raises(HTTPException) as e:
        browse(k, season="summer")
    assert e.value.status_code == 400
    r = browse(k, season=" Christmas ")
    assert ids(r)[:3] == ["tt0000001", "tt0000002", "tt0000003"]
    assert r["seasons"]


# ---- what fits

@pytest.mark.parametrize("key,name,genres,desc,want", [
    ("easter", "Eastern Promises", ["Crime"], "", False),
    ("easter", "Easter Island", ["Documentary"], "", False),
    ("easter", "The Easter Rising", ["History"], "", False),
    ("easter", "Easter Sunday", ["Comedy"], "", True),
    ("easter", "Easter Bloody Easter", ["Horror"], "", False),
    ("easter", "A Quiet Weekend", ["Drama"], "A family gathers for Easter Sunday.", True),
    ("easter", "Pacific Story", ["Documentary"], "A journey to Easter Island.", False),
    ("christmas", "The Santa Clause", ["Comedy"], "", True),
    ("christmas", "Santa Clarita Diet", ["Comedy", "Horror"], "", False),
    ("christmas", "Santa Fe Trail", ["Western"], "", False),
    ("christmas", "Christmas Island Diaries", ["Documentary"], "", False),
    ("christmas", "Black Christmas", ["Horror"], "", True),
    ("christmas", "A Quiet Night", ["Drama"], "Snowed in on Christmas Eve.", True),
    ("christmas", "Christmastime Is Here", ["Drama"], "", False),
    ("halloween", "Ghost", ["Romance", "Drama"], "", False),
    ("halloween", "Ghost Rider", ["Action", "Fantasy"], "", False),
    ("halloween", "The Haunted Mansion", ["Family", "Comedy"], "", True),
    ("halloween", "Vampire Academy", ["Horror", "Fantasy"], "", True),
    ("halloween", "Halloween Kills", ["Thriller"], "", True),
    ("halloween", "The Witcher", ["Fantasy"], "", False),
    ("valentines", "My Bloody Valentine", ["Horror"], "", False),
    ("valentines", "Valentine's Day", ["Comedy", "Romance"], "", True),
    ("valentines", "Valentine", ["Romance"], "", True),
    ("valentines", "Valentine Road", ["Documentary"], "", False),
    # False hits seen in a run against the real Cinemeta
    ("christmas", "Santa diabla", ["Crime", "Drama", "Mystery"], "", False),
    ("christmas", "Santa Claus: The Serial Killer", ["Documentary", "Crime"], "", False),
    ("christmas", "Bad Santa 2", ["Comedy", "Crime", "Drama"], "", True),
    ("christmas", "Santa's Slay", ["Comedy", "Fantasy", "Horror"], "", True),
    ("halloween", "Race to Witch Mountain", ["Action", "Adventure", "Family"], "", False),
    ("halloween", "The Chronicles of Narnia: The Lion, the Witch and the Wardrobe", ["Adventure", "Family", "Fantasy"], "", False),
    ("halloween", "Haunted Mansion", ["Comedy", "Drama", "Family"], "", True),
    ("valentines", "The St. Valentine's Day Massacre", ["Crime", "Drama", "History"], "", False),
    ("valentines", "Shirley Valentine", ["Comedy", "Drama", "Romance"], "", True),
])
def test_words_are_whole_and_guarded(k, key, name, genres, desc, want):
    assert k.season_fits(key, {"name": name, "genres": genres, "description": desc}) is want


def test_cast_and_crew_never_count(k):
    t = {"name": "A Quiet Film", "genres": ["Drama"], "description": "", "cast": ["Eric Christmas"], "director": ["Santa Something"]}
    assert not any(k.season_fits(key, t) for key in k.SEASON_KEYS)


# ---- the list

def test_hand_picked_first_then_best_rated_and_paged_without_copies(k, stub, monkeypatch):
    kw = world(k, stub, monkeypatch, keyword=50)  # addon_search keeps 60 hits per catalog, the real Cinemeta sends about 20
    r1 = run(k.browse_list(PROFILE, "movie", 0, 30, season="christmas"))
    assert ids(r1)[:3] == ["tt0000001", "tt0000002", "tt0000003"]
    assert r1["next"] == 30
    r2 = run(k.browse_list(PROFILE, "movie", 30, 30, season="christmas"))
    assert r2["next"] is None
    rated = [float(x["rating"]) for x in r1["items"][3:] + r2["items"]]
    assert rated == sorted(rated, reverse=True)
    got = ids(r1) + ids(r2)
    assert len(got) == len(set(got)) == 53
    assert set(got) == {"tt0000001", "tt0000002", "tt0000003"} | set(kw)
    # Left out: no banner, rated too low, Santa Clarita, nothing seasonal, the show (wrong type), Elf twice
    for bad in ("tt2000001", "tt2000002", "tt2000003", "tt2000004", "tt2000005", "tt0000101"):
        assert bad not in got


def test_shows_get_their_own_list(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=4)
    r = run(k.browse_list(PROFILE, "series", 0, 60, season="christmas"))
    assert ids(r) == ["tt0000101"]


def test_with_a_genre_and_a_sort(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=30)
    r = run(k.browse_list(PROFILE, "movie", 0, 60, ["Romance"], season="christmas"))
    assert r["items"] and all("Romance" in x["genres"] for x in r["items"])
    assert "tt0000001" not in ids(r)
    r = run(k.browse_list(PROFILE, "movie", 0, 60, sort="name", season="christmas"))
    names = [k.norm(x["name"]) for x in r["items"]]
    assert names == sorted(names)
    r = run(k.browse_list(PROFILE, "movie", 0, 60, sort="year", season="christmas"))
    years = [int(x["releaseInfo"]) for x in r["items"]]
    assert years == sorted(years, reverse=True)
    r = run(k.browse_list(PROFILE, "movie", 0, 60, minr=8.0, season="christmas"))
    assert r["items"] and all(float(x["rating"]) >= 8.0 for x in r["items"])


def test_kids_profile_only_gets_kids_titles(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=20)
    r = run(k.browse_list(KIDS, "movie", 0, 60, season="christmas"))
    assert r["items"] and all("Family" in x["genres"] for x in r["items"])
    assert "tt0000002" not in ids(r) and "tt0000003" not in ids(r)  # Die Hard, Krampus
    full = run(k.season_options("movie", False))
    kids = run(k.season_options("movie", True))
    count = lambda opts: next(o["count"] for o in opts if o["key"] == "christmas")
    assert count(kids) < count(full)


def test_banner_rule_off_keeps_the_title_without_a_banner(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=5)
    monkeypatch.setattr(k, "HIDE_NO_BANNER", False)
    r = run(k.browse_list(PROFILE, "movie", 0, 60, season="christmas"))
    assert "tt2000001" in ids(r)


def test_library_only(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=5)
    lib_movie(k, "lib1", "Christmas at Home", "tt7000001", "https://bg.example/1.jpg")
    lib_movie(k, "lib2", "Plain Film", "tt7000002", "https://bg.example/2.jpg")
    lib_movie(k, "lib3", "Die Hard", "tt0000002", "https://bg.example/3.jpg")  # hand picked, nothing seasonal in the name
    r = run(k.browse_list(PROFILE, "movie", 0, 60, src="lib", sort="name", season="christmas"))
    assert [x["id"] for x in r["items"]] == ["lib1", "lib3"]
    assert r["library"] == 2
    r = run(k.browse_list(PROFILE, "movie", 0, 60, src="lib", season="halloween"))
    assert r["items"] == [] and r["next"] is None


def test_the_pool_is_kept_not_asked_again(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=10)
    run(k.browse_list(PROFILE, "movie", 0, 60, season="christmas"))
    n = len(stub.hits)
    run(k.browse_list(PROFILE, "movie", 0, 60, ["Romance"], season="christmas"))
    run(k.browse_list(PROFILE, "movie", 60, 60, season="christmas"))
    assert len(stub.hits) == n


# ---- the date and the choices

@pytest.mark.parametrize("day,want", [
    (datetime.date(2026, 12, 10), "christmas"), (datetime.date(2027, 1, 3), "christmas"), (datetime.date(2026, 11, 16), "christmas"),
    (datetime.date(2026, 10, 20), "halloween"), (datetime.date(2026, 2, 10), "valentines"), (datetime.date(2026, 4, 1), "easter"),
    (datetime.date(2027, 3, 20), "easter"), (datetime.date(2026, 7, 15), None), (datetime.date(2026, 2, 20), None),
])
def test_season_by_date(k, day, want):
    assert k.season_by_date(day) == want


def test_home_season_off_is_only_for_home(k, monkeypatch):
    monkeypatch.setenv("HOME_SEASON", "off")
    assert k.season_key(datetime.date(2026, 12, 10)) is None
    assert k.season_by_date(datetime.date(2026, 12, 10)) == "christmas"
    monkeypatch.setenv("HOME_SEASON", "easter")
    assert k.season_key(datetime.date(2026, 12, 10)) == "easter"


def test_choices_put_now_first_and_hide_small_seasons(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=10)
    monkeypatch.setattr(k, "season_by_date", lambda today=None: "halloween")
    opts = run(k.season_options("movie"))
    # Halloween has 1 title and Valentine's 2, under SEASON_MIN, Easter none. Christmas has 13
    assert [o["key"] for o in opts] == ["christmas"]
    assert opts[0]["count"] == 13 and opts[0]["now"] is False
    # The one picked stays, even when small, and the one it is now is first and marked
    opts = run(k.season_options("movie", chosen="halloween"))
    assert [(o["key"], o["now"]) for o in opts] == [("halloween", True), ("christmas", False)]
    monkeypatch.setattr(k, "SEASON_MIN", 2)
    opts = run(k.season_options("movie"))
    assert [o["key"] for o in opts] == ["christmas", "valentines"]
    assert [o["name"] for o in opts] == ["Christmas", "Valentine's Day"]


def test_browse_answer_has_the_choices(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=10)
    monkeypatch.setattr(k, "SEASON_OPTIONS_WAIT", 30)
    r = browse(k)
    assert [o["key"] for o in r["seasons"]] == ["christmas"]
    r = browse(k, kind="series")
    assert r["seasons"] == []
    r = browse(k, skip=60, season="christmas")
    assert "seasons" not in r


def test_home_row_uses_the_same_list(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=0)
    run(k.season_refresh("christmas"))
    assert [x["imdb"] for x in k.SEASON["ext"]] == ["tt0000001", "tt0000002", "tt0000003", "tt0000101"]


def test_home_has_the_season_row_on_the_first_visit(k, stub, monkeypatch):
    """The list used to be made in the background by the first Home visit, so the row only showed from the second one"""
    world(k, stub, monkeypatch, keyword=0)
    monkeypatch.setenv("HOME_SEASON", "christmas")
    monkeypatch.setattr(k, "lib_by_meta_id", lambda summ: {})
    k.SEASON.update(key=None, t=0.0, ext=[])
    assert k.season_shelf([]) == []                    # nothing made yet
    run(k.season_ready())
    row = k.season_shelf([])[0]
    assert row["id"] == "season-christmas" and len(row["items"]) == 4
    # Asked again it does not look anything up again
    ext = k.SEASON["ext"]
    run(k.season_ready())
    assert k.SEASON["ext"] is ext


def test_search_words_go_on_to_the_next_pages(k, stub, monkeypatch):
    """The real Cinemeta sends about 20 hits for a word, the list carries on with skip so a season has more than that"""
    kw = world(k, stub, monkeypatch, keyword=10)
    first = 10 + 5                                     # the hits world() put on the first page
    more = [title(stub, f"tt30{i:05d}", f"Christmas Again {i}", rating="7.5") for i in range(12)]
    search(stub, "movie", "christmas&skip=" + str(first), more)
    search(stub, "movie", "christmas&skip=" + str(first + 12), [])
    got = {x["imdb"] for x in run(k.season_pool("christmas", "movie"))}
    assert {m["id"] for m in more} <= got and set(kw) <= got
    # With one page asked for the later pages are not looked at
    monkeypatch.setattr(k, "SEASON_SEARCH_PAGES", 1)
    k.SEASON_POOL.clear()
    got = {x["imdb"] for x in run(k.season_pool("christmas", "movie"))}
    assert not ({m["id"] for m in more} & got)


def test_home_row_ends_with_cards_into_the_filter(k, stub, monkeypatch):
    world(k, stub, monkeypatch, keyword=10)
    monkeypatch.setenv("HOME_SEASON", "christmas")
    monkeypatch.setattr(k, "lib_by_meta_id", lambda summ: {})
    run(k.season_refresh("christmas"))
    # 13 films but 1 show: only the films have enough for the filter to list them, so only they get a card
    run(k.season_options("movie"))
    run(k.season_options("series"))
    row = k.season_shelf([])[0]
    assert row["ends"] == [{"href": "#/movies?season=christmas", "label": "More Movies"}]
    # Both when the show list is big enough too
    monkeypatch.setattr(k, "SEASON_MIN", 1)
    row = k.season_shelf([])[0]
    assert [e["href"] for e in row["ends"]] == ["#/movies?season=christmas", "#/shows?season=christmas"]
    # And none when neither is
    monkeypatch.setattr(k, "SEASON_MIN", 99)
    assert "ends" not in k.season_shelf([])[0]


def test_a_season_still_being_made_shows_the_hand_picked_titles_and_carries_on(k, stub, monkeypatch):
    """Christmas right after a restart: the full list takes a while to make. The page used to wait for all of it and time out (Couldn't load this list).
    Now one ask waits a few seconds, shows the hand picked titles, says it is still going (next, building) and the next ask has the rest"""
    kw = world(k, stub, monkeypatch, keyword=20)
    real = k.season_build

    async def slow(key, kind):
        await asyncio.sleep(0.6)
        return await real(key, kind)
    monkeypatch.setattr(k, "season_build", slow)
    monkeypatch.setattr(k, "SEASON_BROWSE_WAIT", 0.1)
    k.SEASON_POOL.clear()
    k.SEASON_BUILD.clear()
    async def go():
        r1 = await k.browse_list(PROFILE, "movie", 0, 60, season="christmas")
        assert r1["building"] is True and r1["next"] == len(r1["items"]) and ids(r1)[:3] == ["tt0000001", "tt0000002", "tt0000003"]
        got = ids(r1)
        for _ in range(40):
            r = await k.browse_list(PROFILE, "movie", len(got), 60, season="christmas")
            got += ids(r)
            if not r["next"]:
                break
            await asyncio.sleep(0.2)
        return r, got
    r, got = run(go())
    assert r["building"] is False and len(got) == len(set(got)) and set(kw) <= set(got) and got[:3] == ["tt0000001", "tt0000002", "tt0000003"]
