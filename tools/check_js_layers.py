#!/usr/bin/env python3
"""Checks the page's modules (app/static/app.js and app/static/js/**) the way tools/check_layers.py checks the server:

  1. no module is longer than MAX_LINES (a data table may be listed in LONG_OK)
  2. no import cycles (a lower module that needs a higher one calls it through `hooks`, see state.js)
  3. the layering rules below (what may import what)
  4. every import names something the other module exports, nothing is imported and not used, the entry app.js starts every module once
  5. every module parses (node --check on a copy, the modules are ES modules)

Run from anywhere: python3 tools/check_js_layers.py   (exit 1 with a list when something is wrong)"""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

DEFAULT_ROOT = Path(__file__).resolve().parent.parent / "app" / "static"
MAX_LINES = 600
LONG_OK = set()   # module names allowed to be longer (data tables)

# What each kind of module may import.
BASE = {"util", "icons", "state"}                     # import only each other
# Page modules: what a person opens. The player and the shared building blocks never import them (they call them through hooks or are called by them).
PAGES = {"home", "home_own", "browse", "search", "title", "title_sources", "live", "settings", "settings_admin", "sync", "server", "history", "alerts",
         "wrapped_page", "profiles", "offline", "handoff"}
TOP = {"router", "remote"}                            # imported by nobody (app.js starts them, everything else reaches them through hooks)
PLAYER = lambda m: m.startswith("player/") or m == "live_player"


def modules(js):
    out = {}
    for f in sorted(js.rglob("*.js")):
        out[f.relative_to(js).with_suffix("").as_posix()] = f
    return out


IMPORT_RE = re.compile(r'import\s*\{([^}]*)\}\s*from\s*"(\.[^"]+)"')


def imports_of(f, js):
    """[(names, target module name or None, the import as written)]"""
    res = []
    for m in IMPORT_RE.finditer(f.read_text()):
        names = [n.strip().split(" as ")[0].strip() for n in m.group(1).split(",") if n.strip()]
        t = (f.parent / m.group(2)).resolve()
        target = t.relative_to(js.resolve()).with_suffix("").as_posix() if t.is_relative_to(js.resolve()) else None
        res.append((names, target, m.group(2)))
    return res


EXPORT_RE = re.compile(r"^export\s+(?:async\s+)?(?:function\s*\*?\s*|const\s+|let\s+|class\s+)([\w$]+)", re.M)


def check(root=DEFAULT_ROOT):
    """The list of problems (empty when the modules are fine) and the modules"""
    root = Path(root)
    js = root / "js"
    problems = []
    mods = modules(js)
    if not mods:
        return ["no modules under " + str(js)], mods
    exports = {m: set(EXPORT_RE.findall(f.read_text())) for m, f in mods.items()}
    graph = {}
    for m, f in mods.items():
        text = f.read_text()
        n = text.count("\n") + 1
        if n > MAX_LINES and m not in LONG_OK:
            problems.append(f"{m}: {n} lines, over {MAX_LINES}, split it")
        if not text.startswith("// "):
            problems.append(f"{m}: the first line has to say what the module owns (a // comment)")
        graph[m] = set()
        for names, target, raw in imports_of(f, js):
            if target is None or target not in mods:
                problems.append(f"{m}: imports {raw}, which is not a module under js/")
                continue
            graph[m].add(target)
            for name in names:
                if name not in exports[target]:
                    problems.append(f"{m}: imports {name} from {target}, which does not export it")
                # used somewhere other than its import line
                body = IMPORT_RE.sub("", text)
                if not re.search(rf"(?:(?<![\w$.])|(?<=\.\.\.)){re.escape(name)}(?![\w$])", body):
                    problems.append(f"{m}: imports {name} and never uses it")
            if m in BASE and target not in BASE:
                problems.append(f"{m}: a base module may only import util, icons and state, not {target}")
            if m != "router" and target in TOP:
                problems.append(f"{m}: imports {target}, which only app.js starts (use hooks.*)")
            if PLAYER(m) and target in PAGES:
                problems.append(f"{m}: the player imports the page module {target} (use hooks.* or move what it needs down)")
    # cycles
    state, stack = {}, []

    def visit(n):
        state[n] = 1
        stack.append(n)
        for t in sorted(graph[n]):
            if state.get(t) == 1:
                problems.append("import cycle: " + " > ".join(stack[stack.index(t):] + [t]))
            elif t not in state:
                visit(t)
        stack.pop()
        state[n] = 2
    for n in sorted(graph):
        if n not in state:
            visit(n)
    # the entry
    entry = (root / "app.js").read_text()
    started = re.findall(r"^(?:\s*)start_(\w+)\(\);", entry, re.M)
    for m, f in mods.items():
        starts = re.findall(r"^export function (start_\w+)\(", f.read_text(), re.M)
        for s in starts:
            if len(re.findall(rf"^{s}\(\);", entry, re.M)) != 1:
                problems.append(f"app.js: {s}() has to be called exactly once")
    # hooks: every hooks.NAME a module calls is set by app.js, and every name set exists
    used = set()
    for f in mods.values():
        used |= set(re.findall(r"\bhooks\.(\w+)", f.read_text()))
    m = re.search(r"Object\.assign\(hooks, \{([^}]*)\}\)", entry)
    setted = {x.strip() for x in m.group(1).split(",") if x.strip()} if m else set()
    for name in sorted(used - setted):
        problems.append(f"hooks.{name} is called but app.js never sets it")
    for name in sorted(setted - used):
        problems.append(f"app.js sets hooks.{name} but nothing calls it")
    # syntax (the modules are ES modules, node checks .mjs as such)
    with tempfile.TemporaryDirectory() as tmp:
        files = [(root / "app.js")] + list(mods.values())
        for i, f in enumerate(files):
            t = Path(tmp) / f"{i}.mjs"
            t.write_text(f.read_text())
            r = subprocess.run(["node", "--check", str(t)], capture_output=True, text=True)
            if r.returncode:
                problems.append(f"{f.relative_to(root)}: does not parse: {r.stderr.strip().splitlines()[-1] if r.stderr.strip() else 'node said no'}")
    return problems, mods


def main(root=DEFAULT_ROOT):
    problems, mods = check(root)
    if problems:
        print("\n".join(problems))
        print(f"{len(problems)} problem(s) in the page's modules")
        return 1
    print(f"page modules ok: {len(mods)} modules, {sum(f.read_text().count(chr(10)) + 1 for f in mods.values())} lines, longest {max(f.read_text().count(chr(10)) + 1 for f in mods.values())}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
