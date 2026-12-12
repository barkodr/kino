"""The page's code is ES modules under static/js, loaded from /static/v/<version>/...: the version in the address reaches every (relative) import, the
version changes when a nested file changes, the index page preloads every module, and nothing outside static can be read through the versioned route"""
import asyncio
import os
import time

import httpx
import pytest

import app as kino

H = {"X-Kino": "1"}


@pytest.fixture
def static(tmp_path, monkeypatch):
    (tmp_path / "js" / "player").mkdir(parents=True)
    (tmp_path / "app.js").write_text('import "./js/main.js";\n')
    (tmp_path / "js" / "main.js").write_text('import { a } from "./player/a.js";\nconsole.log(a);\n')
    (tmp_path / "js" / "player" / "a.js").write_text("export const a = 1;\n")
    (tmp_path / "index.html").write_text('<head><!--MODULEPRELOAD--></head><script type="module" src="/static/v/__V__/app.js"></script>')
    (tmp_path / "secret.txt").write_text("not for the page")
    monkeypatch.setattr(kino, "STATIC", tmp_path)
    monkeypatch.setitem(kino.STATIC_VERSION, "v", kino.compute_static_version())
    return tmp_path


def get(path):
    async def go():
        c = httpx.AsyncClient(transport=httpx.ASGITransport(app=kino.app), base_url="http://kino.test", headers=H)
        r = await c.get(path)
        await c.aclose()
        return r
    return asyncio.run(go())


def test_the_version_changes_when_a_file_in_a_folder_changes(static):
    before = kino.compute_static_version()
    f = static / "js" / "player" / "a.js"
    f.write_text("export const a = 2;\n")
    os.utime(f, ns=(time.time_ns() + 10**9, time.time_ns() + 10**9))
    assert kino.compute_static_version() != before


def test_versioned_address_serves_the_file_whatever_the_version(static):
    for ver in (kino.STATIC_VERSION["v"], "an-old-one"):
        r = get(f"/static/v/{ver}/js/player/a.js")
        assert r.status_code == 200 and r.text == "export const a = 1;\n"
        assert "javascript" in r.headers["content-type"] and "immutable" in r.headers["cache-control"]
    assert get("/static/v/x/app.js").text.startswith('import "./js/main.js"')


def test_versioned_address_cannot_leave_static(static):
    (static.parent / "outside.txt").write_text("a file next to static, not in it")
    assert get("/static/v/x/js/nope.js").status_code == 404
    assert get("/static/v/x/%2e%2e/outside.txt").status_code == 404
    assert get("/static/v/x/js/%2e%2e/%2e%2e/outside.txt").status_code == 404
    assert get("/static/v/x/js").status_code == 404   # a folder is not a file


def test_index_loads_the_entry_as_a_module_and_preloads_every_module(static):
    r = get("/")
    v = kino.STATIC_VERSION["v"]
    assert r.status_code == 200
    assert f'<script type="module" src="/static/v/{v}/app.js">' in r.text
    for m in ("app.js", "js/main.js", "js/player/a.js"):
        assert f'<link rel="modulepreload" href="/static/v/{v}/{m}">' in r.text
    assert "__V__" not in r.text and "MODULEPRELOAD" not in r.text
