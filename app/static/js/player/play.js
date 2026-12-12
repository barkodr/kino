// Starting playback in the page: playFile, startHls.
import { $, clock, epLabel, nice } from "../util.js";
import { S, pl } from "../state.js";
import { hlog } from "../errors.js";
import { api } from "../api.js";
import { closeTrailer, stopPreviews } from "../trailers.js";
import { isSafari, loadHls, moreSources, pos, wakeUi } from "./core.js";
import { codecOk, deviceCaps, useNative, videoOk, vtNeeded, wantChannels } from "./caps.js";
import { LOAD, START, errorBox, loadArt, loadHide, loadLogo, loadNote, loadPhase, loadShow, spinner, splashUp, startWatch } from "./loader.js";
import { hasSurround, loadSubs, pickAudio, subDelayGet, subLook } from "./tracks.js";
import { nativePlay } from "./native.js";
import { playSource } from "./play2.js";
import { closePlayer, hlsRestart, nowPlaying, plog, saveProgress } from "./session.js";
import { nextSource } from "./sources.js";
import { prepFailed, prepareSource } from "./prepare.js";
import { buildMenus } from "./menus.js";
import { setupDeviceButtons } from "./cast.js";

export async function playFile(fid, opts = {}) {
  // An online source is started by the server (the play call), then comes back here with what the player needs
  if (String(fid).startsWith("s") && !opts.info && !opts.offlineInfo) return playSource(fid, opts);
  if (!opts.web && useNative()) return nativePlay(fid, opts);
  pl.opts = opts;
  // Each press gets a number, anything still loading from an earlier press stops when it sees a newer one
  const my = ++S.PLAY_N;
  const watchFresh = !START.t;
  stopPreviews(); closeTrailer();
  const chain = !!opts.chain && LOAD.on;
  closePlayer(true, chain);
  clearInterval(S.HERO_T);
  pl.el.hidden = false;
  document.body.style.overflow = "hidden";
  spinner(false);
  const tt = opts.title;
  if (!chain) loadShow(tt ? { background: tt.background, logo: tt.logo } : opts.art, tt ? tt.name : opts.name || "");
  else loadArt(tt ? { background: tt.background, logo: tt.logo } : opts.art, tt ? tt.name : opts.name || "");
  loadPhase(2, "Getting the file ready");
  if (opts.note) loadNote(opts.note);
  startWatch(() => playFile(fid, { ...opts }), watchFresh, fid, opts.from);
  $("#pMsg").hidden = true;
  $("#upNext").hidden = true;
  $("#skipIntro").hidden = true;
  $("#subsLayer").innerHTML = "";
  let info;
  try { info = opts.offlineInfo || opts.info || await api(`/api/file/${fid}`); } catch (e) {
    if (my !== S.PLAY_N) return;
    // A source that wont even open moves on to the next one by itself (that was a dead end before, with only a message)
    if (S.SOURCES && S.SOURCES.list.some((x) => x.id === fid) && moreSources(fid) && nextSource(fid, opts.from, /busy|429/i.test(e.message) ? "That source is busy" : "That source didn't open")) return;
    loadHide(); errorBox(e.message, { stopped: false, again: () => { splashUp(null, "", ""); playFile(fid, { ...opts, chain: true }); } }); return;
  }
  if (my !== S.PLAY_N || pl.el.hidden) return;
  loadArt(info.art, (opts.title && opts.title.name) || info.show || info.name);
  if (!$("#plLogo").textContent.trim() && !$("#plLogo img")) loadLogo(info.art, info.show || info.name);
  pl.cookieless = false;
  pl.info = info; pl.cues = null; pl.subId = null; pl.upNextShown = false; pl.introSkipped = false; pl.fakeAsked = false; pl.greenChecked = false; pl.frameAt = 0;
  pl.playedAt = 0; pl.stalls = []; pl.bufStart = 0; pl.lastSeek = 0; pl.stallAskedAt = 0; pl.ch = 0; pl.stallDismissed = false; pl.sameRetries = 0; pl.hlsRestarts = []; pl.ad = 0; pl.openAt = Date.now(); pl.startLogged = false;
  pl.vtTried = false; pl.decision = ""; pl.decisionWhy = ""; pl.firstFrameAt = 0; pl.infoLogged = false;
  pl.title = opts.title || null;
  const prefs = info.prefs || {};
  subLook(prefs);
  pl.subDelay = subDelayGet(info.id);

  // Picks the audio and subtitles from the profile settings
  pl.audio = pickAudio(info, prefs.audio_lang);
  const t = opts.title;
  $("#pTitle").textContent = t ? t.name : info.name;
  nowPlaying(info, t);
  if (info.stream && info.src) {
    $("#pSub").textContent = [info.season != null ? epLabel(info.season, info.episode) : "", nice(info.ep_name || ""), ...(info.badges || [])].filter(Boolean).join("  ");
    buildMenus();
    setupDeviceButtons();
    // The same as the app's player: an addon's source gets its link on the server first, while this loading screen says so
    if (!info.cdn) {
      const p = await prepareSource(fid, my);
      if (p === false || my !== S.PLAY_N || pl.info !== info) return;
      if (p) { closePlayer(true, true); prepFailed(fid, opts.from, p); return; }
    }
    // A source whose picture this screen can't show (known from an earlier look, or it showed no picture here before): the server converts it
    // Also a source with surround sound on a screen that asked for it: played as it is, this browser would do whatever it does with the file's own
    // sound (an mkv with EAC3 or DTS often comes out as stereo or nothing). Through the server the sound is AAC 5.1, and the picture is copied when
    // the screen can show it as it is (the server decides), so nothing is re-encoded for it
    const picture = !videoOk(info.video) || vtNeeded(info);
    // A title that doesn't say what sound the file has can still have 5.1 in it (VLC shows it). The server looks once (kept for next time) and the
    // answer decides, only on a screen that asked for surround
    if (info.convert && !picture && wantChannels() >= 6 && !hasSurround(info) && !info.sound_looked) {
      info.sound_looked = true;
      loadNote("checking the sound");
      const look = await Promise.race([api(`/api/sound/${encodeURIComponent(info.id)}`).catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 13000))]);
      if (my !== S.PLAY_N || pl.info !== info) return;
      if (look && look.looked) {
        info.badges = look.badges;
        if (look.duration && !info.duration) info.duration = look.duration;
        // Any surround track in it counts, and then the player's pick (the surround one in the profile's language) is made from the real list
        if ((look.audio || []).some((a) => (a.channels || 0) >= 3)) { info.audio = look.audio; info.default_audio = look.default_audio; pl.audio = pickAudio(info, prefs.audio_lang); }
        else if ((look.audio || []).length === 1) info.audio = look.audio;
        hlog("sound_looked", { fid: info.id, badges: (look.badges || []).join(" "), tracks: (look.audio || []).length });
      }
    }
    if (info.convert && (picture || (wantChannels() >= 6 && hasSurround(info)))) {
      await startHls(opts.from != null ? opts.from : info.resume || 0, picture ? { vt: true } : {});
      pl.evStarted = false; pl.subUserSet = false;
      pl.saveT = setInterval(saveProgress, 10000);
      wakeUi();
      return;
    }
    pl.mode = "direct";
    loadPhase(3, "Starting");
    // An addon set to Direct Play gives a link of its own that this device fetches itself (the server isn't carrying the video), if that
    // doesn't play it goes back through the server below
    let viaCdn = !!info.cdn;
    pl.v.src = info.cdn || info.src;
    // A debrid source has to get the file ready first, which can take a while (the server gives up on it after 15 seconds)
    const slowT = setTimeout(() => { if (pl.info === info && my === S.PLAY_N && LOAD.on) loadNote("the source may still be getting it ready"); }, 6000);
    pl.v.addEventListener("loadedmetadata", () => clearTimeout(slowT), { once: true });
    pl.v.addEventListener("playing", () => clearTimeout(slowT), { once: true });
    const from = opts.from != null ? opts.from : info.resume || 0;
    pl.v.addEventListener("loadedmetadata", () => { if (pl.info !== info || my !== S.PLAY_N) return; if (from && from < pl.v.duration - 10) pl.v.currentTime = from; }, { once: true });
    let retried = false;
    pl.v.addEventListener("error", async function onErr() {
      if (pl.info !== info || my !== S.PLAY_N) return;
      clearTimeout(slowT);
      const code = pl.v.error && pl.v.error.code;
      if (code === 1) { pl.v.addEventListener("error", onErr, { once: true }); return; }   // aborted on purpose, not a real problem
      if (viaCdn) {
        viaCdn = false;
        const at0 = pl.v.currentTime || (opts.from || 0);
        pl.v.addEventListener("error", onErr, { once: true });
        pl.v.src = info.src;
        pl.v.addEventListener("loadedmetadata", () => { if (pl.info !== info || my !== S.PLAY_N) return; if (at0) pl.v.currentTime = at0; }, { once: true });
        pl.v.play().catch(() => {});
        return;
      }
      // A picture this browser can't decode (3) or a file it can't read (4): the server converts it, once, if it can
      if ((code === 3 || code === 4) && info.convert && !pl.vtTried) {
        plog("no_picture", null, { why: `media error ${code}`, mode: "direct", codec: info.vdesc || "" });
        startHls(pl.v.currentTime || (opts.from || 0), { vt: true });
        return;
      }
      // Online sources often stall on the first try, one more go before saying it won't play
      // A format this browser can't play, or still failing after the retry: the next source if there is one
      // It was playing fine and then broke, nearly always right after a seek: the same source gets another go from
      // there instead of being called broken and swapped out
      if (pl.playedAt && pl.sameRetries < 2) {
        pl.sameRetries++;
        const at = pl.v.currentTime || 0;
        pl.v.addEventListener("error", onErr, { once: true });
        spinner(true);
        pl.v.src = info.src;
        pl.v.addEventListener("loadedmetadata", () => { if (pl.info !== info || my !== S.PLAY_N) return; if (at) pl.v.currentTime = at; }, { once: true });
        pl.v.play().catch(() => {});
        return;
      }
      if ((retried || code !== 2) && moreSources(info.id)) { closePlayer(true, true); if (nextSource(info.id, opts.from)) return; }
      if (!retried && code === 2) {
        retried = true;
        const at = pl.v.currentTime || (opts.from || 0);
        pl.v.addEventListener("error", onErr, { once: true });
        pl.v.src = info.src;
        pl.v.addEventListener("loadedmetadata", () => { if (pl.info !== info || my !== S.PLAY_N) return; if (at) pl.v.currentTime = at; }, { once: true });
        pl.v.play().catch(() => {});
        return;
      }
      // Asks the server what went wrong, so a blocked redirect says where it was going instead of a vague message
      let why = "The source may be slow, or this browser can't play its format. Try another source or save it to the Library.";
      try { const r = await fetch(info.src, { headers: { Range: "bytes=0-0" }, credentials: "same-origin" }); if (!r.ok) { const j = await r.json().catch(() => null); if (j && j.detail) why = j.detail; } } catch (_) {}
      errorBox(why, { again: () => playFile(info.id, { ...(pl.opts || {}), from: pos(), chain: true }), next: info.stream && moreSources(info.id) ? () => { splashUp(null, "", "Getting the file ready", 2); nextSource(info.id, pos(), "That source didn't play"); } : null });
    }, { once: true });
    pl.v.play().catch(() => {});
    pl.v.playbackRate = pl.rate;
    api(`/api/addon-subs/${fid}`).then((r) => {
      if (!pl.info || pl.info.id !== fid || !r.subs.length) return;
      const mine = (x) => (prefs.sub_lang && x.lang.startsWith(prefs.sub_lang) ? 0 : 1);
      info.subs = r.subs.slice().sort((a, b) => mine(a) - mine(b));
      buildMenus();
      if (prefs.sub_lang && !pl.subId) { const s = info.subs.find((x) => x.lang.startsWith(prefs.sub_lang)); if (s) loadSubs(s.id, true); }
    }).catch(() => {});
    pl.evStarted = false; pl.subUserSet = false;
    pl.saveT = setInterval(saveProgress, 10000);
    wakeUi();
    return;
  }
  const f = t && t.files.find((x) => x.id === fid);
  $("#pSub").textContent = info.stream ? [info.season != null ? epLabel(info.season, info.episode) : "", nice(info.ep_name || ""), ...(info.badges || [])].filter(Boolean).join("  ")
    : t && t.kind === "series" && f ? [`${epLabel(f.season, f.episode)}${f.ep_name ? "  " + nice(f.ep_name) : ""}`, ...(info.badges || [])].join("  ") : (info.badges || []).join("  ");
  buildMenus();
  setupDeviceButtons();
  const start = opts.from != null ? opts.from : (info.stream && info.resume) || 0;
  const vcodec = info.video && info.video.codec;

  if (info.direct && codecOk(vcodec) && videoOk(info.video) && !vtNeeded(info) && pl.audio === info.default_audio) {
    pl.mode = "direct";
    loadPhase(3, "Starting");
    loadNote(["Direct play", vcodec && vcodec.toUpperCase(), ...(info.badges || [])].filter(Boolean).join(" · "));
    pl.v.src = `/api/stream/${fid}/direct`;
    pl.v.addEventListener("loadedmetadata", () => { if (pl.info !== info || my !== S.PLAY_N) return; if (start) pl.v.currentTime = start; }, { once: true });
    pl.v.play().catch(() => {});
  } else {
    // The server copies the picture when this screen decodes it, and converts it (8 bit H.264) when it doesn't. A browser that can't decode the
    // video at all used to get "This browser can't play this video", the server converts it now
    await startHls(start, { vt: vtNeeded(info) });
  }
  pl.v.playbackRate = pl.rate;
  const pickSub = () => {
    if (!prefs.sub_lang || pl.subId || pl.subUserSet) return;
    const s = info.subs.find((x) => !x.forced && (x.lang === prefs.sub_lang || x.label.startsWith(prefs.sub_lang)));
    if (s) loadSubs(s.id, true);
  };
  pickSub();
  pl.subUserSet = false;
  // Subtitles from addons come in after the video starts so a slow addon never holds up playback
  api(`/api/addon-subs/${fid}`).then((r) => {
    if (!pl.info || pl.info.id !== fid || !r.subs.length) return;
    const mine = (x) => (prefs.sub_lang && x.lang.startsWith(prefs.sub_lang) ? 0 : 1);
    info.subs = info.subs.concat(r.subs.slice().sort((a, b) => mine(a) - mine(b)));
    buildMenus();
    pickSub();
  }).catch(() => {});
  pl.evStarted = false;
  pl.saveT = setInterval(saveProgress, 10000);
  wakeUi();
}

// o.vt: convert the picture whatever the server would pick (it showed no picture when copied or played directly). Remembered for the rest of
// this play, so a restart after a pause or a seek converts it again
export async function startHls(t, o = {}) {
  // Moving on to another source closes this one first, anything still on its way here from the old one has nothing to start
  if (!pl.info) return;
  if (o.vt) pl.vtTried = true;
  const vt = !!pl.vtTried;
  const my = S.PLAY_N;
  // Every call gets its own number, if a newer one starts while this waits for the server this one stands down
  const mine = pl.hlsSeq = (pl.hlsSeq || 0) + 1;
  if (!LOAD.on) spinner(true);
  $("#pMsg").hidden = true;
  if (pl.hls) { pl.hls.destroy(); pl.hls = null; }
  // hls.js loads while the server gets the stream going, Safari plays it itself and never needs it
  const hp = isSafari && pl.v.canPlayType("application/vnd.apple.mpegurl") ? null : loadHls().catch(() => {});
  let r;
  const vc = pl.info.video || {};
  loadPhase(3, "Starting");
  const au = (pl.info.audio || []).find((x) => x.n === pl.audio);
  const conv = vt || (vc.codec && (!["h264", "hevc", "av1", "vp9"].includes(vc.codec) || !videoOk(vc)));
  loadNote([o.vt ? "Switching to a compatible stream" : "", conv ? "converting the video for this screen" : "", au && au.label, vc.dovi && !conv ? "Dolby Vision to HDR" : "", t > 1 ? `from ${clock(t)}` : ""].filter(Boolean).join(" · "));
  try {
    const body = { t, audio: pl.audio, hevc: pl.cookieless ? false : codecOk("hevc"), ad: pl.ad || 0 };
    if (!pl.cookieless) { body.caps = deviceCaps(); body.ch = pl.ch || wantChannels(); }
    if (vt) body.vt = true;
    r = await api(`/api/${pl.cookieless ? "cast" : "play"}/${pl.info.id}`, body);
    pl.decision = r.decision || (vt ? "transcode" : "copy"); pl.decisionWhy = r.why || "";
    // The real length of the video. A converted stream is made as it plays, so what the video element says grows from a few seconds to the whole
    // thing (0:00 of 0:20, then 1:20 ...) and that also looked like a 2 minute fake copy. The server's probe knows the whole length
    if (r.duration && !pl.info.duration) pl.info.duration = r.duration;
    // What is being sent, "Converted · 5.1" or "Converted · Stereo"
    if (r.sound) loadNote(`Converted · ${r.sound === "stereo" ? "Stereo" : r.sound}`);
    // What is really being sent stays in the header (the badges only say what the file has): "5.1 sound" while it plays
    const ps = $("#pSub"); if (ps && r.sound) ps.textContent = `${ps.textContent.replace(/\s*\S+ sound$/, "")}${r.sound !== "stereo" ? `  ${r.sound} sound` : ""}`.trim();
    if (pl.cookieless) r.url = location.origin + r.url;  // for AirPlay, a link that works without this page's login
  } catch (e) {
    if (my !== S.PLAY_N || !pl.info || mine !== pl.hlsSeq) return;
    loadHide();
    const inf = pl.info;
    errorBox(e.message, { again: () => startHls(t, o), next: inf.stream && moreSources(inf.id) ? () => { splashUp(null, "", "Getting the file ready", 2); nextSource(inf.id, t, "That source didn't play"); } : null });
    return;
  }
  if (pl.el.hidden || my !== S.PLAY_N || mine !== pl.hlsSeq) { api(`/api/play/${r.sid}/stop`, {}).catch(() => {}); return; }
  if (hp) {
    await hp;
    if (pl.el.hidden || my !== S.PLAY_N || mine !== pl.hlsSeq) { api(`/api/play/${r.sid}/stop`, {}).catch(() => {}); return; }
  }
  pl.mode = "hls"; pl.sid = r.sid; pl.offset = r.offset;
  loadNote("buffering");
  // Safari plays the stream itself which keeps AirPlay working, everyone else uses hls.js
  if (isSafari && pl.v.canPlayType("application/vnd.apple.mpegurl")) {
    pl.v.src = r.url;
  } else if (window.Hls && Hls.isSupported()) {
    // startPosition 0 cause the playlist is still growing and hls.js would otherwise jump to the end
    const h = new Hls({ startPosition: 0, maxBufferLength: 60, backBufferLength: 120, manifestLoadingMaxRetry: 6, levelLoadingMaxRetry: 6, fragLoadingMaxRetry: 6 });
    pl.hls = h;
    // Download speed for the loading screen, from the segments hls.js fetches
    h.on(Hls.Events.FRAG_LOADED, (_, d) => {
      const st = d.frag && d.frag.stats, b = st && (st.total || st.loaded);
      const ms = st && st.loading ? st.loading.end - st.loading.start : 0;
      if (b && ms > 0) loadNote(`${(b * 8 / ms / 1000).toFixed(1)} Mbps`);
      // A piece that took over 4 seconds to come in, mostly a slow line or a busy server
      if (ms > 4000) plog("slow_piece", ms / 1000, { mb: Math.round(b / 1e5) / 10, sn: d.frag.sn });
    });
    h.on(Hls.Events.ERROR, (_, d) => {
      if (pl.hls !== h) return;
      // At most one in 10 seconds unless it stopped playback, a flaky line can throw a lot of these. Its logged before the
      // restart below so a 410 or 404 that starts the stream again shows up too
      if (d.fatal || (d.details !== Hls.ErrorDetails.BUFFER_STALLED_ERROR && Date.now() - (pl.hlsErrAt || 0) > 10000)) { pl.hlsErrAt = Date.now(); plog("hls_error", null, { details: d.details, fatal: !!d.fatal, code: d.response && d.response.code }); }
      // The server says this stream is gone (410: its ffmpeg stopped, the Storage Box dropped. 404: the session was cleaned up
      // after a long pause or the laptop sleeping). Retrying the same piece cant work, it used to retry for about a minute and
      // then stop, so it starts again from here straight away
      const code = d.response && d.response.code;
      if ((code === 410 || code === 404) && (d.details === Hls.ErrorDetails.FRAG_LOAD_ERROR || d.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR) && hlsRestart()) return;
      if (!d.fatal) return;
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR) h.recoverMediaError();
      else if (!hlsRestart()) {
        const inf = pl.info;
        errorBox("The stream was interrupted.", { stopped: true, again: () => startHls(pos()), next: inf && inf.stream && moreSources(inf.id) ? () => { splashUp(null, "", "Getting the file ready", 2); nextSource(inf.id, pos(), "That source stopped"); } : null });
      }
    });
    h.loadSource(r.url);
    h.attachMedia(pl.v);
  } else {
    pl.v.src = r.url;
  }
  pl.v.play().catch(() => {});
  pl.v.playbackRate = pl.rate;
  // The stream starts on a keyframe, which can be a few seconds before the spot you asked for (that's also what Resync
  // Now does, it asks for where you are). Once enough of it is made it jumps forward to the exact spot, the sound is
  // lined up with the picture from the start so this is safe
  const lead = t - r.offset, sid0 = r.sid;
  if (lead > 1 && lead < 40) {
    const jump = () => {
      if (pl.sid !== sid0) return pl.v.removeEventListener("progress", jump);
      const se = pl.v.seekable.length ? pl.v.seekable.end(pl.v.seekable.length - 1) : 0;
      if (pl.v.readyState >= 1 && se > lead + 1) { pl.v.removeEventListener("progress", jump); pl.v.currentTime = lead; }
    };
    pl.v.addEventListener("progress", jump);
    setTimeout(() => pl.v.removeEventListener("progress", jump), 20000);
  }
}