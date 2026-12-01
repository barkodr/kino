"""Kino Wrapped looping animations, in Edge with a made up month (no server needed, see tools/ux-sweep/wrapped_loop.py).

- the personality title shine (and the glows behind it) has no cut where one round ends and the next starts
- the animated elements are the same DOM nodes round after round (nothing is redrawn, so nothing restarts)
- reduced motion: nothing loops on the personality slide
- slides off screen and a hidden tab don't animate
- the personality text keeps AA contrast over the brightest frame of the moving glows
Needs Playwright with Edge (channel msedge), numpy and Pillow, skips otherwise.
Run: ~/.venvs/kino/bin/python -m pytest tests/test_wrapped_loop_e2e.py -q
"""
import io
import pathlib
import sys

import pytest

pw = pytest.importorskip("playwright.sync_api")
np = pytest.importorskip("numpy")
Image = pytest.importorskip("PIL.Image")
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "tools" / "ux-sweep"))
import wrapped_loop as W  # noqa: E402


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as p:
        try:
            br = p.chromium.launch(channel="msedge")
        except Exception as e:  # no Edge on this machine
            pytest.skip(f"needs Microsoft Edge: {e}")
        yield br
        br.close()


@pytest.mark.parametrize("size", ["iphone", "tv"])
def test_persona_loops_have_no_cut(browser, size):
    ctx, page = W.open_page(browser, size, tv=size == "tv")
    try:
        for slide in ("persona", "end"):
            W.show_slide(page, slide)
            page.wait_for_timeout(50)
            groups = W.group(page.evaluate(W.LIST, f'.kw-s[data-p="{slide}"]'))
            names = {g["name"] for g in groups}
            assert "kwSheen" in names, names
            for g in groups:
                r = W.check_group(page, g)
                assert r["ok"], (slide, g["name"], g["pe"], r)
    finally:
        ctx.close()


def test_same_nodes_across_rounds(browser):
    ctx, page = W.open_page(browser, "tv", tv=True)
    try:
        W.show_slide(page, "persona")
        page.evaluate("""() => { const s = document.querySelector('.kw-s[data-p="persona"]');
          window.__keep = { s, w: [...s.querySelectorAll('.kw-title .kw-w')], a: document.getAnimations().filter((a) => a.animationName === 'kwSheen' && a.effect.target.closest('.kw-s[data-p="persona"]')) };
          window.__rounds = 0; s.addEventListener('animationiteration', () => window.__rounds++); }""")
        page.wait_for_timeout(4600)   # longer than one 4 s round of the shine
        r = page.evaluate("""() => { const s = document.querySelector('.kw-s[data-p="persona"]'), k = window.__keep, now = document.getAnimations().filter((a) => a.animationName === 'kwSheen' && a.effect.target.closest('.kw-s[data-p="persona"]'));
          return { rounds: window.__rounds, sameSlide: s === k.s, sameWords: [...s.querySelectorAll('.kw-title .kw-w')].every((w, i) => w === k.w[i] && w.isConnected),
                   sameAnims: now.length === k.a.length && now.every((a) => k.a.includes(a)), running: now.every((a) => a.playState === 'running'),
                   time: Math.min(...now.map((a) => a.currentTime)) }; }""")
        assert r["rounds"] >= 1 and r["sameSlide"] and r["sameWords"] and r["sameAnims"] and r["running"], r
        assert r["time"] > 4000, r   # the same animation went on into its second round, it was not started again
    finally:
        ctx.close()


def test_reduced_motion_is_still(browser):
    ctx, page = W.open_page(browser, "iphone", reduced=True)
    try:
        W.show_slide(page, "persona")
        page.wait_for_timeout(300)
        loops = page.evaluate("""() => document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().iterations === Infinity
          && a.effect.target.closest && a.effect.target.closest('.kw-s[data-p="persona"]')).map((a) => a.animationName)""")
        assert loops == [], loops
    finally:
        ctx.close()


def test_off_screen_and_hidden_tab_pause(browser):
    ctx, page = W.open_page(browser, "laptop")
    try:
        W.show_slide(page, "persona")
        page.wait_for_timeout(400)
        st = lambda: page.evaluate("""() => { const o = {}; document.getAnimations().forEach((a) => { if (!(a instanceof CSSAnimation) || a.effect.getComputedTiming().iterations !== Infinity) return;
          const s = a.effect.target.closest('.kw-s'); if (!s) return; const k = (s.dataset.p === 'persona' ? 'on' : 'off') + ':' + a.playState; o[k] = (o[k] || 0) + 1; }); return o; }""")
        s = st()
        assert s.get("on:running") and not s.get("on:paused") and s.get("off:paused") and not s.get("off:running"), s
        page.evaluate("() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }")
        page.wait_for_timeout(100)
        s = st()
        assert not s.get("on:running"), s
        page.evaluate("() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); }")
        page.wait_for_timeout(100)
        assert st().get("on:running")
    finally:
        ctx.close()


def lum(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]


def worst_contrast(bg, text_rgb, alpha=1.0):
    """The lowest contrast of a text colour (with its alpha laid over each pixel) against every pixel behind it"""
    t = np.array(text_rgb, dtype=float) * alpha + bg * (1 - alpha)
    a, b = lum(t), lum(bg)
    hi, lo = np.maximum(a, b), np.minimum(a, b)
    return float(((hi + 0.05) / (lo + 0.05)).min())


@pytest.mark.parametrize("size", ["iphone", "tv"])
def test_persona_text_contrast_over_worst_frame(browser, size):
    """The text is hidden, the glows are stepped through a whole back and forth (28 s), and the text colours are checked against the brightest
    background behind each line in any frame. The title is large bold text (3:1), the rest is normal text (4.5:1)"""
    ctx, page = W.open_page(browser, size, tv=size == "tv")
    try:
        W.show_slide(page, "persona")
        page.wait_for_timeout(1200)
        page.add_style_tag(content=""".kw-s[data-p="persona"] *, .kw-s[data-p="persona"] *::before { color: transparent !important; -webkit-text-fill-color: transparent !important; }
          .kw-s[data-p="persona"] .kw-w { background-image: none !important; } .kw-confetti, .kw-next, .kw-top { visibility: hidden !important; }""")
        boxes = page.evaluate("""() => { const s = document.querySelector('.kw-s[data-p="persona"]'), b = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
          return { title: b(s.querySelector('.kw-title')), blurb: b(s.querySelector('.kw-p')), lines: [...s.querySelectorAll('.kw-lines li')].map(b) }; }""")
        worst = {}
        for t in range(0, 28001, 2000):
            page.evaluate("(t) => document.getAnimations().forEach((a) => { a.pause(); if (a instanceof CSSAnimation) a.currentTime = t; })", t)
            page.wait_for_timeout(30)
            img = np.asarray(Image.open(io.BytesIO(page.screenshot(scale="css"))).convert("RGB"), dtype=float)
            cut = lambda b: img[max(0, b[1]):b[3], max(0, b[0]):b[2]].reshape(-1, 3)
            # the title is filled with a gradient of these three colours, its darkest one counts
            c = {"title": min(worst_contrast(cut(boxes["title"]), col) for col in ((255, 255, 255), (255, 209, 232), (201, 200, 255))),
                 "blurb": worst_contrast(cut(boxes["blurb"]), (255, 255, 255), 0.82),
                 "lines": min(worst_contrast(cut(b), (255, 255, 255)) for b in boxes["lines"])}
            for k, v in c.items():
                worst[k] = min(worst.get(k, 99), v)
        print(size, {k: round(v, 2) for k, v in worst.items()})
        assert worst["title"] >= 3.0 and worst["blurb"] >= 4.5 and worst["lines"] >= 4.5, worst
    finally:
        ctx.close()
