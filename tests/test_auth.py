# Tests for getting into Kino: the gate, device approval, profiles and the admin sign in. See docs/auth.md
# They start the real app on a free port with a throwaway data folder, nothing touches the internet.
# Run: python -m pytest -q tests/test_auth.py  (from the repo root, with the app's requirements and pytest installed)
import hashlib
import os
import secrets
import socket
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

APP = Path(__file__).resolve().parent.parent / "app"
H = {"X-Kino": "1"}
OUTSIDE = "203.0.113.9"  # an address that isn't on the allow list (only 127.x is, as loopback)
TEST_PW = "adminpassword123"  # test data only, production refuses it
CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
TV_UA = "Mozilla/5.0 (Linux; Android 12; BRAVIA 4K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 KinoAndroid/5.2 KinoTV"


def old_hash(pw, n=2**14):
    """An admin hash made the way Kino made them before this change"""
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=n, r=8, p=1, dklen=32, maxmem=256 * 1024 * 1024)
    return f"scrypt${n}$8$1${salt.hex()}${h.hex()}"


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class Server:
    def __init__(self, root, **env):
        self.root = Path(root)
        self.data = self.root / "data"
        (self.root / "media").mkdir(parents=True, exist_ok=True)
        self.data.mkdir(parents=True, exist_ok=True)
        self.env = {**os.environ, "MEDIA_DIR": str(self.root / "media"), "DATA_DIR": str(self.data), "KINO_SECRET": "test-secret-not-real-1234",
                    "COOKIE_SECURE": "0", "ASSUME_MOUNTED": "1", "OFFLINE_META": "1", "ADDON_ALLOW_PRIVATE": "1", "TORBOX_API_KEY": "x",
                    "TORBOX_API": "http://127.0.0.1:9", "BACKUP_DIR": str(self.root / "backups"), "WATCHDOG_STATUS": str(self.root / "wd.json"),
                    "SYNC_STATUS": str(self.root / "sync.json"), "SMTP_HOST": "", "SMTP_USER": "", "SMTP_PASS": "", **env}
        self.proc = None
        self.log = self.root / "server.log"

    def start(self):
        self.port = free_port()
        self.url = f"http://127.0.0.1:{self.port}"
        self.proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--port", str(self.port)], cwd=APP, env=self.env,
                                     stdout=open(self.log, "ab"), stderr=subprocess.STDOUT)
        for _ in range(120):
            try:
                if httpx.get(self.url + "/healthz", timeout=1).status_code == 200:
                    return self
            except httpx.HTTPError:
                pass
            time.sleep(0.25)
        raise RuntimeError("Kino didn't start: " + self.log.read_text()[-2000:])

    def stop(self):
        if self.proc:
            self.proc.terminate()
            self.proc.wait(10)
            self.proc = None

    def sql(self, q, args=()):
        c = sqlite3.connect(str(self.data / "kino.db"), timeout=10)
        try:
            rows = c.execute(q, args).fetchall()
            c.commit()
            return rows
        finally:
            c.close()

    def cli(self, *args, stdin=None):
        return subprocess.run([sys.executable, "app.py", *args], cwd=APP, env=self.env, input=stdin, capture_output=True, text=True, timeout=60)

    def client(self, ip=None, ua=CHROME_MAC):
        hd = {"User-Agent": ua}
        if ip:
            hd["X-Real-IP"] = ip
        return httpx.Client(base_url=self.url, headers=hd, timeout=20)


def add_admin(srv, name="reece", pw=TEST_PW, n=2**14):
    srv.sql("CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, pw TEXT NOT NULL, role TEXT NOT NULL, created REAL)")
    srv.sql("INSERT OR REPLACE INTO users VALUES (?,?,?,?)", (name, old_hash(pw, n), "admin", time.time()))


@pytest.fixture(scope="module")
def srv(tmp_path_factory):
    s = Server(tmp_path_factory.mktemp("kino"))
    add_admin(s)
    s.start()
    yield s
    s.stop()


def admin_client(srv, ip="127.0.0.1"):
    a = srv.client(ip)
    a.get("/")  # gets a device cookie first, an admin sign in is tied to it
    r = a.post("/api/admin/login", headers=H, json={"username": "reece", "password": TEST_PW})
    assert r.status_code == 200, r.text
    return a


def new_device(srv, ip=OUTSIDE, ua=TV_UA):
    d = srv.client(ip, ua)
    r = d.get("/gate")
    assert r.status_code == 200
    assert d.cookies.get("kino_device")
    return d


# ---------------------------------------------------------------- the gate

def test_outside_is_blocked(srv):
    d = new_device(srv)
    assert d.get("/api/home").status_code == 403
    assert d.get("/api/profiles").status_code == 403
    assert d.get("/api/gate").status_code == 403
    assert d.get("/api/admin/devices").status_code == 403
    # loopback counts as an allowed network
    assert srv.client().get("/api/gate").status_code == 204


def test_gate_page_leads_with_the_device_code(srv):
    d = new_device(srv)
    page = d.get("/gate").text
    # the device code and the Ask for Access button come before the email sign in, and nothing is hidden in a closed section
    assert page.index('id="askBtn"') < page.index('id="signForm"')
    assert "<details" not in page
    assert 'autocomplete="username"' in page and 'autocomplete="current-password"' in page
    st = d.get("/api/gate/status").json()
    assert st["status"] == "none" and st["allowed"] is False
    assert st["name_hint"] == "Android TV"
    assert st["signup"] is False  # no mail server here, so no Create Account


def test_pairing_flow_one_press(srv):
    d = new_device(srv)
    r = d.post("/api/gate/request", headers=H, json={})  # no name typed, like a TV remote user
    assert r.json()["status"] == "pending"
    st = d.get("/api/gate/status").json()
    assert st["status"] == "pending" and st["name"] == "Android TV"
    a = admin_client(srv)
    devs = a.get("/api/admin/devices").json()["devices"]
    assert any(x["code"] == st["code"] and x["status"] == "pending" for x in devs)
    assert a.post("/api/admin/devices", headers=H, json={"code": st["code"].lower().replace("-", "")}).status_code == 200
    assert d.get("/api/gate/status").json()["allowed"] is True
    assert d.get("/api/gate").status_code == 204
    pid = d.get("/api/profiles").json()["profiles"][0]["id"]
    assert d.post(f"/api/profiles/{pid}/select", headers=H).status_code == 200
    assert d.get("/api/home").status_code == 200
    # It keeps working from another network, the approval belongs to the device and not the address
    d.headers["X-Real-IP"] = "198.51.100.77"
    assert d.get("/api/home").status_code == 200


def test_wrong_code_and_code_of_a_device_that_never_asked(srv):
    a = admin_client(srv)
    r = a.post("/api/admin/devices", headers=H, json={"code": "ZZZ-ZZZ"})
    assert r.status_code == 404 and "Ask for Access" in r.json()["detail"]
    d = new_device(srv, ip="203.0.113.20")
    code = d.get("/api/gate/status").json()["code"]
    assert a.post("/api/admin/devices", headers=H, json={"code": code}).status_code == 404
    assert d.get("/api/home").status_code == 403


def test_code_is_bound_to_its_device(srv):
    """Approving one device's code never lets another device in, and approving it twice changes nothing"""
    a = admin_client(srv)
    d1, d2 = new_device(srv, ip="203.0.113.30"), new_device(srv, ip="203.0.113.30")
    d1.post("/api/gate/request", headers=H, json={})
    code = d1.get("/api/gate/status").json()["code"]
    assert a.post("/api/admin/devices", headers=H, json={"code": code}).status_code == 200
    assert a.post("/api/admin/devices", headers=H, json={"code": code}).status_code == 200
    assert d1.get("/api/home").status_code in (200, 409)
    assert d2.get("/api/home").status_code == 403
    # a made up or copied device cookie that the server never saw does nothing
    d3 = srv.client("203.0.113.30")
    d3.cookies.set("kino_device", secrets.token_urlsafe(32))
    assert d3.get("/api/home").status_code == 403


def test_expired_request(srv):
    a = admin_client(srv)
    d = new_device(srv, ip="203.0.113.40")
    d.post("/api/gate/request", headers=H, json={})
    code = d.get("/api/gate/status").json()["code"]
    srv.sql("UPDATE devices SET created = ? WHERE code = ?", (time.time() - 8 * 86400, code))
    new_device(srv, ip="203.0.113.41").post("/api/gate/request", headers=H, json={})  # any new request clears old ones
    assert a.post("/api/admin/devices", headers=H, json={"code": code}).status_code == 404
    assert d.get("/api/gate/status").json()["status"] == "none"  # it can simply ask again


def test_revoked_device(srv):
    a = admin_client(srv)
    d = new_device(srv, ip="203.0.113.50")
    d.post("/api/gate/request", headers=H, json={"name": "Phone"})
    code = d.get("/api/gate/status").json()["code"]
    a.post("/api/admin/devices", headers=H, json={"code": code})
    assert d.get("/api/gate").status_code == 204
    did = [x for x in a.get("/api/admin/devices").json()["devices"] if x["code"] == code][0]["id"]
    assert a.delete(f"/api/admin/devices/{did}", headers=H).status_code == 200
    assert d.get("/api/gate").status_code == 403
    assert d.get("/api/home").status_code == 403
    assert d.post("/api/gate/request", headers=H, json={}).json()["status"] == "pending"


def test_turned_down_device_is_listed_and_can_be_undone(srv):
    a = admin_client(srv)
    d = new_device(srv, ip="203.0.113.60")
    d.post("/api/gate/request", headers=H, json={})
    code = d.get("/api/gate/status").json()["code"]
    did = [x for x in a.get("/api/admin/devices").json()["devices"] if x["code"] == code][0]["id"]
    a.put(f"/api/admin/devices/{did}", headers=H, json={"status": "denied"})
    assert d.get("/api/gate/status").json()["status"] == "denied"
    assert d.post("/api/gate/request", headers=H, json={}).json()["status"] == "denied"  # it can't make itself pending again
    assert d.get("/api/home").status_code == 403
    listed = [x for x in a.get("/api/admin/devices").json()["devices"] if x["id"] == did]
    assert listed and listed[0]["status"] == "denied"
    assert a.put(f"/api/admin/devices/{did}", headers=H, json={"status": "allowed"}).status_code == 200
    assert d.get("/api/gate").status_code == 204


def test_waiting_list_cap_per_address(srv):
    ip = "203.0.113.70"
    for _ in range(3):
        assert new_device(srv, ip=ip).post("/api/gate/request", headers=H, json={}).status_code == 200
    r = new_device(srv, ip=ip).post("/api/gate/request", headers=H, json={})
    assert r.status_code == 429
    # another address is not affected
    assert new_device(srv, ip="203.0.113.71").post("/api/gate/request", headers=H, json={}).status_code == 200


def test_csrf_header_needed(srv):
    a = admin_client(srv)
    assert a.post("/api/admin/devices", json={"this": True}).status_code == 403
    assert a.post("/api/admin/logout").status_code == 403
    assert srv.client().post("/api/admin/login", json={"username": "reece", "password": TEST_PW}).status_code == 403
    d = new_device(srv, ip="203.0.113.80")
    assert d.post("/api/gate/request", json={}).status_code == 403


# ---------------------------------------------------------------- admin

def test_admin_cookie_flags_and_no_secret_in_body(srv):
    a = srv.client()
    a.get("/")
    r = a.post("/api/admin/login", headers=H, json={"username": "reece", "password": TEST_PW})
    sc = [v for k, v in r.headers.multi_items() if k == "set-cookie" and v.startswith("kino_admin=")][0].lower()
    assert "httponly" in sc and "samesite=lax" in sc and "path=/" in sc
    assert TEST_PW not in r.text
    tok = a.cookies.get("kino_admin")
    # only the hash of the token is stored
    assert not srv.sql("SELECT 1 FROM sessions WHERE token_hash = ?", (tok,))
    assert srv.sql("SELECT 1 FROM sessions WHERE token_hash = ?", (hashlib.sha256(tok.encode()).hexdigest(),))


def test_admin_hash_is_upgraded_on_sign_in(srv):
    add_admin(srv, "upgrade", "a long test password 42", n=2**14)
    a = srv.client()
    a.get("/")
    assert a.post("/api/admin/login", headers=H, json={"username": "upgrade", "password": "a long test password 42"}).status_code == 200
    stored = srv.sql("SELECT pw FROM users WHERE username = 'upgrade'")[0][0]
    assert stored.startswith("scrypt$131072$8$1$")
    a2 = srv.client()
    a2.get("/")
    assert a2.post("/api/admin/login", headers=H, json={"username": "upgrade", "password": "a long test password 42"}).status_code == 200
    srv.sql("DELETE FROM users WHERE username = 'upgrade'")


def test_admin_session_tied_to_device(srv):
    a = admin_client(srv)
    assert a.get("/api/admin/devices").status_code == 200
    thief = srv.client()
    thief.get("/")
    thief.cookies.set("kino_admin", a.cookies.get("kino_admin"))
    assert thief.get("/api/admin/devices").status_code == 401
    # sign out ends it
    a.post("/api/admin/logout", headers=H)
    assert a.get("/api/admin/devices").status_code == 401


def test_admin_brute_force_limit(srv):
    c = srv.client("127.0.0.9")
    c.get("/")
    for _ in range(5):
        assert c.post("/api/admin/login", headers=H, json={"username": "reece", "password": "wrong-guess-xyz"}).status_code == 401
    r = c.post("/api/admin/login", headers=H, json={"username": "reece", "password": TEST_PW})
    assert r.status_code == 429
    log = srv.log.read_text()
    assert "kino login failed user=reece ip=127.0.0.9" in log
    assert "wrong-guess-xyz" not in log and TEST_PW not in log


def test_profiles_and_codes(srv):
    a = admin_client(srv)
    a.post("/api/admin/profiles", headers=H, json={"name": "Locked", "icon": 2})
    pid = [p["id"] for p in a.get("/api/profiles").json()["profiles"] if p["name"] == "Locked"][0]
    a.post(f"/api/profiles/{pid}/select", headers=H)
    assert a.post("/api/profile/pin", headers=H, json={"pin": "4821"}).status_code == 200
    c = srv.client("127.0.0.12")
    c.get("/")
    assert c.post(f"/api/profiles/{pid}/select", headers=H, json={}).status_code == 401
    assert c.post(f"/api/profiles/{pid}/select", headers=H, json={"pin": "0000"}).status_code == 403
    assert c.post(f"/api/profiles/{pid}/select", headers=H, json={"pin": "4821"}).status_code == 200
    assert c.get("/api/home").status_code == 200
    # cross profile: changing the number in the signed cookie doesn't switch profile
    raw = c.cookies.get("kino_profile")
    c.cookies.set("kino_profile", "1." + raw.partition(".")[2])
    assert c.get("/api/home").status_code == 409
    # brute force on the code
    b = srv.client("127.0.0.13")
    b.get("/")
    codes = [s for s in ("1111", "2222", "3333", "4444", "5555", "6666")]
    assert all(b.post(f"/api/profiles/{pid}/select", headers=H, json={"pin": x}).status_code == 403 for x in codes)
    assert b.post(f"/api/profiles/{pid}/select", headers=H, json={"pin": "4821"}).status_code == 429


def test_signup_needs_email_set_up(srv):
    d = new_device(srv, ip="203.0.113.90")
    r = d.post("/api/account/signup", headers=H, json={"name": "Tim", "email": "tim@example.com", "password": "x"})
    assert r.status_code == 503
    assert "device code" in r.json()["detail"]


def test_account_sign_in_still_works(srv):
    """Email accounts stay: an account made the old way signs in and gets past the gate"""
    srv.sql("INSERT INTO accounts (email, name, pw, status, created) VALUES (?,?,?,?,?)", ("fam@example.com", "Fam", old_hash("family test pw 77", 2**15), "active", time.time()))
    d = new_device(srv, ip="203.0.113.95")
    assert d.post("/api/account/login", headers=H, json={"email": "fam@example.com", "password": "nope nope nope"}).status_code == 401
    r = d.post("/api/account/login", headers=H, json={"email": "fam@example.com", "password": "family test pw 77"})
    assert r.status_code == 200
    assert d.get("/api/gate").status_code == 204
    d.post("/api/account/logout", headers=H)
    assert d.get("/api/gate").status_code == 403


# ---------------------------------------------------------------- recovery on the server

def test_cli_allow_and_remove_device(srv):
    d = new_device(srv, ip="203.0.113.100")
    d.post("/api/gate/request", headers=H, json={})
    code = d.get("/api/gate/status").json()["code"]
    r = srv.cli("devices")
    assert r.returncode == 0 and code in r.stdout
    r = srv.cli("allow-device", code.lower())
    assert r.returncode == 0, r.stderr
    assert d.get("/api/gate").status_code == 204
    r = srv.cli("remove-device", code)
    assert r.returncode == 0, r.stderr
    assert d.get("/api/gate").status_code == 403
    assert srv.cli("allow-device", "ZZZ-ZZZ").returncode != 0


def test_cli_password_reset(srv):
    a = admin_client(srv)
    weak = srv.cli("passwd", "reece", "--password-stdin", stdin="password1234\n")
    assert weak.returncode != 0
    new = "a much better test password 9"
    r = srv.cli("passwd", "reece", "--password-stdin", stdin=new + "\n")
    assert r.returncode == 0, r.stderr
    assert new not in r.stdout + r.stderr
    assert a.get("/api/admin/devices").status_code == 401  # signed out everywhere
    c = srv.client()
    c.get("/")
    assert c.post("/api/admin/login", headers=H, json={"username": "reece", "password": new}).status_code == 200
    assert srv.sql("SELECT pw FROM users WHERE username = 'reece'")[0][0].startswith("scrypt$131072$")
    # back to the test password for the other tests (allowed here, COOKIE_SECURE=0 is a test setup)
    add_admin(srv)


# ---------------------------------------------------------------- production settings and migration

def test_production_refuses_default_password_and_sets_secure(tmp_path):
    s = Server(tmp_path, COOKIE_SECURE="1")
    add_admin(s)
    s.start()
    try:
        c = s.client()
        r = c.get("/gate")
        sc = [v for k, v in r.headers.multi_items() if k == "set-cookie" and v.startswith("kino_device=")][0].lower()
        assert "secure" in sc and "httponly" in sc and "samesite=lax" in sc
        r = c.post("/api/admin/login", headers=H, json={"username": "reece", "password": TEST_PW})
        assert r.status_code == 403
        assert "app.py passwd" in r.json()["detail"]
        assert not c.cookies.get("kino_admin")
        time.sleep(1.5)
        assert "default password" in s.log.read_text()  # the warning at start
        assert TEST_PW not in s.log.read_text()
        # the CLI refuses it too
        assert s.cli("passwd", "reece", "--password-stdin", stdin=TEST_PW + "\n").returncode != 0
    finally:
        s.stop()


def test_old_database_and_cookies_keep_working(tmp_path):
    """A database and cookies made before this change: the device stays allowed, the profile cookie and the admin
    session stay valid, and the old admin hash signs in and gets upgraded"""
    s = Server(tmp_path)
    s.start()  # makes the schema
    s.stop()
    token = secrets.token_urlsafe(32)
    key = hashlib.sha256(token.encode()).hexdigest()
    s.sql("INSERT INTO devices VALUES (?,?,?,?,?,?,?,?)", (key, "OLD-DEV", "Old phone", CHROME_MAC, OUTSIDE, "allowed", time.time() - 90 * 86400, time.time() - 86400))
    add_admin(s, "reece", "an old style password 1", n=2**14)
    admin_tok = secrets.token_urlsafe(32)
    dev_bind = hashlib.sha256(f"{token}|chrome/mac".encode()).hexdigest()
    s.sql("INSERT INTO sessions (token_hash, username, created, expires, ip, ua, device, profile_id) VALUES (?,?,?,?,?,?,?,?)",
          (hashlib.sha256(admin_tok.encode()).hexdigest(), "reece", time.time(), time.time() + 3600, OUTSIDE, CHROME_MAC, dev_bind, None))
    s.start()
    try:
        c = s.client(OUTSIDE)
        c.cookies.set("kino_device", token)
        c.cookies.set("kino_admin", admin_tok)
        assert c.get("/api/gate").status_code == 204
        assert c.get("/api/admin/devices").status_code == 200
        assert c.post("/api/profiles/1/select", headers=H).status_code == 200
        prof = c.cookies.get("kino_profile")
        s.stop()
        s.start()
        c2 = s.client(OUTSIDE)
        c2.cookies.set("kino_device", token)
        c2.cookies.set("kino_profile", prof)
        assert c2.get("/api/home").status_code == 200
        c2.get("/")
        assert c2.post("/api/admin/login", headers=H, json={"username": "reece", "password": "an old style password 1"}).status_code == 200
        assert s.sql("SELECT pw FROM users WHERE username = 'reece'")[0][0].startswith("scrypt$131072$")
    finally:
        s.stop()
