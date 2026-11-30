"""Seeds a throwaway Kino for the UX sweep. Test data only.

    python seed.py media WORK     # makes WORK/media (tiny real video files) and the test admin in WORK/data
    python seed.py api            # once the server runs: profiles, history, My List, ratings

The admin is reece / adminpassword123 and only exists in WORK/data.
"""
import os
import subprocess
import sys
import time
from pathlib import Path

BASE = "http://127.0.0.1:" + os.environ.get("UX_PORT", "8650")
ADMIN = ("reece", "adminpassword123")
HDR = {"X-Kino": "1"}

MOVIES = [
    "The Long Night Over the Northern Mountains and the Sea Beyond Them (2021)",
    "Arrival Point (2016)", "Glass Harbour (2019)", "Midnight Express Line (2008)", "Small Wonders (2012)",
    "Paper Moon Kingdom (2020)", "The Quiet Year (2018)", "Red Line (2015)", "Up (2009)",
    "Some Home Video Nobody Can Match (1999)",  # Cinemeta does not know this one
]
SHOWS = {"Harbour Lights (2020)": {1: 6, 2: 3}, "A Very Long Series Name That Goes On And On The Extended Chronicles (2017)": {1: 3}}


def media(work):
    work = Path(work)
    m, d = work / "media", work / "data"
    m.mkdir(parents=True, exist_ok=True)
    d.mkdir(parents=True, exist_ok=True)
    clip = work / "clip.mp4"
    if not clip.exists():
        # 90 seconds, small, h264 and aac so the browser plays it directly
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24",
                        "-f", "lavfi", "-i", "sine=frequency=330", "-t", "90", "-c:v", "libx264", "-preset", "veryfast",
                        "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(clip)], check=True)
    srt = "1\n00:00:01,000 --> 00:00:30,000\nA subtitle line that is long enough to wrap on a phone screen.\n"
    for name in MOVIES:
        f = m / "Movies" / name / f"{name}.1080p.mp4"
        f.parent.mkdir(parents=True, exist_ok=True)
        if not f.exists():
            os.link(clip, f)
        (f.parent / f"{name}.1080p.en.srt").write_text(srt)
    for show, seasons in SHOWS.items():
        base = show.rsplit(" (", 1)[0].replace(" ", ".")
        for s, n in seasons.items():
            for e in range(1, n + 1):
                f = m / "TV" / show / f"Season {s}" / f"{base}.S{s:02d}E{e:02d}.1080p.mp4"
                f.parent.mkdir(parents=True, exist_ok=True)
                if not f.exists():
                    os.link(clip, f)
    # The test admin goes straight into the database
    sys.path.insert(0, os.getcwd())  # run.sh starts this inside the app folder being tested
    import app as k  # noqa: E402  (reads MEDIA_DIR and DATA_DIR from the environment)
    if not k.db().q("SELECT 1 FROM users WHERE username = ?", (ADMIN[0],)):
        k.db().q("INSERT INTO users VALUES (?,?,?,?)", (ADMIN[0], k.hash_pw(ADMIN[1]), "admin", time.time()))
    print("media and admin ready in", work)


def api():
    import httpx
    c = httpx.Client(base_url=BASE, headers=HDR, timeout=30, trust_env=False)

    def call(method, path, body=None):
        r = c.request(method, path, json=body)
        if r.status_code >= 400:
            print("seed:", method, path, r.status_code, r.text[:200])
        return r.json() if r.headers.get("content-type", "").startswith("application/json") else {}

    call("POST", "/api/admin/login", {"username": ADMIN[0], "password": ADMIN[1]})
    have = {p["name"] for p in call("GET", "/api/profiles").get("profiles", [])}
    for name, icon, kids in [("Reece", 1, 0), ("Mum", 3, 0), ("Christopher Alexander", 5, 0), ("Mia", 7, 1)]:
        if name not in have:
            call("POST", "/api/admin/profiles", {"name": name, "icon": icon, "kids": kids})
    profs = call("GET", "/api/profiles").get("profiles", [])
    me = next(p for p in profs if p["name"] == "Reece")
    call("POST", f"/api/profiles/{me['id']}/select", {})
    call("POST", "/api/admin/rescan")
    for _ in range(60):
        lib = call("GET", "/api/library")
        if len(lib.get("titles", [])) >= 10 and not lib.get("scanning"):
            break
        time.sleep(1)
    titles = lib.get("titles", [])
    print("seed: titles", len(titles))
    by = {t.get("name") or t.get("guess_name"): t for t in titles}
    for t in titles[:5]:
        call("POST", "/api/mylist", {"title_id": t["id"]})
    for t in titles[:3]:
        call("POST", "/api/rate", {"title_id": t["id"], "value": 1})
    # Part watched: a film, and an episode of the show
    for name, frac in [("Arrival Point", 0.4), ("The Long Night Over the Northern Mountains and the Sea Beyond Them", 0.7), ("Harbour Lights", 0.3)]:
        t = by.get(name)
        if not t:
            continue
        full = call("GET", f"/api/title/{t['id']}")
        files = full.get("files") or []
        if files:
            f = files[1] if len(files) > 1 else files[0]
            call("POST", "/api/progress", {"file_id": f["id"], "pos": 90 * frac, "dur": 90})
    print("seed: done")


if __name__ == "__main__":
    if sys.argv[1] == "media":
        media(sys.argv[2])
    else:
        api()
