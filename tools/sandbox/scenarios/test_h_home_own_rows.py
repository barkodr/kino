"""(h) Home's own rows: New Episodes in My List and Continue Watching.

Reported: "Removing an item from Continue Watching has to reload the whole Home page. Before, there was no New Episodes card for Ted Lasso in my
list, but then after I removed another Continue Watching movie it reloaded and then that showed up."

What is checked, on tv (960x540), tv1080, iphone, ipad and laptop:
- New Episodes has its cards on the first load (no reload needed)
- removing a Continue Watching card (Hold OK and Remove on a TV, the x on touch and mouse): no /api/home request, the other rows are the same
  elements as before, the scroll does not move, the card is gone and stays gone after the background update of the two rows, New Episodes
  is unchanged, focus is on the next card in the row (TV) or stays on the page
- the last card of a row: the row goes and the remote is on a card of the next row
- the server says no: the card comes back where it was
- the rules (docs/new-episodes.md): of three shows with a new episode (caught up, not caught up, never started) only the caught up one has
  a card and an alert
"""
import sqlite3
import time

import pytest

from launcher import Sandbox
from tv.harness import open_screen

SNAP = r"""() => {
  const own = (k) => Array.from(document.querySelectorAll(`section[data-own="${k}"] [data-k]`)).map((c) => c.dataset.k);
  const other = Array.from(document.querySelectorAll('main.page section.shelf:not([data-own])'));
  other.forEach((s, i) => { if (s.__mark == null) s.__mark = i; });
  const a = document.activeElement;
  return {fresh: own('fresh'), cont: own('continue'), y: Math.round(scrollY), marks: other.map((s) => s.__mark == null ? null : s.__mark),
          others: other.length, focus: a && a.dataset ? a.dataset.k || null : null, focus_shelf: a && a.closest && a.closest('section') ? a.closest('section').getAttribute('aria-label') : null};
}"""

# A Continue Watching card to remove on each screen, all different so one sandbox does for all of them
PICK = {"tv": "Paper Harbor", "tv1080": "Northern Static", "iphone": "Coastline", "ipad": "The Long Watch", "laptop": "Static Bloom"}


@pytest.fixture(scope="module")
def own_sandbox(video_cache):
    with Sandbox(cache=video_cache) as sb:
        yield sb


def count_home(s):
    n = {"home": 0, "mine": 0}

    def on(r):
        if "/api/home/mine" in r.url:
            n["mine"] += 1
        elif "/api/home" in r.url:
            n["home"] += 1
    s.page.on("request", on)
    return n


def card_key(s, name):
    return s.js("""(n) => { const c = Array.from(document.querySelectorAll('section[data-own="continue"] [data-k]'))
        .find((x) => (x.getAttribute('aria-label') || x.textContent).includes(n) && x.querySelector('[data-hide]') || (x.dataset.cw && (x.getAttribute('aria-label') || '').startsWith(n)));
        return c ? c.dataset.k : null; }""", name)


@pytest.mark.parametrize("screen", ["tv", "tv1080", "iphone", "ipad", "laptop"])
def test_remove_in_place(own_sandbox, br, record, screen):
    name = PICK[screen]
    with open_screen(own_sandbox.url, screen, br=br, name=f"h-remove-{screen}", weak=True) as s:
        s.home()
        time.sleep(1.0)
        if s.js("() => !!document.querySelector('.sheet-wrap')"):
            s.remote.press("Back")
        n = count_home(s)
        before = s.js(SNAP)
        record["before"] = before
        assert len(before["fresh"]) == 3, f"New Episodes on the first load: {before['fresh']}"
        k = card_key(s, name)
        assert k, f"no Continue Watching card for {name}: {before['cont']}"
        i = before["cont"].index(k)
        # Bring the row on screen like a person would, then note where everything is
        s.js("(k) => { const c = document.querySelector(`[data-k=\"${k}\"]`); c.scrollIntoView({block: 'center', inline: 'center'}); }", k)
        time.sleep(0.6)
        before = s.js(SNAP)
        s.screenshot("before")
        if screen.startswith("tv"):
            s.js("(k) => document.querySelector(`[data-k=\"${k}\"]`).focus({preventScroll: true})", k)
            time.sleep(0.3)
            before = s.js(SNAP)
            s.remote.hold("Enter", 900)
            assert s.js("() => !!document.querySelector('#cwYes')"), "the Hold OK sheet did not open"
            s.remote.press("Right")
            s.remote.press("Enter")
        else:
            btn = s.page.locator(f'[data-k="{k}"] [data-hide]')
            if screen in ("iphone", "ipad"):
                btn.tap()
            else:
                s.page.locator(f'[data-k="{k}"]').hover()
                btn.click()
        time.sleep(0.6)
        s.screenshot("after")
        after = s.js(SNAP)
        record["after"] = after
        assert k not in after["cont"], "the card is still there"
        assert [x for x in before["cont"] if x != k] == after["cont"], "other Continue Watching cards changed"
        assert after["fresh"] == before["fresh"], "New Episodes changed"
        assert n["home"] == 0, "Home was loaded again"
        assert after["marks"] == before["marks"] and None not in after["marks"], "other rows were drawn again"
        assert abs(after["y"] - before["y"]) <= 2, f"the page scrolled {before['y']} -> {after['y']}"
        if screen.startswith("tv"):
            want = before["cont"][i + 1] if i + 1 < len(before["cont"]) else before["cont"][i - 1]
            assert after["focus"] == want, f"focus went to {after['focus']}, wanted the next card {want}"
        # The two rows are fetched again by themselves a moment later: still gone, still no Home reload
        # (asked 1.5 s after the remove, the browser's timer can run a few seconds late on a busy page)
        end = time.time() + 10
        while time.time() < end and not n["mine"]:
            time.sleep(0.25)
        time.sleep(1.0)
        later = s.js(SNAP)
        record["later"] = later
        assert n["mine"] >= 1 and n["home"] == 0
        assert k not in later["cont"] and later["fresh"] == before["fresh"] and later["marks"] == before["marks"]
        if screen.startswith("tv"):
            assert later["focus"] == after["focus"]


def test_last_card_takes_the_row_and_focus_moves_down(fresh_sandbox, br, record):
    """Every card but one hidden on the server first, then the last one removed with the remote: the row goes, the remote is on the row below"""
    c = fresh_sandbox.client()
    cont = next(s for s in c.get("/api/home").json()["shelves"] if s["id"] == "continue")["items"]
    for t in cont[1:]:
        if not t.get("recent"):
            c.post("/api/continue/hide", json={"file_id": t["file_id"]})
    with open_screen(fresh_sandbox.url, "tv", br=br, name="h-last-card", weak=True) as s:
        s.home()
        time.sleep(1.0)
        if s.js("() => !!document.querySelector('.sheet-wrap')"):
            s.remote.press("Back")
        n = count_home(s)
        before = s.js(SNAP)
        assert len(before["cont"]) == 1, before["cont"]
        s.js("(k) => document.querySelector(`[data-k=\"${k}\"]`).focus()", before["cont"][0])
        time.sleep(0.4)
        s.remote.hold("Enter", 900)
        s.remote.press("Right")
        s.remote.press("Enter")
        time.sleep(1.2)
        after = s.js(SNAP)
        record.update(before=before, after=after)
        s.screenshot("after")
        assert after["cont"] == [] and not s.js("() => !!document.querySelector('section[data-own=\"continue\"]')")
        assert n["home"] == 0
        assert after["focus_shelf"] and after["focus_shelf"] != before["focus_shelf"], "focus was lost"
        vis = s.visibility()
        record["vis"] = vis
        assert s.focused().get("vis", {}).get("fraction", 1) > 0.9


def test_server_says_no_puts_it_back(own_sandbox, br, record):
    with open_screen(own_sandbox.url, "laptop", br=br, name="h-remove-fails") as s:
        s.home()
        time.sleep(1.0)
        if s.js("() => !!document.querySelector('.sheet-wrap')"):
            s.remote.press("Back")
        s.page.route("**/api/continue/hide", lambda r: r.fulfill(status=500, content_type="application/json", body='{"detail": "nope"}'))
        before = s.js(SNAP)
        k = before["cont"][0]
        s.page.locator(f'[data-k="{k}"]').hover()
        s.page.locator(f'[data-k="{k}"] [data-hide]').click()
        time.sleep(1.0)
        after = s.js(SNAP)
        record.update(before=before, after=after, toast=s.js("() => document.getElementById('toast').textContent"))
        assert after["cont"] == before["cont"]
        assert "try again" in record["toast"].lower()
        assert s.js("(k) => !document.querySelector(`[data-k=\"${k}\"]`).classList.contains('tile-out')", k)


def test_new_episode_rules_three_shows(fresh_sandbox, br, record):
    """Little Foxes caught up (season 1 watched, season 2 new), Ridge Patrol not caught up (S1E4 never watched), Mercy Bay never started
    (all its history gone). Only Little Foxes has a card and an alert, on the first load"""
    db = sqlite3.connect(str(fresh_sandbox.data / "kino.db"), timeout=10)
    try:
        db.execute("DELETE FROM watch WHERE file_id IN (SELECT id FROM streams WHERE video_id = 'tt9900109:1:4')")
        db.execute("DELETE FROM watch WHERE file_id IN (SELECT id FROM streams WHERE video_id LIKE 'tt9900110:%')")
        db.execute("DELETE FROM alerts")
        db.commit()
    finally:
        db.close()
    c = fresh_sandbox.client()
    alerts = c.get("/api/alerts").json()
    record["alerts"] = alerts
    assert [(a["name"], a["kind"]) for a in alerts["items"]] == [("Little Foxes", "season")]
    with open_screen(fresh_sandbox.url, "tv", br=br, name="h-three-shows", weak=True) as s:
        s.home()
        time.sleep(1.0)
        snap = s.js(SNAP)
        names = s.js("() => Array.from(document.querySelectorAll('section[data-own=\"fresh\"] [data-k]')).map((c) => c.getAttribute('aria-label'))")
        record.update(snap=snap, names=names)
        s.screenshot("home")
        assert len(names) == 1 and names[0].startswith("Little Foxes") and "New season" in names[0]
