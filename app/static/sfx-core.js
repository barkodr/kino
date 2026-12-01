/* Kino sound effects, the part with no page in it: the tuning knobs, the sound recipes, which action makes which sound, and the rules for when a
   sound is allowed. sounds.js plays them in the browser. Node loads this file for the unit tests (tests/js), and tools/sfx renders it offline to
   measure the levels. Every sound is made here from sine and triangle tones, so there are no audio files, no download and no licence.
   One family: soft and short, all in D major pentatonic (D E F# A B), filtered so nothing is bright or harsh. See docs/sounds.md. */
(function (root, factory) {
  const core = factory();
  if (typeof module === "object" && module.exports) module.exports = core;
  else root.KinoSfxCore = core;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---- TUNE HERE. master is the default volume (the Settings slider, 0 to 1). The rest are per sound: 1 is the designed level, 0 is off,
  // 2 is the most (about 6 dB louder). tools/sfx/preview.html has a slider for each one, so they can be judged by ear and copied back here
  const SFX = {
    master: 0.35,
    focus: 0,      // moving between items with the remote or arrow keys. Off by default, the focus ring is enough
    tap: 1,        // an ordinary button
    select: 1,     // opening a title, a row item, a menu item, picking a profile
    back: 1,       // Back, Cancel
    open: 1,       // a sheet or a menu opening
    close: 1,      // a sheet or a menu closing
    on: 1,         // a switch turned on
    off: 1,        // a switch turned off
    success: 1,    // added to My List, saved
    remove: 1,     // removed, deleted
    error: 1,      // something failed
    notify: 1,     // a plain message
    play: 1,       // Play pressed
    pause: 0,      // the player keeps quiet by default: the video is the sound
    resume: 0,
    seek: 0,
    upnext: 1,     // the next episode card (plays during video, very quiet)
    fanfare: 1,    // the end of Kino Wrapped
  };

  // ---- the notes. D major pentatonic, in Hz
  const N = { D4: 293.66, E4: 329.63, Fs4: 369.99, A4: 440, B4: 493.88, D5: 587.33, E5: 659.25, Fs5: 739.99, A5: 880, B5: 987.77, D6: 1174.66 };

  // A sound is a list of notes. t: start (s), f: pitch, f2: pitch it glides to, d: length (s), a: attack (s), amp: peak level before tuning,
  // h: how much of the octave above to add (a little body, like wood or glass), w: wave, lp: low pass cutoff (Hz), k: decay speed (default 5.5).
  // The amp values are calibrated with tools/sfx/measure.sh so that, at master 0.35 and tuning 1, each sound lands on its target in docs/sounds.md
  const SOUNDS = {
    focus:   { cls: "tick", notes: [{ t: 0, f: N.B5, d: 0.04, a: 0.003, amp: 0.1340, h: 0 }] },
    tap:     { cls: "tick", notes: [{ t: 0, f: N.A5, d: 0.06, a: 0.003, amp: 0.1372, h: 0.15 }] },
    select:  { cls: "tick", notes: [{ t: 0, f: N.D5, d: 0.09, a: 0.004, amp: 0.1456, h: 0.2 }] },
    back:    { cls: "tick", notes: [{ t: 0, f: N.A4, f2: 415.3, d: 0.06, a: 0.004, amp: 0.1477, h: 0.15 }] },
    on:      { cls: "tick", notes: [{ t: 0, f: N.A5, d: 0.07, a: 0.003, amp: 0.1395, h: 0.1 }] },
    off:     { cls: "tick", notes: [{ t: 0, f: N.Fs5, d: 0.07, a: 0.003, amp: 0.1454, h: 0.1 }] },
    close:   { cls: "tick", notes: [{ t: 0, f: N.D5, d: 0.07, a: 0.004, amp: 0.1439, h: 0.1 }, { t: 0.04, f: N.A4, d: 0.08, a: 0.004, amp: 0.1439, h: 0.1 }] },
    seek:    { cls: "tick", notes: [{ t: 0, f: N.E5, d: 0.04, a: 0.003, amp: 0.1456, h: 0 }] },
    pause:   { cls: "tick", notes: [{ t: 0, f: N.A4, d: 0.07, a: 0.004, amp: 0.1494, h: 0.1 }] },
    resume:  { cls: "tick", notes: [{ t: 0, f: N.D5, d: 0.07, a: 0.004, amp: 0.1462, h: 0.1 }] },
    open:    { cls: "confirm", notes: [{ t: 0, f: N.A4, d: 0.10, a: 0.005, amp: 0.1925, h: 0.15 }, { t: 0.045, f: N.D5, d: 0.12, a: 0.005, amp: 0.1925, h: 0.15 }] },
    notify:  { cls: "confirm", notes: [{ t: 0, f: N.A5, d: 0.18, a: 0.005, amp: 0.1970, h: 0.15 }] },
    success: { cls: "confirm", notes: [{ t: 0, f: N.D5, d: 0.20, a: 0.005, amp: 0.1779, h: 0.15 }, { t: 0.06, f: N.Fs5, d: 0.20, a: 0.005, amp: 0.1660, h: 0.15 }, { t: 0.12, f: N.A5, d: 0.24, a: 0.005, amp: 0.1541, h: 0.15 }] },
    remove:  { cls: "confirm", notes: [{ t: 0, f: N.Fs5, d: 0.14, a: 0.005, amp: 0.1970, h: 0.15 }, { t: 0.07, f: N.D5, d: 0.17, a: 0.005, amp: 0.1970, h: 0.15 }] },
    error:   { cls: "confirm", notes: [{ t: 0, f: N.A4, d: 0.17, a: 0.006, amp: 0.2271, h: 0.1, w: "triangle", lp: 1800, k: 3.5 }, { t: 0.13, f: N.Fs4, d: 0.20, a: 0.006, amp: 0.2271, h: 0.1, w: "triangle", lp: 1800, k: 3.5 }] },
    play:    { cls: "confirm", notes: [{ t: 0, f: N.D4, d: 0.26, a: 0.008, amp: 0.1923, h: 0.1 }, { t: 0.025, f: N.A4, d: 0.24, a: 0.008, amp: 0.1282, h: 0.1 }] },
    upnext:  { cls: "confirm", notes: [{ t: 0, f: N.Fs5, d: 0.18, a: 0.006, amp: 0.1972, h: 0.1 }, { t: 0.09, f: N.A5, d: 0.20, a: 0.006, amp: 0.1841, h: 0.1 }] },
    fanfare: { cls: "confirm", notes: [N.D4, N.Fs4, N.A4, N.D5, N.Fs5].map((f, i) => ({ t: i * 0.09, f, d: 0.6, a: 0.008, amp: 0.1634, h: 0.1, w: "triangle", lp: 2400 })) },
  };

  // Level targets at the default volume: event loudness (LUFS, K weighted over the sound's own length, see tools/sfx/analyze.py) and true peak
  // (dBTP). Ticks sit at -28, confirmations at -25, each within 1 LU. tools/sfx/measure.sh checks them
  const TARGETS = {
    tick: { lufs: -28, tol: 1, tp: -14 },
    confirm: { lufs: -25, tol: 1, tp: -12 },
    // at the top of the Volume slider nothing may go over this true peak
    maxTpAtFull: -6,
  };

  // ---- which action makes which sound. App code names the action (what happened), not the element, so the same kind of button can sound
  // different when it does something different (a Remove button is not a happy chime)
  const ACTIONS = {
    "focus-move": "focus", "tap": "tap", "select": "select", "open-title": "select", "profile-switch": "select", "menu-item": "select",
    "back": "back", "cancel": "back", "sheet-open": "open", "menu-open": "open", "sheet-close": "close", "menu-close": "close",
    "switch-on": "on", "switch-off": "off", "list-add": "success", "add": "success", "save": "success", "success": "success",
    "list-remove": "remove", "remove": "remove", "delete": "remove", "error": "error", "play": "play", "pause": "pause", "resume": "resume",
    "seek": "seek", "up-next": "upnext", "toast": "notify", "toast-success": "success", "toast-remove": "remove", "toast-error": "error",
    "fanfare": "fanfare",
    // older names still used by Kino Wrapped and the first version of this module
    "tick": "tap", "move": "focus", "confirm": "select", "notify": "notify", "whoosh": "open", "pop": "select", "chime": "success", "cheer": "fanfare",
  };
  const soundFor = (action) => (Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null);

  // Which action a pressed button or link stands for. Only uses matches, closest, getAttribute and textContent, so the tests can pass a stub.
  // First match wins. null means no sound (the player and Wrapped make their own, a sheet's close button lets the sheet make the close sound)
  const RULES = [
    [".player, .kw, .up-next", null, true],
    ["[data-close]", null],
    ["#listBtn", (el) => (el.getAttribute("aria-pressed") === "true" ? "list-remove" : "list-add")],
    [".danger-solid, .btn.danger, [data-danger]", "delete"],
    ["[data-goback], .page-back, .more-row[href='#/home'], #cwNo, #handNo", "back"],
    ["#pdPlay, #playMain, [data-heroplay], #vPlay, [data-play], [data-playfile], [data-playaddon], #handGo", "play"],
    [".who-tile", "profile-switch"],
    [".mi, .menu button, .menu a", "menu-item"],
    ["a.tile, .tile a, button.tile, .hero-slide a, .side-item, .tb-item, .more-row, .fresh-card", "select"],
    [".btn.primary", "select"],
  ];
  function actionForElement(el) {
    if (!el || !el.matches) return null;
    for (const [sel, act, inside] of RULES) {
      if (inside ? el.closest(sel) : el.matches(sel)) return typeof act === "function" ? act(el) : act;
    }
    // A plain Cancel button goes back, anything else is a soft tap
    return /^\s*(cancel|not now|no)\s*$/i.test(el.textContent || "") ? "cancel" : "tap";
  }

  // How important each sound is. A more important sound cuts a less important one short, and a less important one right after a more
  // important one is dropped (no "tick" on top of "added")
  const PRIORITY = { focus: 0, seek: 1, tap: 1, select: 2, back: 2, on: 2, off: 2, close: 2, pause: 2, resume: 2, open: 3, notify: 3, success: 4, remove: 4, play: 4, upnext: 4, error: 5, fanfare: 5 };
  // The shortest gap between two of the same sound (ms). Focus is the strictest so holding a key never machine guns
  const MIN_GAP = { focus: 60, seek: 120 };
  const DEFAULT_GAP = 80;
  const SHADOW_MS = 150;       // a less important sound this soon after a more important one is dropped
  const TOAST_QUIET_MS = 1500; // a message that follows a sound you just caused stays quiet (unless it is an error)
  const INPUT_MS = 4000;       // sounds only follow something the person did recently on this screen
  const DURING_VIDEO = { error: 0.4, upnext: 0.35 };  // the only sounds allowed while a video plays, and how much quieter

  const clamp = (v, lo, hi, dflt) => { if (v == null || v === "") return dflt; const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
  const clampMaster = (v) => clamp(v, 0, 1, SFX.master);
  const clampLevel = (v, dflt) => clamp(v, 0, 2, dflt == null ? 1 : dflt);
  // The Volume slider is perceptual: 35 percent is the designed level, the top is +6 dB and the bottom is silent
  const CURVE = Math.log(2) / Math.log(1 / 0.35);
  const masterGain = (v) => { const m = clampMaster(v); return m <= 0 ? 0 : Math.pow(m / 0.35, CURVE); };

  // A tuning object with every value checked: unknown keys are ignored, bad numbers fall back to the default
  function makeConfig(over) {
    const c = {};
    for (const k of Object.keys(SFX)) c[k] = k === "master" ? clampMaster(over && over[k] != null ? over[k] : SFX[k]) : clampLevel(over && over[k] != null ? over[k] : SFX[k], SFX[k]);
    return c;
  }

  // The rules for when a sound may play. Pure: it is given the time and the state, and says what to play (or null and why not)
  function createGate(opts) {
    const now = (opts && opts.now) || (() => Date.now());
    const lastBy = {};
    let lastAny = { sound: null, at: -1e9, pri: -1 };
    let lastActionAt = -1e9;
    return {
      // st: { enabled, hidden, videoPlaying, programmatic, repeat, sinceInput, config }
      decide(action, st) {
        st = st || {};
        const sound = soundFor(action);
        if (!sound) return { play: false, why: "unknown" };
        if (!st.enabled) return { play: false, why: "off" };
        if (st.hidden) return { play: false, why: "hidden" };
        if (st.programmatic) return { play: false, why: "programmatic" };
        if (st.sinceInput != null && st.sinceInput > INPUT_MS && !st.force) return { play: false, why: "no-input" };
        if (sound === "focus" && st.repeat) return { play: false, why: "repeat" };
        let videoGain = 1;
        if (st.videoPlaying) {
          if (!(sound in DURING_VIDEO)) return { play: false, why: "video" };
          videoGain = DURING_VIDEO[sound];
        }
        const cfg = st.config || makeConfig();
        const gain = cfg[sound] * videoGain;
        if (!(gain > 0) || !(cfg.master > 0)) return { play: false, why: "muted" };
        const t = now();
        if (/^toast/.test(action) && sound !== "error" && t - lastActionAt < TOAST_QUIET_MS) return { play: false, why: "toast-after-action" };
        if (t - (lastBy[sound] || -1e9) < (MIN_GAP[sound] || DEFAULT_GAP)) return { play: false, why: "too-soon" };
        const pri = PRIORITY[sound];
        // Two sounds for one action: the more important one wins, and at the same importance the first one does (a sheet closing, then Back)
        if (t - lastAny.at < SHADOW_MS && sound !== lastAny.sound && pri <= lastAny.pri) return { play: false, why: "shadowed" };
        // A more important sound cuts the one before it short
        const duck = t - lastAny.at < SHADOW_MS && lastAny.sound && lastAny.sound !== sound ? lastAny.sound : null;
        lastBy[sound] = t;
        lastAny = { sound, at: t, pri };
        if (sound !== "focus" && !/^toast/.test(action)) lastActionAt = t;
        return { play: true, sound, gain, duck };
      },
    };
  }

  // Builds one sound into a Web Audio graph: ctx is an AudioContext or OfflineAudioContext, dest the node to play into, when the start time,
  // gain the tuning times the volume. Returns a stop(fadeSeconds) function, used to cut it short. Each note starts from silence and ramps up over a
  // few ms (no click), then decays, and ends on silence before it stops
  function build(ctx, dest, name, when, gain) {
    const s = SOUNDS[name];
    if (!s || !(gain > 0)) return () => {};
    const bus = ctx.createGain();
    bus.gain.value = gain;
    bus.connect(dest);
    const stops = [];
    for (const n of s.notes) {
      const t0 = when + n.t, end = t0 + n.d;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.value = n.lp || 3200; lp.Q.value = 0.5;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t0);
      env.gain.linearRampToValueAtTime(n.amp, t0 + n.a);
      // exponential decay (k sets how fast: 5.5 falls about 48 dB by the end, lower is rounder), then a 4 ms ramp to zero from wherever it got to
      const tau = Math.max(0.005, (n.d - n.a) / (n.k || 5.5));
      env.gain.setTargetAtTime(0, t0 + n.a, tau);
      env.gain.setValueAtTime(n.amp * Math.exp(-(n.d - n.a - 0.004) / tau), end - 0.004);
      env.gain.linearRampToValueAtTime(0, end);
      env.connect(lp); lp.connect(bus);
      const parts = [[1, 1]];
      if (n.h) parts.push([2, n.h]);
      for (const [mul, lvl] of parts) {
        const o = ctx.createOscillator();
        o.type = n.w || "sine";
        o.frequency.setValueAtTime(n.f * mul, t0);
        if (n.f2) o.frequency.exponentialRampToValueAtTime(n.f2 * mul, end);
        let node = o;
        if (lvl !== 1) { const g = ctx.createGain(); g.gain.value = lvl; o.connect(g); node = g; }
        node.connect(env);
        o.start(t0); o.stop(end + 0.01);
        stops.push(o);
      }
    }
    return (fade) => {
      try {
        const t = ctx.currentTime, f = fade || 0.015;
        bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(bus.gain.value, t); bus.gain.linearRampToValueAtTime(0, t + f);
        stops.forEach((o) => { try { o.stop(t + f + 0.005); } catch (_) {} });
      } catch (_) {}
    };
  }
  const length = (name) => { const s = SOUNDS[name]; return s ? Math.max(...s.notes.map((n) => n.t + n.d)) : 0; };

  return { SFX, N, SOUNDS, TARGETS, ACTIONS, PRIORITY, MIN_GAP, DEFAULT_GAP, SHADOW_MS, TOAST_QUIET_MS, INPUT_MS, DURING_VIDEO,
    RULES, actionForElement, soundFor, clampMaster, clampLevel, masterGain, makeConfig, createGate, build, length };
});
