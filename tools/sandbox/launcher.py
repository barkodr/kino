"""Starts a complete Kino sandbox: fake Cinemeta, addons and TorBox, a seeded database, and the real app, all on this machine.

    python tools/sandbox/launcher.py            # runs until Ctrl+C, prints the address
    python tools/sandbox/launcher.py --keep     # keeps the temp folder afterwards (logs, database)

From Python (tests):

    with Sandbox() as sb:
        sb.url, sb.control(torbox={"mode": "slow", "seconds": 8}), sb.fake_log()

Everything lives in one temp folder that is removed on exit. Only the test videos can be cached between runs (KINO_SANDBOX_CACHE).
"""
import argparse
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
APP_DIR = Path(os.environ.get("KINO_SANDBOX_APP_DIR") or REPO / "app")  # another copy of app/ (an older one, to show a bug on main)
sys.path.insert(0, str(HERE / "fakes"))

from media import ensure_videos  # noqa: E402

PY = sys.executable
TV_UA_SUFFIX = " KinoAndroid/5.2 KinoTV"


def free_port(prefer=None):
    for p in ([prefer] if prefer else []) + [0]:
        s = socket.socket()
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)  # like uvicorn, so a port in TIME_WAIT from the last run still counts as free
        try:
            s.bind(("127.0.0.1", p))
            port = s.getsockname()[1]
            s.close()
            return port
        except OSError:
            s.close()
    raise RuntimeError("no free port")


def wait_http(url, secs=40, proc=None, log=None):
    end = time.time() + secs
    last = None
    while time.time() < end:
        if proc is not None and proc.poll() is not None:
            tail = Path(log).read_text()[-3000:] if log and Path(log).exists() else ""
            raise RuntimeError(f"process for {url} exited with {proc.returncode}\n{tail}")
        try:
            r = httpx.get(url, timeout=2)
            if r.status_code < 500:
                return r
        except Exception as e:  # noqa: BLE001
            last = e
        time.sleep(0.2)
    raise RuntimeError(f"{url} didn't answer in {secs}s ({last})")


class Sandbox:
    def __init__(self, app_port=None, torbox_port=7100, keep=False, online=False, cache=None, quiet=True, publish=False):
        # publish: write $TMPDIR/kino-sandbox-current.json so other tools (android/play_check.py) can find this sandbox. Only the
        # command line runner does, tests run several sandboxes and must not take it over
        self.keep, self.online, self.quiet, self.publish = keep, online, quiet, publish
        self.cache = cache or os.environ.get("KINO_SANDBOX_CACHE")
        self.want_app_port, self.want_tb_port = app_port, torbox_port
        self.procs = []
        self.root = None

    # ---- lifecycle
    def start(self):
        self.root = Path(tempfile.mkdtemp(prefix="kino-sandbox-"))
        self.data, self.media, self.logs = self.root / "data", self.root / "media", self.root / "logs"
        for p in (self.data, self.media, self.logs):
            p.mkdir()
        self.videos = Path(self.cache) / "videos" if self.cache else self.root / "videos"
        ensure_videos(self.videos)
        self.make_library()
        self.ports = {"torbox": free_port(self.want_tb_port), "cinemeta": free_port(), "addon": free_port(), "app": free_port(self.want_app_port)}
        self.url = f"http://127.0.0.1:{self.ports['app']}"
        self.fake = {k: f"http://127.0.0.1:{self.ports[k]}" for k in ("torbox", "cinemeta", "addon")}
        # Fakes
        flog = self.logs / "fakes.log"
        self.procs.append(self.spawn([PY, str(HERE / "fakes" / "server.py"), "--cinemeta", str(self.ports["cinemeta"]), "--addon", str(self.ports["addon"]),
                                      "--torbox", str(self.ports["torbox"]), "--videos", str(self.videos)], flog, cwd=HERE / "fakes"))
        for k in ("torbox", "cinemeta", "addon"):
            wait_http(self.fake[k] + "/_health", proc=self.procs[-1], log=flog)
        # Database
        env = self.app_env()
        r = subprocess.run([PY, str(HERE / "seed.py"), json.dumps(self.ports)], cwd=APP_DIR, env=env, capture_output=True, text=True)
        if r.returncode:
            raise RuntimeError("seeding failed:\n" + r.stdout[-2000:] + r.stderr[-4000:])
        # App
        alog = self.logs / "app.log"
        self.procs.append(self.spawn([PY, "-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", str(self.ports["app"]), "--log-level", "warning"],
                                     alog, cwd=APP_DIR, env=env))
        wait_http(self.url + "/healthz", secs=60, proc=self.procs[-1], log=alog)
        self.warm()
        info = {"url": self.url, "ports": self.ports, "root": str(self.root), "logs": str(self.logs), "fakes": self.fake,
                "admin": {"user": "reece", "password": "adminpassword123"}, "profile_id": 1, "pid": os.getpid()}
        (self.root / "sandbox.json").write_text(json.dumps(info, indent=2))
        if self.publish:
            Path(tempfile.gettempdir(), "kino-sandbox-current.json").write_text(json.dumps(info, indent=2))
        return self

    def stop(self):
        for p in reversed(self.procs):
            if p.poll() is None:
                try:
                    os.killpg(p.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
        for p in self.procs:
            try:
                p.wait(8)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(p.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
        self.procs = []
        cur = Path(tempfile.gettempdir(), "kino-sandbox-current.json")
        try:
            if self.publish and cur.exists() and json.loads(cur.read_text()).get("root") == str(self.root):
                cur.unlink()
        except (OSError, ValueError):
            pass
        if self.root and not self.keep:
            shutil.rmtree(self.root, ignore_errors=True)

    def __enter__(self):
        try:
            return self.start()
        except BaseException:
            self.stop()
            raise

    def __exit__(self, *a):
        self.stop()

    def spawn(self, cmd, log, cwd, env=None):
        fh = open(log, "ab")
        return subprocess.Popen(cmd, cwd=cwd, env=env or os.environ.copy(), stdout=fh, stderr=subprocess.STDOUT, start_new_session=True)

    def app_env(self):
        env = os.environ.copy()
        env.update({
            "MEDIA_DIR": str(self.media), "DATA_DIR": str(self.data), "KINO_SECRET": "testsecret-sandbox-only", "COOKIE_SECURE": "0",
            "ASSUME_MOUNTED": "1", "HOME_ADDON_ROWS": "on", "ADDON_ALLOW_PRIVATE": "1", "TORBOX_API_KEY": "x", "TORBOX_API": self.fake["torbox"] + "/v1/api",
            "CINEMETA_URL": self.fake["cinemeta"] + "/cinemeta", "KINO_SANDBOX_IMG": self.fake["cinemeta"] + "/_img",
            "SEMANTIC_SEARCH": "0", "SYNC_STATUS": str(self.data / "sync-status.json"), "WATCHDOG_STATUS": str(self.data / "watchdog.json"),
            "BACKUP_DIR": str(self.data / "backups"), "INTRODB_URL": "http://127.0.0.1:9", "PYTHONPATH": str(APP_DIR),
            "PYTHONDONTWRITEBYTECODE": "1",
        })
        for k in ("ANTHROPIC_API_KEY", "TMDB_API_KEY", "UK_PROXY", "SMTP_HOST", "SMTP_USER", "SMTP_PASS"):
            env.pop(k, None)
        if not self.online:
            # Nothing reaches the internet: every outside request goes to a closed port and fails at once, only this machine is direct.
            # Keeps Home the same on every run (no British TV rows from TVmaze, no real Cinemeta)
            dead = "http://127.0.0.1:9"
            env.update({"HTTP_PROXY": dead, "HTTPS_PROXY": dead, "ALL_PROXY": dead, "http_proxy": dead, "https_proxy": dead, "all_proxy": dead,
                        "NO_PROXY": "127.0.0.1,localhost", "no_proxy": "127.0.0.1,localhost"})
        return env

    def make_library(self):
        """A small Storage Box, as hard links to the test video: a film, and three shows that are in My List with new episodes"""
        src = self.videos / "episode.mp4"
        # Orbit of Ash: Cinemeta has no background for it, so its Library card has a poster and no banner
        items = [("torrents/Glass Orchard (2018)/Glass.Orchard.2018.1080p.WEB-DL.mp4",), ("torrents/Orbit of Ash (2025)/Orbit.of.Ash.2025.1080p.WEB-DL.mp4",)] + \
                [(f"torrents/Little.Foxes.S02.1080p.WEB-DL/Little.Foxes.S02E0{e}.1080p.WEB-DL.mp4",) for e in (1, 2, 3)] + \
                [(f"torrents/Ridge.Patrol.S02.1080p.WEB-DL/Ridge.Patrol.S02E0{e}.1080p.WEB-DL.mp4",) for e in (1, 2)] + \
                [(f"torrents/Mercy.Bay.S03.1080p.WEB-DL/Mercy.Bay.S03E0{e}.1080p.WEB-DL.mp4",) for e in (1, 2, 3, 4)]
        for (rel,) in items:
            p = self.media / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            try:
                os.link(src, p)
            except OSError:
                shutil.copy(src, p)

    def warm(self):
        """Opens the shows once like a person would have (title pages), so Kino has their details cached. Continue Watching needs that to
        work out the next episode of a show that is only on the addons"""
        c = self.client()
        try:
            for show in ("tt9900103", "tt9900101", "tt9900104", "tt9900107", "tt9900106", "tt9900102", "tt9900105"):
                c.get(f"/api/external/series/{show}")
            for mid in ("tt9900001", "tt9900004"):
                c.get(f"/api/external/movie/{mid}")
            # A profile that has been used for a while: an interest (gives Top Picks), My List, a few thumbs (Loved by the Family)
            c.post("/api/interests", json={"name": "Drama", "kind": "genre"})
            for kind, mid in (("movie", "tt9900009"), ("series", "tt9900102"), ("movie", "tt9900006"), ("series", "tt9900105")):
                c.post("/api/mylist", json={"kind": kind, "id": mid})
            for tid, v in (("ext:movie/tt9900009", 2), ("ext:series/tt9900101", 1), ("ext:movie/tt9900005", -1)):
                c.post("/api/rate", json={"title_id": tid, "value": v})
            self.make_new_episodes(c)
        finally:
            c.close()

    def make_new_episodes(self, c):
        """The New Episodes in My List row: the Storage Box shows go in My List as if added a week ago, so their files (made just now)
        count as new episodes"""
        want = {"Little Foxes", "Ridge Patrol", "Mercy Bay"}
        end = time.time() + 60
        ids = {}
        while time.time() < end and len(ids) < len(want):
            for t in c.get("/api/library").json().get("titles", []):
                # Matched too (an imdb id): the New Episodes rules need the episodes' air dates (docs/new-episodes.md)
                if t.get("name") in want and t.get("id") and t.get("kind") == "series" and t.get("imdb"):
                    ids[t["name"]] = t["id"]
            if len(ids) < len(want):
                time.sleep(1)
        for name in ("Mercy Bay", "Ridge Patrol", "Little Foxes"):
            if name in ids:
                c.post("/api/mylist", json={"title_id": ids[name]})
        import sqlite3
        db = sqlite3.connect(str(self.data / "kino.db"), timeout=10)
        try:
            db.execute("UPDATE mylist SET added = added - 7 * 86400, checked = checked - 7 * 86400 WHERE title_id IS NOT NULL")
            db.commit()
        finally:
            db.close()
        self.new_episode_shows = sorted(ids)

    # ---- helpers for tests
    def client(self, profile=1, admin=False):
        """An httpx client for the app with the profile picked (and signed in as admin if asked)"""
        c = httpx.Client(base_url=self.url, headers={"X-Kino": "1"}, timeout=60)
        if profile:
            c.post(f"/api/profiles/{profile}/select").raise_for_status()
        if admin:
            c.post("/api/admin/login", json={"username": "reece", "password": "adminpassword123"}).raise_for_status()
        return c

    def control(self, **kw):
        """Switches fake behaviours, e.g. control(torbox={"mode": "slow", "seconds": 8}), control(reset=True)"""
        r = httpx.post(self.fake["torbox"] + "/_control", json=kw, timeout=10)
        r.raise_for_status()
        return r.json()["config"]

    def fake_log(self, since=0):
        return httpx.get(self.fake["torbox"] + "/_control", params={"since": since}, timeout=10).json()["log"]

    def app_log(self):
        try:
            return (self.logs / "app.log").read_text()
        except OSError:
            return ""


def main():
    ap = argparse.ArgumentParser(description="Run the Kino sandbox until Ctrl+C")
    ap.add_argument("--port", type=int, default=8282, help="app port (a free one is used if taken)")
    ap.add_argument("--torbox-port", type=int, default=7100)
    ap.add_argument("--keep", action="store_true", help="keep the temp folder (logs, database) after exit")
    ap.add_argument("--online", action="store_true", help="let the app reach the internet (Home then changes from run to run)")
    a = ap.parse_args()
    sb = Sandbox(app_port=a.port, torbox_port=a.torbox_port, keep=a.keep, online=a.online, publish=True)
    stop = {"now": False}

    def bye(*_):
        stop["now"] = True
    signal.signal(signal.SIGINT, bye)
    signal.signal(signal.SIGTERM, bye)
    try:
        sb.start()
        print(f"Kino sandbox is up: {sb.url}", flush=True)
        print(f"  profile Sam is seeded, admin reece / adminpassword123 (test data only)")
        print(f"  TV mode in a browser: {sb.url}/?tv=1")
        print(f"  fakes: torbox {sb.fake['torbox']}  cinemeta {sb.fake['cinemeta']}/cinemeta  addons {sb.fake['addon']}")
        print(f"  switch behaviours: curl -X POST {sb.fake['torbox']}/_control -d '{{\"torbox\":{{\"mode\":\"slow\",\"seconds\":8}}}}'")
        print(f"  logs: {sb.logs}   info: {sb.root / 'sandbox.json'}")
        print("Ctrl+C stops everything and removes the temp folder", flush=True)
        while not stop["now"]:
            time.sleep(0.5)
            if any(p.poll() is not None for p in sb.procs):
                print("a sandbox process stopped, see the logs:", sb.logs, file=sys.stderr)
                print(sb.app_log()[-2000:], file=sys.stderr)
                break
    finally:
        sb.stop()
        print("sandbox stopped" + (f", kept {sb.root}" if a.keep else ", temp folder removed"))


if __name__ == "__main__":
    main()
