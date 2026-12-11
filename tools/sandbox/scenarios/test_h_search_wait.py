"""(h) Search shows one generic "Searching" loader until every answer is in (the library, the addons, the videos, the ideas) and then draws the results once.
Reece: "it says loading from addons etc, remove that, just have a general waiting ... and don't display anything until all results are ready"."""
import time

import pytest

from tv.harness import open_screen


@pytest.mark.parametrize("screen", ["iphone", "laptop", "tv"])
def test_search_waits_for_everything_then_draws_once(sandbox, br, screen):
    # The addons answer 3 seconds late. Done inside the page (a route handler that sleeps would block the whole browser driver)
    SLOW = """() => { const f = window.fetch; window.fetch = (u, o) => (String(u).includes('/api/search/addons') ? new Promise((ok) => setTimeout(ok, 3000)).then(() => f(u, o)) : f(u, o)); }"""

    with open_screen(sandbox.url, screen, br=br, name=f"h-search-wait-{screen}") as s:
        s.goto("#/home")
        s.js(SLOW)
        s.goto("#/search?q=night")
        s.page.wait_for_selector("#sres .s-wait", timeout=10000)
        # While the addons are still answering: the loader, no result rows and no "looking in your addons" line
        time.sleep(1.2)
        got = s.js("() => ({wait: !!document.querySelector('#sres .s-wait'), tiles: document.querySelectorAll('#sres .tile').length, text: document.querySelector('#sres').textContent})")
        assert got["wait"] and got["tiles"] == 0, got
        assert "Looking in your addons" not in got["text"] and "Still looking" not in got["text"]
        # Then everything at once
        s.page.wait_for_selector("#sres .tile, #sres .empty", timeout=30000)
        s.wait_idle()
        after = s.js("() => ({wait: !!document.querySelector('#sres .s-wait'), text: document.querySelector('#sres').textContent})")
        assert not after["wait"] and "Looking in your addons" not in after["text"]
