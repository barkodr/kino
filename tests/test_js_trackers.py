"""The page is ES modules, an identifier that is used but never declared in its module is only found when that line runs (a TV toast said "KEY_AT is not
defined"). This checks that the key trackers the code relies on are declared where they are used: KEY_AT is shared (S.KEY_AT, set in state.js), ARROW_AT is
local to the module that uses it."""
import re
from pathlib import Path

STATIC = Path(__file__).resolve().parent.parent / "app" / "static"
MODULES = {f.relative_to(STATIC).as_posix(): f.read_text() for f in sorted((STATIC / "js").rglob("*.js"))}


def test_shared_key_tracker_is_in_state_and_used_through_it():
    assert re.search(r"^\s*KEY_AT:", MODULES["js/state.js"], re.M), "KEY_AT is not declared in S (js/state.js)"
    for name, text in MODULES.items():
        bare = re.findall(r"(?<![\w$.])KEY_AT\b(?!:)", re.sub(r"//.*", "", text))
        assert not bare, f"{name} uses KEY_AT without S. in front of it ({len(bare)} times)"


def test_local_key_tracker_is_declared_in_each_module_that_uses_it():
    users = {name: text for name, text in MODULES.items() if re.search(r"\bARROW_AT\b", text)}
    assert users, "ARROW_AT is not used anywhere any more, drop this test"
    for name, text in users.items():
        assert re.search(r"\b(let|const|var)\s+(?:[^;=]*,\s*)?ARROW_AT\b", text), f"ARROW_AT is used in {name} but never declared there"
