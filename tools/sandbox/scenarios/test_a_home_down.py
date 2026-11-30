"""(a) Home on TV: from the Continue Watching card, ONE press of Down has to land on the next row, and that card and its row heading have
to be fully on screen. Reported on the TV: it takes two presses and the row stays cut off.

Variants: 960x540 (what the Google TV WebView reports, dpr 2), with card trailers (fake YouTube, the card grows after ~5 s) and as a
weak stick (4 cores, 2 GB: app.js turns card trailers off), and 1920x1080 with trailers"""
import time

import pytest

from helpers import known_bug, to_cw_card
from tv.harness import open_screen


@known_bug("Down from the Continue Watching card needs two presses and the next row stays cut off (reported on Google TV)")
@pytest.mark.parametrize("screen,weak", [("tv", True), ("tv", False), ("tv1080", False)], ids=["tv-weak", "tv-trailers", "tv1080-trailers"])
def test_down_from_continue_watching(sandbox, br, record, screen, weak):
    with open_screen(sandbox.url, screen, br=br, name=f"a-down-{screen}-{'weak' if weak else 'trailers'}", weak=weak) as s:
        to_cw_card(s, 0)
        time.sleep(7)  # long enough for a card trailer to grow, like someone resting on the card
        s.settle()
        start = s.focused()
        record["start"] = {"text": start["text"], "grown": "tile-open" in start["cls"], "rect": start["rect"]}
        record["screenshot_on_card"] = s.screenshot("on-cw-card")
        shelves = s.js("() => Array.from(document.querySelectorAll('.shelf')).map(x => x.getAttribute('aria-label'))")
        want = shelves[shelves.index(start["shelf"]) + 1]
        steps = s.walk(["Down"], name="down-once", shots=True)
        f = steps[-1]["focus"]
        head = s.js("(n) => { const sh = Array.from(document.querySelectorAll('.shelf')).find(x => x.getAttribute('aria-label') === n);"
                    " return sh ? window.__ks.vis(sh.querySelector('h2')) : null }", want)
        record.update(next_row=want, after_one_down={"shelf": f["shelf"], "text": f["text"], "vis": f["vis"], "heading_vis": head},
                      walk=[s.summarize(x) for x in steps], screenshot_after=str(s.dir / "down-once-01-Down.png"))
        assert f["shelf"] == want, f"one Down went to {f['shelf']!r}, expected {want!r}"
        assert f["vis"]["fully_visible"], f"focused card not fully visible: {f['vis']}"
        assert head and head["fraction"] >= 0.99, f"row heading cut off: {head}"
