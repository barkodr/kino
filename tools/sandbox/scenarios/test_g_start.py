"""(g) The start matrix (start_matrix.py) as scenarios: every way into playback, from the press of OK to the first moving picture.

Browser (web player): always. Emulator (the real app, the native player): with KINO_SANDBOX_EMULATOR=1, the emulator started and the sandbox
app installed (see the README), port 8282 free. Each case starts its own sandbox. What a case checks is in start_matrix.py (check_words,
judge): one loading screen whose words only move forward, the picture moving within the budget or one clear message with Try Again and Back,
Back putting the remote back on its card, and on the emulator no black screen without words for more than 2 s."""
import os

import pytest

from start_matrix import CASES, run_browser_case, run_emulator_case


@pytest.mark.parametrize("case", CASES, ids=[c[0] for c in CASES])
def test_start_browser(br, video_cache, art, record, case):
    r = run_browser_case(case, br, cache=video_cache, artifacts=art)
    record.update(r)
    assert not r["problems"], r["problems"]


@pytest.mark.skipif(os.environ.get("KINO_SANDBOX_EMULATOR") != "1", reason="emulator scenarios: set KINO_SANDBOX_EMULATOR=1")
@pytest.mark.parametrize("case", CASES, ids=[c[0] for c in CASES])
def test_start_emulator(video_cache, art, record, case):
    r = run_emulator_case(case, cache=video_cache, artifacts=art)
    record.update(r)
    assert not r["problems"], r["problems"]
