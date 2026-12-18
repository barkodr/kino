// The app's own player: launch, results, the Android bridge.
import { ANDROID } from "../util.js";
import { ME, S, hooks, pl } from "../state.js";
import { toast } from "../ui.js";
import { autoReportOn, hlog } from "../errors.js";
import { api } from "../api.js";
import { closeTrailer, stopPreviews } from "../trailers.js";
import { findFocus, focusKey } from "../focus.js";
import { NATIVE_MIN_CODE, appCode } from "./caps.js";
import { checkAppUpdate } from "../app_update.js";
import { recycle } from "../tv.js";
import { START, splashOff, stopWatch } from "./loader.js";
import { liveBackFocus, playLive } from "../live_player.js";




export async function nativePlay(fid, opts) { return nativeLaunch(opts.play2 || { file: fid }, opts); }
export function nativeLaunch(spec, opts) {
  if (appCode() < NATIVE_MIN_CODE) { hlog("app_too_old", { code: appCode() }); checkAppUpdate(true); return false; }
  // A second press while the player is opening is ignored, it used to open two players
  if (Date.now() - S.NATIVE_BUSY < 2500) return null;
  S.NATIVE_BUSY = Date.now();
  S.PLAY_N++;
  stopPreviews(); closeTrailer(); clearInterval(S.HERO_T);
  const t = opts.title;
  const art = t ? { background: t.background || null, logo: t.logo || null } : (opts.art || {});
  const name = (t && t.name) || opts.name || "";
  S.NATIVE = { fid: spec.file || null, spec, opts, started: false };
  pl.title = t || null;
  // Where the remote was, so Back puts it on the same card (kept in case the page is let go while the player is open). startWatch used to remember
  // it, the page no longer runs a start of its own here
  const k0 = focusKey(document.activeElement);
  if (k0) START.focus = k0;
  const fk = START.focus;
  try { sessionStorage.setItem("kino-native", JSON.stringify({ at: Date.now(), titleId: (t && t.id) || null, focus: fk ? { tag: fk.tag, text: (fk.text || "").slice(0, 80), sel: fk.sel || null, sec: fk.sec || null, idx: fk.idx ?? -1 } : null })); } catch (_) {}
  hlog("native_launch", { spec: spec.file || spec.id, from: opts.from || 0 });
  window.KinoAndroid.playNative(JSON.stringify({ play2: spec, from: opts.from != null ? opts.from : 0, title: name, art, ua: navigator.userAgent, autoErrors: autoReportOn() }));
  setTimeout(() => (S.NATIVE_BUSY = 0), 2500);
  return true;
}
// Where the remote was when the app's player opened, kept in case the page was reloaded meanwhile (a low memory TV lets it go)
function nativeFocusBack(kept) {
  const k = START.focus || (kept && kept.focus ? { el: document.createElement("i"), ...kept.focus } : null);
  START.focus = null;
  if (!k) { hlog("focus_back", { none: true }); return; }
  // The page may have been let go and loaded again (a low memory TV): Home is still drawing and puts the remote on its first button meanwhile.
  // The card wins, as soon as it is there (a few seconds at most)
  let n = 0;
  const go = () => {
    if (!pl.el.hidden) return;
    const el = k.el && k.el.isConnected ? k.el : findFocus(k);
    if (el) { if (document.activeElement !== el) el.focus({ preventScroll: false }); hlog("focus_back", { ok: document.activeElement === el, n }); return; }
    if (++n < 20) setTimeout(go, 300); else hlog("focus_back", { ok: false, sel: k.sel || "", text: (k.text || "").slice(0, 40) });
  };
  setTimeout(go, 900);
}


  // the app reloaded this page after the player, so theres no back history to go by

export function start_player_native() {
  window.kinoNativeDone = (r) => {
    const cur = S.NATIVE; S.NATIVE = null; S.NATIVE_BUSY = 0;
    // Everything the player says as it closes goes in the log first, so what happened next can be read in order
    hlog("native_done", r ? { fid: r.fid, ended: !!r.ended, why: r.why || "", pos: Math.round(r.pos || 0), dur: Math.round(r.dur || 0), err: r.error || "", cancelled: !!r.cancelled, hadNative: !!cur } : { empty: true });
    if (!r) { splashOff(); return; }
    let keptStart = null;
    try { keptStart = JSON.parse(sessionStorage.getItem("kino-native") || "null"); } catch (_) {}
    // Live tv just closes, unless they asked for the web player from its error box. The remote goes back to the channel that was
    // on (the player says which, up and down in it change channel), also when the page was reloaded while it was open
    // The Kino player gave up on a channel: the page's own player (hls.js, what a computer uses) takes it over, so it plays instead of an error
    if (r.live && r.error && cur && cur.live && !cur.live.rec) {
      const ch = (cur.live.list || []).find((c) => c.id === r.fid) || cur.live.ch;
      toast("The Kino player couldn't open that channel, trying the web player", 4000);
      return playLive(ch, cur.live.list, { web: true });
    }
    if (r.live && !(cur && cur.live && cur.live.rec)) setTimeout(() => liveBackFocus(r.fid), 150);
    if (cur && cur.live) { if (cur.live.rec && location.hash.startsWith("#/live/rec")) setTimeout(hooks.softRoute, 300); return; }
    if (r.live) return;
    // Back on the player's loading screen: nothing starts, the remote goes back to the card
    if (r.cancelled) {
      hlog("native_cancelled", { fid: r.fid, secs: r.secs });
      S.PLAY_N++; stopWatch();
      try { sessionStorage.removeItem("kino-native"); } catch (_) {}
      splashOff();
      nativeFocusBack(keptStart);
      return;
    }
    // Someone picked Web Player in the player's error box: this video carries on in the page's own player from the same place
    if (r.error && r.fid) return hooks.playFile(r.fid, { ...(cur ? cur.opts : {}), from: r.pos, web: true });
    try { sessionStorage.removeItem("kino-native"); } catch (_) {}
    // The player sends its last place itself as it closes (from the credits, so not always counted as finished). The mark goes a moment after it,
    // when they went at the same time the place could land last and the episode came back as half watched
    const marked = r.ended && r.fid ? new Promise((ok) => setTimeout(ok, 800)).then(() => api("/api/watched", { file_id: r.fid, watched: true })).catch(() => {}) : Promise.resolve();
    splashOff();
    // Redraws the page so resume bars and watched ticks are right, once the finished mark is in (it redrew before it and the episode still looked half watched).
    // The remote goes back to the card after that, the redraw puts it on the first button
    if (ME.profile) Promise.race([marked, new Promise((ok) => setTimeout(ok, 3000))]).then(() => { setTimeout(hooks.softRoute, 300); setTimeout(() => nativeFocusBack(keptStart), 600); });
    else nativeFocusBack(keptStart);
  };
  // The app's player tells the page what happens on its side (5.3 and newer): first_frame once the picture is up. The loading screen behind it can
  // go then, so closing the player later shows the page straight away and not a loading screen left from the start
  window.kinoNativeEvent = (e) => {
    if (!e || e.type !== "first_frame") return;
    hlog("native_first_frame", { fid: e.fid, secs: e.secs });
    if (S.NATIVE) S.NATIVE.started = true;
  };
  if (ANDROID) {
    // After the page comes back (a low memory tv lets it go while the player is open) it picks up the player's result,
    // and tells the server if the page crashed last time so heavy pages can be found. The player is on its own, it never needs the page again
    setTimeout(() => {
      let had = false;
      try {
        const r = window.KinoAndroid.takeResult && window.KinoAndroid.takeResult();
        if (r) { had = true; S.RELOADED = true; window.kinoNativeDone(JSON.parse(r)); }
      } catch (_) {}
      // The page is back after the player (a low memory TV let it go): once it has drawn what it should (the page redraws after 0.3 s and puts the remote back
      // on the card after about a second), the app takes away the picture of the page that covered the screen meanwhile, and lets a Back pressed in between happen
      setTimeout(() => { try { window.KinoAndroid.pageReady && window.KinoAndroid.pageReady(); } catch (_) {} }, had ? 1800 : 0);
      try {
        // The app itself crashed last time (not just the page): tell the server what it was, it shows under Server, App Problems
        const jc = window.KinoAndroid.javaCrash && window.KinoAndroid.javaCrash();
        if (jc) {
          const j = JSON.parse(jc);
          fetch("/api/clientlog", { method: "POST", headers: { "X-Kino": "1", "Content-Type": "application/json" }, credentials: "same-origin",
            body: JSON.stringify({ kind: "app crashed", page: "", device: j.device, detail: `Android ${j.android} (${j.sdk}): ${j.stack}` }) }).catch(() => {});
        }
      } catch (_) {}
      try {
        const c = window.KinoAndroid.lastCrash && window.KinoAndroid.lastCrash();
        if (c) {
          const j = JSON.parse(c);
          fetch("/api/clientlog", { method: "POST", headers: { "X-Kino": "1", "Content-Type": "application/json" }, credentials: "same-origin",
            body: JSON.stringify({ kind: j.crashed ? "page crashed" : "page killed for memory", page: (j.url || "").replace(location.origin, ""), device: j.device,
              detail: `${j.free_mb} MB free of ${j.total_mb} MB, Android ${j.android}` }) }).catch(() => {});
        }
      } catch (_) {}
    }, 1200);
  }
  // Android saying memory is low: every picture not on screen right now is let go
  window.kinoTrim = () => { S.RECYCLE_TIGHT = true; recycle(); setTimeout(() => (S.RECYCLE_TIGHT = false), 60000); };
}
