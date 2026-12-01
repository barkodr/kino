"""app.js is one big function, so an identifier that is used but never declared is only found when that line runs (a TV toast said
"KEY_AT is not defined"). This checks that the module level key trackers the code relies on are declared."""
import re
from pathlib import Path

JS = (Path(__file__).resolve().parent.parent / "app" / "static" / "app.js").read_text()


def test_key_trackers_are_declared():
    for name in ("KEY_AT", "ARROW_AT"):
        used = len(re.findall(rf"\b{name}\b", JS))
        declared = re.search(rf"\b(let|const|var)\s+(?:[^;=]*,\s*)?{name}\b", JS)
        assert used == 0 or declared, f"{name} is used {used} times but never declared in app/static/app.js"
