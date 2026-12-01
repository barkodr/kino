"""(h) The search field (searchField() in app.js). Reported: the white Search button inside the search box looked bad and did not fit.

- every search field at every screen size (TV 960x540 and 1920x1080, iPhone, iPad, laptop, desktop), dark and light: the measurements in
  search_fields.js (button height is the inner height minus the 4px inset, centred, inside the field, no overlap with the text or the other
  buttons, round, icon 3:1 and placeholder 4.5:1, 44px targets on touch and TV, a focus ring nothing cuts off and that moves nothing,
  no sideways scroll). Its own sandbox, because it adds Live TV channels
- laptop: type, Enter searches, the clear button empties the box and hides itself, the Search button searches. The Movies filter too
- TV remote: the field and then the Search button are the stops, OK on the field opens the keyboard (readOnly off), OK on the button
  searches. No clear button on a TV
- known bug (main has it too): after OK on Search the remote should land on the first result, focus is lost instead
"""
import pytest

import search_fields as sf
from helpers import known_bug
from tv.harness import open_screen


def test_every_search_field_measures_right(fresh_sandbox, br, record, art):
    sf.add_channels(fresh_sandbox)
    report = sf.sweep(fresh_sandbox.url, sf.SCREENS, sf.THEMES, art / "h-search-fields", br=br)
    record["fields"] = len(report)
    skipped = [f"{r['screen']} {r['theme']} {r['field']}: {r['skipped']}" for r in report if r.get("skipped")]
    bad = [f"{r['screen']} {r['theme']} {r['field']}: {v}" for r in report for v in r.get("violations", [])]
    record["skipped"], record["violations"] = skipped, bad
    assert not skipped, "fields that could not be opened:\n" + "\n".join(skipped)
    assert not bad, f"{len(bad)} violation(s):\n" + "\n".join(bad[:60])


def results_text(s):
    return s.js("() => (document.getElementById('sres') || {}).innerText || ''")


def test_search_field_with_a_mouse_and_keyboard(sandbox, br, record):
    with open_screen(sandbox.url, "laptop", br=br, name="h-search-laptop") as s:
        s.goto("#/search")
        s.page.wait_for_selector("#sq", state="visible")
        x, go = s.page.locator("#sForm .sf-x"), s.page.locator("#sForm .sf-go")
        assert x.is_hidden(), "the clear button shows with an empty box"
        assert s.page.get_attribute("#sq", "type") == "search" and s.page.get_attribute("#sq", "enterkeyhint") == "search"
        assert go.get_attribute("type") == "submit" and go.get_attribute("aria-label") == "Search"
        # type and press Enter
        s.page.click("#sq")
        s.page.keyboard.type("harbor", delay=30)
        assert x.is_visible(), "no clear button with text in the box"
        s.page.keyboard.press("Enter")
        s.page.wait_for_function("() => /Paper Harbor/.test((document.getElementById('sres') || {}).innerText || '')", timeout=15000)
        record["enter"] = "results"
        # clear with x: empty, x gone, the box has the focus again
        x.click()
        assert s.page.input_value("#sq") == ""
        assert x.is_hidden(), "the clear button stays after clearing"
        assert s.js("() => document.activeElement && document.activeElement.id") == "sq"
        # type and click the button
        s.page.keyboard.type("glass", delay=30)
        go.click()
        s.page.wait_for_function("() => /Glass Orchard/.test((document.getElementById('sres') || {}).innerText || '')", timeout=15000)
        record["button"] = "results"
        # the Movies filter: the button filters too
        s.goto("#/movies")
        s.page.wait_for_selector("#q", state="visible")
        s.page.fill("#q", "paper")
        s.page.click("#qForm .sf-go")
        # every card left matches the filter (the sandbox has more than one "Paper Harbor" film)
        s.page.wait_for_function("() => { const t = [...document.querySelectorAll('#grid a.tile .cap')].map((c) => c.textContent);"
                                 " return t.includes('Paper Harbor') && t.every((x) => /paper/i.test(x)) }", timeout=15000)
        record["movies_button"] = s.js("() => document.getElementById('count').textContent")


def test_search_field_with_the_tv_remote(sandbox, br, record):
    with open_screen(sandbox.url, "tv", br=br, name="h-search-tv", weak=True) as s:
        s.goto("#/search")
        s.page.wait_for_selector("#sq", state="visible")
        assert s.page.locator("#sForm .sf-x").count() == 0, "a clear button on a TV (the keyboard deletes, and it would be a third stop)"
        s.page.focus("#sq")
        assert s.js("() => document.getElementById('sq').readOnly"), "the field is not read only until OK (the keyboard would pop up on focus)"
        s.remote.press("OK")
        assert not s.js("() => document.getElementById('sq').readOnly"), "OK on the field did not open the keyboard"
        s.page.keyboard.type("harbor", delay=30)
        # Right walks to the end of the text, then out of the field: the mic (only where voice works), then the Search button
        stops = []
        for _ in range(4):
            s.remote.press("Right")
            f = s.js("() => { const a = document.activeElement; return a.id || a.className }")
            stops.append(f)
            if "sf-go" in f or f == "sGo":
                break
        record["stops"] = stops
        assert stops[-1] == "sGo", f"Right from the field never reached the Search button: {stops}"
        ring = s.js("() => getComputedStyle(document.activeElement).boxShadow")
        record["button_ring"] = ring
        assert "3px" in ring, f"the Search button has no 3px TV ring when focused: {ring}"
        s.screenshot("button-focused")
        s.remote.press("OK")
        s.page.wait_for_function("() => /Paper Harbor/.test((document.getElementById('sres') || {}).innerText || '')", timeout=15000)
        s.screenshot("results")
        # and back: Up from the results reaches the field again, Left from the button goes back towards the field
        s.page.focus("#sGo")
        for _ in range(2):
            s.remote.press("Left")
            if s.js("() => document.activeElement.id") == "sq":
                break
        assert s.js("() => document.activeElement.id") == "sq", "Left from the Search button does not get back to the field"


@known_bug("After OK on the Search button the remote should land on the first result. It ends up somewhere else (cause not looked into). "
           "The same on main before the search field change")
def test_tv_search_lands_on_first_result(sandbox, br, record):
    with open_screen(sandbox.url, "tv", br=br, name="h-search-tv-land", weak=True) as s:
        s.goto("#/search")
        s.page.wait_for_selector("#sq", state="visible")
        s.page.focus("#sq")
        s.remote.press("OK")
        s.page.keyboard.type("harbor", delay=30)
        s.page.focus("#sGo")
        s.remote.press("OK")
        try:
            s.page.wait_for_function("() => document.activeElement && document.activeElement.closest('#sres .tile, #sres a')", timeout=10000)
        except Exception as e:  # noqa: BLE001
            record["focus"] = s.js("() => { const a = document.activeElement; return a ? a.tagName + ' ' + (a.id || a.className) : null }")
            raise AssertionError(f"focus after OK on Search: {record['focus']}") from e
