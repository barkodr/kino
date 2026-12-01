# Kino sound effects

What makes a sound in Kino, what it sounded like before (measured), the new design and its levels, the rules for when a sound plays, and how to tune it.

Nobody listened to these sounds while they were made. Every number here comes from a measurement (tools/sfx). Whether they sound good is for Reece to judge by ear, with tools/sfx/preview.html.

## Files

| File | What it is |
|---|---|
| app/static/sfx-core.js | The tuning knobs (SFX), the sound recipes, the action to sound table, the element to action rules, and the rules for when a sound may play. No page code, so Node can test it |
| app/static/sounds.js | Plays the sounds in the browser (one AudioContext, one master gain), the Wrapped music, KinoSound API |
| app/static/app.js | Names the action when something happens (sfx section near the top, the Settings group soundSettings / wireSoundSettings, one line in the up next card) |
| tools/sfx/preview.html | Open from disk. A slider and a Play button for every sound, prints the SFX object to paste back |
| tools/sfx/measure.sh | Renders every sound offline in headless Edge and fails when one is outside the level targets |
| tools/sfx/analyze.py | Measures any audio file: loudness, true peak, timing, DC, clicks, spectral centroid |
| tests/js/sfx-core.test.js | Unit tests, `node --test tests/js/*.test.js` |
| tests/test_sounds_e2e.py | Stubbed AudioContext in Edge, checks which sounds are asked for in real use |

## Inventory

Every place Kino made a sound before this change (main at 1377b8d), and what it does now. Platforms: web is the browser on a computer, phone is the browser or the Android app on a phone (both run the same web page), TV is the Android TV app (the same web page in a WebView, with the KinoTV user agent).

| Trigger | Before: sound (file or synth) | Before: as played | Now | Platform | Controlled by |
|---|---|---|---|---|---|
| Focus moves with arrows or remote | `move`, tick_002.mp3 at 0.16, max one per 140 ms, on any focusin within 350 ms of any key | -44.1 LUFS-E, centroid 4312 Hz, 52% of energy above 4 kHz | `focus`, off by default. Only when an arrow key that was just pressed moved the focus, never on a held key | TV (web if tuned on) | SFX.focus |
| Ordinary button click | `tick`, click_003.mp3 at 0.7 | -31.2 LUFS-E, starts at full level (click) | `tap`, -28 LUFS-E | all | SFX.tap |
| Title, row item, side bar, menu item | `select`, select_001.mp3 at 0.9 | -28.1 LUFS-E | `select`, -28 | all | SFX.select |
| Any primary button (Save, Remove, Delete, Play, Continue Here) | `confirm`, confirmation_001.mp3 at 0.8, a happy chord for all of them | -18.1 LUFS-E, 595 ms | Play and Continue Here: `play`. Delete and Remove: `remove`. Save and other primary: `select` | all | per sound |
| Back button, Cancel | `back`, back_001.mp3 at 0.9 | -30.3 LUFS-E | `back`, -28 (lower pitch, shorter) | all | SFX.back |
| Back on the remote or phone (window.kinoBack) | nothing | | `back` when Back did something | Android app | SFX.back |
| Sheet opens | `open`, open_001.mp3 at 0.8, a rising noise whoosh | -16.2 LUFS-E, centroid 10854 Hz, 95% above 4 kHz, ends with a click (tail 3 ms) | `open`, two soft notes up, -25 | all | SFX.open |
| Sheet closes | `close`, close_001.mp3 at 0.8, a falling noise | -20.2 LUFS-E, centroid 9269 Hz, 98% above 4 kHz | `close`, two soft notes down, -28 | all | SFX.close |
| Switch turned on | `on`, maximize_001.mp3 at 0.7 (also used as `whoosh`) | -13.0 LUFS-E, centroid 5000 Hz, 89% above 4 kHz, ends with a click | `on`, -28 | all | SFX.on |
| Switch turned off | `off`, minimize_001.mp3 at 0.7 | -16.9 LUFS-E | `off`, -28 (a step lower than on) | all | SFX.off |
| Add to My List | `tick` on click, then `notify` (bong) from the toast | two sounds, -31.2 then -31.9 LUFS-E | `success`, on the press, the toast stays quiet | all | SFX.success |
| Remove from My List, Continue Watching, a download | `tick`, then `notify` from the toast | two sounds | `remove` | all | SFX.remove |
| Toast with an error | `error`, error_001.mp3 at 0.8, picked by a regex on the text | -24.3 LUFS-E | `error`, gentle two notes down, -25.8 | all | SFX.error |
| Toast, anything else | `notify`, bong_001.mp3 at 0.8 | -31.9 LUFS-E, most energy near 40 Hz after the compressor | `notify`, `success` or `remove` by what it says, -25. Quiet when it follows a sound the person just caused | all | per sound |
| Play pressed | `confirm` chord | -18.1 LUFS-E | `play`, a soft low two note strum, -25 | all | SFX.play |
| Profile picked | `tick` | | `select` | all | SFX.select |
| Up next card | nothing | | `upnext`, during video at 0.35 of its level | all | SFX.upnext |
| Pause, resume, seek (player) | nothing | | defined but off (the video is the sound) | | SFX.pause, resume, seek |
| Settings test button | `chime`, glass_001.mp3 | -27.4 LUFS-E | replaced by a short `select` when the Volume slider is let go | all | |
| Wrapped: tick, whoosh, pop, chime | click_003, maximize_001 at 0.35, pluck_001, glass_001 | whoosh -18.9 LUFS-E, 89% above 4 kHz | aliases: tap, open, select, success | web, phone | per sound |
| Wrapped: fanfare | recorded success + cheer + glass + a synth chord + a noise sparkle (3000 to 7000 Hz) all at once | cheer alone: true peak +1.8 dBTP, 60 clipped samples in the file, 4.4 s | `fanfare`, a soft rising arpeggio, -25, 0.96 s | web, phone | SFX.fanfare |
| Wrapped: cheer | cheer.mp3 (recorded applause) at 0.6 | -15.8 LUFS-E, clipped | alias of fanfare | web, phone | SFX.fanfare |
| Wrapped music | synthesised groove, through a compressor | not changed | not changed, now also follows the Volume slider | web, phone | sound switch |
| Pull to refresh | no such feature | | | | |

Not sounds: the AudioContext in app.js voice search only measures the microphone level, it plays nothing. The service worker cached sounds.js (now sfx-core.js too), never the mp3 files (they were fetched on first use). app.py has no sound endpoints, the files were plain /static.

### Android app (read only, not changed)

android/ has no SoundPool, no playSoundEffect, no AudioManager FX calls, no audio files and no setSoundEffectsEnabled (searched). Two system sounds can still happen, from the Android framework, if the device's system or touch sounds are on:

1. PlayerActivity (the Kino Player) has 29 views with setOnClickListener (RoundButton play, back 10, forward 10, subtitles, audio, speed, player, close, skip intro, menu rows). View.performClick plays the system click sound for each press.
2. D-pad focus moves between those native views make ViewRootImpl play the system navigation sound on the newly focused view.

Both play while a video is playing, which breaks the rule below. Not checked on a device. If Reece hears them, the fix is `setSoundEffectsEnabled(false)` on every focusable view in PlayerActivity: in the RoundButton constructor (PlayerActivity.java line 188), the skip button (line 253), menuWrap (line 264), the menu rows (around line 1180) and Timeline (`line`). It is per view, not inherited. It needs an app version bump (versionCode 43 now) and a signed APK. The web app inside the WebView makes no system sounds: Chromium handles the keys and focus there.

## Baseline (before)

Measured with tools/sfx/analyze.py. "As played" is each file rendered the way the old sounds.js played it (decodeAudioData in Edge, its per sound gain, the shared DynamicsCompressor at -14 dB, ratio 6), with OfflineAudioContext.

How loudness is measured: EBU R128 integrated loudness gates out anything under 400 ms, and the momentary (400 ms) and short term (3 s) windows mostly measure the silence around a 50 ms sound. So the main number is **LUFS-E**, the event loudness: BS.1770 K weighted loudness over the sound's own length, from its start to where it has fallen 30 dB below its peak. For a sound shorter than 400 ms, LUFS-M max is about 4 to 12 LU lower and LUFS-S max about 9 LU lower again; both are in the measure.sh output.

As played (the level you heard):

| Name | File | LUFS-E | LUFS-M max | True peak dBTP | Length ms | Centroid Hz | Energy above 4 kHz | First ms vs peak |
|---|---|---|---|---|---|---|---|---|
| move | tick_002 | -44.1 | -57.2 | -30.8 | 23 | 4312 | 52% | 1.0 |
| tick | click_003 | -31.2 | -46.7 | -18.4 | 19 | 1551 | 0% | 1.0 |
| select | select_001 | -28.1 | -39.0 | -15.7 | 62 | 2527 | 8% | 0.9 |
| back | back_001 | -30.3 | -38.7 | -10.5 | 68 | 2140 | 10% | 0.48 |
| confirm | confirmation_001 | -18.1 | -19.6 | -11.9 | 295 | 866 | 0% | 0.55 |
| open | open_001 | -16.2 | -20.7 | -4.2 | 148 | 10854 | 95% | 0.02 |
| close | close_001 | -20.2 | -24.6 | -11.6 | 148 | 9269 | 98% | 0.53 |
| on | maximize_001 | -13.0 | -15.1 | -4.0 | 261 | 5000 | 89% | 0.01 |
| off | minimize_001 | -16.9 | -18.9 | -11.3 | 271 | 3244 | 7% | 0.43 |
| notify | bong_001 | -31.9 | -37.0 | -16.8 | 132 | 42 | 0% | 0.82 |
| success | confirmation_002 | -17.4 | -16.4 | -13.3 | 562 | 3474 | 26% | 0.66 |
| error | error_001 | -24.3 | -29.0 | -7.5 | 173 | 2859 | 18% | 0.31 |
| whoosh | maximize_001 | -18.9 | -20.9 | -9.7 | 261 | 5013 | 90% | 0.01 |
| pop | pluck_001 | -31.2 | -38.0 | -15.1 | 112 | 1572 | 3% | 0.63 |
| chime | glass_001 | -27.4 | -29.5 | -16.0 | 292 | 1906 | 0% | 1.0 |
| cheer | cheer | -15.8 | -11.8 | -0.2 | 4400 | 4713 | 58% | 0.01 |

The files themselves (before gain and compressor): every one peak normalised to about -1 dBTP (-0.9 to -2.0), cheer.mp3 at +1.8 dBTP with 60 clipped samples and 62 ms of silence at the start. DC offset under 0.0005 in all. In Edge, decodeAudioData trimmed the mp3 encoder delay, so apart from cheer (62 ms), maximize_001 (4.8 ms) and open_001 (2.8 ms) there was no silence at the start. toggle_001 and glass_002 were shipped but never used. Spectrograms showed open_001 and maximize_001 as broadband noise sweeps up to 15 kHz that stop dead (a click at the end, tails of 2 to 5 ms).

## What was wrong, and the fix for each

| Problem (Reece: corny, not synced, too loud, not subtle, not matching) | Evidence | Fix |
|---|---|---|
| Loudness all over the place | 31 LU between the quietest (move -44.1) and loudest (on -13.0) as played | Two classes, each within 1 LU: ticks -28 LUFS-E, confirmations -25 (error -25.8) |
| Too loud | on, open and the Wrapped cheer peaked at -4.0, -4.2 and -0.2 dBTP | Ticks peak at -16 to -17.4 dBTP, confirmations at -12.4 to -14.1, nothing over -12 at the default volume, nothing over -6 at full volume |
| Harsh, hissy whooshes (corny) | open, close, on, whoosh: 89 to 98% of energy above 4 kHz, centroids 5 to 11 kHz | No noise at all. Sine and soft triangle tones, low passed at 1.8 to 3.2 kHz, centroids 306 to 988 Hz, 0% of energy above 4 kHz |
| Clicks | 7 files start at 0.9 to 1.0 of their peak in the first ms, 2 stop dead | Every note ramps up from silence over 3 to 8 ms and ends on a 4 ms ramp to zero (first ms at 0.09 to 0.37 of peak) |
| No family | Kenney pack sounds from different sets, plus applause, plus synth fallbacks that sounded different | One key (D major pentatonic), one timbre, all made by one recipe function |
| Not synced: late first sounds | The mp3s were fetched and decoded on the first gesture, and until a file arrived the synth backup played instead (a different sound for the same action) | Synthesised at runtime: nothing to load, starts within 2 ms of the call |
| Not synced: sound on release | Sounds played on `click` (after the mouse button or key comes up) | Mouse and pen: on pointerdown. Keyboard and remote: on Enter or Space keydown. Touch: on the tap ending (a finger going down might be a scroll). The click after it is skipped so one press is one sound |
| Double sounds for one action | A click tick plus the toast bong for Add to My List; a click plus the sheet open; the confirm chime plus the sheet close | The gate: a more important sound cuts the less important one short, at equal importance the first wins, a toast within 1.5 s of an action sound is silent unless it is an error |
| Machine gun on the TV | move on every focusin within 350 ms of any key, so a held Down at the remote's repeat rate ticked about 7 times a second | Focus sound off by default, only for an arrow key that moved focus, never on key repeat, at most one per 60 ms |
| Sounds on programmatic focus | Back restoring the focus or a page focusing its first item within 350 ms of any key ticked | Focus sound needs an arrow keydown within 150 ms, so Back, page loads and focus restores are silent |
| Wrong sound for the action | The same happy confirmation chord for Play, Save, Remove and Delete; maximize_001 for both a switch and a whoosh | Sounds come from the action: Remove and Delete get `remove`, Play gets `play`, the My List button sounds by its state |
| Sounds during video | Hero previews with sound could play under UI sounds; only the full player was checked | No sound while any unmuted video plays or the player is open, except error and up next, at 0.4 and 0.35 of their level |
| Background tab | Sounds were gated on document.hidden already | Kept, and any sound still ringing is cut when the tab hides |
| Autoplay policy | The AudioContext was created on the first gesture already | Kept, and never created outside a gesture (no console warning). The e2e test checks no AudioContext exists before the first gesture |

## Sound design

One coherent family:

- **Key**: D major pentatonic (D E F# A B), D4 293.66 Hz to B5 987.77 Hz. No note above 2.5 kHz including its overtone.
- **Timbre**: sine with a touch of the octave above (0 to 20%), triangle for error and the fanfare. Each note through a gentle low pass (Q 0.5) at 3.2 kHz (1.8 kHz for error, 2.4 kHz for fanfare). No noise, no sweeps, no FM, no reverb.
- **Envelope**: linear attack of 3 to 8 ms from silence, exponential decay, a 4 ms ramp to zero at the end. No sound starts with silence (lead under 0.4 ms).
- **Length**: ticks 40 to 120 ms, confirmations 165 to 360 ms, the Wrapped fanfare 960 ms.
- **Meaning by shape**: up is open and positive, down is close, back and remove, lower is backwards. Ticks are one note, confirmations two or three.

| Sound | Used for | Notes | Length ms |
|---|---|---|---|
| focus | focus moves (off by default) | B5, one soft sine | 40 |
| tap | an ordinary button | A5 | 60 |
| select | open a title, an item, a menu item, a profile, primary buttons | D5 with a little octave | 90 |
| back | Back, Cancel | A4 bending down a semitone, shorter | 60 |
| on / off | switches | A5 / F#5 | 70 |
| close | sheet closes | D5 then A4, quiet | 120 |
| open | sheet opens | A4 then D5 | 165 |
| notify | a plain message | A5, a little longer | 180 |
| success | added, saved | D5, F#5, A5 | 360 |
| remove | removed, deleted | F#5 then D5 | 240 |
| error | something failed | A4 then F#4, soft triangle, low passed | 330 |
| play | Play | D4 with A4 25 ms later (a soft strum) | 265 |
| upnext | the next episode card | F#5 then A5 | 290 |
| pause / resume / seek | player (off) | A4 / D5 / E5 | 70 / 70 / 40 |
| fanfare | end of Wrapped | D4 F#4 A4 D5 F#5 rising, triangle | 960 |

### Level targets

At the default volume (35%) and tuning 1, checked by tools/sfx/measure.sh:

- Ticks: -28 LUFS-E, within 1 LU. True peak at most -14 dBTP.
- Confirmations: -25 LUFS-E, within 1 LU (so at most -24, well under the -22 cap). True peak at most -12 dBTP.
- At 100% volume: true peak at most -6 dBTP.
- No clipping, lead under 2 ms, first ms under half the peak, DC under 0.001, spectral centroid under 4 kHz.

For comparison, TV and streaming dialogue is mastered around -24 to -14 LUFS integrated, and that is a long term average; a tick at -28 LUFS-E lasting 40 ms with a -16 dBTP peak sits well under it. And the sounds are silenced while video plays anyway.

### Measured (after)

Output of `sh tools/sfx/measure.sh` (length includes 50 ms of rendered silence after each sound):

| Sound | Class | Length ms | LUFS-E | LUFS-M max | LUFS-S max | True peak dBTP | TP at 100% | Centroid Hz | Above 4 kHz | First ms vs peak |
|---|---|---|---|---|---|---|---|---|---|---|
| focus | tick | 90 | -28.0 | -39.7 | -48.4 | -17.4 | -11.4 | 988 | 0% | 0.27 |
| tap | tick | 110 | -28.0 | -38.1 | -46.8 | -16.7 | -10.7 | 904 | 0% | 0.31 |
| select | tick | 140 | -28.0 | -36.4 | -45.1 | -16.4 | -10.4 | 612 | 0% | 0.16 |
| back | tick | 110 | -28.0 | -38.0 | -46.8 | -16.2 | -10.2 | 441 | 0% | 0.14 |
| on | tick | 120 | -28.0 | -37.4 | -46.2 | -16.7 | -10.7 | 891 | 0% | 0.30 |
| off | tick | 120 | -28.0 | -37.4 | -46.1 | -16.3 | -10.3 | 749 | 0% | 0.35 |
| close | tick | 170 | -28.0 | -34.4 | -43.1 | -16.3 | -10.3 | 447 | 0% | 0.18 |
| seek | tick | 90 | -28.0 | -39.7 | -48.5 | -17.1 | -11.0 | 659 | 0% | 0.37 |
| pause | tick | 120 | -28.0 | -37.4 | -46.2 | -16.3 | -10.2 | 445 | 0% | 0.15 |
| resume | tick | 120 | -28.0 | -37.5 | -46.2 | -16.8 | -10.8 | 594 | 0% | 0.19 |
| open | confirm | 215 | -25.0 | -30.2 | -39.0 | -12.7 | -6.7 | 599 | 0% | 0.10 |
| notify | confirm | 230 | -25.0 | -30.4 | -39.1 | -13.5 | -7.5 | 904 | 0% | 0.18 |
| success | confirm | 410 | -25.0 | -26.8 | -35.5 | -14.1 | -8.1 | 876 | 0% | 0.14 |
| remove | confirm | 290 | -25.0 | -28.5 | -37.2 | -12.8 | -6.7 | 603 | 0% | 0.20 |
| error | confirm | 380 | -25.8 | -26.6 | -35.4 | -12.6 | -6.6 | 390 | 0% | 0.09 |
| play | confirm | 315 | -25.0 | -28.4 | -37.2 | -12.4 | -6.4 | 373 | 0% | 0.09 |
| upnext | confirm | 340 | -25.0 | -27.7 | -36.4 | -13.1 | -7.1 | 888 | 0% | 0.17 |
| fanfare | confirm | 1010 | -25.0 | -23.0 | -31.1 | -12.7 | -6.6 | 663 | 0% | 0.08 |

All DC offsets under 0.0001, no clipped samples.

## When a sound plays (the gate)

In sfx-core.js `createGate`, checked in this order:

1. The action has a sound (ACTIONS table).
2. Sound effects are on (Settings).
3. The tab is visible.
4. Not programmatic (the page did it by itself).
5. For app sounds: the person pressed, clicked or tapped something in the last 4 s.
6. Focus: not from a held key (key repeat).
7. While a video plays (the player is open, or any unmuted video is playing): only error (at 0.4) and up next (at 0.35).
8. The sound's tuning and the volume are above 0.
9. A toast within 1.5 s of an action sound stays quiet, unless it is an error.
10. The same sound again within its gap is dropped: focus 60 ms, seek 120 ms, others 80 ms.
11. Two sounds within 150 ms: the more important one wins and cuts the other short (fades it in 15 ms). At equal importance the first one wins. Importance: focus 0, tap and seek 1, select, back, on, off, close, pause, resume 2, open and notify 3, success, remove, play, upnext 4, error and fanfare 5.

Element to action (sfx-core.js RULES, first match wins): inside the player, Wrapped or the up next card: none (they handle their own). A sheet's [data-close] button: none (the sheet's close sound plays). #listBtn: list-add or list-remove by aria-pressed. Danger buttons: delete. [data-goback], .page-back, Cancel: back. Play buttons: play. Profile tiles: profile-switch. Menu items: menu-item. Tiles, side bar, tab bar, more rows: select. Primary buttons: select. Text "Cancel", "Not now" or "No": cancel. Anything else: tap.

## Settings

Settings, You, Appearance: **Sound Effects** (switch) and **Volume** (slider, 0 to 100, default 35). Both per device in localStorage, the way the old Interface Sounds switch always was: `kino-sound` ("on" or "off", unchanged key, so nobody's choice is lost) and `kino-sound-vol` (0 to 1). The Volume row hides when the switch is off. Moving the slider changes the level live (sounds and the Wrapped music). Letting go plays a short select sound. If the browser is still holding sound back, the row says so.

The slider is perceptual: 35% is the designed level, 100% is +6 dB, 10% is -7 dB, 0 is silent (gain = (v / 0.35) ^ 0.66).

Where it is hooked in, for merging with other Settings work: app.js `soundSettings()` returns the two rows and `wireSoundSettings(root)` wires them. They are defined just above the "sheets, the in app popups" section. The Settings page calls `${soundSettings()}` in the Appearance card (where the old Interface Sounds and Test Sound rows were) and `wireSoundSettings(app)` where the old #setSound and #setSoundTest handlers were. Move both calls together to place the group anywhere.

## Tuning by ear

1. Open tools/sfx/preview.html in a browser straight from disk.
2. Play All, or Play A Sequence (two focus moves, select, add, back, open, close, play) to hear them in context.
3. Move a slider: 1 is the designed level, 0 is off, 2 is +6 dB. Volume is the Settings slider.
4. Copy the printed `const SFX = {...}` over SFX at the top of app/static/sfx-core.js.
5. Run `sh tools/sfx/measure.sh`. It measures the designed level (tuning 1), so it keeps passing after a tuning change; a change to a recipe (the notes and amp values) must still pass it.

To try tuning inside Kino on one device without editing code: in the browser console, `KinoSound.tune({ focus: 0.3, select: 0.8 })`, and `KinoSound.tune(null)` to go back. To change a sound's character, edit its notes in SOUNDS, then recalibrate its amp values until measure.sh passes.

## Tests

- `node --test tests/js/*.test.js`: action table, every note in the key, attacks 3 to 10 ms, length limits, level clamping, the volume curve, defaults, off, hidden and programmatic rules, needing recent input, no sounds during video except error and up next, focus throttling and key repeat, same sound gaps, one action one sound, quiet toasts after an action, the element to action table, every note starting and ending on silence.
- `~/.venvs/kino/bin/python -m pytest tests/test_sounds_e2e.py -q`: starts its own server with a throwaway library, stubs AudioContext in Edge and checks: no sound and no AudioContext on load, a profile pick, opening a title by mouse and by Enter (one sound each), add to and remove from My List (one sound each, the toast quiet), Back, Play (one sound), nothing while the video plays, up next quietly during video, no AudioContext console errors; on a TV (KinoTV, 960x540): no sound on load, focus silent by default, and when tuned on a held Down key gives at most one tick and fast presses at most one per 60 ms; on a phone a tap sounds once.
- `sh tools/sfx/measure.sh`: the level targets above.

## What only an ear can judge

The measurements say the sounds are quiet, short, soft (no energy above 4 kHz), click free, in one key and level matched. They cannot say whether the sounds are pleasant, whether they fit Kino, whether -28 and -25 are the right levels on Reece's speakers and TVs, or whether each sound reads as its action. Those need listening: start with preview.html, then use Kino on a TV, a phone and a computer.
