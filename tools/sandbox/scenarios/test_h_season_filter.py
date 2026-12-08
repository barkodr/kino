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


@pytest.mark.parametrize("screen", ["iphone", "laptop", "tv"])
def test_home_row_ends_with_see_more_cards(sandbox, br, record, screen):
    """Home's seasonal row ends with a More Movies card (and More TV Shows when the filter has enough shows). It opens the Movies page
    with the Season filter already on the same season. The fake world doesn't know the real hand picked titles so Home has no seasonal row
    of its own: the answer of /api/home gets one made from its Movies row, with the cards the server puts on it (tests/test_season_filter.py
    checks the server side)"""
    def add_row(route):
        r = route.fetch()
        j = r.json()
        items = next(x["items"] for x in j["shelves"] if x["style"] == "poster" and len(x["items"]) >= 6)[:8]
        row = {"id": "season-christmas", "title": "Christmas Time", "style": "poster", "items": items,
               "ends": [{"href": "#/movies?season=christmas", "label": "More Movies"}, {"href": "#/shows?season=christmas", "label": "More TV Shows"}]}
        j["shelves"].insert(0, row)
        route.fulfill(response=r, json=j)

    with open_screen(sandbox.url, screen, br=br, name=f"h-season-more-{screen}", weak=True) as s:
        s.page.route(re.compile(r"/api/home(\?|$)"), add_row)
        s.goto("#/home")
        s.page.wait_for_selector("section[aria-label='Christmas Time'] .more-card", timeout=30000)
        s.wait_idle()
        cards = s.js("() => [...document.querySelectorAll(\"section[aria-label='Christmas Time'] .more-card\")].map(a => ({ href: a.getAttribute('href'), text: a.textContent.trim() }))")
        record["cards"] = cards
        assert cards == [{"href": "#/movies?season=christmas", "text": "More Movies"}, {"href": "#/shows?season=christmas", "text": "More TV Shows"}], cards
        s.js("() => document.querySelector(\"section[aria-label='Christmas Time'] .more-card\").scrollIntoView({ inline: 'center', block: 'center' })")
        s.settle()
        record["end"] = s.screenshot(f"home-end-{screen}")
        s.page.click("section[aria-label='Christmas Time'] .more-card >> nth=0")
        s.page.wait_for_selector("#grid .tile, #grid .empty", timeout=30000)
        s.wait_idle()
        assert season_value(s) == "christmas"
        assert same(grid_names(s), XMAS)
