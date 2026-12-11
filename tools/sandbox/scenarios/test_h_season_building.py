"""(h) A season list that is still being made: the page shows what there is, keeps the loading spinner, asks again by itself and ends with everything.
Reported on the TV: Christmas picked right after a deploy sat on two spinners and then said "Couldn't load this list"."""
import re

import pytest

from tv.harness import open_screen

CALLS = {"n": 0}


def items(a, b):
    return [{"id": f"tt{9100000 + i}", "kind": "movie", "name": f"Xmas Film {i}", "year": 2000, "releaseInfo": "2000", "poster": None, "background": "x", "genres": ["Comedy"], "rating": "7.0"} for i in range(a, b)]


def fake(route):
    u = route.request.url
    if "/api/browse" not in u or "kind=movie" not in u:
        return route.continue_()
    skip = int(re.search(r"skip=(\d+)", u).group(1)) if "skip=" in u else 0
    base = {"genres": ["Comedy"], "decades": [2000], "seasons": [{"key": "christmas", "name": "Christmas", "now": True}], "library": None, "has_ext": False}
    if "season=christmas" not in u:
        return route.fulfill(json={**base, "items": items(0, 5), "next": None, "building": False})
    CALLS["n"] += 1
    if skip == 0:
        return route.fulfill(json={**base, "items": items(0, 5), "next": 5, "building": True})
    if CALLS["n"] < 4:
        return route.fulfill(json={**base, "items": [], "next": skip, "building": True})
    got = items(skip, 45)
    route.fulfill(json={**base, "items": got, "next": None, "building": False})


@pytest.mark.parametrize("screen", ["tv", "laptop"])
def test_season_still_building_carries_on_by_itself(sandbox, br, screen):
    CALLS["n"] = 0
    with open_screen(sandbox.url, screen, br=br, name=f"h-season-building-{screen}") as s:
        s.page.route("**/api/browse*", fake)
        s.goto("#/movies")
        s.page.wait_for_selector("#grid .tile", timeout=30000)
        s.wait_idle()
        if screen == "tv":
            s.page.click("#seasonBtn")
            s.page.wait_for_selector(".pick-opt", timeout=5000)
            s.page.locator(".pick-opt", has_text="Christmas").first.click()
        else:
            s.page.select_option("#season", "christmas")
        s.page.wait_for_function("() => document.querySelectorAll('#grid .tile').length >= 40", timeout=60000)
        got = s.js("() => ({tiles: document.querySelectorAll('#grid .tile').length, err: !!document.querySelector('#grid .empty'), more: !document.querySelector('#gridMore').hidden})")
        assert got["tiles"] == 45 and not got["err"] and not got["more"], got
