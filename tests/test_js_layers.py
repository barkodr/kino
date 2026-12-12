"""tools/check_js_layers.py: the page's modules are checked for size, import cycles, layering, imports that name something that is not exported and the entry
that starts them. Each test builds a small page and breaks one rule, so a checker that passes everything would fail here"""
import importlib.util
import shutil
import subprocess
from pathlib import Path

import pytest

TOOL = Path(__file__).resolve().parent.parent / "tools" / "check_js_layers.py"
spec = importlib.util.spec_from_file_location("check_js_layers", TOOL)
chk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chk)

HAS_NODE = shutil.which("node") is not None


def page(tmp_path, files, entry=None):
    root = tmp_path / "static"
    (root / "js" / "player").mkdir(parents=True)
    for name, text in files.items():
        f = root / "js" / (name + ".js")
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text)
    (root / "app.js").write_text(entry if entry is not None else 'import { hooks } from "./js/state.js";\nObject.assign(hooks, {});\n')
    return root


GOOD = {
    "router": "// router\nexport const softRoute = () => 1;\n",
    "util": "// helpers\nexport const $ = (s) => document.querySelector(s);\n",
    "icons": "// icons\nimport { $ } from \"./util.js\";\nexport const ic = (n) => $(n);\n",
    "state": "// state\nexport const S = {};\nexport const hooks = {};\n",
    "home": "// home\nimport { $ } from \"./util.js\";\nimport { hooks } from \"./state.js\";\nexport function pageHome() { return $(\"#a\") && hooks.softRoute(); }\n",
}
GOOD_ENTRY = 'import { hooks } from "./js/state.js";\nimport { softRoute } from "./js/router.js";\nObject.assign(hooks, { softRoute });\n'


def problems(tmp_path, files, entry=GOOD_ENTRY):
    root = page(tmp_path, files, entry)
    return chk.check(root)[0]


def test_the_real_page_passes():
    assert chk.check(chk.DEFAULT_ROOT)[0] == []


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_a_clean_page_has_no_problems(tmp_path):
    assert problems(tmp_path, dict(GOOD)) == []


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_too_long_a_module_is_found(tmp_path):
    files = dict(GOOD)
    files["home"] += "// line\n" * (chk.MAX_LINES + 5)
    assert any("home" in p and "lines" in p for p in problems(tmp_path, files))


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_an_import_cycle_is_found(tmp_path):
    files = dict(GOOD)
    files["home"] = '// home\nimport { b } from "./browse.js";\nexport const a = () => b();\n'
    files["browse"] = '// browse\nimport { a } from "./home.js";\nexport const b = () => a();\n'
    assert any("import cycle" in p for p in problems(tmp_path, files))


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_an_import_of_something_not_exported_is_found(tmp_path):
    files = dict(GOOD)
    files["home"] = '// home\nimport { nothere } from "./util.js";\nexport const a = () => nothere();\n'
    assert any("does not export it" in p and "nothere" in p for p in problems(tmp_path, files))


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_an_import_that_is_never_used_is_found(tmp_path):
    files = dict(GOOD)
    files["home"] = '// home\nimport { $ } from "./util.js";\nexport const a = () => 1;\n'
    assert any("never uses it" in p for p in problems(tmp_path, files))


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_a_base_module_importing_up_is_found(tmp_path):
    files = dict(GOOD)
    files["util"] = '// helpers\nimport { pageHome } from "./home.js";\nexport const $ = () => pageHome();\n'
    ps = problems(tmp_path, files)
    assert any("base module" in p for p in ps) and any("import cycle" in p for p in ps)


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_the_player_importing_a_page_is_found(tmp_path):
    files = dict(GOOD)
    files["player/play"] = '// play\nimport { pageHome } from "../home.js";\nexport const playFile = () => pageHome();\n'
    assert any("the player imports the page module home" in p for p in problems(tmp_path, files))


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_importing_the_router_is_found(tmp_path):
    files = dict(GOOD)
    files["router"] = "// router\nexport const route = () => 1;\n"
    files["home"] = '// home\nimport { route } from "./router.js";\nexport const a = () => route();\n'
    assert any("only app.js starts" in p for p in problems(tmp_path, files))


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_a_module_that_does_not_parse_is_found(tmp_path):
    files = dict(GOOD)
    files["home"] = '// home\nexport function broken( {\n'
    assert any("does not parse" in p for p in problems(tmp_path, files))


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_a_start_function_that_app_js_does_not_call_is_found(tmp_path):
    files = dict(GOOD)
    files["home"] += "export function start_home() {}\n"
    assert any("start_home() has to be called exactly once" in p for p in problems(tmp_path, files))


@pytest.mark.skipif(not HAS_NODE, reason="needs node")
def test_hooks_that_are_called_but_never_set_are_found(tmp_path):
    files = dict(GOOD)
    entry = 'import { hooks } from "./js/state.js";\nObject.assign(hooks, { other });\n'
    ps = problems(tmp_path, files, entry)
    assert any("hooks.softRoute is called but app.js never sets it" in p for p in ps) and any("hooks.other" in p for p in ps)


def test_the_tool_runs_from_the_command_line():
    r = subprocess.run(["python3", str(TOOL)], capture_output=True, text=True)
    assert r.returncode == 0 and "page modules ok" in r.stdout, r.stdout + r.stderr
