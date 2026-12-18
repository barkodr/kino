// The sources of a play and moving to the next one.
import { S, hooks, pl } from "../state.js";
import { toast } from "../ui.js";
import { hlog } from "../errors.js";
import { api } from "../api.js";
import { LOAD, loadHide, splashOff, splashUp, startGiveUp } from "./loader.js";
import { play2Poll, setSources } from "./play2.js";


// The sources a title or episode was played from. When one turns out broken it gets marked on the server (so it
// goes to the back of the list next time) and the next one plays straight away, instead of asking about players

// A source broke (or would not get ready): the server marks it, remembers the ones tried, waits when a host is busy and gets the next source ready from
// this position (POST /api/play2/{id}/source-failed). This only starts that and returns whether there is somewhere to go
export function nextSource(fid, from, why, loud) {
  if (!S.SOURCES || !S.SOURCES.list.some((x) => x.id === fid)) {
    // The player gave up on a source and there is no list to carry on from: say so, instead of dropping back to the page without a word
    if (!S.SOURCES) api(`/api/streams/${fid}/bad`, { why: why || "" }).catch(() => {});
    if (loud) toast("That source didn't play and there's no other one to try. Pick one from the Sources list.", 7000);
    return false;
  }
  // The debrid account has used its whole day of bandwidth, every source from it fails the same way, so say so once and stop
  if (/daily bandwidth/i.test(why || "")) { toast(why, 12000); return false; }
  S.SOURCES.tried.add(fid);
  if (S.SOURCES.list.length < 2) { api(`/api/streams/${fid}/bad`, { why: why || "" }).catch(() => {}); toast("None of the sources for this would play. Try again later, or another player from the player's menu.", 7000); return false; }
  moveSource(fid, from, why);
  return true;
}
let MOVING = null;
async function moveSource(fid, from, why) {
  // A second press on Next Source (or the player giving up on the same source twice) while the move is already going changes nothing
  if (MOVING === fid) return;
  MOVING = fid;
  try { await moveSource2(fid, from, why); } finally { if (MOVING === fid) MOVING = null; }
}
async function moveSource2(fid, from, why) {
  const tok = S.PLAY_N, keep = S.SOURCES, inPlace = !!(S.SOURCES && S.SOURCES.inPlace);
  hlog("next_source", { from: fid, why: why || "" });
  // The loading screen carries it (up already when the start was still going, brought up when a source broke while playing)
  if (!LOAD.on) {
    const t = pl.title, i = pl.info || (S.NATIVE && S.NATIVE.info) || {};
    splashUp(t ? { background: t.background, logo: t.logo } : i.art, t ? t.name : i.show || i.name || "", "Getting the file ready", 2);
  }
  let r;
  try {
    // The play is still on the server: it moves on from there. A page that lost it (reloaded, or the server restarted) asks again for the same title
    // and says which sources were tried
    if (S.PLAY2_CUR) {
      try { r = await api(`/api/play2/${S.PLAY2_CUR}/source-failed`, { fid, pos: from || 0, why: why || "" }); }
      catch (e) { if (e.status !== 404) throw e; S.PLAY2_CUR = null; }
    }
    if (!r) {
      if (!keep || !keep.play) throw new Error("That source didn't play and there's no other one to try. Pick one from the Sources list.");
      r = await api("/api/play2", { ...keep.play, from: from || 0, exclude: [...keep.tried] });
    }
    r = await play2Poll(r, tok);
  } catch (e) { if (tok !== S.PLAY_N) return; r = { state: "failed", error: e.message, retry: true }; }
  if (r === null || tok !== S.PLAY_N) return;
  if (r.state === "failed") {
    // The account's own limit (or nothing left that will play): said once, the run through the list stops
    if (!r.retry) { S.PLAY_N++; if (pl.info) loadHide(); else splashOff(); hlog("gave_up", { why: r.error }); toast(r.error, 12000); return; }
    startGiveUp("source move failed", "", r.error);
    return;
  }
  const rd = r.ready;
  setSources(rd, { inPlace }, keep);
  hooks.playFile(rd.fid, { from: from || rd.from || 0, chain: true, inPlace, info: rd.info });
}