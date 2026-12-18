// Playback log, progress saving, closing the player.
import { $, epLabel, img, nice } from "../util.js";
import { ic } from "../icons.js";
import { ME, S, hooks, pl } from "../state.js";
import { api } from "../api.js";
import { STILL, pos, total } from "./core.js";
import { refocus } from "../focus.js";
import { LOAD, START, loadHide, prepCancel, spinner, stopWatch } from "./loader.js";
import { renderSubs } from "./tracks.js";
import { liveBackFocus } from "../live_player.js";


// Playback log. Stalls, slow starts and slow pieces go to the server in small batches (every 30 seconds and when the player
// closes) so the admin can see when and why things buffer. Nothing per frame, at most 200 waiting, nothing but the video's id
const PLOG = [];
export function plog(kind, secs, data) {
  if (!pl.info || pl.info.live || pl.info.offline || PLOG.length >= 200) return;
  PLOG.push({ kind, media: pl.info.id, secs: secs == null ? null : Math.round(secs * 100) / 100, data: data || null, t: Date.now() });
}
function plogFlush(leaving) {
  if (!PLOG.length || S.OFFLINE) return;
  const now = Date.now(), events = PLOG.splice(0, 50).map((e) => ({ ...e, ago: (now - e.t) / 1000 }));
  try {
    fetch("/api/playlog", { method: "POST", keepalive: !!leaving, credentials: "same-origin", headers: { "X-Kino": "1", "Content-Type": "application/json" }, body: JSON.stringify({ events }) }).catch(() => {});
  } catch (_) {}
}
export function aheadNow() {
  const v = pl.v, t = v.currentTime;
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t + 0.5 && v.buffered.end(i) > t) return Math.round((v.buffered.end(i) - t) * 10) / 10;
  return 0;
}

// Starts the converted stream again from where you are, a few times in a couple of minutes before giving up and saying so
export function hlsRestart() {
  if (!pl.info || pl.info.live || pl.mode !== "hls") return false;
  const now = Date.now();
  pl.hlsRestarts = (pl.hlsRestarts || []).filter((t) => now - t < 120000);
  if (pl.hlsRestarts.length >= 3) return false;
  pl.hlsRestarts.push(now);
  const at = pos(), my = S.PLAY_N;
  plog("hls_restart", null, { pos: Math.round(at), n: pl.hlsRestarts.length });
  if (pl.hls) { pl.hls.destroy(); pl.hls = null; }
  if (!LOAD.on) spinner(true);
  setTimeout(() => { if (my === S.PLAY_N && pl.info) hooks.startHls(at); }, 800 * pl.hlsRestarts.length);
  return true;
}

export function seekTo(target) {
  if (pl.info && pl.info.live) return;
  pl.lastSeek = Date.now();
  target = Math.max(0, Math.min(target, total() - 1));
  if (pl.mode === "direct") { pl.v.currentTime = target; return; }
  const rel = target - pl.offset;
  const se = pl.v.seekable.length ? pl.v.seekable.end(pl.v.seekable.length - 1) : 0;
  // Inside what the server already made we just jump there, further ahead it restarts the stream from that point
  if (rel >= 0 && rel < se - 2) pl.v.currentTime = rel;
  else hooks.startHls(target);
  renderSubs(true);
}

// The last save that went out, closing the player waits for it before the page redraws (it redrew from before the save and showed the old place)
let SAVE_P = Promise.resolve();
export function saveProgress(leaving) {
  if (!pl.info || pl.info.live || pl.info.recording || !total()) return;
  const at = pl.info.done ? total() : pos(), body = { file_id: pl.info.id, pos: at, dur: total() };
  // A download keeps where you got to on the device and sends it to the server when there is a connection
  if (pl.info.offline) { SAVE_P = KinoOffline.savePos(pl.info.id, at, total()).then(() => { if (navigator.onLine && !S.OFFLINE) KinoOffline.syncPositions(); }).catch(() => {}); return; }
  if (leaving === true) {
    // The page is going away (reload, closing the tab, the app going to the background). A normal request gets cut off then, so it goes as a
    // keepalive one and is also kept for the next start of the page to send first, before it asks where anything is up to
    try { sessionStorage.setItem("kino-pos", JSON.stringify({ ...body, at: Date.now() })); } catch (_) {}
    try { fetch("/api/progress", { method: "POST", keepalive: true, credentials: "same-origin", headers: { "X-Kino": "1", "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {}); } catch (_) {}
    return;
  }
  SAVE_P = api("/api/progress", body).catch(() => {});
  try { sessionStorage.removeItem("kino-pos"); } catch (_) {}  // a newer place than the one kept for a reload
}

// Tells tracking addons what's playing, only when the profile has turned that on
export function sendEvent(action) {
  if (!pl.info || pl.info.live || pl.info.recording || pl.info.offline || !ME.profile || !ME.profile.prefs || !ME.profile.prefs.share_events) return;
  api("/api/event", { file_id: pl.info.id, action, pos: pos(), dur: total() }).catch(() => {});
}

// What the lock screen, Control Centre and AirPlay show for what's playing, and what their buttons do
export function nowPlaying(info, t) {
  const ms = navigator.mediaSession;
  if (!ms || !window.MediaMetadata) return;
  const abs = (u) => { try { return new URL(u, location.href).href; } catch (_) { return u; } };
  const art = info.art || {}, pic = art.poster || art.background || (t && (t.poster || t.background));
  const show = info.show || (t && t.name) || info.name;
  const ep = info.season != null ? [epLabel(info.season, info.episode), nice(info.ep_name || "")].filter(Boolean).join(" ") : "";
  try {
    ms.metadata = new MediaMetadata({ title: ep ? (nice(info.ep_name || "") || ep) : show, artist: ep ? show : "", album: ep ? epLabel(info.season, info.episode) : "Kino",
      artwork: pic ? [{ src: abs(img(pic, 0, 512)), sizes: "512x512" }, { src: abs(img(pic, 0, 256)), sizes: "256x256" }] : [] });
    const h = (a, f) => { try { ms.setActionHandler(a, f); } catch (_) {} };
    h("play", () => pl.v.play().catch(() => {}));
    h("pause", () => { pl.hold = true; pl.v.pause(); });
    h("seekbackward", (d) => seekTo(pos() - ((d && d.seekOffset) || 10)));
    h("seekforward", (d) => seekTo(pos() + ((d && d.seekOffset) || 10)));
    h("seekto", (d) => { if (d && d.seekTime != null) seekTo(d.seekTime); });
    h("nexttrack", info.next && !info.live ? () => hooks.playNext(info.next) : null);
  } catch (_) {}
}
let msAt = 0;

export function closePlayer(keepOpen, keepLoading) {
  const wasOpen = !pl.el.hidden;
  plogFlush(true);
  if (pl.info) { saveProgress(); if (pl.evStarted) sendEvent("stop"); pl.evStarted = false; }
  clearInterval(pl.saveT);
  clearInterval(pl.upNextT);
  if (pl.hls) { pl.hls.destroy(); pl.hls = null; }
  if (pl.sid) { api(`/api/play/${pl.sid}/stop`, {}).catch(() => {}); pl.sid = null; }
  if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
  pl.hold = true;
  pl.v.pause();
  pl.v.removeAttribute("src");
  pl.v.load();
  pl.info = null; pl.mode = null;
  if (navigator.mediaSession) { try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = "none"; } catch (_) {} }
  const wasLive = pl.el.classList.contains("live");
  const lastLive = wasLive && S.LIVE_NOW && S.LIVE_NOW.list[S.LIVE_NOW.i] ? S.LIVE_NOW.list[S.LIVE_NOW.i].id : null;
  if (wasLive) {
    pl.el.classList.remove("live"); S.LIVE_NOW = null;
    $("#pBack").innerHTML = ic("back10"); $("#pBack").setAttribute("aria-label", "Back 10 seconds"); $("#pBack").title = "Back 10 Seconds";
    $("#pFwd").innerHTML = ic("fwd10"); $("#pFwd").setAttribute("aria-label", "Forward 10 seconds"); $("#pFwd").title = "Forward 10 Seconds";
  }
  if (!keepOpen) {
    // Closed on purpose: a source that was waiting its turn in the skip chain must not open the player again (it did, dragging you back in)
    S.PLAY_N++;
    if (S.SOURCES && S.SOURCES.timer) { clearTimeout(S.SOURCES.timer); S.SOURCES.timer = null; }
    // Back on a loading screen: nothing that was on its way starts later
    stopWatch(); S.NATIVE_BUSY = 0;
    prepCancel();
    try { if (!S.NATIVE) sessionStorage.removeItem("kino-native"); } catch (_) {}
    // Back on the loading screen (or on its message): the remote goes back to the card the press came from
    const fk = START.focus;
    START.focus = null;
    if (fk && wasOpen) setTimeout(() => refocus(fk), 60);
  }
  if (!keepLoading) loadHide();  // moving along the sources list keeps the loading screen up instead of fading it out and back in
  $("#pStill").hidden = true; clearTimeout(STILL.t);
  if (!keepOpen && wasOpen) {
    pl.el.hidden = true;
    document.body.style.overflow = "";
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    // Redraws the page behind so resume bars and watched ticks are up to date
    if (ME.profile && (location.hash.startsWith("#/title/") || location.hash.startsWith("#/discover/") || location.hash === "#/home" || !location.hash)) {
      const saved = Promise.race([SAVE_P, new Promise((r) => setTimeout(r, 3000))]);
      setTimeout(() => saved.then(() => { if (pl.el.hidden) hooks.softRoute(); }), 400);
    }
    if (wasLive) setTimeout(() => liveBackFocus(lastLive), 60);
  }
}

export function start_player_session() {
  setInterval(() => plogFlush(false), 30000);
  document.addEventListener("timeupdate", (e) => {
    if (e.target !== pl.v || !navigator.mediaSession || !navigator.mediaSession.setPositionState || Date.now() - msAt < 4000) return;
    msAt = Date.now();
    const d = total();
    try { if (d > 0 && !(pl.info && pl.info.live)) navigator.mediaSession.setPositionState({ duration: d, position: Math.min(d, Math.max(0, pos())), playbackRate: pl.v.playbackRate || 1 }); } catch (_) {}
  }, true);
}
