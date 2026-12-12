// Error reports (automatic and the Report Error button), the page's last steps (hlog), broken picture handling.
import { $, ANDROID, TV } from "./util.js";
import { ME, S, pl } from "./state.js";
import { toast } from "./ui.js";


// Error reports. Every error the page hits is sent to the server by itself (Settings, Send Error Reports Automatically, on unless it is turned off),
// once per kind and message a minute and at most 30 a visit, so a loop can't flood it. The server counts the same error again instead of adding it.
// Report Error buttons (every error box and error page) send the same thing by hand and add the player's state. 4xx answers are not errors (a wrong
// code, a missing title), only broken pages, scripts and servers (5xx, no answer) are
const ERR_SEEN = new Map();
let ERR_SENT = 0;
export const autoReportOn = () => !!(ME && ME.profile && !(ME.profile.prefs && ME.profile.prefs.auto_error_reports === false));
export const errContext = () => {
  const i = typeof pl !== "undefined" && pl.info ? pl.info : {};
  return { app: typeof ANDROID !== "undefined" && ANDROID && window.KinoAndroid.version ? window.KinoAndroid.version() : "web", fid: i.id || "", page: location.hash.split("?")[0],
    title: typeof pl !== "undefined" && pl.el && !pl.el.hidden && $("#pTitle") ? $("#pTitle").textContent : "", events: typeof EVLOG !== "undefined" ? EVLOG.slice(-40) : [],
    state: `${TV ? "tv " : ""}${typeof pl !== "undefined" ? (pl.mode || "") : ""}`.trim() };
};
export function autoReport(kind, message) {
  try {
    if (S.OFFLINE || !autoReportOn()) return;
    const msg = String(message || "").slice(0, 300), key = kind + msg, now = Date.now();
    if (ERR_SENT >= 30 || now - (ERR_SEEN.get(key) || 0) < 60000) return;
    ERR_SEEN.set(key, now); ERR_SENT++;
    fetch("/api/error-report", { method: "POST", keepalive: true, credentials: "same-origin", headers: { "X-Kino": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ auto: true, kind, stage: kind, message: msg, ...errContext() }) }).catch(() => {});
  } catch (_) {}
}
// The next episode's sources (and the file's details, which probes it) are looked up a while after an episode starts, so pressing Next only has
// to open what is already known. Before, all of it started after the press and a slow addon or a cold Storage Box file meant a long wait
// What happened moving from one episode to the next, into the playback log (Server, Playback) so a next episode that didnt start can be traced
// The last 40 steps this page took, kept for the Report Error button (a report holds them)
const EVLOG = [];
export function hlog(stage, data) {
  const d = { stage, ...(data || {}), app: ANDROID && window.KinoAndroid.version ? window.KinoAndroid.version() : "", tv: TV };
  try { console.info("kino handoff", JSON.stringify(d)); } catch (_) {}
  try { EVLOG.push(`${new Date().toLocaleTimeString()} ${stage} ${JSON.stringify(data || {})}`); if (EVLOG.length > 40) EVLOG.shift(); } catch (_) {}
  if (S.OFFLINE) return;
  try {
    fetch("/api/playlog", { method: "POST", keepalive: true, credentials: "same-origin", headers: { "X-Kino": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ events: [{ kind: "handoff", media: String((data && (data.fid || data.ep || data.from)) || ""), secs: null, data: d, ago: 0 }] }) }).catch(() => {});
  } catch (_) {}
}

export function start_errors() {
  // Anything that throws without being caught ends up as a short message instead of nothing happening
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason, m = r && r.message;
    if (!m || m === "pick profile" || (r && r.name === "AbortError")) return;
    console.warn(r);
    if (!(r && r.status && r.status < 500)) autoReport("script", `${m} ${r && r.stack ? String(r.stack).split("\n")[1] || "" : ""}`);
    toast(m.length > 90 ? "Something went wrong" : m, 5000);
  });
  window.addEventListener("error", (e) => {
    if (e.target && e.target !== window) return;   // a picture or script that didn't load, those have their own handling
    autoReport("script", `${e.message || "error"} ${e.filename ? e.filename.split("/").pop() : ""}:${e.lineno || 0}`);
  });
}
