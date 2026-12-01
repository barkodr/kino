"""The pure parts of interests and the Home mix (app/taste.py): weights, decay, binge cap, ranking, variety in a row, and how personal rows
share Home with the general ones"""
import math
import time

import pytest

from conftest import ROOT  # noqa: F401  puts app/ on the path
import taste

NOW = time.time()
DAY = 86400


def row(rid, n=12, interest=None, explore=False, genres=("Drama",)):
    return {"id": rid, "items": [{"imdb": f"{rid}-{i}", "name": f"{rid} {i}", "genres": list(genres)} for i in range(n)],
            "interest": interest, "explore": explore}


def general_rows(n):
    return [row(f"g{i}") for i in range(n)]


def personal_rows():
    return [row("picks", interest="picks"), row("int-crime", interest="crime"), row("because", interest="because"),
            row("explore", interest="explore", explore=True), row("int-drama", interest="drama"), row("new-crime", interest="crime", explore=True),
            row("int-comedy", interest="comedy")]


# ---- weights

def test_decay_halves_after_the_half_life():
    assert taste.decay(NOW, NOW) == pytest.approx(1.0)
    assert taste.decay(NOW - taste.HALF_LIFE_DAYS * DAY, NOW) == pytest.approx(0.5)
    assert 30 <= taste.HALF_LIFE_DAYS <= 45


def test_binge_is_capped():
    one = taste.title_weight([(1.0, NOW)], NOW)
    forty = taste.title_weight([(1.0, NOW)] * 40, NOW)
    assert one == pytest.approx(1.0)
    assert forty == pytest.approx(taste.BINGE_CAP)
    assert forty < 40 * one / 10


def test_opened_and_closed_does_not_count_and_old_watching_is_dropped():
    assert taste.title_weight([(0.05, NOW)], NOW) == 0
    assert taste.title_weight([(1.0, NOW - (taste.WINDOW_DAYS + 1) * DAY)], NOW) == 0


def test_recent_counts_more_than_old():
    assert taste.title_weight([(1.0, NOW - 2 * DAY)], NOW) > taste.title_weight([(1.0, NOW - 90 * DAY)], NOW)


def test_thumbs_and_my_list_and_rewatches():
    base = taste.title_weight([(1.0, NOW)], NOW)
    assert taste.title_weight([(1.0, NOW)], NOW, rating=2, rated_at=NOW) > base
    assert taste.title_weight([(1.0, NOW)], NOW, rating=-1, rated_at=NOW) < 0
    assert taste.title_weight([], NOW, listed_at=NOW) == pytest.approx(taste.MYLIST)
    assert taste.title_weight([(1.0, NOW)], NOW, rewatches=2) > base


def test_completion():
    assert taste.completion(0, 0, 1) == 1.0
    assert taste.completion(30, 60, 0) == 0.5
    assert taste.completion(700, 0, 0) == 0.5  # no length known, ten minutes in
    assert taste.completion(10, 0, 0) == 0.0


def test_rank_interests_needs_two_titles_and_cools_a_binge_down():
    titles = [{"genres": ["Crime"], "people": ["A"], "w": 3.0} for _ in range(5)] + [{"genres": ["Comedy"], "people": [], "w": 1.0},
                                                                                    {"genres": ["Comedy"], "people": [], "w": 1.0},
                                                                                    {"genres": ["Horror"], "people": [], "w": 1.0}]
    out, gw = taste.rank_interests(titles)
    names = [i["name"] for i in out]
    assert "Crime" in names and "Comedy" in names and "A" in names
    assert "Horror" not in names  # one title is not an interest
    assert gw["Crime"] == pytest.approx(15 * taste.COOL_FACTOR)  # over COOL_SHARE of everything, cooled
    assert len(out) <= taste.MAX_AUTO
    assert out[0]["weight"] == 1.0


def test_disliked_titles_count_against():
    titles = [{"genres": ["Horror"], "people": [], "w": -2.0}] * 3 + [{"genres": ["Drama"], "people": [], "w": 1.0}] * 2
    out, gw = taste.rank_interests(titles)
    assert gw["Horror"] < 0 and "Horror" not in [i["name"] for i in out]


# ---- exploration

def test_explore_genres_are_neighbours_not_watched_much():
    w = {"Crime": 10.0, "Thriller": 0.2, "Mystery": 5.0}
    out = taste.explore_genres(w, ["Crime"], ["Crime", "Thriller", "Mystery", "Drama", "Comedy"])
    assert out[0] == "Thriller" and "Mystery" not in out and "Crime" not in out and "Comedy" not in out


# ---- variety inside a row

def test_diversify_caps_one_genre_and_one_film_series():
    items = [{"imdb": f"a{i}", "name": f"Toy Story {i}", "genres": ["Animation"]} for i in range(1, 8)] + \
            [{"imdb": f"b{i}", "name": f"Crime {i} {chr(65 + i)}x", "genres": ["Crime"]} for i in range(10)] + \
            [{"imdb": f"c{i}", "name": f"Other{chr(65 + i)}", "genres": [g]} for i, g in enumerate(["Drama", "Comedy", "Sci-Fi", "Western", "War", "Music"])]
    k = 10
    out = taste.diversify(items, k)
    top = out[:k]
    assert len(out) == len(items)  # nothing lost, the rest follows
    assert sum(1 for s in top if taste.franchise(s["name"]) == "toy story") <= taste.ROW_FRANCHISE_CAP
    cap = max(1, round(taste.ROW_GENRE_CAP * k))
    for g in ("Animation", "Crime"):
        assert sum(1 for s in top if s["genres"][0] == g) <= cap
    assert out[0]["imdb"] == "a1"  # the best match still leads


def test_diversify_ignores_the_rows_own_topic():
    items = [{"imdb": f"x{i}", "name": f"Case {chr(65 + i)}", "genres": ["Crime", g]} for i, g in enumerate(["Drama", "Thriller", "Comedy"] * 4)]
    top = taste.diversify(items, 9, topic="Crime")[:9]
    assert len(top) == 9 and all(sum(1 for s in top if g in s["genres"]) == 3 for g in ("Drama", "Thriller", "Comedy"))


# ---- the Home mix

@pytest.mark.parametrize("n_general", [4, 8, 14, 20])
def test_personal_share_stays_within_the_quota(n_general):
    rows, info = taste.plan_home([], personal_rows(), general_rows(n_general), "normal", n_titles=50)
    p = sum(1 for r in rows if r["mix"] == "personal")
    assert p == info["personal"]
    assert p / len(rows) <= taste.MIX["normal"] + 0.1
    assert p >= 1


def test_first_screen_has_discovery_first_and_at_most_two_personal():
    own = [{"id": "continue", "items": [1], "mix": "own"}]
    rows, _ = taste.plan_home(own, personal_rows(), general_rows(20), "normal", n_titles=50)
    first = rows[:taste.FIRST_SCREEN_ROWS]
    assert sum(1 for r in first if r["mix"] == "personal") <= taste.MAX_PERSONAL_FIRST
    after_own = [r for r in rows if r["mix"] != "own"]
    assert after_own[0]["mix"] == "general"
    assert rows[0]["id"] == "continue"


def test_one_row_per_interest():
    rows, _ = taste.plan_home([], personal_rows(), general_rows(40), "normal", n_titles=50)
    keys = [r["interest"] for r in rows if r["mix"] == "personal" and r.get("interest")]
    assert len(keys) == len(set(keys))
    assert "new-crime" not in [r["id"] for r in rows]  # Crime already has its row


def test_exploration_gets_a_share():
    rows, info = taste.plan_home([], personal_rows() + [row("new-scifi", interest="sci-fi", explore=True)], general_rows(30), "normal", n_titles=50)
    assert info["slots"] >= 3
    assert info["explore"] >= math.ceil(taste.EXPLORE_SHARE * info["slots"])
    assert any(r.get("explore") for r in rows if r["mix"] == "personal")


def test_short_personal_rows_are_left_out():
    short = [row("picks", n=taste.ROW_MIN_ITEMS - 1, interest="picks")]
    rows, info = taste.plan_home([], short, general_rows(10), "normal", n_titles=50)
    assert info["personal"] == 0 and all(r["mix"] == "general" for r in rows)


def test_cold_start_shows_fewer_personal_rows():
    _, none = taste.plan_home([], personal_rows(), general_rows(20), "normal", n_titles=1)
    _, some = taste.plan_home([], personal_rows(), general_rows(20), "normal", n_titles=4)
    _, full = taste.plan_home([], personal_rows(), general_rows(20), "normal", n_titles=40)
    assert none["personal"] == 0
    assert 0 < some["personal"] < full["personal"]
    _, manual = taste.plan_home([], personal_rows(), general_rows(20), "normal", n_titles=0, has_manual=True)
    assert manual["personal"] >= 1  # someone who typed in interests gets a little


def test_fewer_and_off():
    _, normal = taste.plan_home([], personal_rows(), general_rows(30), "normal", n_titles=50)
    _, fewer = taste.plan_home([], personal_rows(), general_rows(30), "fewer", n_titles=50)
    rows, off = taste.plan_home([], personal_rows(), general_rows(30), "off", n_titles=50)
    assert 0 < fewer["personal"] < normal["personal"]
    assert off["personal"] == 0 and all(r["mix"] == "general" for r in rows)


def test_a_sticky_row_stays_under_the_one_above():
    gen = general_rows(8)
    gen[1]["stick"] = gen[2]["stick"] = True
    rows, _ = taste.plan_home([], personal_rows(), gen, "normal", n_titles=50)
    ids = [r["id"] for r in rows]
    assert ids.index("g1") == ids.index("g0") + 1 and ids.index("g2") == ids.index("g1") + 1


def test_dedupe_across_rows_and_exclusions():
    a = {"id": "g0", "mix": "general", "items": [{"imdb": f"t{i}"} for i in range(10)]}
    b = {"id": "picks", "mix": "personal", "items": [{"imdb": f"t{i}"} for i in range(5, 30)]}
    c = {"id": "int-x", "mix": "personal", "items": [{"imdb": f"t{i}"} for i in range(10, 20)]}
    out = taste.dedupe_personal([a, b, c], {"t12", "t13"}, visible=24)
    picks = next(r for r in out if r["id"] == "picks")
    keys = [s["imdb"] for s in picks["items"]]
    assert not set(keys) & {f"t{i}" for i in range(10)} and "t12" not in keys
    assert "int-x" not in [r["id"] for r in out]  # all of it was already shown above, too short now
