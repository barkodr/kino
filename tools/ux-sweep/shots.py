"""Screenshots every Kino page and state at phone, tablet, laptop, desktop and TV sizes.

    python shots.py OUT [--only iphone,tv] [--pages home,title-series] [--check]

Needs the sweep server from run.sh. Writes OUT/<device>/<page>.png. With --check it also runs
check.js on every page and writes OUT/check.json (see check.py for the summary).
Pictures from /api/img are made up here (coloured posters with the name on them), so no real
image host is called. Titles listed in NO_ART answer 404, to show the missing picture states.
"""
import io
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:" + os.environ.get("UX_PORT", "8650")
HERE = Path(__file__).parent
HDR = {"X-Kino": "1"}
NO_ART = {"tt9000003"}
NO_LOGO = {"tt9000001", "tt9100002"}  # the long names, so the page has to fall back to text
TV_UA = "Mozilla/5.0 (Linux; Android 12; BRAVIA 4K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 KinoAndroid KinoTV"
IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
DEVICES = {
    "iphone": dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=IPHONE_UA),
    "ipad": dict(viewport={"width": 820, "height": 1180}, device_scale_factor=1, is_mobile=True, has_touch=True, user_agent=IPAD_UA),
    "laptop": dict(viewport={"width": 1366, "height": 860}, device_scale_factor=1),
    "desktop": dict(viewport={"width": 1920, "height": 1080}, device_scale_factor=1),
    "tv": dict(viewport={"width": 960, "height": 540}, device_scale_factor=1, user_agent=TV_UA),
    "tv1080": dict(viewport={"width": 1920, "height": 1080}, device_scale_factor=1, user_agent=TV_UA),
}
FONT = None
for f in ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/System/Library/Fonts/Helvetica.ttc", "/Library/Fonts/Arial.ttf"):
    if Path(f).exists():
        FONT = f
        break
_IMG = {}


def fake_image(u):
    """A made up picture for an image address, or None for a missing one"""
    m = re.search(r"(tt\d+)", u)
    tid = m.group(1) if m else "x"
    if tid in NO_ART or "/4/w780" in u:   # every 4th episode still is missing too
        return None
    kind = "logo" if "/logo/" in u else "poster" if "/poster/" in u else "wide"
    if kind == "logo" and tid in NO_LOGO:
        return None
    if (tid, kind) in _IMG:
        return _IMG[(tid, kind)]
    w, h = {"poster": (342, 513), "logo": (600, 180), "wide": (1280, 720)}[kind]
    hue = (int(tid[2:] or 0) * 47) % 360
    im = Image.new("RGBA" if kind == "logo" else "RGB", (w, h), (0, 0, 0, 0) if kind == "logo" else None)
    d = ImageDraw.Draw(im)
    if kind != "logo":
        import colorsys
        for y in range(h):
            r, g, b = colorsys.hsv_to_rgb(hue / 360, 0.6, 0.25 + 0.5 * y / h)
            d.line([(0, y), (w, y)], fill=(int(r * 255), int(g * 255), int(b * 255)))
    font = ImageFont.truetype(FONT, 64 if kind == "logo" else 40) if FONT else None
    if kind != "wide":  # backgrounds stay plain, or the name shows twice behind the logo
        d.text((24, h // 2 - 30), tid, fill=(255, 255, 255, 255), font=font)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    _IMG[(tid, kind)] = buf.getvalue()
    return _IMG[(tid, kind)]


def route_images(ctx):
    def handle(route):
        u = parse_qs(urlparse(route.request.url).query).get("u", [""])[0]
        data = fake_image(u)
        if data is None:
            return route.fulfill(status=404, body="No image")
        route.fulfill(status=200, body=data, content_type="image/png")
    ctx.route(re.compile(r".*/api/img\?.*"), handle)
    # Nothing outside this machine, ever
    ctx.route(re.compile(r"^https?://(?!127\.0\.0\.1|localhost).*"), lambda r: r.abort())


def settle(page, ms=900):
    try:
        page.wait_for_load_state("networkidle", timeout=6000)
    except Exception:
        pass
    page.wait_for_timeout(ms)


def go(page, hash_, ms=900):
    page.evaluate("h => { location.hash = h }", hash_)
    settle(page, ms)


def ids(page):
    lib = page.request.get(BASE + "/api/library", headers=HDR).json()
    out = {}
    for t in lib.get("titles", []):
        out[t.get("name") or t.get("guess_name")] = t["id"]
    return out


def states(dev, ids_):
    """(name, function) pairs. Each function gets the page already signed in on the Reece profile"""
    tv = dev.startswith("tv")
    series = ids_.get("Harbour Lights")
    longs = next((v for k, v in ids_.items() if k.startswith("A Very Long Series")), None)
    longm = next((v for k, v in ids_.items() if k.startswith("The Long Night")), None)
    s = [
        ("profiles", lambda p: go(p, "#/profiles")),
        ("home", lambda p: go(p, "#/home", 1500)),
        ("home-scrolled", lambda p: (go(p, "#/home", 1200), p.mouse.wheel(0, 900), p.wait_for_timeout(700))),
        ("movies", lambda p: go(p, "#/movies", 1200)),
        ("shows", lambda p: go(p, "#/shows", 1200)),
        ("mylist", lambda p: go(p, "#/mylist")),
        ("search-empty", lambda p: go(p, "#/search")),
        ("search-results", lambda p: go(p, "#/search?q=harbour", 1500)),
        ("search-none", lambda p: go(p, "#/search?q=zzqxv", 1500)),
        ("title-movie-long", lambda p: go(p, f"#/title/{longm}", 1500)),
        ("title-movie-noart", lambda p: go(p, f"#/title/{ids_.get('Glass Harbour')}", 1500)),
        ("title-nomatch", lambda p: go(p, f"#/title/{next((v for k, v in ids_.items() if 'Home Video' in (k or '')), '')}", 1500)),
        ("title-series", lambda p: go(p, f"#/title/{series}", 1500)),
        ("title-series-eps", lambda p: (go(p, f"#/title/{series}", 1500), p.mouse.wheel(0, 700), p.wait_for_timeout(700))),
        ("title-series-long", lambda p: go(p, f"#/title/{longs}", 1500)),
        ("history", lambda p: go(p, "#/history")),
        ("alerts", lambda p: go(p, "#/alerts")),
        ("downloads", lambda p: go(p, "#/downloads")),
        ("live", lambda p: go(p, "#/live", 1200)),
        ("settings", lambda p: go(p, "#/settings", 1200)),
        ("settings-scrolled", lambda p: (go(p, "#/settings", 1200), p.mouse.wheel(0, 1200), p.wait_for_timeout(600))),
        ("admin-sync", lambda p: go(p, "#/sync", 1500)),
        ("admin-server", lambda p: go(p, "#/server", 1800)),
        ("admin-health", lambda p: go(p, "#/health", 1500)),
        ("admin-activity", lambda p: go(p, "#/activity", 1500)),
        ("not-found", lambda p: go(p, "#/nope")),
        ("player", play),
        ("player-subs-menu", lambda p: (play(p), click(p, "#pSubs"))),
        ("player-audio-menu", lambda p: (play(p), click(p, "#pAudio"))),
        ("player-speed-menu", lambda p: (play(p), click(p, "#pSpeed"))),
        ("player-end", play_end),
        ("toast", lambda p: (go(p, "#/home", 1000), p.evaluate("document.querySelector('#toast').textContent='A message that is a little longer than usual to see how it wraps'; document.querySelector('#toast').hidden=false; document.querySelector('#toast').classList.add('show')"), p.wait_for_timeout(400))),
    ]
    if not tv:
        s += [
            ("home-light", lambda p: (theme(p, "light"), go(p, "#/home", 1500))),
            ("title-series-light", lambda p: (theme(p, "light"), go(p, f"#/title/{series}", 1500))),
            ("settings-light", lambda p: (theme(p, "light"), go(p, "#/settings", 1200))),
            ("profile-sheet", lambda p: (go(p, "#/home", 1200), click(p, "#tbMore:visible, #avatarBtn:visible"))),
        ]
    if dev in ("laptop", "desktop"):
        s += [
            ("home-hover", lambda p: (go(p, "#/home", 1500), hover(p, "main .row .tile"))),
            ("home-keyboard", lambda p: (go(p, "#/home", 1500), [p.keyboard.press("Tab") for _ in range(6)], p.wait_for_timeout(400))),
        ]
    return s


AXE_RUN = """async () => {
  const r = await axe.run(document, { runOnly: ["wcag2a", "wcag2aa"], resultTypes: ["violations"] });
  return r.violations.map((v) => ({ kind: "axe:" + v.id, el: v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", "), n: v.nodes.length }));
}"""


def find_axe():
    """axe-core is used when it is already on this machine (AXE_JS, or an npx cache). Nothing is downloaded"""
    cands = [os.environ.get("AXE_JS", "")] + sorted(str(p) for p in Path.home().glob(".npm/_npx/*/node_modules/axe-core/axe.min.js"))
    for c in cands:
        if c and Path(c).is_file():
            return Path(c).read_text()
    return None


def theme(p, t):
    """Kino starts dark and only follows the device after a pick, so set the pick the way the Appearance menu does"""
    p.evaluate("t => { try { localStorage.setItem('kino-theme', t) } catch (_) {} document.documentElement.setAttribute('data-theme', t) }", t)


def click(p, sel):
    el = p.locator(sel).first
    try:
        el.click(timeout=3000)
    except Exception as e:
        print("   could not click", sel, str(e).splitlines()[0])
    p.wait_for_timeout(700)


def hover(p, sel):
    try:
        p.locator(sel).first.hover(timeout=3000)
    except Exception as e:
        print("   could not hover", sel, str(e).splitlines()[0])
    p.wait_for_timeout(900)


def play(p):
    i = ids(p).get("Arrival Point")
    go(p, f"#/title/{i}", 1500)
    click(p, "#playMain")
    p.wait_for_timeout(4000)
    # show the controls the way a mouse move or tap does
    p.mouse.move(200, 200)
    p.mouse.move(220, 240)
    p.wait_for_timeout(500)


def play_end(p):
    s = ids(p).get("Harbour Lights")
    go(p, f"#/title/{s}", 1500)
    click(p, "#playMain")
    p.wait_for_timeout(3500)
    p.evaluate("() => { const v = document.querySelector('#video'); if (v && v.duration) v.currentTime = v.duration - 12; }")
    p.wait_for_timeout(4000)


def run(out, only=None, pages=None, check=False):
    out = Path(out)
    js = (HERE / "check.js").read_text() if check else None
    axe = find_axe() if check else None
    print("axe-core:", "found" if axe else "not found, only check.js runs")
    results = {}
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel="msedge", headless=True, args=["--autoplay-policy=no-user-gesture-required"])
        for dev, opts in DEVICES.items():
            if only and dev not in only:
                continue
            ctx = br.new_context(color_scheme="dark", reduced_motion="reduce", bypass_csp=True, **opts)  # bypass_csp lets axe-core in
            route_images(ctx)
            page = ctx.new_page()
            page.goto(BASE + "/")
            settle(page)
            r = page.request
            r.post(BASE + "/api/admin/login", headers=HDR, data={"username": "reece", "password": "adminpassword123"})
            profs = r.get(BASE + "/api/profiles", headers=HDR).json()["profiles"]
            me = next(x for x in profs if x["name"] == "Reece")
            # The profiles page first, before a profile is picked
            (out / dev).mkdir(parents=True, exist_ok=True)
            if not pages or "profiles-first" in pages:
                page.screenshot(path=str(out / dev / "00-profiles-first.png"))
            r.post(BASE + f"/api/profiles/{me['id']}/select", headers=HDR, data={})
            page.goto(BASE + "/#/home")
            settle(page, 1500)
            # "Continue on this device?" shows on every device once another one has played something. It was looked
            # at in the first run, after that it only covers what is under it
            page.add_style_tag(content=".hand { display: none !important; }")
            ids_ = ids(page)
            for n, (name, fn) in enumerate(states(dev, ids_)):
                if pages and name not in pages:
                    continue
                print(dev, name, flush=True)
                try:
                    fn(page)
                except Exception as e:
                    print("   failed:", str(e).splitlines()[0])
                page.screenshot(path=str(out / dev / f"{n + 1:02d}-{name}.png"))
                if js:
                    try:
                        found = page.evaluate(js)
                        if axe:
                            if not page.evaluate("() => !!window.axe"):
                                page.add_script_tag(content=axe)
                            found += page.evaluate(AXE_RUN)
                        results.setdefault(dev, {})[name] = found
                    except Exception as e:
                        results.setdefault(dev, {})[name] = {"error": str(e).splitlines()[0]}
                # leave the player and reset the colour scheme for the next state
                page.evaluate("() => { const c = document.querySelector('#pClose'); const pl = document.querySelector('#player'); if (pl && !pl.hidden && c) c.click(); }")
                theme(page, "dark")
                page.evaluate("() => { const t = document.querySelector('#toast'); if (t) { t.hidden = true; t.classList.remove('show'); }"
                              " const m = document.querySelector('#avatarMenu'); if (m) m.hidden = true; }")
                page.keyboard.press("Escape")
                page.wait_for_timeout(300)
            ctx.close()
        br.close()
    if check:
        (out / "check.json").write_text(json.dumps(results, indent=1))


if __name__ == "__main__":
    a = sys.argv[1:]
    only = a[a.index("--only") + 1].split(",") if "--only" in a else None
    pages = a[a.index("--pages") + 1].split(",") if "--pages" in a else None
    run(a[0], only, pages, "--check" in a)
