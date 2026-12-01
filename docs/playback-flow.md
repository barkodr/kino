# Playback start: from OK to the first picture

How Kino gets from a press of OK (a Continue Watching card, the next episode, Play on a title page) to a moving picture, in the page and in
the Android app's own player. Written for PR "one loading screen" (app 5.3). Code references are to `app/static/app.js`, `app/app.py` and
`android/app/src/main/java/page/reece/kino/`.

## What should happen (the rules)

1. **One loading screen** from the press of OK to the first frame. It looks the same in the page and in the app's player (the artwork blurred,
   the logo pulsing, the lines under it) and the native player opens with the page's lines and seconds, so nothing jumps.
2. **Three steps, only forward**: `Finding S2, E1` (or `Finding a source`), `Getting the file ready`, `Starting`. Everything else (a busy
   source, the next source, converting, the speed) is a note on the current line, never a new line or a new screen. A step that is already
   done is never shown again.
3. **After 15 seconds** a quiet line says `Still working, this one is taking a while`. On a TV the screen always says `Press Back to cancel`
   (phones and computers have the close button).
4. **One budget** for the whole start: 120 s from the press (`START_BUDGET_MS`). Inside it the server waits up to 75 s for a debrid source's
   link (`PLAY_PREPARE_SECS`, each ask of the source up to 60 s, `PLAY_FIRST_ANSWER_SECS`). The app's player gets what is left (at least 30 s).
5. **The native start timeout is reset by progress**: only 35 s with no bytes coming in counts as stuck. A slow but alive start is never killed.
6. **Busy (429) and passing errors are tried again** with a wait (Retry-After, or 2, 4, 8 s) inside the budget. A source that says it is still
   downloading (its status video) moves on to the next source at once. When nothing is left: one message.
7. **Failures end with one message**: `This didn't start`, the reason, `Try Again` and `Back`. Never a silent return to Home, never a black
   screen. Every way the app's player can close before its first frame tells the page why (`startFailed`, `cancelled`, `sourceFailed`).
8. **Back during loading cancels everywhere**: the server's job is cancelled (`/api/prepare/{sid}/cancel`), the app's player closes, the
   page's loading screen goes and the remote is back on the card it came from.
9. **A second OK during loading does nothing** (the page takes no keys while its loading screen is up, the app's player ignores OK and the
   arrows until its first frame).
10. **The next episode** (from the up next card or from Continue Watching, S1 to S2 included) goes through the same path and the same three
    steps. While the app's player waits for it, it shows the page's lines.

## The flow, step by step (app on a TV, an addon episode from Continue Watching)

| # | Where | What happens | What the screen says |
|---|---|---|---|
| 1 | page | OK on the card: `playCont(c)` (app.js, Home's `[data-cont]` handler). Next episode or resume of an addon episode has `c.play_vid`, so `playEpisode(vid, ...)`; a stream already known has `c.play`, so `playFile(c.play, ...)` | the loading screen comes up at once: `Finding S2, E1` (`splashUp(..., 1)`) |
| 2 | page | `startWatch(...)` arms the start watchdog and remembers the card (`START.focus`) | |
| 3 | page -> server | `GET /api/streams/series/{vid}`: the addons' sources, sorted. `SOURCES` keeps the list for moving on | |
| 4 | page | `playFile(first source, {from: resume})`, in the app `nativePlay(fid, opts)` | `Getting the file ready` |
| 5 | page -> server | `GET /api/file/{sid}`: what the player needs (resume point, next episode, art, prefs). A TorBox copy from the account is probed here (`tb_probe`) | |
| 6 | page -> server | NEW: `POST /api/prepare/{sid}` (every 8 s until done). The server asks the addon's address (`pd_open(..., first_wait)`), which is where TorBox creates the torrent and hands over a link (Torrentio's resolve, then `requestdl`). 429 and errors are tried again with a wait, all inside 75 s. The link it led to is kept in `RESOLVED` for 10 minutes | notes on the line: `the source is getting the file`, `the source is busy (too many requests), trying again in 5 s`. After 15 s: `Still working, this one is taking a while` |
| 7 | page -> server | `GET /api/addon-subs/{sid}` (at most 2.5 s) | |
| 8 | page -> app | `KinoAndroid.playNative(json)` with the new fields `loader` (the lines, their seconds, the time since the press) and `startBudget` (what is left of the 120 s). The page's loading screen stays up behind | `Starting` |
| 9 | app | `MainActivity.Bridge.playNative`: a second open within 2.5 s is dropped only while a player is really open (`playerUp`), then `PlayerActivity` starts | |
| 10 | app | `PlayerActivity.onCreate`: the same loading screen, with the page's lines carried on (`setLines`) and `Starting` | `Finding S2, E1 · Getting the file ready · Starting` with their seconds |
| 11 | app -> server | ExoPlayer asks `GET /api/rstream/{sid}`. The link is already known (`RESOLVED`), so bytes come at once | note: `Direct play · 2.4 Mbps` |
| 12 | app | first frame: `loaded()`, the loading screen fades, `MainActivity.nativeEvent` calls `window.kinoNativeEvent({type: "first_frame"})` and the page takes its own loading screen down behind | the video |
| 13 | app -> page | when the player closes: `onActivityResult` -> `window.kinoNativeDone(result)` (or, on a low memory TV where the page was let go, the page reloads and picks the result up with `takeResult`) | |

Low memory TVs (under 2.2 GB, like a Chromecast with Google TV and the `gtv` emulator, 2 GB) let the page go 1.5 s after the player opens
(`MainActivity.parkSoon`): the WebView loads `about:blank` and loads the page again when the player closes. Anything the page was still
doing is lost then, which is why the result and the next episode are kept in `sessionStorage` (`kino-native`, `kino-next`, `kino-src`).

### The next episode

The player's up next card (or the end of an episode) calls `startChain()`: the player stays up on its loading screen (now `Finding S2, E6`)
and hands the end to the page (`playerChained` -> `kinoNativeDone({chain: true})`). The page runs `nextFrom(n, ..., inPlace)`, which is the
same `playEpisode` -> `nativePlay` path as above; its lines are sent to the waiting player as they change (`KinoAndroid.nextLines`), and
`playNative` restarts the player in place (`playNextHere` -> `recreate()`), which opens with the same lines.

## Every loading word, before and after

| Before (main at 1377b8d) | Where | After |
|---|---|---|
| `Finding S2, E1`, `Finding a source`, `Finding your best source` | page | the same, step 1 |
| `Getting the file ready` | page | the same, step 2 |
| `Connecting to the source` | page, web player | `Starting` (step 3) |
| `Still waiting, the source may be getting it ready` (a new line after 6 s) | page, web player | note `the source may still be getting it ready`, and the 15 s hint |
| `That source didn't work, trying one from X (2 left)` (a new line) | page | a note on the current step |
| `TorBox says too many requests, waiting 12s and then trying again` (a new line every second) | page | a note |
| `Taking a while, trying again`, `Trying again` | page watchdog | a note / nothing (a new start shows its own steps) |
| `Direct play`, `Converting the video for this screen`, `Starting the stream`, `Buffering` | page, web player | `Starting` with a note (`Direct play · H264`, `converting the video for this screen`, `buffering`) |
| `Direct play  ·  2.4 Mbps`, `Direct play  ·  buffering`, `Direct play with the Android player` | app player, a different screen | a note on `Starting`, the page's lines above it |
| `Kino is converting it for this TV`, `Buffering`, `This TV can't play the file as it is`, `This TV can't play the sound in this file`, `No picture from this file, Kino is converting it` | app player, during the start | notes on `Starting` (after the first picture they are still new lines: a seek or a reconnect is a new loading screen) |
| `S2, E6  Name` (waiting for the next episode) | app player | `Finding S2, E6`, then the page's lines |
| `This won't play here` / `This video won't play in the Kino player (it took too long to start). Another player might manage it.` / Try Android Player, Open in VLC, Web Player | app player, after 20 s | gone for the start: the page's message. Still there for errors after the first picture, and for a page older than 5.3 |
| `This didn't start` / `The source took too long to answer. Try again, or pick another source from the title page.` / Try Again, Close | page watchdog | `This didn't start` / the reason / Try Again, Back |
| nothing (closed back to Home) | page, after a failed source with nothing left | `This didn't start` with the reason |
| (none) | | `Still working, this one is taking a while` (after 15 s, both), `Press Back to cancel` (TV, both) |

## What the user saw, before and after (emulator, real app)

Before, TorBox taking 20 s (baseline in tools/sandbox/README.md, and the runs below):

```
0 s    page: [Harbor Lights] Getting the file ready                    (the page's loading screen)
~2 s   app:  Harbor Lights / Direct play · 2.4 Mbps                     (a second loading screen, other words)
20 s   app:  This won't play here ... (it took too long to start)       (TorBox gave the link at 20.0 s, 0.5 s too late)
```

or, from a card with more sources (Night Shift), on a 2 GB TV: `Direct play · buffering` on black, then at about 23 s back on Home with no
word (the player gave the source up at 20 s, the page had been let go and reloaded, and a failed source with nothing it could move on to
ended in `splashOff()` and a redraw of Home, see "Root causes").

After, TorBox taking 45 s:

```
0 s    page: Finding S2, E5
~1 s   page: Finding S2, E5 | Getting the file ready · the source is getting the file
15 s   page: ... || Still working, this one is taking a while
~46 s  page: ... | Starting                                            (the link is ready)
~47 s  app:  Finding S2, E5 | Getting the file ready | Starting · Direct play · 2.4 Mbps    (the same screen, the same seconds)
~49 s  the video
```

## Root causes

1. **The native player gave up at 20 s** (`armStartStall(20000)` in `startDirect`, 40 s for the converted stream). The server waits up to 25 s
   for a debrid source's first answer (`pd_open`, the comment said 15) and TorBox can take a minute. With 20 s the link came 0.5 s after the
   player had given up (fake log: resolve at 62.2 s, link at 82.2 s; the player's error showed at about 20 s). The `lastData` rule (wait while
   bytes come) never helped, because no bytes come before the link.
2. **Two loading screens with different words**: the page showed `Finding ... / Getting the file ready`, then the native player opened its own
   screen and started from scratch with `Direct play · ...`. Nothing was carried over.
3. **The wait for TorBox happened inside the native player** (ExoPlayer's first request to `/api/rstream` was held by the server while TorBox
   worked), where nothing could say what was going on, retry a 429 with a wait, or move on cleanly.
4. **A failed start could end in silence**: `kinoNativeDone` with `sourceFailed` when `nextSource` had nothing to move on to fell through to
   `splashOff()` and a redraw (only a toast, easy to miss, and none when the list was gone after a reload). On a 2 GB TV the page is let go
   while the player is open, so after a failed start it loads again first, then lands on Home.
5. **A second OK on the native loading screen paused the player** before its first frame (`dispatchKeyEvent`: OK is play/pause), so it
   could sit there "loaded" but not playing.
6. **A quick second handover was dropped**: `playNative` ignored any open within 2.5 s of the last one, even when that player had already
   closed (a source that failed at once and the next one). The page had stopped its watchdog at the handover, so its loading screen stayed for good.

7. **The page was let go after the player had already closed**: on a 2 GB TV `parkSoon()` loads `about:blank` 1.5 s after the player opens.
   When the player closed inside those 1.5 s (Back on its loading screen, a source that failed at once) the page went blank afterwards and
   nothing brought it back: a black screen with no words. Seen on the emulator (Back 1.3 s after OK: the page's focus was on the body of
   `about:blank`, the recording's last frame was black, mean brightness 0). Now it only lets the page go while the player is still open.
8. **The monthly Kino Wrapped offer came up over the loading screen** (it loads after Home, and Play was pressed meanwhile). It took the remote,
   and Back closed the offer instead of cancelling the start. It now checks again that no player is up before it shows.

The "sandbox in use for 15 minutes" variant (black, then Home at about 23 s, no message) was not reproduced as such in these runs: 15 plays
in a row (ten-in-a-row plus the cases before it) all started, so leaked sessions, the device limit (`PROFILE_DEVICES`, only for the converted
stream) or memory did not show. What the code and the runs do show is how it can happen on a 2 GB device: the player gives up at 20 s (1), it
closes with `sourceFailed`, the page has been let go and loads again, and the result ends in `splashOff()` with only a toast (4), or the page
goes blank after a quick close (7). All three are fixed.

## Compatibility

- **Old app (5.2) with the new page**: the page gets the link ready before it hands over, so the old player starts at once and its 20 s limit
  is no longer reached for slow TorBox starts. The new intent fields are ignored. `kinoNativeEvent`, `nextLines` and `playerOpen` are
  feature detected (`typeof ... === "function"`). Its error box is still there for real failures.
- **New app (5.3) with an old page/server**: `loader` and `startBudget` are missing, so the player starts with `Starting`, uses a 90 s budget
  and keeps its own error box (it only closes with `startFailed` when the page sent `startBudget`, which old pages don't).
- **Server**: `/api/prepare` is new. A page that gets 404 or 405 from it (an older server) skips it, the player then asks the source itself.

## Tests

`tools/sandbox/play_matrix.sh` runs `start_matrix.py` in the browser and on the emulator and prints the table. The same cases run as pytest
scenarios in `scenarios/test_g_start.py`. See tools/sandbox/README.md.

Results, 1 Dec 2026. Before: the code before this change (main at 1377b8d plus the sandbox), app 5.2. After: this branch, app 5.3. Seconds are
from the press of OK to the first frame. The emulator is the `gtv` AVD (2 GB, so the page is let go while the player is open). For the old
app on the emulator the outcome was read from the screen recording (it logs nothing), with a 70 s cap.

| Case | Browser before | Browser after | Emulator before (app 5.2) | Emulator after (app 5.3) |
|---|---|---|---|---|
| instant | plays 5.8 s, words: `... Connecting to the source` | plays 2.8 s | (harness: the press did not register) | plays 4.2 s |
| slow 12 s | plays 19.4 s, 4 lines incl. `Still waiting ...` | plays 15.4 s | plays, then `This source keeps buffering` box | plays 16.6 s |
| slow 20 s (resume) | plays 23.4 s | plays 22.0 s | **`This won't play here (it took too long to start)` over the video** | plays 23.1 s |
| slow 20 s (next episode) | plays 28.0 s | plays 25.2 s | **the same error box** | plays 24.6 s |
| slow 45 s | **message `This copy won't play here ... taking too long`** | plays 49.6 s | **`Direct play · buffering` on black at 85 s** | plays 49.9 s |
| fail once | plays 4.2 s | plays 3.6 s | (not run) | plays 4.3 s |
| 429 twice | plays 10.8 s | plays 6.9 s | plays | plays 8.5 s |
| never ready | message, 5 lines of `That source didn't work ...` | message `This didn't start` with Try Again, Back | **`Direct play · buffering`, no message at 85 s** | message `This didn't start`, Try Again, Back |
| deep resume 20:00 | plays 9.3 s | plays 3.1 s | (not run) | plays 3.6 s |
| S1 to S2 from Continue Watching | plays 5.6 s | plays 3.1 s | (not run) | plays 3.3 s |
| long list, S7E13 | plays 13.7 s | plays 12.3 s | (not run) | plays 12.2 s |
| double OK | plays, **`Finding S2, E5` twice (a second start)** | plays 10.1 s, one start | plays, `Finding` twice | plays 11.1 s, one start |
| Back while Finding | ok | ok, focus on the card | (not run) | ok, focus on the card |
| Back while Getting the file ready | ok | ok, focus on the card | (not run) | ok, focus on the card |
| Back while Starting | (no Starting step) | ok, focus on the card | (no Starting step) | ok, focus on the card (before the fix of cause 7: black page) |
| 10 plays in a row | **1 of 10 did not play** (Coastline, not looked into) | 10 of 10 | (not run) | 10 of 10 |

Every after case: the words are only the three steps, in order, the native player's lines start with the page's, no black screen without
words for more than 2 s (screen recording, 2 frames a second), and the picture moves at the end.
