#!/usr/bin/env python3
"""Measures short interface sounds: loudness, peaks, timing and tone.

Usage: analyze.py [--gain-db N] [--json] file [file ...]
Each file can be name=path to label it. --gain-db adds a gain before measuring
(to see a file at the level the app plays it).

Loudness of a 50 ms sound is not well described by the EBU R128 windows: integrated
loudness gates out anything under 400 ms, and the momentary (400 ms) and short term
(3 s) windows mostly measure the silence around it. So the main number here is the
event loudness, lufs_e: BS.1770 K weighted loudness over the sound's own length (from
its start to where it has fallen 30 dB below its peak). The loudest momentary (M) and
short term (S) values, after padding with silence, are reported too. Needs ffmpeg and numpy.
"""
import json
import re
import subprocess
import sys

import numpy as np

SR = 48000


def decode(path, gain_db=0.0):
    af = f"volume={gain_db}dB" if gain_db else "anull"
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-af", af, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def ebur128(path, gain_db=0.0):
    # 0.5 s of silence before and 3 s after, so the windows see the whole sound
    af = f"volume={gain_db}dB,adelay=500:all=1,apad=pad_dur=3,ebur128=peak=true:framelog=verbose"
    err = subprocess.run(["ffmpeg", "-nostats", "-v", "verbose", "-i", path, "-af", af, "-f", "null", "-"], capture_output=True, text=True).stderr
    ms = [float(x) for x in re.findall(r"M:\s*(-?[\d.]+)", err)]
    ss = [float(x) for x in re.findall(r"S:\s*(-?[\d.]+)", err)]
    tp = re.findall(r"Peak:\s*(-?[\d.inf]+)", err)
    return (max(ms) if ms else -120.0), (max(ss) if ss else -120.0), (float(tp[-1]) if tp else -120.0)


# BS.1770 K weighting at 48 kHz: a high shelf, then a high pass
K1 = ([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585])
K2 = ([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621])


def biquad(x, ba):
    (b0, b1, b2), (_, a1, a2) = ba
    y = np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, v in enumerate(x):
        o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1, y2, y1 = x1, v, y1, o
        y[i] = o
    return y


def db(x):
    return 20 * np.log10(max(float(x), 1e-12))


def measure(path, gain_db=0.0):
    x = decode(path, gain_db)
    n = len(x)
    a = np.abs(x)
    peak = a.max() if n else 0.0
    thr = max(peak * 10 ** (-40 / 20), 1e-4)  # "sound has started" = within 40 dB of the peak
    above = np.nonzero(a >= thr)[0]
    lead_ms = (above[0] / SR * 1000) if len(above) else 0.0
    # envelope: 2 ms RMS windows
    w = int(SR * 0.002)
    env = np.sqrt(np.convolve(x * x, np.ones(w) / w, mode="same")) if n > w else a
    ipk = int(np.argmax(env))
    start = above[0] if len(above) else 0
    attack_ms = (ipk - start) / SR * 1000
    tail_thr = env[ipk] * 10 ** (-60 / 20)
    after = np.nonzero(env[ipk:] >= tail_thr)[0]
    tail_ms = (after[-1] / SR * 1000) if len(after) else 0.0
    first_ms = x[start:start + int(SR * 0.001)]
    # how far the first millisecond jumps compared with the peak: a click if the sound starts at full level
    onset_jump = float(np.abs(first_ms).max() / peak) if peak and len(first_ms) else 0.0
    spec = np.abs(np.fft.rfft(x * np.hanning(n))) ** 2 if n else np.zeros(1)
    freqs = np.fft.rfftfreq(n, 1 / SR) if n else np.zeros(1)
    tot = spec.sum() or 1.0
    centroid = float((freqs * spec).sum() / tot)
    hf = float(spec[freqs > 4000].sum() / tot)
    peakf = float(freqs[int(np.argmax(spec))]) if n else 0.0
    end_thr = env[ipk] * 10 ** (-30 / 20)
    act = np.nonzero(env >= end_thr)[0]
    a0, a1 = (start, act[-1] + 1) if len(act) else (0, n)
    k = biquad(biquad(x, K1), K2)[a0:a1]
    lufs_e = -0.691 + 10 * np.log10(max(float(np.mean(k * k)), 1e-12)) if len(k) else -120.0
    m, s, tp = ebur128(path, gain_db)
    return {
        "dur_ms": round(n / SR * 1000, 1),
        "lead_ms": round(lead_ms, 1),
        "attack_ms": round(attack_ms, 1),
        "tail_ms": round(tail_ms, 1),
        "onset_jump": round(onset_jump, 2),
        "dc": round(float(x.mean()) if n else 0.0, 5),
        "peak_dbfs": round(db(peak), 1),
        "true_peak_dbtp": round(tp, 1),
        "clipped": int((a >= 0.999).sum()),
        "lufs_e": round(lufs_e, 1),
        "active_ms": round((a1 - a0) / SR * 1000, 1),
        "lufs_m_max": round(m, 1),
        "lufs_s_max": round(s, 1),
        "centroid_hz": round(centroid),
        "main_hz": round(peakf),
        "hf_above_4k_pct": round(hf * 100, 1),
    }


def main(argv):
    gain, as_json, files = 0.0, False, []
    it = iter(argv)
    for a in it:
        if a == "--gain-db":
            gain = float(next(it))
        elif a == "--json":
            as_json = True
        else:
            files.append(a)
    out = {}
    for f in files:
        name, _, path = f.partition("=") if "=" in f else (f.rsplit("/", 1)[-1], "", f)
        out[name] = measure(path, gain)
    if as_json:
        print(json.dumps(out, indent=1))
        return
    cols = ["dur_ms", "lead_ms", "attack_ms", "tail_ms", "onset_jump", "dc", "peak_dbfs", "true_peak_dbtp", "clipped", "lufs_e", "active_ms", "lufs_m_max", "lufs_s_max", "centroid_hz", "main_hz", "hf_above_4k_pct"]
    print("| sound | " + " | ".join(cols) + " |")
    print("|" + "---|" * (len(cols) + 1))
    for k, v in out.items():
        print(f"| {k} | " + " | ".join(str(v[c]) for c in cols) + " |")


if __name__ == "__main__":
    main(sys.argv[1:])
