"""Loop check for the Kino Wrapped animations: does any looping animation jump when it starts its next round?

Wrapped only shows up in the first days of a month (the popup) or under the profile menu, and it needs a month of watching. This tool does not
need a server or any of that: it serves app/static from disk into Edge, mounts wrapped.js with a made up month (a Claude style personality card),
then for every looping animation on every slide it pauses all animations, steps that one with the Web Animations API (currentTime) across one
whole round and screenshots the part of the screen it moves. The picture change from the last frame of a round to the first frame of the next
is compared to the usual change between two frames. A cut shows as a big step. Nothing is downloaded or sent anywhere.

Run:
  ~/.venvs/kino/bin/python tools/ux-sweep/wrapped_loop.py OUT_DIR                 # all sizes, a frame strip per animation, exits 1 on a cut
  ~/.venvs/kino/bin/python tools/ux-sweep/wrapped_loop.py OUT_DIR --only tv --slides persona
  APP_DIR=/tmp/base/app ...                                                       # check another copy of app/ (main, for a before run)

Needs the venv with Playwright, numpy, Pillow and Microsoft Edge (channel msedge).
"""
import argparse
import io
import json
import math
import os
import pathlib
import sys

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
APP = pathlib.Path(os.environ.get("APP_DIR") or ROOT / "app")
TV_UA = "Mozilla/5.0 (Linux; Android 12; Chromecast) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 KinoAndroid/5.2 KinoTV"
SIZES = {"iphone": (390, 844), "ipad": (820, 1180), "laptop": (1366, 860), "tv": (960, 540)}
RATIO = 3.0    # a round's last to first frame may change at most this many times the usual frame to frame change
FLOOR = 0.6    # changes under this (mean of 0 to 255 per channel) can't be seen, so they never count as a cut

# A month like the server makes, with a personality card like the one Claude writes (made up, no real person)
DATA = {
    "period": "2026-11", "month": "November", "year": 2026, "name": "Sam", "hours": 41.5, "words": "41 hours 30 minutes", "active_days": 22, "titles": 9,
    "prev": {"pct": 18}, "fun": [{"icon": "plane", "text": "Flying London to Sydney twice"}, {"icon": "pizza", "text": "83 pizzas, eaten slowly"}],
    "top": [{"name": "Paper Harbor", "words": "12 hours", "days": 6, "poster": ""}, {"name": "Night Shift", "words": "8 hours", "days": 4, "poster": ""},
            {"name": "Little Foxes", "words": "5 hours", "days": 3, "poster": ""}],
    "genres": [{"name": "Drama", "pct": 44}, {"name": "Comedy", "pct": 31}, {"name": "Crime", "pct": 25}],
    "weekdays": [{"day": d, "secs": s} for d, s in zip(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"], [9000, 12000, 8000, 15000, 22000, 40000, 33000])],
    "busiest_day": "Saturday", "parts": {"morning": 5, "afternoon": 20, "evening": 55, "night": 20},
    "big_day": {"words": "6 hours", "date": "Sat 14 Nov"}, "sitting": {"words": "3 hours 10 minutes"}, "streak": 5, "binge": {"episodes": 7, "name": "Night Shift"},
    "first": {"name": "Paper Harbor", "date": "1 Nov"}, "last": {"name": "Little Foxes", "date": "30 Nov"}, "rewatch": None, "loved": 3,
    "mix": {"movie": 35, "show": 65}, "movies": 4, "episodes": 38, "devices": [{"name": "TV", "pct": 70}, {"name": "Phone", "pct": 30}],
    "persona": {"title": "The Saturday Night Sleuth", "blurb": "You saved the twistiest stories for the weekend. Saturdays alone were 40,000 seconds of suspects and red herrings.",
                "lines": ["Paper Harbor had you hooked for six separate days", "Seven episodes of Night Shift in one sitting", "Evenings were your prime time, 55% of it"],
                "forecast": "More whodunnits, and maybe a cosy comedy chaser", "source": "claude"},
}

PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="stylesheet" href="/static/wrapped.css"></head><body class="kw-page __TV__"><div id="kwRoot"><div class="kw"><div class="kw-loading"><div class="kw-ring"></div><div class="kw-loadmsg">Opening this Wrapped</div></div></div></div>
<script>__SOUND__</script><script src="/static/wrapped.js"></script><script>window.__DATA = __DATA__; window.__mount = () => { window.__W = KinoWrapped.mount(document.getElementById("kwRoot"), window.__DATA, { tv: __TVB__ }); };</script></body></html>"""
# The "tap to open" screen only comes when sound is on but not yet allowed: a stand in KinoSound that says so
GATE_SOUND = "window.KinoSound = { on: true, state: () => 'suspended', set() {}, wake() {}, play() {}, music: { start() {}, stop() {} } };"


def open_page(br, size, tv=False, reduced=False, gate=False, mount=True):
    w, h = SIZES[size] if isinstance(size, str) else size
    ctx = br.new_context(viewport={"width": w, "height": h}, user_agent=TV_UA if tv else None, reduced_motion="reduce" if reduced else "no-preference")
    page = ctx.new_page()
    html = PAGE.replace("__TV__", "tv" if tv else "").replace("__TVB__", "true" if tv else "false").replace("__DATA__", json.dumps(DATA)).replace("__SOUND__", GATE_SOUND if gate else "")

    def serve(route):
        u = route.request.url.split("?")[0]
        if u.endswith("/w"):
            return route.fulfill(body=html, content_type="text/html")
        p = APP / "static" / u.split("/static/", 1)[-1]
        if "/static/" in u and p.is_file():
            ct = {"css": "text/css", "js": "text/javascript", "svg": "image/svg+xml", "png": "image/png"}.get(p.suffix[1:], "application/octet-stream")
            return route.fulfill(body=p.read_bytes(), content_type=ct)
        return route.fulfill(status=404, body="")
    page.route("http://kino.test/**", serve)
    page.goto("http://kino.test/w")
    if mount:
        page.evaluate("window.__mount()")
    page.wait_for_timeout(150)
    return ctx, page


def show_slide(page, p):
    """Scroll straight to the slide, mark it in view and finish its reveal transitions, so only the looping animations move"""
    return page.evaluate("""(p) => {
      const s = document.querySelector(`.kw-s[data-p="${p}"]`); if (!s) return null;
      const t = document.querySelector('.kw-track'); t.style.scrollBehavior = 'auto'; t.scrollTop = s.offsetTop; s.classList.add('in');
      return true; }""", p)


# Every looping animation now on screen: its name, the element (or pseudo element), timing and the box it paints in
LIST = """(scope) => {
  const vw = innerWidth, vh = innerHeight, cl = (r) => { const x = Math.max(0, r.left), y = Math.max(0, r.top); return { x, y, w: Math.min(vw, r.right) - x, h: Math.min(vh, r.bottom) - y }; };
  document.getAnimations().forEach((a) => { if (!(a instanceof CSSAnimation) && a.playState !== 'finished') a.finish(); });
  const out = [];
  document.getAnimations().forEach((a, i) => {
    if (!(a instanceof CSSAnimation)) return;
    const el = a.effect.target, t = a.effect.getComputedTiming();
    if (t.iterations !== Infinity) return;
    const pe = a.effect.pseudoElement || '';
    let box = el;
    if (pe) box = el;                                   // a pseudo element paints inside (and here, over the edge of) its element
    else if (el.matches('.kw-title .kw-w')) box = el.closest('.kw-title');
    const r = cl(box.getBoundingClientRect());
    if (r.w < 2 || r.h < 2) return;
    if (scope && !(el.closest(scope) || el.matches(scope))) return;
    out.push({ i, name: a.animationName, pe, cls: el.className.baseVal === undefined ? el.className : '', slide: (el.closest('.kw-s') || {}).dataset?.p || '',
               dur: t.duration, delay: a.effect.getTiming().delay, dir: t.direction, ease: a.effect.getKeyframes().map((k) => k.easing).join(' '), box: r });
  });
  window.__anims = document.getAnimations();
  return out; }"""

STEP = """([ids, t, hold]) => {
  const all = window.__anims;
  all.forEach((a) => { a.pause(); if (a instanceof CSSAnimation && !ids.includes(all.indexOf(a))) a.currentTime = hold; });
  ids.forEach((i) => { all[i].currentTime = t; });
  return new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); }"""


def grab(page, box):
    png = page.screenshot(clip={"x": box["x"], "y": box["y"], "width": box["w"], "height": box["h"]}, animations="allow", scale="css")
    return np.asarray(Image.open(io.BytesIO(png)).convert("RGB"), dtype=np.int16)


def diff(a, b):
    return float(np.abs(a - b).mean())


def strip(frames, path, label_every=1):
    """The frames side by side (scaled down) so a person can look at the boundary"""
    hs = [Image.fromarray(f.astype(np.uint8)) for f in frames]
    th = min(160, hs[0].height)
    hs = [im.resize((max(1, int(im.width * th / im.height)), th)) for im in hs]
    out = Image.new("RGB", (sum(im.width for im in hs) + 4 * (len(hs) - 1), th), (255, 0, 0))
    x = 0
    for im in hs:
        out.paste(im, (x, 0))
        x += im.width + 4
    out.save(path)


def check_group(page, g, out_dir=None, tag=""):
    """Step one animation (all its copies on the slide together) through one whole round, frame by frame, and measure the boundary step"""
    dur, delay = g["dur"], g["delay"]
    n = 80 if dur > 4000 else max(8, int(round(dur / 50)))
    dt = dur / n
    # the start of a round, in the animation's own clock (its delay counts, a negative delay starts it part way through)
    tb = delay + dur * math.ceil((dur * 2 - delay) / dur)
    hold = 1000.0
    times = [tb - dur + k * dt for k in range(n + 1)] + [tb + dt]          # one whole round, the boundary at index n, then one frame past it
    frames = []
    for t in times:
        page.evaluate(STEP, [g["ids"], t, hold])
        frames.append(grab(page, g["box"]))
    steps = [diff(frames[k], frames[k + 1]) for k in range(len(frames) - 1)]
    boundary = steps[n - 1]                                                 # last frame of a round to the first frame of the next
    usual = sorted(steps[: n - 1])
    med = usual[len(usual) // 2]
    ok = boundary <= max(FLOOR, RATIO * med)
    if out_dir:
        strip(frames[n - 4: n + 2], out_dir / f"{tag}-boundary.png")         # four frames before the boundary, the boundary, one after
        strip(frames[:: max(1, n // 8)], out_dir / f"{tag}-round.png")     # the whole round in nine frames
    return {"boundary": round(boundary, 3), "median": round(med, 3), "max_other": round(max(usual), 3), "ratio": round(boundary / med, 2) if med else None, "ok": ok, "dt_ms": round(dt, 1)}


def slide_names(page):
    return page.evaluate("[...document.querySelectorAll('.kw-s')].map((s) => s.dataset.p)")


def run(out, only=None, slides=None):
    from playwright.sync_api import sync_playwright
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    results, bad = [], 0
    with sync_playwright() as p:
        br = p.chromium.launch(channel="msedge")
        for size in (only or SIZES):
            tv = size == "tv"
            scenes = []
            ctx, page = open_page(br, size, tv=tv, mount=False)           # the loading screen (before the month arrives)
            scenes.append(("loading", ctx, page, None))
            ctx, page = open_page(br, size, tv=tv, gate=True)              # the tap to open screen
            scenes.append(("gate", ctx, page, ".kw-gate"))
            ctx, page = open_page(br, size, tv=tv)
            names = slide_names(page)
            seen = set()
            for sc, c, pg, scope in scenes:
                for g in group(pg.evaluate(LIST, scope)):
                    results.append(measure(pg, g, out, size, sc, seen))
                c.close()
            for s in names:
                if slides and s not in slides:
                    continue
                show_slide(page, s)
                page.wait_for_timeout(50)
                for g in group(page.evaluate(LIST, f'.kw-s[data-p="{s}"], .kw-next')):
                    r = measure(page, g, out, size, s, seen)
                    if r:
                        results.append(r)
            ctx.close()
        br.close()
    results = [r for r in results if r]
    for r in results:
        bad += not r["ok"]
        print(f"{'ok ' if r['ok'] else 'CUT'} {r['size']:7} {r['where']:9} {r['name']:9} {r['pe'] or r['cls'][:18]:18} {r['dir']:9} boundary {r['boundary']:7.3f}  median {r['median']:6.3f}  ratio {r['ratio']}")
    (out / "loop.json").write_text(json.dumps(results, indent=1))
    print(f"{len(results)} animations checked, {bad} with a cut. Strips in {out}")
    return bad


def group(items):
    """The copies of one animation on a slide (each word of a title) are stepped together and measured over their shared box"""
    gs = {}
    for a in items:
        k = (a["name"], a["pe"], a["slide"], a["delay"] if a["pe"] else 0, a["cls"] if a["pe"] else a["name"])
        if a["name"] in ("kwShine",):
            k = (a["name"], a["slide"])
        if k not in gs:
            gs[k] = {**a, "ids": []}
        g = gs[k]
        g["ids"].append(a["i"])
        b, r = g["box"], a["box"]
        x0, y0, x1, y1 = min(b["x"], r["x"]), min(b["y"], r["y"]), max(b["x"] + b["w"], r["x"] + r["w"]), max(b["y"] + b["h"], r["y"] + r["h"])
        g["box"] = {"x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0}
    return list(gs.values())


def measure(page, g, out, size, where, seen):
    # the same rule on every slide (the drifting glows) is measured once per size, on the first slide that has it, then on the persona slide again
    key = (size, g["name"], g["pe"], g["cls"] if not g["pe"] else "", g["delay"])
    if key in seen and where not in ("persona", "end"):
        return None
    seen.add(key)
    tag = f"{size}-{where}-{g['name']}{g['pe'].replace('::', '-')}"
    r = check_group(page, g, out, tag)
    return {"size": size, "where": where, "name": g["name"], "pe": g["pe"], "cls": g["cls"], "dir": g["dir"], "dur": g["dur"], "copies": len(g["ids"]), **r}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--only", help="sizes: " + ",".join(SIZES))
    ap.add_argument("--slides", help="slide names, like persona,end")
    a = ap.parse_args()
    sys.exit(1 if run(a.out, a.only.split(",") if a.only else None, a.slides.split(",") if a.slides else None) else 0)
