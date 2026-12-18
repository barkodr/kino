// The video element's events.
import { $, ANDROID, TV, clock } from "../util.js";
import { ic } from "../icons.js";
import { pl } from "../state.js";
import { toast } from "../ui.js";
import { moreSources, pos, total, v, wakeUi } from "./core.js";
import { deviceCaps, liveUrl, nativeOk, vtRemember } from "./caps.js";
import { LOAD, loadHide, loadShow, spinner } from "./loader.js";
import { renderSubs } from "./tracks.js";
import { nativePlay } from "./native.js";
import { aheadNow, closePlayer, plog, saveProgress, sendEvent } from "./session.js";
import { playNext } from "./controls.js";
import { nextSource } from "./sources.js";
import { playFile, startHls } from "./play.js";
import { checkFake, checkIntro, checkUpNext, stillReset } from "./watch.js";

function drawTime() {
  const d = total(), p = pos();
  $("#tNow").textContent = clock(p);
  $("#tLeft").textContent = "-" + clock(d - p);
  if (!pl.dragging && d) {
    $("#scrubFill").style.width = `${(p / d) * 100}%`;
    $("#scrubKnob").style.left = `${(p / d) * 100}%`;
  }
  let bufEnd = 0;
  if (v.buffered.length) bufEnd = v.buffered.end(v.buffered.length - 1) + (pl.mode === "hls" ? pl.offset : 0);
  if (d) $("#scrubBuf").style.width = `${Math.min(100, (bufEnd / d) * 100)}%`;
  $("#scrub").setAttribute("aria-valuemax", Math.round(d));
  $("#scrub").setAttribute("aria-valuenow", Math.round(p));
  $("#scrub").setAttribute("aria-valuetext", `${clock(p)} of ${clock(d)}`);
  renderSubs();
  checkIntro();
  checkUpNext();
  checkFake();
}
// What happened with this play, once, five seconds into it: the file's video, direct or copied or converted (and why), frames shown and
// dropped, how long to the first picture. Goes to the Playback Problems card. With ?debug=1 (once per device, ?debug=0 ends it) a small box
// on the player shows the same, live
const DEBUG = (() => { try { const q = new URLSearchParams(location.search).get("debug"); if (q != null) localStorage.setItem("kino-debug", q === "1" ? "1" : "0"); return localStorage.getItem("kino-debug") === "1"; } catch (_) { return false; } })();
function webPlayInfo() {
  const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null, info = pl.info || {};
  return { engine: "web", mode: pl.mode === "hls" ? pl.decision || "copy" : pl.mode, why: pl.decisionWhy || undefined, codec: info.vdesc || (info.video && info.video.codec) || "",
    size: `${v.videoWidth}x${v.videoHeight}`, frames: q ? q.totalVideoFrames : null, dropped: q ? q.droppedVideoFrames : null,
    first_frame: pl.firstFrameAt && pl.openAt ? Math.round((pl.firstFrameAt - pl.openAt) / 100) / 10 : null, caps: (deviceCaps() || {}).src || "", app: ANDROID ? window.KinoAndroid.version() : undefined };
}
const playIcon = () => { $("#pPlay").innerHTML = ic(v.paused ? "play" : "pause"); $("#pPlay").setAttribute("aria-label", v.paused ? "Play" : "Pause"); };

export function start_player_events() {
  // An empty see through poster: the Android app's page draws a big grey play button on a video with no picture yet, it showed through the
  // loading screen as it faded in
  v.poster = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  v.addEventListener("timeupdate", drawTime);
  // When the picture last really moved on. Being stuck right now only counts while it hasnt, so a "waiting" that never got its "playing"
  // back (it happens after some seeks) cant add up to the keeps buffering card while the video is plainly playing
  v.addEventListener("timeupdate", () => {
    const t = v.currentTime;
    if (!v.paused && t > (pl.advT || 0) + 0.2) pl.advAt = Date.now();
    pl.advT = t;
  });
  v.addEventListener("progress", drawTime);
  v.addEventListener("playing", () => {
    if (!pl.info || pl.info.live) return;
    if (!pl.firstFrameAt) {
      pl.firstFrameAt = Date.now();
      if (typeof v.requestVideoFrameCallback === "function") v.requestVideoFrameCallback(() => { pl.firstFrameAt = Date.now(); });
    }
    const id = pl.info.id;
    setTimeout(() => { if (!pl.info || pl.info.id !== id || pl.infoLogged || pl.el.hidden) return; pl.infoLogged = true; plog("play_info", pl.firstFrameAt && pl.openAt ? (pl.firstFrameAt - pl.openAt) / 1000 : null, webPlayInfo()); }, 5000);
  });
  if (DEBUG) {
    const box = document.createElement("pre");
    box.className = "pl-debug";
    box.style.cssText = "position:absolute;top:8px;left:8px;z-index:9;margin:0;padding:6px 8px;font:12px/1.35 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,0.6);border-radius:6px;pointer-events:none;max-width:60vw;white-space:pre-wrap";
    pl.el.appendChild(box);
    setInterval(() => { if (pl.el.hidden || !pl.info) { box.textContent = ""; return; } const d = webPlayInfo(); box.textContent = Object.entries(d).filter(([, x]) => x != null && x !== "").map(([k, x]) => `${k}: ${x}`).join("\n"); }, 1000);
    window.kinoDebugPlay = (fid, o) => playFile(fid, o || {});
  }
  v.addEventListener("waiting", () => { if (!LOAD.on) spinner(true); if (!pl.bufStart) { pl.bufStart = Date.now(); pl.bufAhead = aheadNow(); } });
  v.addEventListener("playing", () => {
    // For the playback log: how long it took to start, and every stop to load with how much was ready when it happened
    if (pl.info && !pl.startLogged && pl.openAt) { pl.startLogged = true; plog("start", (Date.now() - pl.openAt) / 1000, { mode: pl.mode }); }
    else if (pl.bufStart && Date.now() - pl.bufStart >= 500) {
      const seek = Date.now() - (pl.lastSeek || 0) < 10000;
      plog(seek ? "seek_wait" : "stall", (Date.now() - pl.bufStart) / 1000, { mode: pl.mode, pos: Math.round(pos()), ahead: pl.bufAhead });
    }
    // How long that stall was, the buffering watch below adds them up. Stalls right after a seek dont count
    if (pl.bufStart && pl.playedAt && Date.now() - (pl.lastSeek || 0) > 10000 && Date.now() - pl.bufStart >= 1200) pl.stalls.push([Date.now(), Date.now() - pl.bufStart]);
    pl.bufStart = 0;
  });
  // A source that keeps stopping to load: three stops in a minute and a half (each over a second), or 15 seconds of waiting in that time, or 10
  // seconds stuck in one go. Asks to swap to the next source like the placeholder card does (in the corner), or just swaps with the setting on
  setInterval(() => {
    const info = pl.info;
    if (!info || pl.el.hidden || !info.stream) return;
    const now = Date.now();
    if (!pl.playedAt && pos() > 5 && !pl.v.paused) pl.playedAt = now;
    // Keep Waiting is final for this source: it never asks again until another source plays or the player is opened again
    if (!pl.playedAt || pl.stallDismissed || now - pl.stallAskedAt < 180000 || now - (pl.lastSeek || 0) < 10000 || !moreSources(info.id)) return;
    pl.stalls = pl.stalls.filter((x) => now - x[0] < 90000);
    const cur = pl.bufStart && !pl.v.paused && now - (pl.advAt || 0) > 1500 ? now - pl.bufStart : 0;
    // It has stopped being a problem: not stuck right now and the last stop was a while ago, the video is playing fine, so no card
    if (!cur && (!pl.stalls.length || now - pl.stalls[pl.stalls.length - 1][0] > 30000)) return;
    if (cur < 10000 && pl.stalls.reduce((a, x) => a + x[1], 0) + cur < 15000 && pl.stalls.length + (cur >= 1200 ? 1 : 0) < 3) return;
    pl.stallAskedAt = now;
    const at = pos();
    if (info.prefs && info.prefs.auto_next_source) { nextSource(info.id, at, "That source kept buffering"); return; }
    const box = $("#upNext");
    box.innerHTML = `<div class="un-body"><div class="lbl">Another source might play smoother</div><div class="nm">This Source Keeps Buffering</div>
      <div class="actions"><button class="btn primary small" id="stNext">Next Source</button><button class="btn secondary small" id="stKeep">Keep Waiting</button></div></div>`;
    box.hidden = false;
    $("#stNext").onclick = () => { box.hidden = true; nextSource(info.id, pos(), "Switched sources"); };
    $("#stKeep").onclick = () => { box.hidden = true; pl.stalls = []; pl.stallDismissed = true; };
    $("#stNext").focus();
    // Playing smoothly again for ten seconds: the card goes away by itself, it was only a bad patch
    const gone = setInterval(() => {
      if (box.hidden || !$("#stNext")) { clearInterval(gone); return; }
      if (!pl.v.paused && !pl.bufStart && Date.now() - (pl.advAt || 0) < 1500 && Date.now() - pl.stallAskedAt > 10000 && (!pl.stalls.length || Date.now() - pl.stalls[pl.stalls.length - 1][0] > 10000)) { box.hidden = true; clearInterval(gone); }
    }, 2000);
  }, 1000);
  // Sound but no picture: some TVs' web video plays the audio of a film and shows one frozen frame. Six seconds into a film the page looks at how many
  // pictures were really shown, and if there were none (or next to none) it hands the film over to the app's own player, from the same spot. Not for a
  // film that was sent to the web player on purpose (the app's player had failed on it), so it can't bounce back and forth
  // A picture this screen can't decode while the sound plays (HEVC 10 bit, Dolby Vision 5, AV1 on an older TV): four seconds of sound with no
  // picture size or no frames shown, and the server converts the picture instead (8 bit H.264), with one line on the loading screen. This title
  // (and others like it) go straight to the converted picture on this device after that
  v.addEventListener("playing", () => {
    clearTimeout(pl.picT);
    if (!pl.info || pl.info.live || pl.mode === "live" || pl.info.offline) return;
    const id = pl.info.id;
    pl.picT = setTimeout(() => {
      if (pl.el.hidden || v.paused || !pl.info || pl.info.id !== id) return;
      const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null, frames = q ? q.totalVideoFrames : -1;
      if (v.currentTime < 2 || !(v.videoWidth === 0 || frames === 0 || (frames > 0 && frames < 3))) return;
      const info = pl.info, canConv = !pl.vtTried && !pl.cookieless && (!info.stream || info.convert || !info.src);
      plog("no_picture", null, { why: `no picture after 4 s (${v.videoWidth}x${v.videoHeight}, ${frames} frames)`, mode: pl.mode === "hls" ? pl.decision || "copy" : "direct", codec: info.vdesc || (info.video && info.video.codec) || "" });
      if (canConv) {
        vtRemember(info);
        const tt = pl.title;
        loadShow(tt ? { background: tt.background, logo: tt.logo } : info.art, tt ? tt.name : info.show || info.name);
        startHls(pos(), { vt: true });
        return;
      }
      if (!nativeOk() || (pl.opts && pl.opts.web) || pl.switchedNative === id) return;
      pl.switchedNative = id;
      const at = pos(), o = { ...(pl.opts || {}), from: at, web: false };
      toast("No picture in the web player, switching to the Kino Player", 5000);
      closePlayer();
      nativePlay(id, o);
    }, 6000);
  });
  v.addEventListener("playing", () => {
    spinner(false); $("#pMsg").hidden = true; loadHide(); stillReset();
    if (pl.info && (!pl.evStarted || pl.evPaused)) { pl.evStarted = true; pl.evPaused = false; sendEvent("start"); }
  });
  v.addEventListener("canplay", () => spinner(false));
  v.addEventListener("play", () => {
    playIcon();
    // Pressing play on a live channel after a while goes to what's on now instead of carrying on from where it stopped
    if (pl.info && pl.info.live && pl.mode === "live" && (pl.liveStale || Date.now() - (pl.pausedAt || Date.now()) > 20000)) {
      pl.liveStale = false; pl.liveRetries = 0;
      if (pl.hls) { pl.hls.loadSource(liveUrl(pl.info.id)); pl.hls.startLoad(-1); }
      else { v.src = liveUrl(pl.info.id); v.play().catch(() => {}); }
    }
    // On a tv the focus has to stay on the controls, not drop to something else when the picture starts again
    if (TV && !pl.el.hidden && $("#pMsg").hidden) { const a = document.activeElement; if (!a || a === document.body || !pl.el.contains(a)) { const pp = $("#pPlay"); pp && pp.focus(); } }
  });
  if (ANDROID) {
    v.addEventListener("playing", () => window.KinoAndroid.setPlaying(true));
    ["pause", "ended", "emptied"].forEach((ev) => v.addEventListener(ev, () => window.KinoAndroid.setPlaying(false)));
  }
  v.addEventListener("play", () => { pl.hold = false; if (navigator.mediaSession) navigator.mediaSession.playbackState = "playing"; });
  // Locking the phone or leaving the app makes the system pause the video. It isn't a pause the person asked for, so it starts again
  // (the audio carries on in the background, and the lock screen controls are there for the rest)
  v.addEventListener("pause", () => {
    if (navigator.mediaSession) navigator.mediaSession.playbackState = v.ended ? "none" : "paused";
    if (document.hidden && !pl.hold && !v.ended && v.currentSrc && pl.info && !pl.info.live) setTimeout(() => { if (!pl.hold && v.paused && v.currentSrc) v.play().catch(() => {}); }, 200);
  });
  // The full screen player on an iPhone is the system's: leaving it pauses the video, so it carries on where it was
  v.addEventListener("webkitbeginfullscreen", () => { pl.fsPlaying = !v.paused; });
  v.addEventListener("webkitendfullscreen", () => {
    const was = pl.fsPlaying; pl.fsPlaying = false;
    setTimeout(() => { playIcon(); if (was && v.paused && v.currentSrc && !pl.hold) v.play().catch(() => {}); }, 250);
  });
  v.addEventListener("pause", () => {
    pl.pausedAt = Date.now();
    playIcon(); wakeUi();
    if (pl.info && pl.evStarted && !v.ended && v.currentSrc) { pl.evPaused = true; sendEvent("pause"); }
  });
  playIcon();
  v.addEventListener("ended", () => {
    if (pl.mode === "hls" && pos() < total() - 30) return;
    saveProgress();
    if (pl.info && pl.info.next && (!pl.info.prefs || pl.info.prefs.autoplay !== false)) {
      const n = pl.info.next;
      clearInterval(pl.upNextT);
      playNext(n);
      return;
    }
    closePlayer();
  });
}
