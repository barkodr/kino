# Sound but no picture, and the Android player buffering

Reported on Android (app 5.3): a video plays its sound over a black screen. Switching to the Android player then sits on `Direct play`,
buffering, then `Reconnecting`, then buffering again, for a long time. Fixed in app 5.4 and the server and page that ship with it.
Code references are to `app/app.py`, `app/static/app.js` and `android/app/src/main/java/page/reece/kino/`.

## What was going on

1. **The Kino player plays the sound alone when the device has no decoder for the picture.** ExoPlayer's track selector drops a video
   track it has no decoder for at all (HEVC 10 bit on many sticks, Dolby Vision profile 5 without a DV decoder, AV1 on older TVs) and plays
   the audio on its own, with no error. On the emulator (no HEVC 10 bit decoder) an addon HEVC 10 bit source showed exactly that: the
   tracks arrived with the video marked unsupported (`no decoder for video/hevc hvc1.2.4.L60.90`).
2. **The safety net did not help for addon sources.** `noPicture` (7 s after playing with no frame) only converted Library files and TorBox
   copies. An addon's own source (Torrentio with TorBox behind it, most plays) had no server conversion at all (`/api/play` answered 400
   "That stream plays directly"), so it moved to the next source when there was one, and otherwise stayed black.
3. **The converted stream copied the same picture.** `/api/play` copied H.264, HEVC, AV1 and VP9 (`-c:v copy`) and only asked whether the
   device has any HEVC decoder. Emulator, app 5.3, Library HEVC Main 10: direct play `decoding failed`, the converted stream (a copy) the
   same, then `This didn't start` (3 s). HEVC HDR10 and HEVC 10 bit in mkv the same.
4. **The page and the app said "it plays" too early.** The web codec check never asked for the 10 bit profiles, and the Kino player called
   `loaded()` (the `first_frame` log line and the page's event) on `onPlaying`, also when no frame had been drawn.
5. **The Android player could not fetch anything (the "buffering, reconnecting" loop).** `MediaEngine` passed the cookie but not the app's
   User-Agent, so MediaPlayer sent `stagefright/1.2 (Linux;Android 14)`. The profile cookie is tied to the app's User-Agent family
   (`browser_key`), so every request was turned down ("Pick a profile first") and MediaPlayer just kept buffering. After 35 s with nothing
   the start watch called it an error, and because the Kino player had already played (`playedAt`), the error path said `Reconnecting` and
   opened it again, twice, then the error box. Emulator, app 5.3, plain H.264 from the Library, Android player: `Direct play with the
   Android player · buffering` for 30 s, `Reconnecting`, buffering again, no sound, black. That happens for every file, not only odd codecs.
   Same-spot retries also treated a decoder failure like a dropped connection.

Not proven here: which file and which device Reece had. The emulator's decoders differ from a TV (it has no HEVC 10 bit decoder, but it
decodes H.264 High 10 and AV1), so each no-decoder path was proven with the file the emulator can't decode, and the decision table covers
the rest. Over a slow (3 Mbps), connection-dropping (every 4 MB) one-connection fake TorBox link, the Kino player's direct play of an mp4
with its index at the end started in 4 to 6.5 s from a 10:00 resume with no retries shown, so the network path was not the cause.

## What happens now

- **The device says what it decodes.** The app asks Android (`Caps.java`, `MediaCodecList`): the tallest picture per codec and 10 bit
  profile (`avc`, `avc10`, `hevc`, `hevc10`, `av1`, `av110`, `vp9`, `vp910`, `mpeg2`), Dolby Vision, HDR screen. Software only decoders
  count for 1080p at most. The page gets it through `KinoAndroid.videoCaps()` (5.4, feature detected), a browser through MediaSource with
  the exact profiles and MediaCapabilities for 4K. Kept per device.
- **The server decides** (`decide_play`, `video_playable`): `direct` (the file as it is), `copy` (repackaged, the picture untouched) or
  `transcode` (8 bit H.264, at most 1080p or what the device decodes, HDR tone mapped to SDR when the screen has no HDR and the server's
  ffmpeg has zscale, `superfast` for 4K sources). Never a copy of a picture the device said it can't decode. Dolby Vision 5 is always
  converted unless it plays directly on a DV device. Old apps and pages send no list: the old rules, except that H.264 10 bit and Dolby
  Vision 5 are converted. `CONVERT_MAX_HEIGHT` (default 2160) is the tallest source the server converts.
- **Addon sources can be converted** (`addon_probe`): ffmpeg reads the address the source leads to, with the addon's headers, and the
  probe is kept so the next start knows the codec before it opens.
- **The Kino player switches at once.** When the tracks arrive and the video track has no decoder (`ExoEngine.videoProblem`), or 4 s
  after playing with no frame drawn, or on a decoder error, it says `Switching to a compatible stream` and plays the converted picture
  (`vt`), once. A device whose list says it can't decode the file (the page's probe against `Caps`) starts on the converted picture
  straight away. When nothing can be converted: the next source, or `This didn't start` with the reason, never black.
- **The Android player sends the app's User-Agent** (5.4), and the server counts `stagefright` as the app (so 5.3 apps are fixed by the
  server update alone: emulator, app 5.3 and the new server, H.264 in the Android player prepared at once and played to the end).
- **The Android player** also gets the rest: a decode failure or no picture hands over to the Kino player's converted stream instead of
  `Reconnecting`. Same-spot retries are only for real connection errors.
- **The web player** checks 4 s after playing: sound moving but no picture size or no frames shown means the converted stream, with the
  same line, and the title (and files like it) go straight to it on this device next time (`kino-vt-v1` in localStorage).
- **Stuck loading** after the start (40 s with nothing coming in) shows `This keeps loading` with Try Again, Convert It and Back instead
  of buffering forever. The loading note says the speed and how many seconds are ready.
- **Direct play answers HEAD** (`/api/stream/{id}/direct`, `/api/rstream/{id}`, `/api/dl/{id}`, `/api/x/...`): it was 405. Ranges were
  already right (open ended, suffix, 416 past the end); there are tests now. The probe of a Library mp4 also notes whether its index is at
  the start (`faststart`), shown in the debug info.
- **ExoPlayer**: cross protocol redirects allowed, load retries back off 1, 2, 4, 8 s (5 tries), decoder fallback was already on, its
  buffers were already sized for TVs (30 to 60 s on low memory devices, 2.5 s to start, 8 s after a stall).

## Reading what happened

- **On the TV**: in the Kino player, Player (the button on the right), **Playback Info**: the file (codec, profile, bit depth, size, HDR),
  what the decoder sees, how it plays (direct, picture copied, picture converted) and why, the decoder's name, first picture time,
  dropped frames, reconnects, and what this device decodes.
- **In a browser or the web player**: open Kino once with `?debug=1` (and `?debug=0` to stop). A small box on the player shows the same.
- **Admin, Playback Problems card**: `Played` rows (only plays that were converted, slow, dropped frames or reconnected) and `No picture`
  rows, with the player, the mode, the codec, the decoder and what the device decodes. `Converting started` rows now say `picture copied`
  or `picture converted`, the codec and why.

## What to send when it happens again

The title and episode, and the `No picture` and `Played` rows of the Playback Problems card for it (or a photo of Playback Info).

## Updating

`sudo kino-update` on the server. The TV app offers the update (5.4) on its next start, from the server's `/app`. Old apps keep working
with the new server (they get the old copy rules plus the High 10 and Dolby Vision 5 conversions, and their own 7 s no-picture check now
converts for real). The new app works with an older server (it sends `caps` and `vt`, which an older server ignores).

## Tests

- `tests/test_play_decision.py`: the decision table (sticks, 4K TVs, Edge, the emulator, old apps), caps parsing, ffmpeg arguments,
  faststart and bit depth from real ffprobe, HEAD and ranges, `/api/play` copying or converting by the device's list.
- `tools/sandbox/scenarios/test_h_codecs.py`: the codec matrix in the browser web player, never sound over black for more than 5 s.
- `tools/sandbox/android/codec_matrix.py`: the same files in the real app on the emulator, Kino player or Android player.
- The fake TorBox download server can be slow (`dl.kbps`), drop connections (`dl.close_after_kb`), refuse extra connections
  (`dl.max_conns`) and serve another file (`dl.video`), see tools/sandbox/README.md.

## Runs (1 Dec 2026)

Emulator: the `gtv` AVD (Android 14, 2 GB). What it decodes, from `Caps`: `avc 2160, avc10 0, hevc 1080, hevc10 0, av1 1080, av110 1080,
vp9 2160, vp910 2160, mpeg2 1080, dv no, hdr no` (its goldfish H.264 decoder still played a High 10 file). Browser: Microsoft Edge on a Mac
(decodes HEVC 10 bit through macOS, AV1 and VP9 in software). Files: 40 s, 720p unless said. Before: main (app 5.3). After: this branch.
First picture is seconds from the start of the play.

| File | Emulator Kino player, before | Emulator Kino player, after | Edge web player, after |
|---|---|---|---|
| H.264 High | plays (direct) | plays, direct, 1.1 s | plays, direct |
| H.264 High 10 | plays (the emulator decodes it) | plays, converted (list says no avc10), 2.8 s | plays, converted |
| H.264, index at the end | plays | plays, direct, 1.3 s | plays, direct |
| HEVC Main | plays | plays, direct, 0.8 s | not run |
| HEVC Main 4K | plays | plays, converted to 1080p (list says 1080p), 6.2 s | not run |
| HEVC Main 10 | **`decoding failed` twice, `This didn't start`** | plays, converted, 5.3 s | plays, direct |
| HEVC HDR10 | **the same, failed** | plays, converted, 5.6 s | plays, direct |
| HEVC 10 bit + E-AC-3, mkv | **failed (and a server 500 from a start race)** | plays, converted, 3.3 s | not run |
| MPEG-2 + MP2, mkv | plays, converted (for the sound) | plays, copied, 1.7 s | plays, converted |
| VP9 | plays | plays, direct, 0.9 s | plays, converted (mp4 VP9 is not direct) |
| AV1 | plays | plays, direct, 1.0 s | plays, converted |
| Addon (fake TorBox) HEVC 10 bit, 25 min | not run before (code: no conversion for addon sources) | **`Switching to a compatible stream`**, plays, 5.0 s, next episode 6.9 s | |

Android player (switched to from the Player menu 6 s into a play):

| File | Before (app 5.3, old server) | App 5.3, new server | After (app 5.4) |
|---|---|---|---|
| H.264 | **`buffering` 30 s, `Reconnecting`, buffering, black, no sound** | prepared at once, played | first picture 0.7 s after the switch |
| MPEG-2 | **buffering 30 s, then `the device's player said no (1/-2147483648)`** | | plays (Kino player, copied) |
| HEVC Main 10 | (the Kino player had already failed) | | no picture after 4 s, then `This TV can't show the picture` (a later change hands it back to the converted stream instead, not re-run) |

Slow and hostile links (addon source, Kino player, resume at 10:00, mp4 with its index at the end, 1.2 Mbps video):

| Fake TorBox | First picture | Requests | Reconnects |
|---|---|---|---|
| 3 Mbps per connection | 4.1 s | 5, one at a time | 0 |
| 3 Mbps, drops every 4 MB, one connection allowed | 6.5 s | 13 (4 dropped) | 0 seen by the player |
