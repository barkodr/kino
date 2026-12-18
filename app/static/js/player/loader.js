// The one loading screen, start watchdog, error box.
import { $, ANDROID, LW, esc, img } from "../util.js";
import { ME, S, hooks, pl } from "../state.js";
import { autoReport, hlog } from "../errors.js";
import { api } from "../api.js";
import { reportError } from "../report.js";
import { closeTrailer, stopPreviews } from "../trailers.js";
import { hideMenus, moreSources } from "./core.js";
import { focusKey } from "../focus.js";
import { useNative } from "./caps.js";

export function play2Cancel() {
  const id = S.PLAY2_ID;
  S.PLAY2_ID = null;
  if (id) api(`/api/play2/${id}`, undefined, "DELETE").catch(() => {});
}
export function showMsg(title, text, actions = "") {
  autoReport("player", `${title}: ${text}`);
  loadHide();
  const m = $("#pMsg");
  const rb_ = `<button class="btn secondary small" id="errReport">Report Error</button>`;
  m.innerHTML = `<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="actions" style="justify-content:center">${actions.includes("{report}") ? actions.replace("{report}", rb_) : actions + rb_}</div>`;
  m.hidden = false;
  spinner(false);
  const rb = $("#errReport", m);
  if (rb) rb.onclick = () => reportError(title, text, rb);
}
// The one error box for a play that did not start or stopped (docs/player-spec.md, Errors): This didn't start before the first picture, Playback stopped
// after it, one plain line with the reason, then Try Again, Next Source (when another source can be tried), Report Error and Back
const plainReason = (t, fallback) => String(t || fallback || "").replace(/\s*(Try again|Pick another|Try another)[^.]*\.?$/i, "").replace(/[,.]?\s*(try|pick) another source\.?$/i, "").replace(/\.?\s*$/, ".");
export function errorBox(reason, { again, next, stopped } = {}) {
  const title = (stopped === undefined ? !!pl.firstFrameAt : stopped) ? "Playback stopped" : "This didn't start";
  showMsg(title, plainReason(reason, "The source took too long to answer"),
    `${again ? `<button class="btn primary small" id="erAgain">Try Again</button>` : ""}${next ? `<button class="btn secondary small" id="erNext">Next Source</button>` : ""}{report}<button class="btn secondary small" id="erBack">Back</button>`);
  const m = $("#pMsg");
  if (again) $("#erAgain", m).onclick = () => { m.hidden = true; again(); };
  if (next) $("#erNext", m).onclick = () => { m.hidden = true; next(); };
  $("#erBack", m).onclick = () => hooks.closePlayer();
  ($("#erAgain", m) || $("#erNext", m) || $("#erBack", m)).focus();
}
export const spinner = (on) => ($("#playerSpinner").hidden = !on);

// Loading screen like stremio: the artwork, the logo pulsing and what Kino is doing underneath. The lines can be
// turned off per profile in Settings, the artwork and logo always show
// One loading screen from the press of OK to the first picture, the same in the page and in the app's player. Its main lines are three steps
// that only ever move forward: Finding S2, E1 (the sources), Getting the file ready (the file, a debrid source's link), Starting (the player
// filling up). What is going on inside a step (a busy source, the next source, the speed) is a note on that step's line, never a new line.
// After 15 seconds a quiet line under it says it is still working, and on a TV it always says Back cancels
export const LOAD = { on: false, t0: 0, lines: [], stats: true, timer: null, phase: 0 };
const HINT_MS = 15000;
// Settings, Loading Details: off shows the loading screen with only the artwork and logo, no lines of text. Remembered on the device too, so a
// loading screen that goes up before the profile has loaded (a page that was reloaded) goes by it as well
function loadStatsOn() {
  const p = ME.profile && ME.profile.prefs;
  if (p) { const on = p.load_stats !== false; try { if (localStorage.getItem("kino-load-stats") !== (on ? "1" : "0")) localStorage.setItem("kino-load-stats", on ? "1" : "0"); } catch (_) {} return on; }
  try { return localStorage.getItem("kino-load-stats") !== "0"; } catch (_) { return true; }
}
export function loadShow(art, name) {
  const el = $("#pLoad");
  LOAD.on = true; LOAD.t0 = LOAD.lastStep = performance.now(); LOAD.lines = []; LOAD.phase = 0;
  $("#plHint").textContent = "";
  LOAD.stats = loadStatsOn();
  LOAD.art = { background: (art && art.background) || null, logo: (art && art.logo) || null };
  $("#plBg").innerHTML = art && art.background ? `<img src="${img(art.background, 0, 960)}" alt="" data-fallback="hide">` : "";
  loadLogo(art, name);
  $("#plStats").innerHTML = "";
  el.classList.toggle("no-stats", !LOAD.stats);
  el.hidden = false;
  pl.el.classList.add("loading");  // the controls under the loading screen cant be used (or seen, or reached with a key) until it goes
  hideMenus();
  requestAnimationFrame(() => el.classList.add("on"));
  clearInterval(LOAD.timer);
  LOAD.timer = setInterval(drawLoad, 500);
}
export function loadLogo(art, name) {
  const box = $("#plLogo");
  if (art && art.logo) box.innerHTML = `<img src="${img(art.logo, 1, LW())}" alt="${esc(name || "")}" data-fallback="text" data-cls="pl-name">`;
  else box.innerHTML = `<div class="pl-name">${esc(name || "")}</div>`;
}
export function loadArt(art, name) {
  if (!LOAD.on) return;
  if (art && art.background && !$("#plBg img")) { $("#plBg").innerHTML = `<img src="${img(art.background, 0, 960)}" alt="" data-fallback="hide">`; LOAD.art = { ...LOAD.art, background: art.background }; }
  if (art && art.logo && !$("#plLogo img")) { loadLogo(art, name); LOAD.art = { ...LOAD.art, logo: art.logo }; }
  // Put up before the name was known (a card on Home), the name fills in once it is
  else if (name && !$("#plLogo img") && !$("#plLogo").textContent.trim()) loadLogo(null, name);
}
// Each step is one line, the newest one is the one that's still going
function loadStep(text) {
  if (!LOAD.on) return;
  const last = LOAD.lines[LOAD.lines.length - 1];
  if (last) last.done = performance.now();
  LOAD.lastStep = performance.now();
  LOAD.lines.push({ text, t: performance.now(), done: 0 });
  drawLoad();
}
// A note says something is still happening, so it counts as progress for the start watchdog
export function loadNote(text) { if (LOAD.on && LOAD.lines.length) { LOAD.lines[LOAD.lines.length - 1].note = text; LOAD.lastStep = performance.now(); drawLoad(); } }
// The next of the three steps. Asking for a step that is already done (or behind) changes nothing, the words never go back
export function loadPhase(n, text) {
  if (!LOAD.on || n <= LOAD.phase) return;
  LOAD.phase = n;
  loadStep(text);
}

// Start watchdog. The loading screen must never sit there with nothing driving it (a Fire TV sat on "S3, E5" for good, then after Back on
// "Getting the file ready" for good). Every start (Play, a card, the next episode, the next source) arms it. While something is still moving
// (a new line on the loading screen) its fine, 30 seconds with nothing new and it tries again once (the next source if there is one), 30 more and
// the loading screen goes and an error with Try Again comes up instead. Once the video is handed to the app's player that one watches it
export const START = { again: null, fresh: null, fid: null, from: 0, tries: 0, step: 0, t: null, at: 0, retrying: false, focus: null };
const STUCK_MS = 30000;
// One budget for the whole start, from the press to the first picture: finding the sources, the server getting a debrid link (that alone can
// take a minute, see prepare in app.py, 75 s) and the player filling up. Past it the loading screen gives way to a message with Try Again
const START_BUDGET_MS = 120000;
// fresh: a new start (resets the one retry), again: how to start it over, fid/from: the source its on so the retry can move to the next one
export function startWatch(again, fresh, fid, from) {
  if (fresh && !START.retrying) {
    START.tries = 0; START.at = performance.now(); START.fresh = again;
    // The card (or button) the press came from, so Back or a failed start puts the remote back on it
    const k = focusKey(document.activeElement);
    if (k) START.focus = k;
  }
  if (again) START.again = again;
  if (fid !== undefined) { START.fid = fid; START.from = from || 0; }
  START.step = performance.now();
  if (!START.t) START.t = setInterval(watchTick, 2000);
}
export function stopWatch() { clearInterval(START.t); START.t = null; START.again = null; }
function watchTick() {
  if (!LOAD.on || !START.again) { stopWatch(); return; }
  const now = performance.now();
  if (now - START.at > START_BUDGET_MS) { startGiveUp("over the start budget", LOAD.lines.length ? LOAD.lines[LOAD.lines.length - 1].text : ""); return; }
  if (now - Math.max(START.step, LOAD.lastStep || 0) > STUCK_MS) startStuck("nothing happened for 30 seconds");
}
function startStuck(why) {
  const step = LOAD.lines.length ? LOAD.lines[LOAD.lines.length - 1].text : "";
  hlog("start_stuck", { why, fid: START.fid, tries: START.tries, step, secs: Math.round((performance.now() - START.at) / 1000) });
  if (START.tries >= 1) { startGiveUp(why, step); return; }
  START.tries = 1;
  START.step = performance.now();
  // Whatever was still on its way stands down (it checks the press number), then one more go
  S.PLAY_N++;
  prepCancel();
  S.NATIVE_BUSY = 0;
  if (START.fid && moreSources(START.fid)) {
    hlog("start_retry", { how: "next source", fid: START.fid });
    if (hooks.nextSource(START.fid, START.from, "That source took too long to start")) return;
  }
  hlog("start_retry", { how: "again", fid: START.fid });
  loadNote("taking a while, trying again");
  const again = START.again;
  START.retrying = true;
  try { again(); } catch (_) { START.retrying = false; startGiveUp(why, step); }
  START.retrying = false;
}
// text: what the message says went wrong (by default that the source took too long)
export function startGiveUp(why, step, text) {
  const again = START.fresh || START.again;
  stopWatch();
  hlog("start_gave_up", { why, step, fid: START.fid });
  S.PLAY_N++;
  prepCancel();
  if (S.SOURCES && S.SOURCES.timer) { clearTimeout(S.SOURCES.timer); S.SOURCES.timer = null; }
  S.NATIVE_BUSY = 0;
  try { sessionStorage.removeItem("kino-native"); } catch (_) {}
  if (pl.el.hidden) { pl.el.hidden = false; document.body.style.overflow = "hidden"; }
  const nf = START.fid, nfrom = START.from, nxt = nf && moreSources(nf);
  errorBox(text || "The source took too long to answer.", {
    stopped: false,
    again: () => { if (!again) { hooks.closePlayer(); return; } splashUp(null, "", ""); START.retrying = false; again(); },
    next: nxt ? () => { splashUp(null, "", "Getting the file ready", 2); hooks.nextSource(nf, nfrom, "Skipped"); } : null,
  });
}
// The server is told to stop getting a file ready that nobody wants any more (Back, a retry, giving up)

export function prepCancel() {
  play2Cancel();
  const sid = S.PREP_SID;
  S.PREP_SID = null;
  if (sid) api(`/api/prepare/${sid}/cancel`, {}).catch(() => {});
}
function drawLoad() {
  if (!LOAD.on) return;
  const hint = performance.now() - LOAD.t0 > HINT_MS ? "Still working, this one is taking a while" : "";
  if ($("#plHint").textContent !== hint) $("#plHint").textContent = hint;
  // The profile can arrive after the loading screen went up (a page reloaded behind the app's player), Loading Details off then hides the lines
  const st = loadStatsOn();
  if (st !== LOAD.stats) { LOAD.stats = st; $("#pLoad").classList.toggle("no-stats", !st); }
  if (!LOAD.stats) return;
  const now = performance.now();
  // Lines are kept and only there text changes, so each one slides in once instead of every half second
  const box = $("#plStats"), shown = LOAD.lines.slice(-4);
  while (box.children.length > shown.length || (box.firstElementChild && !shown.some((l) => l.el === box.firstElementChild))) box.firstElementChild.remove();
  for (const l of shown) {
    if (!l.el) { l.el = document.createElement("div"); l.el.innerHTML = "<span></span><span class=\"pl-note\"></span><b></b>"; box.appendChild(l.el); }
    const secs = ((l.done || now) - l.t) / 1000;
    l.el.className = l.done ? "done" : "now";
    l.el.children[0].textContent = l.text;
    l.el.children[1].textContent = l.note || "";
    l.el.children[1].hidden = !l.note;
    l.el.children[2].textContent = secs < 0.1 ? "" : secs.toFixed(1) + " s";
  }
}
// The loading screen on its own, before there is anything to play: a source still being found, the file being looked up, or the app's
// player about to open (and behind it while it is open). Gives back the press number, a close in the meantime changes it
export function splashUp(art, name, step, phase) {
  // In the app the app's own player is the player and has the one loading screen: the page draws none (a press on a card used to put this one up first,
  // and Back then went through it to the player's)
  if (ANDROID && useNative()) return S.PLAY_N;
  stopPreviews(); closeTrailer(); clearInterval(S.HERO_T);
  if (pl.el.hidden) { pl.el.hidden = false; document.body.style.overflow = "hidden"; }
  if (!LOAD.on) loadShow(art, name || ""); else loadArt(art, name);
  if (step) { if (phase) loadPhase(phase, step); else loadStep(step); }
  return S.PLAY_N;
}
// Takes it down again when nothing ended up playing in the web player
export function splashOff() {
  if (pl.info) return;
  // The start watchdog's error is up (with Try Again), that stays till its answered
  if (!pl.el.hidden && !$("#pMsg").hidden) return;
  loadHide();
  if (!pl.el.hidden) { pl.el.hidden = true; document.body.style.overflow = ""; }
}
export function loadHide() {
  if (!LOAD.on) return;
  LOAD.on = false;
  pl.el.classList.remove("loading");
  clearInterval(LOAD.timer);
  const el = $("#pLoad");
  el.classList.remove("on");
  setTimeout(() => { if (!LOAD.on) el.hidden = true; }, 450);
}

export function start_player_loader() {
  // While the loading screen is up the page under it takes no keys: a second OK on the card started a second play, and arrows moved the remote
  // off the card it came from. Back is not a key in the app (it goes to kinoBack) and Escape still closes
  window.addEventListener("keydown", (e) => {
    if (!LOAD.on || !$("#pMsg").hidden) return;
    if (["Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "MediaPlayPause"].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
}
