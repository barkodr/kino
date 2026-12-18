// Skip intro, up next, fake copy detection, are you still watching.
import { $, TV, epLabel, esc, img, nice } from "../util.js";
import { ic } from "../icons.js";
import { ME, pl } from "../state.js";
import { sfx, toast } from "../ui.js";
import { api } from "../api.js";
import { STILL, moreSources, pos, total } from "./core.js";
import { closePlayer, saveProgress, seekTo } from "./session.js";
import { playNext } from "./controls.js";
import { nextSource } from "./sources.js";


// Skip intro button, shows while the intro is playing. With the setting on it skips by itself
export function checkIntro() {
  const info = pl.info, btn = $("#skipIntro");
  if (!info || !info.intro) { btn.hidden = true; return; }
  const p = pos(), inIntro = p >= info.intro.start - 1 && p < info.intro.end - 2;
  if (inIntro && info.prefs && info.prefs.skip_intro && !pl.introSkipped) { pl.introSkipped = true; seekTo(info.intro.end); toast("Intro skipped"); return; }
  const was = btn.hidden;
  btn.hidden = !inIntro;
  // On a tv the remote lands on Skip Intro as it appears, so OK skips it (like the app), unless a menu is open
  if (TV && was && inIntro && !$(".player .menu:not([hidden])")) btn.focus({ preventScroll: true });
}

// Up next card with a countdown like netflix, during the credits or the last 25 seconds
export function checkUpNext() {
  const info = pl.info;
  if (!info || !info.next || pl.upNextShown) return;
  const d = total(), p = pos();
  const at = info.credits || d - 25;
  if (!d || p < at || p < d * 0.5) return;
  pl.upNextShown = true;
  const n = info.next, box = $("#upNext");
  // For an episode from the addons, the sources are asked for now so the next episode starts straight away when the countdown ends
  if (n.video_id) api(`/api/streams/series/${encodeURIComponent(n.video_id)}?quick=1`).catch(() => {});
  const auto = !info.prefs || info.prefs.autoplay !== false;
  let left = 10;
  box.innerHTML = `<div class="un-thumb">${n.thumbnail ? `<img src="${img(n.thumbnail, 0, 480)}" alt="" data-fallback="hide">` : ""}${auto ? `<svg class="un-ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="16" /></svg>` : ""}</div>
      <div class="un-body"><div class="lbl">Next episode${auto ? ` in <b id="unLeft">${left}</b>` : ""}</div><div class="nm">${esc(epLabel(n.season, n.episode))}${n.name ? "  " + esc(nice(n.name)) : ""}</div>
      <div class="actions"><button class="btn primary small" id="unPlay">${ic("play")} Play Now</button><button class="btn secondary small" id="unHide">Cancel</button></div></div>`;
  box.hidden = false;
  sfx("up-next", { force: true });  // one of the two sounds allowed while a video plays, and very quiet
  if (TV && !$(".player .menu:not([hidden])")) $("#unPlay").focus({ preventScroll: true });
  // Moving on to the next episode counts the one you were on as finished, even if the credits hadn't quite ended
  // The player closing for the next one saves the place again, with where it is in the credits. Those two used to race and the credits one
  // could land last, so the episode wasnt finished and the show kept offering to resume it. pl.done makes every save after this one say finished
  const go = () => { clearInterval(pl.upNextT); box.hidden = true; if (pl.info && total()) pl.info.done = true; saveProgress(); playNext(n); };
  $("#unPlay").onclick = go;
  $("#unHide").onclick = () => { clearInterval(pl.upNextT); box.hidden = true; };
  if (auto) {
    const ring = $(".un-ring circle", box);
    if (ring) { ring.style.transition = "none"; ring.style.strokeDashoffset = "0"; requestAnimationFrame(() => { ring.style.transition = "stroke-dashoffset 10s linear"; ring.style.strokeDashoffset = "100.5"; }); }
    pl.upNextT = setInterval(() => {
      if (pl.v.paused) return;
      left -= 1;
      const el = $("#unLeft"); if (el) el.textContent = left;
      if (left <= 0) go();
    }, 1000);
  }
}

// A 30 second clip where a whole film or episode should be. TorBox hands one of these out (a green screen with a
// message) when a download didnt really happen, so it gets spotted by its length, or by the picture being mostly
// that green, and Kino offers the next source like the up next card. With the setting on it just moves on
// TorBox has a second one now: about 2 minutes, black with text (Already downloading and a QR code). A real film or episode is never
// that short, so that length plus a dark picture with text on it counts, and where the picture cant be read the length alone does
const isFakeLen = (d) => d >= 27 && d <= 33;
// Far shorter than the film or episode should be (the metadata says how long it is): a fake, a trailer or a clip that stands in for it
const tooShort = (d) => { const e = pl.info && pl.info.expect; return !!(e && e >= 20 && d > 0 && d < e * 60 * 0.35); };
const isLongFakeLen = (d) => d >= 100 && d <= 140;
function darkTextFrame() {
  try {
    const c = darkTextFrame.c || (darkTextFrame.c = document.createElement("canvas"));
    c.width = 64; c.height = 36;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(pl.v, 0, 0, 64, 36);
    const d = x.getImageData(0, 0, 64, 36).data;
    let dark = 0, bright = 0;
    for (let i = 0; i < d.length; i += 4) { const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; if (l < 40) dark++; else if (l > 150) bright++; }
    const n = d.length / 4;
    return dark / n > 0.6 && bright / n > 0.012 && bright / n < 0.5;
  } catch (_) { return null; }  // a picture from another site cant be read
}
function greenFrame() {
  try {
    const c = greenFrame.c || (greenFrame.c = document.createElement("canvas"));
    c.width = 32; c.height = 18;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(pl.v, 0, 0, 32, 18);
    const d = x.getImageData(0, 0, 32, 18).data;
    let g = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 90 && d[i + 1] > d[i] * 1.6 && d[i + 1] > d[i + 2] * 1.6) g++;
    return g / (d.length / 4) > 0.55;
  } catch (_) { return false; }  // a picture from another site cant be read, the length check still works
}
export function checkFake() {
  const info = pl.info;
  if (!info || pl.fakeAsked || !info.stream || (info.kind !== "movie" && info.kind !== "series")) return;
  const p = pos();
  let fake = isFakeLen(total()) || tooShort(total());
  if (!fake && p > 1.5 && p < 8 && !pl.v.paused && pl.mode === "direct" && !pl.greenChecked) { pl.greenChecked = true; fake = greenFrame() && (!total() || total() < 120); }
  // The text comes in a little after the start, so the picture gets looked at every couple of seconds for the first 40
  if (!fake && isLongFakeLen(total()) && p > 1.5 && p < 40 && !pl.v.paused && Date.now() - (pl.frameAt || 0) > 2000) {
    pl.frameAt = Date.now();
    const f = darkTextFrame();
    fake = f === null || f;
  }
  if (!fake) return;
  const dur = total(), mins = Math.max(1, Math.round(dur / 60)), short = dur < 45;
  const what = short ? "30 second" : `${mins} minute`;
  pl.fakeAsked = true;
  const fid = info.id, more = moreSources(fid), auto = info.prefs && info.prefs.auto_next_source;
  if (auto && more) { nextSource(fid, 0, `That copy was a ${what} placeholder`); return; }
  api(`/api/streams/${fid}/bad`, {}).catch(() => {});
  pl.v.pause();
  const box = $("#upNext");
  box.innerHTML = `<div class="un-body"><div class="lbl">Probably a placeholder or fake${more ? "" : ", and there's no other source"}</div><div class="nm">This Copy is Only ${short ? "30 Seconds" : `${mins} Minute${mins === 1 ? "" : "s"}`}</div>
      <div class="actions">${more ? `<button class="btn primary small" id="fkNext">Next Source</button>` : ""}<button class="btn secondary small" id="fkKeep">${more ? "Keep Watching" : "OK"}</button></div></div>`;
  box.hidden = false;
  if (more) $("#fkNext").onclick = () => { box.hidden = true; nextSource(fid, 0, "Skipped the placeholder"); };
  $("#fkKeep").onclick = () => { box.hidden = true; pl.v.play().catch(() => {}); };
  ($("#fkNext") || $("#fkKeep")).focus();
}
export function stillReset() {
  clearTimeout(STILL.t);
  const mins = ME.profile && ME.profile.prefs && Number(ME.profile.prefs.still_watching);
  if (!mins || pl.el.hidden) return;
  STILL.t = setTimeout(stillAsk, mins * 60000);
}
function stillAsk() {
  if (pl.el.hidden || pl.v.paused) return stillReset();
  pl.v.pause();
  const box = $("#pStill");
  $("#stillWhat").textContent = $("#pTitle").textContent + ($("#pSub").textContent ? " · " + $("#pSub").textContent.split("  ").slice(0, 2).join(" ") : "");
  box.hidden = false;
  $("#stillYes").focus();
  // Nobody answers for 10 minutes, the player closes and saves where it got to
  STILL.t = setTimeout(() => { if (!box.hidden) closePlayer(); }, 600000);
}
let stillMove = 0;

export function start_player_watch() {
  $("#stillYes").onclick = () => { $("#pStill").hidden = true; pl.v.play().catch(() => {}); stillReset(); };
  $("#stillNo").onclick = () => { $("#pStill").hidden = true; closePlayer(); };
  // On the document so tv remotes count too, there key presses dont always land inside the player
  ["pointerdown", "keydown", "wheel"].forEach((ev) => document.addEventListener(ev, () => { if (!pl.el.hidden && $("#pStill").hidden) stillReset(); }, { passive: true }));
  pl.el.addEventListener("mousemove", () => { if (Date.now() - stillMove > 5000 && $("#pStill").hidden) { stillMove = Date.now(); stillReset(); } });
}
