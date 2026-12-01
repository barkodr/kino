"""(h) The Season filter on Movies and TV Shows. Reece: "movies and tvshows page doesn't have a filter for season".
The fake Cinemeta has made up seasonal titles that only search finds (world.SEASONAL_MOVIES and SEASONAL_SERIES), so the filter has
something to show without changing Home. On a phone, a tablet, a laptop and a TV: pick Christmas, the grid changes to Christmas titles,
the address keeps season=christmas, Back from a title comes back to the same list, and a genre narrows it. On the TV the remote gets to the
Season control and picks a season with OK"""
import re

import pytest

from fakes import world
from tv.harness import open_screen

# What the filter must show for Christmas films in the fake world: found by the season's search words (christmas, santa, xmas), fits by name,
# rated 5 or more. Reindeer Road and Grinch Street fit but no search word finds them, so they are not there. The one without a banner may be:
# the sandbox app can't reach the real metahub to ask (the banner rule itself is tested in tests/test_season_filter.py)
FOUND = re.compile(r"\b(christmas|xmas|santa(?! clarita))\b", re.I)
XMAS = {m[1] for m in world.SEASONAL_MOVIES if m[5] and float(m[4]) >= 5.0 and FOUND.search(m[1])}
XMAS_FAMILY = {m[1] for m in world.SEASONAL_MOVIES if m[1] in XMAS and "Family" in m[3]}
MAYBE = {"Christmas Without Pictures"}
NEVER = {"The Christmas Flop", "Santa Clarita Blues", "Eastern Lights", "Ghost of a Chance", "Reindeer Road", "Grinch Street"}


def same(got, want):
    return set(got) - MAYBE == want


@pytest.fixture(scope="module", autouse=True)
def season_lists(sandbox):
    """The season lists are made in the background after start. Asking for each one waits for it, so the choices are the real ones"""
    c = sandbox.client()
    for kind in ("movie", "series"):
        for key in ("christmas", "halloween", "valentines", "easter"):
            assert c.get(f"/api/browse?kind={kind}&season={key}", timeout=300).status_code == 200


def grid_names(s):
    return s.js("() => [...document.querySelectorAll('#grid .tile .cap')].map(x => x.textContent.trim())")


def season_value(s):
    return s.js("() => { const e = document.querySelector('#season'); return e ? e.value : null }")


def open_movies(s, hash_="#/movies"):
    s.goto(hash_)
    s.page.wait_for_selector("#grid .tile, #grid .empty", timeout=30000)
    s.wait_idle()


def pick_season(s, tv, text):
    if tv:
        s.page.click("#seasonBtn")
        s.page.wait_for_selector(".pick-opt", timeout=5000)
        s.page.locator(".pick-opt", has_text=text).first.click()
    else:
        s.page.select_option("#season", label=s.js("(t) => [...document.querySelectorAll('#season option')].find(o => o.textContent.startsWith(t)).textContent", text))
    s.page.wait_for_function("() => /season=/.test(location.hash) || !document.querySelector('#season').value", timeout=5000)
    s.page.wait_for_selector("#grid .tile, #grid .empty", timeout=30000)
    s.wait_idle()


@pytest.mark.parametrize("screen", ["iphone", "ipad", "laptop", "tv"])
def test_pick_a_season(sandbox, br, record, screen):
    tv = screen == "tv"
    with open_screen(sandbox.url, screen, br=br, name=f"h-season-{screen}", weak=True) as s:
        open_movies(s)
        before = grid_names(s)
        opts = s.js("() => [...document.querySelectorAll('#season option')].map(o => o.textContent)")
        record["options"] = opts
        assert opts and opts[0] == "Any Season" and any(o.startswith("Christmas") for o in opts), opts
        # Seasons with fewer than 8 titles of this type are not offered (Valentine's has 2 films in the fake world, Easter none)
        assert not any(o.startswith(("Valentine", "Easter")) for o in opts), opts
        record["before"] = s.screenshot("before")

        pick_season(s, tv, "Christmas")
        after = grid_names(s)
        record["christmas"] = after
        record["after"] = s.screenshot("christmas")
        assert "season=christmas" in s.js("() => location.hash")
        assert after != before and same(after, XMAS), sorted(set(after) ^ XMAS)
        assert not set(after) & NEVER
        if tv:
            assert "Christmas" in s.js("() => document.querySelector('#seasonBtn').textContent")
        # Nothing runs off the side of the page
        assert s.js("() => document.documentElement.scrollWidth <= innerWidth + 1")

        # Back from a title comes back to the same list
        s.page.click("#grid a.tile >> nth=0")
        s.page.wait_for_function("() => !location.hash.startsWith('#/movies')", timeout=10000)
        s.wait_idle()
        s.page.go_back()
        s.page.wait_for_function("() => location.hash.startsWith('#/movies')", timeout=10000)
        s.page.wait_for_selector("#grid .tile", timeout=30000)
        s.wait_idle()
        assert season_value(s) == "christmas"
        assert grid_names(s) == after

        # A genre on top
        s.page.click(".chip[data-g='Family']")
        s.page.wait_for_function("() => /g=Family/.test(location.hash) && /season=christmas/.test(location.hash)", timeout=5000)
        s.wait_idle()
        fam = grid_names(s)
        record["christmas_family"] = fam
        record["family"] = s.screenshot("christmas-family")
        assert same(fam, XMAS_FAMILY), sorted(set(fam) ^ XMAS_FAMILY)

        # Back to any season puts the whole list back and takes season= out of the address
        s.page.click(".chip[data-g='']")
        s.wait_idle()
        pick_season(s, tv, "Any Season")
        assert "season=" not in s.js("() => location.hash")
        assert grid_names(s)[:len(before)] == before


def test_shows_have_it_too(sandbox, br, record):
    with open_screen(sandbox.url, "laptop", br=br, name="h-season-shows") as s:
        open_movies(s, "#/shows")
        pick_season(s, False, "Christmas")
        names = grid_names(s)
        record["shows"] = names
        want = {x[1] for x in world.SEASONAL_SERIES if FOUND.search(x[1])}  # Reindeer Patrol fits but no search word finds it
        assert set(names) == want, sorted(set(names) ^ want)
        # Halloween has only one show in the fake world, so it isn't offered for shows
        assert not s.js("() => [...document.querySelectorAll('#season option')].some(o => o.textContent.startsWith('Halloween'))")


def test_tv_remote_reaches_the_season_control(sandbox, br, record):
    with open_screen(sandbox.url, "tv", br=br, name="h-season-remote", weak=True) as s:
        open_movies(s)
        # The page starts on the first poster. Up past the genres to the filters (at 960 wide they take two lines: search, Sort and Season,
        # then Year, Rating and Where), then along the first line to Season
        path = [("start", (s.focused() or {}).get("id"), ((s.focused() or {}).get("text") or "")[:30])]
        for _ in range(8):
            fid = (s.focused() or {}).get("id")
            if fid == "seasonBtn":
                break
            key = "Right" if fid in ("q", "qGo", "sortBtn") else "Up"
            s.remote.press(key)
            path.append((key, (s.focused() or {}).get("id"), ((s.focused() or {}).get("text") or "")[:30]))
        record["path"] = path
        f = s.focused()
        assert f.get("id") == "seasonBtn", path
        assert f["vis"]["fully_visible"], f["vis"]
        record["focused"] = s.screenshot("season-focused")
        s.remote.press("Enter")
        s.page.wait_for_selector(".pick-opt", timeout=5000)
        s.settle()
        opts = s.js("() => [...document.querySelectorAll('.pick-opt')].map(b => b.textContent.trim())")
        record["picker"] = opts
        record["picker_shot"] = s.screenshot("season-picker")
        target = next(i for i, o in enumerate(opts) if o.startswith("Christmas"))
        for _ in range(target):
            s.remote.press("Down")
        assert s.focused()["text"].startswith("Christmas")
        s.remote.press("Enter")
        s.page.wait_for_function("() => /season=christmas/.test(location.hash)", timeout=5000)
        s.wait_idle()
        assert s.focused().get("id") == "seasonBtn"
        assert same(grid_names(s), XMAS)
        record["picked"] = s.screenshot("season-picked")
