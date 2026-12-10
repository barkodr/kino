# Kino test sandbox

Runs the real Kino app on this Mac against a fake outside world, and drives it like a TV remote, in a browser and in the Google TV emulator.
Nothing here is used on the server. The only change to the app is one test-only setting (`KINO_SANDBOX_IMG`, see the end).

## Quick start

```
~/.venvs/kino/bin/python -m pip install -r tools/sandbox/requirements.txt   # once (needs app/requirements.txt too)
tools/sandbox/run.sh          # sandbox at http://127.0.0.1:8282, Ctrl+C stops it and removes everything
tools/sandbox/run_all.sh      # self-tests + all scenarios in the browser, about 10 minutes
```

`run.sh` prints the address. Open `http://127.0.0.1:8282/?tv=1` in a browser for the TV layout. Admin is `reece` / `adminpassword123` (test data only).
`run.sh --keep` keeps the temp folder (database, logs), `run.sh --online` lets the app reach the internet (Home then changes between runs).

Needs: ffmpeg, Microsoft Edge (Playwright uses `channel="msedge"` because its own Chromium can't play h264), the `~/.venvs/kino` venv.

## What it starts

| Part | Where | What it is |
|---|---|---|
| App | `127.0.0.1:8282` (or a free port) | the real `app/app.py` with a temp `DATA_DIR` and `MEDIA_DIR` |
| Fake Cinemeta | `:<port>/cinemeta` | catalogs (Popular, Featured), search, meta with episodes and trailers |
| Fake metahub | `:<cinemeta port>/_img` | posters, backgrounds, logos, episode stills (Pillow). Some titles have no background, like real gaps |
| Fake Torrentio | `:<port>/torrentio` | TorBox sources: 1080p and 720p cached (`[TB+]`), 2160p not (`[TB download]`) |
| Fake TMDB meta addon | `:<port>/tmdb` | the same meta, except Tracker has 4 seasons (Cinemeta 3) |
| Fake TorBox | `127.0.0.1:7100/v1/api` | checkcached, createtorrent, requestdl, mylist, and `/dl/` serving the test video with Range |

The app cannot reach the internet (its proxy env points at a closed port), and the browser harness blocks every non-local request, so runs are the same every time.

Test video: one 25 minute h264/aac mp4 (testsrc with a big seconds counter, so a screenshot shows playback moved). It has to be that long:
Kino flags 27 to 33 s and 100 to 140 s files, and anything under 35% of the runtime, as fake placeholders.

### Seeded data (`seed.py`, `fakes/world.py`)

Profile **Sam** (id 1, plus a Kid profile), the three addons installed, an interest (Drama), My List, three thumbs, a small Storage Box (Glass Orchard, Little Foxes S2E1-3, Ridge Patrol S2E1-2, Mercy Bay S3E1-4).

Home starts (after the hero) with **New Episodes in My List**: Mercy Bay (S3E3, 2 new), Ridge Patrol (new season, S2E1-2), Little Foxes (new season, S2E1-3).
They are Storage Box shows put in My List "a week ago" (`Sandbox.make_new_episodes`). The rules in `docs/new-episodes.md` need them caught up: their
earlier episodes are watched (seed.py `CAUGHT_UP`, a month ago) and the new ones aired in the last few days (fakes/world.py `NEW_EPS`, worked out
from today, later episodes of that season are not out yet). They also have an alert each.
Banners (backgrounds) and episode stills have NO title in the picture, like most real art. Posters and logos do.

Seasonal titles (`world.SEASONAL_MOVIES`, `SEASONAL_SERIES`) are only found by search and by id, never in a catalog, so Home is the same as
before. They feed the Season filter on Movies and TV Shows: 8 Christmas films and 8 Christmas shows found by its search words, 8 Halloween
films, 2 Valentine's films (too few, not offered), titles that fit but no search word finds (Reindeer Road, Grinch Street, Reindeer Patrol),
and titles that must not count (rated too low, Eastern, Santa Clarita, a ghost in a romance). The one without a banner still shows here:
the sandbox app can't reach metahub to ask, so the banner rule is tested in `tests/test_season_filter.py` instead.
The real hand picked ids are not in the fake Cinemeta, so until a season's list is made its size is guessed from the hand picked list.
`scenarios/test_h_season_filter.py` uses them.

Continue Watching, in order:

| # | Card | Why it is there |
|---|---|---|
| 0 | Night Shift S2E5 · Next episode | S2E4 finished, next episode in the same season |
| 1 | Harbor Lights S3E2 | resume at 10:00 |
| 2 | Paper Harbor | film, resume, has a background |
| 3 | Coastline S2E1 · Next episode | finished the last episode of season 1 |
| 4 | The Long Watch S1E2 | resume deep in (20:00) |
| 5 | Northern Static | film WITHOUT a background |
| 6 | Static Bloom S1E3 | show WITHOUT a background |
| 7 | Evergreen Street S7E13 · Next episode | long running show (12 seasons x 22) |
| then | Tracker | S3E10 done, last episode Cinemeta knows (the addon has season 4) |

The Long Voyage (tt9900013, film, after Evergreen Street, so the card numbers above stay the same) is the banner case from The Odyssey: the fake metahub has its banner and poster, but Kino's
image cache has an old "no picture" note for both (written before the art existed) and the banner check said missing 2 days ago
(`seed.py stale_art`). Orbit of Ash is on the Storage Box with no background (Recently Added). Last month has a Kino Wrapped
(`seed.py wrapped_month`): The Long Voyage first, Northern Static, Orbit of Ash (a stream saved without a poster), Paper Harbor. Open it with
`#/wrapped/<YYYY-MM>` of last month.

## Fake behaviours and the control endpoint

Every fake answers `GET /_control` (config and a call log with times) and `POST /_control`. From Python: `sb.control(torbox={...})`, `sb.fake_log()`.

```
curl -X POST 127.0.0.1:7100/_control -H 'content-type: application/json' -d '{"torbox": {"mode": "slow", "seconds": 12}}'
curl -X POST 127.0.0.1:7100/_control -d '{"reset": true}'
curl 127.0.0.1:7100/_control | python3 -m json.tool | less
```

| Key | Modes | Notes |
|---|---|---|
| `torbox` | `instant`, `slow` (`seconds`), `fail_once` (first requestdl fails, `fails` to change), `rate_limited` (429 with `Retry-After: seconds`, `fails: N` then works, 0 = always), `never_ready` (not cached, resolve redirects to a `downloading_v2.mp4` placeholder) | applies to the Torrentio resolve step and `/requestdl`. `only: [ids or hashes]` limits it |
| `torrentio`, `tmdb`, `cinemeta` | `normal`, `slow` (`seconds`), `error` (500), `empty` | `only: [ids]` limits it. Torrentio also takes `langs: ["GERMAN", "TRUEFRENCH", "RUS"]`: extra cached 1080p sources with that word in their name (for the Sources list and English Sources Only). Its manifest has a `subtitles` resource too: every title gets English three times (one with a very long label), German, French twice and Spanish (`fakes/world.py`, `SUBTITLES`) |
| `img` | `missing: [ids]` (404), `error: [ids]` (503), `slow: [ids]` with `seconds` | the fake metahub pictures per title id. `kinds: [background, poster, logo, thumb]` limits it. Kino keeps a 404 for an hour, a 503 not at all |
| `dl` | `video` (serve this file from the videos folder instead), `kbps` (cap per connection), `close_after_kb` (each answer stops there), `max_conns` (more at once get 429) | TorBox's download server: slow links, dropped connections, codec test files |

### Codec matrix (sound but no picture)

`scenarios/test_h_codecs.py` plays H.264, H.264 High 10, HEVC Main 10, HEVC HDR10, AV1, VP9, MPEG-2 and an mp4 with its index at the end in
the web player and fails on more than 5 s of sound over a black picture. `android/codec_matrix.py` plays the same files in the real app on
the emulator (Kino player, or `--engine android` for the Android player). See docs/playback-video.md.

Kino remembers a source's redirect for 10 minutes and the list of sources for 5, so a behaviour change only shows on a title not played yet in that run. Scenarios use a fresh sandbox per playback case.

## Browser TV remote harness (`tv/harness.py`)

```python
from launcher import Sandbox
from tv.harness import open_screen

with Sandbox() as sb, open_screen(sb.url, "tv", weak=True) as s:   # tv | tv1080 | iphone | ipad | laptop
    s.home()
    s.remote.press("Down")              # Up Down Left Right Enter Back Menu, also s.remote.hold("Enter", 1200)
    s.focused()                         # text, shelf, row index, rect, scroll, and vis (the visibility report)
    s.visibility()                      # fraction on screen, cut by viewport, clipped_by scroll boxes, occluded_by, fixed overlaps
    s.walk(["Down", "Right"], name="x", shots=True)       # focus path per press, saved as JSON (+ screenshots)
    s.expect_focus_after(["Down"], shelf="Top Picks", visible=True)
    s.loader_timeline()                 # every loader / overlay change with time and its exact words
    s.wait_for_playback(3, timeout=60)  # fails with a dump: loaders, video events, /api calls with timings, console errors
```

- Keys: the same events a Google TV remote gives the WebView. DPAD 19-22 arrive as ArrowUp/Down/Left/Right, DPAD_CENTER 23 and ENTER 66 as Enter.
  MainActivity only takes media keys and SEARCH. BACK never reaches the page as a key: `press("Back")` does what `onBackPressed` does (`window.kinoBack()`, then history back).
- `s.home()` marks the monthly Kino Wrapped box as seen first (it comes up on Home in the first days of a month and takes the focus).
- Presses are 0.45 s apart: app.js treats the same arrow within 350 ms as a held button.
- `screen="tv"` is 960x540 with `KinoAndroid/5.2 KinoTV` in the user agent. The emulator's WebView really is 960x540 at dpr 2.
- `trailers=True` (default) answers YouTube with a fake player, so cards grow on focus like on a TV with internet. `weak=True` reports 4 cores and 2 GB, then app.js turns card trailers off (a Chromecast with Google TV is like that).
- The probe (`tv/probe.js`) is read only and lives on `window.__ks`. Loaders it watches: `#pLoad` (with logo and lines), `#playerSpinner`, `#pMsg`, `#upNext`, `#pStill`, sheets, toasts, trailer view, and any other fixed element over 60% of the screen.
- Artifacts: `tools/sandbox/artifacts/<run>/<screen name>/` (gitignored).

## Android emulator harness (`android/`)

```
tools/sandbox/android/emulator.sh start              # gtv AVD headless (--window to see it), boots in ~20 s on this M2
tools/sandbox/android/build_apk.sh                   # Kino Sandbox debug apk, prints its path (offline Gradle works)
tools/sandbox/android/emulator.sh install <apk>
tools/sandbox/run.sh                                 # in another terminal, on 8282
tools/sandbox/android/emulator.sh reverse 8282       # device 127.0.0.1:8282 -> this Mac
tools/sandbox/android/emulator.sh launch
tools/sandbox/android/emulator.sh key Down Down Enter
tools/sandbox/android/emulator.sh shot tv.png        # also: ui file.xml (view hierarchy), logcat file, stop
~/.venvs/kino/bin/python tools/sandbox/android/play_check.py --card 1 --torbox '{"mode":"slow","seconds":20}'
KINO_SANDBOX_EMULATOR=1 tools/sandbox/run_all.sh -k emulator   # the emulator scenarios (frees nothing, stop run.sh first)
```

- The sandbox app is built from a **temp copy** of `android/` (`patch_sandbox.py`): id `page.reece.kino.sandbox`, label Kino Sandbox, `KINO_URL=http://127.0.0.1:8282/`, cleartext allowed, `isKino` accepts that http host and port, WebView debugging on. The real `android/` folder is never changed and nothing in it can ship. Debug key, no Kino signing key involved. It installs next to the real Kino.
- `android/cdp.py` attaches Playwright to the app's WebView (`adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`, `connect_over_cdp`). You get the same `Screen` as in the browser, but `remote.press` sends real `adb shell input keyevent` DPAD keys.
- `play_check.py` / `test_e_emulator.py` watch the device: is PlayerActivity in front, what the native screens say (uiautomator), screenshots, and whether the picture moves at the end.

What runs where:

| Check | Browser | Emulator |
|---|---|---|
| remote keys, focus, visibility, walk, expect_focus_after | yes | yes (over CDP, keys through Android) |
| loader timeline of the web page | yes | yes, until the page is parked behind the native player |
| `wait_for_playback` (web `<video>`) | yes | no, video plays in the native player |
| native player screens, its words, moving picture | no | yes (`native_texts`, `frames_moving`, `play_check.py`) |
| fake YouTube trailers, `weak` switch | yes | no (no internet in the emulator, its own CPU and memory) |

If the emulator does not boot: check `emulator -list-avds` shows `gtv`, `adb devices`, and the log in `$TMPDIR/kino-sandbox-emulator.log`. It needs `-gpu swiftshader_indirect` headless. Stop it with `emulator.sh stop`.

## The start matrix (`start_matrix.py`, `play_matrix.sh`)

Every way into playback, from the press of OK to the first moving picture, in the browser and on the emulator. The flow and its rules are
in `docs/playback-flow.md`.

```
tools/sandbox/play_matrix.sh                       # browser and emulator, then one table
tools/sandbox/play_matrix.sh --browser             # about 30 minutes (a fresh sandbox per case)
tools/sandbox/play_matrix.sh --emulator -k slow45  # one case on the emulator (emulator.sh start, build_apk.sh, install first)
```

Cases: instant, slow 12 s, slow 20 s, slow 45 s, fail once, 429 twice, never ready, deep resume (20:00), S1 to S2 from Continue Watching,
a long episodes list (S7E13), a double OK, Back during each step (Finding, Getting the file ready, Starting) and 10 plays in a row. The
browser runs as a weak TV (4 cores, 2 GB), the emulator is a 2 GB device, so the page is let go while the native player is open.

Each case checks: the loading screen's words are only the three steps and only move forward (page and native player as one sequence, the
native one from logcat tag `KinoStart`), the picture moves within the 120 s budget or one message with Try Again and Back is up, Back puts
the remote back on the card, and on the emulator no black screen with nothing on it for over 2 s (a screen recording, 2 frames a second).
The same cases run under pytest as `scenarios/test_g_start.py`.

## Every screen: `screen_matrix.sh` (`matrix_table.py`)

`tools/sandbox/screen_matrix.sh [screens]` runs the play scenarios (`test_b_play`, `test_g_start` in the browser, `test_j_play2`) on each of the sandbox's six
screens, one after the other (`tv`, `tv1080`, `iphone`, `ipad`, `laptop`, `desktop`, never two sandbox runs at once on a machine: they slow each other down and
the timing checks suffer), and writes a table of scenario x screen to `artifacts/matrix.md` (`matrix_table.py` reads each screen's newest
`artifacts/matrix-<screen>/<run>/results.json`). The screen comes from `KINO_SANDBOX_SCREEN` (`test_b_play`, `start_matrix.py`) and `KINO_J_SCREENS` (`test_j_play2`);
a TV screen walks to a card with the remote, the others go to it by name and press it. `KINO_MATRIX_K` changes the `-k` expression. The other scenario files
(a, c, d, f, g_tv_rows, h) choose their own screens, run them with `run_all.sh`.

`test_j_play2.py` (the web player on the server's play call, docs/player-rebuild.md): Back at every step cancels once with no second loader, the next episode keeps the
player open on the same loader, a reload in the middle of a start, a source that breaks while playing (by itself with Switch Sources Automatically on, after
Next Source with it off), Report Error saves a report, the Sources list and Sources menu keep German and French apart and English Sources Only hides the rest, the
Sources and captions menus do not wrap or stick out, Movies paging with a filter (also short pages) and Select with the controls hidden on a TV. Note for anyone
writing such a test: the sandbox is plain HTTP/1.1, the browser allows 6 requests at a time to it and a slow addon holds them up, so a cancel the page sends can sit
in the browser's queue for seconds. `test_back_at_every_step...` therefore counts what the page asked its `fetch` for (`FETCH_LOG`) and then waits for no play to be left
working on the server, instead of looking at what arrived.

## Writing a scenario

Put `test_<name>.py` in `scenarios/`. Fixtures: `sandbox` (one per run), `fresh_sandbox` (one per test, for playback), `br` (Edge), `record` (dict saved with the outcome in `artifacts/<run>/results.json`).

```python
from helpers import known_bug, to_cw_card
from tv.harness import open_screen

@known_bug("what is reported")        # xfail, not strict: expected red today, XPASS when it behaves as wanted
def test_something(fresh_sandbox, br, record):
    fresh_sandbox.control(torbox={"mode": "slow", "seconds": 8})
    with open_screen(fresh_sandbox.url, "tv", br=br, name="something", weak=True) as s:
        to_cw_card(s, 1)
        s.remote.press("Enter", settle=False)
        record["played"] = s.wait_for_playback(3, timeout=60)
```

Assert what should happen, not what happens today. Put what you saw in `record` so the results file explains itself.

## Baseline (main at 1377b8d, 30 Nov and 1 Dec 2026)

Last full browser run (`run_all.sh`, 1 Dec): 6 passed, 4 xfailed, 18 xpassed, 5 skipped (emulator), 6 minutes.

Artifacts of these runs are local only (gitignored). Times are from the press of OK.

| Scenario | Where | Result | What was seen |
|---|---|---|---|
| self-tests (5) | browser | pass | fakes, control, pictures, seeded Home, remote and visibility checker, playback in Edge (resume landed at 10:00) |
| (a) Down from **New Episodes in My List** (Little Foxes card), tv 960x540, weak and with trailers | browser | **not reproduced** (XPASS) | the card is 520x260 (556x278 while focused, scaled). One Down -> Continue Watching, Night Shift, fully visible, heading visible, scrollY 388 -> 698. A second Down -> Top Picks |
| (a) same, 1920x1080 with trailers | browser | not reproduced | card 624x312 (668x334 focused). One Down -> Continue Watching, fully visible |
| (a) Down from **Continue Watching** (Night Shift), tv 960x540 weak | browser | not reproduced (XPASS) | one Down -> Top Picks for Sam, Paper Harbor, fully visible (fraction 1), heading visible, scrollY 698 -> 1005 |
| (a) same, tv 960x540 and 1920x1080 with card trailers | browser | not reproduced | the card had grown (tile-open, 259 -> 357 px wide at 960x540). One Down -> Top Picks, but on card 2 (Ridge Patrol), not card 1: the grown card moves the measured centre |
| (a) New Episodes and Continue Watching (`test_e_emulator`, both passed) | emulator, real app | not reproduced | one adb DPAD_DOWN: Little Foxes (556x278) -> Continue Watching Night Shift, and Night Shift -> Top Picks Paper Harbor, both fully visible. Note: after picking a profile focus is on body, the first Down goes to the hero Play button |
| (e) card sizes, tv 960x540 | browser | **fails (xfail): New Episodes cards too big** | viewport 960x540. New Episodes card 520x260 = 48% of the screen height, 2 cards in view. Continue Watching 259x201 (37%), 4 in view. Poster rows 132x254 (47%, card with caption), 6 in view. New Episodes is 1.29x the height of a Continue Watching card. Screenshot `e-card-sizes-tv/new-episodes.png` |
| (e) card sizes, 1920x1080 | browser | passes the suggested limits | New Episodes 624x312 (29%), Continue Watching 480x337 (31%), posters 235x419 (39%). At 1080 the TV layout is not scaled up, so 960x540 (what the real WebView reports) is the one that matters |
| (f) a readable name on every Continue Watching and New Episodes card, tv 960x540 and 1920x1080 | browser | not reproduced (XPASS) | Continue Watching: 11 of 11 cards show the name as the caption under the card (fully visible, not cut, contrast 21:1 on the black page). New Episodes: 3 of 3 (Little Foxes and Mercy Bay as their logo picture, Ridge Patrol as text, contrast 16.5:1 measured from the screenshot). The banners themselves have no title. If the TV shows anonymous cards, the difference is outside what this Home has (caption cut by real long names, missing logos on real art, a different row) |
| (b) Next episode S2E5: instant, slow 12 s, fail once, 429 twice | browser | not reproduced | one loading screen each time, words only added lines ("Finding S2, E5 / Getting the file ready / Connecting to the source", slow adds "Still waiting, the source may be getting it ready"), played from 0:00 |
| (b) Next episode, never ready | browser | not reproduced | one loading screen, tries the 720p source ("That source didn't work, trying one from Torrentio (0 left)"), then the message "This copy won't play here. The source says it is still getting this one ready..." within about 4 s |
| (b) Resume Harbor Lights: instant, slow 20 s; Long Watch at 20:00; Evergreen S7E13 | browser | not reproduced | one loading screen, played from 600 s / 1200 s / 0 |
| (b) Next episode Coastline S2E1, slow 12 s | emulator | played, **two loaders** | web loader "Coastline: Finding S2, E1 / Getting the file ready" for about 2 s, then the native player screen "Coastline / Direct play · buffering" (black), then the video from about 13 s (counter at 6 in the 19 s screenshot) |
| (b) Resume Harbor Lights S3E2, slow 20 s (`test_e_emulator`, fresh sandbox) | emulator | **reproduced (xfail)** | native screen "Direct play · 2.4 Mbps", then "This won't play here. This video won't play in the Kino player (it took too long to start). Another player might manage it. Try Android Player". The web player plays the same case after about 24 s |
| (b) Resume Night Shift S2E5 (23:41 left), slow 20 s, manual `play_check.py` on a sandbox that had been in use for 15 minutes | emulator | **reproduced: closes without a word** | native "Direct play · buffering" on black for about 20 s, then at about 23 s the player closed back to Home with no message. TorBox gave the link at 20.0 s and the player had just asked for bytes 1506545- when it closed |
| (b) Next episode Night Shift S2E5, instant (`test_e_emulator`) | emulator | plays (XPASS) | the native player is in front within about 2 s, the picture moves |
| (b) Next episode, never ready (`test_e_emulator`, and Evergreen S7E13 by hand) | emulator | message (XPASS) | "Direct play · 2.4 Mbps", "Direct play · buffering" for about 19 s, then "This won't play here ... (io bad http status 503) ... Try Android Player", and it stays there |
| (c) rows from Cinemeta, every poster with a banner | browser + API | fails (xfail) | 14 rows besides Continue Watching. Only 4 are Cinemeta catalogs (Popular Movies, Popular Shows, Featured Movies, Featured Shows). Kino's own rows: New Episodes in My List, Top Picks for Sam, My List, Because You Like Drama, Recently Added, Movies, TV Shows, Loved by the Family, Critically Acclaimed, Drama. Poster cards whose banner does not load: Little Foxes, Northern Static, Orbit of Ash, Static Bloom, The Last Lantern (Cinemeta has no background, Kino falls back to a metahub address that 404s). Every title is a Cinemeta title |
| (d) Harbor Lights seasons | browser + API | pass | 4 seasons in `/api/external` and on the page |
| (d) Tracker seasons | browser + API | fails (xfail) | Cinemeta 3, TMDB addon 4. Kino: `season_list [1, 2, 3]`, page picker "Season 1 (10 episodes)" to "Season 3". `meta_lookup` uses Cinemeta and only asks the addons when Cinemeta fails |
| (d) Tracker next episode after S3E10 | API | fails (xfail) | Continue Watching only has Tracker as a "recent" card S3E10, no S4E1 |

`test_e_emulator.py` (`KINO_SANDBOX_EMULATOR=1`), 1 Dec: 1 passed (Down on the real app), 1 xfailed (slow 20 s), 2 xpassed.

The (b) results after the start fix (app 5.3, one loading screen, a start that waits for TorBox) are in `docs/playback-flow.md`: the whole start
matrix passes in the browser and on the emulator, and `test_b_play.py` and `test_e_emulator.py` are no longer marked as known bugs.

What this meant for the fixes: the TV bug in (b) shows on the native player path when TorBox is slow (about 20 s), not in the web player, which waits and plays. The browser harness is still the quick check for the page part. (a) does not show with this Home, neither from New Episodes nor from Continue Watching, in the browser or on the emulator; it may need the real Home's rows, real long names, or a state like coming Back from the player. Try more variants with `s.walk` before changing nav(). The New Episodes cards are measurably big at 960x540 (48% of the screen height), (e) gives the numbers to shrink against.

## (g) TV Home rows (`test_g_tv_rows.py`, branch kino-tv-rows)

What was tried to get the double Down, 960x540 unless said (browser harness, `walk` with a focus and scroll recorder):

| Variant | Result before the fix |
|---|---|
| weak stick, presses 0.45 s apart | one Down per row, fully visible |
| CPU 6x slower (CDP `Emulation.setCPUThrottlingRate`), also with 200 ms network latency | same |
| pictures 0.8 s slow | same |
| held Down, key repeat every 40 ms | every other repeat dropped by design (`now - NAV_T < 80`), one row per move, ends fully visible |
| two presses 200 ms apart, a press while the smooth scroll is still running | one row each, ends fully visible |
| card trailers on (fake YouTube), New Episodes and Continue Watching | one Down, but from a GROWN card it lands one card too far right (Continue Watching card 1 grown to 357 px: Down went to Top Picks card 3, the card under it is card 2) |
| 1920x1080 | same as 960x540 |
| **Back from the player after playing a New Episodes card** | **reproduced**: focus is lost (on the page body). The first Down goes UP to the hero's Play button (the page slides and New Episodes is cut off at the bottom), the second comes back to New Episodes, a third reaches Continue Watching |
| first days of a month | the Kino Wrapped box comes up 4.5 s after Home opens, mid walk, and takes the focus: the next Down goes into the box |

Causes found and fixed (app.js): focus after the player (softRoute fell back to nothing, the redrawn New Episodes card has a new `data-play`, so `refocus` found nothing; now `LAST_FOCUS`, the card's title id and on a TV the same place in the row; `nav` also carries on from the last focused card when the focus is on nothing); the grown card (it shrinks at once before Down measures); Wrapped waits for 3 s without a press.
Rules now: Up and Down land on the card in the next row whose middle is nearest to the middle of the card you were on, at its resting size, among the cards in view, with row memory (the card last used in that row wins when it is in view and at most half a card further), and the row is glided so its title sits at 5% of the screen height (the TV safe area), worked out again every frame so nothing can stop it half way.

New Episodes and Continue Watching on a TV use one card (`tvCard`): the wide 16:9 card of the other rows, the name written on it over a dark shade, then `S2 E4 · Episode title` (or `Movie · 18:20 left`). 259x146 at 960x540 (was 520x260 for New Episodes, 259x201 with the caption under it for Continue Watching), 330x186 CSS px at 1920x1080. Name fallback: title, name (an id like `tt123:2:4` does not count), a name made from the file name, `Untitled`; the server swaps an id for the cached details' name too (`stream_name`).

Scenarios: Down and Up through every row (tv weak, tv trailers, tv weak CPU 6x, 1080 weak, 1080 trailers), held Down and Up with CPU 4x, the grown card, Back from the player, sizes, names with empty, missing, id, very long, file-name-only, no picture and white picture cards (contrast measured against the brightest pixel behind the name).

## (h) Card banners (`test_h_banners.py`)

Reports: The Odyssey's card had no banner, and Ted Lasso (number one in Wrapped) had no picture. `scenarios/card_audit.js` looks at every
card picture on the page: a loaded picture, a fallback tile (the name, with the poster blurred once every wide picture failed), or a problem
(a broken picture still showing, or nothing). The scenarios scroll Home at tv, tv1080, iphone, ipad and laptop and fail on any problem,
check The Long Voyage shows its own banner (the stale cache case), make Paper Harbor's pictures fail (503) and Harbor Lights' slow and
check the fallback comes within a second of the last error and the banner is back on the next visit, and check every top title in
Wrapped has a picture.

## Troubleshooting

- `Couldn't start Microsoft Edge`: install Edge, or `KINO_SANDBOX_CHANNEL=chromium` (video then won't play).
- A port is taken: the app moves to a free port, `run.sh` prints it. For the emulator it has to be 8282.
- The app died: `run.sh --keep` and read `logs/app.log` in the temp folder it prints.
- Playback "fails" in a custom scenario with a 30 second video: Kino's fake check. Use the 25 minute test file.
- `KINO_SANDBOX_HEADED=1` shows the browser.
- Leftovers: none by design. Check with `ls $TMPDIR | grep kino-sandbox` and `lsof -i :8282`.

## The one app change

`KINO_SANDBOX_IMG` in `app/app.py`: when set to an address on this machine, the image proxy fetches metahub pictures from `<that>/<host>/<path>` instead of the internet. Anything that isn't 127.0.0.1 or localhost is ignored, and it is never set on the server.
