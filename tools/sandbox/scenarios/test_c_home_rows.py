"""(c) Home rows: wanted is that the rows come from Cinemeta (its Popular and Featured catalogs) and that every poster card has a banner
(a background picture that really loads). Today Home mixes in Kino's own rows, and titles Cinemeta has no background for fall back to a
metahub address that does not exist.

"Banner" here means the title's background (wide) picture, the one a card shows when it grows or a title page shows at the top. If the
wanted behaviour means something else, change BANNER_OK"""
from fakes import world
from helpers import known_bug
from tv.harness import open_screen

CINEMETA_IDS = {m[0] for m in world.MOVIES} | {s[0] for s in world.SERIES}


def banner_ok(c, item):
    bg = item.get("background")
    if not bg:
        return False
    return c.get("/api/img", params={"u": bg, "w": 640}).status_code == 200


@known_bug("Home rows are not all from Cinemeta and some poster cards have no banner")
def test_rows_from_cinemeta_with_banners(sandbox, br, record):
    c = sandbox.client()
    h = c.get("/api/home").json()
    rows = [s for s in h["shelves"] if s["id"] != "continue"]
    record["rows"] = [f"{s['id']} | {s['title']} | {s['style']} | {len(s['items'])} items" for s in rows]
    not_cinemeta = [s["title"] for s in rows if not s["id"].startswith("addon-1-")]
    no_banner = sorted({i["name"] for s in rows if s["style"] == "poster" for i in s["items"] if not banner_ok(c, i)})
    not_from_cm = sorted({i["name"] for s in rows for i in s["items"] if (i.get("imdb") or i.get("id")) not in CINEMETA_IDS})
    record.update(rows_not_from_cinemeta_catalogs=not_cinemeta, poster_cards_without_banner=no_banner, titles_not_in_cinemeta=not_from_cm)
    with open_screen(sandbox.url, "tv", br=br, name="c-home-rows", weak=True) as s:
        s.home()
        record["screenshot"] = s.screenshot("home")
        record["dom_rows"] = s.js("() => Array.from(document.querySelectorAll('.shelf')).map(x => x.getAttribute('aria-label'))")
    assert not no_banner, f"poster cards without a banner: {no_banner}"
    assert not not_cinemeta, f"rows that aren't Cinemeta catalogs: {not_cinemeta}"
