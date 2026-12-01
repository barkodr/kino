/* Sounds for Kino. The interface sounds are made live with the Web Audio API from the recipes in sfx-core.js (soft, short tones in one key, no
   audio files, nothing to download, so they play the instant they're asked for). The background music for Wrapped is made live too (a chord pad,
   a bass, a soft beat and a plucked arpeggio). Sound effects on or off and the volume are per device, in Settings.
   KinoSound.play(action, opts), KinoSound.volume, KinoSound.music.start() / stop(). The levels and rules are in docs/sounds.md */
(function () {
  "use strict";
  const K = window.KinoSfxCore;
  const KEY = "kino-sound", VKEY = "kino-sound-vol", TKEY = "kino-sfx-tune";
  let on = true, vol = K ? K.SFX.master : 0.35, tune = null, ctx = null, master = null, out = null, duckT = 0, INPUT_AT = -1e9;
  try { on = localStorage.getItem(KEY) !== "off"; } catch (_) {}
  try { const v = localStorage.getItem(VKEY); if (v != null && K) vol = K.clampMaster(v); } catch (_) {}
  // Per sound tuning saved by tools/sfx/preview.html style experiments on this device (normally empty, the defaults in sfx-core.js apply)
  try { tune = JSON.parse(localStorage.getItem(TKEY) || "null"); } catch (_) {}
  let cfg = K ? K.makeConfig(Object.assign({}, tune, { master: vol })) : null;
  const gate = K ? K.createGate({ now: () => performance.now() }) : null;
  const voices = {};  // what is playing now, by sound, so a more important one can cut it short

  // One AudioContext for everything, made on the first tap or key (browsers refuse to start one before that, and log a warning if you try)
  const ac = (fromGesture) => {
    if (!ctx) {
      const can = fromGesture || !navigator.userActivation || navigator.userActivation.hasBeenActive;
      if (!can) return null;
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
        master = ctx.createGain(); master.gain.value = K ? K.masterGain(vol) : 1; master.connect(ctx.destination);
        // The Wrapped music goes through a gentle compressor so it can't crackle, the interface sounds are made quiet enough not to need one
        out = ctx.createDynamicsCompressor(); out.threshold.value = -14; out.ratio.value = 6; out.connect(master);
      } catch (_) { ctx = null; return null; }
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    return ctx;
  };
  const voice = (sound, gain) => {
    if (!ac()) return;
    const stop = K.build(ctx, master, sound, ctx.currentTime + 0.002, gain);
    voices[sound] = stop;
    setTimeout(() => { if (voices[sound] === stop) delete voices[sound]; }, K.length(sound) * 1000 + 50);
  };

  // ---- the background music for Wrapped: a quiet, steady groove (soft kick, clap, hat, a bass that moves, chord stabs that duck on the kick) over
  // Am, F, C, G, at 100 beats a minute. It sits well under everything else, like a bed under a voice, and fades in and out
  const BPM = 100, STEP = 60 / BPM / 2;
  const CH = [[57, 60, 64, 45], [53, 57, 60, 41], [48, 52, 55, 36], [55, 59, 62, 43]];  // three chord notes and the bass note, as midi numbers
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const M = { gain: null, stab: null, delay: null, timer: 0, step: 0, next: 0, playing: false, level: 0.2 };
  const nz = (len) => { const b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0); for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / len); return b; };
  const schedule = () => {
    while (M.next < ctx.currentTime + 0.5) {
      const s = M.step % 32, bar = (s / 8) | 0, i = s % 8, ch = CH[bar], t = M.next;
      const kick = i === 0 || i === 4;
      // kick (soft) and the stabs and bass step back for a moment on it, so it pumps gently
      if (kick) {
        const k = ctx.createOscillator(), kg = ctx.createGain();
        k.frequency.setValueAtTime(120, t); k.frequency.exponentialRampToValueAtTime(40, t + 0.12);
        kg.gain.setValueAtTime(0.0001, t); kg.gain.exponentialRampToValueAtTime(0.5, t + 0.005); kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        k.connect(kg); kg.connect(M.gain); k.start(t); k.stop(t + 0.25);
        M.stab.gain.cancelScheduledValues(t); M.stab.gain.setValueAtTime(0.35, t); M.stab.gain.linearRampToValueAtTime(1, t + 0.22);
      }
      // clap on 2 and 4
      if (i === 2 || i === 6) { const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = nz(Math.floor(ctx.sampleRate * 0.14));
        f.type = "bandpass"; f.frequency.value = 1500; f.Q.value = 0.8; g.gain.value = 0.12; n.connect(f); f.connect(g); g.connect(M.gain); n.start(t); }
      // hat on every step, a little more on the off beats
      { const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = nz(Math.floor(ctx.sampleRate * 0.04));
        f.type = "highpass"; f.frequency.value = 8000; g.gain.value = i % 2 ? 0.07 : 0.035; n.connect(f); f.connect(g); g.connect(M.gain); n.start(t); }
      // bass on 1, the "and" of 2, 3 and the "and" of 4 (steps 0, 3, 4, 7)
      if (i === 0 || i === 3 || i === 4 || i === 7) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sine"; o.frequency.value = hz(ch[3]) * (i === 7 ? 2 : 1);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + STEP * 2.6);
        o.connect(g); g.connect(M.stab); o.start(t); o.stop(t + STEP * 2.8);
      }
      // chord stabs on the "and" of 1, the "and" of 2 and 3 (steps 1, 3, 4): short, bright, through a low pass
      if (i === 1 || i === 3 || i === 5) ch.slice(0, 3).forEach((m) => {
        const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(); o.type = "sawtooth"; o.frequency.value = hz(m + 12);
        f.type = "lowpass"; f.frequency.value = 1300; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + STEP * 1.1);
        o.connect(f); f.connect(g); g.connect(M.delay); o.start(t); o.stop(t + STEP * 1.2);
      });
      M.next += STEP; M.step++;
    }
  };
  const music = {
    get playing() { return M.playing; },
    start() {
      if (!on || M.playing || !ac()) return;
      if (!M.gain) {
        M.gain = ctx.createGain(); M.gain.connect(out);
        M.stab = ctx.createGain(); M.stab.connect(M.gain);
        M.delay = ctx.createGain(); const dl = ctx.createDelay(1), fb = ctx.createGain();
        dl.delayTime.value = STEP * 3; fb.gain.value = 0.25; M.delay.connect(M.stab); M.delay.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(M.stab);
      }
      M.playing = true; M.step = 0; M.next = ctx.currentTime + 0.1;
      M.gain.gain.cancelScheduledValues(ctx.currentTime); M.gain.gain.setValueAtTime(0.0001, ctx.currentTime); M.gain.gain.linearRampToValueAtTime(M.level, ctx.currentTime + 3);
      schedule(); M.timer = setInterval(schedule, 120);
    },
    stop(fade) {
      if (!M.playing) return;
      M.playing = false; clearInterval(M.timer);
      const f = fade == null ? 1.2 : fade;
      try { M.gain.gain.cancelScheduledValues(ctx.currentTime); M.gain.gain.setValueAtTime(Math.max(0.0001, M.gain.gain.value), ctx.currentTime); M.gain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + f); } catch (_) {}
    },
    // The music steps down while a sound effect plays over it
    duck(secs) {
      if (!M.playing) return;
      const t = ctx.currentTime; M.gain.gain.cancelScheduledValues(t); M.gain.gain.setValueAtTime(M.gain.gain.value, t); M.gain.gain.linearRampToValueAtTime(M.level * 0.3, t + 0.15);
      clearTimeout(duckT); duckT = setTimeout(() => { if (M.playing) { const n = ctx.currentTime; M.gain.gain.setValueAtTime(M.gain.gain.value, n); M.gain.gain.linearRampToValueAtTime(M.level, n + 1.5); } }, (secs || 1.5) * 1000);
    },
  };

  // Tests stub the AudioContext and read what was asked for here (window.__kinoSfxLog must already exist, nothing is kept otherwise)
  const log = (e) => { try { if (window.__kinoSfxLog) window.__kinoSfxLog.push(e); } catch (_) {} };

  window.KinoSound = {
    get on() { return on; },
    set(v) {
      on = !!v; try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (_) {}
      if (!on) { music.stop(0.3); Object.values(voices).forEach((s) => s(0.02)); }
      else ac(true);
    },
    // The Volume slider, 0 to 1. 0.35 is the designed level. Changes apply straight away, to the music too
    get volume() { return vol; },
    set volume(v) {
      vol = K.clampMaster(v); cfg = K.makeConfig(Object.assign({}, tune, { master: vol }));
      try { localStorage.setItem(VKEY, String(vol)); } catch (_) {}
      if (master) master.gain.setTargetAtTime(K.masterGain(vol), ctx.currentTime, 0.02);
    },
    // Per sound tuning for this device, for trying levels by ear ({ select: 0.8, focus: 0.3 }). null goes back to the defaults
    tune(over) {
      tune = over || null; cfg = K.makeConfig(Object.assign({}, tune, { master: vol }));
      try { if (tune) localStorage.setItem(TKEY, JSON.stringify(tune)); else localStorage.removeItem(TKEY); } catch (_) {}
      return cfg;
    },
    get config() { return Object.assign({}, cfg); },
    wake: () => ac(true),
    music,
    // What the browser says the sound is doing: "running" is good, "suspended" means it is still waiting for a tap, "none" it can't make sound at all
    state() { return ctx ? ctx.state : "none"; },
    // Plays one sound now, skipping the rules (the Volume slider and Settings use it). Says what state the sound is in, so a silent device can say why
    test(sound) {
      if (!K || !ac(true)) return "none";
      const s = sound || "select";
      voice(s, Math.max(cfg[s], 0.5));
      log({ action: "test", sound: s, at: performance.now() });
      return ctx.state;
    },
    // action: what just happened ("select", "list-add", "back", ...: the table is ACTIONS in sfx-core.js). opts: { video: a video is playing,
    // repeat: from a held key, programmatic: the page did it by itself, needInput: only if the person did something in the last few seconds }
    play(action, opts) {
      if (!K) return false;
      opts = opts || {};
      const d = gate.decide(action, {
        enabled: on, hidden: document.hidden, videoPlaying: !!opts.video, programmatic: !!opts.programmatic, repeat: !!opts.repeat,
        sinceInput: opts.needInput ? performance.now() - INPUT_AT : null, config: cfg,
      });
      if (!d.play) { if (window.__kinoSfxSkip) window.__kinoSfxSkip.push({ action, why: d.why }); return false; }
      if (!ac()) return false;
      try {
        if (d.duck && voices[d.duck]) voices[d.duck](0.015);
        voice(d.sound, d.gain);
        if (d.sound === "fanfare") music.duck(3.2);
        log({ action, sound: d.sound, gain: d.gain, at: performance.now() });
      } catch (_) { return false; }
      return true;
    },
  };
  // Browsers only allow sound after a tap or key, and iPhones only unlock it from a finished tap (touchend or click), not the start of one,
  // so every kind is tried until it is running. The time of the last real input is kept so app sounds can follow only what the person did
  const EVS = ["pointerdown", "pointerup", "touchend", "click", "keydown"];
  const wake = (e) => {
    if (e.isTrusted) INPUT_AT = performance.now();
    if (!on || !e.isTrusted) return;
    ac(true);
  };
  EVS.forEach((e) => addEventListener(e, wake, true));
  addEventListener("touchstart", (e) => { if (e.isTrusted) INPUT_AT = performance.now(); }, true);
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) Object.values(voices).forEach((s) => s(0.02));
    else if (ctx.state !== "running") ctx.resume().catch(() => {});
  });
})();
