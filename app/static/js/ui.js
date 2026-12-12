// Toast, sheets (the in app popups), sound feedback, the TV hold-OK handling.
import { $, $$, esc } from "./util.js";
import { S, pl } from "./state.js";


// Interface sounds (sounds.js and sfx-core.js, see docs/sounds.md). The action is named (what happened), sounds.js decides if and how it plays:
// never while a video plays (except an error or the up next card, quietly), never when switched off in Settings, and only for something the
// person just did on this screen (a message arriving by itself used to ping on every open tab, including a computer nobody was using)
const videoPlaying = () => !pl.el.hidden || [...document.querySelectorAll("video")].some((v) => !v.paused && !v.ended && !v.muted && v.volume > 0);
export const sfx = (action, o = {}) => { try { return !!window.KinoSound && KinoSound.play(action, { video: videoPlaying(), repeat: o.repeat, needInput: !o.force }); } catch (_) { return false; } };
// A message sounds like what it says: a failure, something added or saved, something removed, or a plain note. Straight after a sound the person
// caused (Add to My List already made its sound) it stays quiet, unless it is an error
const TOAST_ERR = /couldn't|can't|didn't|isn't|failed|error|wrong|not available|too many|blocked|took too long/i;
const toastAction = (msg) => TOAST_ERR.test(msg) ? "toast-error" : /^(added|saved)\b|\badded\b|\bsaved\b|profile locked/i.test(msg) ? "toast-success" : /\bremoved\b|\bdeleted\b/i.test(msg) ? "toast-remove" : "toast";
let toastT;
export function toast(msg, ms = 3500) {
  const ta = toastAction(String(msg || ""));
  sfx(ta, { force: ta === "toast-error" && !pl.el.hidden });  // an error while watching is worth a quiet sound even without a key press
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), ms);
}

// Sound Effects in Settings: one switch and one Volume slider, kept on this device (like the switch always was). soundSettings() is the HTML,
// wireSoundSettings(root) hooks it up. Self contained, so it can sit in any Settings section
export function soundSettings() {
  const K = window.KinoSound, on = !!(K && K.on), v = Math.round((K ? K.volume : 0.35) * 100);
  return `
      <label class="set-row"><span><b>Sound Effects</b><span class="secondary">Quiet sounds when you press things in Kino and in Kino Wrapped. This device only, and never while a video is playing</span></span><input type="checkbox" class="switch" id="setSound" ${on ? "checked" : ""}></label>
      <div class="set-row" id="setVolRow" ${on ? "" : "hidden"}><span><b>Volume</b><span class="secondary" id="setSoundMsg">Plays a short sound when you let go</span></span>
        <input type="range" id="setVol" min="0" max="100" step="5" value="${v}" aria-label="Sound effects volume" aria-valuetext="${v} percent" style="width:min(180px,40vw);accent-color:var(--blue)"></div>`;
}
export function wireSoundSettings(root) {
  const K = window.KinoSound, sw = $("#setSound", root), vol = $("#setVol", root), row = $("#setVolRow", root), msg = $("#setSoundMsg", root);
  if (!sw || !vol) return;
  if (!K) { sw.disabled = true; vol.disabled = true; return; }
  const say = (r) => { msg.textContent = r === "suspended" ? "This browser is holding the sound back until you tap something, try again" : r === "none" ? "This browser can't play sounds here" : "Plays a short sound when you let go"; };
  sw.onchange = () => { K.set(sw.checked); row.hidden = !sw.checked; if (sw.checked) K.test("on"); };
  vol.oninput = () => { K.volume = Number(vol.value) / 100; vol.setAttribute("aria-valuetext", `${vol.value} percent`); };
  vol.onchange = () => say(K.test("select"));
}

// ---------------------------------------------------------- sheets, the in app popups (no browser alerts)

// stack opens on top of a sheet thats already open (a tv dropdown inside Fix Match) instead of closing it
export function sheet(html, { wide = false, onClose, stack = false } = {}) {
  const under = stack ? S.sheetClose : null;
  if (!stack) closeSheet();
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `<div class="sheet ${wide ? "wide" : ""}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(wrap);
  sfx("sheet-open");
  const prev = document.activeElement;
  const close = () => {
    sfx("sheet-close");
    wrap.remove(); S.sheetClose = under; document.removeEventListener("keydown", onKey);
    if (prev && prev.focus) {
      prev.focus();
      // Opened from a menu thats shut now, the button that opened the menu gets it instead
      const mw = document.activeElement !== prev && prev.closest && prev.closest(".menu-wrap");
      if (mw) { const b = $("button", mw); if (b) b.focus(); }
    }
    onClose && onClose();
  };
  // Only the top one closes on escape or back
  const onKey = (e) => { if (e.key === "Escape" && $$(".sheet-wrap").pop() === wrap) close(); };
  document.addEventListener("keydown", onKey);
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); });
  $$("[data-close]", wrap).forEach((b) => (b.onclick = close));
  S.sheetClose = close;
  const f = wrap.querySelector("input, button:not([data-close]), select");
  if (f) setTimeout(() => f.focus(), 30);
  return { el: wrap.firstElementChild, close };
}
export const closeSheet = () => S.sheetClose && S.sheetClose();

// A press gets a soft sound that fits what it does (KinoSfxCore.actionForElement: open a title, Play, add or remove, back, delete, an ordinary
// button). It plays on the earliest moment: the mouse going down, the Enter or Space key going down, or for touch the tap ending (a finger going
// down may be the start of a scroll). The click that follows is then skipped, so one press is one sound. Switches sound when they change
let SFX_EL = null, SFX_AT = 0;
const sfxPress = (target) => {
  const el = target && target.closest && target.closest("a, button, [role=button], select");
  if (!el || !window.KinoSfxCore) return;
  if (el === SFX_EL && performance.now() - SFX_AT < 1000) return;
  SFX_EL = el; SFX_AT = performance.now();
  const a = KinoSfxCore.actionForElement(el);
  if (a) sfx(a);
};
// Moving with the arrow keys or the remote: a focus sound only when an arrow key that was just pressed moved the focus (not when a page puts focus
// somewhere by itself, or Back restores it), never while the key is held down. The focus sound is off by default (SFX.focus in sfx-core.js)
let ARROW_AT = -1e9, ARROW_REP = false;
// The time of the last key press of any kind. wrappedOffer waits on it so the Wrapped box does not take the remote's focus mid walk.
// It was used but never declared after the sound rewrite (#238) removed the old declaration: that threw "KEY_AT is not defined" on TVs


export function confirmSheet(title, text, action, danger = true) {
  return new Promise((res) => {
    let done = false;
    const s = sheet(`<h2>${esc(title)}</h2><p class="secondary">${esc(text)}</p>
        <div class="actions end"><button class="btn secondary small" data-close>Cancel</button>
        <button class="btn ${danger ? "danger-solid" : "primary"} small" id="cfOk">${esc(action)}</button></div>`, { onClose: () => !done && res(false) });
    $("#cfOk", s.el).onclick = () => { done = true; s.close(); res(true); };
  });
}

export function start_ui() {
  document.addEventListener("pointerdown", (e) => { if (e.pointerType !== "touch" && e.button === 0) sfxPress(e.target); }, true);
  document.addEventListener("keydown", (e) => {
    const f = document.activeElement;
    if (!e.repeat && (e.key === "Enter" || (e.key === " " && f && f.matches && f.matches("button, [role=button]")))) sfxPress(f);
  }, true);
  document.addEventListener("click", (e) => sfxPress(e.target), true);
  document.addEventListener("change", (e) => { const el = e.target; if (el.matches && el.matches("input.switch") && !el.closest(".kw")) sfx(el.checked ? "switch-on" : "switch-off"); }, true);
  addEventListener("keydown", (e) => { if (/^Arrow/.test(e.key)) { ARROW_AT = performance.now(); ARROW_REP = e.repeat; } }, true);
  addEventListener("keydown", () => { S.KEY_AT = performance.now(); }, true);
  document.addEventListener("focusin", (e) => {
    if (performance.now() - ARROW_AT > 150) return;
    ARROW_AT = -1e9;
    if (e.target.closest && e.target.closest("#app, .sheet, .menu, #side, #chrome, .kw-offer")) sfx("focus-move", { repeat: ARROW_REP });
  });
  // Back on a remote or phone (window.kinoBack, called by the Android app): a back sound when it did something. Wrapped here once the app has set it up
  setTimeout(() => {
    const kb = window.kinoBack;
    if (typeof kb === "function" && !kb.sfx) window.kinoBack = Object.assign(() => { const r = kb(); if (r) sfx("back"); return r; }, { sfx: 1 });
  }, 0);
}
