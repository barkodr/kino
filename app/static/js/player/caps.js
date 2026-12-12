// What the screen decodes, surround setting, converted picture memory.
import { ANDROID, TV } from "../util.js";
import { pl } from "../state.js";


export function codecOk(codec) {
  const MS = window.ManagedMediaSource || window.MediaSource;
  const types = { h264: 'video/mp4; codecs="avc1.640028"', hevc: 'video/mp4; codecs="hvc1.1.6.L150.90"', av1: 'video/mp4; codecs="av01.0.08M.08"', vp9: 'video/mp4; codecs="vp09.00.40.08"' };
  const t = types[codec];
  if (!t) return true;
  return (MS && MS.isTypeSupported && MS.isTypeSupported(t)) || pl.v.canPlayType(t) !== "";
}

// What this screen's video decoders can do, as the server's parse_caps reads it: the tallest picture per codec (and its 10 bit profile), 0 for
// none. The app (5.4) asks Android itself (KinoAndroid.videoCaps), a browser is asked through MediaSource with the exact profile, so a TV
// whose web video says yes to HEVC but not to HEVC Main 10 gets that file converted instead of playing its sound over black. Kept per device
const CAPS_KEY = "kino-caps-v1";
let CAPS = null;
export function deviceCaps() {
  if (CAPS) return CAPS;
  try { if (window.KinoAndroid && typeof window.KinoAndroid.videoCaps === "function") { CAPS = JSON.parse(window.KinoAndroid.videoCaps()); return CAPS; } } catch (_) {}
  try { const k = JSON.parse(localStorage.getItem(CAPS_KEY) || "null"); if (k && Date.now() - k.at < 7 * 86400000 && k.ua === navigator.userAgent) { CAPS = k.caps; return CAPS; } } catch (_) {}
  const MS = window.ManagedMediaSource || window.MediaSource;
  const ok = (t) => { try { return !!((MS && MS.isTypeSupported && MS.isTypeSupported(t)) || pl.v.canPlayType(t) !== ""); } catch (_) { return false; } };
  const h = (t) => (ok(t) ? 1080 : 0);
  CAPS = {
    v: 1, src: "web", avc: h('video/mp4; codecs="avc1.640028"'), avc10: h('video/mp4; codecs="avc1.6E0028"'),
    hevc: h('video/mp4; codecs="hvc1.1.6.L120.90"'), hevc10: h('video/mp4; codecs="hvc1.2.4.L120.90"'),
    av1: h('video/mp4; codecs="av01.0.08M.08"'), av110: h('video/mp4; codecs="av01.0.08M.10"'),
    vp9: h('video/mp4; codecs="vp09.00.40.08"'), vp910: h('video/mp4; codecs="vp09.02.40.10"'), mpeg2: 0, dv: ok('video/mp4; codecs="dvh1.08.06"') ? 1 : 0,
    hdr: window.matchMedia && matchMedia("(dynamic-range: high)").matches ? 1 : 0,
  };
  // 4K where the browser says it decodes it smoothly (MediaCapabilities), else 1080p at most. Ready for the next play
  const big = { avc: "avc1.640033", hevc: "hvc1.1.6.L153.90", hevc10: "hvc1.2.4.L153.90", av1: "av01.0.12M.08", av110: "av01.0.12M.10", vp9: "vp09.00.51.08", vp910: "vp09.02.51.10" };
  const caps = CAPS;
  if (navigator.mediaCapabilities && navigator.mediaCapabilities.decodingInfo) {
    Promise.all(Object.entries(big).filter(([k]) => caps[k]).map(([k, c]) => navigator.mediaCapabilities.decodingInfo({ type: "media-source", video: { contentType: `video/mp4; codecs="${c}"`, width: 3840, height: 2160, bitrate: 20e6, framerate: 24 } })
      .then((r) => { if (r.supported && r.smooth) caps[k] = 2160; }).catch(() => {})))
      .then(() => { try { localStorage.setItem(CAPS_KEY, JSON.stringify({ at: Date.now(), ua: navigator.userAgent, caps })); } catch (_) {} });
  }
  return CAPS;
}
// Surround sound, one setting per device (Settings, Playback): Auto, Off, 5.1 or 7.1. What the screen asks the server for is a channel count, 2 (stereo,
// the default), 6 or 8. Auto asks the browser how many channels its audio output has: 6 or more means surround. That can be wrong (Windows can send the
// browser to an output that isn't the default one, a TV over HDMI often says 2) so the manual choices always work. In the app the player asks Android itself
export const SURR_KEY = "kino-surround";
export const surroundSetting = () => { try { const v = localStorage.getItem(SURR_KEY); return ["auto", "off", "6", "8"].includes(v) ? v : "auto"; } catch (_) { return "auto"; } };
let AUTO_CH = null;
function autoChannels() {
  if (AUTO_CH !== null) return AUTO_CH;
  let n = 2;
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    if (C) { const c = new C(); n = c.destination.maxChannelCount || 2; if (c.close) c.close().catch(() => {}); }
  } catch (_) {}
  AUTO_CH = n >= 8 ? 8 : n >= 6 ? 6 : 2;
  return AUTO_CH;
}
export function wantChannels() {
  try { if (window.KinoAndroid && typeof window.KinoAndroid.audioChannels === "function") return window.KinoAndroid.audioChannels(); } catch (_) {}
  const v = surroundSetting();
  return v === "off" ? 2 : v === "6" ? 6 : v === "8" ? 8 : autoChannels();
}
export const liveUrl = (id) => `/api/live/${id}/index.m3u8${wantChannels() > 2 ? `?ch=${wantChannels()}` : ""}`;
// The same rules as the server's video_playable: can this screen show this video (a probe of it) as it is
export function videoOk(v) {
  if (!v || !v.codec) return true;
  const c = deviceCaps(), key = { h264: "avc", hevc: "hevc", av1: "av1", vp9: "vp9", mpeg2video: "mpeg2" }[v.codec];
  if (!key) return codecOk(v.codec);
  let bits = v.bits || (/\b10\b/.test(String(v.profile || "")) ? 10 : 8);
  if (v.dovi && !c.dv) { if (v.dv_profile === 5) return false; bits = Math.max(bits, 10); }
  const have = c[bits > 8 ? key + "10" : key] || 0;
  return have > 0 && (!v.height || v.height <= have + 16);
}
// Titles (by codec and size) that showed no picture on this device: they go straight to the converted picture next time
const VT_KEY = "kino-vt-v1";
const vtPrint = (v) => (v && v.codec ? [v.codec, v.profile || "", v.bits || "", v.height || "", v.transfer || "", v.dv_profile || ""].join("|") : "");
export function vtNeeded(info) {
  try { const l = JSON.parse(localStorage.getItem(VT_KEY) || "[]"); return l.includes(info.id) || (!!vtPrint(info.video) && l.includes(vtPrint(info.video))); } catch (_) { return false; }
}
export function vtRemember(info) {
  try { const l = JSON.parse(localStorage.getItem(VT_KEY) || "[]").filter((x) => x !== info.id && x !== vtPrint(info.video)); l.push(info.id); if (vtPrint(info.video)) l.push(vtPrint(info.video)); localStorage.setItem(VT_KEY, JSON.stringify(l.slice(-60))); } catch (_) {}
}

// ---------------------------------------------------------- the android app's own player
// In the app videos go to exoplayer, the tv's hardware decoder plays them directly. The web player is still there as
// a setting on this device, and as the backup if the app player cant play something
export const NATIVE_KEY = "kino-native";
// The app's own player, unless it crashed on this device (the app notes that, and videos use the web player until it is turned back on in Settings)
export const playerBroken = () => { try { return typeof window.KinoAndroid.playerBroken === "function" && window.KinoAndroid.playerBroken(); } catch (_) { return false; } };
export const nativeOk = () => ANDROID && typeof window.KinoAndroid.playNative === "function" && !playerBroken();
// A TV always plays in the app's own player: the web player (the page's own <video>) can show one frozen picture with sound on some TVs. Everywhere
// else the choice in Settings counts
export const useNative = () => { if (!nativeOk()) return false; if (TV) return true; try { return localStorage.getItem(NATIVE_KEY) !== "0"; } catch (_) { return true; } };
// The player chosen in Settings: the app's own (exo), the device's (android) or the page's (web)
export const defaultPlayer = () => {
  if (!useNative()) return "web";
  try { return typeof window.KinoAndroid.player === "function" && window.KinoAndroid.player() === "android" ? "android" : "exo"; } catch (_) { return "exo"; }
};
// The app's player does the whole start by itself (PlayerActivity asks the server's /api/play2 and shows its steps on the one loading screen), so this
// only says what to play and what the loading screen shows, and the player opens at once. The page draws no loading screen of its own on Android and
// is not needed again until the player closes (a low memory TV can let it go meanwhile). An app from before the player did this has to update first
export const NATIVE_MIN_CODE = 51;
export const appCode = () => { try { return window.KinoAndroid.versionCode ? window.KinoAndroid.versionCode() : 0; } catch (_) { return 0; } };