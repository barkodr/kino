# Interests and the Home mix

How Kino works out what a profile likes, how that shapes Home, and how to check it on the server.
Code: `app/taste.py` (the pure rules and every number) and the interests section of `app/app.py` (the data and the endpoints).

## Why Settings said "No interests yet"

Reece watched for weeks, almost all of it streamed from the addons (TorBox), and Settings > Interests stayed empty.

The cause, on main before this change (`pick_up_interests` in `app/app.py`):

1. It only looked at **Library titles**. It went through `all_summaries()`, which is built from `LIB["titles"]` (files on the Storage Box).
   A streamed film or episode is a `watch` row whose `file_id` is a stream id (`s...`) pointing at the `streams` table. Those were never
   looked at, so a profile that streams gets nothing.
2. It only looked at the **last 14 days** and needed a genre in 3 titles and 40 percent of them, or a person in 2 titles.
3. There was **no Claude step** for interests at all. Claude is only used for search by idea and the Wrapped personality card.
   Wrapped never wrote interests.

Shown in the sandbox: `tools/sandbox/scenarios/test_h_interests.py` seeds 52 streamed films and episodes over 60 days. On main the
interests stay `[]` apart from the one added by hand. With this change they are picked up. Same in `tests/test_interests.py`
(`test_stream_only_history_gives_interests`).

Not the cause (checked): no worker crashed (there was no worker, it ran on each Home and Settings request), no env flag turns it off,
profile ids match, the empty text was only shown when the list was empty.

## Where interests live

In the profile's `prefs` JSON (`profiles.prefs`):

| Key | What |
|---|---|
| `interests` | list of `{name, kind, auto, at, weight, pinned?}`. `kind` is `genre`, `person` or `word` (a topic). `auto` true means Kino picked it up |
| `dismissed` | names someone removed. Kino and Claude never pick these up again |
| `interests_state` | when they were last worked out (`at`), how many titles were watched (`seen`), how many had details (`titles`), waiting for details (`waiting`), without details (`unknown`), genre weights for Home (`genres`), and the Claude step (`ai`, `ai_day`, `ai_calls`, `ai_sig`, `ai_items`, `source`) |
| `home_mix` | `normal`, `fewer` or `off` (Personalised Rows in Settings) |
| `reset_at` | Start Over: watching before this no longer counts |

## How they are worked out

`interest_signals` and `interests_compute` in `app/app.py`, weights in `app/taste.py`.

1. Every `watch` row of the profile (and for a joint profile its members) from the last 180 days, Library files and streams.
2. Each one is traced to its title: a Library file to its title's details, a stream to its show or film id (`show_of(video_id)`) and the
   details Kino keeps under `ext:<kind>:<id>` in the `meta` table. A title in both counts once.
3. Titles without kept details are queued (`INTEREST_WANT`) and looked up in the background, 20 per run with `meta_lookup` (Cinemeta,
   then the meta addons). Never on a page request, so no request storms.
4. Each title gets a weight (`taste.title_weight`):
   - how much was watched: a film or episode under 15 percent does not count, a show's episodes add up but `1 + log2(amount)` capped at 3, so a
     40 episode binge is one strong vote, not 40
   - recency: halves every 35 days
   - another day watching the same thing again: +0.5 each
   - thumbs: love +2, like +1, thumbs down -2 (counts against its genres)
   - in My List: +0.5
5. Genres and people are added up (`taste.rank_interests`). A genre needs 2 different titles, a person 2 titles (and counts 0.6 of a genre).
   A genre with over 45 percent of everything is cooled down by 0.7 so one binge does not drown the rest.
6. At least 3 titles with details are needed. Then up to 5 genres and 3 people, 8 at most, strongest first, weights 0 to 1.
7. Interests someone added (or kept with Keep) are never removed and weigh at least 0.5. Removed ones are remembered in `dismissed`.
   Picked up ones are replaced by the new set each run. When a run finds nothing new, the old ones stay.

### When it runs

| When | What |
|---|---|
| Once a day per profile with history | `interests_worker` (started with the other workers), checks every hour |
| Settings > Interests opens and the result is older than a day | worked out right away from the database, lookups and Claude carry on in the background |
| Home opens and the result is older than a day | in the background only, Home never waits |
| Nothing picked up yet but there is history, or details were missing | tried again after 10 minutes instead of a day |
| Refresh Now | straight away, with up to 12 seconds of lookups, at most once a minute per profile |

## The optional Claude step

Only with `ANTHROPIC_API_KEY` set (the same key, model `IDEAS_AI_MODEL` and monthly spend limit `IDEAS_AI_MONTHLY_USD` as search by idea).
Never for kids profiles. At most `INTERESTS_AI_DAILY` calls per profile per day (default 2), and never twice for the same watching.

What is sent: the top genres, the people that came up, and the 15 strongest titles with year and genres, plus the removed names. No profile
name, no times, nothing else. What comes back is checked: a genre or person has to be one that was sent, a topic has to be one or two plain
words. Fewer than 3 usable ones counts as a bad answer.

When it is off, over a limit, times out, fails, refuses or sends nonsense, Kino's own picks are used and Settings says so in one line.
Failures are logged with the error type only (never the text, it could hold the key).

## Settings > Interests

- the interests as chips, strongest first, with a small strength bar. The x removes one. Keep makes a picked up one your own
- a status line: "Updated 2 hr ago from 143 things you watched", "Waiting for details of 12 titles", "Not enough watched yet (2 of 3)"
- a line about Claude when it is off or failed, for example "AI suggestions are off. To have Claude help, set ANTHROPIC_API_KEY on the server."
- the old "No interests yet" text only when there is no history at all
- Refresh Now, Personalised Rows (Normal, Fewer, Off), Start Over

## The Home mix

Netflix and other services do not publish exact ratios. What is well known is the pattern: a page made of different kinds of rows,
variety inside each row, and some room for trying something new. The numbers below are Kino's own defaults, chosen so interests show
but never take over. They are all constants in `app/taste.py` and can be changed there.

Three kinds of rows:

- **Own rows**: New Episodes in My List, Continue Watching (on top) and My List (at the bottom). They do not count.
- **Personal rows**: Top Picks, Because You Like X, Because You Watched X, You Might Also Like, New in X.
- **General rows**: the season row, Loved by the Family, Recently Added, Critically Acclaimed, British rows, the addon
  catalog rows, genre rows that are not one of the person's top interests, Not Watched Yet.
  Movies and TV Shows have no row on Home, they have their own pages.

| Setting | Default | What it does |
|---|---|---|
| `MIX["normal"]` | 0.25 | share of the non-own rows that are personal |
| `MIX["fewer"]` | 0.125 | Personalised Rows: Fewer |
| `MIX["off"]` | 0 | Personalised Rows: Off, no personal rows |
| the season row first | always | the season row (when on) comes before the personal rows |
| one row per interest | always | a genre or person never gets two rows (Because You Like Crime and New in Crime) |
| `EXPLORE_SHARE` | 0.15 | of the personal rows, kept for exploring ones (with 2 or more personal rows) |
| `EXPLORE_MAX_SHARE` | 0.1 | a neighbour genre counts as new when under this share of the watching |
| `ROW_MIN_ITEMS` | 8 | a personal row with fewer titles is left out, never padded |
| `FULL_HISTORY_TITLES` | 12 | under this many titles the personal share grows step by step (cold start). Under 3 titles there are none, unless the person added interests (then half) |
| `MMR_LAMBDA` | 0.75 | inside a personal row: best match against variety |
| `ROW_GENRE_CAP` | 0.3 | at most this share of a row's first screen from one genre (besides the row's own topic) |
| `ROW_FRANCHISE_CAP` | 2 | at most this many from one film series in a row |
| `HALF_LIFE_DAYS` | 35 | recency |
| `BINGE_CAP` | 3 | most one title can count |
| `COOL_SHARE`, `COOL_FACTOR` | 0.45, 0.7 | cooling a genre that takes over |
| `MANUAL_WEIGHT` | 0.5 | least weight of an interest someone added or kept |

Personal rows sit together in one block, right after the season row (or after the own rows when there is no season): Top Picks, Because You
Watched, Because You Like and so on, then the general rows. How many there are comes from the share above.
A title shows once on Home: a personal row leaves out what an earlier row already shows in its first 24, and anything watched, in My List,
in Continue Watching or with a thumbs down. General rows are not changed (the catalogs can overlap, like Popular and Top Rated).

Exploring rows: "You Might Also Like" uses neighbours of the top genres (a small hand written map, `ADJACENT` in `taste.py`, such as
Thriller to Mystery and Crime, Sci-Fi to Fantasy, Comedy to Romance) that the person has watched little of. "New in X" is this year's and
last year's titles in a top interest. Each personal row has a short reason next to its title.

There is no "Not interested" button on Home rows yet. A thumbs down on a title counts against its genres, and removing an interest in
Settings stops it for good.

Home's API answer has a `mix` field (`mode`, `share`, `slots`, `personal`, `explore`, `general`) to see what the mix did.

## Home row order

One list, `HOME_ORDER` in `app/app.py`. Rows with nothing in them are left out (an empty My List is not shown). The personal rows are one block after the season
row (see the mix above).

| # | Row |
|---|---|
| 1 | New Episodes in My List |
| 2 | Continue Watching |
| 3 | the season row (when on) |
| 4 | the personal rows: Top Picks, Because You Watched, Because You Like, You Might Also Like, New in |
| 5 | Loved by the Family |
| 6 | Recently Added |
| 7 | Critically Acclaimed |
| 8 | British TV, British Films |
| 9 | the addons' video rows (youtube). The film and show rows (Popular, Featured) are off, `HOME_ADDON_ROWS=on` in `kino.env` brings them back |
| 10 | genre rows |
| 11 | Not Watched Yet |
| last | My List |

## What to do on the server

Nothing is needed for interests to work. They come from watching, Claude is optional.

To have Claude help: `ANTHROPIC_API_KEY` in `/etc/kino/kino.env` (it is already there if search by idea uses Claude). Optional:
`INTERESTS_AI_DAILY` (calls per profile per day, default 2). Then `sudo kino-update` or a restart.

## How to check it with real data

1. Open Settings > Interests on the profile. The line under the hint says when they were worked out and from how many things.
2. Press Refresh Now. It looks up details that were missing and works them out again.
3. As admin, `GET /api/admin/interests` (read only) lists each profile: titles watched, with details, waiting for details, without details,
   what was picked up, the Claude state and the Personalised Rows setting.
4. The server log has one line per run: `kino interests, profile 3: 143 watched, 140 with details, 3 waiting for details, 0 without, 8 picked up`.
