"""Summarises OUT/check.json from shots.py --check, and compares two runs.

    python check.py OUT                 # problems by kind, device and page
    python check.py BEFORE AFTER        # counts side by side
    python check.py OUT --kind contrast # every problem of one kind
"""
import json
import sys
from collections import Counter
from pathlib import Path

KINDS = ["hscroll", "offscreen", "clipped", "truncated", "tap-tiny", "tap-small", "contrast", "no-name", "img-no-alt", "heading-skip", "tv-small-text"]


def load(d):
    return json.loads((Path(d) / "check.json").read_text())


def counts(res):
    c = Counter()
    for dev, pages in res.items():
        for page, items in pages.items():
            for it in items if isinstance(items, list) else []:
                c[(it["kind"], dev)] += 1
    return c


def table(cols):
    devs = sorted({d for c in cols.values() for (_, d) in c})
    axe = sorted({k for c in cols.values() for (k, _) in c if k.startswith("axe:")})
    print(f"{'kind':30}" + "".join(f"{d:>9}" for d in devs))
    for k in KINDS + axe:
        row = []
        for d in devs:
            vals = [str(c.get((k, d), 0)) for c in cols.values()]
            row.append("/".join(vals))
        if any(v != "0" for r in row for v in r.split("/")):
            print(f"{k:30}" + "".join(f"{r:>9}" for r in row))


if __name__ == "__main__":
    a = sys.argv[1:]
    if "--kind" in a:
        kind = a[a.index("--kind") + 1]
        seen = Counter()
        for dev, pages in load(a[0]).items():
            for page, items in pages.items():
                for it in items if isinstance(items, list) else []:
                    if it["kind"] == kind:
                        seen[(dev, page, json.dumps({k: v for k, v in it.items() if k != "kind"}))] += 1
        for (dev, page, it), n in sorted(seen.items()):
            print(f"{dev:8} {page:22} {it}" + (f" x{n}" if n > 1 else ""))
    elif len(a) == 2:
        print("before/after")
        table({"b": counts(load(a[0])), "a": counts(load(a[1]))})
    else:
        table({"n": counts(load(a[0]))})
