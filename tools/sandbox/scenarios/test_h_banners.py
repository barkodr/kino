"""(h) Card banners: no card is ever blank or a broken picture, on Home and in Kino Wrapped, at every size.

Reece's reports: "the Odyssey somehow missing its card banner" (a 2026 film, Cinemeta has a background and metahub serves it) and "Ted Lasso
is my number 1 most watched show on my Kino Wrapped, the card banner isn't showing up". The cause found: Kino's picture proxy wrote down a
"no picture" answer for ever, so art asked for before it existed (or while metahub was busy) never came back. The seed has the same case:
The Long Voyage (tt9900013) has a banner and a poster on the fake metahub, and an old "no picture" note for both in Kino's image cache.

Also here: titles with no banner at all (Northern Static, Static Bloom, Orbit of Ash in the Library), pictures that fail (503), are slow, and
come back. card_audit.js says what each card shows: a loaded picture, a fallback tile (with the poster blurred when there is one), or a
problem (a broken picture still showing, or nothing)."""
import datetime
import time
from pathlib import Path

import pytest

from tv.harness import open_screen

AUDIT = (Path(__file__).parent / "card_audit.js").read_text()
SCREENS = ["tv", "tv1080", "iphone", "ipad", "laptop"]

# Records image errors and when a fallback appears, before app.js runs
WATCH = """
window.__art = { errors: [], blur: [] };
addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG') window.__art.errors.push({ t: performance.now(), src: t.getAttribute('src') || '' }); }, true);
new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('ph-blur')) window.__art.blur.push({ t: performance.now(), card: (n.closest('.tile, .fresh-card') || {}).textContent || '' }); })
  .observe(document, { childList: true, subtree: true });
"""

CARD = """([shelf, name]) => {
  const sh = [...document.querySelectorAll('section.shelf')].find((s) => (s.getAttribute('aria-label') || '').startsWith(shelf));
  if (!sh) return null;
  const c = [...sh.querySelectorAll('.tile, .fresh-card')].find((x) => ((x.getAttribute('aria-label') || '') + ' ' + x.textContent).includes(name));
  if (!c) return null;
  c.scrollIntoView({ block: 'center', inline: 'center' });
  const row = c.closest('.row');
  if (row) row.scrollLeft = Math.max(0, c.offsetLeft - 40);  // a TV row doesn't follow scrollIntoView sideways
  const im = c.querySelector('img.art-img');
  const ph = c.querySelector('.ph-art');
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 4 && r.height > 4 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  // A TV swaps pictures far from the screen for an empty one (recycle in app.js), that one doesn't count as loaded
  const real = im && !(im.getAttribute('src') || '').startsWith('data:');
  return { img: im ? { src: im.getAttribute('src'), done: im.complete && real, w: real ? im.naturalWidth : 0, alts: im.dataset.alts || '' } : null,
           ph: vis(ph), blur: !!c.querySelector('.ph-blur'), text: (ph && ph.textContent) || '' };
}"""


def sweep(s):
    """Scrolls down Home in screen steps and audits the cards in view at each step. Returns the totals and every problem"""
    tot = {"cards": 0, "ok": 0, "fallback": 0, "waiting": 0, "problems": []}
    h = s.js("() => document.documentElement.scrollHeight")
    vh = s.js("() => innerHeight")
    y = 0
    while True:
        s.js(f"() => window.scrollTo(0, {y})")
        time.sleep(1.2)
        r = s.page.evaluate(AUDIT)
        for k in ("cards", "ok", "fallback", "waiting"):
            tot[k] += r[k]
        tot["problems"] += [{**p, "y": y} for p in r["problems"]]
        y += int(vh * 0.8)
        if y > h:
            break
    return tot


@pytest.mark.parametrize("screen", SCREENS)
def test_no_blank_or_broken_card_on_home(sandbox, br, record, screen):
    with open_screen(sandbox.url, screen, br=br, name=f"h-home-{screen}") as s:
        s.home()
        res = sweep(s)
        record.update(res)
        s.js("() => window.scrollTo(0, 0)")
        # The stale cache case (The Odyssey): its own banner shows, not a fallback
        voyage = None
        end = time.time() + 10
        while time.time() < end:
            voyage = s.js(CARD, ["Continue Watching", "The Long Voyage"])
            if voyage and voyage["img"] and voyage["img"]["done"] and voyage["img"]["w"] > 0:
                break
            time.sleep(0.5)
        s.screenshot("long-voyage")
        record["long_voyage"] = voyage
        # A Library title with an empty background field: a tile with its name and the poster blurred, never an empty box
        orbit = s.js(CARD, ["Recently Added", "Orbit of Ash"])
        time.sleep(2)
        orbit = s.js(CARD, ["Recently Added", "Orbit of Ash"])
        s.screenshot("orbit-of-ash")
        record["orbit"] = orbit
    assert not res["problems"], res["problems"]
    assert res["ok"] > 10
    assert voyage and voyage["img"] and voyage["img"]["w"] > 0 and "tt9900013" in voyage["img"]["src"], voyage
    assert orbit and orbit["ph"], orbit
    assert orbit["blur"] or (orbit["img"] and orbit["img"]["w"] > 0), orbit


@pytest.mark.parametrize("screen", ["tv", "laptop"])
def test_failing_slow_and_returning_pictures(fresh_sandbox, br, record, screen):
    """Night Shift's wide pictures (episode still and banner) fail (503, the host in trouble), Harbor Lights' are slow (4 s). Fallback within a second of the last
    error, a tile (not an empty box) while slow, and Night Shift's picture is back on the next visit once the host works again"""
    sb = fresh_sandbox
    sb.control(img={"error": ["tt9900103"], "slow": ["tt9900101"], "seconds": 4, "kinds": ["background", "thumb"]})
    with open_screen(sb.url, screen, br=br, name=f"h-fail-{screen}") as s:
        s.page.add_init_script(WATCH)
        s.no_wrapped()
        s.goto("#/home", wait=False)
        s.page.reload()  # a new page load, so the watcher above is in it from the start
        s.install_if_gone()
        s.page.wait_for_selector(".shelf .tile", timeout=30000)
        time.sleep(1.0)
        slow = s.js(CARD, ["Continue Watching", "Harbor Lights"])
        audit_slow = s.page.evaluate(AUDIT)
        s.screenshot("while-slow")
        end = time.time() + 15
        paper = None
        while time.time() < end:
            paper = s.js(CARD, ["Continue Watching", "Night Shift"])
            if paper and not paper["img"]:
                break
            time.sleep(0.3)
        time.sleep(0.5)
        paper = s.js(CARD, ["Continue Watching", "Night Shift"])
        art = s.js("() => window.__art")
        s.screenshot("failed")
        mine = [e for e in art["errors"] if "tt9900103" in e["src"]]
        blur = [b for b in art["blur"] if "Night Shift" in b["card"]]
        record.update(slow=slow, audit_slow=audit_slow, paper=paper, errors=mine, blur=blur)
        # The host works again: the next visit tries the banner first and gets it
        sb.control(img={"error": [], "slow": [], "seconds": 0})
        s.goto("#/movies")
        s.goto("#/home", wait=False)
        s.page.wait_for_selector(".shelf .tile", timeout=30000)
        back = None
        end = time.time() + 10
        while time.time() < end:
            back = s.js(CARD, ["Continue Watching", "Night Shift"])
            if back and back["img"] and back["img"]["done"] and back["img"]["w"] > 0:
                break
            time.sleep(0.4)
        s.screenshot("back")
        record["back"] = back
    assert slow and slow["ph"], slow                                   # a tile while the picture is on its way
    assert not audit_slow["problems"], audit_slow["problems"]
    assert paper and paper["img"] is None and paper["ph"], paper      # every wide picture failed: the img is gone, the tile shows
    assert paper["blur"], paper                                         # with the poster blurred on it
    assert mine and blur, (mine, blur)
    assert blur[0]["t"] - mine[-1]["t"] < 1000, (mine[-1], blur[0])
    assert back and back["img"] and back["img"]["w"] > 0 and "tt9900103" in back["img"]["src"], back


@pytest.mark.parametrize("screen", SCREENS)
def test_wrapped_top_titles_always_have_a_picture(sandbox, br, record, screen):
    """Last month's Wrapped: The Long Voyage is number one (old "no picture" note for its poster, like Ted Lasso), then Northern Static (no
    banner, poster fine) and Orbit of Ash (a stream saved without a poster, details never looked up)"""
    prev = (datetime.date.today().replace(day=1) - datetime.timedelta(days=1)).strftime("%Y-%m")
    with open_screen(sandbox.url, screen, br=br, name=f"h-wrapped-{screen}") as s:
        s.no_wrapped()
        s.goto(f"#/wrapped/{prev}")
        s.page.wait_for_selector(".kw", timeout=30000)
        s.js("() => { const b = document.querySelector('.kw-nosound'); if (b) b.click(); }")
        time.sleep(0.8)
        s.js("() => { const t = document.querySelector('.kw-s[data-p=\"top\"]'); if (t) t.scrollIntoView(); }")
        time.sleep(3)
        s.screenshot("top")
        got = s.js("""() => [...document.querySelectorAll('.kw-s[data-p="top"] .kw-art')].map((a) => {
            const imgs = [...a.querySelectorAll('img')];
            const shown = imgs.filter((i) => i.complete && i.naturalWidth > 0);
            return { name: (a.closest('li') || a.parentElement).textContent.trim().slice(0, 40), shown: shown.map((i) => i.getAttribute('src')),
                     broken: imgs.filter((i) => i.complete && i.naturalWidth === 0).length, tile: !!a.querySelector('.kw-ph') }; })""")
        record["top"] = got
    assert got, "no Wrapped top slide"
    assert all(g["broken"] == 0 and (g["shown"] or g["tile"]) for g in got), got
    # Number one (the stale cache case) shows its real poster, and the stream saved without a poster gets one from its imdb id
    assert got[0]["shown"] and any("tt9900013" in u for u in got[0]["shown"]), got[0]
    orbit = next(g for g in got if "Orbit of Ash" in g["name"])
    assert orbit["shown"], orbit
