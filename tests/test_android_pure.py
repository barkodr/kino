"""The Android player's pure Java classes (Vtt, SubLook, ErrorLimiter) compiled with plain javac and checked by tests/android_pure/SelfTest.java: subtitle files
and the delay, the subtitle looks (same as the web player's), the automatic error report limits. Skipped without a JDK"""
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "android/app/src/main/java/page/reece/kino"


def find_javac():
    """A javac that really runs (macOS has a stub at /usr/bin/javac that only says there is no Java)"""
    for c in (Path("/opt/homebrew/opt/openjdk@17/bin/javac"), shutil.which("javac")):
        if c and Path(c).exists():
            try:
                if subprocess.run([str(c), "-version"], capture_output=True, timeout=30).returncode == 0:
                    return str(c)
            except (OSError, subprocess.SubprocessError):
                pass
    return None


JAVAC = find_javac()


@pytest.mark.skipif(JAVAC is None, reason="no JDK")
def test_android_pure_classes(tmp_path):
    java = str(Path(JAVAC).with_name("java"))
    files = [str(SRC / n) for n in ("Vtt.java", "SubLook.java", "ErrorLimiter.java")] + [str(ROOT / "tests/android_pure/SelfTest.java")]
    r = subprocess.run([JAVAC, "-d", str(tmp_path), *files], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    r = subprocess.run([java, "-cp", str(tmp_path), "page.reece.kino.SelfTest"], capture_output=True, text=True)
    assert r.returncode == 0 and "ALL OK" in r.stdout, r.stdout + r.stderr
