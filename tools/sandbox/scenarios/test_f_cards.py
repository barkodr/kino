"""(e) Card sizes and (f) titles on cards, on TV at 960x540 and 1920x1080.

Sizes: Reece finds the New Episodes cards far too large. This measures every row's first card (width, height, share of the screen) so a fix
can be checked with numbers. The wanted limit used here (a card no taller than 40% of the screen, at most 1.5 times the height of a
Continue Watching card) is a suggestion, change MAX_* if the design says otherwise.

Titles: Continue Watching uses the wide background art, and real banner art usually has no title in it (the fake banners have none
either), so the card looks anonymous unless Kino writes the name. For every card in Continue Watching and New Episodes the show's name has
to be readable: in the DOM, on screen and not cut off (or ellipsed), not hidden while the card isn't focused, and with enough contrast
against what is behind it (measured from a screenshot)"""
import io

import pytest
from PIL import Image

from helpers import known_bug
from tv.harness import open_screen

MAX_SCREEN_SHARE = 0.40
MAX_VS_CONTINUE = 1.5
MIN_CONTRAST = 3.0

MEASURE = """() => Array.from(document.querySelectorAll('.shelf')).map(sh => {
  const card = sh.querySelector('a.fresh-card, a.tile');
  if (!card) return null;
  const r = card.getBoundingClientRect();
  return {row: sh.getAttribute('aria-label'), kind: card.className.split(' ').slice(0, 3).join('.'), w: Math.round(r.width), h: Math.round(r.height),
          cards_in_view: Array.from(sh.querySelectorAll('a.fresh-card, a.tile')).filter(c => { const b = c.getBoundingClientRect(); return b.right > 0 && b.left < innerWidth }).length};
}).filter(Boolean)"""


@known_bug("New Episodes cards are far larger than the other rows on a TV")
@pytest.mark.parametrize("screen", ["tv", "tv1080"])
def test_card_sizes(sandbox, br, record, screen):
    with open_screen(sandbox.url, screen, br=br, name=f"e-card-sizes-{screen}", weak=True) as s:
        s.home()
        vw, vh = s.js("() => [innerWidth, innerHeight]")
        rows = s.js(MEASURE)
        for r in rows:
            r["share_of_screen_height"] = round(r["h"] / vh, 2)
            r["share_of_screen_area"] = round(r["w"] * r["h"] / (vw * vh), 3)
        record.update(viewport=[vw, vh], rows=rows)
        fresh = next((r for r in rows if r["row"].startswith("New Episodes")), None)
        cont = next((r for r in rows if r["row"].startswith("Continue Watching")), None)
        s.js("() => { const c = document.querySelector('a.fresh-card'); c && c.scrollIntoView({block: 'center'}) }")
        record["screenshot"] = s.screenshot("new-episodes")
        assert fresh and cont, rows
        record["new_episodes_vs_continue_height"] = round(fresh["h"] / cont["h"], 2)
        assert fresh["h"] <= vh * MAX_SCREEN_SHARE, f"New Episodes card is {fresh['h']}px of {vh}px ({fresh['share_of_screen_height']:.0%}) tall"
        assert fresh["h"] <= cont["h"] * MAX_VS_CONTINUE, f"New Episodes card {fresh['h']}px vs Continue Watching {cont['h']}px"


TITLE_JS = """(sel) => Array.from(document.querySelectorAll(sel)).map((card, i) => {
  card.scrollIntoView({block: 'center', inline: 'nearest'});
  const name = card.dataset.cwname || (card.querySelector('.cap') || {}).textContent || (card.querySelector('.fresh-logo') || {}).alt
               || (card.querySelector('.fresh-name') || {}).textContent || '';
  // The element that shows the name: the caption under a wide card, the logo or name on a New Episodes card
  const el = card.querySelector('.cap, .fresh-logo, .fresh-name');
  if (!el) return {i, name: name.trim(), el: null};
  const cs = getComputedStyle(el), r = el.getBoundingClientRect();
  const v = window.__ks.vis(el);
  return {i, name: name.trim(), el: el.className, text: (el.textContent || el.alt || '').trim(), rect: [r.left, r.top, r.width, r.height],
          fraction: v.fraction, ellipsed: el.scrollWidth > el.clientWidth + 1, opacity: Number(cs.opacity), visibility: cs.visibility,
          display: cs.display, color: cs.color, is_img: el.tagName === 'IMG', loaded: el.tagName !== 'IMG' || (el.complete && el.naturalWidth > 0)};
})"""


def lum(rgb):
    def ch(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb[:3]
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def parse_rgb(css):
    nums = [float(x) for x in css[css.index("(") + 1:css.index(")")].replace("/", ",").split(",")[:3]]
    return tuple(int(x) for x in nums)


@known_bug("Continue Watching (and New Episodes) cards don't always show a readable show name over title-less banner art")
@pytest.mark.parametrize("screen", ["tv", "tv1080"])
def test_titles_on_cards(sandbox, br, record, screen):
    with open_screen(sandbox.url, screen, br=br, name=f"f-card-titles-{screen}", weak=True) as s:
        s.home()
        s.page.mouse.move(0, 0)
        out = {}
        for row, sel in (("continue", ".shelf[aria-label^='Continue Watching'] a.tile"), ("new_episodes", "a.fresh-card")):
            cards = s.js(TITLE_JS, sel)
            for c in cards:
                c["problems"] = []
                if not c["el"] or not c["name"]:
                    c["problems"].append("no name element")
                    continue
                if c["display"] == "none" or c["visibility"] == "hidden" or c["opacity"] < 0.9:
                    c["problems"].append(f"hidden while not focused (opacity {c['opacity']}, {c['visibility']})")
                if c["fraction"] < 0.99:
                    c["problems"].append(f"cut off ({c['fraction']} visible)")
                if c["ellipsed"]:
                    c["problems"].append("text cut with an ellipsis")
                if c["is_img"] and not c["loaded"]:
                    c["problems"].append("logo picture didn't load")
                if not c["is_img"]:
                    # Contrast: the text colour against the median of the pixels in its box (the art or page behind it)
                    x, y, w, h = c["rect"]
                    if w > 2 and h > 2:
                        s.js(f"(sel) => document.querySelectorAll(sel)[{c['i']}].scrollIntoView({{block: 'center', inline: 'nearest'}})", sel)
                        el_rect = s.js(f"(sel) => {{ const e = document.querySelectorAll(sel)[{c['i']}].querySelector('.cap, .fresh-name');"
                                       " const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] }", sel)
                        x, y, w, h = el_rect
                        png = s.page.screenshot(clip={"x": max(0, x), "y": max(0, y), "width": max(1, w), "height": max(1, h)})
                        px = sorted(Image.open(io.BytesIO(png)).convert("RGB").getdata(), key=lum)
                        bg = px[len(px) // 4]  # a darker quarter: mostly the background, not the letters
                        c["contrast"] = round(contrast(parse_rgb(c["color"]), bg), 2)
                        if c["contrast"] < MIN_CONTRAST:
                            c["problems"].append(f"low contrast {c['contrast']}")
            out[row] = cards
        s.js("() => window.scrollTo(0, 0)")
        record["screenshot"] = s.screenshot("home-top")
        record["cards"] = out
        summary = {row: f"{sum(1 for c in cards if not c['problems'])} of {len(cards)} show a readable name" for row, cards in out.items()}
        record["summary"] = summary
        bad = {row: [f"{c['name'] or '#' + str(c['i'])}: {', '.join(c['problems'])}" for c in cards if c["problems"]] for row, cards in out.items()}
        assert not any(bad.values()), f"{summary}\n{bad}"
