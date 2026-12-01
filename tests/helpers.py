"""Small builders for stub data shaped like what Cinemeta and addons really send"""
import datetime
import time

DAY = 86400


def iso(ts):
    return datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def episodes(mid, season, count, first_ts, gap_days=7, names=True, thumbs=True, dates=True):
    """A season the way Cinemeta lists it: tt123:4:1 ids, season, episode and number, name, overview, thumbnail, released"""
    out = []
    for e in range(1, count + 1):
        v = {"id": f"{mid}:{season}:{e}", "season": season, "episode": e, "number": e}
        if names:
            v["name"] = f"S{season} Episode {e} title"
            v["overview"] = f"What happens in S{season}E{e}"
        if thumbs:
            v["thumbnail"] = f"https://episodes.example/{mid}/{season}/{e}.jpg"
        if dates:
            v["released"] = iso(first_ts + (e - 1) * gap_days * DAY)
        out.append(v)
    return out


def series_meta(mid, name, videos, bg=None):
    return {"meta": {"id": mid, "imdb_id": mid, "type": "series", "name": name, "description": f"About {name}", "genres": ["Drama"],
                     "releaseInfo": "2024-", "imdbRating": "7.5", "poster": f"https://posters.example/{mid}.jpg",
                     "background": bg or f"https://bg.example/{mid}.jpg", "videos": videos}}


def meta_addon_manifest(name="Fresh Meta"):
    return {"id": "org.test." + name.lower().replace(" ", ""), "name": name, "version": "1.0.0", "resources": ["meta"], "types": ["series", "movie"],
            "idPrefixes": ["tt"], "catalogs": []}


def stream_addon_manifest(name="Streams"):
    return {"id": "org.test.streams", "name": name, "version": "1.0.0", "resources": ["stream"], "types": ["movie", "series"], "idPrefixes": ["tt"], "catalogs": []}


def now():
    return time.time()
