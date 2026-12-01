"""Every search field in Kino, at every screen size and in both themes: screenshots and measurements.

    ~/.venvs/kino/bin/python tools/sandbox/search_fields.py                 # own sandbox, all screens, both themes, fails on violations
    ~/.venvs/kino/bin/python tools/sandbox/search_fields.py --url http://127.0.0.1:8282 --only tv,iphone --themes dark --no-fail

Checks per field (search_fields.js): the buttons inside are the field's inner height minus a 4px inset (within 1px) and centred, sit fully
inside the field, never overlap the text or each other, are round (or the field's radius minus the inset), the icon has 3:1 against its
fill and the placeholder 4.5:1, touch and TV targets are 44px, the input text is 14px or more (20 on a 1080p TV), every part has a focus
ring that no scroll box cuts off and that moves nothing, and the page does not scroll sideways.
Writes artifacts/search-fields-<time>/<screen>-<theme>/<field>.png (the field), <field>-page.png and report.json.
"""
import argparse
import contextlib
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from tv import harness  # noqa: E402
from tv.harness import browser, open_screen  # noqa: E402

MEASURE = (HERE / "search_fields.js").read_text()
SCREENS = ["tv", "tv1080", "iphone", "ipad", "laptop", "desktop"]
THEMES = ["dark", "light"]
INSET = 4
TEXT = "harbor"


def add_channels(sb):
    """The sandbox has no Live TV, so the channel search box isn't drawn. A few channels straight into the database (nothing plays them)"""
    import sqlite3
    c = sqlite3.connect(str(sb.data / "kino.db"))
    try:
        c.execute("INSERT INTO iptv_lists (name, url, local, enabled, added, refreshed, count) VALUES ('Test', 'http://127.0.0.1:9/t.m3u', 1, 1, ?, ?, 4)",
                  (time.time(), time.time()))
        lid = c.execute("SELECT max(id) FROM iptv_lists").fetchone()[0]
        for i, (n, g) in enumerate([("Harbor News", "News"), ("Coast Sport", "Sport"), ("Static Kids", "Kids"), ("Glass Movies", "Movies")]):
            # checked now, so the channel check doesn't try them (and mark them dead) during the run
            c.execute("INSERT OR REPLACE INTO channels (id, list_id, name, grp, country, url, rank, ok, checked) VALUES (?, ?, ?, ?, 'uk', 'http://127.0.0.1:9/x.m3u8', ?, 1, ?)",
                      (f"test{i}", lid, n, g, i, time.time()))
        c.commit()
    finally:
        c.close()


def admin(s):
    s.page.evaluate("""() => fetch('/api/admin/login', {method: 'POST', credentials: 'same-origin', headers: {'X-Kino': '1', 'Content-Type': 'application/json'},
        body: JSON.stringify({username: 'reece', password: 'adminpassword123'})}).then((r) => { if (!r.ok) throw new Error('admin login ' + r.status) })""")


def wait(s, sel, timeout=20000):
    s.page.wait_for_selector(sel, state="visible", timeout=timeout)
    s.wait_idle(quiet_ms=400)


def open_search(s):
    s.goto("#/search")
    wait(s, "#sq")


def open_movies(s):
    s.goto("#/movies")
    wait(s, "#q")


def open_live(s):
    s.goto("#/live")
    s.page.wait_for_selector("#lsq, .empty", timeout=20000)
    wait(s, "#lsq", timeout=3000)


def open_fixmatch(s):
    tid = s.page.evaluate("() => fetch('/api/browse?kind=movie&src=lib', {credentials: 'same-origin'}).then((r) => r.json()).then((r) => (r.items || r.titles || [])[0].id)")
    s.goto(f"#/title/{tid}")
    s.page.wait_for_selector("#fixMatch", state="attached", timeout=20000)
    s.page.evaluate("() => document.getElementById('fixMatch').click()")
    wait(s, "#fmq")


def open_media(s):
    s.goto("#/admin/sync")
    wait(s, "#mediaOpen")
    s.page.click("#mediaOpen")
    wait(s, "#mmQ")


def open_icons(s):
    s.goto("#/settings")
    s.page.wait_for_selector("#editMe", state="attached", timeout=20000)
    s.page.evaluate("() => document.getElementById('editMe').click()")
    s.page.wait_for_selector("[data-ibt=movies]", timeout=20000)
    s.page.evaluate("() => document.querySelector('[data-ibt=movies]').click()")
    wait(s, "#ibQ")


# name, input id, how to get there, needs admin
CASES = [
    ("search", "sq", open_search, False),
    ("movies", "q", open_movies, False),
    ("live", "lsq", open_live, False),
    ("fixmatch", "fmq", open_fixmatch, True),
    ("media", "mmQ", open_media, True),
    ("icons", "ibQ", open_icons, False),
]


def type_text(s, iid, text):
    """Puts text in the field like typing does (input events), without the TV keyboard dance"""
    s.page.evaluate("([id, t]) => { const e = document.getElementById(id); e.readOnly = false; e.value = t; e.dispatchEvent(new Event('input', {bubbles: true})); }", [iid, text])
    s.page.wait_for_timeout(250)


def shoot_field(s, iid, path, pad=28):
    box = s.page.evaluate("(id) => { const i = document.getElementById(id); const f = i.closest('.sf, .search, .field, .ip-form, .toolbar') || i;"
                          " const r = f.getBoundingClientRect(); return {x: r.left, y: r.top, w: r.width, h: r.height} }", iid)
    vw, vh = s.page.viewport_size["width"], s.page.viewport_size["height"]
    x, y = max(0, box["x"] - pad), max(0, box["y"] - pad)
    w, h = min(vw - x, box["w"] + 2 * pad), min(vh - y, box["h"] + 2 * pad)
    if w > 4 and h > 4:
        s.page.screenshot(path=str(path), clip={"x": x, "y": y, "width": w, "height": h})


def sweep(url, screens, themes, out, cases=None, br=None):
    report = []
    with (contextlib.nullcontext(br) if br else browser()) as b:
        for scr in screens:
            for theme in themes:
                d = out / f"{scr}-{theme}"
                d.mkdir(parents=True, exist_ok=True)
                with open_screen(url, scr, br=b, name=f"sf-{scr}-{theme}", artifacts=out / "_screens") as s:
                    s.page.evaluate("(t) => localStorage.setItem('kino-theme', t)", theme)
                    admin(s)
                    s.page.reload()   # a goto to another #/page is not a new page load, the theme and admin are read when the app starts
                    s.wait_idle()
                    spec = harness.SCREENS[scr]
                    opts = {"tv": "KinoTV" in spec["ua"], "touch": bool(spec.get("touch")), "inset": INSET}
                    for name, iid, opener, _adm in CASES:
                        if cases and name not in cases:
                            continue
                        row = {"screen": scr, "theme": theme, "field": name}
                        try:
                            try:
                                opener(s)
                            except Exception:  # noqa: BLE001
                                opener(s)   # once more: the first page after the reload can still be busy starting up
                        except Exception as e:  # noqa: BLE001
                            row.update(skipped=f"could not open: {str(e).splitlines()[0][:160]}")
                            report.append(row)
                            continue
                        s.page.evaluate("(id) => document.getElementById(id).scrollIntoView({block: 'center'})", iid)
                        s.page.wait_for_timeout(700)   # sheets slide in
                        shoot_field(s, iid, d / f"{name}-empty.png")
                        type_text(s, iid, TEXT)
                        shoot_field(s, iid, d / f"{name}.png")
                        s.page.screenshot(path=str(d / f"{name}-page.png"))
                        # a key press first, so focus counts as keyboard focus (after a mouse click Chrome draws no :focus-visible ring)
                        s.page.keyboard.press("Shift")
                        m = s.page.evaluate(MEASURE, dict(opts, id=iid))
                        s.page.wait_for_timeout(800)   # measuring stops animations for a moment, a sheet fades in again after
                        if opts["tv"]:
                            # the remote's two stops: the field, then the button
                            s.page.focus(f"#{iid}")
                            s.page.wait_for_timeout(200)
                            shoot_field(s, iid, d / f"{name}-focus-field.png")
                            go = s.page.query_selector(f"#{iid} ~ .sf-btns .sf-go") or s.page.evaluate_handle(
                                "(id) => { const f = document.getElementById(id).closest('form, .search'); return f && f.querySelector('button[type=submit], .search-go') }", iid).as_element()
                            if go:
                                go.focus()
                                s.page.wait_for_timeout(200)
                                shoot_field(s, iid, d / f"{name}-focus-button.png")
                            s.page.evaluate("() => document.activeElement && document.activeElement.blur()")
                        row.update(m)
                        report.append(row)
    return report


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", help="a running sandbox (default: start one)")
    ap.add_argument("--only", help="screens, comma separated: " + ",".join(SCREENS))
    ap.add_argument("--themes", default=",".join(THEMES))
    ap.add_argument("--fields", help="fields, comma separated: " + ",".join(c[0] for c in CASES))
    ap.add_argument("--out", help="folder for the pictures and report.json")
    ap.add_argument("--no-fail", action="store_true", help="exit 0 even with violations (for a before run)")
    a = ap.parse_args()
    out = Path(a.out) if a.out else harness.ARTIFACTS / time.strftime("search-fields-%Y%m%d-%H%M%S")
    out.mkdir(parents=True, exist_ok=True)
    screens = a.only.split(",") if a.only else SCREENS
    themes = a.themes.split(",")
    cases = a.fields.split(",") if a.fields else None
    if a.url:
        report = sweep(a.url, screens, themes, out, cases)
    else:
        from launcher import Sandbox
        with Sandbox() as sb:
            add_channels(sb)
            report = sweep(sb.url, screens, themes, out, cases)
    (out / "report.json").write_text(json.dumps(report, indent=1))
    bad = 0
    for r in report:
        tag = f"{r['screen']:7} {r['theme']:5} {r['field']:9}"
        if r.get("skipped"):
            print(f"{tag} SKIPPED {r['skipped']}")
            continue
        btn = ", ".join(f"{x['name']} {x['w']}x{x['h']}" for x in r.get("buttons", []))
        print(f"{tag} field {round(r['pill']['h'], 1)}px text {r['font']}px placeholder {r['placeholder_contrast']}:1 | {btn}")
        for x in r.get("violations", []):
            print(f"    FAIL {x}")
            bad += 1
    print(f"\n{bad} violation(s). Pictures and report.json in {out}")
    return 1 if bad and not a.no_fail else 0


if __name__ == "__main__":
    sys.exit(main())
