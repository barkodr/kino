"""Reads the results.json of each screen's newest run (artifacts/matrix-<screen>/<run>/results.json, see screen_matrix.sh) and prints a markdown table:
one row per scenario, one column per screen: PASS, FAIL, XFAIL (a known bug), skip or - (not run on that screen). Failures are listed under the table."""
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
screens = sys.argv[1:] or ["tv", "tv1080", "iphone", "ipad", "laptop", "desktop"]
SYM = {"passed": "PASS", "failed": "FAIL", "xfail": "XFAIL", "xpass": "XPASS", "skipped": "skip"}


def scenario(nodeid, screen):
    """test_j_play2.py::test_back_at_every_step_puts_everything_away_once[finding-iphone] -> test_j_play2 back_at_every_step[finding]"""
    f, _, name = nodeid.partition("::")
    f = Path(f).stem
    base, _, param = name.partition("[")
    param = param.rstrip("]")
    param = "-".join(x for x in param.split("-") if x != screen)
    param = re.sub(rf"(^|-){screen}(-|$)", "-", param).strip("-")
    return f"{f} {base.replace('test_', '', 1)}" + (f" [{param}]" if param else "")


table, fails = {}, []
for s in screens:
    runs = sorted((HERE / "artifacts" / f"matrix-{s}").glob("*/results.json"))
    if not runs:
        continue
    for nodeid, r in json.loads(runs[-1].read_text()).items():
        key = scenario(nodeid, s)
        table.setdefault(key, {})[s] = SYM.get(r.get("outcome"), r.get("outcome") or "?")
        if r.get("outcome") == "failed":
            m = (r.get("message") or "")
            i = m.rfind("E  ")
            fails.append((s, key, m[i:i + 300].replace("\n", " ") if i >= 0 else m[-300:].replace("\n", " ")))

print("| scenario | " + " | ".join(screens) + " |")
print("|---|" + "---|" * len(screens))
for key in sorted(table):
    print(f"| {key} | " + " | ".join(table[key].get(s, "-") for s in screens) + " |")
tot = {s: [sum(1 for v in table.values() if v.get(s) == "PASS"), sum(1 for v in table.values() if s in v)] for s in screens}
print("| **passed** | " + " | ".join(f"{tot[s][0]}/{tot[s][1]}" for s in screens) + " |")
if fails:
    print("\nFailures:\n")
    for s, key, why in fails:
        print(f"- {s}: {key}: {why}")
