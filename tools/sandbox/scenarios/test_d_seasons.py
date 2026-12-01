"""(d) Season count. Reported with Tracker: Stremio shows 4 seasons, Kino shows 3. In the fake world Cinemeta has 3 seasons of Tracker and
the TMDB meta addon has 4 (Stremio shows the addon's). Harbor Lights has 4 in both and is the control"""
import pytest

from helpers import known_bug
from tv.harness import open_screen


def seasons_on_page(s, show):
    s.goto(f"#/discover/series/{show}")
    s.page.wait_for_selector("#seasonPick", state="attached", timeout=30000)
    s.wait_idle()
    return s.js("() => { const p = document.querySelector('#seasonPick'); if (!p) return null;"
                " return p.tagName === 'SELECT' ? Array.from(p.options).map(o => o.textContent.trim()) : Array.from(p.querySelectorAll('button, [role=option]')).map(b => b.textContent.trim()) }")


@pytest.mark.parametrize("show,name,want", [
    pytest.param("tt9900101", "Harbor Lights", 4, id="harbor-lights-4-everywhere"),
    pytest.param("tt9900105", "Tracker", 4, id="tracker-4-in-addon-3-in-cinemeta",
                 marks=known_bug("Kino shows 3 seasons of Tracker where Stremio (addon meta) shows 4")),
])
def test_season_count(sandbox, br, record, show, name, want):
    c = sandbox.client()
    t = c.get(f"/api/external/series/{show}").json()
    record["api_season_list"] = t.get("season_list")
    with open_screen(sandbox.url, "tv", br=br, name=f"d-seasons-{name.replace(' ', '-')}", weak=True) as s:
        record["page_seasons"] = seasons_on_page(s, show)
        record["screenshot"] = s.screenshot("title")
    assert len(t.get("season_list") or []) == want, f"/api/external gives seasons {t.get('season_list')}"


@known_bug("After the last episode Cinemeta knows (S3E10) Continue Watching has no next episode, the addon has S4E1")
def test_tracker_next_episode_after_season_3(sandbox, record):
    h = sandbox.client().get("/api/home").json()
    cont = next(s for s in h["shelves"] if s["id"] == "continue")
    tr = [i for i in cont["items"] if i["name"] == "Tracker"]
    record["tracker_cards"] = [{k: i.get(k) for k in ("season", "episode", "next_episode", "recent", "play_vid")} for i in tr]
    assert tr and not tr[0].get("recent") and (tr[0]["season"], tr[0]["episode"]) == (4, 1), record["tracker_cards"]
