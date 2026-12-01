#!/usr/bin/env python3
"""Renders every Kino sound effect offline (OfflineAudioContext in headless Edge, from app/static/sfx-core.js), measures it with analyze.py
and fails when a sound is outside the level targets in sfx-core.js (TARGETS). Run through tools/sfx/measure.sh.

Checks, at the default volume and every sound at tuning 1:
  - event loudness (lufs_e, K weighted over the sound's own length, see analyze.py) within tol of its class target (tick or confirm)
  - true peak under the class limit
  - no clipping, no silence at the start (lead under 2 ms), no click at the start (first ms under half the peak), DC under 0.001
  - spectral centroid under 4 kHz, length under 150 ms for ticks and 400 ms for confirmations (the Wrapped fanfare is allowed 1 s)
And at the top of the Volume slider: true peak under TARGETS.maxTpAtFull.
--out DIR keeps the WAV files.
"""
import base64
import json
import pathlib
import shutil
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import analyze  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent


def render(master):
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge", headless=True)
        pg = b.new_page()
        pg.goto((HERE / "render.html").as_uri())
        files = pg.evaluate("(m) => window.renderAll(m)", master)
        meta = pg.evaluate("() => ({ targets: KinoSfxCore.TARGETS, cls: Object.fromEntries(Object.entries(KinoSfxCore.SOUNDS).map(([k, v]) => [k, v.cls])), master: KinoSfxCore.SFX.master })")
        b.close()
    return files, meta


def write(files, d):
    out = {}
    for k, v in files.items():
        f = pathlib.Path(d) / f"{k}.wav"
        f.write_bytes(base64.b64decode(v))
        out[k] = str(f)
    return out


def main(argv):
    keep = argv[argv.index("--out") + 1] if "--out" in argv else None
    d = keep or tempfile.mkdtemp(prefix="kino-sfx-")
    pathlib.Path(d).mkdir(parents=True, exist_ok=True)
    files, meta = render(None)
    paths = write(files, d)
    fd = tempfile.mkdtemp(prefix="kino-sfx-full-")
    full = write(render(1.0)[0], fd)
    T, fails, rows = meta["targets"], [], []
    for name, path in paths.items():
        m = analyze.measure(path)
        tp_full = analyze.measure(full[name])["true_peak_dbtp"]
        cls = meta["cls"][name]
        t = T[cls]
        maxlen = 1000 if name == "fanfare" else (150 if cls == "tick" else 400)
        checks = [
            (abs(m["lufs_e"] - t["lufs"]) <= t["tol"], f"LUFS-E {m['lufs_e']} not within {t['tol']} of {t['lufs']}"),
            (m["true_peak_dbtp"] <= t["tp"], f"true peak {m['true_peak_dbtp']} over {t['tp']}"),
            (tp_full <= T["maxTpAtFull"], f"true peak at full volume {tp_full} over {T['maxTpAtFull']}"),
            (m["clipped"] == 0, "clipped"),
            (m["lead_ms"] < 2, f"{m['lead_ms']} ms of silence at the start"),
            (m["onset_jump"] < 0.5, f"click at the start (first ms at {m['onset_jump']} of peak)"),
            (abs(m["dc"]) < 0.001, f"DC offset {m['dc']}"),
            (m["centroid_hz"] < 4000, f"centroid {m['centroid_hz']} Hz"),
            (m["dur_ms"] <= maxlen + 60, f"{m['dur_ms']} ms long"),
        ]
        bad = [msg for ok, msg in checks if not ok]
        fails += [f"{name}: {b}" for b in bad]
        rows.append((name, cls, m, tp_full, "ok" if not bad else "FAIL"))
    cols = ["dur_ms", "active_ms", "attack_ms", "lead_ms", "onset_jump", "lufs_e", "lufs_m_max", "lufs_s_max", "true_peak_dbtp", "centroid_hz", "hf_above_4k_pct", "dc"]
    print("| sound | class | " + " | ".join(cols) + " | TP at 100% | check |")
    print("|" + "---|" * (len(cols) + 4))
    for name, cls, m, tpf, st in rows:
        print(f"| {name} | {cls} | " + " | ".join(str(m[c]) for c in cols) + f" | {tpf} | {st} |")
    if "--json" in argv:
        print(json.dumps({r[0]: r[2] for r in rows}))
    shutil.rmtree(fd, ignore_errors=True)
    if keep:
        print(f"WAV files in {d}")
    else:
        shutil.rmtree(d, ignore_errors=True)
    if fails:
        print("\nFAILED:\n  " + "\n  ".join(fails))
        return 1
    print("\nAll sounds inside the targets")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
