// The player's DOM handle (pl), position and length, the hls.js loader.
import { $, $$, ANDROID, TV } from "../util.js";
import { ic } from "../icons.js";
import { S, pl } from "../state.js";


// hls.js is big and only the player needs it, so it gets fetched the first time something plays (once, then its cached)
let HLS_P = null;
export const loadHls = () => {
  if (window.Hls) return Promise.resolve();
  if (HLS_P) return HLS_P;
  return (HLS_P = new Promise((ok, no) => {
    const sc = document.createElement("script");
    sc.src = "/static/hls.min.js";
    sc.onload = () => ok();
    sc.onerror = () => { HLS_P = null; sc.remove(); no(new Error("Couldn't load the video player")); };
    document.head.appendChild(sc);
  }));
};
// The ones the server found dead (no answer, an error, not a video) stay out of the list the player moves through by itself, unless nothing else is left
// German and French sources (alt) are only used when they were picked: the automatic moves (the next source, the best one) never go to them. When one
// was picked the list is the sources in its own language, so a failure moves on to another German or French one
export const LANG_NAME = { en: "English", de: "German", fr: "French" };
export const liveSources = (list0) => { const list = list0.filter((x) => !x.alt).length ? list0.filter((x) => !x.alt || list0.every((y) => y.alt)) : list0; const ok = list.filter((x) => x.health !== "dead" && !(x.suspect && x.suspect.length) && !x.slow); return ok.length ? ok : list.filter((x) => x.health !== "dead").length ? list.filter((x) => x.health !== "dead") : list; };
export const moreSources = (fid) => !!(S.SOURCES && S.SOURCES.list.some((x) => x.id !== fid && !S.SOURCES.tried.has(x.id)));

export const pos = () => (pl.mode === "hls" ? pl.offset + pl.v.currentTime : pl.v.currentTime);
export const total = () => (pl.info && pl.info.duration) || pl.v.duration || 0;
export const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

// Live channels and recordings have no subtitle, audio track or speed menus to show, so the buttons stay out of the way
export function liveChrome() { ["#pSubs", "#pAudio", "#pSpeed"].forEach((b) => ($(b).hidden = true)); hideMenus(); }
export const hideMenus = () => $$(".player .menu").forEach((m) => (m.hidden = true));

// Are you still watching: after the profile's set time with nobody touching anything it pauses and asks, so a
// show doesnt autoplay all night to an empty room. Off unless the profile turns it on in Settings
export const STILL = { t: null };

// controls
export const v = pl.v;

export function wakeUi() {
  pl.el.classList.remove("idle");
  clearTimeout(pl.idleT);
  pl.idleT = setTimeout(() => { if (!v.paused && !pl.dragging && $$(".player .menu").every((m) => m.hidden)) pl.el.classList.add("idle"); }, 3000);
}

export function start_player_core() {
  $("#pClose").innerHTML = ic("close");
  if (ANDROID && TV) $("#pClose").hidden = true;
  $("#pBack").innerHTML = ic("back10");
  $("#pFwd").innerHTML = ic("fwd10");
  $("#pFull").innerHTML = ic("full");
  $("#pMute").innerHTML = ic("vol");
  $("#pSpeed").innerHTML = ic("speed");
  $("#pAir").innerHTML = ic("airplay");
  $("#pPip").innerHTML = ic("pip");
}
