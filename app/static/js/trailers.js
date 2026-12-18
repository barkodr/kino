// Card previews, hero and title page trailers.
import { $, $$, ANDROID, LITE, TV, esc } from "./util.js";
import { ic } from "./icons.js";
import { ME, S, pl } from "./state.js";
import { toast } from "./ui.js";
import { api } from "./api.js";


// ---------------------------------------------------------- trailers
// The YouTube id of a title's trailer comes from the details Cinemeta has (no addon needed, it can't touch the sources). A Trailer button on
// the title pages opens it. On computers a trailer also plays in the background of a title's page and when you hover a card on a row (the
// card grows and pushes the rest aside, like Netflix), muted. Touch screens and TVs only get the button. It uses youtube-nocookie.com, so
// YouTube sees the viewer's address when one plays.
const CAN_HOVER = !TV && !LITE && !!window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches;
// TVs preview the card that is selected (focus) instead of hovered, unless the TV has very little memory
const TV_PREVIEW = TV;
// A weak TV or stick (2GB of memory or less, or 4 cores or fewer) skips the growing card trailer, it is the heaviest part. The background trailer
// on a title page and the Trailer button stay
const WEAK = TV && !!((navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4));
const cardPreviewsOn = () => previewsOn() && !WEAK;
const previewsOn = () => (CAN_HOVER || TV_PREVIEW) && !(ME.profile && ME.profile.prefs && ME.profile.prefs.previews === false);
const tileActive = (t) => (TV ? document.activeElement === t : t.matches(":hover"));
const TRAILERS = new Map();  // kind/imdb -> a promise, then the id ("" for none or one that can't be embedded)
async function trailerFor(kind, imdb) {
  if (!imdb || !/^tt\d+$/.test(imdb)) return "";
  const key = `${kind === "series" ? "series" : "movie"}/${imdb}`;
  if (!TRAILERS.has(key)) TRAILERS.set(key, api(`/api/trailer/${key}`).then((r) => r.yt || "").catch(() => ""));
  return TRAILERS.get(key);
}
const noTrailer = (kind, imdb) => TRAILERS.set(`${kind === "series" ? "series" : "movie"}/${imdb}`, Promise.resolve(""));
const ytSrc = (id, o = {}) => `https://www.youtube-nocookie.com/embed/${id}?` + new URLSearchParams({
  autoplay: 1, mute: o.mute ? 1 : 0, controls: o.controls ? 1 : 0, modestbranding: 1, rel: 0, playsinline: 1, iv_load_policy: 3, disablekb: o.controls ? 0 : 1,
  fs: o.controls ? 1 : 0, hl: "en", cc_load_policy: 0, enablejsapi: 1, origin: location.origin }).toString();
const ytCmd = (f, func, args = []) => { try { f.contentWindow.postMessage(JSON.stringify({ event: "command", func, args }), "*"); } catch (_) {} };
// Sound on by default: a trailer starts muted (a browser always lets that autoplay) and the sound is switched on as soon as it is playing, when the
// page has been clicked or tapped before (browsers only allow sound after that). If it isn't allowed it just stays muted and the sound button shows it
// (The Android app's browser allows it without any tap, remote key presses don't count as one, so there the sound was never switched on)
const soundAllowed = () => ANDROID || (navigator.userActivation ? navigator.userActivation.hasBeenActive : true);
const wantSound = () => TV || !(ME.profile && ME.profile.prefs && ME.profile.prefs.preview_sound === false);
// YouTube draws its title, a More videos strip and buttons over the first few seconds of any video, controls off or not, so the video stays
// invisible until those are gone (a loop restart is hidden the same way). It loops by hand cause the loop param adds previous and next buttons
const YT_CLEAR = 6500;
const YT_CLEAR_CROP = 5000;  // a card or background crops the video a little, which hides the title strip and bar, so only the centre button needs to be gone
// An embedded trailer in host. o: mute, loop, controls, cover (fill the box), contain (fit the whole frame in the box), sound (turn the sound on
// once it shows), onPlay (it is showing), onFail, onMuted (the player says its sound is on or off)
function mountTrailer(host, yt, o = {}) {
  const f = document.createElement("iframe");
  f.src = ytSrc(yt, { ...o, mute: o.mute || o.sound });
  let loud = 0, wantSnd = !!o.sound, state = -1, shown = false, clearT = null, mask = null;
  // Until the start-up overlays are gone the video is hidden behind a black cover. The video itself never gets an opacity or a transform: on some TVs
  // a video with either plays its sound and shows nothing but black
  const hide = (on) => {
    if (on) { if (!mask) { mask = document.createElement("div"); mask.className = "yt-mask"; host.appendChild(mask); } mask.style.opacity = "1"; return; }
    if (!mask) return;
    const m = mask; mask = null;
    if (TV) m.remove(); else { m.style.opacity = "0"; setTimeout(() => m.remove(), 600); }
  };
  f.title = "Trailer";
  f.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
  f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation");
  f.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  f.setAttribute("aria-hidden", o.controls ? "false" : "true");
  if (!o.controls) f.tabIndex = -1;
  const fit = () => {
    if (!o.cover && !o.contain) { f.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0"; return; }
    const r = host.getBoundingClientRect(), w = r.width, h = r.height;
    const W = o.contain ? Math.min(w, (h * 16) / 9) : Math.max(w, (h * 16) / 9) * 1.3, H = (W * 9) / 16;
    // Placed with plain left and top (the centre of the box), cover is the same box made 30% bigger so the edges are cropped
    f.style.cssText = `position:absolute;left:${(w - W) / 2}px;top:${(h - H) / 2}px;width:${W}px;height:${H}px;border:0;pointer-events:none`;
  };
  const reveal = () => {
    clearTimeout(clearT);
    clearT = setTimeout(() => {
      shown = true; hide(false);
      if (wantSnd && soundAllowed()) { ytCmd(f, "unMute"); ytCmd(f, "setVolume", [100]); }  // the sound waits for the picture
      o.onPlay && o.onPlay();
    }, o.cover ? YT_CLEAR_CROP : YT_CLEAR);
  };
  fit();
  const on = (e) => {
    if (e.source !== f.contentWindow) return;
    let d = e.data;
    try { if (typeof d === "string") d = JSON.parse(d); } catch (_) { return; }
    if (!d) return;
    const st = d.event === "onStateChange" ? d.info : d.event === "infoDelivery" && d.info && typeof d.info.playerState === "number" ? d.info.playerState : null;
    if (st !== null && st !== state) {
      state = st;
      if (st === 1 && !shown && !clearT) reveal();
      if (st === 0 && o.loop) { shown = false; clearT = null; hide(true); if (wantSnd) ytCmd(f, "mute"); ytCmd(f, "seekTo", [0, true]); ytCmd(f, "playVideo"); }
      if (shown || st !== 1) o.onState && o.onState(st);
      if (st === 1 && !shown && clearT) o.wait && o.wait(o.cover ? YT_CLEAR_CROP : YT_CLEAR);
    }
    if (d.event === "onError") o.onFail && o.onFail(d.info);
    if (d.event === "infoDelivery" && d.info && typeof d.info.muted === "boolean") {
      o.onMuted && o.onMuted(d.info.muted);
      // A TV has no sound button, a trailer there is never muted: if the player says it is, the sound is switched back on
      if (TV && shown && d.info.muted && wantSnd && loud++ < 8) { ytCmd(f, "unMute"); ytCmd(f, "setVolume", [100]); }
    }
  };
  window.addEventListener("message", on);
  window.addEventListener("resize", fit);
  f.addEventListener("load", () => {
    try { f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*"); } catch (_) {}
    setTimeout(() => ytCmd(f, "unloadModule", ["captions"]), 1200);
  });
  host.appendChild(f);
  hide(true);
  return {
    frame: f, refit: fit,
    stop() { clearTimeout(clearT); if (mask) mask.remove(); window.removeEventListener("message", on); window.removeEventListener("resize", fit); f.remove(); },
    mute(b) { wantSnd = !b; ytCmd(f, b ? "mute" : "unMute"); if (!b) ytCmd(f, "setVolume", [100]); },
    pause() { ytCmd(f, "pauseVideo"); },
    get state() { return state; },
    play() { ytCmd(f, "playVideo"); },
  };
}
export const trailerAttrs = (t) => { const im = t.imdb || (/^tt\d+$/.test(String(t.id || "")) ? t.id : ""); return im && t.kind !== "video" ? `data-imdb="${esc(im)}" data-kind="${t.kind === "series" ? "series" : "movie"}"` : ""; };

// The card on a row: after half a second of hovering it grows to a wide card playing the trailer and the rest of the row slides aside
export const HV = { tile: null, timer: null, closeT: null, ctl: null, wait: null, fade: null, cool: 0, settle: null, x: 0, y: 0, sx: 0, sy: 0 };
export function closeTile() {
  clearTimeout(HV.timer); clearTimeout(HV.closeT); clearTimeout(HV.wait); clearTimeout(HV.fade); clearInterval(HV.tick); HV.toggle = null;
  const tile = HV.tile;
  if (HV.ctl) { HV.ctl.stop(); HV.ctl = null; }
  HV.tile = null;
  if (tile && !tile.classList.contains("tile-open")) $$(".tile-trailer, .tile-wait", tile).forEach((x) => x.remove());  // one that never got to show
  if (!tile || !tile.classList.contains("tile-open")) return;
  const art = $(".art", tile), row = tile.parentElement;
  tile.classList.remove("tile-open");
  tile.style.width = tile.style.transform = "";
  if (art) {
    art.classList.remove("tr-on");
    $$(".tile-trailer, .tile-ov, .tile-wait", art).forEach((x) => x.remove());
    // The card keeps its height and the picture its own while it shrinks back. Without that the picture went back to its tall shape while
    // still wide for a moment, and the row jumped to almost twice its height
    art.style.height = (tile._h0 || art.getBoundingClientRect().height) + "px";
  }
  if (row) { [...row.children].forEach((k) => (k.style.transform = "")); row.style.scrollSnapType = ""; }
  // A short pause before the next card (the one that ends up under a still mouse after the shrink) can start
  HV.cool = performance.now() + 480;
  setTimeout(() => { if (HV.tile !== tile) { tile.style.height = ""; if (art) { art.style.height = art.style.aspectRatio = ""; } } }, 460);
}
async function openTile(tile) {
  const kind = tile.dataset.kind, imdb = tile.dataset.imdb;
  const yt = await trailerFor(kind, imdb);
  if (HV.tile !== tile || !tile.isConnected || !yt || !pl.el.hidden || S.sheetClose || !tileActive(tile)) return;
  const row = tile.parentElement, art = $(".art", tile);
  if (!row || !art) return;
  if (tile.style.height) return;  // still shrinking back from the last time
  // About twice as wide as a poster (a little over a third wider for a wide card), never taller than the card with its caption, so nothing below moves
  const ar = { width: art.offsetWidth, height: art.offsetHeight }, th = Math.round(tile.getBoundingClientRect().height);  // the real size, not the hover zoom
  // Room to grow: to the right if the card fits on screen (a TV keeps 48px in from the edge), otherwise to the left, and a card that has less
  // room than that only grows as far as there is. No room at all and it stays as it is
  const rr = row.getBoundingClientRect(), tr = tile.getBoundingClientRect(), edge = TV ? 48 : 24;
  const roomR = Math.min(rr.right, innerWidth) - edge - tr.right, roomL = tr.left - (Math.max(rr.left, 0) + (TV ? 120 : 24));
  const want = Math.round(Math.min((th * 16) / 9, ar.width * 2.3)) - Math.round(ar.width);
  const dir = roomR >= want || roomR >= roomL ? 1 : -1, extra = Math.min(want, Math.floor(dir > 0 ? roomR : roomL));
  if (extra < 30) return;
  // The card only grows wider, never taller: with the name and details below it (they stay there) a taller picture made the tile taller than
  // its row, and the row started to scroll up and down (a wide card, like Recently Added, did it)
  const ow = Math.round(ar.width) + extra, oh = Math.round(ar.height);
  tile._h0 = Math.round(ar.height);
  // The video goes in first, at the size the card will be and invisible (the card clips it), and the card stays exactly as it is
  const host = document.createElement("div");
  host.className = "tile-trailer";
  host.style.cssText = `width:${ow}px;height:${oh}px`;
  art.appendChild(host);
  let grown = false, muted = true;
  // While it loads and the start-up overlays run their course a small pill says so, then counts down
  const pill = document.createElement("div");
  pill.className = "tile-wait";
  pill.innerHTML = `<i></i><span>Trailer</span>`;
  art.appendChild(pill);
  const countdown = (ms) => {
    clearInterval(HV.tick);
    const end = performance.now() + ms, say = () => { const n = Math.max(1, Math.ceil((end - performance.now()) / 1000)); $("span", pill).textContent = `Trailer in ${n}`; };
    say(); HV.tick = setInterval(say, 250);
  };
  const grow = () => {
    if (grown || HV.tile !== tile || !tile.isConnected) return;
    grown = true;
    clearTimeout(HV.wait); clearInterval(HV.tick); pill.remove();
    const kids = [...row.children], i = kids.indexOf(tile);
    // The row doesn't snap to its cards while one is open (the card is wider than its column, and snapping back moved the row and closed it)
    HV.sx = row.scrollLeft; HV.sy = scrollY; row.style.scrollSnapType = "none";
    tile.classList.add("tile-open");
    tile.style.height = th + "px";
    tile.style.width = ow + "px";
    if (dir < 0) tile.style.transform = `translateX(${-extra}px)`;
    art.style.aspectRatio = "auto";
    art.style.height = oh + "px";
    kids.forEach((k, j) => { if (dir > 0 && j > i) k.style.transform = `translateX(${extra}px)`; if (dir < 0 && j < i) k.style.transform = `translateX(${-extra}px)`; });
    const ov = document.createElement("div");
    ov.className = "tile-ov";
    // A TV has no sound button, its trailers always have the sound on
    ov.innerHTML = TV ? "" : `<button type="button" class="tile-snd" aria-label="Sound off" title="Sound off">${ic("vol")}</button>`;
    art.appendChild(ov);
    const snd = $(".tile-snd", ov);
    show(muted);
    if (snd) snd.onclick = (e) => { e.preventDefault(); e.stopPropagation(); HV.ctl && HV.ctl.mute(!muted); show(!muted); };
    HV.toggle = () => { HV.ctl && HV.ctl.mute(!muted); show(!muted); };
    // The video shows once the card has finished growing
    HV.fade = setTimeout(() => art.classList.add("tr-on"), 420);
  };
  const show = (m) => { muted = m; const snd = $(".tile-snd", art); if (snd) { snd.innerHTML = ic(m ? "mute" : "vol"); snd.title = m ? "Sound on" : "Sound off"; snd.setAttribute("aria-label", snd.title); } };
  HV.ctl = mountTrailer(host, yt, { sound: wantSound(), loop: true, cover: true, onMuted: show, onPlay: grow, wait: countdown, onFail: () => { noTrailer(kind, imdb); closeTile(); } });
  // If it never starts (blocked, slow) nothing was changed, so it is just dropped
  HV.wait = setTimeout(() => { if (!grown && HV.tile === tile) closeTile(); }, 14000);
}
const arm = (t) => {
  clearTimeout(HV.closeT);
  if (HV.tile === t) return;
  closeTile();
  HV.tile = t;
  HV.timer = setTimeout(() => openTile(t), TV ? 250 : 120);  // it loads straight away, the card only grows once the video is clean
};
const tileOf = (el) => { const t = el && el.closest && el.closest("a.tile[data-imdb]"); return t && t.parentElement && t.parentElement.classList.contains("row") ? t : null; };

// The background of a title's page: a trailer loads at once and fades in behind the title once it is clean, muted, with a sound button. It pauses when the page
// is scrolled past it or the tab is hidden
const HERO = { timer: null, ctl: null, io: null, args: null };
function stopHero() {
  clearTimeout(HERO.timer);
  if (HERO.ctl) HERO.ctl.stop();
  if (HERO.io) HERO.io.disconnect();
  HERO.ctl = HERO.io = HERO.toggle = null;
}
export async function heroTrailer(kind, imdb) {
  stopHero();
  const box = $("#heroTrailer"), btn = $("#trailerBtn");
  if (!box || !imdb) return;
  HERO.args = [kind, imdb];
  const n = S.ROUTE_N;
  const yt = await trailerFor(kind, imdb);
  if (n !== S.ROUTE_N || !box.isConnected) return;
  if (yt && btn) { btn.hidden = false; btn.onclick = () => openTrailer(yt, kind, imdb); }
  if (!yt || !previewsOn()) return;
  HERO.timer = setTimeout(() => {
    if (n !== S.ROUTE_N || !box.isConnected || !pl.el.hidden || S.sheetClose || S.TRAILER_VIEW) return;
    let muted = true;
    const mute = $("#heroMute"), show = (m) => { muted = m; if (mute) { mute.innerHTML = ic(m ? "mute" : "vol"); mute.setAttribute("aria-label", m ? "Sound on" : "Sound off"); mute.title = m ? "Sound on" : "Sound off"; } };
    HERO.ctl = mountTrailer(box, yt, { sound: wantSound(), loop: true, cover: true, onMuted: show, onPlay: () => { box.classList.add("tr-on"); if (mute && !TV) mute.hidden = false; }, onFail: () => { noTrailer(kind, imdb); stopHero(); if (btn) btn.hidden = true; } });
    if (mute) mute.onclick = () => { HERO.ctl && HERO.ctl.mute(!muted); show(!muted); };
    HERO.toggle = () => { HERO.ctl && HERO.ctl.mute(!muted); show(!muted); };
    if ("IntersectionObserver" in window) {
      HERO.io = new IntersectionObserver(([en]) => { if (!HERO.ctl) return; en.isIntersecting ? HERO.ctl.play() : HERO.ctl.pause(); }, { threshold: 0.25 });
      HERO.io.observe(box);
    }
  }, 100);
}

// A show page from an addon draws its buttons again as the sources come in, so the Trailer button is added to whatever is there
export async function addTrailerButton(kind, id, box) {
  const imdb = String(id || "").split(":")[0];
  const yt = await trailerFor(kind, imdb);
  const row = box && $(".actions", box);
  if (!yt || !row || !box.isConnected || $("#trailerBtn", box)) return;
  const b = document.createElement("button");
  b.className = "btn secondary"; b.id = "trailerBtn"; b.type = "button";
  b.innerHTML = `${ic("trailer")} Trailer`;
  b.onclick = () => openTrailer(yt, kind, imdb);
  const play = $("#pdPlay", row);
  play ? play.after(b) : row.prepend(b);
}

// The Trailer button: the trailer on its own, full screen, with its controls and sound. Escape or Back closes it

export function closeTrailer() {
  if (!S.TRAILER_VIEW) return false;
  const v = S.TRAILER_VIEW; S.TRAILER_VIEW = null;
  clearTimeout(v.hideT);
  v.ctl.stop(); v.el.remove();
  document.body.style.overflow = "";
  if (v.back && v.back.isConnected) v.back.focus({ preventScroll: true });
  // The page's own background trailer was stopped for it, it starts again (with its short wait) when this is closed
  if (HERO.args && $("#heroTrailer")) heroTrailer(...HERO.args);
  return true;
}
// The trailer on its own, full screen. Nothing of YouTube's shows: the video is zoomed a little so its title strip and bar fall outside the box,
// clicks never reach it, and the controls are Kino's own: a close button top right, play and pause bottom left, sound bottom right
function openTrailer(yt, kind, imdb) {
  closeTrailer(); closeTile();
  stopHero();  // the page's background trailer is stopped, not just paused, so nothing plays or makes a sound behind this
  const back = document.activeElement;
  const el = document.createElement("div");
  el.className = "trailer-view"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Trailer");
  el.innerHTML = `<div class="tr-box" id="trBox"><div class="tr-load" id="trLoad"><div class="spin"></div></div><button type="button" class="tr-hit" id="trHit" aria-label="Pause or play"></button>
        <div class="tr-bar" id="trBar"><button type="button" class="glass-btn round" id="trPlay" aria-label="Pause" title="Pause (Space)">${ic("pause")}</button><button type="button" class="glass-btn round" id="trSnd" aria-label="Sound off" title="Sound off (M)">${ic("vol")}</button></div></div>
      <button type="button" class="glass-btn round tr-x" id="trClose" aria-label="Close trailer" title="Close (Esc)">${ic("close")}</button>`;
  document.body.appendChild(el);
  document.body.style.overflow = "hidden";
  let muted = false, playing = false;
  const snd = $("#trSnd", el), pp = $("#trPlay", el), bar = $("#trBar", el);
  const showSnd = (m) => { muted = m; snd.innerHTML = ic(m ? "mute" : "vol"); snd.title = m ? "Sound on (M)" : "Sound off (M)"; snd.setAttribute("aria-label", snd.title); };
  const showPlay = (on) => { playing = on; pp.innerHTML = ic(on ? "pause" : "play"); pp.title = on ? "Pause (Space)" : "Play (Space)"; pp.setAttribute("aria-label", on ? "Pause" : "Play"); bar.classList.toggle("tr-still", !on); };
  // It was asked for with a click, so it starts with the sound on
  const ctl = mountTrailer($("#trBox", el), yt, { sound: true, loop: true, contain: true, onMuted: showSnd,
    onPlay: () => { $("#trLoad", el).hidden = true; showPlay(true); },
    onState: (st) => { if (st === 1) showPlay(true); else if (st === 2 || st === 0) showPlay(false); },
    onFail: () => { noTrailer(kind, imdb); closeTrailer(); toast("This trailer can't be played here", 4000); } });
  S.TRAILER_VIEW = { el, ctl, back, toggle: () => (playing ? ctl.pause() : ctl.play()), mute: () => { ctl.mute(!muted); showSnd(!muted); } };
  // The bar hides after a moment without the mouse moving, and stays up while it is paused
  const wake = () => { bar.classList.add("tr-up"); clearTimeout(S.TRAILER_VIEW && S.TRAILER_VIEW.hideT); if (S.TRAILER_VIEW) S.TRAILER_VIEW.hideT = setTimeout(() => bar.classList.remove("tr-up"), 2500); };
  el.addEventListener("mousemove", wake); wake();
  $("#trHit", el).onclick = () => S.TRAILER_VIEW && S.TRAILER_VIEW.toggle();
  pp.onclick = () => S.TRAILER_VIEW && S.TRAILER_VIEW.toggle();
  snd.onclick = () => S.TRAILER_VIEW && S.TRAILER_VIEW.mute();
  $("#trClose", el).onclick = closeTrailer;
  el.addEventListener("mousedown", (e) => { if (e.target === el) closeTrailer(); });
  setTimeout(() => $("#trClose", el) && $("#trClose", el).focus({ preventScroll: true }), 50);
}
export const stopPreviews = () => { closeTile(); stopHero(); };

export function start_trailers() {
  document.addEventListener("mousemove", (e) => { HV.x = e.clientX; HV.y = e.clientY; }, { passive: true });
  document.addEventListener("mouseover", (e) => {
    if (!cardPreviewsOn() || TV) return;
    const t = tileOf(e.target);
    if (!t) return;
    // Right after a card shrinks back the cards move under the mouse. It waits for them to settle and then looks at what is under the mouse,
    // so it never flips between two cards
    const left = HV.cool - performance.now();
    if (left > 0) { clearTimeout(HV.settle); HV.settle = setTimeout(() => { const u = tileOf(document.elementFromPoint(HV.x, HV.y)); if (u && !HV.tile) arm(u); }, left + 40); return; }
    arm(t);
  });
  document.addEventListener("mouseout", (e) => {
    const t = e.target.closest && e.target.closest("a.tile[data-imdb]");
    if (!t || HV.tile !== t || (e.relatedTarget && t.contains(e.relatedTarget))) return;
    clearTimeout(HV.timer); clearTimeout(HV.closeT);
    HV.closeT = setTimeout(() => closeTile(), 140);
  });
  // A TV has no mouse: the card that is selected waits a moment (the remote moves along the row quickly) and then previews
  document.addEventListener("focusin", (e) => {
    if (!TV || !cardPreviewsOn()) return;
    const t = tileOf(e.target);
    if (t) arm(t); else if (HV.tile) closeTile();
  });
  document.addEventListener("focusout", (e) => { if (TV && HV.tile && !(e.relatedTarget && HV.tile.contains(e.relatedTarget))) closeTile(); });
  // Scrolling closes an open card (a card that is only waiting to open carries on, selecting something on a TV scrolls the row a little)
  document.addEventListener("scroll", () => {
    const t = HV.tile;
    if (!t || !t.classList.contains("tile-open")) return;
    // Only a real scroll closes it, not the little shifts that come with the card growing
    const row = t.parentElement;
    if (Math.abs(scrollY - HV.sy) > 16 || (row && Math.abs(row.scrollLeft - HV.sx) > 40)) closeTile();
  }, { capture: true, passive: true });
  document.addEventListener("pointerdown", (e) => { if (HV.tile && !(e.target.closest && e.target.closest(".tile-snd"))) closeTile(); }, true);
  document.addEventListener("visibilitychange", () => { if (HERO.ctl) document.hidden ? HERO.ctl.pause() : HERO.ctl.play(); });
  document.addEventListener("keydown", (e) => {
    if (!S.TRAILER_VIEW) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeTrailer(); }
    else if ((e.key === " " || e.key === "k") && !(e.target.closest && e.target.closest("button"))) { e.preventDefault(); e.stopImmediatePropagation(); S.TRAILER_VIEW.toggle(); }
    else if (e.key === "m") { e.preventDefault(); e.stopImmediatePropagation(); S.TRAILER_VIEW.mute(); }
  }, true);
}
