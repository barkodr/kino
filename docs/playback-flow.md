# Playback start: from OK to the first picture

How Kino gets from a press (a Continue Watching card, the next episode, Play on a title page) to a moving picture, on every device. Part of the
player rebuild (`player-rebuild.md`, the look and controls are in `player-spec.md`). Code references are to `app/static/app.js`, `app/app.py` and
`android/app/src/main/java/page/reece/kino/`. The old flow (the page and the app's player each stringing the lookups together and handing the
next episode to each other through the app bridge) is gone; what it got wrong is at the end.

## What should happen (the rules)

1. **One loading screen** from the press to the first frame, part of the player. It looks the same on every device (the artwork blurred, the logo
   pulsing, the lines under it). The player opens first, the lookups happen behind it.
2. **The server does the start.** `POST /api/play2` finds the sources, picks one, gets its file ready and says when. The page and the Android
   player only show its steps and open what comes back. One implementation, so one set of behaviours (busy hosts, a source that is still
   downloading, a dead source) on every device.
3. **Three steps, only forward**: `Finding S2, E1` (or `Finding a source`), `Getting the file ready`, `Starting`. Everything else (a busy
   source, the next source, converting, sound) is a quiet note on the current line, never a new line or screen. A step that is done is never
   shown again (`loadPhase` only goes forward).
4. **After 15 seconds** a quiet line: `Still working, this one is taking a while`. On a TV the screen always says `Press Back to cancel`
   (phones and computers have the close button).
5. **One budget** for the whole start: 120 s (`PLAY_BUDGET_SECS`, the server owns it). Inside it the server waits up to 75 s for a debrid
   source's link (`PLAY_PREPARE_SECS`, each ask up to 60 s, `PLAY_FIRST_ANSWER_SECS`). A slow source on one step for a minute is fine: the page
   counts every answer of the server as progress, so its own "nothing new for 30 s" watchdog does not cancel it.
6. **Busy (429) and passing errors are tried again** with a wait (the host's Retry-After, or 2, 4, 8 s) inside the budget; a host that says
   too many requests is waited for as long as it asks, twice at most, then the list is tried from the start. A source that says it is still
   downloading (its status video) moves to the next source at once.
7. **Language.** English Sources Only (on by default) takes out sources in other languages than English, German and French. German and French
   ones are kept apart (`alt`): never picked by themselves (not the first source, not the next source), only when the user picks one in the
   Sources list or the profile's Audio Language is that language. The server orders and filters, the page only shows (`source_language`).
8. **Failures end with one message**: `This didn't start`, the reason, `Try Again`, `Report Error`, `Back` (a source that can be swapped also has
   `Next Source`). Never a silent return to Home, never a black screen. `nothing to play` and `not out yet` are a short message instead.
9. **Back cancels everywhere, once**: the page sends one `DELETE /api/play2/{id}` (the server stops the job and the source's file getting
   ready), the loader and the player go, the remote is back on the card it came from. After `ready` there is nothing left to cancel (the job
   is done), so Back during `Starting` sends none.
10. **A second OK during loading does nothing** (the page takes no keys while its loading screen is up).
11. **The next episode** (the up next card, the end of an episode, Continue Watching, S1 to S2 included) is the same call on the same player:
    `POST /api/play2/{id}/next`, the player stays open on its loader, the server starts the next episode. No hand over to another screen.
12. **Report Error** in the error box sends one report to `POST /api/error-report` (what was playing, the stage and message, the page's last 40
    steps and the profile's last playback log rows). The admin reads them on the Server page, Error Reports, with a Copy button. Addresses are cut
    to their host and anything key-like is removed (`scrub`).

## The call

```
POST   /api/play2                       {kind: "series"|"movie", id: "tt1:2:3", from: 0, lang?: "de"|"fr"}  or  {file: "<library file or stream id>", from: 0}
GET    /api/play2/{id}?wait=8&v=N       the view, waits up to 8 s for news (v is the last version seen)
POST   /api/play2/{id}/next             the next episode on the same play
POST   /api/play2/{id}/source-failed    {fid, pos, why}: mark the source, get the next one ready from pos
DELETE /api/play2/{id}                  cancel
```

The view: `{id, state: working|ready|failed|cancelled, step: 1..3, lines: [{text, state: done|now|todo}], note, error, retry, secs, v, ready}`.
`ready` is `{fid, from, info, sources, next}`: what to open, where to start (the sources' own progress when the caller gave none), what
`/api/file/{id}` returns, the whole source list (for the Sources menu) and the next episode. Every step is a `play2_*` event in the playback log.

The server's order of work (`play2_run`): `streams_for` (sources, language rules, health) -> `pick_sources` (the profile's language, no `alt`,
dead, fake and slow ones last) -> for each source: `file_info`, then `play2_prepare` (the same job `/api/prepare` runs, `prep_run`) until one is
ready -> `ready`. A source that fails is marked (`mark_stream_bad`, unless its host was just busy) and the next one is tried.

## The flow, step by step (a card on Home, an addon episode, web player)

| # | Where | What happens | What the screen says |
|---|---|---|---|
| 1 | page | OK or a tap on the card: `playCont` -> `playEpisode(vid, ...)`. The loading screen is up at once (`splashUp`), the start watchdog is armed (`startWatch`) | `Finding S2, E1` |
| 2 | page -> server | `POST /api/play2` (`play2Run`), then `GET /api/play2/{id}?wait=8&v=N` in a loop. Every answer refreshes the watchdog | |
| 3 | server | `streams_for`: the addons' sources, sorted, filtered by language | `Finding ...` |
| 4 | server | `file_info(sid)`, then `play2_prepare(sid)`: the addon's address is asked (`pd_open`), TorBox makes the torrent and hands over a link, kept in `RESOLVED` for 10 minutes. 429 and errors wait and retry inside the budget | `Getting the file ready`, notes: `the source is getting the file` (after 6 s), `the source is busy (too many requests), trying again in 5 s` |
| 5 | server | a source that will not get ready is marked and the next one is tried (`That source didn't work, trying another one`) | note |
| 6 | server -> page | `state: ready` with `ready.info`, `ready.sources`, `ready.next` | `Starting` |
| 7 | page | `playFile(ready.fid, {info})` opens the video from what came back (no second `/api/file`): direct play, or `startHls` for a converted stream (`POST /api/play/{sid}`) | note `Direct play · H264` or `converting the video for this screen` |
| 8 | page | first frame: the loading screen fades, the controls are usable | the video |

Back at 1 to 5: `DELETE /api/play2/{id}`, the loader and the player go, focus is back on the card. A failure at 3 to 5 with nothing left to try:
`state: failed`, `retry: true`, the error box (Try Again, Report Error, Back). Nothing to play or not out yet: `retry: false`, a short message.

### The next episode

The end of an episode (or the up next card) calls `playNext(n)` -> `playEpisode(n.video_id, ..., {chain: true})`: the player keeps its element
and shows the loader again (`Finding S2, E6`), the server's steps come in as above, and the player opens the next episode when it is `ready`.
There is one loader, the same one, and the player never closes in between. While the server is working the page does not hold anything the
server cannot rebuild: a reload loses the page's state, the job just finishes or runs out on the server.

### When a source breaks while playing

The player says which source broke and where (`POST /api/play2/{id}/source-failed {fid, pos, why}`), the server marks it, gets the next source ready
(German and French excluded unless picked, a German or French pick falls back only to its own language) and the player opens it from the same position
under the one loader. A source can also be picked by hand in the Sources menu (`{file: "<stream id>"}`).

## Status of each device

| Device | Start | Next episode | Loader | Controls |
|---|---|---|---|---|
| Web (PC, Mac app, iPhone, iPad, mobile web) | `/api/play2` | `/api/play2/{id}/next` on the same player | the player's own `#pLoad` | the web layout (the reference) |
| Android app 6.0+ (TV, Fire TV, phone, tablet) | the page hands over only WHAT to play (a spec for `/api/play2` and the title's pictures); the app's player asks the server itself, so a page that was let go does not matter | `/api/play2/{id}/next`, the player stays open | the app's player opens at once on its loader; the page draws none on Android | the app's own bar, drawn to the same order, icons, menus and focus ring |

See `player-spec.md` (Status) for what is built where.

## Every loading word

| Words | Where | Notes |
|---|---|---|
| `Finding S2, E1`, `Finding a source` | step 1 | the same on every device |
| `Getting the file ready` | step 2 | notes: `the source is getting the file`, `the source is busy (too many requests), trying again in 5 s`, `TorBox says too many requests, waiting 12 s and then trying again`, `That source didn't work, trying another one` |
| `Starting` | step 3 | notes: `Direct play · H264`, `converting the video for this screen`, `Converted · 5.1`, `buffering` |
| `Still working, this one is taking a while` | after 15 s | quiet line |
| `Press Back to cancel` | TV, always | quiet line |
| `This didn't start` / the reason / Try Again, Report Error, Back | the one error box | the reason is the server's message |

## What the old flow got wrong (why it was rebuilt)

1. Two loading screens with different words (the page's, then the app player's) and a Back on the first one landed on the second.
2. The wait for TorBox happened inside the native player, where nothing could say what was going on, retry a 429 or move on cleanly.
3. The page and the app each kept their own idea of what was happening for the next episode (`CHAIN`, `kino-next`, `kino-native`, `nextWaiting`,
   `endChain`, `playNextHere`), so a reload, a timeout or a Back in the wrong moment left them disagreeing.
4. A failed start could end in silence (a redraw of Home, only a toast).
5. The same decisions (which source, when to move on, when to wait) were written twice, in JavaScript and in Java, and fixed twice.
6. A watchdog on the page cancelled a slow source that was fine (30 s with nothing new): the server answering now counts as progress and owns the
   time limit.

## Compatibility

- The page and the server come together (the server serves the page), so the page needs no fallback to the old calls. `/api/streams`,
  `/api/file`, `/api/prepare` and `/api/play` are still there, `/api/play2` is built on them.
- **Older Android apps** (version code under 51, before app 6.0) cannot start anything through the new page: they get "Update Kino to Keep Watching" with
  the install button instead of a start they can't do. Everything before the rebuild (the page handing the file to the player, the relay for the next
  episode through `startChain`, `kinoNativeDone`, `nextFrom`, `CHAIN`, `kino-next`) is gone from both sides.

## How it is tested

- `tests/test_play2.py`: the call with the lookups faked (first English source, a source that will not get ready, nothing plays, German and French
  only when asked for, the next episode and a broken source on one play, cancel and the owner check).
- `tests/test_addon_protocol.py`, `tests/test_name_parse.py`: the language split and `source_language`.
- `tools/sandbox/scenarios/test_g_start.py` and `test_b_play.py`: the whole start in the browser for every TorBox behaviour (instant, slow, fail
  once, 429, never ready, deep resume, long lists, Back at each step). `test_j_play2.py`: Back cancels once at every step on a phone, a laptop and
  a TV, the next episode keeps the player open, a reload in the middle of a start, a source that breaks while playing, Report Error, the Sources
  list by language, paging with a filter on a TV, Select with the controls hidden. The same start cases run on the Google TV emulator (the real app) with
  `KINO_SANDBOX_EMULATOR=1` (`test_e_emulator.py`, `test_g_start.py`, `test_i_android_player.py`). `tools/sandbox/screen_matrix.sh` runs the web scenarios on every screen
  (tv, tv1080, iphone, ipad, laptop, desktop) and writes the scenario x screen table.
