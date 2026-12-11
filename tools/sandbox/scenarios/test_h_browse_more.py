"""(h) Movies and TV Shows: the bottom of the list says what is going on. With more to come there is a spinner or a Load More button, at the end it says
That's all of them and how many. Reported on the TV: scrolled to the bottom, more movies exist, nothing more loaded and nothing said why."""
import re

import pytest

from tv.harness import open_screen

TOTAL = 130


def items(a, b):
    return [{"id": f"tt{9300000 + i}", "kind": "movie", "name": f"Film {i}", "year": 2000, "releaseInfo": "2000", "poster": None, "background": "x", "genres": ["Comedy"], "rating": "7.0"} for i in range(a, b)]


def fake(route):
    u = route.request.url
    if "/api/browse" not in u or "kind=movie" not in u:
        return route.continue_()
    skip = int(re.search(r"skip=(\d+)", u).group(1)) if "skip=" in u else 0
    got = items(skip, min(skip + 60, TOTAL))
    route.fulfill(json={"items": got, "next": skip + len(got) if skip + 60 < TOTAL else None, "genres": ["Comedy"], "decades": [2000], "seasons": [], "library": None, "has_ext": False})


@pytest.mark.parametrize("screen", ["tv", "iphone", "laptop"])
def test_bottom_of_the_list_says_when_it_is_all(sandbox, br, screen):
    with open_screen(sandbox.url, screen, br=br, name=f"h-browse-more-{screen}") as s:
        s.page.route("**/api/browse*", fake)
        s.goto("#/movies")
        s.page.wait_for_selector("#grid .tile", timeout=30000)
        s.wait_idle()
        s.js("() => document.querySelector('#grid .tile').focus()")
        for _ in range(60):
            if screen == "tv":
                s.remote.press("Down")
            else:
                s.js("() => window.scrollTo(0, document.body.scrollHeight)")
                s.page.wait_for_timeout(150)
            if s.js("() => document.querySelectorAll('#grid .tile').length") >= TOTAL:
                break
        s.wait_idle()
        got = s.js("() => ({tiles: document.querySelectorAll('#grid .tile').length, more: document.querySelector('#gridMore').textContent.trim(), btn: !!document.querySelector('#moreBtn')})")
        assert got["tiles"] == TOTAL and "That's all of them, 130 movies" in got["more"] and not got["btn"], got
