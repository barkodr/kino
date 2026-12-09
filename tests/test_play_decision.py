"""What the server does with a video for a screen: play it as it is, copy it into a stream, or convert the picture (8 bit H.264, tone mapped,
no bigger than the screen decodes). Table driven against device decoder lists like the ones the app (Caps.java) and the page send. Also HEAD
and range answers for direct play, the faststart check and the probe cache. Sound over a black picture came from a copy of a video the screen
could not decode (H.264 High 10, HEVC Main 10, Dolby Vision 5, AV1 on an older TV)."""
import asyncio
import json
import os
import shutil
import subprocess
from pathlib import Path

import httpx
import pytest

import app as kino

H = {"X-Kino": "1"}

# Device lists: the tallest picture per codec, 0 for none (see Caps.java and parse_caps)
STICK = {"avc": 1080, "avc10": 0, "hevc": 1080, "hevc10": 0, "av1": 0, "av110": 0, "vp9": 1080, "vp910": 0, "dv": 0, "hdr": 0, "src": "android"}
GTV4K = {"avc": 2160, "avc10": 0, "hevc": 2160, "hevc10": 2160, "av1": 2160, "av110": 2160, "vp9": 2160, "vp910": 2160, "dv": 1, "hdr": 1, "src": "android"}
OLD4K = {"avc": 2160, "avc10": 0, "hevc": 2160, "hevc10": 2160, "av1": 0, "av110": 0, "vp9": 2160, "vp910": 0, "dv": 0, "hdr": 1, "src": "android"}
EDGE = {"avc": 1080, "avc10": 0, "hevc": 1080, "hevc10": 1080, "av1": 2160, "av110": 2160, "vp9": 2160, "vp910": 2160, "dv": 0, "hdr": 0, "src": "web"}
EMU = {"avc": 2160, "avc10": 0, "hevc": 2160, "hevc10": 0, "av1": 1080, "av110": 0, "vp9": 2160, "vp910": 0, "mpeg2": 0, "dv": 0, "hdr": 0, "src": "android"}


def V(codec, h=1080, bits=8, transfer=None, dovi=False, dv=None, profile=None, pix=None):
    return {"codec": codec, "height": h, "width": h * 16 // 9, "bits": bits, "transfer": transfer, "dovi": dovi, "dv_profile": dv,
            "profile": profile, "pix_fmt": pix or ("yuv420p10le" if bits > 8 else "yuv420p")}


CASES = [
    # name, video, caps, container_ok, mode, tonemap
    ("h264 on a stick", V("h264"), STICK, True, "direct", False),
    ("h264 mkv on a stick", V("h264"), STICK, False, "copy", False),
    ("h264 High 10 on a stick", V("h264", bits=10, profile="High 10"), STICK, True, "transcode", False),
    ("h264 High 10 on a 4K TV", V("h264", bits=10), GTV4K, True, "transcode", False),
    ("hevc 8 bit on a stick", V("hevc"), STICK, True, "direct", False),
    ("hevc Main 10 on a stick", V("hevc", bits=10, profile="Main 10"), STICK, True, "transcode", False),
    ("hevc Main 10 on a 4K TV", V("hevc", bits=10), GTV4K, False, "copy", False),
    ("hevc HDR10 4K on a stick", V("hevc", 2160, 10, "smpte2084"), STICK, False, "transcode", True),
    ("hevc HDR10 4K on a 4K TV", V("hevc", 2160, 10, "smpte2084"), GTV4K, True, "direct", False),
    ("hevc 4K 8 bit on a 1080p stick", V("hevc", 2160), STICK, True, "transcode", False),
    ("dv 5 without dv", V("hevc", 2160, 10, "smpte2084", True, 5), OLD4K, True, "transcode", False),
    ("dv 5 with dv, direct", V("hevc", 2160, 10, "smpte2084", True, 5), GTV4K, True, "direct", False),
    ("dv 5 with dv, repackaged", V("hevc", 2160, 10, "smpte2084", True, 5), GTV4K, False, "transcode", False),
    ("dv 8 without dv (HDR10 under it)", V("hevc", 2160, 10, "smpte2084", True, 8), OLD4K, False, "copy", False),
    ("dv 8 on a stick", V("hevc", 2160, 10, "smpte2084", True, 8), STICK, False, "transcode", True),
    ("av1 on an older 4K TV", V("av1"), OLD4K, False, "transcode", False),
    ("av1 on a new TV", V("av1"), GTV4K, False, "copy", False),
    ("vp9 profile 2 on a stick", V("vp9", bits=10), STICK, False, "transcode", False),
    ("mpeg2 with no decoder", V("mpeg2video", 576), EMU, False, "transcode", False),
    ("vc1", V("vc1"), GTV4K, False, "transcode", False),
    ("hevc Main 10 in Edge", V("hevc", bits=10), EDGE, False, "copy", False),
    ("av1 4K in Edge", V("av1", 2160), EDGE, False, "copy", False),
    ("hevc 4K in Edge", V("hevc", 2160), EDGE, False, "transcode", False),
    ("emulator hevc 10 bit", V("hevc", 720, 10), EMU, True, "transcode", False),
    ("emulator av1 720p", V("av1", 720), EMU, True, "direct", False),
]


@pytest.mark.parametrize("name,v,caps,cok,mode,tonemap", CASES, ids=[c[0] for c in CASES])
def test_decide_with_caps(name, v, caps, cok, mode, tonemap):
    d = kino.decide_play(v, kino.parse_caps(caps), container_ok=cok)
    assert d["mode"] == mode, (name, d)
    if mode == "transcode":
        assert d["why"], "a conversion always says why (the debug box and the playlog show it)"
        assert d["tonemap"] == tonemap
        assert d["max_h"] <= 1080


LEGACY = [
    # an app or page from before caps sends only hevc (true/false) or nothing
    ("h264", V("h264"), None, "copy"),
    ("h264 High 10", V("h264", bits=10), None, "transcode"),
    ("h264 High 10 from an old cache (no bits, profile name only)", {"codec": "h264", "height": 1080, "profile": "High 10"}, None, "transcode"),
    ("hevc, old app said it has hevc", V("hevc", bits=10), True, "copy"),
    ("hevc, old app said no hevc", V("hevc"), False, "transcode"),
    ("hevc 4K, old app said no hevc (was a 415 before)", V("hevc", 2160), False, "transcode"),
    ("dv 5, old app", V("hevc", 2160, 10, "smpte2084", True, 5), True, "transcode"),
    ("av1", V("av1"), None, "copy"),
    ("mpeg4", V("mpeg4", 480), None, "transcode"),
]


@pytest.mark.parametrize("name,v,hevc,mode", LEGACY, ids=[c[0] for c in LEGACY])
def test_decide_legacy(name, v, hevc, mode):
    assert kino.decide_play(v, None, container_ok=False, legacy_hevc=hevc)["mode"] == mode


def test_parse_caps_rejects_nonsense():
    assert kino.parse_caps(None) is None
    assert kino.parse_caps("not json") is None
    assert kino.parse_caps({"avc": 0, "hevc": 0}) is None  # nothing decodes: a broken report, the old rules apply
    assert kino.parse_caps({"avc": "1080"}) is None
    c = kino.parse_caps(json.dumps({"avc": 1080, "hevc10": True, "junk": 5, "dv": 99999}))
    assert c["avc"] == 1080 and c["hevc10"] == 1 and "junk" not in c and "dv" not in c


def test_transcode_args():
    hdr4k = V("hevc", 2160, 10, "smpte2084")
    a = kino.transcode_args(hdr4k, {"tonemap": True, "max_h": 1080}, True)
    vf = a[a.index("-vf") + 1]
    assert "tonemap" in vf and "scale=-2:1080" in vf and vf.endswith("format=yuv420p")
    assert a[a.index("-c:v") + 1] == "libx264" and a[a.index("-preset") + 1] == "superfast"
    # No zscale on this ffmpeg: no tone mapping (a dull picture beats a black one), still 8 bit and scaled
    b = kino.transcode_args(hdr4k, {"tonemap": True, "max_h": 1080}, False)
    vf = b[b.index("-vf") + 1]
    assert "tonemap" not in vf and "scale=-2:1080" in vf
    c = kino.transcode_args(V("h264", 720, 10), {"tonemap": False, "max_h": 1080}, True)
    assert "scale" not in c[c.index("-vf") + 1] and c[c.index("-preset") + 1] == "veryfast"


def test_vdesc_and_bits():
    assert kino.pix_bits("yuv420p10le") == 10 and kino.pix_bits("yuv420p") == 8 and kino.pix_bits(None, None, "Main 10") == 10
    assert kino.vdesc(V("hevc", 2160, 10, "smpte2084", True, 8, "Main 10")) == "HEVC Main 10 10 bit 2160p HDR10 (Dolby Vision 8)"
    assert kino.vdesc({}) == ""


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_faststart_and_probe_fields(tmp_path):
    def make(name, *extra):
        p = tmp_path / name
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", *extra, str(p)], check=True)
        return p
    fast, slow = make("fast.mp4", "-movflags", "+faststart"), make("slow.mp4")
    assert kino.mp4_faststart(str(fast)) is True
    assert kino.mp4_faststart(str(slow)) is False
    assert kino.mp4_faststart(str(tmp_path / "missing.mp4")) is None
    pr = kino.run_probe(str(slow))
    assert pr["faststart"] is False and pr["video"]["bits"] == 8 and pr["video"]["pix_fmt"] == "yuv420p"
    ten = tmp_path / "ten.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10:duration=1", "-c:v", "libx264", "-pix_fmt", "yuv420p10le", str(ten)], check=True)
    v = kino.run_probe(str(ten))["video"]
    assert v["bits"] == 10 and kino.decide_play(v, kino.parse_caps(STICK))["mode"] == "transcode"


@pytest.fixture(scope="module")
def fid():
    kino.db()
    files, titles = kino.scan_fs()
    kino.LIB.update(files=files, titles=titles)
    return next(iter(files))


async def client():
    c = httpx.AsyncClient(transport=httpx.ASGITransport(app=kino.app), base_url="http://kino.test", headers=H)
    r = await c.post("/api/profiles/1/select")
    assert r.status_code == 200
    return c


def test_head_and_ranges_on_direct_play(fid):
    """A HEAD was 405. Now it answers like the GET would (size, ranges, type) without reading the file. Ranges: open ended, suffix, past the end"""
    size = os.path.getsize(kino.LIB["files"][fid]["path"])

    async def go():
        c = await client()
        try:
            h = await c.head(f"/api/stream/{fid}/direct")
            assert h.status_code == 200 and h.headers["accept-ranges"] == "bytes" and int(h.headers["content-length"]) == size and h.content == b""
            h = await c.head(f"/api/stream/{fid}/direct", headers={"Range": "bytes=100-"})
            assert h.status_code == 206 and h.headers["content-range"] == f"bytes 100-{size - 1}/{size}" and int(h.headers["content-length"]) == size - 100
            r = await c.get(f"/api/stream/{fid}/direct", headers={"Range": "bytes=-500"})
            assert r.status_code == 206 and len(r.content) == 500 and r.headers["content-range"] == f"bytes {size - 500}-{size - 1}/{size}"
            r = await c.get(f"/api/stream/{fid}/direct", headers={"Range": f"bytes={size + 10}-"})
            assert r.status_code == 416 and r.headers["content-range"] == f"bytes */{size}"
            r = await c.get(f"/api/stream/{fid}/direct", headers={"Range": f"bytes={size - 10}-{size + 1000}"})
            assert r.status_code == 206 and len(r.content) == 10
        finally:
            await c.aclose()
    asyncio.run(go())


def test_play_start_converts_what_the_screen_cannot_decode(fid, monkeypatch):
    """/api/play with the device's list: a picture it can't decode is converted (libx264), one it can is copied. vt converts whatever"""
    f = kino.LIB["files"][fid]
    seen = []

    async def fake_probe(_f):
        return {"duration": 60, "container": "matroska,webm", "video": V("hevc", 1080, 10, profile="Main 10"), "audio": [], "subs": [], "chapters": []}

    class P:
        returncode = None

    async def fake_exec(*args, **kw):
        seen.append(list(args))
        out = Path(args[-1])
        out.write_text("#EXTM3U\n#EXTINF:6,\nseg00000.m4s\n")
        return P()
    monkeypatch.setattr(kino, "get_probe", fake_probe)
    monkeypatch.setattr(kino.asyncio, "create_subprocess_exec", fake_exec)
    monkeypatch.setattr(kino, "kill_session", lambda sid: kino.SESS.pop(sid, None))

    async def go():
        c = await client()
        try:
            r = await c.post(f"/api/play/{fid}", json={"t": 0, "caps": STICK})
            assert r.status_code == 200, r.text
            assert r.json()["decision"] == "transcode" and "10 bit" in r.json()["why"]
            a = seen[-1]
            assert a[a.index("-c:v") + 1] == "libx264" and "yuv420p" in a
            r = await c.post(f"/api/play/{fid}", json={"t": 0, "caps": GTV4K})
            assert r.json()["decision"] == "copy" and seen[-1][seen[-1].index("-c:v") + 1] == "copy"
            r = await c.post(f"/api/play/{fid}", json={"t": 0, "caps": GTV4K, "vt": True})
            assert r.json()["decision"] == "transcode" and seen[-1][seen[-1].index("-c:v") + 1] == "libx264"
            # An old app: only hevc true, the copy as before
            r = await c.post(f"/api/play/{fid}", json={"t": 0, "hevc": True})
            assert r.json()["decision"] == "copy"
            rows = kino.db().q("SELECT data FROM playlog WHERE kind = 'hls_start' ORDER BY id DESC LIMIT 1")
            d = json.loads(rows[0]["data"])
            assert d["mode"] == "copy" and "HEVC" in d["codec"]
        finally:
            for sid in list(kino.SESS):
                kino.SESS.pop(sid, None)
            await c.aclose()
    asyncio.run(go())
    assert f  # the file was there


def test_playlog_takes_play_info():
    assert {"play_info", "no_picture"} <= kino.PLAYLOG_KINDS


def test_android_player_user_agent_counts_as_the_app():
    """The app's Android Player (MediaPlayer) sends stagefright as its User-Agent. The profile cookie is tied to the app's User-Agent family,
    so it was turned down on every request and sat buffering, then Reconnecting. It counts as the app now"""
    app_ua = "Mozilla/5.0 (Linux; Android 14; gtv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36 KinoAndroid/5.3 KinoTV"
    assert kino.ua_family("stagefright/1.2 (Linux;Android 14)") == kino.ua_family(app_ua) == "kinoapp/android"
    assert kino.ua_family("Mozilla/5.0 (Windows NT 10.0) Chrome/120") == "chrome/windows"


# ---- surround sound
@pytest.mark.parametrize("channels,layout,label", [(2, "stereo", "stereo"), (1, "mono", "mono"), (3, "3.0", "3.0"), (4, "quad", "4.0"), (4, "4.0", "4.0"), (5, "5.0(side)", "5.0"),
                                                   (6, "5.1", "5.1"), (6, "5.1(side)", "5.1"), (6, None, "5.1"), (7, "6.1", "6.1"), (8, "7.1", "7.1"), (8, "7.1(wide)", "7.1"), (8, None, "7.1")])
def test_layout_label(channels, layout, label):
    assert kino.layout_label(channels, layout) == label


def test_badges_and_audio_menu_name_the_real_layout():
    base = {"video": {"width": 1920}, "subs": []}
    for ch, lay, want in [(6, "5.1(side)", "5.1"), (8, "7.1", "7.1"), (4, "quad", "4.0"), (5, "5.0", "5.0"), (7, "6.1", "6.1")]:
        assert want in kino.badges({**base, "audio": [{"n": 0, "default": True, "channels": ch, "layout": lay}]})
    assert not {"4.0", "5.1", "7.1"} & set(kino.badges({**base, "audio": [{"n": 0, "default": True, "channels": 2}]}))
    atmos = kino.badges({**base, "audio": [{"n": 0, "default": True, "channels": 8, "profile": "Dolby TrueHD + Dolby Atmos"}]})
    assert "Dolby Atmos" in atmos
    assert kino.audio_label({"title": None, "codec": "eac3", "channels": 6, "layout": "5.1(side)"}, "English") == "English EAC3 5.1"
    assert kino.audio_label({"codec": "aac", "channels": 2}, "English") == "English AAC Stereo"
    assert kino.audio_label({"codec": "truehd", "channels": 8, "profile": "Dolby TrueHD + Dolby Atmos"}, "English") == "English TRUEHD 7.1 Atmos"


def test_what_the_screen_asks_for():
    assert kino.want_channels({}) == 2 and kino.want_channels({"ch": 6}) == 6 and kino.want_channels({"ch": 8}) == 8
    assert kino.want_channels({"ch": 3}) == 2 and kino.want_channels({"ch": "x"}) == 2 and kino.want_channels({"ch": [6]}) == 2
    assert kino.want_channels({}, {"ch": 6}) == 6


@pytest.mark.parametrize("want,channels,sound", [(2, 6, "stereo"), (2, 8, "stereo"), (6, 2, "stereo"), (6, 1, "stereo"), (6, 6, "5.1"), (6, 8, "5.1"), (6, 4, "5.1"),
                                                (6, 3, "5.1"), (6, 5, "5.1"), (8, 8, "7.1"), (8, 6, "5.1"), (8, 2, "stereo")])
def test_audio_out_keeps_surround_only_where_it_is_wanted(want, channels, sound):
    got, args, lay = kino.audio_out({"channels": channels}, want)
    assert got == sound
    if sound == "stereo":
        assert args[args.index("-ac") + 1] == "2" and lay is None
    else:
        assert args[args.index("-ac") + 1] == ("8" if sound == "7.1" else "6") and lay == f"aformat=channel_layouts={sound}"
    assert kino.audio_out(None, 6)[0] == "stereo"


def test_play_start_sends_surround_to_a_screen_that_asked(fid, monkeypatch):
    """A 5.1 track is converted to AAC 5.1 for a screen asking for 6 channels and to stereo for everyone else (the default)"""
    seen = []

    async def fake_probe(_f):
        return {"duration": 60, "container": "matroska,webm", "video": V("h264", 1080, 8),
                "audio": [{"n": 0, "codec": "eac3", "channels": 2, "layout": "stereo", "lang": "eng"}, {"n": 1, "codec": "eac3", "channels": 6, "layout": "5.1(side)", "lang": "eng"}], "subs": [], "chapters": []}

    class P:
        returncode = None

    async def fake_exec(*args, **kw):
        seen.append(list(args))
        Path(args[-1]).write_text("#EXTM3U\n#EXTINF:6,\nseg00000.m4s\n")
        return P()
    monkeypatch.setattr(kino, "get_probe", fake_probe)
    monkeypatch.setattr(kino.asyncio, "create_subprocess_exec", fake_exec)
    monkeypatch.setattr(kino, "kill_session", lambda sid: kino.SESS.pop(sid, None))

    async def go():
        c = await client()
        try:
            r = await c.post(f"/api/play/{fid}", json={"t": 0, "audio": 1, "caps": GTV4K})
            a = seen[-1]
            assert r.json()["sound"] == "stereo" and a[a.index("-ac") + 1] == "2" and "aformat" not in a[a.index("-af") + 1]
            r = await c.post(f"/api/play/{fid}", json={"t": 0, "audio": 1, "caps": GTV4K, "ch": 6})
            a = seen[-1]
            assert r.json()["sound"] == "5.1" and a[a.index("-ac") + 1] == "6" and a[a.index("-b:a") + 1] == "384k"
            # The whole length is sent, a converted stream is made as it plays so the player can't know it from the stream itself
            assert r.json()["duration"] == 60
            assert a[a.index("-af") + 1].endswith("aformat=channel_layouts=5.1") and "aresample=async=1000" in a[a.index("-af") + 1]
            # A screen asking for 8 gets 5.1 from a 5.1 track, never an invented 7.1
            r = await c.post(f"/api/play/{fid}", json={"t": 0, "audio": 1, "caps": GTV4K, "ch": 8})
            assert r.json()["sound"] == "5.1"
            # The stereo track stays stereo whatever was asked
            r = await c.post(f"/api/play/{fid}", json={"t": 0, "audio": 0, "caps": GTV4K, "ch": 6})
            assert r.json()["sound"] == "stereo"
            rows = kino.db().q("SELECT data FROM playlog WHERE kind = 'hls_start' ORDER BY id DESC LIMIT 1")
            assert json.loads(rows[0]["data"])["sound"] == "stereo"
        finally:
            for sid in list(kino.SESS):
                kino.SESS.pop(sid, None)
            await c.aclose()
    asyncio.run(go())


@pytest.mark.skipif(not shutil.which("ffmpeg") or not shutil.which("ffprobe"), reason="needs ffmpeg")
@pytest.mark.parametrize("src_layout,want,channels_out", [("5.1", 6, 6), ("5.1(side)", 6, 6), ("quad", 6, 6), ("5.0", 6, 6), ("7.1", 8, 8), ("7.1", 6, 6), ("stereo", 6, 2)])
def test_the_real_stream_has_the_channels_asked_for(tmp_path, src_layout, want, channels_out):
    """What a Windows test does by hand: the converted stream's init segment, read by ffprobe, has 6 channels for a 5.1 film"""
    src = tmp_path / "in.mka"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=440:d=3", "-af", f"aformat=channel_layouts={src_layout}", "-c:a", "flac", str(src)], check=True)
    ch = int(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels", "-of", "csv=p=0", str(src)], capture_output=True, text=True).stdout.strip())
    sound, aargs, alay = kino.audio_out({"channels": ch}, want)
    out = tmp_path / "o"
    out.mkdir()
    af = "aresample=48000,aresample=async=1000:first_pts=0" + ("," + alay if alay else "")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), *aargs, "-af", af, "-f", "hls", "-hls_time", "6", "-hls_playlist_type", "event", "-hls_segment_type", "fmp4",
                    "-hls_fmp4_init_filename", "init.mp4", "-hls_segment_filename", str(out / "seg%05d.m4s"), str(out / "index.m3u8")], check=True)
    got = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=channels", "-of", "csv=p=0", str(out / "init.mp4")], capture_output=True, text=True).stdout.strip()
    assert int(got) == channels_out


def test_an_addon_source_shows_its_sound_in_the_player(monkeypatch):
    """The player header said nothing for an addon source that had not been probed, a 5.1 source looked like any other. Now the source's title gives
    a hint badge, and once probed the real layout is the badge"""
    kino.db()
    sid = "s_test_sound"
    kino.db().q("INSERT OR REPLACE INTO streams (id, kind, video_id, name, label, url) VALUES (?,?,?,?,?,?)",
                (sid, "movie", "tt0000010", "Dunkirk", "Dunkirk 2017 1080p BluRay DD5.1 x264", "https://example.com/Dunkirk.2017.mkv"))

    async def go():
        c = await client()
        try:
            r = await c.get(f"/api/file/{sid}")
            return r.status_code, r.json()
        finally:
            await c.aclose()
    code, j = asyncio.run(go())
    if code == 200:
        assert j["badges"] == ["5.1"] and j["sound_hint"] == "5.1"
        kino.db().q("INSERT OR REPLACE INTO probe VALUES (?,?,?,?)", ("https://example.com/Dunkirk.2017.mkv", 0, 0, json.dumps(
            {"duration": 60, "video": V("h264", 1080, 8) | {"width": 1920}, "audio": [{"n": 0, "codec": "eac3", "channels": 6, "layout": "5.1(side)", "lang": "eng", "default": True}], "subs": []})))
        code, j = asyncio.run(go())
        assert j["badges"][-1] == "5.1" and j["sound_hint"] is None and j["audio"][0]["label"].endswith("EAC3 5.1")


def test_sound_look_reads_what_the_file_really_has(monkeypatch):
    """A source whose title says nothing can still have 5.1: the player asks once and the answer decides if it goes through the converter"""
    kino.db()
    sid = "s_test_look"
    kino.db().q("INSERT OR REPLACE INTO streams (id, kind, video_id, name, label, url) VALUES (?,?,?,?,?,?)", (sid, "movie", "tt0000011", "Dunkirk", "Dunkirk 2017", "https://example.com/d.mkv"))
    got = {"duration": 3600, "audio": [{"n": 0, "codec": "eac3", "channels": 6, "layout": "5.1(side)", "lang": "eng", "default": True}], "video": V("h264", 1080) | {"width": 1920}, "subs": []}

    async def fake(r):
        return "https://example.com/d.mkv", {}, got
    monkeypatch.setattr(kino, "addon_probe", fake)

    async def go():
        c = await client()
        try:
            return (await c.get(f"/api/sound/{sid}")).json()
        finally:
            await c.aclose()
    j = asyncio.run(go())
    assert j["looked"] and j["duration"] == 3600 and "5.1" in j["badges"] and j["audio"][0]["channels"] == 6 and j["audio"][0]["label"].endswith("EAC3 5.1")

    async def broken(r):
        raise RuntimeError("no")
    monkeypatch.setattr(kino, "addon_probe", broken)
    assert asyncio.run(go()) == {"audio": [], "badges": [], "looked": False}
