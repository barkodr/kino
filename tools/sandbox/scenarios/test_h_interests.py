"""(h) Interests from two months of streaming. Reported: weeks of watching through the addons (TorBox), and Settings > Interests still said
'No interests yet. Add some below, or watch a few things and Kino will pick some up.'

The sandbox profile Sam gets about two months of history, all of it streamed from the addons (nothing from the Storage Box), most of the
titles never opened on a title page (so Kino has to look their details up). Then:
- the interests API has picked-up interests and a status line, within half a minute (on main it stays empty, run it against main with
  KINO_SANDBOX_APP_DIR pointing at a copy of main's app/ to see that)
- Settings > Interests shows them at 390x844 (phone), 1366x860 (laptop) and 960x540 (TV user agent), screenshots in the artifacts
- Home still opens with general rows first and the personal rows within the mix
"""
import sqlite3
import time

from tv.harness import open_screen

import world

DAY = 86400


def seed_two_months(sb):
    """Streams and progress the way Kino writes them, spread over 60 days: every film and the first episodes of every show in the fake world"""
    db = sqlite3.connect(str(sb.data / "kino.db"), timeout=10)
    now = time.time()
    rows = []
    for n, m in enumerate(world.MOVIES):
        rows.append((m[0], "movie", m[0], m[1], now - (n * 5 + 1) * DAY))
    for n, s in enumerate(world.SERIES):
        for e in range(1, 5):
            rows.append((f"{s[0]}:1:{e}", "series", s[0], s[1], now - (n * 6 + 2) * DAY - e * 3600))
    try:
        for vid, kind, mid, name, ts in rows:
            sid = "s" + f"int{abs(hash(vid)) % 10 ** 12:012d}"
            db.execute("INSERT OR REPLACE INTO streams (id, url, kind, video_id, name, label, addon, poster, year, added) VALUES (?,?,?,?,?,?,?,?,?,?)",
                       (sid, "http://127.0.0.1:9/x.mp4", kind, vid, name, "1080p", "Torrentio", world.POSTER.format(id=mid), "2020", ts))
            db.execute("INSERT OR REPLACE INTO watch VALUES (?,?,?,?,?,?)", (1, sid, 1490, 1500, 1, ts))
        # A profile whose interests were never worked out, like Reece's before this change (the sandbox adds Drama by hand, that stays)
        db.commit()
    finally:
        db.close()
    return len(rows)


def wait_interests(c, secs=40):
    end = time.time() + secs
    r = {}
    while time.time() < end:
        r = c.get("/api/interests").json()
        if any(i.get("auto") for i in r.get("interests", [])):
            return r
        time.sleep(2)
    return r


def test_two_months_of_streaming_gives_interests(fresh_sandbox, br, record, art):
    sb = fresh_sandbox
    n = seed_two_months(sb)
    c = sb.client()
    try:
        r = wait_interests(c)
        record["interests"] = r.get("interests")
        record["status"] = r.get("status")
        auto = [i["name"] for i in r.get("interests", []) if i.get("auto")]
        assert auto, f"no interests picked up from {n} streamed films and episodes: {r}"
        assert "Drama" in [i["name"] for i in r["interests"]]  # the one added by hand is kept
        st = r["status"]
        assert st["code"] == "ok" and st["titles"] >= 10, st
        if "Refresh" in str(r):
            pass
        rr = c.post("/api/interests/refresh")
        assert rr.status_code == 200, rr.text
        assert c.post("/api/interests/refresh").status_code == 429  # rate limited
        h = c.get("/api/home").json()
        rows = h["shelves"]
        record["home"] = [(s["id"], s.get("mix")) for s in rows]
        after_own = [s for s in rows if s.get("mix") != "own"]
        assert after_own and after_own[0].get("mix") == "general"
        assert sum(1 for s in rows[:6] if s.get("mix") == "personal") <= 2
        assert rows[-1]["id"] == "mylist"
    finally:
        c.close()
    shots = {}
    for screen in ("iphone", "laptop", "tv"):
        with open_screen(sb.url, screen, br=br, artifacts=art) as s:
            s.page.evaluate("() => { try { localStorage.setItem('kino-settings-tab', 'you'); } catch (e) {} }")
            s.goto("#/settings")
            s.page.wait_for_selector("#intCard .int-chip", timeout=20000)
            s.page.locator("#intCard").scroll_into_view_if_needed()
            path = art / f"interests-{screen}.png"
            s.page.locator("#intCard").screenshot(path=str(path))
            shots[screen] = str(path)
            text = s.page.locator("#intCard").inner_text()
            assert "No interests yet" not in text
            assert "Updated" in text and "things you watched" in text, text
            # Normal focusable controls in order: the chips, Keep, the add field, Refresh Now, the rows setting
            assert s.page.locator("#intRefresh").count() == 1 and s.page.locator("#intMode").count() == 1
    record["screenshots"] = shots
