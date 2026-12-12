// Live TV playback: embeds, tuning, channel switching.
import { $, TV, img } from "./util.js";
import { ic } from "./icons.js";
import { ME, S, hooks, pl } from "./state.js";
import { toast } from "./ui.js";
import { api } from "./api.js";
import { isSafari, liveChrome, loadHls, wakeUi } from "./player/core.js";
import { liveUrl, useNative } from "./player/caps.js";
import { showMsg, spinner } from "./player/loader.js";


// ---- embed player: the service's own player page in a locked down frame (no popups, cant navigate Kino away),
// full screen with the title, previous and next on top. Back closes it

export function openEmbed(items, i, source) {
  closeEmbed();
  const el = document.createElement("div");
  el.className = "embed-view";
  el.setAttribute("role", "dialog");
  el.innerHTML = `<div class="emb-bar"><button class="glass-btn round" id="embClose" aria-label="Close">${ic("close")}</button>
        <div class="emb-title"><b id="embTitle"></b><span class="secondary" id="embSub"></span></div>
        <button class="icon-btn" id="embPrev" aria-label="Previous">${ic("chevronL")}</button><button class="icon-btn" id="embNext" aria-label="Next">${ic("chevronR")}</button></div>
      <iframe id="embFrame" sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="no-referrer"></iframe>`;
  document.body.appendChild(el);
  document.body.style.overflow = "hidden";
  S.EMB = { el, items, i, source, t: null };
  const wake = () => { el.classList.remove("idle"); clearTimeout(S.EMB && S.EMB.t); if (S.EMB) S.EMB.t = setTimeout(() => el.classList.add("idle"), 3500); };
  el.addEventListener("mousemove", wake);
  el.addEventListener("keydown", wake);
  $("#embClose", el).onclick = closeEmbed;
  $("#embPrev", el).onclick = () => stepEmbed(-1);
  $("#embNext", el).onclick = () => stepEmbed(1);
  showEmbed();
  wake();
  $("#embClose", el).focus();
}
function showEmbed() {
  const it = S.EMB.items[S.EMB.i];
  $("#embTitle").textContent = it.title;
  $("#embSub").textContent = [S.EMB.source, it.live ? "Live" : it.when, it.category].filter(Boolean).join(" · ");
  $("#embFrame").src = it.player;
  $("#embPrev").hidden = $("#embNext").hidden = S.EMB.items.length < 2;
}
function stepEmbed(d) { if (!S.EMB) return; S.EMB.i = (S.EMB.i + d + S.EMB.items.length) % S.EMB.items.length; showEmbed(); }
export function closeEmbed() {
  if (!S.EMB) return false;
  clearTimeout(S.EMB.t);
  S.EMB.el.remove();
  S.EMB = null;
  document.body.style.overflow = "";
  return true;
}

// ---- playing a channel
  // { list, i }
// Where the remote was when a channel started (the Channels grid, the guide or a favourite). Closing the player puts it back
// on that channel. The page behind can be gone by then (a tv let it go for memory) so its kept in sessionStorage too
let LIVE_BACK = null;
function liveBackRead() {
  if (LIVE_BACK) return LIVE_BACK;
  try { return JSON.parse(sessionStorage.getItem("kino.liveBack") || "null"); } catch (_) { return null; }
}
function liveBackClear() {
  LIVE_BACK = null;
  try { sessionStorage.removeItem("kino.liveBack"); } catch (_) {}
}
export async function liveBackFocus(id) {
  const b = liveBackRead();
  // Only a tv remote needs this, and only when it started from one of the live pages (an addon tile or search has nothing to return to)
  if (!TV || !b || !b.kind || !location.hash.startsWith("#/live")) return;
  const want = id || b.id, n = S.ROUTE_N, first = document.activeElement;
  const sels = b.kind === "g" ? [".g-ch"] : b.kind === "f" ? [".fav-tile", ".ch-card", ".g-ch"] : [".ch-card", ".fav-tile", ".g-ch"];
  const find = () => { for (const s of sels) { const el = $(`${s}[data-cid="${CSS.escape(want)}"]`); if (el) return el; } return null; };
  let el = find();
  // The page gets drawn again from the start, and both the Channels grid and the Guide only have their first batch on it. Bringing
  // the loader at the bottom into view makes the next batch come in, until the channel is there
  for (let t = 0; !el && t < 40; t++) {
    const more = $("#gMore:not([hidden]), #chMore:not([hidden])");
    if (more) more.scrollIntoView({ block: "end" });
    await new Promise((r) => setTimeout(r, 300));
    if (n !== S.ROUTE_N) return;
    // Somewhere else on the page now (the remote was used while this was loading), so leave it be
    const a = document.activeElement;
    if (a && a !== document.body && a !== first && a !== S.AUTO_FOCUS && a.isConnected) return;
    el = find();
  }
  if (!el || n !== S.ROUTE_N) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "center", inline: "nearest" });
  liveBackClear();
}

export function playLive(ch, list, opts = {}) {
  const from = document.activeElement, fk = from && from.closest ? (from.closest(".g-ch") ? "g" : from.closest(".fav-tile") ? "f" : from.closest(".ch-card") ? "c" : "") : "";
  LIVE_BACK = { id: ch.id, kind: fk };
  try { sessionStorage.setItem("kino.liveBack", JSON.stringify(LIVE_BACK)); } catch (_) {}
  if (!ch) return;
  list = list && list.length ? list : [ch];
  const i = Math.max(0, list.findIndex((x) => x.id === ch.id));
  if (useNative() && !opts.web) {
    // The app's own player, with the channels around this one so up and down change channel without leaving it
    const lo = Math.max(0, i - 100), near = list.slice(lo, i + 100);
    window.KinoAndroid.playNative(JSON.stringify({
      live: true, fid: ch.id, url: liveUrl(ch.id), title: ch.name, sub: ch.now ? ch.now.title : "",
      channels: near.map((c) => ({ id: c.id, name: c.name, now: c.now ? c.now.title : "", logo: c.logo || "" })), index: i - lo,
      base: location.origin, ua: navigator.userAgent, start: 0, duration: 0, art: { background: null, logo: ch.logo || null }, video: {}, subs: [], audioN: 0,
      isStream: false, moreSources: false, autoplay: false, loadStats: false, subSize: (ME.profile && ME.profile.prefs && ME.profile.prefs.sub_size) || "m",
    }));
    S.NATIVE = { fid: ch.id, info: { live: true, prefs: {} }, opts: {}, live: { ch, list } };
    return;
  }
  hooks.closePlayer(true);
  clearInterval(S.HERO_T);
  pl.el.hidden = false;
  pl.el.classList.add("live");
  document.body.style.overflow = "hidden";
  S.LIVE_NOW = { list, i };
  $("#pBack").innerHTML = ic("chevronL"); $("#pBack").setAttribute("aria-label", "Previous channel"); $("#pBack").title = "Previous Channel";
  $("#pFwd").innerHTML = ic("chevronR"); $("#pFwd").setAttribute("aria-label", "Next channel"); $("#pFwd").title = "Next Channel";
  tune();
  wakeUi();
}
export function tune() {
  const ch = S.LIVE_NOW.list[S.LIVE_NOW.i];
  liveChrome();
  pl.info = { live: true, id: ch.id, name: ch.name, prefs: (ME.profile && ME.profile.prefs) || {}, subs: [], audio: [], stream: false, duration: 0 };
  $("#pTitle").textContent = ch.name;
  $("#pSub").textContent = ch.now ? ch.now.title : "";  // the red chip says Live, with nothing on the guide the name stands alone next to the logo
  // The channels logo sits in front of its name, if it cant load the name is still there
  const pg = $("#pLogo");
  pg.hidden = true;
  if (ch.logo) { pg.onload = () => { pg.hidden = false; }; pg.onerror = () => { pg.hidden = true; }; pg.src = img(ch.logo, 1, 240); }
  $("#pMsg").hidden = true;
  spinner(true);
  const url = liveUrl(ch.id);
  pl.mode = "live"; pl.liveStale = false; pl.liveRetries = 0;
  if (isSafari && pl.v.canPlayType("application/vnd.apple.mpegurl")) { pl.v.src = url; pl.v.play().catch(() => {}); return; }
  // The first channel waits for hls.js to arrive, a newer tune in the meantime wins
  if (!window.Hls) {
    const tk = pl.tuneTk = (pl.tuneTk || 0) + 1;
    loadHls().then(() => { if (pl.tuneTk === tk && !pl.el.hidden && pl.info && pl.info.live) tune(); })
      .catch((e) => { if (pl.tuneTk === tk) { spinner(false); showMsg("Couldn't start the channel", e.message, `<button class="btn primary small" id="lvAgain">Try Again</button>`); $("#lvAgain").onclick = () => tune(); } });
    return;
  }
  // One hls.js for every channel, switching just loads a new playlist into it which is much quicker than starting over
  if (!pl.hls) {
    const h = new Hls({ liveSyncDurationCount: 4, maxBufferLength: 30, backBufferLength: 20, manifestLoadingMaxRetry: 3, levelLoadingMaxRetry: 4, fragLoadingMaxRetry: 4, manifestLoadingTimeOut: 20000, levelLoadingTimeOut: 20000, fragLoadingTimeOut: 30000, enableWorker: true });
    pl.hls = h;
    h.attachMedia(pl.v);
    h.on(Hls.Events.ERROR, (_, d) => {
      if (!d.fatal || !pl.info || !pl.info.live) return;
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR) { h.recoverMediaError(); return; }
      // Paused, or still playing from what's already loaded, isn't a dead channel. While paused the server stops being asked
      // for new pieces and the playlist goes stale, so it gets loaded fresh (at the live edge) when play is pressed
      const b = pl.v.buffered, t = pl.v.currentTime;
      let ahead = 0;
      for (let i = 0; i < b.length; i++) if (t >= b.start(i) - 0.3 && t <= b.end(i)) ahead = b.end(i) - t;
      if (pl.v.paused && pl.v.readyState > 0) { pl.liveStale = true; return; }
      // Most of these are blips so it quietly goes again a few times (the playlist at the live edge if theres nothing
      // left to play) before saying the channel is broken, the count starts over after a minute without any
      const now = Date.now();
      if (now - (pl.liveErrAt || 0) > 60000) pl.liveRetries = 0;
      pl.liveErrAt = now;
      if ((pl.liveRetries = (pl.liveRetries || 0) + 1) <= 4) {
          const ch = S.LIVE_NOW && S.LIVE_NOW.i;
          setTimeout(() => { if (pl.hls === h && pl.info && pl.info.live && S.LIVE_NOW && S.LIVE_NOW.i === ch) { if (ahead > 3) h.startLoad(); else h.loadSource(liveUrl(pl.info.id)); } }, 1000 * pl.liveRetries);
          return;
      }
      spinner(false);
      const cid = pl.info.id;
      // The server checks the channel itself before it is switched off, and says what went wrong (provider refused, too many devices...)
      api(`/api/live/${cid}/bad`, {}).catch(() => {});
      const buttons = `${S.LIVE_NOW.list.length > 1 ? `<button class="btn primary small" id="lvNext">Next Channel</button>` : ""}<button class="btn secondary small" id="lvAgain">Try Again</button><button class="btn secondary small" id="lvClose">Close</button>`;
      const wire = () => {
        const n = $("#lvNext"); if (n) { n.onclick = () => switchLive(1); n.focus(); }
        $("#lvClose").onclick = () => hooks.closePlayer();
        $("#lvAgain").onclick = () => tune();
      };
      api(`/api/live/${cid}/why`).then((r) => r.why || "").catch(() => "").then((why) => {
        if (!pl.info || !pl.info.live || pl.info.id !== cid) return;
        showMsg("This channel isn't working", why || "It might be off air right now, or the link stopped working.", buttons);
        wire();
      });
    });
    h.on(Hls.Events.MANIFEST_PARSED, () => pl.v.play().catch(() => {}));
  }
  pl.hls.loadSource(url);
}
export function switchLive(d) {
  if (!S.LIVE_NOW || S.LIVE_NOW.list.length < 2) return;
  S.LIVE_NOW.i = (S.LIVE_NOW.i + d + S.LIVE_NOW.list.length) % S.LIVE_NOW.list.length;
  tune();
  toast(S.LIVE_NOW.list[S.LIVE_NOW.i].name, 1800);
}

export function start_live_player() {
  document.addEventListener("keydown", (e) => {
    if (!S.EMB) return;
    if (e.key === "Escape") { e.preventDefault(); closeEmbed(); }
    else if (["PageUp", "ChannelUp"].includes(e.key)) stepEmbed(-1);
    else if (["PageDown", "ChannelDown"].includes(e.key)) stepEmbed(1);
  });
}
