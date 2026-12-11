"""The fake outside world for the Kino sandbox, in one process:

- Cinemeta (catalogs, search, meta with episodes) at http://127.0.0.1:<cinemeta port>/cinemeta, plus the fake metahub pictures at /_img
- Two Stremio addons at http://127.0.0.1:<addon port>: Torrentio (TorBox sources) at /torrentio and a TMDB style meta addon at /tmdb
- TorBox's api at http://127.0.0.1:<torbox port>/v1/api and its download server at /dl

Every server also answers /_control (GET the state and call log, POST to switch behaviours) and /_health.
Run: python fakes/server.py --cinemeta 7101 --addon 7102 --torbox 7100 --videos /tmp/videos
"""
import argparse
import asyncio
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import parse_qsl, unquote

sys.path.insert(0, str(Path(__file__).parent))

import uvicorn  # noqa: E402
from fastapi import FastAPI, Request  # noqa: E402
from fastapi.responses import JSONResponse, RedirectResponse, Response, StreamingResponse  # noqa: E402

import images  # noqa: E402
import world  # noqa: E402

DEFAULTS = {
    # mode: normal | slow | error | empty. seconds: how long slow waits. only: a list of ids it applies to (empty means all)
    "cinemeta": {"mode": "normal", "seconds": 0, "only": []},
    # langs: extra cached sources named in other languages ("GERMAN", "TRUEFRENCH", "RUS", ...), for the Sources list and English Sources Only
    "torrentio": {"mode": "normal", "seconds": 0, "only": [], "langs": []},
    "tmdb": {"mode": "normal", "seconds": 0, "only": []},
    # mode: instant | slow | fail_once | rate_limited | never_ready. seconds: slow wait, or retry-after for rate_limited.
    # fails: how many requestdl calls fail (fail_once, sets 1 if not given) or get 429 (rate_limited, 0 = all of them) before it works.
    # only: a list of hashes or video ids it applies to
    "torbox": {"mode": "instant", "seconds": 0, "fails": 0, "only": []},
    # The fake metahub pictures, per title id (tt...): missing answers 404 even when the title has the picture (art that comes later),
    # error answers 503, slow waits `seconds` first. Kinds limits it to some pictures (background, poster, logo, thumb), empty means all
    "img": {"missing": [], "error": [], "slow": [], "seconds": 0, "kinds": []},
    # TorBox's download server. video: serve this file from the videos folder instead (a codec test file, an mp4 with its index at the end).
    # kbps: bandwidth cap per connection (a slow link). close_after_kb: each answer stops after this much (a server that drops connections).
    # max_conns: more connections at once than this get 429 (a CDN that allows one or two per link)
    "dl": {"video": "", "kbps": 0, "close_after_kb": 0, "max_conns": 0},
}


class World:
    def __init__(self):
        self.reset()

    def reset(self):
        self.cfg = json.loads(json.dumps(DEFAULTS))
        self.log = []
        self.t0 = time.time()
        self.torrents = {}  # hash -> torbox torrent record
        self.next_id = 1000
        self.failed = 0

    def note(self, server, what, **kw):
        self.log.append({"t": round(time.time() - self.t0, 3), "at": time.time(), "server": server, "what": what, **kw})
        if len(self.log) > 5000:
            del self.log[:1000]

    def set(self, body):
        if body.get("reset"):
            self.reset()
        for k in DEFAULTS:
            if isinstance(body.get(k), dict):
                self.cfg[k].update(body[k])
                if k == "torbox":
                    self.failed = 0
                    if "fails" not in body[k]:
                        self.cfg[k]["fails"] = 1 if self.cfg[k].get("mode") == "fail_once" else 0
        return self.cfg

    def applies(self, k, *ids):
        only = self.cfg[k].get("only") or []
        return not only or any(i in only for i in ids if i)


W = World()
VIDEOS = Path(".")
PORTS = {}


def control_routes(app, name):
    @app.get("/_health")
    async def health():
        return {"ok": True, "server": name}

    @app.get("/_control")
    async def control_get(since: float = 0):
        return {"config": W.cfg, "log": [x for x in W.log if x["t"] >= since], "ports": PORTS}

    @app.post("/_control")
    async def control_set(request: Request):
        body = await request.json()
        cfg = W.set(body)
        W.note(name, "control", body=body)
        return {"config": cfg}


async def behave(k, *ids):
    """Applies the switchable behaviour for one fake. Gives back a response to send instead, or None to carry on normally"""
    c = W.cfg[k]
    if not W.applies(k, *ids):
        return None
    if c["mode"] == "slow" and c.get("seconds"):
        await asyncio.sleep(float(c["seconds"]))
    if c["mode"] == "error":
        return JSONResponse({"err": "fake error"}, status_code=500)
    if c["mode"] == "empty":
        return "empty"
    return None


def parse_extra(extra):
    """search=foo&skip=20 from a Stremio resource path"""
    if not extra:
        return {}
    return {k: v for k, v in parse_qsl(unquote(extra).replace("%26", "&"), keep_blank_values=True)}


# ---------------------------------------------------------------- cinemeta

def cinemeta_manifest():
    extra = [{"name": "search"}, {"name": "genre", "options": sorted({g for m in world.MOVIES + world.SERIES for g in m[3]})}, {"name": "skip"}]
    return {"id": "com.linvo.cinemeta", "version": "3.0.13", "name": "Cinemeta", "description": "Fake Cinemeta for the Kino sandbox",
            "resources": ["catalog", "meta", "addon_catalog"], "types": ["movie", "series"], "idPrefixes": ["tt"],
            "catalogs": [{"type": t, "id": "top", "name": "Popular", "extra": extra, "extraSupported": ["search", "genre", "skip"]} for t in ("movie", "series")]
            + [{"type": t, "id": "imdbRating", "name": "Featured", "extra": [{"name": "genre", "options": extra[1]["options"]}, {"name": "skip"}],
                "extraSupported": ["genre", "skip"]} for t in ("movie", "series")],
            "behaviorHints": {"configurable": False}}


def catalog_metas(kind, cid, ex):
    items = [world.movie_meta(m, full=False) for m in world.MOVIES] if kind == "movie" else [world.series_meta(s, full=False) for s in world.SERIES] if kind == "series" else []
    if cid == "imdbRating":
        items.sort(key=lambda m: -float(m["imdbRating"]))
    q = (ex.get("search") or "").strip().lower()
    if q:
        # The seasonal titles are only found by search (see world.SEASONAL_MOVIES)
        items += [world.movie_meta(m, full=False) for m in world.SEASONAL_MOVIES] if kind == "movie" else [world.series_meta(s, full=False) for s in world.SEASONAL_SERIES] if kind == "series" else []
        words = [w for w in re.split(r"\W+", q) if w]
        items = [m for m in items if all(w in m["name"].lower() for w in words)]
    if ex.get("genre"):
        items = [m for m in items if ex["genre"] in m["genres"]]
    skip = int(ex.get("skip") or 0)
    return items[skip:skip + 100]


def cinemeta_app():
    app = FastAPI()
    control_routes(app, "cinemeta")

    for prefix in ("", "/cinemeta"):
        @app.get(prefix + "/manifest.json")
        async def manifest():
            W.note("cinemeta", "manifest")
            return cinemeta_manifest()

        @app.get(prefix + "/catalog/{kind}/{cid}.json")
        @app.get(prefix + "/catalog/{kind}/{cid}/{extra}.json")
        async def catalog(kind: str, cid: str, extra: str = ""):
            ex = parse_extra(extra)
            W.note("cinemeta", "catalog", kind=kind, id=cid, extra=ex)
            b = await behave("cinemeta", f"{kind}/{cid}")
            if isinstance(b, Response):
                return b
            return {"metas": [] if b == "empty" else catalog_metas(kind, cid, ex)}

        @app.get(prefix + "/meta/{kind}/{mid}.json")
        async def meta(kind: str, mid: str):
            W.note("cinemeta", "meta", kind=kind, id=mid)
            b = await behave("cinemeta", mid)
            if isinstance(b, Response):
                return b
            if kind == "movie" and mid in world.MOVIE_BY_ID and b != "empty":
                return {"meta": world.movie_meta(world.MOVIE_BY_ID[mid])}
            if kind == "series" and mid in world.SERIES_BY_ID and b != "empty":
                return {"meta": world.series_meta(world.SERIES_BY_ID[mid], source="cinemeta")}
            return {"meta": None}

    # The fake metahub. Kino's image proxy asks <base>/<host>/<path> when KINO_SANDBOX_IMG=<base> is set
    @app.get("/_img/{host}/{path:path}")
    async def img(host: str, path: str):
        parts = path.split("/")
        kind = key = text = None
        if host == "images.metahub.space" and len(parts) >= 3 and parts[0] in ("poster", "background", "logo"):
            kind, mid = parts[0], parts[2]
            if world.has_image(kind, mid):
                key, text = mid, world.find(mid)[1]
        elif host == "episodes.metahub.space" and len(parts) >= 3:
            mid = parts[0]
            if world.find(mid):
                kind, key, text = "thumb", path, f"{world.find(mid)[1]} S{parts[1]}E{parts[2]}"
        c, mid = W.cfg["img"], (parts[2] if host == "images.metahub.space" and len(parts) >= 3 else parts[0])
        if kind and (not c.get("kinds") or kind in c["kinds"]):
            if mid in (c.get("slow") or []) and c.get("seconds"):
                await asyncio.sleep(float(c["seconds"]))
            if mid in (c.get("error") or []):
                W.note("img", "image", host=host, path=path, found=False, forced="error")
                return Response(b"Busy", status_code=503, media_type="text/plain")
            if mid in (c.get("missing") or []):
                key = None
        W.note("img", "image", host=host, path=path, found=bool(key))
        if not key:
            return Response(b"Not found", status_code=404, media_type="text/plain")
        return Response(images.draw(kind, key, text), media_type="image/png", headers={"Cache-Control": "max-age=3600"})

    return app


# ---------------------------------------------------------------- addons

def torrentio_manifest():
    return {"id": "com.stremio.torrentio.addon", "version": "0.0.15", "name": "Torrentio", "description": "Fake Torrentio (TorBox) for the Kino sandbox",
            "resources": [{"name": "stream", "types": ["movie", "series"], "idPrefixes": ["tt"]}, {"name": "subtitles", "types": ["movie", "series"], "idPrefixes": ["tt"]}],
            "types": ["movie", "series"], "catalogs": [], "behaviorHints": {"configurable": True}}


def tmdb_manifest():
    return {"id": "org.tmdb.fake", "version": "1.0.0", "name": "TMDB Meta", "description": "Fake TMDB meta addon for the Kino sandbox",
            "resources": [{"name": "meta", "types": ["series", "movie"], "idPrefixes": ["tt"]}], "types": ["movie", "series"], "catalogs": []}


def addon_app():
    app = FastAPI()
    control_routes(app, "addon")

    @app.get("/torrentio/manifest.json")
    async def t_manifest():
        return torrentio_manifest()

    @app.get("/torrentio/stream/{kind}/{vid}.json")
    async def streams(kind: str, vid: str, request: Request):
        vid = unquote(vid)
        W.note("torrentio", "streams", kind=kind, id=vid)
        b = await behave("torrentio", vid, vid.split(":")[0])
        if isinstance(b, Response):
            return b
        if b == "empty":
            return {"streams": []}
        base = f"http://127.0.0.1:{PORTS['addon']}/torrentio"
        return {"streams": world.streams_for(kind, vid, base, W.cfg["torrentio"].get("langs") or [],
                                             lambda h, v: ALL_HASHES.setdefault(h, {"vid": v, "q": "1080p", "cached": True}))}

    @app.get("/torrentio/subtitles/{kind}/{rest:path}")
    async def subtitles(kind: str, rest: str):
        W.note("torrentio", "subtitles", kind=kind, id=unquote(rest).split("/")[0])
        return {"subtitles": world.subtitles_for(f"http://127.0.0.1:{PORTS['addon']}/torrentio")}

    @app.get("/torrentio/subs/{name}.srt")
    async def sub_file(name: str):
        return Response("1\n00:00:01,000 --> 00:00:04,000\nFake subtitle " + name + "\n\n", media_type="application/x-subrip")

    @app.get("/tmdb/manifest.json")
    async def m_manifest():
        return tmdb_manifest()

    @app.get("/tmdb/meta/{kind}/{mid}.json")
    async def m_meta(kind: str, mid: str):
        W.note("tmdb", "meta", kind=kind, id=mid)
        b = await behave("tmdb", mid)
        if isinstance(b, Response):
            return b
        if b == "empty":
            return {"meta": None}
        if kind == "series" and mid in world.SERIES_BY_ID:
            return {"meta": world.series_meta(world.SERIES_BY_ID[mid], source="addon")}
        if kind == "movie" and mid in world.MOVIE_BY_ID:
            return {"meta": world.movie_meta(world.MOVIE_BY_ID[mid])}
        return {"meta": None}

    # Like Torrentio's /resolve/torbox/<key>/<hash>/<file>: asks TorBox for the file and redirects to its download link, or to a
    # placeholder video when TorBox doesn't have it ready
    @app.get("/torrentio/resolve/torbox/{h}/{idx}/{fname}")
    async def resolve(h: str, idx: str, fname: str, request: Request):
        info = ALL_HASHES.get(h, {})
        W.note("torrentio", "resolve", hash=h, vid=info.get("vid"), q=info.get("q"), range=request.headers.get("range"))
        tid = tb_create(h)
        status, val = await tb_requestdl(tid, via="resolve")
        if status == "ok":
            return RedirectResponse(val, status_code=302)
        if status == "429":
            return JSONResponse({"success": False, "error": "TOO_MANY_REQUESTS"}, status_code=429, headers={"Retry-After": str(val)})
        if status == "not_ready":
            return RedirectResponse(f"http://127.0.0.1:{PORTS['addon']}/videos/downloading_v2.mp4", status_code=302)
        return JSONResponse({"success": False, "error": "UNKNOWN_ERROR", "detail": "fake TorBox failure"}, status_code=502)

    @app.get("/videos/{name}")
    async def placeholder(name: str, request: Request):
        return serve_file(VIDEOS / "downloading_v2.mp4", request)

    return app


# ---------------------------------------------------------------- torbox

ALL_HASHES = world.all_hashes()


def tb_cached(h):
    c = W.cfg["torbox"]
    info = ALL_HASHES.get(h)
    if not info:
        return False
    if c["mode"] == "never_ready" and W.applies("torbox", h, info["vid"], info["vid"].split(":")[0]):
        return False
    return info["cached"]


def tb_create(h):
    t = W.torrents.get(h)
    if not t:
        W.next_id += 1
        info = ALL_HASHES.get(h, {"vid": "?", "q": "?"})
        ready = tb_cached(h)
        t = W.torrents[h] = {"id": W.next_id, "hash": h, "name": f"{info['vid']} {info['q']}", "download_state": "cached" if ready else "stalled (no seeds)",
                             "progress": 1 if ready else 0, "seeds": 0 if not ready else 12, "peers": 0, "download_speed": 0,
                             "download_finished": ready, "download_present": ready, "created": time.time(),
                             "files": [{"id": 0, "name": f"{info['vid']}.mp4", "short_name": f"{info['vid']}.mp4", "size": 1416117}]}
        W.note("torbox", "createtorrent", hash=h, torrent_id=t["id"], cached=ready)
    return t["id"]


async def tb_requestdl(tid, via="api"):
    """(ok, url) | (429, retry after) | (not_ready, None) | (error, None), with the behaviour switched on"""
    t = next((x for x in W.torrents.values() if x["id"] == int(tid)), None)
    if not t:
        W.note("torbox", "requestdl", torrent_id=tid, result="unknown torrent", via=via)
        return "error", None
    info = ALL_HASHES.get(t["hash"], {"vid": "?"})
    c = W.cfg["torbox"]
    on = W.applies("torbox", t["hash"], info["vid"], str(info["vid"]).split(":")[0])
    mode = c["mode"] if on else "instant"
    start = time.time()
    if mode == "slow":
        await asyncio.sleep(float(c.get("seconds") or 5))
    if mode == "rate_limited" and (not c.get("fails") or W.failed < int(c["fails"])):
        # fails=0: every request is limited, fails=N: the first N are, then it works
        W.failed += 1
        W.note("torbox", "requestdl", torrent_id=tid, hash=t["hash"], result="429", via=via)
        return "429", int(c.get("seconds") or 30)
    if mode == "fail_once" and W.failed < int(c.get("fails") or 1):
        W.failed += 1
        W.note("torbox", "requestdl", torrent_id=tid, hash=t["hash"], result="error (fail_once)", via=via)
        return "error", None
    if mode == "never_ready" or not t["download_finished"]:
        W.note("torbox", "requestdl", torrent_id=tid, hash=t["hash"], result="not ready", via=via)
        return "not_ready", None
    name = world.video_for(str(info["vid"]))
    url = f"http://127.0.0.1:{PORTS['torbox']}/dl/{t['hash'][:12]}/{name}"
    W.note("torbox", "requestdl", torrent_id=tid, hash=t["hash"], result="ok", file=name, waited=round(time.time() - start, 2), via=via)
    return "ok", url


def serve_file(path, request):
    """A file with Range support (the player asks for pieces)"""
    size = path.stat().st_size
    rng = request.headers.get("range")
    start, end = 0, size - 1
    status = 200
    if rng:
        m = re.match(r"bytes=(\d*)-(\d*)", rng)
        if m:
            if m.group(1):
                start = int(m.group(1))
                end = int(m.group(2)) if m.group(2) else size - 1
            elif m.group(2):
                start = max(0, size - int(m.group(2)))
            end = min(end, size - 1)
            if start > end:
                return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
            status = 206

    def chunks():
        with open(path, "rb") as f:
            f.seek(start)
            left = end - start + 1
            while left > 0:
                b = f.read(min(65536, left))
                if not b:
                    break
                left -= len(b)
                yield b

    headers = {"Accept-Ranges": "bytes", "Content-Length": str(end - start + 1)}
    if status == 206:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return StreamingResponse(chunks(), status_code=status, media_type="video/mp4", headers=headers)


def torbox_app():
    app = FastAPI()
    control_routes(app, "torbox")
    api = "/v1/api"

    @app.get(api + "/torrents/checkcached")
    async def checkcached(hash: str = "", format: str = "object"):
        hs = [h.strip().lower() for h in hash.split(",") if h.strip()]
        data = {h: {"name": ALL_HASHES[h]["vid"], "size": 1416117, "hash": h} for h in hs if tb_cached(h)}
        W.note("torbox", "checkcached", asked=len(hs), cached=len(data))
        return {"success": True, "detail": "ok", "data": data if format == "object" else list(data.values())}

    @app.post(api + "/torrents/createtorrent")
    async def createtorrent(request: Request):
        form = await request.form()
        magnet = str(form.get("magnet") or "")
        m = re.search(r"btih:([0-9a-fA-F]{40})", magnet)
        if not m:
            return JSONResponse({"success": False, "error": "BAD_MAGNET"}, status_code=400)
        tid = tb_create(m.group(1).lower())
        return {"success": True, "detail": "ok", "data": {"torrent_id": tid, "hash": m.group(1).lower()}}

    @app.get(api + "/torrents/requestdl")
    async def requestdl(torrent_id: int = 0, file_id: int = 0, token: str = "", redirect: str = ""):
        status, val = await tb_requestdl(torrent_id)
        if status == "ok":
            if redirect in ("true", "1"):
                return RedirectResponse(val, status_code=302)
            return {"success": True, "detail": "ok", "data": val}
        if status == "429":
            return JSONResponse({"success": False, "error": "TOO_MANY_REQUESTS"}, status_code=429, headers={"Retry-After": str(val)})
        if status == "not_ready":
            return JSONResponse({"success": False, "error": "DOWNLOAD_NOT_READY", "data": None}, status_code=200)
        return JSONResponse({"success": False, "error": "UNKNOWN_ERROR", "data": None}, status_code=500)

    @app.get(api + "/{kind}/mylist")
    async def mylist(kind: str):
        W.note("torbox", "mylist", kind=kind)
        return {"success": True, "detail": "ok", "data": list(W.torrents.values()) if kind == "torrents" else []}

    @app.get("/dl/{tok}/{name}")
    async def dl(tok: str, name: str, request: Request):
        c = W.cfg["dl"]
        p = VIDEOS / Path(c.get("video") or name).name
        W.note("torbox", "download", file=p.name, range=request.headers.get("range"), conns=DL["active"] + 1)
        if not p.exists():
            return Response(b"gone", status_code=404)
        if c.get("max_conns") and DL["active"] >= int(c["max_conns"]):
            W.note("torbox", "download_refused", conns=DL["active"] + 1)
            return JSONResponse({"error": "too many connections"}, status_code=429, headers={"Retry-After": "2"})
        r = serve_file(p, request)
        kbps, cut = float(c.get("kbps") or 0), int(c.get("close_after_kb") or 0) * 1024
        if not isinstance(r, StreamingResponse) or not (kbps or cut or c.get("max_conns")):
            return r
        inner = r.body_iterator

        async def paced():
            DL["active"] += 1
            sent, t0 = 0, time.time()
            try:
                async for b in inner:
                    if cut and sent + len(b) > cut:
                        b = b[:max(0, cut - sent)]
                    sent += len(b)
                    if b:
                        yield b
                    if cut and sent >= cut:
                        W.note("torbox", "download_cut", sent=sent)
                        return
                    if kbps:
                        ahead = sent * 8 / 1000 / kbps - (time.time() - t0)
                        if ahead > 0:
                            await asyncio.sleep(ahead)
            finally:
                DL["active"] -= 1
        r.body_iterator = paced()
        return r

    return app


DL = {"active": 0}


async def main(args):
    global VIDEOS
    VIDEOS = Path(args.videos)
    PORTS.update(cinemeta=args.cinemeta, addon=args.addon, torbox=args.torbox)
    servers = []
    for app, port in ((cinemeta_app(), args.cinemeta), (addon_app(), args.addon), (torbox_app(), args.torbox)):
        cfg = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", access_log=False, lifespan="off")
        servers.append(uvicorn.Server(cfg))
    await asyncio.gather(*(s.serve() for s in servers))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--cinemeta", type=int, default=7101)
    ap.add_argument("--addon", type=int, default=7102)
    ap.add_argument("--torbox", type=int, default=7100)
    ap.add_argument("--videos", default=os.environ.get("KINO_SANDBOX_VIDEOS", "videos"))
    asyncio.run(main(ap.parse_args()))
