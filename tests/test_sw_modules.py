"""The service worker caches the page's modules at install by reading the import lines from the entry down, so the app still opens with no connection. This runs the
real sw.js in node against the real files (a fake cache and a fetch that reads from app/static) and checks that every module the page has was cached"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

STATIC = Path(__file__).resolve().parent.parent / "app" / "static"

HARNESS = r"""
const fs = require("fs"), vm = require("vm"), path = require("path");
const STATIC = process.argv[1], V = "TESTVER";
const src = fs.readFileSync(path.join(STATIC, "sw.js"), "utf8").replace(/__V__/g, V);
const handlers = {}, cached = new Set(), fetched = [];
const cache = { addAll: async (l) => l.forEach((u) => cached.add(u)), put: async (req) => cached.add(typeof req === "string" ? req : new URL(req.url).pathname + new URL(req.url).search) };
const ctx = {
  self: { addEventListener: (t, f) => (handlers[t] = f), location: { origin: "http://kino.test" }, skipWaiting: () => {}, clients: { claim: () => {} } },
  caches: { open: async () => cache, keys: async () => [], match: async () => undefined, delete: async () => true },
  fetch: async (p) => {
    fetched.push(p);
    const m = /^\/static\/v\/[^/]+\/(.+)$/.exec(p);
    if (m && fs.existsSync(path.join(STATIC, m[1]))) { const text = fs.readFileSync(path.join(STATIC, m[1]), "utf8"); return { ok: true, clone() { return this; }, text: async () => text }; }
    return { ok: false, clone() { return this; }, text: async () => "" };
  },
  URL, Promise, Set, console, Response: class {},
};
vm.createContext(ctx);
vm.runInContext(src, ctx);
let p;
handlers.install({ waitUntil: (x) => (p = x) });
p.then(() => console.log(JSON.stringify({ cached: [...cached], fetched })));
"""


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_every_module_is_cached_at_install():
    r = subprocess.run(["node", "-e", HARNESS, str(STATIC)], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    cached = set(json.loads(r.stdout)["cached"])
    want = {"/static/v/TESTVER/app.js"} | {f"/static/v/TESTVER/{f.relative_to(STATIC).as_posix()}" for f in (STATIC / "js").rglob("*.js")}
    missing = sorted(want - cached)
    assert not missing, f"not cached at install: {missing}"
    assert len(want) > 40   # the page really is that many modules, a crawl that stops at the entry would pass an empty list
