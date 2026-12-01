"""(g) TV Home rows, after the kino-tv-rows fixes. Reported on Google TV: Down from the big New Episodes row took two presses and the row below
stayed cut off, the New Episodes cards were far too big, Continue Watching cards had no show name.

What is checked, at 960x540 (what the Google TV WebView reports) and 1920x1080, with and without card trailers, with a slow CPU and with a
held button:
- Down through EVERY Home row and Up back again: one press per row, focus on a card of the next row, the card nearest across to the card you
  were on (measured at its resting size, row memory allowed, see shelfTarget in app.js), the card and the row title fully on screen inside
  the 5% safe margin, one scroll movement per press (no second jump, nothing moving after it has settled)
- a card grown by its trailer: Down and Up still land on the card under its resting place (it went to the second card before)
- Back from the player: focus comes back to the card, and Down goes to the row below in one press (it went to the hero first)
- New Episodes and Continue Watching cards: same height, at least 3 cards in view at 960x540 and 4 at 1920x1080, focus zoom at most 1.1
- names: every New Episodes and Continue Watching card shows a non-empty name, also when the data has an empty, missing, id-like or very long
  name, no picture, or a white picture, with a readable size and AA contrast measured on the screen
"""
import io
import json
import re
import time

import pytest
from PIL import Image

from tv.harness import open_screen

# Records every focus change and every frame the page scrolled, with times, so a test can tell one movement from two
REC = r"""() => {
  if (window.__rows) return;
  const R = window.__rows = {ev: [], t0: performance.now()};
  const t = () => Math.round(performance.now() - R.t0);
  document.addEventListener('focusin', (e) => { const b = e.target.getBoundingClientRect(); R.ev.push({t: t(), k: 'focus', w: Math.round(b.width), h: Math.round(b.height),
    on: b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth, shelf: (e.target.closest('.shelf') || {getAttribute: () => null}).getAttribute('aria-label')}); });
  let ly = scrollY;
  const fr = () => { if (scrollY !== ly) { R.ev.push({t: t(), k: 'scroll', y: Math.round(scrollY), dir: Math.sign(scrollY - ly)}); ly = scrollY; } requestAnimationFrame(fr); };
  requestAnimationFrame(fr);
}"""

# Shelves with cards the remote can reach, and for the focused card: its row, the cards of that row that are in view and the row title
STATE = r"""() => {
  const a = document.activeElement, vh = innerHeight;
  const shelves = Array.from(document.querySelectorAll('.shelf')).filter((s) => s.getBoundingClientRect().height > 2 && s.querySelector('.row a.tile, .row a.fresh-card'));
  const sh = a && a.closest && a.closest('.shelf'), row = a && a.closest && a.closest('.row');
  const r = a.getBoundingClientRect(), h = sh && sh.querySelector('h2'), hb = h ? h.getBoundingClientRect() : null;
  const side = document.getElementById('side'), sideR = side ? side.getBoundingClientRect().right : 0;
  const cards = row ? Array.from(row.querySelectorAll('a.tile, a.fresh-card')).map((c) => { const b = c.getBoundingClientRect(); return {l: b.left, r: b.right, w: b.width}; }) : [];
  return {shelves: shelves.map((s) => s.getAttribute('aria-label')), shelf: sh ? sh.getAttribute('aria-label') : null, idx: sh ? shelves.indexOf(sh) : -1,
          card: row ? Array.from(row.querySelectorAll('a.tile, a.fresh-card')).indexOf(a) : -1, cls: a.className || '', in_hero: !!(a.closest && a.closest('.hero')),
          rect: {l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height}, head: hb ? {t: hb.top, b: hb.bottom} : null,
          cards: cards.filter((c) => Math.min(c.r, innerWidth) - Math.max(c.l, sideR, 0) >= c.w * 0.6), vh, vw: innerWidth, y: scrollY,
          maxy: document.documentElement.scrollHeight - vh};
}"""


def home(s):
    s.home()  # (marks the monthly Kino Wrapped box as seen first, it would take the focus in the first days of a month)
    time.sleep(1.5)
    if s.js("() => !!document.querySelector('.sheet-wrap')"):
        s.remote.press("Back")
    return s


def events(s):
    return s.js("() => window.__rows.ev.splice(0)")


def movements(ev):
    """Scroll frames grouped into movements: a pause of over 200 ms, or a change of direction, starts a new one"""
    out = []
    for e in ev:
        if e["k"] != "scroll":
            continue
        if out and e["dir"] == out[-1]["dir"] and e["t"] - out[-1]["t1"] <= 200:
            out[-1].update(t1=e["t"], to=e["y"])
        else:
            out.append({"dir": e["dir"], "t0": e["t"], "t1": e["t"], "to": e["y"]})
    return out


def to_first_shelf(s):
    for _ in range(4):
        if s.js(STATE)["idx"] >= 0:
            return
        s.remote.press("Down")
    raise AssertionError(f"never reached the first row: {s.js(STATE)}")


def check_move(s, before, after, ev, want_idx, problems, where):
    """One press: next row, a card nearest across, fully on screen inside the safe margins, one movement and settled"""
    vh = after["vh"]
    safe = round(vh * 0.05)
    if after["idx"] != want_idx:
        problems.append(f"{where}: went to row {after['idx']} {after['shelf']!r}, wanted row {want_idx}")
        return
    if "tile" not in after["cls"] and "fresh-card" not in after["cls"]:
        problems.append(f"{where}: focus is not on a card ({after['cls']})")
    ref = (before["rect"]["l"] + before["rect"]["r"]) / 2
    mids = [(c["l"] + c["r"]) / 2 for c in after["cards"]]
    mine = (after["rect"]["l"] + after["rect"]["r"]) / 2
    if mids and abs(mine - ref) > min(abs(m - ref) for m in mids) + after["rect"]["w"] / 2 + 1:
        problems.append(f"{where}: landed on card {after['card']} (middle {mine:.0f}), a card in view is nearer to {ref:.0f}: {[round(m) for m in mids]}")
    v = s.focused().get("vis") or {}
    if not v.get("fully_visible"):
        problems.append(f"{where}: card not fully visible {v.get('fraction')} cut {v.get('viewport_cut')} covered {v.get('occluded_by')}")
    r, h = after["rect"], after["head"]
    if h and (h["t"] < 0 or h["b"] > vh):
        problems.append(f"{where}: row title cut off {h}")
    top = min(h["t"] if h else r["t"], r["t"])
    at_end = after["y"] >= after["maxy"] - 2
    if top < safe - 3 or r["b"] > vh - safe + 3:
        problems.append(f"{where}: outside the {safe}px safe margin, top {top:.0f} bottom {r['b']:.0f} of {vh}")
    elif not at_end and abs(top - safe) > 4 and after["y"] > 2:
        problems.append(f"{where}: row title at {top:.0f}, not at the usual {safe}px")
    m = movements(ev)
    if len(m) > 1:
        problems.append(f"{where}: {len(m)} scroll movements {m}")
    zero = [e for e in ev if e["k"] == "focus" and (e["w"] <= 2 or e["h"] <= 2)]
    if zero:
        problems.append(f"{where}: focus went to something without a size {zero}")


def wait_still(s, ms=600):
    y0 = s.js("() => scrollY")
    time.sleep(ms / 1000)
    return s.js("() => scrollY") == y0


VARIANTS = [("tv", True, 1), ("tv", False, 1), ("tv", True, 6), ("tv1080", True, 1), ("tv1080", False, 1)]


@pytest.mark.parametrize("screen,weak,cpu", VARIANTS, ids=["tv-weak", "tv-trailers", "tv-weak-cpu6x", "tv1080-weak", "tv1080-trailers"])
def test_down_and_up_through_every_row(sandbox, br, record, screen, weak, cpu):
    with open_screen(sandbox.url, screen, br=br, name=f"g-rows-{screen}-{'weak' if weak else 'trailers'}-cpu{cpu}", weak=weak) as s:
        home(s)
        cdp = s.page.context.new_cdp_session(s.page)
        to_first_shelf(s)
        s.js(REC)
        if cpu > 1:
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": cpu})
        problems, walk = [], []
        try:
            st = s.js(STATE)
            n = len(st["shelves"])
            assert n >= 5, st["shelves"]
            for key, step in (("Down", 1), ("Up", -1)):
                for _ in range(n - 1):
                    if not weak and st["idx"] < 3:
                        time.sleep(6)  # rest on the card long enough for its trailer to grow
                        st = s.js(STATE)
                    events(s)
                    s.remote.press(key)
                    time.sleep(0.5)
                    s.settle()
                    still = wait_still(s)
                    after = s.js(STATE)
                    ev = events(s)
                    where = f"{key} from {st['shelf']!r} card {st['card']}"
                    walk.append(f"{where} -> {after['shelf']!r} card {after['card']} head {after['head']} y {after['y']:.0f}")
                    check_move(s, st, after, ev, st["idx"] + step, problems, where)
                    if not still:
                        problems.append(f"{where}: the page was still moving after it settled")
                    if after["idx"] != st["idx"] + step:
                        s.screenshot(f"fail-{key}-{st['idx']}")
                        break
                    st = after
            # And Up from the first row goes into the hero at the top
            s.remote.press("Up")
            s.settle()
            last = s.js(STATE)
            if not last["in_hero"]:
                problems.append(f"Up from the first row went to {last['cls']!r} {last['shelf']!r}, not the hero")
        finally:
            if cpu > 1:
                cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
        record.update(rows=n, walk=walk, problems=problems)
        assert not problems, "\n".join(problems + ["walk:"] + walk)


@pytest.mark.parametrize("screen", ["tv", "tv1080"])
def test_held_down_and_up(sandbox, br, record, screen):
    """A held button (key repeat every 40 ms, CPU 4x slower): focus only ever steps one row at a time onto cards with a size, and when the
    button is let go the card it stopped on is fully on screen with its row title, and nothing moves after that"""
    with open_screen(sandbox.url, screen, br=br, name=f"g-held-{screen}", weak=True) as s:
        home(s)
        to_first_shelf(s)
        s.js(REC)
        cdp = s.page.context.new_cdp_session(s.page)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        problems = []
        try:
            for key in ("ArrowDown", "ArrowUp"):
                st = s.js(STATE)
                events(s)
                s.page.keyboard.down(key)
                for _ in range(30):
                    time.sleep(0.04)
                    s.page.keyboard.down(key)
                s.page.keyboard.up(key)
                time.sleep(0.6)
                s.settle()
                still = wait_still(s, 800)
                after = s.js(STATE)
                ev = events(s)
                focus = [e for e in ev if e["k"] == "focus"]
                idxs = [st["shelf"]] + [e["shelf"] for e in focus]
                order = [st["shelves"].index(x) if x in st["shelves"] else -1 for x in idxs]
                steps = [b - a for a, b in zip(order, order[1:])]
                want = 1 if key == "ArrowDown" else -1
                if any(x != want for x in steps):
                    problems.append(f"{key} held: rows went {order}")
                if any(e["w"] <= 2 or e["h"] <= 2 for e in focus):
                    problems.append(f"{key} held: focus on something without a size")
                if len(focus) < 2:
                    problems.append(f"{key} held: only {len(focus)} moves")
                v = s.focused().get("vis") or {}
                if not v.get("fully_visible"):
                    problems.append(f"{key} held: stopped on a card that isn't fully visible {v.get('fraction')} {v.get('viewport_cut')}")
                if after["head"] and (after["head"]["t"] < 0 or after["head"]["b"] > after["vh"]):
                    problems.append(f"{key} held: row title cut off {after['head']}")
                if not still:
                    problems.append(f"{key} held: still moving after it settled")
                record[key] = {"rows": order, "ended": after["shelf"]}
        finally:
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
        assert not problems, "\n".join(problems)


def test_grown_card_down_and_up(sandbox, br, record):
    """A poster card grown by its trailer (fake YouTube): Down lands on the card in the next row under where the card sits at rest, and Up
    from there comes back to it. Before the fix Down went one card too far right (the grown card's middle)"""
    with open_screen(sandbox.url, "tv", br=br, name="g-grown-card", weak=False) as s:
        home(s)
        to_first_shelf(s)
        for _ in range(6):
            st = s.js(STATE)
            if st["shelf"] and st["shelf"].startswith("Top Picks"):
                break
            s.remote.press("Down")
        s.remote.press("Right")
        rest = s.js(STATE)
        for _ in range(30):
            time.sleep(0.5)
            grown = s.js(STATE)
            if "tile-open" in grown["cls"]:
                break
        time.sleep(0.6)  # let it finish growing
        record["grown"] = "tile-open" in grown["cls"]
        assert "tile-open" in grown["cls"], f"the card didn't grow, can't check: {grown['cls']}"
        s.remote.press("Down")
        s.settle()
        below = s.js(STATE)
        ref = (rest["rect"]["l"] + rest["rect"]["r"]) / 2
        mids = [(c["l"] + c["r"]) / 2 for c in below["cards"]]
        mine = (below["rect"]["l"] + below["rect"]["r"]) / 2
        record.update(rest_middle=ref, landed=below["card"], landed_middle=mine, row_middles=mids)
        assert below["idx"] == rest["idx"] + 1, below
        assert abs(mine - ref) <= min(abs(m - ref) for m in mids) + 1, f"landed on card {below['card']} at {mine:.0f}, the card at rest was at {ref:.0f}: {mids}"
        s.remote.press("Up")
        s.settle()
        back = s.js(STATE)
        record["up_card"] = back["card"]
        assert back["idx"] == rest["idx"] and back["card"] == rest["card"], f"Up came back to card {back['card']} of {back['shelf']!r}, not {rest['card']}"


def test_back_from_player_keeps_the_card(fresh_sandbox, br, record):
    """Play from a New Episodes card, Back out of the player: the card has focus again and ONE Down goes to Continue Watching. Before the fix
    focus was lost, the first Down went to the hero's Play button at the top, the second came back to New Episodes"""
    with open_screen(fresh_sandbox.url, "tv", br=br, name="g-back-from-player", weak=True) as s:
        home(s)
        to_first_shelf(s)
        st = s.js(STATE)
        assert st["shelf"].startswith("New Episodes"), st
        s.remote.press("Enter", settle=False)
        s.page.wait_for_function("() => !document.getElementById('player').hidden", timeout=30000)
        time.sleep(4)
        s.remote.press("Back")
        time.sleep(3)
        s.settle()
        back = s.js(STATE)
        record["after_back"] = {"shelf": back["shelf"], "card": back["card"], "cls": back["cls"]}
        s.remote.press("Down")
        s.settle()
        down = s.js(STATE)
        record["after_down"] = {"shelf": down["shelf"], "card": down["card"]}
        assert back["shelf"] == st["shelf"] and back["card"] == st["card"], f"focus after Back: {record['after_back']}"
        assert down["shelf"] and down["shelf"].startswith("Continue Watching"), f"one Down after Back went to {record['after_down']}"
        assert s.focused()["vis"]["fully_visible"]


def test_page_loaded_again_behind_the_player_keeps_the_card(sandbox, br, record):
    """The real app (emulator, 1 Dec): the native player covers the page, the app loads the page again behind it, and Back came to a fresh Home
    with the remote on the hero's Play button. Here: the page goes out of sight on a Continue Watching card, is loaded again, and the remote
    has to be back on that card with the row in view"""
    with open_screen(sandbox.url, "tv", br=br, name="g-reload-behind-player", weak=True) as s:
        home(s)
        to_first_shelf(s)
        s.remote.press("Down")
        s.remote.press("Right")
        st = s.js(STATE)
        assert st["shelf"].startswith("Continue Watching") and st["card"] == 1, st
        # What Android does when another activity covers the WebView: the page becomes hidden
        s.js("() => { Object.defineProperty(document, 'hidden', {configurable: true, get: () => true}); document.dispatchEvent(new Event('visibilitychange')) }")
        s.page.reload()
        s.install_if_gone()
        s.page.wait_for_selector(".shelf .tile", timeout=30000)
        time.sleep(4)
        s.settle()
        back = s.js(STATE)
        record["after_reload"] = {"shelf": back["shelf"], "card": back["card"], "cls": back["cls"], "in_hero": back["in_hero"]}
        assert back["shelf"] == st["shelf"] and back["card"] == st["card"], f"focus after the page loaded again: {record['after_reload']}"
        assert s.focused()["vis"]["fully_visible"], s.focused()["vis"]


SIZES = r"""() => {
  const card = (sel) => { const c = document.querySelector(sel); if (!c) return null; const a = c.querySelector('.art') || c; const r = c.getBoundingClientRect();
    const side = document.getElementById('side'), sr = side ? side.getBoundingClientRect().right : 0;
    const all = Array.from(c.parentElement.children).filter((x) => x.matches('a')); const full = all.filter((x) => { const b = x.getBoundingClientRect(); return b.left >= sr - 1 && b.right <= innerWidth + 1; }).length;
    return {w: Math.round(r.width), h: Math.round(r.height), art_h: Math.round(a.getBoundingClientRect().height), in_view: full, count: all.length}; };
  return {fresh: card('.shelf.fresh a.fresh-card'), cont: card(".shelf[aria-label^='Continue Watching'] a.tile"), vh: innerHeight};
}"""


@pytest.mark.parametrize("screen", ["tv", "tv1080"])
def test_new_episodes_and_continue_sizes(sandbox, br, record, screen):
    with open_screen(sandbox.url, screen, br=br, name=f"g-sizes-{screen}", weak=True) as s:
        home(s)
        z = s.js(SIZES)
        record.update(z)
        f, c = z["fresh"], z["cont"]
        assert f and c, z
        assert f["h"] <= c["h"] + 1, f"New Episodes card {f['h']}px tall, Continue Watching {c['h']}px"
        assert abs(f["h"] - c["h"]) <= 1 and abs(f["w"] - c["w"]) <= 1, f"the two rows differ: {f} vs {c}"
        want = 3 if screen == "tv" else 4
        assert f["in_view"] >= min(want, f["count"]) and c["in_view"] >= min(want, c["count"]), f"cards fully in view: New Episodes {f['in_view']}, Continue Watching {c['in_view']}, want {want}"
        # Focus zoom: the picture of the focused card is at most 1.1 times its resting size
        to_first_shelf(s)
        time.sleep(0.5)
        # (against the card next to it, at rest: a 1080p screen has an html zoom of 1.2 on everything)
        zoom = s.js("() => { const c = document.activeElement, n = c.nextElementSibling; const a = (x) => (x.querySelector('.art') || x).getBoundingClientRect().height;"
                    " return a(c) / a(n) }")
        record["focus_zoom"] = round(zoom, 3)
        assert zoom <= 1.1 + 1e-3, f"focused card zoom {zoom:.3f}"
        record["screenshot"] = s.screenshot("new-episodes-focused")


WHITE = Image.new("RGB", (640, 360), (255, 255, 255))
_buf = io.BytesIO()
WHITE.save(_buf, "PNG")
WHITE_PNG = _buf.getvalue()
LONG = "The Extraordinarily Long Named Show About Everything That Happened In The Little Town By The Sea Over Many Many Years"


def odd_cards(data):
    """Feeds Home cards with names and pictures that real data has: empty, missing, an id, very long, a file name only, no picture, white"""
    for sh in data["shelves"]:
        items = sh["items"]
        if not items:
            continue
        base = items[0]
        odd = [
            {"name": "", "background": None, "thumbnail": None},
            {"name": None},
            {"name": "tt0999999:2:4"},
            {"name": LONG},
            {"name": "", "file_name": "Some.Odd.Show.S01E02.1080p.WEB.mkv"},
            {"name": "White Banner", "background": "https://images.metahub.space/background/medium/ttWHITE/img", "thumbnail": "https://images.metahub.space/background/medium/ttWHITE/img"},
        ]
        if sh.get("style") in ("continue", "fresh"):
            sh["items"] = [{**base, **o, "id": base.get("id"), "file_id": base.get("file_id")} for o in odd] + items
    return data


CAPS = r"""(sel) => Array.from(document.querySelectorAll(sel)).map((card, i) => {
  card.scrollIntoView({block: 'center', inline: 'center'});
  const el = card.querySelector('.tvc-name'), sub = card.querySelector('.tvc-sub');
  if (!el) return {i, missing: true};
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el), v = window.__ks.vis(el);
  return {i, text: el.textContent.trim(), sub: sub ? sub.textContent.trim() : '', label: card.getAttribute('aria-label') || '', fraction: v.fraction,
          opacity: Number(cs.opacity), visibility: cs.visibility, display: cs.display, size: parseFloat(cs.fontSize), color: cs.color, rect: [r.left, r.top, r.width, r.height]};
})"""


def lum(rgb):
    def ch(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2])


@pytest.mark.parametrize("screen", ["tv", "tv1080"])
def test_names_always_on_the_cards(sandbox, br, record, screen):
    with open_screen(sandbox.url, screen, br=br, name=f"g-names-{screen}", weak=True) as s:
        def feed(route):
            resp = route.fetch()
            route.fulfill(response=resp, body=json.dumps(odd_cards(resp.json())), headers={**resp.headers, "content-type": "application/json"})
        s.page.route(re.compile(r".*/api/home(\?.*)?$"), feed)
        s.page.route(re.compile(r".*ttWHITE.*"), lambda r: r.fulfill(status=200, content_type="image/png", body=WHITE_PNG))
        home(s)
        s.page.mouse.move(0, 0)
        min_px = 14 if screen == "tv" else 20
        out, problems = {}, []
        for row, sel in (("continue", ".shelf[aria-label^='Continue Watching'] a.tile"), ("new_episodes", ".shelf.fresh a.fresh-card")):
            cards = s.js(CAPS, sel)
            time.sleep(0.6)
            for c in cards:
                name = f"{row} #{c['i']}"
                if c.get("missing"):
                    problems.append(f"{name}: no name on the card")
                    continue
                if not c["text"] or c["text"].lower() in ("undefined", "null", "none") or re.match(r"^tt\d+", c["text"]):
                    problems.append(f"{name}: name is {c['text']!r}")
                if c["display"] == "none" or c["visibility"] == "hidden" or c["opacity"] < 0.99:
                    problems.append(f"{name}: name hidden")
                if c["size"] < min_px:
                    problems.append(f"{name}: name is {c['size']}px, under {min_px}px")
                if not c["sub"]:
                    problems.append(f"{name}: no S E / Movie line")
                if c["text"] not in c["label"]:
                    problems.append(f"{name}: the card's label {c['label']!r} lacks the full name")
                # Contrast, worst case: the brightest pixel behind the name (the name hidden for the shot) against the name's colour
                s.js(f"(sel) => document.querySelectorAll(sel)[{c['i']}].scrollIntoView({{block: 'center', inline: 'center'}})", sel)
                time.sleep(0.15)
                box = s.js(f"(sel) => {{ const e = document.querySelectorAll(sel)[{c['i']}].querySelector('.tvc-name'); const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] }}", sel)
                v = s.js(f"(sel) => window.__ks.vis(document.querySelectorAll(sel)[{c['i']}].querySelector('.tvc-name')).fraction", sel)
                if v < 0.99:
                    problems.append(f"{name}: name cut off ({v})")
                s.js(f"(sel) => document.querySelectorAll(sel)[{c['i']}].querySelector('.tvc-cap').style.visibility = 'hidden'", sel)
                png = s.page.screenshot(clip={"x": max(0, box[0]), "y": max(0, box[1]), "width": max(1, box[2]), "height": max(1, box[3])})
                s.js(f"(sel) => document.querySelectorAll(sel)[{c['i']}].querySelector('.tvc-cap').style.visibility = ''", sel)
                bright = max(lum(p) for p in Image.open(io.BytesIO(png)).convert("RGB").getdata())
                fg = [int(float(x)) for x in c["color"][c["color"].index("(") + 1:c["color"].index(")")].split(",")[:3]]
                c["contrast"] = round((lum(fg) + 0.05) / (bright + 0.05), 2)
                if c["contrast"] < 4.5:
                    problems.append(f"{name}: contrast {c['contrast']} over the brightest part of the picture")
            out[row] = cards
        record.update(cards=out, summary={k: [f"{c.get('text')!r} / {c.get('sub')!r} ({c.get('contrast')})" for c in v] for k, v in out.items()})
        record["screenshot"] = s.screenshot("names")
        assert all(len(v) >= 6 for v in out.values()), {k: len(v) for k, v in out.items()}
        assert not problems, "\n".join(problems)
