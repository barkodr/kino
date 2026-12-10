# Player rebuild: one loader, one play call, one design on every device

Plan, not code yet. Decisions taken with the owner: native player stays on Android (rebuilt to match), the user can still switch players from the
player menu, one big rebuild (not in stages), old app versions have to update (no old calls kept), design identical on every device.
Devices that get tested first: Android TV and Fire TV, the PC browser (Edge, Chrome), iPhone, iPad and the Mac app. Phones and tablets with the
Android app get the same code as the TV.

## What is wrong now

- **Two loading screens.** The page draws one (`splashUp`, `LOAD`, `loadShow` in `app.js`) and the Android player draws its own (`loadLayer` in
  `PlayerActivity.java`). Back on the first one lands on the second, with a different design, and Back again leaves.
- **Two players** with different menus: the web player (`pl.*`, hls.js) has mute, volume, back 10, play, forward 10, mark intro (admin), subtitles,
  audio, speed, VLC link, cast, AirPlay, picture in picture and full screen. The Android player has subtitles, audio, speed and a Player switch.
  Icons, labels, order and focus behaviour are different.
- **The next episode is a relay race** between the player, the app bridge, the page and the server: `CHAIN`, `kino-next` and `kino-native` in
  sessionStorage, `nextWaiting`, `nextFailed`, `endChain`, `playNextHere`, `chainEnd`. Each side keeps its own idea of what is happening, so a
  reload, a timeout or a Back in the wrong moment leaves them disagreeing (the screen is up, nothing is coming, or the page shows the show page
  while the player waits).
- **Playing logic lives in the clients,** twice: choosing a source, trying the next one, preparing it, resuming, marking watched, picking the
  next episode. Every fix has to be made in JavaScript and in Java.

## The design

### 1. One play call on the server (the source of truth)

`POST /api/play2` with what the user pressed on (a library file, an addon episode, a movie, "the next episode of this") and where to start.
It runs the whole start on the server, the same code for every device, and tells the client what is happening:

- steps, only forward, the three that exist today: `Finding S2, E1` (or `Finding a source`), `Getting the file ready`, `Starting`; notes
  on the current line (busy, next source, converting, sound); the 15 second quiet line; one budget for the whole start
- the result: the chosen source's play info (what `/api/file/{id}` returns now, plus the stream to open, the sound being sent, the real
  length), the source list for moving on, and the next episode already resolved (its sources looked up and the best one prepared a little before
  the credits, so Next is instant)
- one ending: either `ready` or one failure with a reason and what to offer (Try Again, Back). Never a silent close.
- cancel: `DELETE /api/play2/{id}`, called once, by whichever client closed. The server drops the job and stops preparing.
- source failure while playing (the player says "this source broke at 12:30"): the server answers with the next source and the position, the
  client just opens it. Sources, `bad` marking, busy hosts and rounds all move from `nextSource` in `app.js` to the server.

Progress comes by polling every 500 ms (one small JSON, works through the WebView bridge and every proxy), not by a stream.

The old calls (`/api/streams`, `/api/file`, `/api/prepare`, `/api/play`) stay as the building blocks the new call uses. They are not removed
from the server, only the client logic that strings them together goes.

### 2. Player first, one loader

Pressing OK opens the player at once, with the loader showing, then asks the server to play. The loader is part of the player, not a page in
front of it. Web: `#pLoad` in the player. Android: the same layout drawn natively, and the page never draws a splash on Android. The artwork
blurred, the logo pulsing, the step lines, the 15 second line, Back to cancel on a TV and a close button elsewhere. Same text, same timings,
same colours from one shared token list (`docs/player-spec.md`, written first).

Back, anywhere in the start: one cancel call, the player closes, the remote goes back to the card it came from. Back during a next episode: the
same. There is no second screen to back out of because there is no second screen.

### 3. Next episode is the same call

When an episode ends (or Next is pressed) the client asks for the next episode on the same play id, the player stays open on its loader, and
the server's answer starts it in place. No handoff to the page, no sessionStorage relay, no bridge calls other than `open this stream`. If
the app is killed or the page reloads half way, the player id and what is playing are all that is needed to carry on or to cancel.

### 4. One player design on every device

A written spec (`docs/player-spec.md`) lists the controls, icons (one icon set, the page's), labels, order, focus order for a remote, the menus
(Audio with Sound Output and Audio Sync, Subtitles with their look, Speed, Source list, Player), the Up Next card, Skip Intro, the error and
"Are you still watching" boxes, and what Select, Back, Left and Right do with the controls shown and hidden. Both players are built from it:

- **Web player** (PC, Mac app, iPhone, iPad, mobile web): rebuilt to the spec. Same controls where the platform allows them (AirPlay on Apple,
  cast and VLC link on computers, picture in picture where the browser has it).
- **Android player** (TV, Fire TV, phone, tablet): the native controls rebuilt to the spec, drawn with the same icon paths and colours. It
  gets the options it lacks now (source list, Sound Output, VLC link, mark intro for the admin).
- **Switching players** stays: the Player menu in the player still switches between the Kino player, Android's own player and the web player,
  from the same place in the menu, keeping the position and the source.

### 5. Remove what it replaces

Once the new path works on the emulator and in the sandbox: delete `CHAIN`, `kino-next`, `kino-native` relay, `nextFrom`, `START` and
`startWatch` watchdog (the server owns the budget), the page splash on Android, and on the Android side `startChain`, `waiting`, `endChain`,
`playNextHere`, `chainEnd` and the page lines (`showPageLines`).

## Order of work (one branch, merged when all of it matches)

1. `docs/player-spec.md`: the spec above, with every control and every state, reviewed by the owner before anything is built. (Written, waiting for the review.)
2. Server: `/api/play2` with the steps, sources, prepare, next episode and cancel, `/api/error-report` and the `error_reports` table, unit tests for every failure (busy, dead source, fake copy,
   slow addon, cancel at each step, source breaks mid play, no next episode).
3. Web player and loader on `/api/play2`, sandbox browser scenarios (the existing play, start and next episode scenarios, plus new ones for
   Back during every step and for a reload in the middle).
4. Android player: loader, controls and menus to the spec, `/api/play2` from Java directly (so a reloaded or killed page does not matter),
   emulator scenarios (`test_e_emulator`: next episode instant, slow, never ready, Back at each step).
5. Remove the old relay, app version bump (older apps have to update: the server tells them so on start with a clear message and the
   download link), README and `docs/playback-flow.md` rewritten.
6. Test on the owner's TV and PC with the Next Episode Log on, then merge.

## Risks and how they are handled

- **Size.** About 11,000 lines across `app.js`, `PlayerActivity.java` and `MainActivity.java` are touched. The server call and the spec come
  first so the clients are built against something fixed, and each step has its own tests.
- **Low memory TVs.** The Android player never depends on the page staying alive: it talks to `/api/play2` itself.
- **Cannot test on a real TV here.** The emulator (Google TV image) covers the flows; the owner's TV is the last check before merge.
- **Old apps.** Required to update. The server answers old apps' play calls with a message and the app link instead of failing silently.

## Answers to the open questions

1. **Loader:** the current look stays (blurred artwork, pulsing logo, three step lines).
2. **Android controls:** copy the web player's layout exactly. The captions menu is fixed on both (no wrapping chips), see `player-spec.md`.
3. **Failure logs:** not a log to copy. A failure shows an error box with a **Report Error** button, which saves a report in a table on the server
   (Server page, Error Reports). Built as part of the rebuild, see `player-spec.md`, Errors.

The spec to review before building is `docs/player-spec.md`.


## Progress

- [x] Plan and spec (#259).
- [x] Report Error and the Error Reports table (#260).
- [x] Server play call `/api/play2` (this step, see below). Nothing uses it yet: the clients still run their own lookups.
- [ ] Web player and loader on `/api/play2`, player first, one loader.
- [ ] Android player: controls to the spec, loader, `/api/play2` from Java.
- [ ] Old relay deleted, older apps told to update.

### `/api/play2` (server)

One job per player. `POST /api/play2` with `{kind: "series"|"movie", id: "tt1:2:3", from: 0, lang?: "de"|"fr"}` or `{file: "<library file or stream id>", from: 0}`
starts it and returns the view; `GET /api/play2/{id}?wait=8&v=N` returns the view when it changes (or after `wait` seconds); `POST /api/play2/{id}/next` starts the next
episode on the same play; `POST /api/play2/{id}/source-failed {fid, pos, why}` marks the source and gets the next one ready from that position; `DELETE /api/play2/{id}` cancels.

The view: `{id, state: working|ready|failed|cancelled, step: 1..3, lines: [{text, state: done|now|todo}], note, error, retry, secs, v, ready}`. `ready` holds
`fid` (what to open), `from` (where to start, from the sources' own progress when the caller gave none), `info` (what `/api/file/{id}` returns), `sources` (the list,
for the Sources menu) and `next` (the next episode, if any). The steps are the three the loader shows, only forward; the note is the quiet line on the current step.
The server owns the budget (120 s), the order of sources (the profile's language first, German and French only when asked for, dead, fake and slow ones last), the
move to the next source when one will not get ready, the wait when a host says too many requests, and the one ending: `ready`, or `failed` with one message and
whether Try Again makes sense. Every step is in the playback log as `play2_*` handoff events.
