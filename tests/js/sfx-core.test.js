// Unit tests for app/static/sfx-core.js. Run: node --test tests/js
const test = require("node:test");
const assert = require("node:assert/strict");
const K = require("../../app/static/sfx-core.js");

// A gate on a fake clock, and a state that would let anything play
const clock = () => { let t = 10000; return { now: () => t, step: (ms) => { t += ms; } }; };
const OK = { enabled: true, config: K.makeConfig({ focus: 1 }) };

test("every action maps to a sound that has a recipe", () => {
  for (const [action, sound] of Object.entries(K.ACTIONS)) {
    assert.ok(K.SOUNDS[sound], `${action} -> ${sound} has no recipe`);
    assert.ok(sound in K.PRIORITY, `${sound} has no priority`);
    assert.ok(sound in K.SFX, `${sound} has no tuning knob`);
  }
  assert.equal(K.soundFor("nonsense"), null);
  assert.equal(K.soundFor("constructor"), null);
});

test("action to sound table", () => {
  const table = [
    ["focus-move", "focus"], ["select", "select"], ["open-title", "select"], ["back", "back"], ["cancel", "back"],
    ["sheet-open", "open"], ["sheet-close", "close"], ["list-add", "success"], ["list-remove", "remove"], ["delete", "remove"],
    ["play", "play"], ["pause", "pause"], ["resume", "resume"], ["seek", "seek"], ["up-next", "upnext"], ["error", "error"],
    ["toast", "notify"], ["toast-success", "success"], ["toast-remove", "remove"], ["toast-error", "error"], ["profile-switch", "select"],
    ["switch-on", "on"], ["switch-off", "off"], ["tap", "tap"],
    // older names from Wrapped
    ["tick", "tap"], ["whoosh", "open"], ["pop", "select"], ["chime", "success"], ["fanfare", "fanfare"], ["cheer", "fanfare"],
  ];
  for (const [a, s] of table) assert.equal(K.soundFor(a), s, a);
});

test("one family: every note is in D major pentatonic, starts with a 3 to 10 ms attack and stays short", () => {
  const pent = new Set(["D", "E", "Fs", "A", "B"]);
  const allowed = Object.entries(K.N).filter(([n]) => pent.has(n.replace(/\d/, ""))).map(([, f]) => f);
  for (const [name, s] of Object.entries(K.SOUNDS)) {
    for (const n of s.notes) {
      assert.ok(allowed.includes(n.f), `${name} note ${n.f} is outside the key`);
      assert.ok(n.a >= 0.003 && n.a <= 0.010, `${name} attack ${n.a}`);
      assert.ok(n.f * (n.h ? 2 : 1) < 2500, `${name} goes too high`);
    }
    const len = K.length(name), max = name === "fanfare" ? 1.0 : s.cls === "tick" ? 0.15 : 0.4;
    assert.ok(len <= max, `${name} is ${len} s long`);
  }
});

test("levels are clamped", () => {
  assert.equal(K.clampMaster(2), 1);
  assert.equal(K.clampMaster(-1), 0);
  assert.equal(K.clampMaster("0.5"), 0.5);
  assert.equal(K.clampMaster("abc"), K.SFX.master);
  assert.equal(K.clampMaster(null), K.SFX.master);
  assert.equal(K.clampMaster(undefined), K.SFX.master);
  assert.equal(K.clampLevel(5), 2);
  assert.equal(K.clampLevel(-3), 0);
  assert.equal(K.clampLevel(NaN, 0.7), 0.7);
  const c = K.makeConfig({ select: 9, back: "x", focus: -1, bogus: 1, master: 7 });
  assert.equal(c.select, 2);
  assert.equal(c.back, K.SFX.back);
  assert.equal(c.focus, 0);
  assert.equal(c.master, 1);
  assert.ok(!("bogus" in c));
});

test("volume curve: 35 percent is the designed level, the top is +6 dB, zero is silent", () => {
  assert.equal(K.masterGain(0), 0);
  assert.ok(Math.abs(K.masterGain(0.35) - 1) < 1e-9);
  assert.ok(Math.abs(20 * Math.log10(K.masterGain(1)) - 6.02) < 0.05);
  let prev = 0;
  for (let v = 0.05; v <= 1; v += 0.05) { const g = K.masterGain(v); assert.ok(g > prev); prev = g; }
});

test("defaults: focus and the player sounds are off, the rest on", () => {
  for (const k of ["focus", "pause", "resume", "seek"]) assert.equal(K.SFX[k], 0, k);
  for (const k of ["select", "back", "open", "close", "success", "remove", "error", "play", "upnext"]) assert.ok(K.SFX[k] > 0, k);
  assert.equal(K.SFX.master, 0.35);
  const g = K.createGate({ now: () => 0 });
  assert.equal(g.decide("focus-move", { enabled: true, config: K.makeConfig() }).why, "muted");
});

test("nothing plays when off, hidden or programmatic", () => {
  const c = clock(), g = K.createGate(c);
  assert.equal(g.decide("select", { ...OK, enabled: false }).why, "off");
  assert.equal(g.decide("select", { ...OK, hidden: true }).why, "hidden");
  assert.equal(g.decide("select", { ...OK, programmatic: true }).why, "programmatic");
  assert.equal(g.decide("select", OK).play, true);
});

test("only following recent input when asked", () => {
  const c = clock(), g = K.createGate(c);
  assert.equal(g.decide("toast", { ...OK, sinceInput: 5000 }).why, "no-input");
  assert.equal(g.decide("toast", { ...OK, sinceInput: 200 }).play, true);
});

test("no sounds while a video plays, except errors and up next, and those quieter", () => {
  const c = clock(), g = K.createGate(c), V = { ...OK, videoPlaying: true };
  for (const a of ["select", "back", "sheet-open", "list-add", "play", "toast", "focus-move", "pause", "seek"]) {
    assert.equal(g.decide(a, V).why, "video", a); c.step(500);
  }
  const e = g.decide("error", V); c.step(500);
  const u = g.decide("up-next", V);
  assert.equal(e.play, true); assert.equal(u.play, true);
  assert.ok(e.gain <= 0.5 && u.gain <= 0.5);
});

test("focus is throttled: at most one per 60 ms and none while a key is held", () => {
  const c = clock(), g = K.createGate(c);
  let n = 0;
  for (let i = 0; i < 20; i++) { if (g.decide("focus-move", OK).play) n++; c.step(30); }
  assert.ok(n <= 10, `${n} focus sounds in 600 ms`);
  assert.ok(n >= 1);
  c.step(1000);
  let held = 0;
  for (let i = 0; i < 20; i++) { if (g.decide("focus-move", { ...OK, repeat: i > 0 }).play) held++; c.step(40); }
  assert.equal(held, 1, "only the first press of a held key");
});

test("the same sound twice within its gap is dropped, after it plays again", () => {
  const c = clock(), g = K.createGate(c);
  assert.equal(g.decide("select", OK).play, true);
  c.step(20);
  assert.equal(g.decide("select", OK).why, "too-soon");
  c.step(K.DEFAULT_GAP);
  assert.equal(g.decide("select", OK).play, true);
});

test("one action, one sound: the more important wins, at the same importance the first", () => {
  const c = clock(), g = K.createGate(c);
  // a click (select) that opens a sheet: the sheet's open sound cuts the click short
  assert.equal(g.decide("select", OK).play, true);
  c.step(5);
  const o = g.decide("sheet-open", OK);
  assert.equal(o.play, true); assert.equal(o.duck, "select");
  // a delete confirmed in a sheet: the remove sound, then the sheet closing is dropped
  c.step(1000);
  assert.equal(g.decide("delete", OK).play, true);
  c.step(5);
  assert.equal(g.decide("sheet-close", OK).why, "shadowed");
  // a sheet closed by Back: close plays, the back that follows does not
  c.step(1000);
  assert.equal(g.decide("sheet-close", OK).play, true);
  c.step(5);
  assert.equal(g.decide("back", OK).why, "shadowed");
});

test("a message straight after an action stays quiet, an error does not", () => {
  const c = clock(), g = K.createGate(c);
  assert.equal(g.decide("list-add", OK).play, true);
  c.step(400);
  assert.equal(g.decide("toast-success", OK).why, "toast-after-action");
  c.step(10);
  assert.equal(g.decide("toast-error", OK).play, true);
  c.step(K.TOAST_QUIET_MS + 10);
  assert.equal(g.decide("toast", OK).play, true);
});

// A stub element for actionForElement: it "matches" a selector list if any of its parts is in its own list
const el = (sels, attrs = {}, text = "", inside = []) => ({
  matches: (s) => s.split(",").map((x) => x.trim()).some((x) => sels.includes(x)),
  closest: (s) => (s.split(",").map((x) => x.trim()).some((x) => inside.includes(x) || sels.includes(x)) ? {} : null),
  getAttribute: (k) => (k in attrs ? attrs[k] : null),
  textContent: text,
});

test("element to action table", () => {
  const table = [
    [el(["#listBtn"], { "aria-pressed": "false" }), "list-add"],
    [el(["#listBtn"], { "aria-pressed": "true" }), "list-remove"],
    [el([".danger-solid"]), "delete"],
    [el(["[data-goback]"]), "back"],
    [el(["#playMain"]), "play"],
    [el(["[data-play]", "a.tile"]), "play"],
    [el(["a.tile"]), "select"],
    [el([".side-item"]), "select"],
    [el([".who-tile"]), "profile-switch"],
    [el([".mi"]), "menu-item"],
    [el([".btn.primary"]), "select"],
    [el([], {}, " Cancel "), "cancel"],
    [el([], {}, "Something"), "tap"],
    [el(["[data-close]"]), null],
    [el([".btn.primary"], {}, "", [".player"]), null],
    [el(["button"], {}, "", [".kw"]), null],
  ];
  table.forEach(([e, want], i) => assert.equal(K.actionForElement(e), want, `row ${i}`));
  assert.equal(K.actionForElement(null), null);
});

test("build makes a graph that starts and ends on silence", () => {
  // A tiny fake AudioContext that records the envelope calls
  const calls = [];
  const param = (name) => ({ value: 0, setValueAtTime: (v, t) => calls.push([name, "set", v, t]), linearRampToValueAtTime: (v, t) => calls.push([name, "lin", v, t]),
    setTargetAtTime: (v, t, k) => calls.push([name, "target", v, t, k]), exponentialRampToValueAtTime: () => {}, cancelScheduledValues: () => {} });
  const node = () => ({ connect: () => {}, gain: param("gain"), frequency: param("freq"), Q: param("q"), start: () => {}, stop: () => {}, type: "" });
  const ctx = { currentTime: 0, createGain: node, createOscillator: node, createBiquadFilter: node };
  for (const name of Object.keys(K.SOUNDS)) {
    calls.length = 0;
    const stop = K.build(ctx, node(), name, 0, 1);
    assert.equal(typeof stop, "function");
    const env = calls.filter((c) => c[0] === "gain");
    assert.deepEqual(env[0].slice(1, 3), ["set", 0], `${name} starts from silence`);
    assert.deepEqual(env[env.length - 1].slice(1, 3), ["lin", 0], `${name} ends on silence`);
  }
  assert.equal(typeof K.build(ctx, node(), "select", 0, 0), "function");
});
