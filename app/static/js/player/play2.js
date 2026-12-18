// The server's play call from the page.
import { epLabel } from "../util.js";
import { S, hooks } from "../state.js";
import { toast } from "../ui.js";
import { hlog } from "../errors.js";
import { api } from "../api.js";
import { liveSources } from "./core.js";
import { useNative } from "./caps.js";
import { LOAD, START, loadNote, loadPhase, play2Cancel, splashOff, splashUp, startGiveUp, startWatch } from "./loader.js";
import { nativeLaunch } from "./native.js";


// Finds the public domain copy of one episode and plays it
// opts carry on from the player when it moves to the next episode: title and the loading screen thats already up (chain), or the app's
// player waiting on its own loading screen (inPlace). tok is the press it came from, closing the player meanwhile stops it
// The server does the whole start (POST /api/play2: the sources, the one picked, its file got ready, the next source when one won't) and this only
// shows what it says on the loading screen, then opens the player with what came back. The loading screen's lines are the server's steps

function play2Lines(r) {
  // The server answering is progress: a slow source can sit on one step for a minute and the start watchdog (30 s with nothing new) must not cancel it,
  // the server owns the time limit
  LOAD.lastStep = performance.now();
  if (typeof START !== "undefined") START.step = performance.now();
  (r.lines || []).forEach((l, i) => { if (l.state !== "todo") loadPhase(i + 1, l.text); });
  if (r.note) loadNote(r.note);
}
// The play that is playing now: the server keeps it for 10 minutes, so a broken source (nextSource) is moved on there and the next episode starts on
// it. PLAY2_ID is the one still being started (what Back cancels)

// Sources the server got ready for this play, so the player's own prepare step knows there is nothing left to wait for
export const PREPARED = new Map();
// Waits for a play call's view to be ready, failed or cancelled. Null when this press was replaced by a newer one (Back, another card)
export async function play2Poll(r, tok) {
  S.PLAY2_ID = r.id;
  for (;;) {
    if (tok != null && tok !== S.PLAY_N) { if (S.PLAY2_ID === r.id) play2Cancel(); return null; }
    play2Lines(r);
    if (r.state !== "working") break;
    r = await api(`/api/play2/${r.id}?wait=8&v=${r.v}`);
  }
  if (S.PLAY2_ID === r.id) S.PLAY2_ID = null;
  if (r.state === "cancelled") return null;
  hlog("play2_" + r.state, { id: r.id, secs: r.secs, why: r.error || "" });
  if (r.state === "ready") { S.PLAY2_CUR = r.id; PREPARED.set(r.ready.fid, Date.now()); }
  return r;
}
async function play2Run(spec, tok) {
  const r = await api("/api/play2", spec);
  hlog("play2_start", { spec: spec.file || spec.id, id: r.id });
  return play2Poll(r, tok);
}
// What the page keeps of the sources a play found: list is where the automatic moves go (no German or French unless picked, no dead ones), all is
// everything for the Sources menu, play says what it is (kind and id) so a page that lost the play can ask again
export function setSources(rd, opts, keep) {
  S.SOURCES = { list: liveSources(rd.sources), all: rd.sources, play: rd.play || null, tried: keep ? keep.tried : new Set(), skips: 0, inPlace: !!opts.inPlace };
}
// The one way a start happens for anything online: a title and id (the episode, the film) or a source by name. The server does the whole start
// (POST /api/play2) and this only shows what it says on the loading screen, then opens the player with what comes back
async function play2Start(spec, step, opts, again) {
  // In the app the app's own player does the whole start by itself (see nativeLaunch): no loading screen here, the player opens at once
  if (!opts.web && useNative()) return nativeLaunch(spec, { ...opts, from: spec.from || 0 });
  // Pressed on a page: the loading screen goes up straight away while the server works
  const fresh = !opts.chain && !opts.inPlace;
  const tok = fresh ? splashUp(opts.art, opts.name, step.text, step.phase) : opts.tok;
  if (fresh) startWatch(again, true, null);
  const fail = (msg, ms) => { if (fresh && tok === S.PLAY_N) splashOff(); toast(msg, ms); return false; };
  let r;
  try { r = await play2Run(spec, tok); }
  catch (e) { if (tok != null && tok !== S.PLAY_N) return null; hlog("lookup_fail", { ep: spec.file || spec.id, why: e.message }); return fail(e.message, 5000); }
  if (r === null || (tok != null && tok !== S.PLAY_N)) return null;
  if (r.state === "failed") {
    // Nothing to play or not out yet: a short message. Everything else (every source tried, too slow, busy): the error box with Try Again and Report Error
    if (!r.retry) return fail(r.error, 5000);
    if (fresh && tok === S.PLAY_N) { startGiveUp("play2 failed", "", r.error); return false; }
    return fail(r.error, 6000);
  }
  const rd = r.ready;
  setSources(rd, opts);
  const ok = await hooks.playFile(rd.fid, { ...opts, from: rd.from || 0, chain: opts.chain || fresh, info: rd.info });
  return ok !== false;
}
export function playEpisode(vid, v, kind = "series", opts = {}) {
  return play2Start({ kind, id: vid, from: 0 }, { text: v && v.season != null ? `Finding ${epLabel(v.season, v.episode)}` : "Finding a source", phase: 1 }, opts, () => playEpisode(vid, v, kind, { ...opts }));
}
// A source by name (the Sources list on the title page and in the player, a card that knows its stream): it plays first, the server keeps the rest
// of the list for when it breaks
export function playSource(sid, opts = {}) {
  return play2Start({ file: sid, from: opts.from || 0 }, { text: "Getting the file ready", phase: 2 }, opts, () => playSource(sid, { ...opts }));
}