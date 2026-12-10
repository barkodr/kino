"""File names the Library reads: the two new fixes (catalogue numbers before a film, release names with no separators) and a table of
ordinary names that must read exactly as before"""
import pytest

import app as k


def g(rel):
    x = k.guess_uncached(rel)
    return (x.get("title"), x.get("type"), x.get("season"), x.get("episode"), x.get("year"))


FIXED = [
    ("M1 The Matrix (1999).mkv", ("The Matrix", "movie", None, None, 1999)),
    ("TS1 Trainspotting (1996).mkv", ("Trainspotting", "movie", None, None, 1996)),
    ("WS09 Othello (1995).mkv", ("Othello", "movie", None, None, 1995)),
    ("torrents/M1 The Matrix (1999)/M1 The Matrix (1999).mkv", ("The Matrix", "movie", None, None, 1999)),
    ("eastofedens01e03multi2160pnfweb-dlddp51atmosdvhdrh265-ozw.mkv", ("eastofeden", "episode", 1, 3, None)),
]

SAME_AS_BEFORE = [
    ("Zeitgeist.Addendum.2008.1080p.WEBRip.x264-[YTS.MX].mp4", ("Zeitgeist Addendum", "movie", None, None, 2008)),
    ("The.Matrix.1999.1080p.BluRay.x264-[YTS.AM].mp4", ("The Matrix", "movie", None, None, 1999)),
    ("East.of.Eden.S01E02.MULTi.2160p.NF.WEB-DL.DDP5.1.Atmos.DV.HDR.H.265-OZW.mkv", ("East of Eden", "episode", 1, 2, None)),
    ("Breaking Bad - S05E14 - Ozymandias.mkv", ("Breaking Bad", "episode", 5, 14, None)),
    ("Law & Order - Special Victims Unit - S06E03 - Name.mkv", ("Law & Order Special Victims Unit", "episode", 6, 3, None)),
    ("Greys.Anatomy.S23E04.1080p.WEB.h264-ETHEL.mkv", ("Greys Anatomy", "episode", 23, 4, None)),
    ("The.Voice.US.S14E02.720p.HDTV.x264.mkv", ("The Voice", "episode", 14, 2, None)),
    ("Tracker.2024.S04E05.1080p.WEB.H264.mkv", ("Tracker", "episode", 4, 5, 2024)),
    ("U2 3D (2008).mkv", ("U2", "movie", None, None, 2008)),
    ("X2 X-Men United (2003).mkv", ("X-Men United", "movie", None, None, 2003)),
    ("Se7en (1995).mkv", ("Se7en", "movie", None, None, 1995)),
    ("2001 A Space Odyssey (1968).mkv", ("2001 A Space Odyssey", "movie", None, None, 1968)),
    ("Blade Runner 2049 (2017).mkv", ("Blade Runner 2049", "movie", None, None, 2017)),
    ("M3GAN (2022).mkv", ("M3GAN", "movie", None, None, 2022)),
    ("Office Space.mkv", ("Office Space", "movie", None, None, None)),
    ("R2B Return to Base (2012).mkv", ("R2B Return to Base", "movie", None, None, 2012)),
    ("Friends.S01E01.The.One.Where.It.All.Began.mkv", ("Friends", "episode", 1, 1, None)),
    ("Doctor.Who.2005.S01E01.Rose.mkv", ("Doctor Who", "episode", 1, 1, 2005)),
    ("Planet Earth II 2016 S01E01.mkv", ("Planet Earth II", "episode", 1, 1, 2016)),
]


def before(rel):
    """What the reader gave before the two fixes: guessit plus the cut title fix"""
    from pathlib import Path

    from guessit import guessit
    parts = Path(rel).parts
    if parts and parts[0] in k.KIND_DIRS:
        parts = parts[1:]
    x = k.fix_cut_title(dict(guessit(str(Path(*parts)))), rel)
    return (x.get("title"), x.get("type"), x.get("season"), x.get("episode"), x.get("year"))


@pytest.mark.parametrize("rel,want", FIXED)
def test_fixed_names(rel, want):
    assert g(rel) == want


@pytest.mark.parametrize("rel,want", SAME_AS_BEFORE)
def test_ordinary_names_read_as_before(rel, want):
    assert g(rel) == want
    assert g(rel) == before(rel)


def test_squashed_episode_joins_its_show():
    files, titles = {}, {}
    for tid, name, kind, n in (("a", "East of Eden", "series", 7), ("b", "eastofeden", "series", 1), ("c", "eastofeden", "movie", 1)):
        fids = [f"{tid}{i}" for i in range(n)]
        for f in fids:
            files[f] = {"title_id": tid}
        titles[tid] = {"id": tid, "kind": kind, "guess_name": name, "files": fids, "size": n, "added": 0}
    k.join_squashed(files, titles)
    assert sorted(titles) == ["a", "c"]  # a film with the same letters is not touched
    assert len(titles["a"]["files"]) == 8 and files["b0"]["title_id"] == "a"


# ---- what a release name says about its sound (a hint, ffprobe wins once the file is probed)
AUDIO_HINTS = [
    ("Movie.2020.1080p.BluRay.DDP5.1.Atmos.x265-GRP.mkv", 6),
    ("Movie.2020.1080p.WEB-DL.DD+5.1.H264-GRP.mkv", 6),
    ("Movie.2020.1080p.WEB-DL.DD5.1.H264-GRP.mkv", 6),
    ("eastofedens01e03multi2160pnfweb-dlddp51atmosdvhdrh265-ozw.mkv", 6),
    ("Movie.2020.2160p.UHD.BluRay.TrueHD.7.1.Atmos.HEVC-GRP.mkv", 8),
    ("Movie.2020.2160p.UHD.BluRay.TrueHD.Atmos.HEVC-GRP.mkv", 8),
    ("Movie.2020.1080p.BluRay.DTS-HD.MA.7.1.x264-GRP.mkv", 8),
    ("Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-GRP.mkv", 6),
    ("Movie.2020.1080p.BluRay.DTS.x264-GRP.mkv", 6),
    ("Movie.2020.1080p.WEB.AAC2.0.H264-GRP.mkv", 2),
    ("Movie.2020.1080p.WEB.AAC5.1.H264-GRP.mkv", 6),
    ("Movie.2020.1080p.WEB.EAC3.6.1.H264-GRP.mkv", 7),
    ("Movie.2020.1080p.WEB.DD4.0.H264-GRP.mkv", 4),
    ("Movie.2020.1080p.WEB.AC3.4.1.H264-GRP.mkv", 5),
    ("Movie.2020.1080p.BluRay.5.1.x264-GRP.mkv", 6),
    ("Movie.1972.576p.DVD.Quad.XviD.avi", 4),
    ("Movie.2020.1080p.WEB.H264-GRP.mkv", None),       # nothing said
    ("Chicken.Run.2.0.2000.1080p.WEB.H264-GRP.mkv", None),   # a 2.0 in a title isn't sound
    ("Movie.2020.1080p.WEB.AAC.H264-GRP.mkv", None),   # AAC with no number says nothing
]


@pytest.mark.parametrize("name,want", AUDIO_HINTS)
def test_audio_hint_from_release_name(name, want):
    assert k.audio_hint(name) == want


def test_audio_rank_only_counts_surround():
    assert k.audio_rank("Movie.DDP5.1.mkv") == 1 and k.audio_rank("Movie.AAC2.0.mkv") == 0 and k.audio_rank("Movie.mkv") == 0


def test_sync_reads_names_like_the_server():
    """sync/sync.py runs on its own so it has its own copy of the name reading, the two must agree"""
    import importlib.util
    import os
    from pathlib import Path
    os.environ.setdefault("TORBOX_API_KEY", "x")
    src = (Path(__file__).resolve().parent.parent / "sync" / "sync.py").read_text()
    start = src.index("AUDIO_CODEC_RX = ")
    end = src.index("def media_key")
    ns = {"re": __import__("re")}
    exec(src[start:end], ns)
    for name, want in AUDIO_HINTS:
        assert ns["audio_hint"](name) == want == k.audio_hint(name)
        assert ns["audio_rank"](name) == k.audio_rank(name)


def test_sources_list_shows_the_sound_a_title_says():
    f = k.stream_facts({"title": "Movie 2020 1080p BluRay\n👤 12 💾 8 GB ⚙️ x\nDTS-HD MA 7.1"}, "https://x.test/a.mkv", "Movie 2020 1080p BluRay DTS-HD MA 7.1")
    assert f["sound"] == "7.1"
    assert k.stream_facts({}, "https://x.test/Movie.DDP5.1.Atmos.mkv", "Movie")["sound"] == "5.1 Atmos"
    assert k.stream_facts({}, "https://x.test/Movie.AAC2.0.mkv", "Movie")["sound"] == "Stereo"
    assert k.stream_facts({}, "https://x.test/Movie.mkv", "Movie")["sound"] == ""


LANGUAGES = [
    ("Movie.2020.1080p.BluRay.RUS.x264-GRP", "other"), ("Movie.2020.1080p.Hindi.WEB-DL", "other"), ("Movie.2020.ITA.1080p.WEB", "other"), ("Movie 2020 1080p 🇷🇺 WEB", "other"),
    ("Movie 2020 1080p TRUEFRENCH BluRay", "fr"), ("Movie.2020.VOSTFR.1080p", "fr"), ("Movie 2020 1080p 🇫🇷 WEB", "fr"),
    ("Movie.2020.GERMAN.DL.1080p", "de"), ("Film 2020 1080p 🇩🇪 WEB", "de"), ("Movie.2020.GERMAN.FRENCH.1080p", "de"),
    ("Movie.2020.GERMAN.RUS.1080p", "other"),
    ("Movie.2020.1080p.MULTi.TRUEFRENCH.BluRay", "en"), ("Movie.2020.1080p.GERMAN.ENG.DUAL", "en"), ("Movie 2020 1080p 🇬🇧 🇫🇷 WEB", "en"),
    ("Movie.2020.1080p.DUAL.Audio.Hindi.English", "en"), ("Movie.2020.1080p.BluRay.x264-GRP", ""),
]


@pytest.mark.parametrize("text,want", LANGUAGES)
def test_source_language_from_the_name(text, want):
    assert k.source_language(text) == want


def test_only_other_languages_are_hidden():
    assert k.source_not_english("Movie.2020.RUS") is True
    assert k.source_not_english("Movie.2020.GERMAN") is False and k.source_not_english("Movie.2020.TRUEFRENCH") is False


def test_source_language_ignores_the_title_and_trusts_the_tracks():
    assert k.source_language("Dan.in.Real.Life.2007.1080p.BluRay", None, "Dan in Real Life") == ""
    assert k.source_language("Movie.2020.RUS", [{"lang": "eng"}, {"lang": "rus"}]) == "en"     # English is in it
    assert k.source_language("Movie.2020.1080p", [{"lang": "rus"}]) == "other"
    assert k.source_language("Movie.2020.1080p", [{"lang": "ger"}, {"lang": "rus"}]) == "de"
    assert k.source_language("Movie.2020.1080p", [{"lang": "fre"}]) == "fr"
    assert k.source_language("Movie.2020.1080p", [{"lang": "rus"}, {"lang": None}]) == ""        # a track with no language, can't say
