// Environment flags (TV, Android, lite), DOM helpers and text and number formatting.


// ---------------------------------------------------------- helpers
export const $ = (s, r = document) => r.querySelector(s);
// Set when running inside the kino android app, and on android tv / fire tv
export const ANDROID = /KinoAndroid/.test(navigator.userAgent) && !!window.KinoAndroid;
export const TV = /KinoTV/.test(navigator.userAgent) || /[?&]tv=1/.test(location.search);
// Added to the home screen it is an app, so pinch and double tap zoom are switched off like in the Android app. In a normal browser
// tab pinching still works, zooming is a real need there. Safari ignores user-scalable=no a lot of the time so it also stops its
// own gesture events and any two finger move
const STANDALONE = navigator.standalone === true || (window.matchMedia && matchMedia("(display-mode: standalone)").matches);
// With the drag gone, letting go of a poster that was dragged on counts as a click and opens it, so a mouse click that moved a fair way is ignored
let mDown = null;
// TVs and low memory devices get a lighter version: smaller pictures, no glass blur, fewer effects. Everything else is untouched
export const LITE = TV || (navigator.deviceMemory && navigator.deviceMemory <= 2);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export const app = $("#app");
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Hashes come from the address bar so they can hold broken percent codes, this never throws
export const safeDecode = (x) => { try { return decodeURIComponent(x); } catch (_) { return x; } };
// w asks the server for a smaller copy, full size pictures are only used for the big hero
export const img = (u, trim, w) => (u ? "/api/img?u=" + encodeURIComponent(u) + (trim ? "&trim=1" : "") + (w ? "&w=" + w : "") : "");
// Tvs get smaller copies again, they hold every picture in memory and run out much sooner than a computer
export const PW = () => (LITE ? 240 : 342);
export const WW = () => (LITE ? 480 : 640);
export const LW = () => (LITE ? 640 : 0);
export const hue = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
export const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const bytes = (b, d = 1) => {
  if (b == null) return "–";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (b >= 1000 && i < u.length - 1) { b /= 1000; i++; }
  return `${b.toFixed(i < 2 ? 0 : d)} ${u[i]}`;
};
export const rate = (b) => (b == null ? "–" : bytes(b) + "/s");
export const clock = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`;
};
export const dur = (s) => {
  s = Math.round(s || 0);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d} d ${h} hr`;
  if (h) return `${h} hr ${m} min`;
  if (m) return `${m} min`;
  return `${s} sec`;
};
export const when = (ts) => {
  if (!ts || typeof ts !== "number") return "Not scheduled";
  const d = new Date(ts * 1000), now = new Date();
  if (isNaN(d)) return "Not scheduled";
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const day = Math.round((new Date(d.toDateString()) - new Date(now.toDateString())) / 86400000);
  if (day === 0) return `Today at ${time}`;
  if (day === 1) return `Tomorrow at ${time}`;
  if (day === -1) return `Yesterday at ${time}`;
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) + ` at ${time}`;
};
export const ago = (ts) => {
  const s = Date.now() / 1000 - ts;
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return `${Math.floor(s / 86400)} d ago`;
};
// Some episode names come in ALL CAPS from cinemeta, this makes them read normally
const SMALL = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "vs"]);
export const nice = (t) => {
  if (!t || t !== t.toUpperCase() || !/[A-Z]{3}/.test(t)) return t;
  return t.toLowerCase().split(" ").map((w, i) => (i && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
};
export const epLabel = (s, e) => (s != null && e != null ? `S${s}, E${e}` : e != null ? `Episode ${e}` : "");

export function start_util() {
  if (STANDALONE) {
    const vp = document.querySelector('meta[name="viewport"]');
    if (vp && !/user-scalable/.test(vp.content)) vp.content += ", maximum-scale=1, user-scalable=no";
    document.documentElement.classList.add("standalone");
    for (const t of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
    document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  }
  // Pictures and video cant be dragged out of the page onto the desktop, and right click on them has no save menu. This only stops the
  // easy ways, anyone can still take a screenshot or look at what the page loads. Text boxes and links keep their own right click
  document.addEventListener("dragstart", (e) => { if (e.target.closest && e.target.closest("img, picture, video, canvas, svg, a")) e.preventDefault(); }, true);
  document.addEventListener("contextmenu", (e) => { if (e.target.closest && e.target.closest("img, picture, video, canvas, .tile, .hero, .detail-hero, .player")) e.preventDefault(); }, true);
  document.addEventListener("pointerdown", (e) => { mDown = e.pointerType === "mouse" ? [e.clientX, e.clientY] : null; }, true);
  document.addEventListener("click", (e) => { if (mDown && Math.hypot(e.clientX - mDown[0], e.clientY - mDown[1]) > 8 && e.target.closest && e.target.closest("a.tile, .tile, .hero")) { e.preventDefault(); e.stopPropagation(); } mDown = null; }, true);
  if (LITE) document.documentElement.classList.add("lite");
}
