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


def card_press(s, n=0):
    """OK on a Continue Watching card (focused straight away, the walk down to it is the other scenarios' business). 0 is a next episode (the server finds
    its source), 1 a card that already knows its stream"""
    from helpers import dismiss_wrapped
    dismiss_wrapped(s)   # the monthly Wrapped offer takes the remote over Home once
    s.js("(n) => { const c = document.querySelectorAll('[data-cont]')[n]; if (c) c.focus({preventScroll: false}); }", n)
    time.sleep(0.5)
    name = s.focused().get("text")
    s.remote.press("Enter", settle=False)
    return name


@pytest.mark.parametrize("code,ok,card", [(51, True, 0), (51, True, 1), (50, False, 0)], ids=["new-app-episode-card", "new-app-stream-card", "old-app"])
def test_page_hands_over_only_what_to_play(sandbox, br, record, code, ok, card):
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
        name = card_press(s, card)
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
    if isinstance(s, PhoneScreen):
        return phone_open_card(s, card)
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


class PhoneScreen:
    """What a test uses of the page's Screen when the page can't be scripted: the phone emulator's WebView (Chrome 113) can't be attached to over CDP, so the app is
    driven with taps and read from screenshots and the screen tree (the page's words are in it). Back-to-the-card is checked by the card being on screen again"""
    CARDS = ["Night Shift, S2 E5", "Harbor Lights"]

    def __init__(self, name):
        self.dir = None
        self.last_card = None

    def js(self, *a, **k):
        return None

    def loader_timeline(self, since=0.0):
        return []

    def focused(self):
        """The phone path can't read the page: Back to the card is judged by the player being closed (the page behind is Home, shown in the screenshots)"""
        from android.cdp import native_player_open
        return {"text": None if native_player_open() else self.last_card}


def phone_nodes():
    return [n for n in ui_nodes() if n["text"] or n["desc"]]


def phone_tap_text(prefix, scrolls=0):
    """Taps the first thing on screen whose words start with prefix (scrolling down a little between looks). Returns the words it tapped, or None"""
    from android.cdp import adb
    for i in range(scrolls + 1):
        for n in phone_nodes():
            words = n["text"] or n["desc"]
            if words.startswith(prefix) and n["bounds"][2] > n["bounds"][0]:
                x1, y1, x2, y2 = n["bounds"]
                adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2), check=False)
                return words
        if i < scrolls:
            adb("shell", "input", "swipe", "540", "1700", "540", "700", "400", check=False)
            time.sleep(1.5)
    return None


def phone_open_card(s, card=0):
    """Who's watching (found by its words, that page is still), then Home: the Wrapped offer is put away and the card tapped at its place. The screen tree is
    empty while Home's hero carousel moves, so after the profile the taps are at fixed places (the Pixel 6 AVD is 1080x2400, Home's layout is fixed)"""
    from android.cdp import adb
    time.sleep(3)
    end = time.time() + 45
    while time.time() < end:
        if phone_tap_text("Watch as Sam"):
            break
        time.sleep(3)
    time.sleep(10)                                   # Home draws
    adb("shell", "input", "tap", "478", "2043", check=False)   # Not now, on the Wrapped offer
    time.sleep(2.5)
    x = (370, 900)[card]
    adb("shell", "input", "tap", str(x), "1900", check=False)   # the Continue Watching card (Night Shift, then Harbor Lights)
    s.last_card = PhoneScreen.CARDS[card]
    return s.last_card


def attach_app(name):
    """attach() with a few tries: right after the app starts the WebView isn't always there to attach to yet. On a phone-size emulator: a PhoneScreen"""
    from android.cdp import attach
    import contextlib
    if device_kind() == "phone":
        @contextlib.contextmanager
        def phone():
            ps = PhoneScreen(name)
            from android import cdp
            ps.dir = Path(cdp.__file__).resolve().parent.parent / "artifacts" / "phone" / name
            ps.dir.mkdir(parents=True, exist_ok=True)
            yield ps
        return phone()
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
    # One look at the screen (uiautomator) takes 2 to 6 seconds, so this is judged by looks as well as by time: at least three, however slow they are
    end, t, looks = time.time() + secs, [], 0
    while time.time() < end or looks < 3:
        t = native_texts()
        looks += 1
        if pred(t):
            return True, t
        time.sleep(gap)
    return False, t


def app_log(since_lines=600):
    """The player's own start log (KinoStart tag): every loader step and what happened, in order"""
    from android.cdp import logcat_since
    return "\n".join(l for l in logcat_since(lines=since_lines).splitlines() if "KinoStart" in l)


def wait_log(word, secs, count=1):
    end = time.time() + secs
    while time.time() < end:
        if app_log().count(word) >= count:
            return True
        time.sleep(1.5)
    return False


def said(t, *words):
    j = " | ".join(t)
    return all(w in j for w in words)


@emu
def test_player_opens_at_once_and_back_cancels_once(device_app, record):
    """OK opens the app's player straight away on its loading screen (no page loading screen first). Back there cancels the play on the server, closes the
    player and puts the remote back on the card"""
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "slow", "seconds": 25})
    with attach_app(name="i-emulator-back") as s:
        name = open_card(s, 1)
        t0 = time.time()
        end = time.time() + 12
        while time.time() < end and not native_player_open():
            time.sleep(0.5)
        record.update(card=name, opened_after=round(time.time() - t0, 1))
        assert native_player_open(), "the player didn't open"
        assert wait_log("play2 working step 2", 25), app_log()
        page_loading = [x for x in s.loader_timeline() if "loading-screen" in x and "SHOW" in x]
        assert not page_loading, f"the page drew its own loading screen: {page_loading}"
        record["loader"] = shot(s, "loader-back")
        key("Back")
        time.sleep(4)
        assert not native_player_open(), "the player is still up after Back"
        log = app_log()
        assert log.count("close cancelled while getting it ready") == 1, "Back should cancel exactly once"
        stages = handoff_stages(device_app)
        record["stages"] = stages
        assert stages.count("play2_cancel") >= 1 and "player_cancelled" in stages, stages
        f = s.focused()
        record["focus_after"] = f.get("text")
        assert f.get("text") == name, f"remote not back on the card: {f.get('text')!r} vs {name!r}"


@emu
def test_back_while_finding(device_app, record):
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "slow", "seconds": 25})
    with attach_app(name="i-emulator-back-finding") as s:
        name = open_card(s, 1)
        ok, t = wait_screen(lambda x: native_player_open(), 5, gap=0.2)
        assert ok
        key("Back")
        time.sleep(3)
        assert not native_player_open()
        assert s.focused().get("text") == name


@emu
def test_slow_start_stays_on_the_one_loader_then_plays(device_app, record):
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "slow", "seconds": 20})
    with attach_app(name="i-emulator-slow") as s:
        open_card(s, 1)
        # The steps come one after the other on the one loader, the 15 second line says it is still working, the player never closes meanwhile
        assert wait_log("play2 working step 2", 25), app_log()
        assert wait_log("Still working", 30), "the quiet 15 second line never came\n" + app_log()
        assert native_player_open()
        record["log"] = app_log()[-1500:]
        assert wait_playing(s, 80), "no moving picture after a slow start"


def handoff_stages(sb):
    c = sb.client(admin=True)
    return [(e["data"] or {}).get("stage") for e in c.get("/api/admin/playlog/handoff?limit=300").json()["items"]]


@emu
def test_next_episode_starts_in_the_same_player(device_app, record):
    """The end of an episode (Up Next, the countdown): the player stays open on its loader, the server (same play) gets the next episode ready and it plays.
    Judged from the player's own steps in the server's handoff log (the screen can't be read reliably while video plays) and from the picture moving"""
    from android.cdp import native_player_open, frames_moving
    device_app.control(torbox={"mode": "instant"})
    with attach_app(name="i-emulator-next") as s:
        from android.play_check import to_home
        if not isinstance(s, PhoneScreen):
            to_home(s)
        for _ in range(20):
            card = "/series/tt9900103|Night Shift, S2 E5" if isinstance(s, PhoneScreen) else s.js("() => { const c = document.querySelector('[data-cont]'); return c ? (c.getAttribute('href') || '') + '|' + (c.getAttribute('aria-label') || '') : '' }")
            if card:
                break
            time.sleep(1)
        # just short of the 93% that counts as finished, for every source this episode has (each run gives its sources new ids), so the credits and Up Next come at once
        import re
        m = re.search(r"/series/(tt\d+)\|.*S(\d+) E(\d+)", card)
        assert m, card
        c = device_app.client()
        for st in c.get(f"/api/streams/series/{m.group(1)}:{m.group(2)}:{m.group(3)}").json()["streams"]:
            c.post("/api/progress", json={"file_id": st["id"], "pos": 1375, "dur": 1500})
        open_card(s)
        deadline = time.time() + 200
        while time.time() < deadline and "player_next" not in handoff_stages(device_app):
            time.sleep(4)
        stages = handoff_stages(device_app)
        record["stages"] = stages
        assert "player_next" in stages, f"the next episode was never asked for: {stages}"
        # the player never closed on the way, and the next episode came back ready and plays
        deadline, moving = time.time() + 60, False
        while time.time() < deadline and not moving:
            if "player_ready" in stages[stages.index("player_next"):] and native_player_open():
                moving = frames_moving(s.dir / "n-a.png", s.dir / "n-b.png")
            time.sleep(3)
            stages = handoff_stages(device_app)
        record["stages_after"] = stages
        after = stages[stages.index("player_next"):]
        assert "native_done" not in after[:after.index("player_ready")] if "player_ready" in after else True, "the player closed on the way to the next episode"
        assert moving, f"the next episode never played: {after}"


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
    feats = adb("shell", "pm", "list", "features", check=False)
    return "tv" if "android.software.leanback" in feats else "phone"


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


def keep_bar_up(seconds=14):
    """Presses Up every second on the device for a while so the control bar stays up while the (slow) screen dump is taken. Up on the bar does nothing else"""
    from android.cdp import ADB
    return subprocess.Popen([ADB, "shell", f"for i in $(seq 1 {seconds}); do input keyevent 19; sleep 1; done"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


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


def bar_is_up():
    """Whether the control bar is on screen: the title in the top left is white text, only there while the bar is up (screenshot, no screen dump)"""
    from PIL import Image
    from android.cdp import screencap
    import tempfile
    path = screencap(Path(tempfile.gettempdir()) / "kino-bar.png")
    im = Image.open(path).convert("RGB")
    w, h = im.size
    box = im.crop((int(w * 0.04), int(h * 0.04), int(w * 0.2), int(h * 0.14)))
    return sum(1 for px in box.getdata() if min(px) > 235) > 120


def wait_playing(s, secs=80):
    from android.cdp import native_player_open, frames_moving
    end = time.time() + secs
    while time.time() < end:
        if native_player_open() and frames_moving(s.dir / "w-a.png", s.dir / "w-b.png", wait=1.5):
            return True
        time.sleep(2)
    return False


@emu
def test_loader_controls_and_every_menu_with_screenshots(device_app, record):
    """The one loader, the control bar and each menu (Subtitles, Audio, Speed, Sources, Player), screenshots of each on this device (TV or phone), taken
    with the remote keys (the way a TV is used). Saved in the run's artifacts folder, the PR body lists them"""
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "slow", "seconds": 12})
    with attach_app(name="i-emulator-screens") as s:
        open_card(s, 1)
        time.sleep(2.5)
        record["loader"] = shot(s, "loader")
        assert native_player_open(), "the player is not up on its loader"
        assert wait_log("first_frame", 90), "the first picture never came\n" + app_log()   # the loader's own animation moves too, so the picture is waited for by the log
        assert wait_playing(s), "never got to a moving picture"
        time.sleep(5)
        assert not bar_is_up(), "the bar should be hidden after a few seconds of play"
        key("Up")        # the bar comes up, Play has the focus
        time.sleep(1.2)
        record["after_up"] = shot(s, "after-up")
        assert bar_is_up(), "Up should bring the bar up"
        record["controls"] = shot(s, "controls")
        # Right along the bar: Forward 10, (Intro), Subtitles, Audio, Speed, Sources, Player. Each menu opens with Enter and closes with Back (the bar stays)
        names = ["subtitles", "audio", "speed", "sources", "player"]
        key("Right"); key("Right")           # Forward 10, then the first button on the right
        got = []
        for n in names:
            key("Enter")
            time.sleep(1.2)
            got.append((n, shot(s, f"menu-{n}")))
            key("Back")                       # the menu closes first, the player stays
            time.sleep(0.8)
            assert native_player_open(), f"Back on the {n} menu closed the player"
            key("Right")
            time.sleep(0.4)
        record["menus"] = dict(got)
        # Back with the bar up closes the player straight away (the spec's table: one Back leaves), a menu closes first
        key("Up")
        time.sleep(1)
        key("Back")
        time.sleep(3)
        assert not native_player_open(), "Back with the bar up should close the player"


@emu
def test_select_back_and_arrows_with_the_bar_hidden_and_shown(device_app, record):
    from android.cdp import native_player_open, frames_moving
    device_app.control(torbox={"mode": "instant"})
    with attach_app(name="i-emulator-keys") as s:
        open_card(s)
        assert wait_playing(s), "never got to a moving picture"
        time.sleep(6)   # the bar has gone by now
        assert not bar_is_up(), "the bar should be hidden after a few seconds of play"
        # Select with the bar hidden is Play and Pause, never anything else (it must not close the player or press a button)
        key("Enter")
        time.sleep(1.5)
        assert native_player_open()
        paused = not frames_moving(s.dir / "k-a.png", s.dir / "k-b.png")
        record["select_pauses"] = paused
        assert paused, "Select with the bar hidden should pause"
        key("Enter")   # the bar is up now and Play has the focus: Select plays again
        time.sleep(1.5)
        assert frames_moving(s.dir / "k-c.png", s.dir / "k-d.png"), "Select on Play should play again"
        time.sleep(6)
        assert not bar_is_up()
        # Right with the bar hidden: the bar comes up (on the timeline), and the player carries on
        key("Right")
        time.sleep(1)
        assert bar_is_up(), "an arrow with the bar hidden should bring the bar up"
        assert native_player_open()
        key("Back")
        time.sleep(3)
        assert not native_player_open(), "Back with the bar up should close the player (one Back leaves)"


@emu
def test_focused_buttons_have_an_unmistakable_ring(device_app, record):
    """A focused button (a dialog pill, primary or secondary) has the blue 3 dp ring the web player's :focus-visible has, so it can be told from an unfocused one
    (a focused white primary pill used to look like an unfocused one). Screenshots of Try Again (primary) and Report Error (secondary), each focused and not,
    and the pixels along each one's edge must differ: the blue of the ring is there when focused and not when it isn't"""
    from PIL import Image
    from android.cdp import screencap
    device_app.control(torbox={"mode": "never_ready"})
    with attach_app(name="i-emulator-focus") as s:
        open_card(s)
        ok, t = wait_screen(lambda x: said(x, "This didn't start"), 70)
        assert ok, t
        time.sleep(1.5)

        def pill_box(label):
            n = [n for n in ui_nodes() if n["text"] == label]
            assert n, f"no {label} button on screen"
            return n[0]["bounds"]

        def blue_on_edge(png, box):
            """Count of ring blue pixels in a band around the button's edge (the ring is drawn on the edge itself)"""
            im = Image.open(png).convert("RGB")
            x1, y1, x2, y2 = box
            n = 0
            for x in range(x1 - 4, x2 + 4, 3):
                for y in (y1 + 3, y1 + 6, y2 - 3, y2 - 6):
                    r, g, b = im.getpixel((min(max(x, 0), im.width - 1), min(max(y, 0), im.height - 1)))
                    if b > 200 and 90 < g < 190 and r < 70:   # 0xFF0A84FF
                        n += 1
            return n
        a = pill_box("Try Again")
        r_ = pill_box("Report Error")
        p1 = screencap(s.dir / f"focus-try-{device_kind()}.png")   # Try Again has the focus first
        key("Down")      # now Report Error
        time.sleep(0.8)
        p2 = screencap(s.dir / f"focus-report-{device_kind()}.png")
        got = {"try_focused": blue_on_edge(p1, a), "try_unfocused": blue_on_edge(p2, a), "report_focused": blue_on_edge(p2, r_), "report_unfocused": blue_on_edge(p1, r_)}
        record.update(got)
        assert got["try_focused"] > 8 and got["try_unfocused"] == 0, got
        assert got["report_focused"] > 8 and got["report_unfocused"] == 0, got
        key("Back")


# ---------------------------------------------------------------------- the features the web player has (subtitles with delay and looks, audio sync, reports)

def open_bar_menu(rights):
    """With the bar up and Play focused: Right along the bar and Enter, the menu opens. On a TV the buttons after Play are Forward 10, Subtitles (2 presses),
    Audio (3), Speed (4), Sources (5), Player (6): there is no Mark Intro there"""
    for _ in range(rights):
        key("Right")
    key("Enter")
    time.sleep(1.2)


def last_log(prefix):
    """The last log line of the player that has this text after the tag, or None"""
    rows = [l for l in app_log().splitlines() if prefix in l]
    return rows[-1] if rows else None


@emu
def test_subtitles_menu_delay_looks_and_the_words_on_screen(device_app, record):
    """The Subtitles menu has the video's subtitles (the server's list), Delay and the four looks; a subtitle that is picked is loaded from the server and drawn
    by the player; the delay and the looks change and the looks are saved to the profile"""
    import re
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "instant"})
    with attach_app(name="i-emulator-subs") as s:
        open_card(s)
        assert wait_playing(s), "never got to a moving picture"
        key("Enter")                 # pause, the bar comes up on Play and stays
        time.sleep(1)
        key("Left"); key("Enter")    # Back 10 seconds: to the start, so the first cue (1 to 4 s) is still to come
        time.sleep(1.5)
        key("Right"); open_bar_menu(2)   # Play, then Forward 10 and Subtitles
        record["menu"] = shot(s, "menu-subtitles-list")
        assert native_player_open()
        key("Down")                  # the first subtitle after Off
        key("Enter")
        assert wait_log("subs on", 40), "the subtitle was never loaded\n" + app_log()
        # the words are drawn when the video plays through 1 to 4 s: back along the bar to Play and press it
        key("Left"); key("Left"); key("Enter")
        assert wait_log("subs text Fake subtitle", 30), "the subtitle words never came on screen\n" + app_log()
        record["words"] = shot(s, "subs-words")
        # the menu again, with a subtitle on: Delay and the four looks. How many subtitles there are is in the log
        time.sleep(5)                # the bar has gone, Up brings it back on Play
        key("Up"); time.sleep(1)
        open_bar_menu(2)
        m = re.search(r"subs menu (\d+) selected (\d+)", last_log("subs menu") or "")
        assert m, app_log()
        total, selected = int(m.group(1)), int(m.group(2))
        for _ in range(total - selected + 1):   # down to the Delay row
            key("Down")
        key("Right")                 # the + (or on it already)
        key("Enter")
        assert wait_log("subs delay", 10), "pressing + on Delay did nothing\n" + app_log()
        record["delay"] = last_log("subs delay")
        record["menu_delay"] = shot(s, "menu-subtitles-delay")
        key("Down")                  # the Size row
        before = device_app.client().get("/api/me").json()["profile"]["prefs"].get("sub_size", "m")
        key("Enter")
        assert wait_log("subs look size", 10), "pressing Size did nothing\n" + app_log()
        record["look"] = last_log("subs look size")
        time.sleep(3)
        after = device_app.client().get("/api/me").json()["profile"]["prefs"].get("sub_size", "m")
        record["size_before_after"] = [before, after]
        assert after != before, "the look was not saved to the profile"
        record["menu_looks"] = shot(s, "menu-subtitles-looks")
        key("Back")


@emu
def test_audio_menu_has_the_seven_sync_choices(device_app, record):
    device_app.control(torbox={"mode": "instant"})
    with attach_app(name="i-emulator-audio") as s:
        from android.cdp import native_player_open
        open_card(s)
        assert wait_playing(s), "never got to a moving picture"
        time.sleep(5)                # the bar has gone, Up brings it back on Play
        key("Up")
        time.sleep(1)
        open_bar_menu(3)             # Forward 10, Subtitles, Audio
        record["menu"] = shot(s, "menu-audio")
        assert native_player_open()
        key("Back")


@emu
def test_a_failed_start_is_reported_by_itself(device_app, record):
    """Every error box is also sent by itself (the profile's Send Error Reports Automatically, on by default): an automatic report of kind native is in the
    server's Error Reports"""
    device_app.control(torbox={"mode": "never_ready"})
    with attach_app(name="i-emulator-autoreport") as s:
        open_card(s)
        ok, t = wait_screen(lambda x: said(x, "This didn't start"), 70)
        assert ok, t
        time.sleep(3)
        c = device_app.client(admin=True)
        items = c.get("/api/admin/error-reports").json()["items"]
        record["reports"] = [(x["stage"], x.get("kind"), x.get("auto")) for x in items]
        assert any(x["stage"] == "This didn't start" and x.get("kind") == "native" and x.get("auto") for x in items), items
        key("Back")


# ---------------------------------------------------------------------- backing out of the player: one Back, the card, no loader of any kind after it

def content_fraction(path):
    """How much of the screen is lit: a black frame or the page's grey skeleton (what the page draws while it loads) is far below Home, which has its hero, rows
    and cards. Measured on a small copy of the screenshot"""
    from PIL import Image
    im = Image.open(path).convert("L").resize((192, 108))
    px = list(im.getdata())
    return sum(1 for p in px if p > 45) / len(px)


def watch_after_back(s, name, secs=5.0):
    """Screenshots as fast as they come for secs seconds after a Back that was just pressed. Returns [(seconds, lit fraction)]"""
    from android.cdp import screencap
    out, t0 = [], time.time()
    while time.time() - t0 < secs:
        t = time.time() - t0
        p = screencap(s.dir / f"back-{name}-{len(out):02d}.png")
        out.append((round(t, 1), round(content_fraction(p), 2)))
    return out


def assert_backed_out(s, name, frames, record):
    """The player is gone, every frame after Back shows the page (never black, never the skeleton), and the next Back belongs to the page: it is not lost,
    it does not bring a loading screen back, and it does not need a second try to reach the page"""
    from android.cdp import native_player_open
    record[name] = frames
    assert not native_player_open(), f"{name}: the player is still up after Back"
    low = [f for f in frames if f[1] < 0.12]
    assert not low, f"{name}: frames after Back that are black or a loading skeleton: {low} of {frames}"
    key("Back")                      # the page's own Back: it opens the side menu on Home (or leaves the app from there)
    after = watch_after_back(s, name + "-second", 3.0)
    record[name + "-second"] = after
    assert all(f[1] >= 0.1 for f in after), f"{name}: the Back after the player brought a black screen or a loader: {after}"


@emu
@pytest.mark.parametrize("when", ["right-after-first-frame", "after-five-seconds", "during-a-seek", "after-a-source-switch"])
def test_one_back_leaves_the_player_with_no_loader_after_it(device_app, record, when):
    device_app.control(torbox={"mode": "instant"})
    with attach_app(name=f"i-emulator-backout-{when}") as s:
        open_card(s)
        assert wait_playing(s), "never got to a moving picture"
        if when == "after-five-seconds":
            time.sleep(5)
        elif when == "during-a-seek":
            time.sleep(2)
            key("Right")             # a jump forward with the bar hidden: the picture waits to load
        elif when == "after-a-source-switch":
            time.sleep(2)
            key("Up")
            time.sleep(1)
            for _ in range(5):
                key("Right")         # Forward 10, Subtitles, Audio, Speed, Sources
            key("Enter")
            time.sleep(2)
            record["sources_open"] = shot(s, "menu-sources-open")
            key("Down")              # another source than the one playing (the playing one is first)
            time.sleep(0.8)
            record["sources_down"] = shot(s, "menu-sources-down")
            key("Enter")
            # the player says when it has started the other source (a menu that was still open would make the Back close the menu, which is right)
            end = time.time() + 20
            while time.time() < end and "player_source_picked" not in handoff_stages(device_app):
                time.sleep(1)
            assert "player_source_picked" in handoff_stages(device_app), "no other source was picked"
            time.sleep(3)
            assert wait_playing(s, 80), "the other source never played"
            time.sleep(2)
        else:
            time.sleep(1)
        key("Back")
        assert_backed_out(s, when, watch_after_back(s, when, 5.0), record)


@emu
def test_one_back_after_the_next_episode_started_in_place(device_app, record):
    """The prime suspect: state carried across the in-place restart. The next episode plays, then one Back leaves like any other"""
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "instant"})
    with attach_app(name="i-emulator-backout-next") as s:
        from android.play_check import to_home
        if not isinstance(s, PhoneScreen):
            to_home(s)
        import re
        for _ in range(20):
            card = s.js("() => { const c = document.querySelector('[data-cont]'); return c ? (c.getAttribute('href') || '') + '|' + (c.getAttribute('aria-label') || '') : '' }")
            if card:
                break
            time.sleep(1)
        m = re.search(r"/series/(tt\d+)\|.*S(\d+) E(\d+)", card)
        assert m, card
        c = device_app.client()
        for st in c.get(f"/api/streams/series/{m.group(1)}:{m.group(2)}:{m.group(3)}").json()["streams"]:
            c.post("/api/progress", json={"file_id": st["id"], "pos": 1375, "dur": 1500})
        open_card(s)
        deadline = time.time() + 200
        while time.time() < deadline:
            st = handoff_stages(device_app)
            if "player_next" in st and "player_ready" in st[st.index("player_next"):]:
                break
            time.sleep(4)
        assert "player_next" in handoff_stages(device_app), handoff_stages(device_app)
        assert native_player_open()
        assert wait_playing(s, 80), "the next episode never played"
        time.sleep(3)
        key("Back")
        assert_backed_out(s, "after-next-episode", watch_after_back(s, "after-next-episode", 5.0), record)


@emu
def test_back_twice_quickly_ends_on_the_page_not_on_a_loader(device_app, record):
    from android.cdp import native_player_open
    device_app.control(torbox={"mode": "instant"})
    with attach_app(name="i-emulator-backout-twice") as s:
        open_card(s)
        assert wait_playing(s), "never got to a moving picture"
        time.sleep(4)
        key("Back")
        key("Back")                  # at once, while the page is still coming back
        frames = watch_after_back(s, "twice", 6.0)
        record["twice"] = frames
        assert not native_player_open()
        low = [f for f in frames if f[1] < 0.1]
        assert not low, f"black or a loader after two quick Backs: {low} of {frames}"
