"""How Kino turns watching into interests, and how rows made from those interests share Home with everything else.
Pure functions with no database or network, so they can be tested on their own. app.py gathers the data and calls these.
Every number that shapes this is a constant here, docs/interests.md explains each one. Change them here and nowhere else."""
import math
import re

# ---- interests from watching
HALF_LIFE_DAYS = 35        # something watched 35 days ago counts half as much as something watched today
WINDOW_DAYS = 180          # older watching is not looked at
MIN_TITLES = 3             # titles with details that have to be watched before Kino picks interests
MIN_COMPLETION = 0.15      # less of a film or an episode than this was opened and closed, not watched
BINGE_CAP = 3.0            # most one title can count for, however many episodes (40 episodes is not 40 votes)
LOVE, LIKE, DISLIKE, MYLIST = 2.0, 1.0, -2.0, 0.5
REWATCH = 0.5              # each extra day a film or episode was watched again
GENRE_MIN_TITLES = 2       # a genre needs this many different titles to become an interest
PERSON_MIN_TITLES = 2      # an actor or director too
PERSON_FACTOR = 0.6        # a person counts a bit less than a genre per title (a show's cast is in every one of its episodes)
MAX_GENRES, MAX_PEOPLE, MAX_AUTO = 5, 3, 8
COOL_SHARE = 0.45          # a genre with more than this share of all the watching is cooled down
COOL_FACTOR = 0.7          # by this much, so one binge does not drown everything else
MANUAL_WEIGHT = 0.5        # an interest someone added or kept never weighs less than this (the strongest is 1.0)


def completion(pos, dur, watched):
    """How much of one film or episode was watched, 0 to 1"""
    if watched:
        return 1.0
    pos = pos or 0
    if dur and dur > 0:
        return max(0.0, min(1.0, pos / dur))
    return 0.5 if pos >= 600 else 0.0  # no length known: ten minutes in counts as half


def decay(ts, now):
    return 0.5 ** (max(0.0, now - (ts or 0)) / 86400 / HALF_LIFE_DAYS)


def title_weight(plays, now, rating=0, rated_at=0, listed_at=None, rewatches=0):
    """How much one title says about someone. plays: (completion, when) for each film or episode of it. A show binged for 40 episodes
    gets at most BINGE_CAP. Newer counts more (decay). A thumbs down makes it count against its genres"""
    plays = [(c, t) for c, t in plays if c >= MIN_COMPLETION and now - (t or 0) <= WINDOW_DAYS * 86400]
    w = 0.0
    if plays:
        amount = sum(c for c, _ in plays) + REWATCH * max(0, rewatches)
        signal = amount if amount <= 1 else min(BINGE_CAP, 1 + math.log2(amount))
        w += signal * decay(max(t for _, t in plays), now)
    if rating:
        w += {2: LOVE, 1: LIKE, -1: DISLIKE}.get(rating, 0.0) * decay(rated_at or now, now)
    if listed_at is not None:
        w += MYLIST * decay(listed_at, now)
    return w


def rank_interests(titles):
    """titles: [{"genres": [...], "people": [...], "w": weight}]. Gives (interests best first, genre weights for Home).
    An interest is {"name", "kind": genre or person, "weight": 0 to 1}"""
    gs, gn, ps, pn = {}, {}, {}, {}
    for t in titles:
        w = t.get("w") or 0.0
        if not w:
            continue
        genres = [g for g in t.get("genres") or [] if g][:4]
        share = 1 / math.sqrt(max(1, len(genres)))
        for g in genres:
            gs[g] = gs.get(g, 0.0) + w * share
            gn[g] = gn.get(g, 0) + (w > 0)
        for p in dict.fromkeys(t.get("people") or []):
            ps[p] = ps.get(p, 0.0) + w * PERSON_FACTOR
            pn[p] = pn.get(p, 0) + (w > 0)
    total = sum(v for v in gs.values() if v > 0)
    if total:
        for g, v in gs.items():
            if v / total > COOL_SHARE:
                gs[g] = v * COOL_FACTOR
    genres = sorted([(g, v) for g, v in gs.items() if v > 0 and gn[g] >= GENRE_MIN_TITLES], key=lambda x: -x[1])[:MAX_GENRES]
    people = sorted([(p, v) for p, v in ps.items() if v > 0 and pn[p] >= PERSON_MIN_TITLES], key=lambda x: -x[1])[:MAX_PEOPLE]
    top = max([v for _, v in genres + people] or [1.0])
    out = [{"name": g, "kind": "genre", "weight": round(v / top, 3)} for g, v in genres] + \
          [{"name": p, "kind": "person", "weight": round(v / top, 3)} for p, v in people]
    out.sort(key=lambda x: -x["weight"])
    return out[:MAX_AUTO], {g: round(v, 4) for g, v in gs.items()}


# ---- exploration: neighbours of what someone likes that they have not watched much
ADJACENT = {
    "action": ["Adventure", "Thriller", "Sci-Fi"], "adventure": ["Action", "Fantasy", "Family"], "animation": ["Family", "Comedy", "Fantasy"],
    "anime": ["Animation", "Fantasy", "Action"], "biography": ["History", "Drama", "Documentary"], "comedy": ["Romance", "Family", "Animation"],
    "crime": ["Mystery", "Thriller", "Drama"], "documentary": ["History", "Biography"], "drama": ["Romance", "History", "Biography", "Crime"],
    "family": ["Animation", "Adventure", "Comedy"], "fantasy": ["Sci-Fi", "Adventure", "Animation"], "history": ["War", "Biography", "Documentary"],
    "horror": ["Thriller", "Mystery"], "music": ["Musical", "Biography", "Documentary"], "musical": ["Music", "Romance", "Comedy"],
    "mystery": ["Crime", "Thriller"], "romance": ["Comedy", "Drama"], "sci-fi": ["Fantasy", "Adventure", "Thriller"], "sport": ["Drama", "Documentary"],
    "thriller": ["Mystery", "Crime", "Horror"], "war": ["History", "Action", "Drama"], "western": ["Action", "Adventure", "History"],
}
EXPLORE_MAX_SHARE = 0.1    # a neighbour genre counts as new to someone when it has less than this share of their watching


def explore_genres(weights, top, catalog_genres):
    """Genres next to the top interests that someone has watched little of, and that the catalogs have"""
    total = sum(v for v in weights.values() if v > 0) or 1.0
    low = {g.lower(): g for g in catalog_genres}
    mine = {g.lower() for g in top}
    seen = {g.lower(): v for g, v in weights.items()}
    out = []
    for g in top:
        for n in ADJACENT.get(g.lower(), []):
            k = n.lower()
            if k in mine or k not in low or seen.get(k, 0) > EXPLORE_MAX_SHARE * total or low[k] in out:
                continue
            out.append(low[k])
    return out


# ---- variety inside a row
MMR_LAMBDA = 0.75          # 1 is only the best match, 0 only the most different from what is already in the row
ROW_GENRE_CAP = 0.3        # at most this share of a row's first screen from one genre (besides the row's own topic)
ROW_FRANCHISE_CAP = 2      # at most this many from one series of films (Toy Story 1, 2, 3...)
ROW_LOOK = 80              # how far down the candidates each pick looks, keeps it quick


def franchise(name):
    n = re.sub(r"[^a-z0-9 ]", " ", str(name or "").lower().split(":")[0])
    n = re.sub(r"\b(part|chapter|episode|vol|volume)\b.*$", " ", n)
    n = re.sub(r"\b([0-9]+|ii|iii|iv|v|vi)\s*$", " ", n.strip())
    return " ".join(n.split())


def _year(s):
    m = re.search(r"\d{4}", str(s.get("year") or s.get("releaseInfo") or ""))
    return int(m.group()) if m else None


def similarity(a, b):
    ga, gb = set(a.get("genres") or []), set(b.get("genres") or [])
    sim = 0.6 * (len(ga & gb) / len(ga | gb) if ga | gb else 0.0)
    if franchise(a.get("name")) and franchise(a.get("name")) == franchise(b.get("name")):
        sim += 0.3
    ya, yb = _year(a), _year(b)
    if ya and yb and ya // 10 == yb // 10:
        sim += 0.1
    return sim


def primary_genre(s, topic=None):
    return next((g for g in s.get("genres") or [] if not topic or g.lower() != topic.lower()), None)


def diversify(items, k, topic=None):
    """The best k first, re-ranked so the row is not ten of the same thing (maximal marginal relevance with caps per genre and per film
    series). The rest follow in their own order so the row can still load more"""
    pool = list(items)
    n = len(pool) or 1
    rel = {id(s): 1 - i / n for i, s in enumerate(pool)}
    cap_g = max(1, round(ROW_GENRE_CAP * k))
    chosen, gcount, fcount = [], {}, {}
    while pool and len(chosen) < k:
        best, best_val = None, None
        for s in pool[:ROW_LOOK]:
            g, f = primary_genre(s, topic), franchise(s.get("name"))
            if (g and gcount.get(g, 0) >= cap_g) or (f and fcount.get(f, 0) >= ROW_FRANCHISE_CAP):
                continue
            sim = max((similarity(s, c) for c in chosen), default=0.0)
            val = MMR_LAMBDA * rel[id(s)] - (1 - MMR_LAMBDA) * sim
            if best_val is None or val > best_val:
                best, best_val = s, val
        if best is None:
            break
        chosen.append(best)
        pool.remove(best)
        g, f = primary_genre(best, topic), franchise(best.get("name"))
        if g:
            gcount[g] = gcount.get(g, 0) + 1
        if f:
            fcount[f] = fcount.get(f, 0) + 1
    return chosen + pool


# ---- how personal rows share Home
# Home has three kinds of rows. Own rows (Continue Watching, New Episodes, My List) are always on top and do not count. Personal rows are
# made from someone's interests (Top Picks, Because You Like, Because You Watched, the exploring ones). General rows are the same for
# everybody (catalogs, popular, top rated, the season, genres that are not their top interests). Personal rows get a share of the rest
MIX = {"normal": 0.25, "fewer": 0.125, "off": 0.0}
FIRST_SCREEN_ROWS = 6      # rows that count as the first screen
MAX_PERSONAL_FIRST = 2     # personal rows allowed in it
EXPLORE_SHARE = 0.15       # of the personal rows, kept for ones that try something new
ROW_MIN_ITEMS = 8          # a personal row with fewer titles than this is left out, never padded
FULL_HISTORY_TITLES = 12   # with fewer titles watched than this the personal share is smaller (cold start)


def personal_share(mode, n_titles, has_manual=False):
    base = MIX.get(mode, MIX["normal"])
    if not base:
        return 0.0
    if n_titles < MIN_TITLES:
        return base / 2 if has_manual else 0.0
    return base * min(1.0, n_titles / FULL_HISTORY_TITLES) if n_titles < FULL_HISTORY_TITLES else base


def plan_home(own, personal, general, mode="normal", n_titles=0, has_manual=False):
    """Puts Home's rows in order. personal is best first, each row may say which interest it is about ("interest") and whether it
    explores ("explore"). Gives (rows, info)"""
    share = personal_share(mode, n_titles, has_manual)
    cand, used = [], set()
    for r in personal:
        key = (r.get("interest") or "").lower()
        if len(r.get("items") or []) < ROW_MIN_ITEMS or (key and key in used):
            continue  # too short to be worth a row, or a second row about the same interest
        if key:
            used.add(key)
        cand.append(r)
    slots = 0
    if share > 0 and cand:
        slots = max(1, round(share * len(general) / (1 - share))) if general else 1
    want_explore = math.ceil(EXPLORE_SHARE * slots) if slots >= 2 else 0
    exp = [r for r in cand if r.get("explore")]
    core = [r for r in cand if not r.get("explore")]
    pick = exp[:want_explore]
    pick += core[:slots - len(pick)]
    pick += [r for r in exp if r not in pick][:slots - len(pick)]
    pick = [r for r in cand if r in pick]  # back in the order they came
    gap = max(2, round((1 - share) / share)) if share > 0 else 0
    out = list(own)
    gi = pi = 0
    since = 0  # general rows since the last personal one
    while gi < len(general) or pi < len(pick):
        can_p = False
        if pi < len(pick):
            # A general row always comes first (the first screen has something new and popular), the first personal row right after it,
            # then one every gap general rows, and never more than MAX_PERSONAL_FIRST in the first screen
            can_p = gi >= len(general) or since >= gap or (pi == 0 and since >= 1)
            if can_p and gi < len(general) and general[gi].get("stick"):
                can_p = False  # this general row stays right under the one above it
            first = sum(1 for r in out[:FIRST_SCREEN_ROWS] if r.get("mix") == "personal")
            if can_p and len(out) < FIRST_SCREEN_ROWS and first >= MAX_PERSONAL_FIRST:
                can_p = gi >= len(general)
        if can_p:
            out.append({**pick[pi], "mix": "personal"})
            pi += 1
            since = 0
        else:
            out.append({**general[gi], "mix": general[gi].get("mix") or "general"})
            gi += 1
            since += 1
    info = {"mode": mode if mode in MIX else "normal", "share": round(share, 3), "slots": slots, "personal": len(pick),
            "explore": sum(1 for r in pick if r.get("explore")), "general": len(general)}
    return out, info


def item_key(s):
    return s.get("imdb") or s.get("id")


def dedupe_personal(rows, exclude, visible):
    """A title shows once on Home: a personal row drops what an earlier row already shows (its first visible titles) and anything in
    exclude (watched, in My List, in Continue Watching, thumbs down). Personal rows that end up too short go"""
    seen = set(exclude)
    out = []
    for r in rows:
        if r.get("mix") == "personal":
            items = [s for s in r["items"] if item_key(s) not in seen]
            if len(items) < ROW_MIN_ITEMS:
                continue
            r = {**r, "items": items}
        for s in (r.get("items") or [])[:visible]:
            seen.add(item_key(s))
        out.append(r)
    return out
