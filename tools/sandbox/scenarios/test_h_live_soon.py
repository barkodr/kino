"""(h) Live TV's Soon tag in the side menu is readable on the item you are on (a white pill): it was half black orange text."""
import pytest

from tv.harness import open_screen


def rgb(c):
    import re
    return [int(x) for x in re.findall(r"\d+", c)[:3]]


@pytest.mark.parametrize("screen", ["tv", "laptop"])
def test_soon_is_readable_on_the_item_you_are_on(sandbox, br, screen):
    with open_screen(sandbox.url, screen, br=br, name=f"h-live-soon-{screen}") as s:
        s.goto("#/live")
        s.page.wait_for_timeout(1500)
        got = s.js("""() => { const t = document.querySelector('.side-item[aria-current="page"] .side-badge.soon .txt'); if (!t) return null;
          const c = getComputedStyle(t); return {color: c.color, bg: c.backgroundColor, shown: c.display} }""")
        if not got:
            # The sandbox profile is not shown Soon (Live TV is open to admins), so the same markup is put in the side menu and the real stylesheet is measured
            s.js("""() => { const side = document.querySelector('.side'); const a = document.createElement('a'); a.className = 'side-item'; a.setAttribute('aria-current', 'page');
              a.innerHTML = '<span class="side-badge soon"><span class="txt">Soon</span></span>'; (side || document.body).appendChild(a); }""")
            got = s.js("""() => { const t = document.querySelector('.side-item[aria-current="page"] .side-badge.soon .txt'); const c = getComputedStyle(t); return {color: c.color, bg: c.backgroundColor, shown: c.display} }""")
        assert got["shown"] != "none" or screen == "tv", got
        # black text on an orange tag, not orange or grey text on a white pill
        assert sum(rgb(got["color"])) < 60 and rgb(got["bg"])[0] > 200, got
