"""Shared fixtures for the sandbox scenarios. Run them with tools/sandbox/run_all.sh (or pytest tools/sandbox/scenarios).

- sandbox: one sandbox for the whole run (Home, rows, seasons, navigation)
- fresh_sandbox: a new one for a single test (playback: Kino remembers sources and links for minutes, so each TorBox behaviour gets a clean app)
- br: one Microsoft Edge for the run
- record: a dict a test fills with what it saw, written to artifacts/<run>/results.json with the outcome
- known_bug(reason): marks a scenario that reproduces a reported bug. It is xfail (not strict): red today is expected and the suite stays
  green, XPASS means the behaviour now matches what is wanted
"""
import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from launcher import Sandbox  # noqa: E402
from tv import harness  # noqa: E402
from tv.harness import browser  # noqa: E402

RUN = time.strftime("%Y%m%d-%H%M%S")
ART = Path(os.environ.get("KINO_SANDBOX_ARTIFACTS", HERE.parent / "artifacts")) / RUN
ART.mkdir(parents=True, exist_ok=True)
harness.ARTIFACTS = ART
RESULTS = {}


@pytest.fixture(scope="session")
def video_cache():
    own = not os.environ.get("KINO_SANDBOX_CACHE")
    d = os.environ.get("KINO_SANDBOX_CACHE") or tempfile.mkdtemp(prefix="kino-sandbox-cache-")
    yield d
    if own:
        shutil.rmtree(d, ignore_errors=True)


@pytest.fixture(scope="session")
def sandbox(video_cache):
    with Sandbox(cache=video_cache) as sb:
        yield sb


@pytest.fixture
def fresh_sandbox(video_cache):
    with Sandbox(cache=video_cache) as sb:
        yield sb


@pytest.fixture(scope="session")
def br():
    with browser() as b:
        yield b


@pytest.fixture
def record(request):
    d = {}
    RESULTS[request.node.nodeid] = {"observed": d}
    return d


@pytest.fixture
def art():
    return ART


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    out = yield
    rep = out.get_result()
    if rep.when == "call" or (rep.when == "setup" and rep.outcome != "passed"):
        r = RESULTS.setdefault(item.nodeid, {"observed": {}})
        r["outcome"] = "xfail" if hasattr(rep, "wasxfail") and rep.skipped else "xpass" if hasattr(rep, "wasxfail") else rep.outcome
        if rep.outcome != "passed" or hasattr(rep, "wasxfail"):
            r["message"] = str(rep.longrepr)[-3000:] if rep.longrepr else ""
        (ART / "results.json").write_text(json.dumps(RESULTS, indent=1, default=str))


def pytest_sessionfinish(session):
    (ART / "results.json").write_text(json.dumps(RESULTS, indent=1, default=str))
    print(f"\nartifacts: {ART}")
