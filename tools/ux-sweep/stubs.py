"""Small local stand ins for Cinemeta and TorBox, so the UX sweep never calls a real service.

    python stubs.py            # Cinemeta on 127.0.0.1:$UX_META_PORT (7650), TorBox on $UX_TB_PORT (7651)

The titles are made up. They cover the awkward cases: very long names, a show with two seasons
and long episode names, titles with no poster (the sweep answers 404 for those images) and a
film Cinemeta does not know at all.
"""
import json
import os
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

LOREM = ("A quiet story about people who keep going when everything around them changes. "
         "It moves between the city and the coast over one long winter.")

MOVIES = [
    ("tt9000001", "The Long Night Over the Northern Mountains and the Sea Beyond Them", 2021, ["Drama", "Adventure"]),
    ("tt9000002", "Arrival Point", 2016, ["Science Fiction", "Drama"]),
    ("tt9000003", "Glass Harbour", 2019, ["Thriller"]),          # no poster, no background
    ("tt9000004", "Midnight Express Line", 2008, ["Crime", "Thriller"]),
    ("tt9000005", "Small Wonders", 2012, ["Animation", "Family"]),
    ("tt9000006", "Paper Moon Kingdom", 2020, ["Animation", "Family", "Comedy"]),
    ("tt9000007", "The Quiet Year", 2018, ["Drama"]),
    ("tt9000008", "Red Line", 2015, ["Action"]),
    ("tt9000009", "Up", 2009, ["Animation", "Family"]),         # very short name
]
SERIES = [
    ("tt9100001", "Harbour Lights", 2020, ["Drama", "Mystery"], {1: 6, 2: 4}),
    ("tt9100002", "A Very Long Series Name That Goes On And On The Extended Chronicles", 2017, ["Comedy"], {1: 3}),
]
NO_ART = {"tt9000003"}  # the sweep serves 404 for these images


def ep_name(s, e):
    if e == 2:
        return "The one where everyone finally meets at the harbour and nobody says what they actually came to say"
    return f"Chapter {e}"


def meta(i, name, year, genres, kind, seasons=None):
    m = {"id": i, "type": kind, "name": name, "releaseInfo": str(year) + ("-" if kind == "series" else ""), "year": year,
         "description": LOREM * (3 if i.endswith("1") else 1), "genres": genres, "runtime": "118 min" if kind == "movie" else "52 min",
         "imdbRating": "7.4", "cast": ["Alex Morgan", "Sam Lee", "Jordan Reyes-Whitfield", "Chris Park"], "director": ["Robin Hale"],
         "popularities": {"moviedb": 50}}
    if i in NO_ART:
        m["poster"] = m["background"] = m["logo"] = None
    if seasons:
        m["videos"] = [{"id": f"{i}:{s}:{e}", "season": s, "episode": e, "name": ep_name(s, e), "overview": LOREM,
                        "thumbnail": f"https://episodes.metahub.space/{i}/{s}/{e}/w780.jpg", "released": f"{year + s - 1}-0{min(e, 9)}-01T00:00:00.000Z"}
                       for s, n in seasons.items() for e in range(1, n + 1)]
    return m


ALL = {i: meta(i, n, y, g, "movie") for i, n, y, g in MOVIES}
ALL.update({i: meta(i, n, y, g, "series", s) for i, n, y, g, s in SERIES})


def norm(s):
    return re.sub(r"[^a-z0-9 ]", "", s.lower())


class Cinemeta(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        p = unquote(urlparse(self.path).path)
        m = re.match(r"/catalog/(movie|series)/top(?:/search=(.*))?\.json$", p)
        if m:
            kind, q = m.group(1), norm(m.group(2) or "")
            out = [v for v in ALL.values() if v["type"] == kind and (not q or any(w in norm(v["name"]) for w in q.split()))]
            return self.send({"metas": out})
        m = re.match(r"/meta/(movie|series)/(tt\d+)\.json$", p)
        if m and m.group(2) in ALL and ALL[m.group(2)]["type"] == m.group(1):
            return self.send({"meta": ALL[m.group(2)]})
        return self.send({"meta": None} if "/meta/" in p else {"metas": []}, 404 if "/meta/" in p else 200)


class TorBox(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        b = json.dumps({"success": True, "data": []}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)


if __name__ == "__main__":
    a = ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("UX_META_PORT", "7650"))), Cinemeta)
    b = ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("UX_TB_PORT", "7651"))), TorBox)
    threading.Thread(target=b.serve_forever, daemon=True).start()
    print("stubs up", flush=True)
    a.serve_forever()
