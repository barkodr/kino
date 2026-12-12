# Player spec: one design on every device

The single source of truth for how the player looks and behaves. The web player (PC, Mac app, iPhone, iPad, mobile web) and the Android player
(TV, Fire TV, phone, tablet) are both built from this. If the two differ from it, the one that differs is the bug. Part of the player rebuild,
see `player-rebuild.md`. Decisions taken: the loader keeps its current look, the Android controls copy the web player's layout exactly, the
captions menu is fixed (no chips that wrap), and an error box has a Report Error button.

## Look (the tokens)

One list, the page's: colours, radii, blur and fonts come from `app/static/app.css` (the `:root` variables, the `.glass` panels, `.icon-btn`,
`.btn`). Icons are the page's own icon set (the paths in `ICONS` in `app.js`), the Android player draws the same paths. No second icon set.
Android sizes follow the page's in dp: icon button 44, big play 64, row gap 8, panel radius 18, menu radius 14.

## The loader (keeps today's look)

One loading screen, part of the player, from the press of OK to the first picture. Same on every device:

- the artwork (background) blurred, dimmed; the logo pulsing in the middle (the title's name in text when there is no logo)
- under it, up to three lines, only forward: `Finding S2, E1` (or `Finding a source`), `Getting the file ready`, `Starting`; a finished line stays
  finished and is never shown again; everything else (a busy source, the next source, converting, sound) is a quiet note on the current line
- after 15 seconds a quiet line: `Still working, this one is taking a while`
- Back on a TV (and the close button on phones and computers) cancels. A TV also shows `Press Back to cancel` after 15 seconds
- a second OK or arrow during loading does nothing
- one budget of 120 seconds from the press; past it, the error box below

Opening order: press OK, the player and loader are up at once (before any lookup), the lines come from the server's play call.

## The control bar (web layout, Android copies it)

Bottom bar, two rows, shown on any input and hidden after 4 seconds of play (never while paused, a menu is open or the timeline is being dragged).

Row 1: the timeline. `0:00` elapsed at the left, the bar with the buffered part, the thumb, the intro and credits marks, `-1:23:45` left at
the right. The total length is the real one from the first frame (the server sends it), it never grows.

Row 2, left to right:

| Group | Control | Icon | Notes |
|---|---|---|---|
| Left | Mute | speaker | web, and the app on phones and tablets (the device's media volume, so the volume keys move the slider too); a TV has the remote's volume keys |
| Left | Volume | slider | same as Mute |
| Centre | Back 10 seconds | back10 | |
| Centre | Play / Pause | play, pause | the big one, 64 |
| Centre | Forward 10 seconds | fwd10 | |
| Right | Mark Intro | marker | admin only, not on a TV |
| Right | Subtitles | cc | menu below, hidden when there are none |
| Right | Audio | audio | menu below |
| Right | Speed | speed | menu below, the rate badge shows when not 1x |
| Right | Sources | list | menu below, only for an online source with more than one |
| Right | Player | switch | menu below, Android app only (Kino player, Android player, web player) |
| Right | Copy link for VLC | link | not on a TV, not for kids profiles |
| Right | Cast | cast | where there is a screen to cast to |
| Right | AirPlay | airplay | Apple only |
| Right | Picture in picture | pip | where the platform has it (the app: phones and tablets, also by itself when you leave the app while a video plays) |
| Right | Full screen | fullscreen | web only |

Above the bar, top left: the title (the logo when there is one) and under it the episode line (`S2, E4  Name`) and the sound badge (`5.1`,
`7.1`, `Atmos`, and `5.1 sound` while a converted stream is sending surround). Top right: the close button. On Live TV a red Live chip.

A control that does not exist on a device is not drawn (no greyed out button). Order and icons never change between devices.

## Menus

One shape for every menu: a glass panel, rows of 44 high, a check column on the left, the label, an optional second line in the quiet colour.
Opens above its button, closes on Back, on a pick or on a tap outside. Focus goes to the checked row. Never wider than the screen minus 32.

**Subtitles (fixed).** A row is one line: the caption's name (`English`, `English (SDH)`), cut with an ellipsis if it is long. What used to be chips
on the same line (the source name such as `OpenSubtitles`, and `(prepares first)`) moves to a second quiet line under the name, one piece of text:
`OpenSubtitles · prepares first`. The panel is a fixed 320 wide (or the screen minus 32) so nothing wraps in the middle of a word and no row grows
taller because of a chip. Order: Off, the file and embedded tracks, then the addon ones. Under the list, once a track is on: Delay (− 0.5 s, +
0.5 s, Reset) as one row, then Size, Colour, Background and Position as four rows that open their own small pick list.

**Audio.** Sound Output (Stereo, 5.1 Surround, 7.1 Surround, only what the track in use allows, the tick on what is being sent), then the tracks
(`English EAC3 5.1`, one line each, a single track is named at the top), then Audio Sync (Resync Now and 1 s earlier to 1 s later).

**Speed.** 0.5, 0.75, Normal, 1.25, 1.5, 2.

**Sources.** The source list from the title page (the quality tag, the name, the sound, the size, the health), the playing one ticked.
Picking one switches to it from the same position.

**Player.** Kino player, Android player, web player (Android app only), the current one ticked. Switching keeps the position and the source and
shows the loader on the way.

## Up Next, Skip Intro, Still Watching

- **Skip Intro**: a pill at the bottom right, over the bar, while the intro plays. Select or click skips. On a TV the remote lands on it.
- **Up Next**: a card at the bottom right, from the credits (or the last 25 seconds). Thumbnail, `Next episode in 10`, Play Now and Cancel.
  Select on it does what the button says. Autoplay off: it shows `Next Episode` with no countdown.
- **Are you still watching**: the existing box, after the time set in Settings with no input.

Next episode, from the card, the countdown or the end: the player stays open and shows the loader (the same one), the server starts the next
episode on the same play id. There is no other screen.

## Remote and keyboard

| Input | Bar hidden | Bar shown |
|---|---|---|
| Select, Enter, Space | Play / Pause (also while the bar is fading out), the bar comes up on Play | presses what is focused |
| Left, Right | the bar comes up on the timeline, the first press already seeks | moves along the bar (on the timeline: seeks) |
| Up, Down | the bar comes up on Play | moves between the timeline, the rows and the menus |
| Back, Escape | closes the player (asks nothing) | closes an open menu first, otherwise closes the player straight away (the bar does not hide first, one Back leaves) |
| Media keys | Play, Pause, Fast forward, Rewind always work | same |
| Volume keys | the device's volume (the app's slider follows) | same |

Skip Intro and Up Next, when they are on screen, take Select. A TV never needs a touch or a mouse for anything.

## Errors (one box, same on every device)

Any failure shows one box on the player, never a silent close and never a second screen:

- the title: `This didn't start` (before the first picture) or `Playback stopped` (after it)
- one plain line with the reason (`The source took too long to answer`, `That source is busy`, `The player said: ...`)
- buttons: **Try Again**, **Report Error**, **Back**. A source that can be swapped also offers **Next Source**.

**Report Error** sends one report to the server and the button turns into `Reported, thanks` (and is disabled). The report holds the time, the
profile name, the device and app version, what was playing (title, episode, source name and id), the stage it failed in, the message, and the
recent steps of this play (the server's own list for that play id plus the client's last 40 events). It goes to a new `error_reports` table
(`POST /api/error-report`), kept 30 days, newest first, shown on the Server page as **Error Reports** with a Copy button per report, so a
report can be pasted to be looked at. It never contains passwords, tokens or addresses with keys in them (the source address is cut to its host).

## What each side does (so the two stay the same)

- The server decides what plays and tells the clients (see `player-rebuild.md`, the play call). The clients draw this spec.
- The page is where the web player lives (PC, Mac, iPhone, iPad, mobile web). The Android app has its own player drawn to this spec and talks to
  the server by itself, so a page that was let go does not matter.
- Anything added to the player is added here first.

## Status (what is built where)

Updated with the QA pass (`tools/sandbox/scenarios/test_j_play2.py`, `test_i_android_player.py`). "Web" is the page (PC, Mac app, iPhone, iPad, mobile web);
"Android" is the app's own player (TV, Fire TV, phone, tablet), app 6.0 (code 51).

| Part of the spec | Web | Android |
|---|---|---|
| The loader (artwork, logo, three steps, 15 s line, Back to cancel) | built, the player's own `#pLoad` | built, the player opens first on it, the page draws none |
| The server's play call (`/api/play2`), the steps and notes from the server | built, `playEpisode` and `playSource` use it | built, the player calls it itself (start, poll, cancel) |
| Back cancels once (`DELETE /api/play2/{id}`) | built (a Back after `ready` sends none, there is nothing to cancel) | built |
| The next episode on the same player | built (`playNext`, the player element stays) | built (`/next`, the player stays open) |
| A source that breaks moves on from the same position | built (`nextSource` -> `source-failed`) | built (`source-failed`) |
| The control bar and its order | the reference | built to the same order and icons |
| Mute and volume | built | built on phones and tablets (the device's media volume); a TV has the remote |
| Picture in picture | built where the browser has it | built on phones and tablets, by the button and when leaving the app while a video plays |
| Cast | built where Chrome's Cast is there | not in the app: it needs Google's Cast SDK, which the app doesn't include |
| Copy link for VLC | built | built (not on a TV) |
| Mark Intro (admin) | built | built (admin, Library episode, not on a TV) |
| Subtitles menu: one line per caption, source underneath, fixed width | built | built |
| Subtitles from the server (the file's, embedded, the addons'), drawn by the player, Delay (earlier, later, reset, per file) and Size, Colour, Background, Position (saved to the profile) | built | built (`SubtitleController`, the same list, options and values) |
| Audio menu: Sound Output, tracks, Audio Sync (1 s, 0.5 s, 0.25 s earlier or later) | built | built |
| Playback speed, the rate on the button when it is not 1x | built | built |
| Are you still watching, closes by itself after 10 minutes | built | built |
| Error boxes are also reported by themselves (Send Error Reports Automatically) | built | built (kind `native`, every error box) |
| Sources menu with German and French apart | built | built |
| Select with the controls hidden is Play and Pause | built (`test_select_with_the_controls_hidden_is_play_and_pause_on_a_tv`) | built (checked on the emulator) |
| Back: an open menu first, otherwise the player | built | built |
| Error box: Try Again, Report Error, Back | built (`showMsg`) | built for a failed start and the other error boxes |
| Focus ring on every button | the page's `:focus-visible` | built (3 dp blue ring, 2 dp gap) |
| Error Reports on the Server page | built | (the same table) |
| English Sources Only, German and French not played by themselves | built (server and page) | built (the server decides) |

Checked by the sandbox scenarios on a phone, a tablet, a laptop, a desktop and two TV sizes (see `docs/playback-flow.md`, How it is tested and the table in
the QA pull request): Back at each step, the next episode, a reload in the middle of a start, a source that breaks while playing, Report Error, the Sources
list by language, the Sources and captions menus fit without wrapping, paging with a filter, Select. Known bugs the scenarios show are marked `xfail`
(`known_bug` in `tools/sandbox/scenarios/helpers.py`) and listed in that pull request.
