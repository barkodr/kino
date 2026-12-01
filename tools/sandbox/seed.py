"""Seeds a fresh Kino database for the sandbox. Runs with the app's environment (DATA_DIR and so on) before the app starts, and uses
the app's own functions so the rows look exactly like ones Kino makes itself.

What it makes:
- admin reece / adminpassword123 (test data only)
- profile "Sam" (id 1) with watch history, and profile "Kid" (kids)
- the fake Cinemeta, Torrentio and TMDB addons installed
- Continue Watching for Sam (newest first), see CONTINUE below
"""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE / "fakes"))

import world  # noqa: E402

ADMIN = ("reece", "adminpassword123")

# (video id, kind, position, duration, watched, minutes ago). The duration is the test file's real length (1500 s), so a resume lands
# inside the file
D = world.VIDEO_SECONDS
CONTINUE = [
    ("tt9900103:2:4", "series", D - 10, D, 1, 5),  # Night Shift: S2E4 finished, so the card is S2E5 "Next episode"
    ("tt9900101:3:2", "series", 600, D, 0, 10),    # Harbor Lights: S3E2 part way, the card resumes it at 10:00
    ("tt9900001", "movie", 400, D, 0, 15),         # Paper Harbor: film part way, has a background
    ("tt9900104:1:6", "series", D - 10, D, 1, 20), # Coastline: S1E6 (last of season 1) finished, so next is S2E1
    ("tt9900107:1:2", "series", 1200, D, 0, 25),   # The Long Watch: deep into a long episode (20:00)
    ("tt9900004", "movie", 300, D, 0, 30),         # Northern Static: film part way, NO background
    ("tt9900106:1:3", "series", 200, D, 0, 35),    # Static Bloom: show part way, NO background
    ("tt9900102:7:12", "series", D - 10, D, 1, 40),  # Evergreen Street: long running (12 seasons), S7E12 done, next S7E13
    ("tt9900105:3:10", "series", D - 10, D, 1, 45),  # Tracker: S3E10 done. Cinemeta has 3 seasons, the TMDB addon has 4
    # The Long Voyage: has a banner now, Kino's image cache still says it has none. Last in progress, so the cards above keep their places
    ("tt9900013", "movie", 500, D, 0, 50),
]
# Earlier episodes that were finished, so the shows look properly under way
HISTORY = [
    ("tt9900103:2:3", "series", D - 10, D, 1, 60 * 24),
    ("tt9900101:3:1", "series", D - 10, D, 1, 60 * 24),
    ("tt9900104:1:5", "series", D - 10, D, 1, 60 * 24 * 2),
    ("tt9900105:3:9", "series", D - 10, D, 1, 60 * 24 * 3),
]
# The New Episodes shows were watched up to the new episodes a month ago (docs/new-episodes.md: a card only when caught up): Little Foxes season 1,
# Ridge Patrol season 1, Mercy Bay seasons 1 and 2 and S3E1-2. Played from the addons, so they are the oldest rows and come last everywhere
CAUGHT_UP = [(f"{sid}:{sn}:{ep}", "series", D - 10, D, 1, 60 * 24 * 30 + 40 - n)  # in order: each show's last episode is its newest row
             for n, (sid, sn, ep) in enumerate([("tt9900108", 1, e) for e in range(1, 11)] + [("tt9900109", 1, e) for e in range(1, 9)]
                                               + [("tt9900110", sn, e) for sn in (1, 2) for e in range(1, 9)] + [("tt9900110", 3, 1), ("tt9900110", 3, 2)])]


def main():
    ports = json.loads(sys.argv[1])
    import app as k
    d = k.db()
    now = time.time()
    if not d.q("SELECT 1 FROM users WHERE username = ?", (ADMIN[0],)):
        d.q("INSERT INTO users VALUES (?,?,?,?)", (ADMIN[0], k.hash_pw(ADMIN[1]), "admin", now))
    # Kino makes a first profile by itself, that one becomes Sam (id 1) and a kids profile is added next to it
    if not d.q("SELECT 1 FROM profiles"):
        d.q("INSERT INTO profiles (name, icon, prefs, created) VALUES (?,?,?,?)", ("Sam", 3, json.dumps(k.DEFAULT_PREFS), now))
    d.q("UPDATE profiles SET name = 'Sam' WHERE id = 1")
    if not d.q("SELECT 1 FROM profiles WHERE name = 'Kid'"):
        d.q("INSERT INTO profiles (name, icon, prefs, created, kids, image, folder) VALUES (?,?,?,?,?,?,?)",
            ("Kid", 7, json.dumps(k.DEFAULT_PREFS), now, 1, None, None))
    sys.path.insert(0, str(HERE / "fakes"))
    import server as fk
    addons = [(f"http://127.0.0.1:{ports['cinemeta']}/cinemeta/manifest.json", fk.cinemeta_manifest()),
              (f"http://127.0.0.1:{ports['addon']}/torrentio/manifest.json", fk.torrentio_manifest()),
              (f"http://127.0.0.1:{ports['addon']}/tmdb/manifest.json", fk.tmdb_manifest())]
    for url, man in addons:
        if not d.q("SELECT 1 FROM addons WHERE url = ?", (url,)):
            d.q("INSERT INTO addons (url, manifest, enabled, hidden, added, updated) VALUES (?,?,?,?,?,?)", (url, json.dumps(man), 1, "[]", now, now))

    # The streams Kino would have saved when these were played: the first (1080p, cached) source of each, with the same id Kino makes
    base = f"http://127.0.0.1:{ports['addon']}/torrentio"
    pid = 1
    for vid, kind, pos, dur, watched, ago in CONTINUE + HISTORY + CAUGHT_UP:
        st = world.streams_for(kind, vid, base)[0]
        url = st["url"]
        sid = "s" + k.short_id(f"{kind}:{vid}:{url}")[:15]
        t = world.find(vid.split(":")[0])
        label = " ".join(str(x).strip() for x in (st.get("name"), st.get("title")) if x)
        # Named columns: the app adds columns to this table over time (headers came with the addon proxy headers)
        d.q("INSERT OR REPLACE INTO streams (id, url, kind, video_id, name, label, addon, poster, year, added) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (sid, url, kind, vid, t[1], label[:200], "Torrentio", world.POSTER.format(id=t[0]), str(t[2]), now - ago * 60))
        k.put_watch(pid, sid, pos, dur, watched, now=now - ago * 60)
    stale_art(k, now)
    wrapped_month(k, d, base, now)
    print(json.dumps({"ok": True, "streams": len(CONTINUE + HISTORY + CAUGHT_UP)}))


def stale_art(k, now):
    """The Long Voyage's banner and poster were asked for before the art existed: the image cache has a "no picture" note for them (the
    old kind, kept for ever before the fix) and the banner check said missing two days ago. The fake metahub has both pictures now"""
    import hashlib
    for url in (world.BACKGROUND.format(id="tt9900013"), world.POSTER.format(id="tt9900013")):
        f = Path(k.DATA_DIR) / "img" / hashlib.sha1(url.encode()).hexdigest()
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"")
        Path(str(f) + ".json").write_text(json.dumps({"missing": True}))
    k.db().q("INSERT OR REPLACE INTO banners VALUES (?,?,?)", (world.BACKGROUND.format(id="tt9900013"), 0, now - 2 * 86400))


def wrapped_month(k, d, base, now):
    """Last month's Kino Wrapped for Sam: The Long Voyage first (stale image cache), Northern Static (no banner, poster fine), Orbit of Ash
    (a stream saved with no poster, details never looked up) and Paper Harbor (all pictures fine)"""
    import datetime
    first = datetime.datetime.now(k.WRAP_TZ).replace(day=1, hour=12, minute=0, second=0, microsecond=0)
    mid = (first - datetime.timedelta(days=12)).timestamp()
    st = world.streams_for("movie", "tt9900012", base)[0]
    sid = "s" + k.short_id(f"movie:tt9900012:{st['url']}")[:15]
    d.q("INSERT OR REPLACE INTO streams (id, url, kind, video_id, name, label, addon, poster, year, added) VALUES (?,?,?,?,?,?,?,?,?,?)",
        (sid, st["url"], "movie", "tt9900012", "Orbit of Ash", "Torrentio 1080p", "Torrentio", None, "2025", mid))
    rows = [("tt9900013", "The Long Voyage", 4 * 3600), ("tt9900004", "Northern Static", 3 * 3600), (None, "Orbit of Ash", 2 * 3600),
            ("tt9900001", "Paper Harbor", 3600)]
    for i, (mid_, name, secs) in enumerate(rows):
        ref = sid if mid_ is None else "s" + k.short_id(f"movie:{mid_}:{world.streams_for('movie', mid_, base)[0]['url']}")[:15]
        for day in range(2):
            t0 = mid - (i * 2 + day) * 86400
            d.q("INSERT INTO activity (profile_id, ref, kind, name, sub, title_id, device, ip, started, last, secs, pos, dur) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (1, ref, "stream", name, "", None, "Edge", "127.0.0.1", t0, t0 + secs / 2, secs / 2, 0, D))


if __name__ == "__main__":
    main()
