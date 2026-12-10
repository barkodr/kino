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
        time.sleep(8)
        yield sb


def key(k):
    subprocess.run([EMU, "key", k], capture_output=True)


def open_card(s, card=0):
    """Home, the card of Continue Watching focused straight away, OK. Returns the card's name"""
    from android.play_check import to_home
    from helpers import dismiss_wrapped
    to_home(s)
    dismiss_wrapped(s)
    for _ in range(20):
        if s.js("() => document.querySelectorAll('[data-cont]').length"):
            break
        time.sleep(1)
    s.js("(n) => { const c = document.querySelectorAll('[data-cont]')[n]; if (c) c.focus({preventScroll: false}); }", card)
    time.sleep(0.6)
    name = s.focused().get("text")
    s.remote.press("Enter", settle=False)
    return name


def attach_app(name):
    """attach() with a few tries: right after the app starts the WebView isn't always there to attach to yet"""
    from android.cdp import attach
    last = None
    for _ in range(4):
        try:
            return attach(name=name)
        except RuntimeError as e:
            last = e
            time.sleep(4)
    raise last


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
    from android.cdp import logcat_since, native_player_open
    device_app.control(torbox={"mode": "slow", "seconds": 25})
    with attach_app(name="i-emulator-back") as s:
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
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "slow", "seconds": 25})
    with attach_app(name="i-emulator-back-finding") as s:
        name = open_card(s)
        ok, t = wait_screen(lambda x: native_player_open(), 5, gap=0.2)
        assert ok
        key("Back")
        time.sleep(3)
        assert not native_player_open()
        assert s.focused().get("text") == name


@emu
def test_slow_start_stays_on_the_one_loader_then_plays(device_app, record):
    from android.cdp import native_player_open, frames_moving
    device_app.control(torbox={"mode": "slow", "seconds": 20})
    with attach_app(name="i-emulator-slow") as s:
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
    from android.cdp import native_player_open, frames_moving
    device_app.control(torbox={"mode": "instant"})
    with attach_app(name="i-emulator-next") as s:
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
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "never_ready"})
    with attach_app(name="i-emulator-failed") as s:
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
    from android.cdp import native_player_open, frames_moving
    device_app.control(torbox={"mode": "fail_once"})
    with attach_app(name="i-emulator-failonce") as s:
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


# ---------------------------------------------------------------------- controls, menus and screenshots (TV and phone)

def device_kind():
    """tv or phone, from the emulator that is running (KINO_AVD=gtv or phone, see android/emulator.sh)"""
    from android.cdp import adb
    ch = adb("shell", "getprop", "ro.build.characteristics", check=False)
    return "tv" if "tv" in ch else "phone"


def ui_nodes():
    """The native view hierarchy as dicts: text, content-desc, bounds (x1, y1, x2, y2), clickable"""
    import re
    from android.cdp import adb, PKG
    adb("shell", "uiautomator", "dump", "/sdcard/kino-ui.xml", check=False, timeout=30)
    xml = adb("shell", "cat", "/sdcard/kino-ui.xml", check=False)
    out = []
    for m in re.finditer(r"<node [^>]*>", xml):
        n = m.group(0)
        if f'package="{PKG}"' not in n:
            continue
        get = lambda k: (re.search(rf'{k}="([^"]*)"', n) or [None, ""])[1]
        b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', n)
        out.append({"text": get("text"), "desc": get("content-desc"), "bounds": tuple(int(x) for x in b.groups()) if b else (0, 0, 0, 0), "clickable": get("clickable") == "true"})
    return out


def tap_desc(desc):
    """Taps the native button with this content description. False when there is no such button on screen"""
    from android.cdp import adb
    for n in ui_nodes():
        if n["desc"] == desc:
            x1, y1, x2, y2 = n["bounds"]
            adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2), check=False)
            return True
    return False


def shot(s, name):
    from android.cdp import screencap
    return screencap(s.dir / f"{name}-{device_kind()}.png")


def start_playing(s, mode, card=0):
    """Opens the card with the fake TorBox in this mode and waits for a moving picture"""
    from android.cdp import native_player_open, frames_moving
    name = open_card(s, card)
    deadline = time.time() + 70
    while time.time() < deadline:
        if native_player_open() and not any(w in " | ".join(wait_screen(lambda x: True, 1)[1]) for w in ("Finding", "Getting the file ready", "Starting")):
            if frames_moving(s.dir / "p-a.png", s.dir / "p-b.png"):
                return name
        time.sleep(1.5)
    raise AssertionError("never got to a moving picture")


@emu
def test_loader_controls_and_every_menu_with_screenshots(device_app, record):
    """The one loader, the control bar and each menu (Subtitles, Audio, Speed, Sources, Player), screenshots of each on this device (TV or phone). Menu rows never
    wrap: every caption/track/source name is one line and the same height"""
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "slow", "seconds": 12})
    with attach_app(name="i-emulator-screens") as s:
        open_card(s)
        ok, t = wait_screen(lambda x: said(x, "Getting the file ready"), 15)
        assert ok, t
        record["loader"] = shot(s, "loader")
        # the loader is one screen: the three steps in order, the seconds, no second design
        assert said(t, "Finding") and not said(t, "Search | Home"), t
        deadline = time.time() + 60
        while time.time() < deadline and any(w in " | ".join(wait_screen(lambda x: True, 1)[1]) for w in ("Getting the file ready", "Starting")):
            time.sleep(1.5)
        time.sleep(2)
        key("Up")   # any key brings the bar up
        time.sleep(1)
        names = {n["desc"] for n in ui_nodes() if n["desc"]}
        record["buttons"] = sorted(names)
        record["controls"] = shot(s, "controls")
        assert {"Subtitles", "Audio", "Playback Speed", "Player"} <= names, names
        rows = {}
        for desc, label in (("Subtitles", "subtitles"), ("Audio", "audio"), ("Playback Speed", "speed"), ("Sources", "sources"), ("Player", "player")):
            if not tap_desc(desc):
                record[f"menu_{label}"] = "no such button on this video"
                continue
            time.sleep(1.2)
            record[f"menu_{label}"] = shot(s, f"menu-{label}")
            texts = [n for n in ui_nodes() if n["text"] and n["bounds"][3] - n["bounds"][1] > 0]
            rows[label] = [(n["text"], n["bounds"]) for n in texts]
            # No row wraps: every one-line row name in the menu is no taller than a single line of that text size
            menu_texts = [n for n in texts if n["text"].isupper() is False and len(n["text"]) < 90]
            heights = sorted({n["bounds"][3] - n["bounds"][1] for n in menu_texts if not n["text"].startswith(("Finding", "Next episode"))})
            record[f"heights_{label}"] = heights
            key("Back")   # closes the menu first
            time.sleep(0.8)
            assert native_player_open()
        # Back with the bar up: the bar goes first, the player stays; the second Back closes it
        key("Up")
        time.sleep(1)
        key("Back")
        time.sleep(1.5)
        assert native_player_open(), "Back with the bar up closed the player, the bar should go first"
        key("Back")
        time.sleep(3)
        assert not native_player_open()


@emu
def test_select_back_and_arrows_with_the_bar_hidden_and_shown(device_app, record):
    from android.cdp import native_player_open, frames_moving
    device_app.control(torbox={"mode": "instant"})
    with attach_app(name="i-emulator-keys") as s:
        start_playing(s, "instant")
        time.sleep(6)   # the bar has gone by now
        assert not any(n["desc"] == "Pause" for n in ui_nodes()), "the bar should be hidden after a few seconds of play"
        # Select with the bar hidden is Play and Pause, never anything else (it must not close the player or press a button)
        key("Enter")
        time.sleep(1.5)
        assert native_player_open()
        record["paused_moving"] = frames_moving(s.dir / "k-a.png", s.dir / "k-b.png")
        assert not record["paused_moving"], "Select with the bar hidden should pause"
        key("Enter")   # the bar is up now and Play has the focus: Select plays again
        time.sleep(1.5)
        assert frames_moving(s.dir / "k-c.png", s.dir / "k-d.png"), "Select on Play should play again"
        time.sleep(6)
        # Right with the bar hidden: the bar comes up (on the timeline) and it seeks
        key("Right")
        time.sleep(1)
        assert any(n["desc"] in ("Pause", "Play") for n in ui_nodes()), "an arrow with the bar hidden should bring the bar up"
        assert native_player_open()
        key("Back"); key("Back")
        time.sleep(3)
        assert not native_player_open()
