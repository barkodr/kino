// Talking to the server (api), the hand over card for another device's playback.
import { ME } from "./state.js";
import { autoReport } from "./errors.js";


// ---- carry on from another device
// The server knows when this profile is playing on another device (the player reports its place every few seconds). This offers to carry on here.
// Not Now is remembered for that viewing, so it does not nag, and the card goes away by itself when the other player stops
export const deviceName = (f) => {
  const [b, o] = String(f || "").split("/");
  const br = { chrome: "Chrome", safari: "Safari", firefox: "Firefox", edge: "Edge", opera: "Opera", brave: "Brave", samsung: "Samsung Internet", silk: "Silk", kinoapp: "the Kino app" }[b] || "a browser";
  const os = { mac: "Mac", windows: "Windows", android: "Android", ios: "an iPhone or iPad", linux: "Linux", chromeos: "a Chromebook" }[o];
  return os ? `${br} on ${os}` : br;
};

// A server error or no answer at all is reported (see autoReport); the report calls themselves and the playback log never are
function apiFail(method, url, status, why) {
  if (/^\/api\/(error-report|playlog|clientlog)/.test(url) || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
  autoReport("api", `${method} ${url.split("?")[0].replace(/\/(s?[0-9a-f]{8,}|tt\d+[:\d]*)/g, "/…")} ${status || "no answer"} ${String(why || "").slice(0, 100)}`);
}
// Gives up after 20 seconds so a stalled connection cant leave a page on its skeleton for ever, sig is an optional abort from the caller
export async function api(url, body, method, sig) {
  const opt = { method: method || (body !== undefined ? "POST" : "GET"), headers: { "X-Kino": "1" }, credentials: "same-origin" };
  if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  // Starting a stream, asking addons and making a backup can take a while, so those get longer
  const slow = /^\/api\/(play\/|streams\/|file\/|prepare\/|browse\?[^#]*season=|admin\/(backups|stress))/.test(url);
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), slow ? 90000 : 20000);
  if (sig) { if (sig.aborted) ac.abort(); else sig.addEventListener("abort", () => ac.abort(), { once: true }); }
  opt.signal = ac.signal;
  let r, j = null;
  try {
    r = await fetch(url, opt);
    try { j = await r.json(); } catch (_) {}
  } catch (e) {
    if (e.name === "AbortError" && !(sig && sig.aborted)) { const te = new Error("The server took too long to answer"); te.status = 0; apiFail(opt.method, url, 0, te.message); throw te; }
    if (e.name !== "AbortError") apiFail(opt.method, url, 0, e.message);
    throw e;
  } finally { clearTimeout(tm); }
  if (r.status === 409) { ME.profile = null; location.hash = "#/profiles"; throw new Error("pick profile"); }
  if (r.status === 401 && url.startsWith("/api/admin/") && !url.endsWith("/login")) {
    ME.admin = null;
    throw new Error((j && j.detail) || "Sign in as admin to do that");
  }
  if (r.status >= 500) apiFail(opt.method, url, r.status, (j && j.detail) || "");
  if (!r.ok) { const e = new Error((j && j.detail) || (r.status >= 500 ? `The server couldn't open that (error ${r.status})` : `Request failed (${r.status})`)); e.status = r.status; throw e; }
  if (r.status === 202) return { ...j, _pending: true };
  return j;
}