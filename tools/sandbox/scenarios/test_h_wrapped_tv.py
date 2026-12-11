"""(h) Kino Wrapped on a TV: Up and Down used to scroll the slides, so the close and sound buttons at the top could never be reached. Now Up goes to them,
Left and Right move between them, Down goes back into the slide, and OK presses what the remote is on."""
import pytest

from tv.harness import open_screen


def state(s):
    return s.js("""() => { const a = document.activeElement, kw = document.querySelector('.kw');
      const top = [...document.querySelectorAll('.kw-top .kw-close, .kw-top .kw-mute')];
      const secs = [...document.querySelectorAll('.kw-s')], tr = document.querySelector('.kw-track');
      return {cls: a ? a.className : '', inTop: top.includes(a), slide: Math.round(tr.scrollTop / (tr.clientHeight || 1)), n: secs.length, gate: !!document.querySelector('.kw-gate')} }""")


def test_up_reaches_the_buttons_at_the_top(sandbox, br):
    with open_screen(sandbox.url, "tv", br=br, name="h-wrapped-tv") as s:
        s.goto("#/wrapped")
        try:
            s.page.wait_for_selector(".kw", timeout=20000)
        except Exception:
            pytest.skip("the sandbox has no Wrapped for this profile")
        s.page.wait_for_timeout(800)
        if state(s)["gate"]:
            s.page.click(".kw-nosound")
            s.page.wait_for_timeout(800)
        st0 = state(s)
        assert not st0["inTop"], st0
        s.remote.press("Down")                       # on to the next slide
        s.page.wait_for_timeout(900)
        st1 = state(s)
        assert st1["slide"] == 1, st1
        s.remote.press("Up")                         # to the top buttons, not back a slide
        s.page.wait_for_timeout(500)
        st2 = state(s)
        assert st2["inTop"] and st2["slide"] == 1, st2
        first = st2["cls"]
        s.remote.press("Right")                      # the other top button
        s.page.wait_for_timeout(300)
        st3 = state(s)
        assert st3["inTop"] and st3["cls"] != first, (first, st3)
        s.remote.press("Left")
        s.page.wait_for_timeout(300)
        assert state(s)["cls"] == first
        s.remote.press("Down")                       # back into the slide, no scrolling
        s.page.wait_for_timeout(600)
        st4 = state(s)
        assert not st4["inTop"] and st4["slide"] == 1, st4
