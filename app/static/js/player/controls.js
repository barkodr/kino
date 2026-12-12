// The control bar, scrubbing, keys.
import { $, $$, ANDROID, TV, clock, epLabel } from "../util.js";
import { ic } from "../icons.js";
import { S, hooks, pl } from "../state.js";
import { hideMenus, pos, total, v, wakeUi } from "./core.js";
import { LOAD, loadPhase, loadShow } from "./loader.js";
import { switchLive } from "../live_player.js";
import { playEpisode } from "./play2.js";
import { closePlayer, saveProgress, seekTo } from "./session.js";

// Library episodes play straight away, public domain episodes need their archive.org copy looked up first
// An addon episode has to have its sources found first. The loading screen goes up for it straight away over the one that just finished,
// the old picture used to sit there (with only a toast) till they came back, and the title went missing from the loading screen
export function playNext(n) {
  if (!n.video_id) return hooks.playFile(n.id, { title: pl.title, from: 0 });
  const t = pl.title, art = t ? { background: t.background, logo: t.logo } : pl.info && pl.info.art;
  pl.hold = true; pl.v.pause();
  loadShow(art, t ? t.name : (pl.info && (pl.info.show || pl.info.name)) || "");
  loadPhase(1, `Finding ${epLabel(n.season, n.episode)}`);
  const tok = S.PLAY_N;
  return playEpisode(n.video_id, n, "series", { title: t, chain: true, tok }).then((ok) => { if (ok === false && tok === S.PLAY_N) closePlayer(); });
}

export const toggle = () => (v.paused ? v.play().catch(() => {}) : (pl.hold = true, v.pause()));
const menuBtn = (btn, menu) => ($(btn).onclick = (e) => { e.stopPropagation(); const m = $(menu); const was = m.hidden; hideMenus(); m.hidden = !was; });

// scrubbing
const scrub = $("#scrub");
const frac = (e) => { const r = scrub.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };

// Holding left or right on a tv remote speeds up the longer it is held (10s, then 30s, 60s and 2 minutes at a time), same as the app. A mouse or keyboard
// keeps the plain 10 seconds
const seekStep = (dir) => {
  if (!TV) return dir * 10;
  const now = performance.now();
  pl.seekN = now - (pl.seekAt || 0) < 600 ? (pl.seekN || 0) + 1 : 0;
  pl.seekAt = now;
  return dir * 10 * (pl.seekN < 3 ? 1 : pl.seekN < 8 ? 3 : pl.seekN < 16 ? 6 : 12);
};

export function start_player_controls() {
  v.addEventListener("error", () => {
    if (pl.mode === "direct" && pl.info && !pl.info.stream) hooks.startHls(pos());  // If direct play fails the server converts it instead
  });
  $("#pPlay").onclick = toggle;
  $("#pBack").onclick = () => (pl.info && pl.info.live ? switchLive(-1) : seekTo(pos() - 10));
  $("#pFwd").onclick = () => (pl.info && pl.info.live ? switchLive(1) : seekTo(pos() + 10));
  $("#pClose").onclick = () => closePlayer();
  $("#plClose").innerHTML = ic("close");
  if (ANDROID && TV) $("#plClose").hidden = true;  // the remote has Back
  $("#plClose").onclick = () => closePlayer();
  $("#skipIntro").onclick = () => { if (pl.info && pl.info.intro) { pl.introSkipped = true; seekTo(pl.info.intro.end); $("#skipIntro").hidden = true; } };
  $("#pFull").onclick = () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (pl.el.requestFullscreen) return pl.el.requestFullscreen();
    if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();  // iPhone only does fullscreen on the video itself
  };
  document.addEventListener("fullscreenchange", () => ($("#pFull").innerHTML = ic(document.fullscreenElement ? "exitfull" : "full")));
  $("#pMute").onclick = () => { v.muted = !v.muted; $("#pMute").innerHTML = ic(v.muted ? "mute" : "vol"); };
  $("#pVol").oninput = (e) => { v.volume = Number(e.target.value); v.muted = v.volume === 0; $("#pMute").innerHTML = ic(v.muted ? "mute" : "vol"); };
  menuBtn("#pAudio", "#mAudio"); menuBtn("#pSubs", "#mSubs"); menuBtn("#pSpeed", "#mSpeed"); menuBtn("#pSources", "#mSources"); menuBtn("#pAdminIntro", "#mIntro");
  $("#pAdminIntro").innerHTML = ic("flag");
  // A touch while the controls are faded only wakes them, the pause comes from the next tap (wakeUi runs on pointerdown so this has to look first)
  pl.el.addEventListener("pointerdown", (e) => { pl.wakeTap = e.pointerType === "touch" && pl.el.classList.contains("idle"); }, true);
  pl.el.addEventListener("click", (e) => {
    if (!e.target.closest(".menu-wrap")) hideMenus();
    const woke = pl.wakeTap; pl.wakeTap = false;
    if (!woke && (e.target === v || e.target.id === "playerUi")) toggle();
  });
  v.addEventListener("dblclick", () => $("#pFull").click());
  scrub.addEventListener("pointerdown", (e) => {
    pl.dragging = true; scrub.classList.add("drag"); scrub.setPointerCapture(e.pointerId);
    const f = frac(e); $("#scrubFill").style.width = $("#scrubKnob").style.left = `${f * 100}%`;
  });
  scrub.addEventListener("pointermove", (e) => {
    const f = frac(e), tip = $("#scrubTip");
    tip.hidden = false; tip.style.left = `${f * 100}%`; tip.textContent = clock(f * total());
    if (pl.dragging) $("#scrubFill").style.width = $("#scrubKnob").style.left = `${f * 100}%`;
  });
  scrub.addEventListener("pointerleave", () => ($("#scrubTip").hidden = true));
  scrub.addEventListener("pointerup", (e) => {
    if (!pl.dragging) return;
    pl.dragging = false; scrub.classList.remove("drag");
    seekTo(frac(e) * total());
  });
  scrub.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { seekTo(pos() - 10); e.preventDefault(); }
    if (e.key === "ArrowRight") { seekTo(pos() + 10); e.preventDefault(); }
  });
  ["mousemove", "pointerdown", "keydown"].forEach((ev) => pl.el.addEventListener(ev, wakeUi));

  document.addEventListener("keydown", (e) => {
    if (pl.el.hidden || e.target.tagName === "INPUT" || S.sheetClose) return;
    // While the loading screen is up only Escape does anything, the shortcuts would act on controls that arent there yet
    if (LOAD.on && e.key !== "Escape") return;
    // The bar hidden (docs/player-spec.md, Remote and keyboard): Select, Enter and Space are Play and Pause and the bar comes up on Play, Up and Down bring
    // the bar up on Play, Left and Right already seek and the bar comes up on the timeline. A focus left on a button in the hidden bar must not take the key
    const hidden = pl.el.classList.contains("idle") && $$(".player .menu").every((m) => m.hidden) && $("#pMsg").hidden && !$(".up-next:not([hidden]) :focus, #skipIntro:focus");
    const onControl = TV && !hidden && e.target.closest && e.target.closest(".player-row, .menu, .up-next, .player-top, .skip-intro");
    if (hidden && !(pl.info && pl.info.live)) {
      if (e.key === "Enter" && !e.repeat) { e.preventDefault(); toggle(); wakeUi(); if (TV) $("#pPlay").focus({ preventScroll: true }); return; }
      if (TV && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); wakeUi(); $("#pPlay").focus({ preventScroll: true }); return; }
      if (TV && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); seekTo(pos() + seekStep(e.key === "ArrowLeft" ? -1 : 1)); wakeUi(); scrub.focus({ preventScroll: true }); return; }
    }
    if ((e.key === " " || e.key === "k") && !onControl) { e.preventDefault(); toggle(); }
    else if (pl.info && pl.info.live && ["PageUp", "PageDown", "ChannelUp", "ChannelDown"].includes(e.key)) { e.preventDefault(); switchLive(e.key === "PageUp" || e.key === "ChannelUp" ? -1 : 1); }
    // Live tv: left and right flick between channels and they are the only keys that do, up and down used to change channel
    // when the buttons were hiden which kept happening by acident
    else if (pl.info && pl.info.live && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !onControl) { e.preventDefault(); switchLive(e.key === "ArrowLeft" ? -1 : 1); }
    else if (e.key === "ArrowLeft" && e.target !== scrub && !onControl) seekTo(pos() + seekStep(-1));
    else if (e.key === "ArrowRight" && e.target !== scrub && !onControl) seekTo(pos() + seekStep(1));
    else if (e.key === "j" && !(pl.info && pl.info.live)) seekTo(pos() - 10);
    else if (e.key === "l" && !(pl.info && pl.info.live)) seekTo(pos() + 10);
    else if (e.key === "c" && !$("#pSubs").hidden && $("#pSubs").offsetParent) $("#pSubs").click();
    else if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && total() && !(pl.info && pl.info.live)) seekTo(total() * Number(e.key) / 10);
    else if (e.key === "f") $("#pFull").click();
    else if (e.key === "m") $("#pMute").click();
    else if (e.key === "s" && !$("#skipIntro").hidden) $("#skipIntro").click();
    else if (e.key === "Escape" && !document.fullscreenElement) {
      // An open menu closes first, then the player closes (the app's player does the same: Back never just hides the bar)
      if ($$(".player .menu").some((m) => !m.hidden)) hideMenus();
      else closePlayer();
    }
  });
  window.addEventListener("pagehide", () => saveProgress(true));
  // A phone putting the page away doesnt always fire pagehide, so the place is saved when it goes into the background too
  document.addEventListener("visibilitychange", () => { if (document.hidden && pl.info && !pl.el.hidden) saveProgress(true); });
}
