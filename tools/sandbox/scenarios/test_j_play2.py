"""(j) The web player on the server's one play call (POST /api/play2, docs/player-rebuild.md), on a phone, a laptop and a TV.

What is checked, each on its own sandbox (Kino remembers sources and links for minutes):
- Back at every step (Finding, Getting the file ready, Starting) puts everything away once: the loader goes, the player goes, no second loader
  came up, the server was told once (exactly one DELETE /api/play2 while the server was still working on it) and no job is left working
- the next episode (the end of one) keeps the player open: the same player element, the loader again (the same one), then the next episode plays
- a reload in the middle of a start leaves a page that works (Home, no loader, no JS error) and the same card plays afterwards
- a source that breaks in the middle of playing moves on to another one instead of leaving the player
- Report Error in the error box saves a report the admin can read (Server page, Error Reports) and says so
- the Sources list keeps German and French apart (after the English ones, under their own heading), English Sources Only hides other languages and
  says how many, and turning it off shows them
- Movies and TV Shows with a filter keep loading more on a TV, also when each page is short (a filter few titles pass)
- Select with the controls gone is Play and Pause on a TV
"""
import re
import time

import pytest

from helpers import known_bug  # noqa: F401  (a scenario that shows a real bug is marked with it)
from start_matrix import focus_card
from tv.harness import PlaybackStalled, open_screen

SCREENS = ["iphone", "laptop", "tv"]
BUDGET = 130


# ---------------------------------------------------------------- shared steps

def press_card(s, name):
    """A Continue Watching card, pressed the way the device does it (OK on a TV, a tap elsewhere)"""
    focus_card(s, name)
    if s.name.endswith("-tv"):
        s.remote.press("Enter", settle=False)
    else:
        s.js("() => document.activeElement.click()")


def close_player(s):
    """Back on a TV, the close button elsewhere"""
    if s.name.endswith("-tv"):
        s.remote.press("Back")
    else:
        s.js("() => { const b = document.getElementById('plClose'); if (b && !b.hidden) b.click(); else document.getElementById('pClose').click(); }")


def calls(s, method, prefix, since=0.0):
    return [c for c in s.net if c["method"] == method and c["path"].startswith(prefix) and c["t"] >= since]


def loader_text(s):
    return s.js("() => { const l = document.getElementById('pLoad'); return l && !l.hidden ? l.innerText : '' }") or ""


def wait_loader(s, word, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        if word in loader_text(s):
            return True
        time.sleep(0.15)
    return False


def player_up(s):
    return s.js("() => !document.getElementById('player').hidden")


def play2_ids(s):
    ids = []
    for c in s.net:
        m = re.match(r"/api/play2/([0-9a-f]+)", c["path"])
        if m and m.group(1) not in ids:
            ids.append(m.group(1))
    return ids


# ---------------------------------------------------------------- Back at every step

BACK = [
    # (step the loader is on, torbox, torrentio, extra). Starting is held up by a slow download of the video itself
    ("Finding", {"mode": "instant"}, {"mode": "slow", "seconds": 12}, {}),
    ("Getting the file ready", {"mode": "slow", "seconds": 40}, {}, {}),
    ("Starting", {"mode": "instant"}, {}, {"dl": {"kbps": 40}}),
]


@pytest.mark.parametrize("screen", SCREENS)
@pytest.mark.parametrize("step,tb,tr,extra", BACK, ids=[b[0].split()[0].lower() for b in BACK])
def test_back_at_every_step_puts_everything_away_once(fresh_sandbox, br, record, screen, step, tb, tr, extra):
    sb = fresh_sandbox
    sb.control(torbox=tb, **({"torrentio": tr} if tr else {}), **extra)
    with open_screen(sb.url, screen, br=br, name=f"j-back-{step.split()[0].lower()}-{screen}", weak=True) as s:
        t0 = s.now()
        press_card(s, "Night Shift")
        assert wait_loader(s, step), f"the loading screen never got to {step}: {loader_text(s)!r}"
        time.sleep(1.2)
        close_player(s)
        time.sleep(3.0)
        ev = [x for x in s.loaders() if x["t"] >= t0]
        appearances = sum(1 for i, x in enumerate(ev) if x["name"] == "loading-screen" and x["shown"] and (i == 0 or not any(
            y["name"] == "loading-screen" and y["shown"] for y in ev[max(0, i - 1):i])))
        deletes, posts = calls(s, "DELETE", "/api/play2/", t0), calls(s, "POST", "/api/play2", t0)
        left = []
        for pid in play2_ids(s):
            v = sb.client().get(f"/api/play2/{pid}").json()
            left.append(v["state"])
        record.update(step=step, deletes=len(deletes), posts=len(posts), appearances=appearances, jobs=left, timeline=s.loader_timeline(t0)[-12:],
                      loader_after=loader_text(s), player_after=player_up(s), focus=s.focused().get("text"))
        assert not loader_text(s), f"the loading screen is still up after Back: {loader_text(s)!r}"
        assert not player_up(s), "the player is still up after Back"
        assert len(posts) == 1, f"the play was asked for {len(posts)} times"
        assert appearances <= 1, f"the loading screen came up {appearances} times (a second loader)"
        assert "working" not in left, f"a play is still working on the server after Back: {left}"
        if step == "Starting":
            # The server is done by then (it said ready), there is nothing left to cancel: none, or the one cancel, never two
            assert len(deletes) <= 1, f"{len(deletes)} cancels for one play"
        else:
            assert len(deletes) == 1, f"{len(deletes)} DELETE /api/play2 calls for one Back (wanted exactly one)"
        if screen == "tv":
            assert (s.focused().get("text") or "").startswith("Night Shift"), f"the remote is not back on the card: {s.focused()}"


# ---------------------------------------------------------------- the next episode

@pytest.mark.parametrize("screen", SCREENS)
def test_next_episode_keeps_the_player_open_on_the_same_loader(fresh_sandbox, br, record, screen):
    sb = fresh_sandbox
    sb.control(torbox={"mode": "instant"})
    with open_screen(sb.url, screen, br=br, name=f"j-next-{screen}", weak=True) as s:
        t0 = s.now()
        press_card(s, "Night Shift")
        s.wait_for_playback(2, timeout=BUDGET, name="first episode")
        first_posts = len(calls(s, "POST", "/api/play2", t0))
        mark = s.now()
        # To the last seconds: the up next card counts down and the next episode starts by itself
        s.js("() => { const v = document.getElementById('video'); v.currentTime = Math.max(0, v.duration - 14); }")
        end = time.time() + 70
        while time.time() < end and len(calls(s, "POST", "/api/play2", t0)) <= first_posts:
            time.sleep(0.4)
        asked = len(calls(s, "POST", "/api/play2", t0))
        assert asked == first_posts + 1, f"the next episode was not asked for from the server ({asked} plays)"
        # While it is got ready the player stays and shows the loader (the same one)
        ev = [x for x in s.loaders() if x["t"] >= mark]
        player_hidden = [x for x in ev if x["name"] == "player" and not x["shown"]]
        assert not player_hidden, f"the player closed between the episodes: {player_hidden}"
        got = s.wait_for_playback(2, timeout=BUDGET, name="next episode")
        later = [x for x in s.loaders() if x["t"] >= mark]
        names = sorted({x["name"] for x in later if x["shown"] and x["name"] in ("loading-screen", "player-message", "player-spinner")})
        record.update(played=got, plays=asked, timeline=s.loader_timeline(mark)[-14:], names=names)
        assert "player-message" not in names, f"an error came up on the way to the next episode: {names}"
        assert player_up(s)


# ---------------------------------------------------------------- reload in the middle of a start

@pytest.mark.parametrize("screen", SCREENS)
def test_reload_in_the_middle_of_a_start_leaves_a_page_that_works(fresh_sandbox, br, record, screen):
    sb = fresh_sandbox
    sb.control(torbox={"mode": "slow", "seconds": 18})
    with open_screen(sb.url, screen, br=br, name=f"j-reload-{screen}", weak=True) as s:
        press_card(s, "Night Shift")
        assert wait_loader(s, "Getting the file ready", 40)
        time.sleep(1.0)
        s.page.reload()
        s.wait_idle(timeout=25)
        time.sleep(2.0)
        errs = [c for c in s.console if c["type"] == "pageerror"]
        record.update(loader_after=loader_text(s), player_after=player_up(s), errors=[e["text"] for e in errs][:5], hash=s.page.url)
        assert not errs, f"JS errors after the reload: {errs}"
        assert not loader_text(s) and not player_up(s), "a loading screen or player is up on the reloaded page with nothing driving it"
        # The same card works afterwards (the slow source finished meanwhile)
        sb.control(torbox={"mode": "instant"})
        press_card(s, "Night Shift")
        s.wait_for_playback(2, timeout=BUDGET, name="after the reload")


# ---------------------------------------------------------------- a source breaks in the middle of playing

@pytest.mark.parametrize("screen", ["laptop", "tv"])
def test_a_source_that_breaks_while_playing_moves_on(fresh_sandbox, br, record, screen):
    sb = fresh_sandbox
    sb.control(torbox={"mode": "instant"})
    with open_screen(sb.url, screen, br=br, name=f"j-break-{screen}", weak=True) as s:
        press_card(s, "Night Shift")
        s.wait_for_playback(3, timeout=BUDGET, name="before the break")
        src = s.video_state()["src"]
        sid = re.search(r"/api/(?:rstream|stream)/([^/?]+)", src or "")
        assert sid, f"the picture does not come from an addon source: {src!r}"
        sid = sid.group(1)
        t0 = s.now()
        # From now on that source's address answers nothing (the line dropped), then the picture is asked to go somewhere it has not loaded
        s.page.route(re.compile(rf".*/api/(rstream|stream)/{re.escape(sid)}.*"), lambda r: r.abort("connectionreset"))
        s.js("() => { const v = document.getElementById('video'); v.currentTime = Math.min(v.duration - 60, v.currentTime + 600); }")
        end = time.time() + 60
        other, bad = None, False
        while time.time() < end:
            for c in s.net:
                if c["t"] < t0:
                    continue
                if c["path"].startswith(f"/api/streams/{sid}/bad"):
                    bad = True
                m = re.match(r"/api/(?:rstream|stream)/([^/?]+)", c["path"])
                if m and m.group(1) != sid:
                    other = m.group(1)
            if other and bad:
                break
            time.sleep(0.4)
        msg = s.js("() => { const m = document.getElementById('pMsg'); return m && !m.hidden ? m.innerText : '' }")
        record.update(sid=sid, other=other, marked_bad=bad, message=msg, timeline=s.loader_timeline(t0)[-10:])
        assert bad, f"the broken source was not marked bad (message: {msg!r})"
        assert other, f"no other source was tried (message: {msg!r})"
        s.wait_for_playback(2, timeout=BUDGET, name="on the other source")


# ---------------------------------------------------------------- Report Error

@pytest.mark.parametrize("screen", SCREENS)
def test_report_error_saves_a_report_the_admin_can_read(fresh_sandbox, br, record, screen):
    sb = fresh_sandbox
    sb.control(torbox={"mode": "never_ready"})
    with open_screen(sb.url, screen, br=br, name=f"j-report-{screen}", weak=True) as s:
        press_card(s, "Night Shift")
        end = time.time() + BUDGET + 20
        while time.time() < end and not s.js("() => !!document.getElementById('errReport')"):
            time.sleep(0.5)
        assert s.js("() => !!document.getElementById('errReport')"), f"no error box with Report Error: {s.loader_timeline()[-6:]}"
        box = s.js("() => document.getElementById('pMsg').innerText")
        assert "Try Again" in box and "Back" in box and "Report Error" in box, box
        s.js("() => document.getElementById('errReport').click()")
        time.sleep(2.0)
        label = s.js("() => document.getElementById('errReport').textContent")
        items = sb.client(admin=True).get("/api/admin/error-reports").json()["items"]
        record.update(box=box, label=label, reports=[{k: x.get(k) for k in ("stage", "message", "platform", "app", "title", "media")} for x in items][:3])
        assert label == "Reported, thanks", label
        assert len(items) == 1, f"{len(items)} reports"
        r = items[0]
        assert "didn't start" in r["stage"] and r["message"] and r["platform"], r
        assert r["detail"]["client"], "the report has none of the page's recent steps"
        assert not re.search(r"https?://|token=|sig=", " ".join(r["detail"]["client"] + r["detail"]["server"]) + r["message"]), "an address or key got into the report"


# ---------------------------------------------------------------- languages

LANGS = ["GERMAN", "TRUEFRENCH", "RUS"]


def sources_api(sb):
    c = sb.client()
    return c.get("/api/streams/movie/tt9900001", timeout=90).json()


def test_sources_are_split_by_language_in_the_api(fresh_sandbox):
    sb = fresh_sandbox
    sb.control(torrentio={"langs": LANGS})
    r = sources_api(sb)
    got = [(s["label"], s.get("lang"), s.get("alt")) for s in r["streams"]]
    assert r["hidden_lang"] == 1 and not any("RUS" in g[0] for g in got), got
    langs = [g[1] for g in got]
    assert {"de", "fr"} <= set(langs)
    first_alt = next(i for i, g in enumerate(got) if g[2])
    assert all(g[2] for g in got[first_alt:]) and not any(g[2] for g in got[:first_alt]), f"German and French are not after the English ones: {got}"
    # With English Sources Only off the Russian one is there too, and German or French first for a profile with that Audio Language
    c = sb.client()
    c.put("/api/profile", json={"prefs": {"english_sources": False}}).raise_for_status()
    r = c.get("/api/streams/movie/tt9900001", timeout=90).json()
    assert any("RUS" in s["label"] for s in r["streams"]) and r["hidden_lang"] == 0


@pytest.mark.parametrize("screen", SCREENS)
def test_sources_menu_lists_german_and_french_apart(fresh_sandbox, br, record, screen):
    sb = fresh_sandbox
    sb.control(torrentio={"langs": LANGS})
    with open_screen(sb.url, screen, br=br, name=f"j-langs-{screen}", weak=True) as s:
        s.goto("#/discover/movie/tt9900001")
        s.page.wait_for_selector("#pdMore", timeout=60000)
        s.js("() => document.getElementById('pdMore').click()")
        s.page.wait_for_selector(".src-list .src", timeout=10000)
        rows = s.js("""() => [...document.querySelectorAll('.src-list > *')].map((e) => ({sect: e.classList.contains('src-sect'), alt: e.classList.contains('alt'),
            text: e.innerText.replace(/\\s+/g, ' ').trim()}))""")
        head = s.js("() => document.querySelector('.src-head').innerText.replace(/\\s+/g, ' ')")
        record.update(rows=rows, head=head, screenshot=s.screenshot("sources"))
        sect = next(i for i, x in enumerate(rows) if x["sect"])
        assert "German and French" in rows[sect]["text"], rows[sect]
        assert all(not x["alt"] for x in rows[:sect] if not x["sect"]) and all(x["alt"] for x in rows[sect + 1:]), rows
        assert any("German" in x["text"] for x in rows[sect + 1:]) and any("French" in x["text"] for x in rows[sect + 1:]), rows
        assert not any("RUS" in x["text"] for x in rows), "a Russian source is in the list"
        assert "1 without English hidden" in head, head


# ---------------------------------------------------------------- paging with a filter on a TV

def browse_fake(total_for, page_for):
    """A /api/browse that pages like the server: (filter -> how many titles), (skip -> how many in this page)"""
    def fake(route):
        u = route.request.url
        if "/api/browse" not in u or "kind=movie" not in u:
            return route.continue_()
        skip = int(re.search(r"skip=(\d+)", u).group(1)) if "skip=" in u else 0
        total = total_for("genres=Comedy" in u)
        n = min(page_for(skip), total - skip)
        items = [{"id": f"tt{9000000 + i}", "kind": "movie", "name": f"Film {i}", "year": 2000 + i % 20, "releaseInfo": str(2000 + i % 20), "poster": None,
                  "background": "x", "genres": ["Comedy"], "rating": "7.0"} for i in range(skip, skip + n)]
        route.fulfill(json={"items": items, "next": skip + n if skip + n < total else None, "genres": ["Comedy", "Drama"], "decades": [2000, 2010], "seasons": [],
                            "library": 0, "has_ext": False})
    return fake


@pytest.mark.parametrize("filtered", [False, True], ids=["no-filter", "genre-filter"])
@pytest.mark.parametrize("short", [False, True], ids=["full-pages", "short-pages"])
def test_movies_page_keeps_loading_more_on_a_tv(sandbox, br, record, filtered, short):
    """Full pages of 60: Down through the grid loads more. Short pages (9 titles, what a filter few titles pass gives): the grid is not tall enough to
    scroll, so a TV remote never scrolls it, the page has to keep asking by itself until it is long enough"""
    fake = browse_fake(lambda f: 200 if f else 300, (lambda skip: 9) if short else (lambda skip: 60))
    with open_screen(sandbox.url, "tv", br=br, name=f"j-paging-{'f' if filtered else 'n'}-{'s' if short else 'p'}", weak=True) as s:
        s.page.route("**/api/browse*", fake)
        s.goto("#/movies")
        s.page.wait_for_selector("#grid .tile", timeout=30000)
        s.wait_idle()
        if filtered:
            s.page.click('.chip[data-g="Comedy"]')
            s.wait_idle()
        n0 = s.js("() => document.querySelectorAll('#grid .tile').length")
        s.js("() => document.querySelector('#grid .tile').focus()")
        for _ in range(30):
            s.remote.press("Down")
        s.wait_idle(timeout=30)
        n1 = s.js("() => document.querySelectorAll('#grid .tile').length")
        record.update(first=n0, after=n1)
        if short:
            assert n0 >= 30, f"short pages: the grid stayed at {n0} titles without a scroll (it has to ask again until it is long enough)"
        assert n1 > n0 or n0 >= (200 if filtered else 300), f"nothing more loaded: {n0} -> {n1}"


# ---------------------------------------------------------------- Select with the controls gone

def test_select_with_the_controls_hidden_is_play_and_pause_on_a_tv(fresh_sandbox, br, record):
    sb = fresh_sandbox
    sb.control(torbox={"mode": "instant"})
    with open_screen(sb.url, "tv", br=br, name="j-select-tv", weak=True) as s:
        press_card(s, "Night Shift")
        s.wait_for_playback(3, timeout=BUDGET, name="play")
        end = time.time() + 15
        while time.time() < end and not s.js("() => document.getElementById('player').classList.contains('idle')"):
            time.sleep(0.4)
        assert s.js("() => document.getElementById('player').classList.contains('idle')"), "the controls never went away"
        s.remote.press("Enter", settle=False)
        time.sleep(1.0)
        paused = s.video_state()["paused"]
        up = player_up(s)
        s.remote.press("Enter", settle=False)
        time.sleep(1.0)
        resumed = not s.video_state()["paused"]
        record.update(paused_by_select=paused, player_still_up=up, resumed_by_select=resumed)
        assert up, "Select closed the player"
        assert paused, "Select with the controls hidden did not pause"
        assert resumed, "a second Select did not play again"
