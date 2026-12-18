// Audio track pick, subtitles.
import { $, esc } from "../util.js";
import { ME, hooks, pl } from "../state.js";
import { toast } from "../ui.js";
import { api } from "../api.js";
import { pos } from "./core.js";
import { wantChannels } from "./caps.js";


// Picks the audio track for the profile's language. Tracks are matched by there language tag first, then by the name
// the file gives them, cause plenty of files have untagged tracks just called "English" or "ENG 5.1"
const LANG_CODES = { English: ["en", "eng"], German: ["de", "ger", "deu"], French: ["fr", "fre", "fra"], Spanish: ["es", "spa"], Italian: ["it", "ita"], Dutch: ["nl", "dut", "nld"], Polish: ["pl", "pol"], Portuguese: ["pt", "por"], Russian: ["ru", "rus"], Japanese: ["ja", "jpn"], Korean: ["ko", "kor"], Chinese: ["zh", "chi", "zho"], Swedish: ["sv", "swe"], Danish: ["da", "dan"], Norwegian: ["no", "nor"], Finnish: ["fi", "fin"], Turkish: ["tr", "tur"], Arabic: ["ar", "ara"], Hindi: ["hi", "hin"] };
// A device that asked for surround takes the track with the most channels among the ones that fit (never a commentary one), stereo devices keep the old pick
// A source that has surround sound: its probed tracks say so, or (not looked at yet) its title does
export const hasSurround = (info) => !!(info.sound_hint && !/stereo|mono/i.test(info.sound_hint)) || (info.audio || []).some((a) => (a.channels || 0) >= 3) || (info.badges || []).some((b) => /^[3-7]\.[01]/.test(b));
function surroundPick(info, pool) {
  if (wantChannels() < 6) return null;
  const ok = (pool || info.audio || []).filter((x) => !/comment/i.test(x.label || ""));
  const best = ok.reduce((a, b) => ((b.channels || 0) > ((a && a.channels) || 0) ? b : a), null);
  return best && (best.channels || 0) >= 3 ? best.n : null;
}
export function pickAudio(info, want) {
  if (!info.audio || info.audio.length < 2) return info.default_audio;
  if (!want) {
    // No language chosen: the surround track in the language of the default one
    const d = info.audio.find((x) => x.n === info.default_audio);
    const sp = surroundPick(info, d ? info.audio.filter((x) => x.lang === d.lang) : []);
    return sp != null ? sp : info.default_audio;
  }
  const codes = LANG_CODES[want] || [];
  const has = (x) => {
    const l = String(x.lang || "").toLowerCase(), lab = String(x.label || "").toLowerCase();
    if (l === want.toLowerCase() || codes.includes(l)) return true;
    return lab.includes(want.toLowerCase()) || codes.some((c) => new RegExp(`(^|[^a-z])${c}([^a-z]|$)`).test(lab));
  };
  // Commentary tracks are nearly always the second english one, skip them unless theres nothing else
  const hits = info.audio.filter(has);
  const sp = hits.length ? surroundPick(info, hits) : null;
  if (sp != null) return sp;
  const main = hits.find((x) => !/comment/i.test(x.label || "")) || hits[0];
  return main ? main.n : info.default_audio;
}

export async function loadSubs(id, quiet) {
  pl.subId = id || null; pl.cues = null;
  $("#subsLayer").innerHTML = "";
  hooks.buildMenus();
  if (!id) return;
  const fid = pl.info.id;
  if (pl.info.offline) {
    // A downloaded film keeps its subtitles on the device
    const txt = await KinoOffline.subText(pl.info.offlineId, Number(String(id).slice(1)));
    if (!pl.info || pl.subId !== id) return;
    if (!txt) { toast("Those subtitles couldn't be loaded"); return; }
    pl.cues = parseVtt(txt);
    if (!quiet) toast("Subtitles on");
    return;
  }
  for (let i = 0; i < 120; i++) {
    const r = await fetch(`/api/subs/${fid}/${id}`, { credentials: "same-origin" });
    if (!pl.info || pl.info.id !== fid || pl.subId !== id) return;
    if (r.status === 202) {
      if (i === 0) toast("Preparing subtitles. For big files this can take a few minutes.", 6000);
      await new Promise((res) => setTimeout(res, 5000));
      continue;
    }
    if (!r.ok) { toast("Those subtitles couldn't be loaded"); return; }
    pl.cues = parseVtt(await r.text());
    if (!quiet) toast("Subtitles on");
    return;
  }
}

function parseVtt(txt) {
  const ts = (s) => { const p = s.trim().split(":").map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
  const cues = [];
  for (const block of txt.replace(/\r/g, "").split(/\n\n+/)) {
    const lines = block.split("\n");
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i].split("-->");
    const text = lines.slice(i + 1).join("\n").replace(/<[^>]+>/g, "").replace(/\{\\[^}]*\}/g, "").trim();
    if (text) cues.push({ s: ts(a), e: ts(b.trim().split(/\s/)[0]), text });
  }
  return cues;
}

// Looks of the subtitles (size, colour, background, how high) come from the profile settings and can be changed from the subtitle menu while watching.
// The delay (subtitles later or earlier) belongs to the file and is remembered for it on this device
const SUB_OPTS = { size: [["s", "Small"], ["m", "Medium"], ["l", "Large"], ["xl", "Extra Large"]], color: [["white", "White"], ["yellow", "Yellow"], ["cyan", "Cyan"], ["green", "Green"]],
  bg: [["box", "Box"], ["shadow", "Shadow"], ["none", "None"]], pos: [["low", "Low"], ["high", "Higher"]] };
export const subLook = (o) => {
  const l = $("#subsLayer"), look = pl.subLook = { size: o.sub_size || o.size || "m", color: o.sub_color || o.color || "white", bg: o.sub_bg || o.bg || "box", pos: o.sub_pos || o.pos || "low" };
  l.dataset.size = look.size; l.dataset.color = look.color; l.dataset.bg = look.bg; l.dataset.pos = look.pos;
};
export const subDelayGet = (fid) => { try { return Number(localStorage.getItem("kinoSubDelay:" + fid)) || 0; } catch (_) { return 0; } };
const subDelaySet = (fid, v) => { try { v ? localStorage.setItem("kinoSubDelay:" + fid, String(v)) : localStorage.removeItem("kinoSubDelay:" + fid); } catch (_) {} };
let subSaveT;
export function subLookChange(key, dir) {
  const list = SUB_OPTS[key], cur = list.findIndex(([v]) => v === pl.subLook[key]);
  pl.subLook[key] = list[(cur + dir + list.length) % list.length][0];
  subLook(pl.subLook);
  clearTimeout(subSaveT);
  subSaveT = setTimeout(() => api("/api/profile", { prefs: { sub_size: pl.subLook.size, sub_color: pl.subLook.color, sub_bg: pl.subLook.bg, sub_pos: pl.subLook.pos } }, "PUT")
    .then((r) => { if (r && r.profile) ME.profile = r.profile; }).catch(() => {}), 600);
  hooks.buildMenus();
}
export function subDelayChange(d) {
  pl.subDelay = d === 0 ? 0 : Math.round(((pl.subDelay || 0) + d) * 10) / 10;
  subDelaySet(pl.info.id, pl.subDelay);
  renderSubs(true);
  hooks.buildMenus();
}
export const subMenuExtras = () => {
  const name = (k) => (SUB_OPTS[k].find(([v]) => v === (pl.subLook || {})[k]) || SUB_OPTS[k][0])[1];
  const row = (k, label) => `<button data-sl="${k}" class="sub-set"><span class="chk"></span>${label}: <b>${name(k)}</b></button>`;
  const d = pl.subDelay || 0;
  return `<div class="menu-sep"></div><div class="sub-delay" role="group" aria-label="Subtitle delay"><span>Delay <b>${d > 0 ? "+" : ""}${d.toFixed(1)}s</b></span>
      <button data-sd="-0.5" aria-label="Show subtitles 0.5 seconds earlier" title="Earlier">−</button><button data-sd="0.5" aria-label="Show subtitles 0.5 seconds later" title="Later">+</button>${d ? `<button data-sd="0" aria-label="Reset the delay">Reset</button>` : ""}</div>
      <div class="menu-sep"></div>${row("size", "Size")}${row("color", "Colour")}${row("bg", "Background")}${row("pos", "Position")}`;
};

let lastSubText = null;
export function renderSubs(force) {
  if (!pl.cues) return;
  const t = pos() - (pl.subDelay || 0);
  const active = pl.cues.filter((c) => c.s <= t && c.e >= t).map((c) => c.text).join("\n");
  if (active === lastSubText && !force) return;
  lastSubText = active;
  $("#subsLayer").innerHTML = active ? `<span>${esc(active)}</span>` : "";
}