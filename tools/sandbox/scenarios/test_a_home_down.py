"""(a) Home on TV: from a card in a big row, ONE press of Down has to land on the next row, and that card and the row heading have to be
fully on screen. Reported on the TV (corrected by Reece): on the New Episodes in My List row it takes two presses of Down and the row below
stays cut off. Continue Watching is checked the same way, its cards are big too.

Variants: 960x540 (what the Google TV WebView reports, dpr 2), with card trailers (fake YouTube, a card grows after about 5 s) and as a
weak stick (4 cores, 2 GB: app.js turns card trailers off), and 1920x1080 with trailers"""
import time

import pytest

from helpers import known_bug, to_row_card
from tv.harness import open_screen

ROWS = {"new-episodes": "New Episodes in My List", "continue": "Continue Watching"}


@known_bug("Down from a big Home row (New Episodes, Continue Watching) needs two presses and the next row stays cut off (reported on Google TV)")
@pytest.mark.parametrize("row", list(ROWS))
@pytest.mark.parametrize("screen,weak", [("tv", True), ("tv", False), ("tv1080", False)], ids=["tv-weak", "tv-trailers", "tv1080-trailers"])
def test_down_from_big_row(sandbox, br, record, row, screen, weak):
    with open_screen(sandbox.url, screen, br=br, name=f"a-down-{row}-{screen}-{'weak' if weak else 'trailers'}", weak=weak) as s:
        s.home()
        to_row_card(s, ROWS[row])
        time.sleep(7)  # long enough for a card trailer to grow, like someone resting on the card
        s.settle()
        start = s.focused()
        record["start"] = {"text": start["text"], "shelf": start["shelf"], "grown": "tile-open" in start["cls"], "rect": start["rect"], "vis": start["vis"]}
        record["screenshot_on_card"] = s.screenshot("on-card")
        shelves = s.js("() => Array.from(document.querySelectorAll('.shelf')).map(x => x.getAttribute('aria-label'))")
        want = shelves[shelves.index(start["shelf"]) + 1]
        steps = s.walk(["Down"], name="down", shots=True)
        f1 = steps[1]["focus"]
        head = s.js("(n) => { const sh = Array.from(document.querySelectorAll('.shelf')).find(x => x.getAttribute('aria-label') === n);"
                    " return sh ? window.__ks.vis(sh.querySelector('h2')) : null }", want)
        more = s.walk(["Down"], name="down-again", shots=True)
        record.update(next_row=want, after_one_down={"shelf": f1["shelf"], "text": f1["text"], "vis": f1["vis"], "heading_vis": head},
                      after_second_down={"shelf": more[1]["focus"]["shelf"], "text": more[1]["focus"]["text"]},
                      walk=[s.summarize(x) for x in steps + more[1:]], screenshot_after_one=str(s.dir / "down-01-Down.png"))
        assert f1["shelf"] == want, f"one Down went to {f1['shelf']!r}, expected {want!r}"
        assert f1["vis"]["fully_visible"], f"focused card not fully visible after one Down: {f1['vis']}"
        assert head and head["fraction"] >= 0.99, f"heading of {want!r} cut off after one Down: {head}"
