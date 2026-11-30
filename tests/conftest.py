# Runs the server code in process with a throw away media and data folder. Nothing here talks to a real service.
# Run from the repo root with: python -m pytest tests
import atexit
import os
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP = Path(tempfile.mkdtemp(prefix="kino-tests-"))
atexit.register(shutil.rmtree, TMP, True)
MEDIA = TMP / "media"
(MEDIA / "Movies" / "Big Test (2020)").mkdir(parents=True)
# Any bytes do for the range and file tests, they are never decoded
(MEDIA / "Movies" / "Big Test (2020)" / "Big Test (2020).mp4").write_bytes(os.urandom(3 * 1024 * 1024 + 123))

os.environ.update(MEDIA_DIR=str(MEDIA), DATA_DIR=str(TMP / "data"), KINO_SECRET="testsecret-testsecret", COOKIE_SECURE="0",
                  ASSUME_MOUNTED="1", OFFLINE_META="1", TORBOX_API_KEY="x", TORBOX_API="http://127.0.0.1:9")
sys.path.insert(0, str(ROOT / "app"))
