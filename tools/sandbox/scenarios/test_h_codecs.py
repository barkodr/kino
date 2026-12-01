"""(h) The codec matrix in the web player: a video this browser can't decode must never end as sound over a black picture. Wanted: the
picture shows, or within 5 s of the sound starting the player switches to the converted stream ("Switching to a compatible stream") and the
picture shows from that. Reported on an Android TV: "playing but just a black background, no image, just audio".

Each file goes into the Storage Box of a fresh sandbox and is played with window.kinoDebugPlay (the page's own playFile, ?debug=1). The page
is sampled every half second: is the sound moving (currentTime) while there is no picture (videoWidth 0 or no frames shown)?

Edge on a Mac decodes more than most TVs (HEVC through the Mac, AV1 and VP9 in software, no H.264 High 10). So in this browser most files
simply play; the cases that prove the safety net are the ones Edge can't decode. The same files on the emulator: android/codec_matrix.py"""
import time

import pytest

from fakes.media import make_codec_videos
from tv.harness import open_screen

NAMES = ["h264", "h264_hi10", "hevc10", "hevc_hdr10", "av1", "vp9", "mpeg2", "h264_moov_end"]


@pytest.fixture(scope="module")
def codec_files(video_cache):
    import os
    from pathlib import Path
    return make_codec_videos(Path(video_cache) / "codecs", NAMES)


def put_in_library(sb, files):
    import shutil
    c = sb.client(admin=True)
    names = {}
    for k, p in files.items():
        d = sb.media / "torrents" / f"Codec {k} (2020)"
        d.mkdir(parents=True, exist_ok=True)
        tgt = d / f"Codec.{k}.2020{p.suffix}"
        shutil.copy(p, tgt)
        names[tgt.name] = k
    c.post("/api/admin/rescan")
    fids = {}
    end = time.time() + 60
    while time.time() < end and len(fids) < len(names):
        for t in c.get("/api/library").json().get("titles", []):
            if str(t.get("name", "")).lower().startswith("codec"):
                for f in c.get(f"/api/title/{t['id']}").json().get("files") or []:
                    if f.get("name") in names:
                        fids[names[f["name"]]] = f["id"]
        time.sleep(1)
    c.close()
    return fids


SAMPLE = """() => { const v = document.querySelector('#video'); const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
  const l = document.querySelector('#pLoad'); const st = [...document.querySelectorAll('#plStats *')].map((x) => x.textContent).join(' | ');
  return { t: v.currentTime, paused: v.paused, w: v.videoWidth, frames: q ? q.totalVideoFrames : -1, src: v.currentSrc.slice(-40),
           loading: !!(l && !l.hidden && l.classList.contains('on')), words: st.slice(0, 200), msg: (document.querySelector('#pMsg:not([hidden])') || {}).textContent || '' }; }"""


def watch(s, secs=30):
    rows, black_since, worst, last_t = [], None, 0.0, -1
    t0 = time.time()
    while time.time() - t0 < secs:
        x = s.js(SAMPLE)
        x["at"] = round(time.time() - t0, 1)
        rows.append(x)
        moving = x["t"] > last_t + 0.05 and not x["paused"]
        last_t = x["t"]
        if moving and (x["w"] == 0 or x["frames"] == 0) and not x["loading"]:
            black_since = black_since if black_since is not None else x["at"]
            worst = max(worst, x["at"] - black_since)
        else:
            black_since = None
        time.sleep(0.5)
    return rows, worst


@pytest.mark.parametrize("name", NAMES)
def test_codec_never_audio_only_black(fresh_sandbox, br, record, codec_files, name):
    if name not in codec_files:
        pytest.skip(f"this ffmpeg can't make {name}")
    fids = put_in_library(fresh_sandbox, {name: codec_files[name]})
    assert name in fids, "the file didn't show up in the library"
    with open_screen(fresh_sandbox.url, "tv", br=br, name=f"h-codec-{name}") as s:
        s.page.goto(fresh_sandbox.url + "/?debug=1&tv=1#/home")
        time.sleep(3)
        s.js(f"() => window.kinoDebugPlay({fids[name]!r}, {{}})")
        rows, worst = watch(s, 30)
        end = rows[-1]
        switched = any("compatible stream" in (r["words"] or "") for r in rows)
        record.update(file=name, worst_black_secs=round(worst, 1), switched=switched, end=end, timeline=rows[::4], shot=s.screenshot("end"))
        assert worst <= 5.5, f"sound over a black picture for {worst:.1f} s: {rows}"
        assert end["w"] > 0 and end["frames"] > 0 and end["t"] > 1, f"no picture at the end: {end}"
        assert not end["msg"], f"ended on a message: {end['msg']}"
