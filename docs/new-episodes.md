# New episodes: the Home card and the alerts

One rule set decides both the **New Episodes in My List** card on Home and the **Alerts** (the bell dot and the Alerts page).
It lives in one function on the server, `episode_news()` in `app/app.py`. The episode list it works on comes from `show_episodes()`.
Everything is per profile and worked out on the server, so every device shows the same thing.

Kino has no push notifications and no notifications setting today. "Notification" here means an alert.

## The episode list

For a show in the Library, one entry per episode, from the show's cached details (the merged list from every source, see `merged_series_meta`) and the Library's files together:

| Field | From |
|---|---|
| aired | the episode's `released` time from the details, as a full time (UTC), compared with now. A date with no time counts from the start of that day UTC |
| watched | the Library file or the episode played from an addon is marked watched, or got to 93% (the same mark as Continue Watching) |
| played | there is a progress row for it at all (it was started at some point) |
| file | the Library has a file for it. Only an episode with a file can be "new" (the card and the alert play that file) |

## The rules

| # | Case | What happens |
|---|---|---|
| 1 | Caught up | A card or alert only when every earlier aired episode (season 1 and up) is watched. Earlier means before the first new episode in season and episode order |
| 2 | Never started | No watched episode at all: no card, no alert. The show stays in My List |
| 3 | Specials, no air date, not out yet | Season 0, an episode with no air date and one that airs later never count, not as new and not as an earlier one left to watch |
| 4 | One skipped episode | Default is strict: a never played earlier episode blocks. Mark it as watched on the show's page to let the card come. `NEW_EPISODE_SKIPS_OK` (default 0) lets that many never played earlier episodes through, but only when the episode right before the new one is watched |
| 5 | Several at once | One card per show and one alert per show. The card plays the first unwatched new episode and says how many there are |
| 6 | New season | When the first new episode is the first episode of its season and there is an earlier season (all watched, rule 1): "New season", the alert says "Season 4 of X is out" |
| 7 | Left a long time ago | A show not in My List whose last activity is older than `NEW_EPISODE_ABANDON_DAYS` (365) gets no alert. The Home card is only for shows in My List anyway |
| 8 | Rewatching | Playing an old episode again clears its watched mark (the player saves the new place). An earlier episode that was played before (has a progress row) does not block when the episode right before the new one is watched. So a rewatch never hides the card and never brings new alerts |
| 9 | Per profile | All of it per profile (a joint profile counts both people, like the rest of Kino). Kids profiles only see allowed shows. Taking a show out of My List takes its card away and dismisses its alerts |
| 10 | Alert hygiene | One stored alert per profile, show and episode (a unique key, so a restart never repeats one). Only episodes that aired in the last `NEW_EPISODE_ALERT_DAYS` (7): no flood of old episodes the first time. A watched or dismissed episode never alerts, and an alert goes once its episode is watched. The unread count is shows, not episodes |
| 11 | Up to date | The card is worked out on every Home load and by the in place row update (`/api/home/mine`). Alerts are made at every library scan and again when the alerts are asked for, so finishing the last earlier episode brings them without waiting for a scan |

Other rules kept from before:

- The card is new until it is seen: opening the show's page marks it seen (`mylist.checked`), a file that came after that is new again.
- The card only shows for `NEW_EPISODE_CARD_DAYS` (30) after the episode aired.
- The same episode is not shown twice at the top of Home. Started part way: the Continue Watching card (it resumes) stays and the New Episodes card goes. Not started: the New Episodes card stays and the Continue Watching "Next episode" card for that same episode goes.

## Settings (environment)

| Setting | Default | What |
|---|---|---|
| `NEW_EPISODE_CARD_DAYS` | 30 | how long after it aired an episode can make the Home card |
| `NEW_EPISODE_ALERT_DAYS` | 7 | how long after it aired an episode can make an alert |
| `NEW_EPISODE_SKIPS_OK` | 0 | never played earlier episodes that are let through (rule 4) |
| `NEW_EPISODE_ABANDON_DAYS` | 365 | no alerts for a show not in My List after this long without activity |

## Tests

`tests/test_new_episodes.py`: a table of cases for `episode_news()` and API tests for `/api/home`, `/api/home/mine` and `/api/alerts`.
`tools/sandbox/scenarios/test_h_home_own_rows.py`: the rows in the browser, the in place remove, and the three shows case.
