"""Browser TV remote harness for Kino (Playwright, Microsoft Edge so h264 video plays).

    from launcher import Sandbox
    from tv.harness import open_screen

    with Sandbox() as sb, open_screen(sb.url, "tv") as s:
        s.home()
        s.remote.press("Down")
        print(s.focused())
        s.expect_focus_after(["Down"], shelf="Popular Movies", visible=True)
        s.screenshot("after-down")

The same Screen works on the real Android app: android/cdp.py attaches to the WebView and gives a Screen whose remote sends adb key
events (see the README for what only works in one place).
"""
import contextlib
import json
import os
import re
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROBE = (HERE / "probe.js").read_text()
ARTIFACTS = Path(os.environ.get("KINO_SANDBOX_ARTIFACTS", HERE.parent / "artifacts"))

EDGE_UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0")
# The Android app adds these to the WebView's user agent. KinoAndroid alone does nothing in a browser (app.js also needs window.KinoAndroid),
# KinoTV switches on the TV layout and remote navigation
TV_UA = EDGE_UA + " KinoAndroid/5.2 KinoTV"

SCREENS = {
    "tv": {"viewport": (960, 540), "ua": TV_UA},
    "tv1080": {"viewport": (1920, 1080), "ua": TV_UA},
    "iphone": {"viewport": (390, 844), "ua": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
               "mobile": True, "touch": True, "dsf": 3},
    "ipad": {"viewport": (820, 1180), "ua": "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
             "mobile": True, "touch": True, "dsf": 2},
    "laptop": {"viewport": (1366, 860), "ua": EDGE_UA},
    "desktop": {"viewport": (1920, 1080), "ua": EDGE_UA},
}

# What a Google TV remote sends into the WebView. Android turns DPAD keys into ordinary arrow key events in the page (keyCode 19-22 become
# ArrowUp/Down/Left/Right, keyCode 37-40), DPAD_CENTER (23) and ENTER (66) become Enter (13). MainActivity only takes the media keys and
# SEARCH itself (dispatchKeyEvent), and BACK (4) never reaches the page as a key: onBackPressed asks window.kinoBack() and goes back in
# history when that says no. MENU (82) arrives as ContextMenu
KEYS = {"Up": "ArrowUp", "Down": "ArrowDown", "Left": "ArrowLeft", "Right": "ArrowRight", "Enter": "Enter", "OK": "Enter", "Menu": "ContextMenu",
        "PlayPause": "MediaPlayPause"}
ADB_KEYS = {"Up": 19, "Down": 20, "Left": 21, "Right": 22, "Enter": 23, "OK": 23, "Back": 4, "Menu": 82, "PlayPause": 85, "Search": 84}

# Two presses of the same arrow closer than 350 ms count as a held button in app.js (nav), so presses are spaced like a person's
GAP = 0.45


class PlaybackStalled(AssertionError):
    pass


class BrowserRemote:
    """Key presses like the Google TV remote, sent as real (trusted) key events from Playwright"""

    def __init__(self, screen):
        self.s = screen

    def press(self, key, gap=GAP, settle=True):
        page = self.s.page
        self.s.mark(f"press {key}")
        if key == "Back":
            # Exactly what MainActivity.onBackPressed does
            handled = page.evaluate("window.kinoBack ? window.kinoBack() : false")
            if handled is not True:
                page.evaluate("history.length > 1 && history.back()")
        elif key in KEYS:
            page.keyboard.press(KEYS[key])
        else:
            page.keyboard.press(key)
        time.sleep(gap)
        if settle:
            self.s.settle()

    def hold(self, key, ms=1200):
        """A held button: one keydown, then repeats every 50 ms, then keyup (Hold OK to remove on Continue Watching)"""
        k = KEYS.get(key, key)
        self.s.mark(f"hold {key} {ms}ms")
        self.s.page.keyboard.down(k)
        end = time.time() + ms / 1000
        while time.time() < end:
            time.sleep(0.05)
            self.s.page.keyboard.down(k)
        self.s.page.keyboard.up(k)
        time.sleep(GAP)
        self.s.settle()

    def presses(self, keys, gap=GAP):
        for k in keys:
            self.press(k, gap=gap)


class Screen:
    """One page of Kino plus everything the tests need: remote, focus, visibility, loaders, player and artifacts"""

    def __init__(self, page, base_url, name="screen", artifacts=None, remote=None, kind="browser"):
        self.page, self.base, self.name, self.kind = page, base_url.rstrip("/"), name, kind
        self.dir = Path(artifacts or ARTIFACTS) / re.sub(r"[^\w.-]+", "_", name)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.remote = remote or BrowserRemote(self)
        self.console, self.net, self.marks = [], [], []
        self.t0 = time.time()
        self._req = {}   # request -> when it started, for the timings
        self._open = {}  # requests with no answer yet, for wait_idle
        page.on("console", self._on_console)
        page.on("pageerror", lambda e: self.console.append({"t": self.now(), "type": "pageerror", "text": str(e)[:500]}))
        page.on("request", self._on_request)
        page.on("response", lambda resp: self._open.pop(resp.request, None))
        page.on("requestfinished", lambda r: self._on_done(r, None))
        page.on("requestfailed", lambda r: self._on_done(r, r.failure))
        self.install()

    # ---- bookkeeping
    def now(self):
        return round(time.time() - self.t0, 3)

    def mark(self, what):
        self.marks.append({"t": self.now(), "what": what})

    def _on_console(self, m):
        self.console.append({"t": self.now(), "type": m.type, "text": m.text[:500]})

    def _on_request(self, r):
        if "/api/" in r.url or "/static/" not in r.url:
            self._req[r] = self._open[r] = time.time()

    def _on_done(self, r, failure):
        self._open.pop(r, None)
        st = self._req.pop(r, None)
        if st is None:
            return
        path = r.url.replace(self.base, "")
        if path.startswith("/api/img"):
            return  # pictures are noise in the log
        try:
            status = None if failure else r.response().status if r.response() else None
        except Exception:  # noqa: BLE001
            status = None
        self.net.append({"t": round(st - self.t0, 3), "ms": int((time.time() - st) * 1000), "method": r.method, "path": path[:160],
                         "status": status, "failed": failure})

    def install(self):
        """Puts the probe into the page now and into every page loaded later"""
        with contextlib.suppress(Exception):
            self.page.context.add_init_script(PROBE)
        with contextlib.suppress(Exception):
            self.page.evaluate(PROBE)

    def js(self, expr, arg=None):
        self.install_if_gone()
        return self.page.evaluate(expr, arg) if arg is not None else self.page.evaluate(expr)

    def install_if_gone(self):
        if not self.page.evaluate("!!window.__ks"):
            self.page.evaluate(PROBE)

    # ---- navigation
    def pick_profile(self, pid=1):
        """Opens the profile like tapping it on Who's Watching (the profile cookie is tied to the device cookie the first page load sets)"""
        self.page.goto(self.base + "/")
        self.page.evaluate("(p) => fetch(`/api/profiles/${p}/select`, {method: 'POST', headers: {'X-Kino': '1'}, credentials: 'same-origin'})"
                           ".then(r => { if (!r.ok) throw new Error('select ' + r.status) })", pid)

    def goto(self, hash_="#/home", wait=True):
        self.mark(f"goto {hash_}")
        self.page.goto(f"{self.base}/{hash_}")
        self.install_if_gone()
        if wait:
            self.wait_idle()

    def no_wrapped(self):
        """The monthly Kino Wrapped box comes up on Home in the first days of a month and takes the remote's focus, which breaks any walk on
        those days. Marked as seen for this profile before Home is drawn"""
        with contextlib.suppress(Exception):
            self.page.evaluate("""async () => { const h = {'X-Kino': '1', 'Content-Type': 'application/json'};
              const r = await fetch('/api/wrapped', {credentials: 'same-origin'}).then((x) => x.json()).catch(() => ({}));
              if (r && r.popup) await fetch('/api/wrapped/seen', {method: 'POST', headers: h, credentials: 'same-origin',
                body: JSON.stringify({period: r.popup.period, action: 'dismiss'})}); }""")

    def home(self):
        self.no_wrapped()
        self.goto("#/home")
        self.page.wait_for_selector(".shelf .tile", timeout=30000)
        self.wait_idle()
        return self

    def wait_idle(self, quiet_ms=600, timeout=15):
        """Waits for the page to stop asking the server for things (no /api request in flight for quiet_ms)"""
        end = time.time() + timeout
        quiet_since = time.time()
        busy = []
        while time.time() < end:
            # Requests that have been open for over 20 s are long polls or abandoned, they don't count
            busy = [r.url for r, st in list(self._open.items()) if "/api/" in r.url and "/api/img" not in r.url and "/api/playlog" not in r.url
                    and time.time() - st < 20]
            if busy:
                quiet_since = time.time()
            elif time.time() - quiet_since > quiet_ms / 1000:
                break
            self.page.wait_for_timeout(100)
        else:
            self.mark(f"wait_idle gave up after {timeout}s, still open: {busy[:5]}")
        self.settle()

    def settle(self, timeout=2.0):
        """Waits until scrolling (page and the focused row) has stopped moving"""
        end = time.time() + timeout
        last = None
        while time.time() < end:
            cur = self.page.evaluate("() => { const a = document.activeElement; const r = a && a.closest && a.closest('.row, .episodes, .chips');"
                                     " const b = a && a.getBoundingClientRect ? a.getBoundingClientRect() : {left:0, top:0};"
                                     " return [Math.round(scrollY), r ? Math.round(r.scrollLeft) : 0, Math.round(b.left), Math.round(b.top)] }")
            if cur == last:
                return
            last = cur
            self.page.wait_for_timeout(120)

    # ---- focus and visibility
    def focused(self):
        """What has focus: tag, text, shelf, row index, rectangle, scroll, and a visibility report (vis)"""
        return self.js("() => window.__ks.focused()")

    def describe(self, selector):
        return self.js("(s) => { const e = document.querySelector(s); return e ? Object.assign(window.__ks.describe(e), {vis: window.__ks.vis(e)}) : null }", selector)

    def visible_in_viewport(self, selector):
        """True when the element is fully on screen, not cut off by a scroll box, and nothing is on top of it"""
        d = self.describe(selector)
        return bool(d and d["vis"]["fully_visible"])

    def visibility(self, selector=None):
        """The full clipping and occlusion report for a selector, or for the focused element"""
        if selector is None:
            return self.focused().get("vis")
        d = self.describe(selector)
        return d and d["vis"]

    # ---- recording
    def walk(self, keys, name=None, shots=False):
        """Presses keys one by one and records the focus path: what had focus, where it was, scroll positions and visibility after every
        press. Saved as <artifacts>/<screen>/walk-<name>.json"""
        steps = [{"key": None, "t": self.now(), "focus": self.focused()}]
        for i, k in enumerate(keys):
            self.remote.press(k)
            f = self.focused()
            steps.append({"key": k, "t": self.now(), "focus": f})
            if shots:
                self.screenshot(f"{name or 'walk'}-{i + 1:02d}-{k}")
        if name:
            (self.dir / f"walk-{name}.json").write_text(json.dumps(steps, indent=1))
        return steps

    @staticmethod
    def summarize(step):
        f = step["focus"] or {}
        v = f.get("vis") or {}
        return (f"{step['key'] or 'start':6} -> {f.get('sel')} '{(f.get('text') or '')[:40]}' shelf={f.get('shelf')!r} idx={f.get('index_in_row')} "
                f"y={f.get('scroll', {}).get('y')} visible={v.get('fraction')} cut={v.get('viewport_cut')} clipped={len(v.get('clipped_by') or [])} "
                f"covered={[o['by'] for o in v.get('occluded_by') or []]}")

    def expect_focus_after(self, keys, selector=None, text=None, shelf=None, visible=True, name=None):
        """The spatial navigation check: after pressing keys, focus must be on selector (CSS, matched with el.matches) and/or contain text
        and/or be in the shelf with that title, and (visible=True) be fully on screen. Fails with the whole walk in the message"""
        steps = self.walk(keys, name=name)
        f = steps[-1]["focus"]
        problems = []
        if selector and not self.js("(s) => !!(document.activeElement && document.activeElement.matches(s))", selector):
            problems.append(f"focus isn't on {selector}")
        if text and text.lower() not in (f.get("text") or "").lower():
            problems.append(f"focused text {f.get('text')!r} doesn't contain {text!r}")
        if shelf and (f.get("shelf") or "").lower() != shelf.lower() and shelf.lower() not in (f.get("shelf") or "").lower():
            problems.append(f"focus is in shelf {f.get('shelf')!r}, not {shelf!r}")
        if visible and not (f.get("vis") or {}).get("fully_visible"):
            v = f.get("vis") or {}
            problems.append(f"focused element isn't fully visible: fraction={v.get('fraction')} viewport_cut={v.get('viewport_cut')} "
                            f"clipped_by={v.get('clipped_by')} occluded_by={v.get('occluded_by')}")
        if problems:
            shot = self.screenshot(f"fail-{name or 'focus'}")
            raise AssertionError("; ".join(problems) + "\nwalk:\n" + "\n".join(self.summarize(s) for s in steps) + f"\nscreenshot: {shot}")
        return steps

    def screenshot(self, name):
        p = self.dir / f"{re.sub(r'[^\w.-]+', '_', name)}.png"
        self.page.screenshot(path=str(p))
        return str(p)

    # ---- loaders and player
    def loaders(self):
        """Every change of a loading screen, spinner, message or overlay since the page loaded: {t, name, shown, text}"""
        return self.js("() => window.__ks.loaders")

    def loader_timeline(self, since=0.0):
        """The loader changes as readable lines, for reports"""
        out = []
        for x in self.loaders():
            if x["t"] < since or x["name"] in ("toast",) and not x["shown"]:
                continue
            out.append(f"{x['t']:7.2f}s {x['name']:15} {'SHOW' if x['shown'] else 'hide'} {x['text'] or ''}")
        return out

    def video_state(self):
        return self.js("() => { const v = document.getElementById('video'); return v ? {ct: v.currentTime, rs: v.readyState, paused: v.paused, "
                       "ended: v.ended, err: v.error && v.error.code, src: v.currentSrc} : null }")

    def wait_for_playback(self, seconds=3.0, timeout=60.0, name="playback"):
        """Waits until the web player's video has really played `seconds` of video (currentTime moving forward while not paused).
        Fails with a dump: loader timeline, video samples and events, console errors, /api calls with timings"""
        end = time.time() + timeout
        start_ct = None
        while time.time() < end:
            s = self.video_state()
            if s and s["rs"] >= 2 and not s["paused"] and not s["err"]:
                if start_ct is None:
                    start_ct = s["ct"]
                elif s["ct"] - start_ct >= seconds:
                    self.mark(f"played {seconds}s from {start_ct:.1f}")
                    return {"from": start_ct, "to": s["ct"], "after": self.now()}
            self.page.wait_for_timeout(250)
        raise PlaybackStalled(self.diagnostics(f"no {seconds}s of playback within {timeout}s", name))

    def diagnostics(self, why, name="diag", extra=None):
        d = {"why": why, "screen": self.name, "at": self.now(), "hash": self.page.url, "loader_timeline": self.loader_timeline(),
             "video_events": self.js("() => window.__ks.vevents"), "video_samples": self.js("() => window.__ks.video.slice(-40)"),
             "console_errors": [c for c in self.console if c["type"] in ("error", "pageerror", "warning")][-40:],
             "handoff_log": [c["text"] for c in self.console if "kino handoff" in c["text"]][-40:],
             "api_calls": self.net[-80:], "marks": self.marks[-40:], "focused": self.focused()}
        if extra:
            d.update(extra)
        p = self.dir / f"{name}-diagnostics.json"
        p.write_text(json.dumps(d, indent=1, default=str))
        shot = self.screenshot(f"{name}-diagnostics")
        lines = [f"{why}", f"  screenshot: {shot}", f"  full dump: {p}", "  loader timeline:"] + ["    " + x for x in d["loader_timeline"][-25:]]
        lines += ["  video events:"] + [f"    {e['t']:7.2f}s {e['ev']} ct={e['ct']} {e['src']}" for e in d["video_events"][-15:]]
        lines += ["  api calls:"] + [f"    {c['t']:7.2f}s +{c['ms']}ms {c['method']} {c['path']} -> {c['status'] or c['failed']}" for c in d["api_calls"][-25:]]
        lines += ["  console errors:"] + [f"    {c['t']:7.2f}s {c['text'][:200]}" for c in d["console_errors"][-10:]]
        return "\n".join(lines)

    def save_report(self, name, data):
        p = self.dir / f"{name}.json"
        p.write_text(json.dumps(data, indent=1, default=str))
        return str(p)


@contextlib.contextmanager
def browser(headless=None):
    from playwright.sync_api import sync_playwright
    headless = os.environ.get("KINO_SANDBOX_HEADED", "0") != "1" if headless is None else headless
    with sync_playwright() as pw:
        try:
            b = pw.chromium.launch(channel=os.environ.get("KINO_SANDBOX_CHANNEL", "msedge"), headless=headless,
                                   args=["--autoplay-policy=no-user-gesture-required"])
        except Exception as e:  # noqa: BLE001
            raise SystemExit(f"Couldn't start Microsoft Edge for Playwright ({e}). Bundled Chromium can't play h264, so Edge is needed. "
                             "Set KINO_SANDBOX_CHANNEL=chromium to use it anyway (video won't play).")
        try:
            yield b
        finally:
            b.close()


# A stand in for YouTube's embedded player: it tells the page it is playing, the way the real one does through postMessage, so card and
# background trailers behave like on a TV with internet (the card grows after the start-up wait)
FAKE_YT = """<!doctype html><html><body style="margin:0;background:#1d3557;color:#fff;font:bold 6vw sans-serif;display:grid;place-items:center;height:100vh">
FAKE TRAILER<script>
const send = (o) => parent.postMessage(JSON.stringify(o), "*");
addEventListener("message", (e) => { let d; try { d = JSON.parse(e.data); } catch (_) { return; }
  if (d.event === "listening") setTimeout(() => { send({event: "onReady", info: null}); send({event: "infoDelivery", info: {playerState: 1, muted: false}});
    send({event: "onStateChange", info: 1}); }, 400); });
</script></body></html>"""

# A weak TV stick (Chromecast with Google TV class: 4 cores, 2 GB). app.js turns card trailers off for these (WEAK)
WEAK_JS = "Object.defineProperty(navigator, 'hardwareConcurrency', {get: () => 4}); Object.defineProperty(navigator, 'deviceMemory', {get: () => 2});"


@contextlib.contextmanager
def open_screen(base_url, screen="tv", profile=1, name=None, artifacts=None, br=None, online=False, trailers=True, weak=False):
    """A page of Kino with a profile open, on one of SCREENS (tv, tv1080, iphone, ipad, laptop, desktop). Only this machine is reachable unless
    online=True. trailers=True answers YouTube with a fake player (cards grow like on a real TV), weak=True reports a 4 core 2 GB device"""
    spec = SCREENS[screen]
    with (contextlib.nullcontext(br) if br else browser()) as b:
        ctx = b.new_context(viewport={"width": spec["viewport"][0], "height": spec["viewport"][1]}, user_agent=spec["ua"],
                            device_scale_factor=spec.get("dsf", 1), is_mobile=spec.get("mobile", False), has_touch=spec.get("touch", False))
        if weak:
            ctx.add_init_script(WEAK_JS)
        if not online:
            def route(r):
                url = r.request.url
                if trailers and url.startswith("https://www.youtube-nocookie.com/embed/"):
                    return r.fulfill(status=200, content_type="text/html", body=FAKE_YT)
                host = re.match(r"^\w+://([^/:]+)", url)
                if host and host.group(1) not in ("127.0.0.1", "localhost"):
                    return r.abort()
                return r.continue_()
            ctx.route("**/*", route)
        page = ctx.new_page()
        s = Screen(page, base_url, name=name or screen, artifacts=artifacts)
        if profile:
            s.pick_profile(profile)
        try:
            yield s
        finally:
            with contextlib.suppress(Exception):
                (s.dir / "console.json").write_text(json.dumps(s.console[-300:], indent=1))
                (s.dir / "api-calls.json").write_text(json.dumps(s.net[-400:], indent=1))
            ctx.close()
