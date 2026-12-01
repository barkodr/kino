"""End to end check of which interface sounds Kino asks for, with the AudioContext stubbed (nothing is heard).

Starts its own Kino server on a free port with a throwaway library (one 20 s test film made by ffmpeg), signs in as a test admin, then drives
Edge through: load (no sound), open a title, add to My List, back, a held Down key on a TV (KinoTV, 960x540), start playback (no sounds while
the video plays). Needs Playwright with Edge (channel msedge) and ffmpeg, skips otherwise.
Run: ~/.venvs/kino/bin/python -m pytest tests/test_sounds_e2e.py -q
"""
import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import time
import urllib.request

import pytest

pw = pytest.importorskip("playwright.sync_api")
ROOT = pathlib.Path(__file__).resolve().parents[1]
APP = ROOT / "app"

# A stand in AudioContext: every node method exists and does nothing, so sounds.js runs its real code path and logs what it played
STUB = """
(() => {
  const P = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const N = () => ({ connect() {}, disconnect() {}, start() {}, stop() {}, gain: P(), frequency: P(), Q: P(), threshold: P(), ratio: P(), delayTime: P(), type: "", buffer: null });
  class FakeAC {
    constructor() { this.state = "running"; this.sampleRate = 48000; this.destination = N(); window.__kinoAC = (window.__kinoAC || 0) + 1; }
    get currentTime() { return performance.now() / 1000; }
    resume() { this.state = "running"; return Promise.resolve(); }
    createGain() { return N(); } createOscillator() { return N(); } createBiquadFilter() { return N(); } createDynamicsCompressor() { return N(); }
    createDelay() { return N(); } createBufferSource() { return N(); } createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  }
  window.AudioContext = FakeAC; window.webkitAudioContext = FakeAC;
  window.__kinoSfxLog = []; window.__kinoSfxSkip = [];
})();
"""


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    if not shutil.which("ffmpeg"):
        pytest.skip("needs ffmpeg")
    base = tmp_path_factory.mktemp("kino-sfx")
    media, data = base / "media" / "Movies" / "Test Film (2020)", base / "data"
    media.mkdir(parents=True)
    data.mkdir()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24:duration=20", "-f", "lavfi", "-i", "sine=f=440:duration=20",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-c:a", "aac", "-shortest", "-movflags", "+faststart",
                    str(media / "Test Film (2020).mp4")], check=True)
    port = free_port()
    env = {**os.environ, "MEDIA_DIR": str(base / "media"), "DATA_DIR": str(data), "KINO_SECRET": "testsecret", "COOKIE_SECURE": "0", "ASSUME_MOUNTED": "1",
           "ADDON_ALLOW_PRIVATE": "1", "TORBOX_API_KEY": "x", "TORBOX_API": "http://127.0.0.1:7100", "CINEMETA_URL": "http://127.0.0.1:9"}
    # the test admin (test data only), added straight into the throwaway database
    seed = "import sys, time; import app as k\nif not k.db().q(\"SELECT 1 FROM users WHERE username = 'reece'\"):\n" \
           "    k.db().q('INSERT INTO users VALUES (?,?,?,?)', ('reece', k.hash_pw('adminpassword123'), 'admin', time.time()))"
    subprocess.run([sys.executable, "-c", seed], cwd=APP, env=env, check=True, capture_output=True)
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", str(port)], cwd=APP, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{port}"
    for _ in range(60):
        try:
            urllib.request.urlopen(url + "/", timeout=1)
            break
        except Exception:
            time.sleep(0.5)
    else:
        proc.terminate()
        pytest.fail("server did not start")
    yield url
    proc.terminate()
    proc.wait(10)


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as p:
        try:
            b = p.chromium.launch(channel="msedge", headless=True, args=["--autoplay-policy=no-user-gesture-required"])
        except Exception as e:  # pragma: no cover
            pytest.skip(f"needs Edge: {e}")
        yield b
        b.close()


def signed_in(browser, url, **ctx):
    c = browser.new_context(**ctx)
    c.add_init_script(STUB)
    r = c.request
    h = {"X-Kino": "1"}
    assert r.post(url + "/api/admin/login", data={"username": "reece", "password": "adminpassword123"}, headers=h).ok
    if len(r.get(url + "/api/profiles", headers=h).json()["profiles"]) < 1:
        r.post(url + "/api/admin/profiles", data={"name": "Tester"}, headers=h)
    pid = r.get(url + "/api/profiles", headers=h).json()["profiles"][0]["id"]
    assert r.post(url + f"/api/profiles/{pid}/select", headers=h).ok
    lib = {}
    for _ in range(40):
        lib = r.get(url + "/api/library", headers=h).json()
        if lib.get("titles"):
            break
        r.post(url + "/api/admin/rescan", headers=h)
        time.sleep(0.5)
    return c, lib["titles"][0]["id"]


def until(page, js, ms=15000):
    for _ in range(ms // 250):
        if page.evaluate(js):
            return True
        page.wait_for_timeout(250)
    return False


def sounds(page):
    return page.evaluate("window.__kinoSfxLog.map((e) => e.sound)")


def clear(page):
    page.evaluate("window.__kinoSfxLog.length = 0; window.__kinoSfxSkip.length = 0")


def test_desktop_sequence(server, browser):
    # narrow enough for the phone layout, which has the on screen Back button, but driven with a mouse
    c, tid = signed_in(browser, server, viewport={"width": 720, "height": 900})
    pg = c.new_page()
    errors = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "AudioContext" in m.text else None)
    pg.goto(server + "/")
    pg.wait_for_selector(".who-tile[data-pid]", timeout=15000)
    pg.wait_for_timeout(800)
    assert sounds(pg) == [], "no sound on load"
    assert pg.evaluate("window.__kinoAC || 0") == 0, "no AudioContext before the first gesture"
    # picking a profile
    pg.click(".who-tile[data-pid]")
    pg.wait_for_timeout(600)
    assert sounds(pg) == ["select"]
    # the film is put in My List first, so the My List page has a tile for it (Movies and Shows browse Cinemeta, which this test has not got)
    assert c.request.post(server + "/api/mylist", data={"title_id": tid}, headers={"X-Kino": "1"}).ok
    pg.evaluate("location.hash = '#/mylist'")
    pg.wait_for_selector(f'a[href="#/title/{tid}"]', timeout=15000)
    pg.wait_for_timeout(500)
    assert sounds(pg) == ["select"], "the page changing by itself makes no sound"
    clear(pg)

    # open a title with the mouse: the sound comes on mouse down, and the click after it does not add a second one
    pg.click(f'a[href="#/title/{tid}"]')
    pg.wait_for_selector('#listBtn[aria-pressed="true"]', timeout=15000)
    assert sounds(pg) == ["select"]
    pg.wait_for_timeout(300)
    clear(pg)

    # take it out of My List: the remove sound, and the "Removed from My List" message that follows stays quiet
    pg.click("#listBtn")
    pg.wait_for_selector('#listBtn[aria-pressed="false"]', timeout=5000)
    pg.wait_for_timeout(300)
    assert sounds(pg) == ["remove"], pg.evaluate("JSON.stringify(window.__kinoSfxLog)")
    skipped = pg.evaluate("window.__kinoSfxSkip.map((e) => e.action + ':' + e.why)")
    assert "toast-remove:toast-after-action" in skipped
    clear(pg)
    pg.wait_for_timeout(200)

    # and adding it back is a different sound
    pg.click("#listBtn")
    pg.wait_for_selector('#listBtn[aria-pressed="true"]', timeout=5000)
    pg.wait_for_timeout(300)
    assert sounds(pg) == ["success"]
    assert "toast-success:toast-after-action" in pg.evaluate("window.__kinoSfxSkip.map((e) => e.action + ':' + e.why)")
    clear(pg)
    pg.wait_for_timeout(200)

    # back
    pg.click("[data-goback]")
    pg.wait_for_timeout(500)
    assert sounds(pg) == ["back"]

    # the keyboard: Enter on a focused title sounds on key down, once
    clear(pg)
    pg.wait_for_selector(f'a[href="#/title/{tid}"]', timeout=15000)
    pg.focus(f'a[href="#/title/{tid}"]')
    pg.keyboard.press("Enter")
    pg.wait_for_selector("#playMain", timeout=15000)
    assert sounds(pg) == ["select"]
    pg.wait_for_timeout(300)
    clear(pg)

    # start playback: Play sounds once, then nothing while the video plays
    pg.click("#playMain")
    playing = "(() => { const v = document.querySelector('.player video, video'); return !!v && !v.paused && v.currentTime > 0.3; })()"
    for _ in range(60):  # polled from here: wait_for_function would need eval, which Kino's CSP blocks
        if pg.evaluate(playing):
            break
        pg.wait_for_timeout(500)
    assert pg.evaluate(playing), "the video did not start"
    assert sounds(pg) == ["play"]
    clear(pg)
    # things that would make a sound outside the player stay silent while it plays
    pg.evaluate("KinoSound.play('select', { video: true }); KinoSound.play('toast', { video: true })")
    pg.mouse.click(640, 400)
    pg.keyboard.press("ArrowRight")
    pg.wait_for_timeout(500)
    assert sounds(pg) == []
    whys = pg.evaluate("window.__kinoSfxSkip.map((e) => e.why)")
    assert whys and all(w in ("video", "muted") for w in whys), whys
    # but the up next card and an error may, quietly
    pg.evaluate("KinoSound.play('up-next', { video: true })")
    log = pg.evaluate("window.__kinoSfxLog")
    assert [e["sound"] for e in log] == ["upnext"] and log[0]["gain"] <= 0.5
    assert errors == []
    c.close()


def test_tv_held_key(server, browser):
    ua = "Mozilla/5.0 (Linux; Android 12; KinoTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    c, tid = signed_in(browser, server, viewport={"width": 960, "height": 540}, user_agent=ua)
    pg = c.new_page()
    pg.goto(server + "/")
    pg.wait_for_selector(".who-tile[data-pid]", timeout=15000)
    pg.wait_for_timeout(1500)
    assert sounds(pg) == [], "no sound on load, even when the page puts focus somewhere"
    pg.keyboard.press("Enter")  # the remote's OK on the focused profile
    pg.wait_for_timeout(2500)
    assert sounds(pg) == ["select"], sounds(pg)
    clear(pg)

    # by default moving the focus is silent
    for _ in range(5):
        pg.keyboard.press("ArrowDown")
        pg.wait_for_timeout(80)
    assert "focus" not in sounds(pg)

    # turned up (as Reece might when tuning), a held Down key is one tick for the first press and none for the repeats
    pg.evaluate("KinoSound.tune({ focus: 0.5 })")
    pg.keyboard.press("ArrowUp")
    pg.wait_for_timeout(200)
    for _ in range(3):
        pg.keyboard.press("ArrowUp")
        pg.wait_for_timeout(120)
    clear(pg)
    pg.keyboard.down("ArrowDown")
    for _ in range(19):
        pg.wait_for_timeout(35)
        pg.keyboard.down("ArrowDown")  # Playwright marks a second down of a held key as a repeat, like a remote
    pg.keyboard.up("ArrowDown")
    pg.wait_for_timeout(200)
    focus = [s for s in sounds(pg) if s == "focus"]
    assert len(focus) <= 1, sounds(pg)
    skipped = pg.evaluate("window.__kinoSfxSkip.map((e) => e.why)")
    assert "repeat" in skipped or len(focus) <= 1
    # never more than one focus tick per 60 ms, even pressed fast
    clear(pg)
    t0 = time.time()
    for _ in range(10):
        pg.keyboard.press("ArrowUp")
    dt = time.time() - t0
    assert len([s for s in sounds(pg) if s == "focus"]) <= int(dt * 1000 / 60) + 1
    pg.evaluate("KinoSound.tune(null)")
    c.close()


def test_phone_tap(server, browser):
    # a touch sounds when the tap ends (the click), not when the finger goes down, and only once
    c, tid = signed_in(browser, server, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    pg = c.new_page()
    pg.goto(server + "/")
    pg.wait_for_selector(".who-tile[data-pid]", timeout=15000)
    pg.tap(".who-tile[data-pid]")
    pg.wait_for_timeout(600)
    assert sounds(pg) == ["select"]
    pg.evaluate(f"location.hash = '#/title/{tid}'")
    pg.wait_for_selector("#listBtn", timeout=15000)
    pg.wait_for_timeout(300)
    clear(pg)
    want = "remove" if pg.get_attribute("#listBtn", "aria-pressed") == "true" else "success"
    pg.tap("#listBtn")
    pg.wait_for_timeout(600)
    assert sounds(pg) == [want]
    c.close()
