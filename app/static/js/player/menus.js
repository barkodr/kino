// The player's menus.
import { $, $$, TV, clock, esc, nice } from "../util.js";
import { ic } from "../icons.js";
import { S, hooks, pl } from "../state.js";
import { toast } from "../ui.js";
import { api } from "../api.js";
import { LANG_NAME, hideMenus, pos } from "./core.js";
import { wantChannels } from "./caps.js";
import { loadHide, splashUp } from "./loader.js";
import { hasSurround, loadSubs, subDelayChange, subLookChange, subMenuExtras } from "./tracks.js";
import { tune } from "../live_player.js";
import { playSource } from "./play2.js";


// Sources: the list the play found (the same rows as the title page's list), the playing one ticked, German and French ones under their own heading.
// Only for an online source that has others. Picking one starts it from here through the same play call as everything else
function buildSourcesMenu(info) {
  const btn = $("#pSources"), menu = $("#mSources");
  const all = (S.SOURCES && (S.SOURCES.all || S.SOURCES.list)) || [];
  const on = !!(info && info.stream && !info.live && all.length > 1 && all.some((x) => x.id === info.id));
  btn.hidden = !on;
  if (!on) { menu.innerHTML = ""; return; }
  btn.innerHTML = ic("list");
  menu.innerHTML = all.map((x, i) => {
    const head = x.alt && !(all[i - 1] || {}).alt ? `<div class="menu-label">German and French</div>` : "";
    const extra = [x.lang && x.lang !== "en" ? LANG_NAME[x.lang] : "", x.sound ? `Sound ${x.sound}` : "", x.addon, x.health === "dead" ? "not answering" : ""].filter(Boolean).join(" · ");
    return `${head}<button data-ps="${esc(x.id)}" class="sub-row"><span class="chk">${x.id === info.id ? ic("check") : ""}</span><span class="sub-name"><span class="sub-lbl">${esc(x.quality || "")} ${esc(nice(x.label || ""))}</span>${extra ? `<span class="sub-extra">${esc(extra)}</span>` : ""}</span></button>`;
  }).join("");
  $$("[data-ps]", menu).forEach((b) => (b.onclick = () => {
    hideMenus();
    if (b.dataset.ps === info.id) return;
    const t = pl.title, art = t ? { background: t.background, logo: t.logo } : info.art, name = t ? t.name : info.show || info.name, from = pos();
    // The play picked from here goes on from this position, the loading screen covers the switch. If it does not start, the one that was playing carries on
    pl.hold = true; pl.v.pause();
    const tok = splashUp(art, name, "Getting the file ready", 2);
    playSource(b.dataset.ps, { from, chain: true, tok, title: t || undefined, art, name }).then((ok) => {
      if (ok === false && tok === S.PLAY_N && pl.info === info) { loadHide(); pl.hold = false; pl.v.play().catch(() => {}); }
    });
  }));
}
export function buildMenus() {
  const info = pl.info;
  $("#pSpeed").hidden = false;
  $("#pAudio").innerHTML = ic("audio");
  $("#pAudio").hidden = !!(info.live || info.recording) && info.audio.length < 2;
  // Audio tracks, then Audio Sync: resync on the spot, or shift the sound earlier or later if a file is out
  const ads = [[-1, "1s Earlier"], [-0.5, "0.5s Earlier"], [-0.25, "0.25s Earlier"], [0, "In Sync"], [0.25, "0.25s Later"], [0.5, "0.5s Later"], [1, "1s Later"]];
  // Sound output for this play: Stereo, 5.1 or 7.1, whatever the track in use has (an unprobed source offers 5.1, the server sends stereo if the track
  // is stereo). Picking one starts the converted stream with it, whatever the Surround Sound setting says, until another video is opened
  const trk = info.audio.find((a) => a.n === pl.audio), maxCh = trk ? trk.channels || 0 : hasSurround(info) || !info.audio.length ? 6 : 2;
  const outs = info.live || info.recording || (info.stream && !info.convert) ? [] : [[2, "Stereo"], ...(maxCh >= 3 ? [[6, "5.1 Surround"]] : []), ...(maxCh >= 8 ? [[8, "7.1 Surround"]] : [])];
  const wantNow = pl.ch || wantChannels(), curCh = maxCh >= 8 && wantNow >= 8 ? 8 : maxCh >= 3 && wantNow >= 6 ? 6 : 2;
  const soundOut = outs.length > 1 ? `<div class="menu-label">Sound Output</div>` + outs.map(([n, l]) => `<button data-ch="${n}"><span class="chk">${n === curCh ? ic("check") : ""}</span>${l}</button>`).join("") + `<div class="menu-sep"></div>` : "";
  $("#mAudio").innerHTML = soundOut + (info.audio.length === 1 ? `<div class="menu-label">${esc(info.audio[0].label)}</div><div class="menu-sep"></div>` : "") + (info.audio.length > 1 ? info.audio.map((a) => `<button data-a="${a.n}"><span class="chk">${a.n === pl.audio ? ic("check") : ""}</span>${esc(a.label)}</button>`).join("") + `<div class="menu-sep"></div>` : "")
    + `<div class="menu-label">Audio Sync</div><button data-resync="1"><span class="chk"></span>Resync Now</button>`
    + (info.live || info.recording ? "" : ads.map(([v, l]) => `<button data-ad="${v}"><span class="chk">${v === (pl.ad || 0) ? ic("check") : ""}</span>Sound ${l}</button>`).join(""));
  $("#pSubs").innerHTML = ic("cc");
  $("#pSubs").hidden = !info.subs.length;
  $("#mSubs").innerHTML = `<button data-s=""><span class="chk">${!pl.subId ? ic("check") : ""}</span>Off</button>` +
    info.subs.map((s) => { const extra = [s.source, s.kind === "embedded" && !s.ready ? "prepares first" : ""].filter(Boolean).join(" · ");
      return `<button data-s="${s.id}" class="sub-row"><span class="chk">${s.id === pl.subId ? ic("check") : ""}</span><span class="sub-name"><span class="sub-lbl">${esc(s.label)}</span>${extra ? `<span class="sub-extra">${esc(extra)}</span>` : ""}</span></button>`; }).join("") + (pl.subId ? subMenuExtras() : "");
  $("#mSpeed").innerHTML = [0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => `<button data-r="${r}"><span class="chk">${r === pl.rate ? ic("check") : ""}</span>${r === 1 ? "Normal" : r + "×"}</button>`).join("");
  $("#pSpeed").innerHTML = ic("speed") + (pl.rate === 1 ? "" : `<span class="rate-badge">${pl.rate}×</span>`);
  buildSourcesMenu(info);
  $("#mAudio").querySelectorAll("[data-ch]").forEach((b) => (b.onclick = () => {
    pl.ch = Number(b.dataset.ch); hideMenus(); buildMenus();
    hooks.startHls(pos());  // The sound is made on the server, so it needs a fresh stream
    toast(pl.ch === 2 ? "Stereo sound" : pl.ch === 8 ? "7.1 sound" : "5.1 sound");
  }));
  $("#mAudio").querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => {
    pl.audio = Number(b.dataset.a); hideMenus(); buildMenus();
    hooks.startHls(pos());  // A different audio track needs a fresh stream from the server
  }));
  $("#mSubs").querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { hideMenus(); pl.subUserSet = true; loadSubs(b.dataset.s); }));
  $("#mSubs").querySelectorAll("[data-sl]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); subLookChange(b.dataset.sl, 1); }));
  $("#mSubs").querySelectorAll("[data-sd]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); subDelayChange(Number(b.dataset.sd)); }));
  const rs = $("#mAudio [data-resync]");
  if (rs) rs.onclick = () => {
    hideMenus();
    // Jumping to where it already is makes the browser line sound and picture up again, a converted stream gets restarted there
    if (pl.mode === "hls") hooks.startHls(pos());
    else if (pl.mode === "live") tune();
    else pl.v.currentTime = Math.max(0, pl.v.currentTime - 0.05);
    toast("Audio resynced");
  };
  $("#mAudio").querySelectorAll("[data-ad]").forEach((b) => (b.onclick = () => {
    hideMenus();
    const v = Number(b.dataset.ad);
    // Shifting the sound happens on the server, so a file playing directly switches to the converted stream for it
    if (info.stream && info.src) { toast("This source plays directly, try Resync Now instead", 4000); return; }
    pl.ad = v; buildMenus();
    hooks.startHls(pos());
    toast(v ? `Sound ${v < 0 ? "earlier" : "later"} by ${Math.abs(v)}s` : "Audio back in sync");
  }));
  $("#mSpeed").querySelectorAll("[data-r]").forEach((b) => (b.onclick = () => { pl.rate = Number(b.dataset.r); pl.v.playbackRate = pl.rate; hideMenus(); buildMenus(); }));
  const ad = $("#pAdminIntro");
  ad.hidden = TV || !(info.is_admin && info.season != null && !info.stream);
  $("#mIntro").innerHTML = `<button data-intro="start">Intro Starts Here</button><button data-intro="end">Intro Ends Here</button>
      ${info.intro && info.intro.source === "marked" ? `<button data-intro="clear">Clear Marked Intro</button>` : ""}`;
  $$("#mIntro [data-intro]").forEach((b) => (b.onclick = () => markIntro(b.dataset.intro)));
}

// Admin marks the intro once and it works for the whole season
let introDraft = {};
async function markIntro(which) {
  hideMenus();
  const info = pl.info;
  if (which === "clear") {
    await api(`/api/admin/intro/${info.title_id}/${info.season}`, undefined, "DELETE");
    info.intro = null; toast("Marked intro cleared"); buildMenus(); return;
  }
  introDraft[which] = pos();
  if (which === "start") { toast(`Intro start set at ${clock(pos())}. Now go to where it ends.`); return; }
  if (introDraft.start == null) { toast("Set where the intro starts first"); return; }
  try {
    await api("/api/admin/intro", { title_id: info.title_id, season: info.season, start: introDraft.start, end: introDraft.end });
    info.intro = { start: introDraft.start, end: introDraft.end, source: "marked" };
    toast(`Intro saved for season ${info.season}`); introDraft = {}; buildMenus();
  } catch (e) { toast(e.message, 5000); }
}