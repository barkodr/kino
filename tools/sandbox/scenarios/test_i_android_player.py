"""(i) The Android player rebuild: the app's player starts everything itself (it asks the server's /api/play2) and is the only loading screen.

Two parts:
- Page side, in the browser harness (fast, always runs): a TV page with a faked KinoAndroid. Pressing OK on a card hands the player only WHAT to play
  (a spec, the title and pictures for its loading screen), the page draws no loading screen of its own, and an app that is too old to do this
  gets the Update Kino offer instead (never a start it can't do).
- The real app in the Google TV emulator (KINO_SANDBOX_EMULATOR=1, see test_e_emulator.py): the player opens at once with the one loader, the next
  episode starts in the same player, Back at each step cancels once and returns the remote to the card, a failed start is one box with Try Again,
  Report Error and Back (and the report arrives on the server), a source that won't get ready moves on to the next by itself
"""
import json
import os
import subprocess
import time
from pathlib import Path

import pytest

from tv.harness import open_screen

FAKE_ANDROID = """
window.__calls = [];
window.KinoAndroid = {
  versionCode: () => %d, version: () => "x", isTv: () => true, player: () => "exo", setPlayer() {}, videoCaps: () => "{}",
  playNative: (j) => { window.__calls.push(JSON.parse(j)); },
  playerOpen: () => true, javaCrash: () => null, playerBroken: () => false, takeResult: () => null, lastCrash: () => null, resetPlayer() {},
  audioChannels: () => 2, setSurround() {}, installUpdate: (p) => { window.__calls.push({install: p}); },
};
"""


def card_press(s):
    """OK on the first Continue Watching card (focused straight away, the walk down to it is the other scenarios' business)"""
    from helpers import dismiss_wrapped
    dismiss_wrapped(s)   # the monthly Wrapped offer takes the remote over Home once
    s.js("() => { const c = document.querySelector('[data-cont]'); if (c) c.focus({preventScroll: false}); }")
    time.sleep(0.5)
    name = s.focused().get("text")
    s.remote.press("Enter", settle=False)
    return name


@pytest.mark.parametrize("code,ok", [(51, True), (50, False)], ids=["new-app", "old-app"])
def test_page_hands_over_only_what_to_play(sandbox, br, record, code, ok):
    with open_screen(sandbox.url, "tv", br=br, name=f"i-page-{code}") as s:
        s.page.context.add_init_script(FAKE_ANDROID % code)
        s.goto("#/home")
        # The normal update offer (a few seconds after the app opens) has been put away with Later, the forced one for an app that is too old must still come
        s.js("() => { localStorage.setItem('kino-update-later', '51'); localStorage.setItem('kino-update-at', String(Date.now())); }")
        s.page.reload()
        try:
            s.page.wait_for_selector("[data-cont]", timeout=25000)
        except Exception:   # Who's Watching came up instead of Home
            s.pick_profile(1)
            s.page.wait_for_selector("[data-cont]", timeout=30000)
        s.wait_idle()
        name = card_press(s)
        time.sleep(2)
        calls = s.js("() => window.__calls")
        loading = s.js("() => { const e = document.getElementById('pLoad'); return !!e && !e.hidden && e.classList.contains('on') }")
        offer = s.js("() => document.body.textContent.includes('Update Kino to Keep Watching')")
        record.update(card=name, calls=calls, page_loading_screen=loading, update_offer=offer)
        if ok:
            launches = [c for c in calls if "play2" in c]
            assert len(launches) == 1, calls
            c = launches[0]
            # What to play (a title and an id, or a file), the name and pictures the loading screen shows, nothing else
            assert (c["play2"].get("kind") and c["play2"].get("id")) or c["play2"].get("file"), c
            assert c["title"] and "ua" in c and not any(k in c for k in ("fid", "url", "info", "subs", "next")), c
            assert not loading, "the page drew its own loading screen on Android, there is one loading screen and it is the player's"
            assert not offer
        else:
            assert not [c for c in calls if "play2" in c], "an app that is too old was handed a start it can't do"
            assert offer, "an app that is too old should be offered the update"


# ---------------------------------------------------------------------- the real app in the emulator

emu = pytest.mark.skipif(os.environ.get("KINO_SANDBOX_EMULATOR") != "1", reason="emulator scenarios: set KINO_SANDBOX_EMULATOR=1")
EMU = str(Path(__file__).resolve().parent.parent / "android" / "emulator.sh")


@pytest.fixture
def device_app(video_cache):
    from launcher import Sandbox
    with Sandbox(app_port=8282, cache=video_cache) as sb:
        if sb.ports["app"] != 8282:
            raise RuntimeError("port 8282 is taken, stop the other sandbox first")
        subprocess.run([EMU, "reverse", "8282"], check=True, capture_output=True)
        subprocess.run([EMU, "launch"], check=True, capture_output=True)
        time.sleep(5)
        yield sb


def key(k):
    subprocess.run([EMU, "key", k], capture_output=True)


def open_card(s, card=0):
    """Home, the remote into the content (it can start in the sidebar), Continue Watching, the card, OK. Returns the card's name"""
    from android.play_check import to_home
    to_home(s)
    for _ in range(3):
        if s.focused().get("tag") != "body":
            break
        s.remote.press("Right")
    for _ in range(8):
        if (s.focused().get("shelf") or "").startswith("Continue Watching"):
            break
        s.remote.press("Down")
    for _ in range(card):
        s.remote.press("Right")
    name = s.focused().get("text")
    s.remote.press("Enter", settle=False)
    return name


def wait_screen(pred, secs, gap=0.6):
    """Polls the words on the app's native screens until pred(texts) says yes. Returns (ok, last texts)"""
    from android.cdp import native_texts
    end, t = time.time() + secs, []
    while time.time() < end:
        t = native_texts()
        if pred(t):
            return True, t
        time.sleep(gap)
    return False, t


def said(t, *words):
    j = " | ".join(t)
    return all(w in j for w in words)


@emu
def test_player_opens_at_once_and_back_cancels_once(device_app, record):
    """OK opens the app's player straight away on its loading screen (no page loading screen first). Back there cancels the play on the server, closes the
    player and puts the remote back on the card"""
    from android.cdp import attach, logcat_since, native_player_open
    device_app.control(torbox={"mode": "slow", "seconds": 25})
    with attach(name="i-emulator-back") as s:
        name = open_card(s)
        t0 = time.time()
        ok, t = wait_screen(lambda x: native_player_open() and any(w.startswith("Finding") for w in x), 6)
        record.update(card=name, opened_after=round(time.time() - t0, 1), screen=t)
        assert ok, f"the player didn't open on its loading screen: {t}"
        page_loading = [x for x in s.loader_timeline() if "loading-screen" in x and "SHOW" in x]
        assert not page_loading, f"the page drew its own loading screen: {page_loading}"
        ok, t = wait_screen(lambda x: said(x, "Getting the file ready", "Press Back to cancel"), 12)
        assert ok, t
        key("Back")
        time.sleep(3)
        assert not native_player_open(), "the player is still up after Back"
        log = logcat_since()
        assert log.count("close cancelled while getting it ready") == 1, "Back should cancel exactly once"
        # The remote is back on the card the press came from
        f = s.focused()
        record["focus_after"] = f.get("text")
        assert f.get("text") == name, f"remote not back on the card: {f.get('text')!r} vs {name!r}"


@emu
def test_back_while_finding(device_app, record):
    from android.cdp import attach, native_player_open
    device_app.control(torbox={"mode": "slow", "seconds": 25})
    with attach(name="i-emulator-back-finding") as s:
        name = open_card(s)
        ok, t = wait_screen(lambda x: native_player_open(), 5, gap=0.2)
        assert ok
        key("Back")
        time.sleep(3)
        assert not native_player_open()
        assert s.focused().get("text") == name


@emu
def test_slow_start_stays_on_the_one_loader_then_plays(device_app, record):
    from android.cdp import attach, native_player_open, screencap, frames_moving
    device_app.control(torbox={"mode": "slow", "seconds": 20})
    with attach(name="i-emulator-slow") as s:
        open_card(s)
        ok, t = wait_screen(lambda x: said(x, "Getting the file ready"), 8)
        assert ok, t
        # 15 seconds in the quiet line says it is still working, and the player never closed meanwhile
        ok, t = wait_screen(lambda x: said(x, "Still working"), 25)
        record["hint_screen"] = t
        assert native_player_open()
        # then it plays
        deadline = time.time() + 60
        moving = False
        while time.time() < deadline and not moving:
            if native_player_open() and not said(wait_screen(lambda x: True, 1)[1], "Getting the file ready"):
                moving = frames_moving(s.dir / "m-a.png", s.dir / "m-b.png")
            time.sleep(2)
        assert moving, "no moving picture after a slow start"


@emu
def test_next_episode_starts_in_the_same_player(device_app, record):
    """Up Next, Play Now: the player stays open and shows its loading screen for the next episode, then plays it. The page is never shown in between"""
    from android.cdp import attach, native_player_open, frames_moving
    device_app.control(torbox={"mode": "instant"})
    with attach(name="i-emulator-next") as s:
        open_card(s)
        ok, t = wait_screen(lambda x: said(x, "Next episode in"), 90)
        record["up_next"] = t
        assert ok, f"Up Next never came: {t}"
        shown_home = False
        key("Enter")   # Play Now has the focus
        end, steps = time.time() + 40, []
        while time.time() < end:
            if not native_player_open():
                shown_home = True
                break
            texts = wait_screen(lambda x: True, 1)[1]
            steps.append(" | ".join(texts)[:140])
            if any("S2, E6" in x and "Finding" in x for x in texts):
                break
            time.sleep(0.4)
        record["steps"] = steps
        assert not shown_home, "the player closed on the way to the next episode"
        assert any("Finding S2, E6" in x for x in steps), steps
        deadline, moving = time.time() + 45, False
        while time.time() < deadline and not moving:
            if native_player_open():
                moving = frames_moving(s.dir / "n-a.png", s.dir / "n-b.png")
            time.sleep(2)
        assert moving, "the next episode never played"


@emu
def test_failed_start_is_one_box_and_the_report_reaches_the_server(device_app, record):
    from android.cdp import attach, native_player_open
    device_app.control(torbox={"mode": "never_ready"})
    with attach(name="i-emulator-failed") as s:
        name = open_card(s)
        ok, t = wait_screen(lambda x: said(x, "This didn't start"), 60)
        record["box"] = t
        assert ok, t
        assert said(t, "Try Again", "Report Error", "Back"), t
        key("Down")      # Try Again -> Report Error
        key("Enter")
        ok, t = wait_screen(lambda x: said(x, "Reported, thanks"), 15)
        assert ok, t
        c = device_app.client(admin=True)
        r = c.get("/api/admin/error-reports").json()["items"]
        record["reports"] = [x["stage"] + ": " + x["message"] for x in r]
        assert any(x["stage"] == "This didn't start" for x in r), r
        key("Back")
        time.sleep(3)
        assert not native_player_open()
        assert s.focused().get("text") == name


@emu
def test_a_source_that_will_not_get_ready_moves_on_by_itself(device_app, record):
    from android.cdp import attach, native_player_open, frames_moving
    device_app.control(torbox={"mode": "fail_once"})
    with attach(name="i-emulator-failonce") as s:
        open_card(s)
        deadline, moving, said_move = time.time() + 60, False, False
        while time.time() < deadline and not moving:
            if native_player_open():
                t = wait_screen(lambda x: True, 1)[1]
                said_move = said_move or said(t, "trying another one")
                moving = frames_moving(s.dir / "f-a.png", s.dir / "f-b.png") and not said(t, "This didn't start")
            time.sleep(2)
        record["said_move"] = said_move
        assert moving, "the second source never played"
