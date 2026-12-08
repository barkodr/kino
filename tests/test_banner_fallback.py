"""Cards never lose their banner for good: the picture proxy forgets a missing picture after an hour (it kept it for ever, so a title asked
about before its art existed, like The Odyssey, never got a banner), host trouble is never written down, personal rows get a list of wide
pictures to try, the hero only takes titles whose banner was checked, catalog rows still drop titles with no banner, and Wrapped knows a
background and a poster for its top titles"""
import hashlib
import json
import time
import uuid

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from conftest import PROFILE, run
from test_catalog_rows import cinemeta_addon, lib_movie, shelf


@pytest.fixture(autouse=True)
def addon_rows_on(monkeypatch):
    """Home leaves the addons' film and show rows off unless HOME_ADDON_ROWS=on, these tests are about those rows"""
    monkeypatch.setenv("HOME_ADDON_ROWS", "on")


@pytest.fixture(autouse=True)
def img_dir():
    import app as k
    (k.DATA_DIR / "img").mkdir(parents=True, exist_ok=True)  # made at startup, which the tests skip


def req():
    return Request({"type": "http", "headers": [], "method": "GET", "path": "/", "query_string": b""})


def fresh_path(stub, what="bg"):
    return f"/img/{what}/{uuid.uuid4().hex}.jpg"


def get_img(k, url):
    try:
        r = run(k.img(url, 0, 0))
        return 200, r
    except HTTPException as e:
        return e.status_code, e


def note(k, url):
    p = k.DATA_DIR / "img" / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    return json.loads(p.read_text()) if p.exists() else None


def gets(stub, path):
    return sum(1 for m, p in stub.hits if m == "GET" and p == path)


# ---- the picture proxy

def test_present_picture_is_served_and_kept(k, stub):
    path = fresh_path(stub)
    stub.image(path)
    url = stub.base + path
    assert get_img(k, url)[0] == 200
    assert get_img(k, url)[0] == 200
    assert gets(stub, path) == 1
    assert note(k, url)["type"] == "image/jpeg"


def test_missing_picture_is_remembered_for_an_hour_only(k, stub):
    path = fresh_path(stub)
    url = stub.base + path
    code, e = get_img(k, url)
    assert code == 404 and e.headers.get("Cache-Control") == "no-store"
    n = note(k, url)
    assert n["missing"] is True and abs(n["at"] - time.time()) < 60
    assert get_img(k, url)[0] == 404
    assert gets(stub, path) == 1  # within the hour it isnt asked again
    # The art turns up, and the note gets older than IMG_MISS_SECS: asked again, served
    stub.image(path)
    p = k.DATA_DIR / "img" / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    p.write_text(json.dumps({"missing": True, "at": time.time() - k.IMG_MISS_SECS - 5}))
    assert get_img(k, url)[0] == 200
    assert gets(stub, path) == 2


def test_old_missing_note_without_a_time_is_asked_again(k, stub):
    """The Odyssey case: a note from before the fix ({"missing": true}, no time) made the banner 404 for ever even once metahub had it"""
    path = fresh_path(stub)
    url = stub.base + path
    f = k.DATA_DIR / "img" / hashlib.sha1(url.encode()).hexdigest()
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(b"")
    (f.parent / (f.name + ".json")).write_text(json.dumps({"missing": True}))
    stub.image(path)
    assert get_img(k, url)[0] == 200
    assert note(k, url)["type"] == "image/jpeg"


@pytest.mark.parametrize("status", [500, 503, 429])
def test_host_trouble_is_never_written_down(k, stub, status):
    path = fresh_path(stub)
    url = stub.base + path
    stub.set(path, (status, "text/plain", b"busy"))
    code, e = get_img(k, url)
    assert code == 502 and e.headers.get("Cache-Control") == "no-store"
    assert note(k, url) is None
    stub.image(path)
    assert get_img(k, url)[0] == 200


def test_not_an_image_counts_as_missing(k, stub):
    path = fresh_path(stub)
    url = stub.base + path
    stub.set(path, (200, "text/html", b"<html>nope</html>"))
    assert get_img(k, url)[0] == 404
    assert note(k, url)["missing"] is True


def test_smaller_copies_follow_the_same_rules(k, stub):
    path = fresh_path(stub)
    url = stub.base + path
    assert get_img(k, url)[0] == 404
    p = k.DATA_DIR / "img" / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    p.write_text(json.dumps({"missing": True, "at": time.time() - k.IMG_MISS_SECS - 5}))
    stub.image(path)
    r = run(k.img(url, 0, 640))
    assert r.status_code == 200


# ---- the banner check

def test_proxy_getting_the_picture_clears_an_old_missing(k, stub):
    path = fresh_path(stub)
    url = stub.base + path
    k.db().q("INSERT OR REPLACE INTO banners VALUES (?,?,?)", (url, 0, time.time() - 3600))
    assert k.banner_known(url) is False
    stub.image(path)
    assert get_img(k, url)[0] == 200
    assert k.banner_known(url) is True
    assert k.db().q("SELECT ok FROM banners WHERE url = ?", (url,))[0]["ok"] == 1


def test_transient_error_in_the_banner_check_writes_nothing(k, stub):
    path = fresh_path(stub)
    url = stub.base + path
    stub.set(path, (503, "text/plain", b"busy"))
    got = run(k.banner_check([url], None))
    assert got[url] is None
    assert not k.db().q("SELECT 1 FROM banners WHERE url = ?", (url,))
    stub.image(path)
    assert run(k.banner_check([url], None))[url] is True


def test_personal_rows_trust_a_missing_for_an_hour_only(k, stub):
    url = stub.base + fresh_path(stub)
    k.db().q("INSERT OR REPLACE INTO banners VALUES (?,?,?)", (url, 0, time.time() - 2 * 3600))
    assert k.banner_known(url) is False                               # catalog rows: 3 days
    assert k.banner_known(url, k.PERSONAL_MISS_SECS) is None          # your own rows: asked again
    k.db().q("INSERT OR REPLACE INTO banners VALUES (?,?,?)", (url, 0, time.time() - 600))
    k.BANNER_MEM.clear()
    assert k.banner_known(url, k.PERSONAL_MISS_SECS) is False


# ---- the list of pictures a card can try

def test_art_list_order():
    import app as k
    k.BANNER_MEM.clear()
    bg = "https://images.metahub.space/background/medium/tt1234567/img"
    t = {"background": bg, "thumbnail": "https://episodes.metahub.space/tt1234567/1/2/w780.jpg", "banner": "http://addon.example/b.jpg"}
    assert k.art_list(t) == [bg, "https://addon.example/b.jpg", t["thumbnail"], bg.replace("/medium/", "/large/")]
    # Found missing a minute ago: tried last, after the other size
    k.BANNER_MEM[bg] = (False, time.time() - 60)
    assert k.art_list({"background": bg}) == [bg.replace("/medium/", "/large/"), bg]
    # No background field at all, but an imdb id: metahub's two sizes
    assert k.art_list({"imdb": "tt7654321", "poster": "https://p.example/x.jpg"}) == [
        "https://images.metahub.space/background/medium/tt7654321/img", "https://images.metahub.space/background/large/tt7654321/img"]
    # Nothing wide at all (a poster only): no list, the apps show the poster blurred on the name tile
    assert k.art_list({"poster": "https://p.example/x.jpg", "id": "abc"}) == []
    k.BANNER_MEM.clear()


def test_personal_row_title_without_a_banner_stays_with_a_fallback_list_and_catalog_rows_still_drop(k, stub):
    good = cinemeta_addon(k, stub)
    bad_bg = stub.base + fresh_path(stub)  # 404s
    lib_movie(k, "tnobg", "Late Art", "tt7777777", bg=bad_bg)
    lib_movie(k, "tempty", "Poster Only", "tt8888888", bg=None)
    run(k.refresh_catalogs())
    h = run(k.home(req(), PROFILE))
    recent = shelf(h, "recent")
    assert recent, [s["id"] for s in h["shelves"]]
    by = {x["name"]: x for x in recent["items"]}
    assert "Late Art" in by and "Poster Only" in by          # never filtered
    assert bad_bg in by["Late Art"]["banners"]
    # Background field empty, poster there: metahub's backgrounds from the imdb id to try, then the poster on the tile (in the apps)
    assert by["Poster Only"]["banners"][0].endswith("/background/medium/tt8888888/img") and by["Poster Only"]["poster"]
    # Catalog rows are as before: only titles whose banner is there
    for sid in [s["id"] for s in h["shelves"] if s["id"].startswith("addon-")]:
        assert all(x["imdb"] in good for x in shelf(h, sid)["items"] if x.get("external"))
    assert k.BANNER_STATS["dropped"] > 0
    # The hero: only titles whose banner was checked and is there, and they carry the list too
    assert h["hero"] and all(k.banner_known(x["background"]) is True for x in h["hero"])
    assert all(x["banners"] and x["banners"][0] == x["background"] for x in h["hero"])


def test_hero_never_takes_a_title_whose_banner_could_not_be_told(k, stub):
    cinemeta_addon(k, stub, movies=12, series=6, bad_every=100)
    run(k.refresh_catalogs())
    first = run(k.home(req(), PROFILE))["hero"]
    assert first
    # The host now errors for the first hero title's banner, and its earlier answer is forgotten
    bg = first[0]["background"]
    k.BANNER_MEM.pop(bg, None)
    k.db().q("DELETE FROM banners WHERE url = ?", (bg,))
    stub.set(bg.replace(stub.base, ""), (503, "text/plain", b"busy"))
    k.HOME_FULL.clear()
    hero = run(k.home(req(), PROFILE))["hero"]
    assert hero and bg not in [x["background"] for x in hero]


# ---- Wrapped

def test_wrapped_knows_a_poster_and_background_for_a_stream_saved_without_a_poster(k, stub):
    k.db().q("INSERT OR REPLACE INTO streams (id, url, kind, video_id, name, label, addon, poster, year, added) VALUES (?,?,?,?,?,?,?,?,?,?)",
             ("sabc", "https://x.example/v.mp4", "movie", "tt5555555", "Ted Film", "", "Torrentio", None, "2020", time.time()))
    key, genres, art = k.wrap_title_info({"tid": None, "ref": "sabc", "name": "Ted Film"})
    assert key == "ext:tt5555555"
    assert art["poster"] == "https://images.metahub.space/poster/medium/tt5555555/img"
    assert art["background"] == "https://images.metahub.space/background/medium/tt5555555/img"


def test_wrapped_top_titles_carry_a_background(k, stub):
    import datetime
    k.db().q("DELETE FROM activity")
    k.db().q("DELETE FROM wrapped_cache")
    k.db().q("INSERT OR REPLACE INTO streams (id, url, kind, video_id, name, label, addon, poster, year, added) VALUES (?,?,?,?,?,?,?,?,?,?)",
             ("sted", "https://x.example/t.mp4", "series", "tt10986410:1:1", "Ted Lasso", "", "Torrentio", None, "2020", time.time()))
    first = datetime.datetime.now(k.WRAP_TZ).replace(day=1, hour=12)
    t0 = (first - datetime.timedelta(days=10)).timestamp()
    k.db().q("INSERT INTO activity (profile_id, ref, kind, name, sub, title_id, device, ip, started, last, secs, pos, dur) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
             (1, "sted", "stream", "Ted Lasso", "", None, "TV", "127.0.0.1", t0, t0 + 3600, 3600, 0, 1800))
    period = (first - datetime.timedelta(days=10)).strftime("%Y-%m")
    st = k.wrap_compute(1, period, PROFILE)
    top = st["top"][0]
    assert top["name"] == "Ted Lasso"
    assert top["poster"].endswith("/poster/medium/tt10986410/img")
    assert top["background"].endswith("/background/medium/tt10986410/img")
    # A month kept before backgrounds were in it gets them filled in, the rest stays as it was
    old = {**st, "top": [{kk: v for kk, v in t.items() if kk != "background"} for t in st["top"]], "words": "kept words"}
    k.db().q("INSERT OR REPLACE INTO wrapped_cache VALUES (?,?,?,?)", (1, period, json.dumps(old), time.time()))
    d = run(k.wrap_get(1, period, PROFILE))
    assert d["words"] == "kept words"
    assert d["top"][0]["background"].endswith("/background/medium/tt10986410/img")
    # The shared page says there is one, without the address
    assert k.wrap_public(d, 0)["top"][0]["background"] is True
