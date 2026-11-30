"""The season picker on a Library show page, in a real browser (Playwright with Microsoft Edge, its own Chromium lacks h264).
Every season reads "Season N · X episodes" with no word about where the episodes come from, and the Download season button stays next
to the dropdown for every season, is the same height as it, and downloads the season picked. Picking a season with no file in the
Library used to open another page with no button, so the button looked like it vanished.

Skipped when Playwright or Edge isn't on the machine."""
import socket
import threading
import time

import pytest

from conftest import add_addon
from helpers import DAY, episodes, iso, stream_addon_manifest
from test_series_seasons import lib_show

sync_api = pytest.importorskip("playwright.sync_api")

HDR = {"X-Kino": "1"}
SIZES = {
    "iphone": dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True),
    "ipad": dict(viewport={"width": 820, "height": 1180}, is_mobile=True, has_touch=True),
    "laptop": dict(viewport={"width": 1366, "height": 860}),
}
MEASURE = """() => {
  const b = document.querySelector('#dlSeason'), s = document.querySelector('#seasonPick');
  const h = (e) => (e ? e.getBoundingClientRect().height : null);
  return { hash: location.hash, button: !!b, disabled: b ? b.disabled : null, season: b ? b.dataset.season : null,
           why: (document.querySelector('#dlWhy:not([hidden])') || {}).textContent || '', btnH: h(b), selH: h(s) };
}"""


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


@pytest.fixture
def server(k):
    import uvicorn
    port = free_port()
    # No lifespan: the library scanner and the workers stay off, so the show put in LIB below stays as it is
    srv = uvicorn.Server(uvicorn.Config(k.app, host="127.0.0.1", port=port, lifespan="off", log_level="warning"))
    th = threading.Thread(target=srv.run, daemon=True)
    th.start()
    for _ in range(100):
        if srv.started:
            break
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}"
    srv.should_exit = True
    th.join(5)


def tracker_like(k, stub):
    """S1 and S2 in the Library, S3 half of it, S4 out but not in the Library, S5 not out yet"""
    mid, t0 = "tt0000301", time.time() - 900 * DAY
    vids = (episodes(mid, 1, 4, t0) + episodes(mid, 2, 4, t0 + 150 * DAY) + episodes(mid, 3, 4, t0 + 300 * DAY)
            + episodes(mid, 4, 4, time.time() - 120 * DAY))
    vids += [{"id": f"{mid}:5:{e}", "season": 5, "episode": e, "name": f"S5 Episode {e}", "released": iso(time.time() + (40 + e * 7) * DAY)} for e in (1, 2)]
    add_addon(k, stub.base + "/streams", stream_addon_manifest())
    return lib_show(k, "libpick", mid, "Picker Show", {1: 4, 2: 4, 3: 2}, vids)


def sign_in(k, page, base):
    if not k.db().q("SELECT 1 FROM users WHERE username = ?", ("reece",)):
        k.db().q("INSERT INTO users VALUES (?,?,?,?)", ("reece", k.hash_pw("adminpassword123"), "admin", time.time()))
    r = page.request
    assert r.post(base + "/api/admin/login", headers=HDR, data={"username": "reece", "password": "adminpassword123"}).ok
    profs = r.get(base + "/api/profiles", headers=HDR).json()["profiles"]
    if not any(p["name"] == "Picker" for p in profs):
        r.post(base + "/api/admin/profiles", headers=HDR, data={"name": "Picker", "icon": 1, "kids": 0})
        profs = r.get(base + "/api/profiles", headers=HDR).json()["profiles"]
    me = next(p for p in profs if p["name"] == "Picker")
    assert r.post(base + f"/api/profiles/{me['id']}/select", headers=HDR, data={}).ok


@pytest.mark.parametrize("size", list(SIZES))
def test_every_season_keeps_the_download_button(k, stub, server, size):
    t = tracker_like(k, stub)
    with sync_api.sync_playwright() as pw:
        try:
            br = pw.chromium.launch(channel="msedge", headless=True)
        except Exception as e:  # no Edge on this machine
            pytest.skip(f"Microsoft Edge isn't available: {str(e).splitlines()[0]}")
        try:
            ctx = br.new_context(color_scheme="dark", reduced_motion="reduce", **SIZES[size])
            ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else r.abort())
            asked = []  # which file the download sheet asked about, so the button is known to be wired to the season picked

            def options(route):
                asked.append(route.request.url.rsplit("/", 1)[-1])
                route.fulfill(status=404, content_type="application/json", body='{"detail": "test"}')
            ctx.route("**/api/offline/options/*", options)
            page = ctx.new_page()
            page.goto(server + "/")
            sign_in(k, page, server)
            page.goto(server + f"/#/title/{t['id']}")
            page.wait_for_selector("#seasonPick", state="attached", timeout=15000)
            page.wait_for_timeout(500)
            labels = page.eval_on_selector_all("#seasonPick option", "os => os.map((o) => o.textContent)")
            assert labels[:4] == [f"Season {s} · 4 episodes" for s in (1, 2, 3, 4)]
            assert labels[4].startswith("Season 5 · coming ")
            assert not any(w in " ".join(labels).lower() for w in ("addon", "library", "available", "downloaded"))
            values = page.eval_on_selector_all("#seasonPick option", "os => os.map((o) => o.value)")
            for v in values + values[::-1]:
                page.select_option("#seasonPick", v)
                page.wait_for_timeout(150)
                m = page.evaluate(MEASURE)
                assert m["hash"] == f"#/title/{t['id']}", f"season {v} left the page"
                assert m["button"], f"Download season is gone after picking season {v}"
                assert abs(m["btnH"] - m["selH"]) <= 0.5, f"{size} season {v}: button {m['btnH']}px, dropdown {m['selH']}px"
                assert m["season"] == v
                if v in ("1", "2", "3"):
                    assert not m["disabled"] and not m["why"]
                    asked.clear()
                    page.click("#dlSeason")
                    for _ in range(40):
                        if asked:
                            break
                        page.wait_for_timeout(100)
                    assert asked and asked[0].startswith(f"{t['id']}-{v}-"), f"season {v} button asked for {asked}"
                    page.keyboard.press("Escape")
                else:
                    assert m["disabled"] and m["why"] == ("Nothing to download yet" if v == "5" else "Can't download this season yet")
        finally:
            br.close()
