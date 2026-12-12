// Getting an online source's file ready.
import { S } from "../state.js";
import { hlog } from "../errors.js";
import { api } from "../api.js";
import { moreSources } from "./core.js";
import { LOAD, loadNote, startGiveUp } from "./loader.js";
import { PREPARED } from "./play2.js";
import { nextSource } from "./sources.js";

// Gets an online source's file ready on the server before anything plays (prepare in app.py). The loading screen stays on Getting the file ready
// with a note while the server waits, it tries busy answers and passing errors again there. Gives back null when it is ready (or the server is
// older and has no such thing: the player then asks the source itself like before), {error, next} when it can't be had, or false when the press
// was cancelled meanwhile
export async function prepareSource(fid, tok) {
  // The server got this one ready as part of the play call a moment ago
  if (Date.now() - (PREPARED.get(fid) || 0) < 300000) return null;
  S.PREP_SID = fid;
  let fails = 0;
  for (;;) {
    let r;
    try { r = await api(`/api/prepare/${fid}`, { wait: 8 }); }
    catch (e) {
      if (tok !== S.PLAY_N) return false;
      if (e.status === 404 || e.status === 405) { S.PREP_SID = null; return null; }
      // The server didn't answer (a blip on the line): asked again a few times, the job there keeps going meanwhile
      if (++fails > 3) { S.PREP_SID = null; return { error: e.message, next: true }; }
      await new Promise((ok) => setTimeout(ok, 1500));
      if (tok !== S.PLAY_N) return false;
      continue;
    }
    if (tok !== S.PLAY_N) return false;
    if (r.state === "ready") { S.PREP_SID = null; if (r.attempt) hlog("prepare_ok", { fid, secs: r.secs, attempt: r.attempt }); return null; }
    if (r.state === "failed") { S.PREP_SID = null; hlog("prepare_fail", { fid, secs: r.secs, why: r.error }); return { error: r.error || "The source didn't send the file", next: r.next_source !== false }; }
    loadNote(r.note || "the source is getting the file");
  }
}
// A source that couldn't be got ready: the next one if there is one, otherwise the message with Try Again
export function prepFailed(fid, from, p) {
  S.NATIVE_BUSY = 0;
  if (p.next && moreSources(fid) && nextSource(fid, from, p.error)) return;
  startGiveUp("prepare failed", LOAD.lines.length ? LOAD.lines[LOAD.lines.length - 1].text : "", p.error);
}