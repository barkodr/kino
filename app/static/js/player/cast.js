// Casting and AirPlay.
import { $, TV, clock } from "../util.js";
import { ic } from "../icons.js";
import { hooks, kidsMode, pl } from "../state.js";
import { toast } from "../ui.js";
import { api } from "../api.js";
import { pos } from "./core.js";
import { chrome } from "../sidebar.js";
import { closePlayer } from "./session.js";


// A link VLC (or any outside player) can open without this page's login: signed, runs out after 6 hours and only works from this network address.
// Paste it into VLC under Media, Open Network Stream. Works for Library files and for the addon sources
export async function copyVlcLink(id) {
  let url;
  try { url = location.origin + (await api(`/api/extlink/${encodeURIComponent(id)}`, {})).url; }
  catch (e) { toast(e.message || "Couldn't make a link for that", 5000); return; }
  try { await navigator.clipboard.writeText(url); toast("Link copied, paste it into VLC. It works for 6 hours from this network", 5000); }
  catch (_) { prompt("Copy this link and paste it into VLC (Media, Open Network Stream)", url); }
}

// ---- casting to a TV or speaker (Chromecast, Google TV and anything else that works with Google Cast), in Chrome and Edge
// The video goes to the TV as its own converted stream with a signed link, so the TV needs no login. While casting this page is the remote control:
// a bar with play and pause, 10 seconds back and on, a position slider and Stop. A jump starts a new stream at that spot, and what is watched is saved
const CAST = { ready: false, loading: false, waiters: [], fid: null, sid: null, offset: 0, dur: 0, meta: {}, info: null, audio: 0, timer: null };
const castOk = () => !TV && !window.KinoAndroid && /Chrome\/|Edg\//.test(navigator.userAgent) && !/CriOS|OPR\//.test(navigator.userAgent);
export function castEnsure(then) {
  // Google's sender script is only loaded once someone opens a title or the player, and only in a browser that can use it
  if (!castOk()) return;
  if (CAST.ready) { if (then) then(); return; }
  if (then) CAST.waiters.push(then);
  if (CAST.loading) return;
  CAST.loading = true;
  window.__onGCastApiAvailable = (ok) => { if (ok) castInit(); };
  const sc = document.createElement("script");
  sc.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
  sc.async = true;
  sc.onerror = () => { CAST.loading = false; };
  document.head.appendChild(sc);
}
function castInit() {
  try {
    const ctx = cast.framework.CastContext.getInstance();
    ctx.setOptions({ receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
    CAST.player = new cast.framework.RemotePlayer();
    CAST.ctl = new cast.framework.RemotePlayerController(CAST.player);
    CAST.ctl.addEventListener(cast.framework.RemotePlayerEventType.ANY_CHANGE, castSync);
    ctx.addEventListener(cast.framework.CastContextEventType.SESSION_STATE_CHANGED, (e) => { if (e.sessionState === cast.framework.SessionState.SESSION_ENDED) castEnded(); });
    CAST.ready = true;
    CAST.waiters.splice(0).forEach((f) => { try { f(); } catch (_) {} });
  } catch (e) { CAST.loading = false; console.warn("Cast isn't available:", e && e.message); }
}
const castPos = () => Math.max(0, CAST.offset + ((CAST.player && CAST.player.currentTime) || 0));
function castBar() {
  let bar = $("#castBar");
  if (bar) return bar;
  bar = document.createElement("div");
  bar.id = "castBar"; bar.className = "castbar glass"; bar.hidden = true; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Casting");
  bar.innerHTML = `<div class="cb-top"><div class="cb-text"><b id="cbTitle"></b><span id="cbSub"></span></div><button class="btn secondary small" id="cbStop">Stop Casting</button></div>
      <div class="cb-seek"><span id="cbPos">0:00</span><input type="range" id="cbSeek" min="0" max="1000" value="0" aria-label="Position"><span id="cbDur">0:00</span></div>
      <div class="cb-btns"><button class="btn secondary small" id="cbBack" aria-label="Back 10 seconds">−10s</button><button class="btn primary small" id="cbPlay">Pause</button><button class="btn secondary small" id="cbFwd" aria-label="Forward 10 seconds">+10s</button></div>`;
  document.body.appendChild(bar);
  $("#cbPlay").onclick = () => CAST.ctl && CAST.ctl.playOrPause();
  $("#cbBack").onclick = () => castSeek(castPos() - 10);
  $("#cbFwd").onclick = () => castSeek(castPos() + 10);
  $("#cbSeek").onchange = (e) => castSeek((Number(e.target.value) / 1000) * (CAST.dur || 0));
  $("#cbSeek").oninput = (e) => { CAST.drag = true; $("#cbPos").textContent = clock((Number(e.target.value) / 1000) * (CAST.dur || 0)); };
  $("#cbStop").onclick = () => { try { cast.framework.CastContext.getInstance().endCurrentSession(true); } catch (_) {} castEnded(); };
  return bar;
}
function castSync() {
  const bar = castBar();
  const ctx = window.cast && cast.framework ? cast.framework.CastContext.getInstance() : null, ses = ctx && ctx.getCurrentSession();
  if (!CAST.fid || !ses) { bar.hidden = true; return; }
  const dev = (ses.getCastDevice && ses.getCastDevice().friendlyName) || "the TV";
  bar.hidden = false;
  $("#cbTitle").textContent = CAST.meta.title || "Casting";
  $("#cbSub").textContent = `${CAST.loadingNow ? "Getting it ready for " : "Casting to "}${dev}${CAST.meta.sub ? ` · ${CAST.meta.sub}` : ""}`;
  const pos = castPos();
  if (!CAST.drag) { $("#cbPos").textContent = clock(pos); $("#cbSeek").value = CAST.dur ? Math.min(1000, Math.round((pos / CAST.dur) * 1000)) : 0; }
  $("#cbDur").textContent = clock(CAST.dur);
  $("#cbPlay").textContent = CAST.player && CAST.player.isPaused ? "Play" : "Pause";
}
export async function castStart(fid, start, meta, onGo) {
  let ses = null;
  try {
    const ctx = cast.framework.CastContext.getInstance();
    await ctx.requestSession();
    ses = ctx.getCurrentSession();
  } catch (e) { if (e && e !== "cancel") toast("Couldn't connect to that TV"); return; }
  if (!ses) return;
  if (onGo) onGo();
  CAST.meta = meta || {};
  CAST.info = null;
  await castLoad(fid, start);
}
async function castLoad(fid, start) {
  const ses = cast.framework.CastContext.getInstance().getCurrentSession();
  if (!ses) return;
  CAST.fid = fid; CAST.loadingNow = true; castSync();
  try {
    CAST.info = CAST.info && CAST.info.id === fid ? CAST.info : await api(`/api/file/${fid}`);
    const r = await api(`/api/cast/${fid}`, { t: Math.max(0, start || 0), audio: CAST.audio || 0, hevc: false });
    CAST.sid = r.sid; CAST.offset = r.offset || start || 0; CAST.dur = CAST.info.duration || 0;
    const mi = new chrome.cast.media.MediaInfo(location.origin + r.url, "application/x-mpegURL");
    mi.streamType = chrome.cast.media.StreamType.BUFFERED;
    mi.hlsSegmentFormat = chrome.cast.media.HlsSegmentFormat.FMP4;
    mi.hlsVideoSegmentFormat = chrome.cast.media.HlsVideoSegmentFormat.FMP4;
    mi.metadata = new chrome.cast.media.GenericMediaMetadata();
    mi.metadata.title = CAST.meta.title || CAST.info.name || "Kino";
    if (CAST.meta.sub) mi.metadata.subtitle = CAST.meta.sub;
    if (CAST.meta.poster && /^https:/.test(CAST.meta.poster)) mi.metadata.images = [new chrome.cast.Image(CAST.meta.poster)];
    const rq = new chrome.cast.media.LoadRequest(mi);
    rq.autoplay = true;
    const err = await ses.loadMedia(rq);
    if (err) throw new Error("The TV couldn't play that");
    clearInterval(CAST.timer);
    CAST.timer = setInterval(castSave, 10000);  // what is watched is saved, and it keeps the stream going while the TV is paused
  } catch (e) {
    toast((e && e.message) || "Casting didn't start", 5000);
    CAST.fid = null;
  }
  CAST.loadingNow = false; castSync();
}
function castSeek(t) {
  CAST.drag = false;
  if (!CAST.fid) return;
  castLoad(CAST.fid, Math.max(0, Math.min(t, (CAST.dur || t) - 5)));
}
function castSave() {
  if (!CAST.fid || !CAST.player || !CAST.player.isConnected) return;
  api("/api/progress", { file_id: CAST.fid, pos: castPos(), dur: CAST.dur }).catch(() => {});
}
function castEnded() {
  clearInterval(CAST.timer);
  if (CAST.fid && CAST.player) castSave();
  if (CAST.sid) api(`/api/play/${CAST.sid}/stop`, {}).catch(() => {});
  CAST.fid = CAST.sid = null;
  const bar = $("#castBar"); if (bar) bar.hidden = true;
}

export function setupDeviceButtons() {
  // Only shows AirPlay and picture in picture when this device can actualy do them
  const air = $("#pAir"), pip = $("#pPip"), cst = $("#pCast"), vlc = $("#pVlc");
  // Copy link for VLC, in the web and desktop player (a TV remote can't paste, the app's own player has its own menu)
  vlc.innerHTML = ic("link");
  vlc.hidden = !!(TV || !pl.info || pl.info.live || pl.info.recording || kidsMode());
  vlc.onclick = () => { if (pl.info && pl.info.id) copyVlcLink(pl.info.id); };
  air.hidden = true;
  cst.hidden = true;
  cst.innerHTML = ic("cast");
  castEnsure(() => { cst.hidden = !!(pl.info && (pl.info.live || pl.info.recording)); });
  cst.onclick = () => {
    const i = pl.info;
    if (!i || !CAST.ready) return;
    // The player only closes once a TV is picked, so backing out of the list leaves the film playing
    castStart(i.id, pos(), { title: i.show || i.name, sub: i.season ? `Season ${i.season}, episode ${i.episode}` : "", poster: i.art && i.art.poster }, () => { pl.v.pause(); closePlayer(); });
  };
  if (window.WebKitPlaybackTargetAvailabilityEvent) {
    pl.v.addEventListener("webkitplaybacktargetavailabilitychanged", (e) => { air.hidden = e.availability !== "available"; });
    // An Apple TV fetches the video itself, without this page's login, so before the list of screens opens the film gets a stream with a signed link
    pl.v.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", async () => {
      if (!pl.v.webkitCurrentPlaybackTargetIsWireless) { pl.cookieless = false; return; }
      // Picking a screen is when the film gets a stream with a signed link (restarting it before the list opened broke picking a speaker)
      try { if (pl.info && !pl.info.live && !pl.cookieless && (pl.mode === "hls" || pl.mode === "direct")) { pl.cookieless = true; await hooks.startHls(pos()); } } catch (_) {}
    });
    air.onclick = () => { if (pl.v.webkitShowPlaybackTargetPicker) pl.v.webkitShowPlaybackTargetPicker(); };
  }
  const canPip = (document.pictureInPictureEnabled && !pl.v.disablePictureInPicture) || (pl.v.webkitSupportsPresentationMode && pl.v.webkitSupportsPresentationMode("picture-in-picture"));
  pip.hidden = !canPip;
  pip.onclick = async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (pl.v.requestPictureInPicture) await pl.v.requestPictureInPicture();
      else pl.v.webkitSetPresentationMode("picture-in-picture");
    } catch (_) { toast("Picture in picture isn't available right now"); }
  };
}