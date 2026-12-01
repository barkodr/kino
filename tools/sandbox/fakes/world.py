"""The fake world the sandbox serves: films, shows, episodes and sources. Everything is fixed (no randomness), so every run and every
machine sees the same catalogs, ids, hashes and file names. Ids are made up (tt99...) so they never clash with real titles."""
import datetime
import hashlib

# A real Cinemeta poster and background live on these hosts. The fake keeps the same addresses, Kino's image proxy is pointed at the
# fake image server with KINO_SANDBOX_IMG (see app.py), so a missing background behaves like a real one (a 404 from metahub)
POSTER = "https://images.metahub.space/poster/medium/{id}/img"
BACKGROUND = "https://images.metahub.space/background/medium/{id}/img"
LOGO = "https://images.metahub.space/logo/medium/{id}/img"
THUMB = "https://episodes.metahub.space/{id}/{s}/{e}/w780.jpg"

# (id, name, year, genres, rating, has_background, has_logo)
MOVIES = [
    ("tt9900001", "Paper Harbor", 2019, ["Drama", "Mystery"], "7.8", True, True),
    ("tt9900002", "The Quiet Engine", 2021, ["Sci-Fi", "Thriller"], "7.2", True, True),
    ("tt9900003", "Glass Orchard", 2018, ["Drama"], "6.9", True, False),
    ("tt9900004", "Northern Static", 2022, ["Thriller", "Crime"], "7.5", False, False),
    ("tt9900005", "Moth Season", 2017, ["Horror"], "6.1", True, True),
    ("tt9900006", "Copper Valley", 2020, ["Western", "Drama"], "7.0", True, False),
    ("tt9900007", "Ten Below Zero", 2023, ["Action", "Adventure"], "6.6", True, True),
    ("tt9900008", "The Last Lantern", 2016, ["Fantasy", "Family"], "7.9", False, True),
    ("tt9900009", "Salt and Iron", 2015, ["History", "War"], "8.1", True, True),
    ("tt9900010", "Driftwood", 2024, ["Comedy", "Romance"], "6.4", True, False),
    ("tt9900011", "Blue Hour Heist", 2022, ["Crime", "Comedy"], "7.3", True, True),
    ("tt9900012", "Orbit of Ash", 2025, ["Sci-Fi", "Adventure"], "7.6", False, False),
]

# (id, name, year, genres, rating, has_background, has_logo, cinemeta seasons, addon seasons, episodes per season, long episodes)
# addon seasons differs from cinemeta seasons only for Tracker: the case where Stremio (which reads the addon's meta) shows 4 seasons
SERIES = [
    ("tt9900101", "Harbor Lights", 2018, ["Drama", "Crime"], "8.0", True, True, 4, 4, 8, False),
    ("tt9900102", "Evergreen Street", 2008, ["Drama", "Comedy"], "7.4", True, True, 12, 12, 22, False),
    ("tt9900103", "Night Shift", 2019, ["Drama"], "7.7", True, True, 3, 3, 10, False),
    ("tt9900104", "Coastline", 2021, ["Mystery", "Thriller"], "7.1", True, False, 2, 2, 6, False),
    ("tt9900105", "Tracker", 2024, ["Action", "Crime", "Drama"], "7.2", True, True, 3, 4, 10, False),
    ("tt9900106", "Static Bloom", 2020, ["Sci-Fi", "Drama"], "6.8", False, False, 2, 2, 8, False),
    ("tt9900107", "The Long Watch", 2022, ["Documentary", "History"], "8.3", True, True, 1, 1, 6, True),
    ("tt9900108", "Little Foxes", 2023, ["Animation", "Family"], "7.0", False, True, 2, 2, 10, False),
    # On the Storage Box and in My List with episodes newer than when they were added: the "New Episodes in My List" row
    ("tt9900109", "Ridge Patrol", 2022, ["Action", "Drama"], "7.3", True, False, 2, 2, 8, False),
    ("tt9900110", "Mercy Bay", 2021, ["Drama", "Romance"], "7.1", True, True, 3, 3, 8, False),
]

EP_NAMES = ["Arrival", "Undertow", "The Ledger", "Lights Out", "Crossing", "Small Hours", "Fault Line", "Open Water", "Signals",
            "Keepsake", "Low Tide", "The Visitor", "Paper Trail", "Static", "Homecoming", "North Road", "Embers", "Glasshouse",
            "Last Orders", "Daybreak", "Outliers", "The Turn"]


def h40(*parts):
    """A torrent style info hash (40 hex), the same every run"""
    return hashlib.sha1(":".join(str(p) for p in parts).encode()).hexdigest()


def movie_meta(m, full=True):
    mid, name, year, genres, rating, bg, logo = m
    out = {"id": mid, "imdb_id": mid, "type": "movie", "name": name, "year": str(year), "releaseInfo": str(year), "genres": genres,
           "imdbRating": rating, "poster": POSTER.format(id=mid), "posterShape": "poster",
           "description": f"{name} is a made up film that only exists in the Kino test sandbox.",
           "released": f"{year}-03-14T00:00:00.000Z", "runtime": "62 min"}
    if bg:
        out["background"] = BACKGROUND.format(id=mid)
    if logo:
        out["logo"] = LOGO.format(id=mid)
    if full:
        out["cast"] = ["Ada Field", "Ben Morrow", "Cleo Hart"]
        out["director"] = ["Dana Quill"]
        out["trailerStreams"] = [{"title": f"{name} trailer", "ytId": yt_id(mid)}]
    return out


def yt_id(mid):
    """An 11 character YouTube style id for a title's trailer. The browser harness answers these with a fake YouTube player"""
    return "sbx" + mid[-8:]


# The shows of the "New Episodes in My List" row: (season, the episodes that aired in the last few days). Their earlier episodes in that season aired
# three weeks ago, the later ones are not out yet (a week apart from tomorrow). Times are worked out when asked, so they stay recent on any day
NEW_EPS = {"tt9900108": (2, [1, 2, 3]), "tt9900109": (2, [1, 2]), "tt9900110": (3, [3, 4])}


def released(sid, year, sn, ep):
    new = NEW_EPS.get(sid)
    if new and sn == new[0]:
        now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)
        if ep in new[1]:
            at = now - datetime.timedelta(days=len(new[1]) - new[1].index(ep), hours=2)
        elif ep < new[1][0]:
            at = now - datetime.timedelta(days=21 - ep)
        else:
            at = now + datetime.timedelta(days=1 + 7 * (ep - new[1][-1]))
        return at.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    # One year per season from the show's first year, all in the past
    return f"{min(year + sn - 1, 2025)}-{1 + (ep - 1) % 12:02d}-{1 + ((ep - 1) // 12) * 14:02d}T20:00:00.000Z"


def episodes(s, seasons):
    """The videos list for a show. Every episode aired well before today, except in the New Episodes shows (NEW_EPS)"""
    sid, name, year = s[0], s[1], s[2]
    per = s[9]
    vids = []
    for sn in range(1, seasons + 1):
        for ep in range(1, per + 1):
            vids.append({"id": f"{sid}:{sn}:{ep}", "season": sn, "episode": ep, "number": ep,
                         "name": EP_NAMES[(sn * 7 + ep) % len(EP_NAMES)], "title": EP_NAMES[(sn * 7 + ep) % len(EP_NAMES)],
                         "released": released(sid, year, sn, ep),
                         "thumbnail": THUMB.format(id=sid, s=sn, e=ep),
                         "overview": f"Season {sn}, episode {ep} of {name}."})
    return vids


def series_meta(s, full=True, source="cinemeta"):
    sid, name, year, genres, rating, bg, logo, cm_seasons, ad_seasons = s[:9]
    out = {"id": sid, "imdb_id": sid, "type": "series", "name": name, "year": f"{year}-", "releaseInfo": f"{year}-", "genres": genres,
           "imdbRating": rating, "poster": POSTER.format(id=sid), "posterShape": "poster",
           "description": f"{name} is a made up show that only exists in the Kino test sandbox."}
    if bg:
        out["background"] = BACKGROUND.format(id=sid)
    if logo:
        out["logo"] = LOGO.format(id=sid)
    if full:
        out["cast"] = ["Eli Brook", "Fay Lin", "Gus Okafor"]
        out["videos"] = episodes(s, cm_seasons if source == "cinemeta" else ad_seasons)
        out["trailerStreams"] = [{"title": f"{name} trailer", "ytId": yt_id(sid)}]
        out["runtime"] = "58 min" if s[10] else "44 min"
    return out


MOVIE_BY_ID = {m[0]: m for m in MOVIES}
SERIES_BY_ID = {s[0]: s for s in SERIES}


def find(mid):
    return MOVIE_BY_ID.get(mid) or SERIES_BY_ID.get(mid)


def has_image(kind, mid):
    """Whether the fake metahub has this picture. Posters always, backgrounds and logos only when the title has them"""
    t = find(mid)
    if not t:
        return False
    if kind == "poster":
        return True
    if kind == "background":
        return bool(t[5])
    if kind == "logo":
        return bool(t[6])
    return False


def video_for(vid):
    """Which test video file plays for an id. One 25 minute file for everything (see media.py for why it is that long)"""
    return "episode.mp4"


VIDEO_SECONDS = 1500


def streams_for(kind, vid, base):
    """Torrentio style sources for one film or episode. The first two are cached on TorBox (instant), the last one isn't (would have to
    download first). Their addresses go through the fake addon's resolve endpoint, like Torrentio's /resolve/torbox/..."""
    t = find(vid.split(":")[0])
    if not t:
        return []
    name = t[1].replace(" ", ".")
    if kind == "series" and vid.count(":") == 2:
        _, sn, ep = vid.split(":")
        fname = f"{name}.S{int(sn):02d}E{int(ep):02d}"
    else:
        fname = f"{name}.{t[2]}"
    out = []
    for q, size, seeds, cached in (("1080p", "2.1 GB", 412, True), ("720p", "1.1 GB", 180, True), ("2160p", "14.8 GB", 35, False)):
        h = h40(vid, q)
        tag = "[TB+]" if cached else "[TB download]"
        out.append({"name": f"Torrentio\n{tag} {q}", "title": f"{fname}.{q}.WEB-DL.x264.mp4\n👤 {seeds} 💾 {size} ⚙️ FakeTracker",
                    "url": f"{base}/resolve/torbox/{h}/0/{fname}.{q}.mp4",
                    "behaviorHints": {"bingeGroup": f"torrentio|{q}", "filename": f"{fname}.{q}.WEB-DL.x264.mp4"}})
    return out


def hash_cached(h, vid_hashes):
    """Whether TorBox says a hash is cached in the default world (1080p and 720p yes, 2160p no)"""
    return vid_hashes.get(h, {}).get("cached", False)


def all_hashes():
    """hash -> {vid, quality, cached} for every source in the world"""
    out = {}
    for m in MOVIES:
        for q, cached in (("1080p", True), ("720p", True), ("2160p", False)):
            out[h40(m[0], q)] = {"vid": m[0], "q": q, "cached": cached}
    for s in SERIES:
        for sn in range(1, max(s[7], s[8]) + 1):
            for ep in range(1, s[9] + 1):
                vid = f"{s[0]}:{sn}:{ep}"
                for q, cached in (("1080p", True), ("720p", True), ("2160p", False)):
                    out[h40(vid, q)] = {"vid": vid, "q": q, "cached": cached}
    return out
