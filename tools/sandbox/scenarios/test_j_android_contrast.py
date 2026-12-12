"""Every focusable thing in the Android player is readable when it has the focus: the text and the icon of a focused row, pill or button against its fill.

The bug this guards (app 6.1): a focused row has a white fill; the Sources and Subtitles rows (two lines) kept their white text, so the row was a blank white bar.
How it is judged, on a screenshot of the device: the focus ring (the blue 3 dp line) says which thing is focused, the colour that fills it is the background,
and every line of text and every icon in it is measured against that background with the WCAG contrast formula (4.5 : 1 needed). A row with nothing visible
in it counts as failed too.

The checker itself is tested on made-up pictures (white on white fails, black on white passes) with no emulator; the screenshots of the real app need
KINO_SANDBOX_EMULATOR=1 like the other emulator scenarios
"""
import sys
import time
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_i_android_player import (  # noqa: E402,F401  (device_app is a fixture of that module, pytest finds it here)
    app_log, attach_app, device_app, device_kind, emu, key, open_bar_menu, open_card, shot, wait_log, wait_playing,
)


def native_player_open():
    from android.cdp import native_player_open as f
    return f()

RING = np.array([10, 132, 255])
NEED = 4.5


# ---------------------------------------------------------------------- the checker

def lum_table():
    c = np.arange(256) / 255.0
    lin = np.where(c <= 0.03928, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return lin


LIN = lum_table()


def luminance(rgb):
    """WCAG relative luminance of an array of pixels (..., 3)"""
    return 0.2126 * LIN[rgb[..., 0]] + 0.7152 * LIN[rgb[..., 1]] + 0.0722 * LIN[rgb[..., 2]]


def contrast_ratio(l1, l2):
    hi, lo = np.maximum(l1, l2), np.minimum(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def device_dp():
    from android.cdp import adb
    import re
    m = re.search(r"(\d+)\s*$", adb("shell", "wm", "density", check=False).strip().splitlines()[-1])
    return int(m.group(1)) / 160.0 if m else 2.0


def find_ring(px):
    """The box of the focus ring (blue 0A84FF): the largest connected blue shape. (The check marks of other rows are the same blue, so they are told apart by being small)"""
    mask = (np.abs(px.astype(int) - RING) <= 14).all(axis=2)
    if mask.sum() < 150:
        return None
    ys, xs = np.nonzero(mask)
    todo = set(zip(ys.tolist(), xs.tolist()))
    best, best_area = None, 0
    while todo:
        seed = todo.pop()
        stack, y1, y2, x1, x2 = [seed], seed[0], seed[0], seed[1], seed[1]
        while stack:
            y, x = stack.pop()
            y1, y2, x1, x2 = min(y1, y), max(y2, y), min(x1, x), max(x2, x)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    n = (y + dy, x + dx)
                    if n in todo:
                        todo.discard(n)
                        stack.append(n)
        area = (y2 - y1) * (x2 - x1)
        if area > best_area:
            best, best_area = (x1, y1, x2, y2), area
    return best if best_area > 40 * 40 else None


def judge(png, dp=2.0):
    """What the focused thing on this screenshot looks like: {'ring': box, 'fill': rgb, 'lines': [(zone, y, contrast)], 'ink': pixels, 'problems': [...]}"""
    px = np.array(Image.open(png).convert("RGB"))
    out = {"problems": [], "lines": [], "ink": 0}
    box = find_ring(px)
    out["ring"] = box
    if box is None:
        out["problems"].append("no focus ring on the screen")
        return out
    x1, y1, x2, y2 = box
    w, h = x2 - x1, y2 - y1
    round_btn = w < h * 1.3     # the round icon buttons: only the middle square is inside the circle
    inset = int(5 * dp) + 2 + (int(0.12 * min(w, h)) if round_btn else 0)
    ix1, iy1, ix2, iy2 = x1 + inset, y1 + inset, x2 - inset, y2 - inset
    if ix2 - ix1 < 6 or iy2 - iy1 < 6:
        out["problems"].append("the ring is too small to judge")
        return out
    inner = px[iy1:iy2, ix1:ix2]
    # the fill is what is just inside the ring's gap (the middle of the four sides), not the most common colour inside: a dark icon can cover most of a button
    g = int(5 * dp) + 4
    cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
    edge = [px[cy, x1 + g], px[cy, x2 - g], px[y1 + g, cx], px[y2 - g, cx]]
    if round_btn:
        edge = [px[cy, x1 + g], px[cy, x2 - g], px[y1 + g, cx], px[y2 - g, cx]]
    flat_e = [(int(e[0]) << 16) | (int(e[1]) << 8) | int(e[2]) for e in edge]
    top = max(set(flat_e), key=flat_e.count)
    fill = np.array([(top >> 16) & 255, (top >> 8) & 255, top & 255])
    out["fill"] = tuple(int(v) for v in fill)
    if flat_e.count(top) < 3:
        out["problems"].append(f"the inside of the ring has no one fill (the sides read {[tuple(int(v) for v in e) for e in edge]})")
        return out
    lf = luminance(fill)
    ratio = contrast_ratio(luminance(inner), lf)
    ink = ratio >= 1.06   # anything that differs from the plain fill is content (a very pale line counts, and then fails for being pale)
    c = int(9 * dp)       # the rounded corners of the fill leave the dark behind it showing in the corners of the box: not part of the row's content
    for ys_, xs_ in ((slice(0, c), slice(0, c)), (slice(0, c), slice(-c, None)), (slice(-c, None), slice(0, c)), (slice(-c, None), slice(-c, None))):
        ink[ys_, xs_] = False
    out["ink"] = int(ink.sum())
    if ink.sum() < 20:
        out["problems"].append(f"nothing readable in the focused row: fill {out['fill']}, {int(ink.sum())} pixels that stand out from it")
        return out
    # the check mark / icon zone on the left of a row is judged apart from the words
    zone_split = ix1 + int(36 * dp) if (not round_btn and w > 200 * dp / 2) else ix2 + 1
    rows = np.where(ink.any(axis=1))[0]
    bands, start, prev = [], None, None
    for r in rows:
        if start is None:
            start = prev = r
        elif r - prev <= 2:
            prev = r
        else:
            bands.append((start, prev)); start = prev = r
    if start is not None:
        bands.append((start, prev))
    for a, b in bands:
        for zone, (c1, c2) in (("icon", (0, zone_split - ix1)), ("text", (zone_split - ix1, ix2 - ix1))):
            if c2 <= c1:
                continue
            sub_ink = ink[a:b + 1, c1:c2]
            if sub_ink.sum() < 12:
                continue
            r = ratio[a:b + 1, c1:c2][sub_ink]
            worst_of_the_solid = float(np.percentile(r, 85))   # the solid middle of the letters, not the soft edge pixels
            out["lines"].append((zone, int(a + iy1), round(worst_of_the_solid, 2)))
            if worst_of_the_solid < NEED:
                out["problems"].append(f"{zone} at y={a + iy1} has contrast {worst_of_the_solid:.2f} (needs {NEED}) on fill {out['fill']}")
    return out


# the checker on made-up pictures, no emulator needed

def fake_row(path, text_rgb, text2_rgb=None, fill=(255, 255, 255)):
    im = Image.new("RGB", (1920, 1080), (40, 40, 44))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((1200, 660, 1810, 760), radius=24, outline=(10, 132, 255), width=6)
    d.rounded_rectangle((1210, 670, 1800, 750), radius=18, fill=fill)
    try:
        f1, f2 = ImageFont.load_default(size=34), ImageFont.load_default(size=24)
    except TypeError:
        f1 = f2 = ImageFont.load_default()
    d.text((1290, 690), "4K 14.8 GB Torrentio", fill=text_rgb, font=f1)
    if text2_rgb:
        d.text((1290, 726), "Healthy 120 seeds", fill=text2_rgb, font=f2)
    im.save(path)


def test_the_checker_fails_white_on_white_and_passes_black_on_white(tmp_path):
    fake_row(tmp_path / "a.png", (255, 255, 255))
    r = judge(tmp_path / "a.png")
    assert r["problems"] and "nothing readable" in r["problems"][0], r
    fake_row(tmp_path / "b.png", (0, 0, 0))
    assert not judge(tmp_path / "b.png")["problems"]
    fake_row(tmp_path / "c.png", (0, 0, 0), (240, 240, 240))
    r = judge(tmp_path / "c.png")
    assert r["problems"] and "contrast" in r["problems"][0], r     # a light second line on white
    fake_row(tmp_path / "d.png", (0, 0, 0), (0, 0, 0), fill=(255, 255, 255))
    assert not judge(tmp_path / "d.png")["problems"]
    fake_row(tmp_path / "e.png", (30, 30, 30), None, fill=(20, 20, 20))      # dark on dark
    assert judge(tmp_path / "e.png")["problems"]


# ---------------------------------------------------------------------- the real app

def look(s, name, seen, dp):
    """A screenshot of what is focused now, judged; the result is kept in `seen` for the PR"""
    time.sleep(0.5)
    p = shot(s, name)
    r = judge(p, dp)
    seen.append({"name": name, "fill": r.get("fill"), "lines": r["lines"], "problems": r["problems"], "shot": str(p)})
    return r


def walk(s, label, seen, dp, steps=14, down="Down"):
    """Looks at what is focused, then Down one row at a time until the focus stops moving (the last row)"""
    last_y = None
    for i in range(steps):
        r = look(s, f"{label}-{i}", seen, dp)
        if r["ring"] is None and i > 0:      # Down from the last row leaves the menu: nothing is focused in it any more
            seen.pop()
            break
        y = r["ring"][1] if r["ring"] else None
        if y is not None and y == last_y:
            break
        last_y = y
        key(down)


def problems_of(seen):
    return [f"{x['name']}: " + "; ".join(x["problems"]) for x in seen if x["problems"]]


@emu
def test_every_focused_row_and_button_in_the_menus_is_readable(device_app, record):
    """The control bar's buttons (the icons too), then every row of Audio (the sound output, the track, Resync, the seven Audio Sync choices), Speed, Sources (the
    second line, the check mark) and Player, each focused and measured"""
    device_app.control(torbox={"mode": "instant"})
    dp = device_dp()
    seen = []
    with attach_app(name="j-contrast-menus") as s:
        open_card(s, 1)
        assert wait_log("first_frame", 90), "the first picture never came\n" + app_log()
        assert wait_playing(s), "never got to a moving picture"
        key("Enter")                               # pause: the bar comes up on Play and stays up, so the key presses below land where they should
        time.sleep(1.5)
        key("Left")                              # Back 10 seconds, the first button of the bar
        for i, n in enumerate(["back10", "play", "fwd10", "subtitles", "audio", "speed", "sources", "player"]):
            look(s, f"bar-{i}-{n}", seen, dp)
            key("Right")
        for n, rights in (("audio", 4), ("speed", 5), ("sources", 6), ("player", 7)):
            for _ in range(10):
                key("Left")                         # along the bar to its first button, Back 10 (no Up: that would move the focus to the timeline)
            open_bar_menu(rights)
            assert native_player_open()
            walk(s, f"menu-{n}", seen, dp)
            key("Back")
            time.sleep(0.8)
    record["looked_at"] = [(x["name"], x["fill"], x["lines"]) for x in seen]
    record["shots"] = [x["shot"] for x in seen]
    bad = problems_of(seen)
    assert not bad, "\n".join(bad)
    assert len(seen) >= 18, f"too few things were looked at: {[x['name'] for x in seen]}"


def open_at(idx):
    """Along the bar to its first button (Back 10), then idx buttons right, Enter: the menu of that button opens"""
    for _ in range(10):
        key("Left")
    open_bar_menu(idx)


@emu
def test_every_focused_row_of_the_subtitles_menu_is_readable(device_app, record):
    """The Subtitles menu: Off, each subtitle with its second line, then (with one on) the Delay buttons and the four looks, each focused and measured"""
    device_app.control(torbox={"mode": "instant"})
    dp = device_dp()
    seen = []
    with attach_app(name="j-contrast-subs") as s:
        open_card(s)
        assert wait_playing(s), "never got to a moving picture"
        key("Enter")                              # pause: the bar comes up on Play and stays
        time.sleep(1.5)
        open_at(3)                                # Subtitles: three buttons right of Back 10
        walk(s, "subs-list", seen, dp)
        key("Back")                               # the menu closes
        time.sleep(0.8)
        open_at(3)                                # reopened: the first row (Off) has the focus
        key("Down"); key("Enter")                 # the first subtitle: the menu closes, the subtitle loads
        assert wait_log("subs on", 40), app_log()
        time.sleep(1)
        open_at(3)                                # the menu again, now with the Delay buttons and the four looks
        last_y = None
        for i in range(16):                       # the whole menu: each row, and the buttons to the right of it (the Delay buttons)
            r = look(s, f"subs-with-one-{i}", seen, dp)
            if r["ring"] is None and i > 0:      # Down from the last row leaves the menu
                seen.pop()
                break
            if r["ring"] and r["ring"][1] == last_y:
                seen.pop()
                break
            last_y = r["ring"][1] if r["ring"] else None
            key("Right")
            r2 = look(s, f"subs-with-one-{i}-right", seen, dp)
            if r2["ring"] is None:
                seen.pop()
            key("Left")
            key("Down")
    record["looked_at"] = [(x["name"], x["fill"], x["lines"]) for x in seen]
    bad = problems_of(seen)
    assert not bad, "\n".join(bad)


@emu
def test_the_dialog_buttons_are_readable_when_focused(device_app, record):
    """The 'This didn't start' box: Try Again (the white primary button), Report Error and Back (the grey ones that go white on focus)"""
    device_app.control(torbox={"mode": "never_ready"})
    dp = device_dp()
    seen = []
    from test_i_android_player import said, wait_screen
    with attach_app(name="j-contrast-dialog") as s:
        open_card(s)
        ok, t = wait_screen(lambda x: said(x, "This didn't start"), 80)
        assert ok, t
        for i in range(3):
            look(s, f"dialog-{i}", seen, dp)
            key("Down")
    record["looked_at"] = [(x["name"], x["fill"], x["lines"]) for x in seen]
    bad = problems_of(seen)
    assert not bad, "\n".join(bad)


@emu
def test_skip_intro_and_up_next_buttons_are_readable_when_focused(device_app, record):
    """Skip Intro (focused as it comes up) and the Up Next card's Play Now and Cancel"""
    import re
    device_app.control(torbox={"mode": "instant"})
    dp = device_dp()
    seen = []
    admin = device_app.client(admin=True)
    c = device_app.client()
    with attach_app(name="j-contrast-skip") as s:
        from android.play_check import to_home
        to_home(s)
        for _ in range(20):
            card = s.js("() => { const c = document.querySelector('[data-cont]'); return c ? (c.getAttribute('href') || '') + '|' + (c.getAttribute('aria-label') || '') : '' }")
            if card:
                break
            time.sleep(1)
        m = re.search(r"/series/(tt\d+)\|.*S(\d+) E(\d+)", card)
        assert m, card
        r = admin.post("/api/admin/intro", json={"title_id": m.group(1), "season": int(m.group(2)), "start": 0, "end": 200})
        assert r.status_code < 300, r.text
        open_card(s)
        assert wait_log("first_frame", 90), app_log()
        time.sleep(3)
        look(s, "skip-intro", seen, dp)
        key("Enter")                              # Skip Intro: jumps to where the intro ends
        # near the end for every source of this episode, so the Up Next card comes up on its own
        for st in c.get(f"/api/streams/series/{m.group(1)}:{m.group(2)}:{m.group(3)}").json()["streams"]:
            c.post("/api/progress", json={"file_id": st["id"], "pos": 1375, "dur": 1500})
        key("Back")
        time.sleep(3)
        open_card(s)
        deadline = time.time() + 220
        got = False
        while time.time() < deadline and not got:
            time.sleep(3)
            r = judge(shot(s, "up-next-probe"), dp)
            if r["ring"] and not r["problems"] or (r["ring"] and r["ink"] > 40):
                got = True
        assert got, "the Up Next card never came up"
        look(s, "up-next-play-now", seen, dp)
        key("Right")
        look(s, "up-next-cancel", seen, dp)
    record["looked_at"] = [(x["name"], x["fill"], x["lines"]) for x in seen]
    bad = problems_of(seen)
    assert not bad, "\n".join(bad)
