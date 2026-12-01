# Sound but no picture, and the Android player buffering

Reported on Android (app 5.3): a video plays its sound over a black screen. Switching to the Android player then sits on `Direct play`,
buffering, then `Reconnecting`, then buffering again, for a long time. Fixed in app 5.4 and the server and page that ship with it.
Code references are to `app/app.py`, `app/static/app.js` and `android/app/src/main/java/page/reece/kino/`.

## What was going on

1. **The Kino player plays the sound alone when the device has no decoder for the picture.** ExoPlayer's track selector drops a video
   track it has no decoder for at all (HEVC 10 bit on many sticks, Dolby Vision profile 5 without a DV decoder, AV1 on TVs from before
   2021, MPEG-2) and plays the audio track on its own, with no error. Reproduced on the emulator with an MPEG-2 file (the `gtv` image has
   no MPEG-2 decoder): sound playing, the screen black.
2. **The safety net did not help for addon sources.** `noPicture` (7 s after playing with no frame) only converted Library files and TorBox
   copies. An addon's own source (Torrentio and TorBox through it, most plays) had no server conversion at all (`/api/play` answered 400
   "That stream plays directly") so it moved to the next source when there was one, and otherwise stayed black.
3. **The converted stream copied the same picture.** `/api/play` copied H.264, HEVC, AV1 and VP9 into the stream (`-c:v copy`) and only
   asked one question (does the device have *any* HEVC decoder). So a no-picture fallback for HEVC Main 10, H.264 High 10, Dolby Vision 5
   or AV1 got the very same undecodable picture again.
4. **The page and the app said "it plays" too early.** The web player's codec check asks for H.264 High and HEVC Main only, never for the
   10 bit profiles. The Kino player calls `loaded()` (the "first frame" log line and the page's event) on `onPlaying`, also when no frame
   was ever drawn, so the start looked successful.
5. **The Android player retried a decode failure as if it were a network problem.** After a while of sound only, the picture had been
   "up" (`started`) and `playedAt` was set. Switching to the Android player opened the file again (`Direct play with the Android player`,
   then `buffering` while MediaPlayer read and prepared the whole thing), the decoder failed, and `onError` treated it like a dropped
   connection: `Reconnecting`, open again, buffer again, twice, then an error box. That is the "buffering, reconnecting, buffering, takes a
   while" loop. The cause is the same picture the device can't decode, not the connection.

What could not be proven here: which file and which device Reece saw it with. The emulator decodes more than a TV (its `goldfish`
decoders hand H.264, HEVC and VP9, 10 bit included, to the Mac), so the 10 bit cases play on it. The no-decoder case was reproduced with
MPEG-2 and checked on the code path that every no-decoder case takes.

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
- **The Android player** gets the same: a decode failure or no picture hands over to the Kino player's converted stream instead of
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
