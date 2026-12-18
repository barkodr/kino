// Offline downloads.
import { $, $$, TV, app, bytes, epLabel, esc, hue, img, nice } from "./util.js";
import { ic } from "./icons.js";
import { ME, S, hooks, kidsMode } from "./state.js";
import { confirmSheet, sheet, toast } from "./ui.js";
import { autoReport } from "./errors.js";
import { api } from "./api.js";
import { reportBtn } from "./report.js";


// ---------------------------------------------------------- offline downloads
// Films and episodes kept on this device for when there is no connection (offline.js does the work, the server makes the copy). Not on a TV or a kids profile.
let OFF_P = null, DL_BOOT = false;
export const offlineAvail = () => !TV && !kidsMode() && !!(window.isSecureContext && navigator.storage && navigator.storage.getDirectory && window.Worker && window.indexedDB);
const loadOffline = () => {
  if (window.KinoOffline) return Promise.resolve();
  if (OFF_P) return OFF_P;
  return (OFF_P = new Promise((ok, no) => {
    const sc = document.createElement("script");
    sc.src = "/static/offline.js" + (() => { const m = /\/static\/v\/([^/]+)\//.exec((document.querySelector('script[src*="app.js"]') || {}).src || ""); return m ? "?v=" + m[1] : ""; })();
    sc.onload = () => ok();
    sc.onerror = () => { OFF_P = null; sc.remove(); no(new Error("Couldn't load downloads")); };
    document.head.appendChild(sc);
  }));
};
// Who this device is, remembered, so Kino can open with no connection
const cachedMe = () => { try { return JSON.parse(localStorage.getItem("kino-me") || "null"); } catch (_) { return null; } };
export async function loadMe() {
  try {
    const me = await api("/api/me");
    S.OFFLINE = false;
    try { if (me.profile) localStorage.setItem("kino-me", JSON.stringify({ profile: me.profile, at: Date.now() })); } catch (_) {}
    return me;
  } catch (e) {
    if (e.status) throw e;  // the server answered, it isn't the connection
    const c = cachedMe();
    if (c && c.profile) { S.OFFLINE = true; return { profile: c.profile, admin: null, ip: null }; }
    throw e;
  }
}
export const dlWhen = () => { if (DL_BOOT || !ME.profile || !offlineAvail()) return; DL_BOOT = true; loadOffline().then(() => { KinoOffline.resumeAll(ME.profile.id); KinoOffline.syncPositions(); }).catch(() => {}); };

const freeSpace = async () => { const e = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate().catch(() => ({})) : {}; return e.quota ? Math.max(0, e.quota - (e.usage || 0)) : 0; };

// The Download button: pick the quality, the sound and the subtitles, then it goes to the Downloads page
export async function offlineSheet(fid, t, scope) {
  if (!offlineAvail()) return;
  try { await loadOffline(); } catch (e) { toast(e.message); return; }
  let o;
  try { o = await api(`/api/offline/options/${fid}`); } catch (e) { toast(e.message, 5000); return; }
  const m = o.meta, pref = (ME.profile && ME.profile.prefs && ME.profile.prefs.sub_lang || "").toLowerCase();
  const free = await freeSpace();
  // The other episodes of the same season in the Library, so the whole season can be asked for at once
  const sibs = t && t.kind === "series" && m.season != null ? t.files.filter((f) => f.season === m.season) : [];
  const later = t && t.kind === "series" && m.season != null ? (t.missing || []).filter((x) => x.season === m.season) : [];  // aired but not in the Library yet
  const season = sibs.length + later.length > 1;
  const sh = sheet(`<h2>Download for offline</h2><p class="secondary">${esc(m.name)}${m.kind === "series" ? " · " + esc(epLabel(m.season, m.episode)) : ""}${m.ep_name ? " · " + esc(nice(m.ep_name)) : ""}</p>
      ${season ? `<div class="dl-opts" role="radiogroup" aria-label="What to download"><label class="dl-opt"><input type="radio" name="dls" value="one" ${scope === "season" ? "" : "checked"}><span><b>Just this episode</b></span></label>
        <label class="dl-opt"><input type="radio" name="dls" value="season" ${scope === "season" ? "checked" : ""}><span><b>The whole of season ${m.season}</b> <span class="secondary">${sibs.length} episode${sibs.length === 1 ? "" : "s"} in the Library now${later.length ? `, ${later.length} more still to be saved to the Library. Those are added to your downloads by themselves as they arrive` : ""}</span></span></label></div>` : ""}
      <div class="dl-opts" role="radiogroup" aria-label="Quality">${o.qualities.map((q) => `<label class="dl-opt"><input type="radio" name="dlq" value="${q.quality}" ${q.quality === o.default ? "checked" : ""}>
        <span><b>${esc(q.quality)}</b> <span class="secondary">about ${bytes(q.est_bytes)} each</span><span class="secondary dl-note">${esc(q.note)}</span></span></label>`).join("")}</div>
      ${o.audio.length > 1 ? `<div class="set-row"><span><b>Sound</b></span><select class="plain" id="dlAudio">${o.audio.map((a) => `<option value="${a.n}" ${a.default ? "selected" : ""}>${esc(a.label)}</option>`).join("")}</select></div>` : ""}
      ${o.subs.length ? `<div class="dl-subs"><b>Subtitles</b>${o.subs.map((x) => `<label class="dl-sub"><input type="checkbox" value="${esc(x.label)}" ${pref && x.label.toLowerCase().includes(pref) ? "checked" : ""}> ${esc(x.label)}</label>`).join("")}</div>` : ""}
      <p class="secondary dl-info">Kino makes the copies on the server first (a few minutes each, a couple at a time), then they download to this device. You can leave the page and come back, the Downloads page shows where each one is. It carries on by itself after an update or a lost connection while Kino is open.${free ? ` About ${bytes(free)} free for downloads on this device.` : ""}</p>
      <div class="actions end"><button class="btn secondary" data-close>Cancel</button><button class="btn primary" id="dlGo">${ic("download")} Download</button></div>`);
  $("#dlGo", sh.el).onclick = async (e) => {
    const q = (sh.el.querySelector("input[name=dlq]:checked") || {}).value || o.default;
    const all = season && (sh.el.querySelector("input[name=dls]:checked") || {}).value === "season";
    const list = all ? sibs : [t ? t.files.find((f) => f.id === fid) || { id: fid, season: m.season, episode: m.episode, ep_name: m.ep_name } : { id: fid }];
    const each = (o.qualities.find((x) => x.quality === q) || {}).est_bytes || 0;
    if (free && each * list.length > free * 0.95) { toast(`That needs about ${bytes(each * list.length)} and this device has about ${bytes(free)} free`, 6000); return; }
    e.target.disabled = true;
    try {
      const n = await KinoOffline.startMany(list.map((f) => ({ file_id: f.id, est: each, meta: { ...m, season: f.season ?? m.season, episode: f.episode ?? m.episode, ep_name: f.ep_name || (f.id === fid ? m.ep_name : null) } })),
        { quality: q, audio: Number(($("#dlAudio", sh.el) || {}).value || 0), subLabels: $$(".dl-sub input:checked", sh.el).map((x) => x.value), profile_id: ME.profile.id,
          images: { poster: m.poster ? img(m.poster, 0, 342) : null, background: m.background ? img(m.background, 0, 640) : null } });
      // The episodes that aren't in the Library yet are watched for, and added when they turn up
      if (all && later.length) {
        const blob = (u) => (u ? fetch(u, { credentials: "same-origin" }).then((r) => (r.ok ? r.blob() : null)).catch(() => null) : null);
        await KinoOffline.want({ profile_id: ME.profile.id, title_id: t.id, season: m.season, quality: q, audio: Number(($("#dlAudio", sh.el) || {}).value || 0), subLabels: $$(".dl-sub input:checked", sh.el).map((x) => x.value),
          episodes: [...sibs.map((f) => f.episode), ...later.map((x) => x.episode)], meta: { ...m, season: m.season, episode: null, ep_name: null },
          poster: await blob(m.poster ? img(m.poster, 0, 342) : null), background: await blob(m.background ? img(m.background, 0, 640) : null),
          names: Object.fromEntries([...sibs.map((f) => [f.episode, f.ep_name]), ...later.map((x) => [x.episode, x.ep_name])]) });
      }
      sh.close();
      toast(n ? `${n} added to Downloads` : "Already in Downloads", 3000);
      location.hash = "#/downloads";
    } catch (err) { e.target.disabled = false; toast(err.message, 6000); }
  };
}

const dlEta = (sec) => (sec > 5400 ? `about ${Math.round(sec / 3600 * 10) / 10} hours left` : sec > 90 ? `about ${Math.round(sec / 60)} min left` : sec > 0 ? "less than a minute left" : "");
const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4] || "th"}`;
// Where one download is: what to say, how far along it is (0 to 1), and how many bytes are still to come
function dlState(r, place) {
  const size = r.size || 0, s = r.server || {}, dev = r.phase === "device";
  const frac = r.state === "ready" ? 1 : dev ? (size ? Math.min(1, (r.got || 0) / size) : 0) : 0;
  const left = r.state === "ready" ? 0 : Math.max(0, size - (dev ? r.got || 0 : 0));
  const o = { frac, left, speed: r.state === "downloading" && !r.waiting ? r.speed || 0 : 0, pct: Math.round(frac * 100), bad: false };
  if (r.state === "ready") return { ...o, text: "Ready to watch offline", pct: 100 };
  if (r.state === "failed") return { ...o, text: r.error || "That didn't work", bad: true };
  if (r.state === "paused") return { ...o, text: dev ? `Paused at ${o.pct}%` : "Paused" };
  if (r.state === "waiting") return { ...o, text: place ? `Queued · waiting for another download to finish (${ordinal(place)} in line)` : "Queued · waiting for another download to finish" };
  if (r.state === "queued") return { ...o, text: `Queued on the server${s.queue > 1 ? ` · ${s.queue - 1} ahead` : " · next up"}` };
  if (r.state === "preparing") { const p = Math.round((s.progress || 0) * 100); return { ...o, pct: p, frac: 0, text: r.waiting ? "Waiting for a connection" : `Getting it ready on the server ${p}%${s.eta ? " · " + dlEta(s.eta) : ""}` }; }
  const eta = o.speed && size ? (size - (r.got || 0)) / o.speed : 0;
  return { ...o, text: r.waiting ? "Waiting for a connection" : `Downloading ${bytes(r.got || 0)} of ${bytes(size)}${o.speed ? " · " + bytes(o.speed) + "/s" : ""}${eta ? " · " + dlEta(eta) : ""}` };
}
const DL_ACTIVE = ["waiting", "queued", "preparing", "downloading"];
// The line over a few downloads together: how many are ready and how long the rest will take
function dlSummary(rows, place) {
  const st = rows.map((r) => dlState(r, place.get(r.id)));
  const ready = rows.filter((r) => r.state === "ready").length, live = rows.filter((r) => DL_ACTIVE.includes(r.state)).length;
  const going = rows.filter((r) => r.state === "downloading" && !r.waiting).length, prep = rows.filter((r) => ["queued", "preparing"].includes(r.state)).length;
  const total = rows.reduce((a, r) => a + (r.size || 0), 0) || 1, done = rows.reduce((a, r, i) => a + (r.state === "ready" ? r.size || 0 : r.phase === "device" ? r.got || 0 : 0), 0);
  const speed = st.reduce((a, x) => a + x.speed, 0), left = st.reduce((a, x) => a + x.left, 0);
  const parts = [`${ready} of ${rows.length} ready`];
  if (going) parts.push(`${going} downloading`);
  if (prep) parts.push(`${prep} being made on the server`);
  const waiting = rows.filter((r) => r.state === "waiting").length; if (waiting) parts.push(`${waiting} waiting`);
  const paused = rows.filter((r) => r.state === "paused").length; if (paused) parts.push(`${paused} paused`);
  const failed = rows.filter((r) => r.state === "failed").length; if (failed) parts.push(`${failed} failed`);
  // The time left is worked out from the speed so far, and gets better as it goes. Copies still being made on the server add some time of their own
  const eta = live && speed ? left / speed + prep * 0 : 0;
  return { text: parts.join(" · "), pct: Math.round((done / total) * 100), eta: live ? (eta ? dlEta(eta) : "working out how long it will take") : "", live, ready, total, done };
}

export async function pageDownloads() {
  const n = S.ROUTE_N;
  app.innerHTML = `<main class="page narrow dl-page"><h1 class="large-title">Downloads</h1><div id="dlTop"></div><div id="dlList"><div class="empty"><span class="spin"></span></div></div></main>`;
  if (!offlineAvail()) {
    $("#dlList").innerHTML = `<div class="empty"><h2>Downloads aren't available here</h2><p>${TV ? "Downloads are for phones, tablets and computers." : kidsMode() ? "Downloads aren't available on kids profiles." : "This browser can't keep files for offline. On an iPhone, add Kino to your Home Screen first, then open it from there."}</p></div>`;
    return;
  }
  try { await loadOffline(); } catch (e) { $("#dlList").innerHTML = `<div class="empty"><h2>Couldn't load downloads</h2><p>${esc(e.message)}</p>${reportBtn("downloads", `Couldn't load downloads: ${e.message}`)}</div>`; autoReport("downloads", e.message); return; }
  if (n !== S.ROUTE_N) return;
  const urls = new Map();  // the pictures keep their address between redraws, so nothing flickers while the numbers move
  const open = new Map();  // key -> open or shut, only changed when the person taps a show
  let last = 0, later = 0;
  const draw = async () => {
    if (n !== S.ROUTE_N || !$("#dlList")) return;
    // The numbers move many times a second, the page only redraws about once a second
    const gap = 900 - (Date.now() - last);
    if (gap > 0) { if (!later) later = setTimeout(() => { later = 0; draw(); }, gap); return; }
    last = Date.now();
    const rows = (await KinoOffline.list()).filter((r) => r.profile_id === ME.profile.id).sort((a, b) => a.added - b.added);
    const wanted = (await KinoOffline.wants()).filter((w) => w.profile_id === ME.profile.id);
    const st = await KinoOffline.storage();
    // Where each waiting one is in the line on this device
    const place = new Map(); rows.filter((r) => r.state === "waiting").forEach((r, i) => place.set(r.id, i + 1));
    const art = (r) => { if (!r.poster) return `<div class="ph" style="--h:${hue(r.meta.name)}">${esc(r.meta.name)}</div>`; if (!urls.has(r.id)) urls.set(r.id, URL.createObjectURL(r.poster)); return `<img src="${urls.get(r.id)}" alt="">`; };
    const sum = dlSummary(rows, place);
    $("#dlTop").innerHTML = `${S.OFFLINE ? `<div class="note dl-off">${ic("info")} You're offline. These are saved on this device and play without a connection.</div>` : ""}
        ${sum.live ? `<div class="card dl-all"><b>${sum.live} still to come</b><div class="dl-prog"><i style="width:${sum.pct}%"></i></div><span class="dl-state">${esc(sum.text)} · ${esc(sum.eta)}</span><span class="secondary dl-hint">Keep Kino open. If the connection or the server drops, it carries on by itself.</span></div>` : ""}
        <div class="card dl-storage"><div class="dl-prog"><i style="width:${st.quota ? Math.min(100, (st.usage / st.quota) * 100) : 0}%"></i></div>
        <span class="secondary">${bytes(st.files)} of downloads on this device${st.quota ? ` · about ${bytes(Math.max(0, st.quota - st.usage))} free for more` : ""}${st.persisted ? "" : " · Kino may clear them if the device runs very low on space"}</span></div>`;
    // Shows are one card each with their episodes inside, films stand alone. What is still going comes first
    const groups = new Map();
    rows.forEach((r) => { const k = r.meta.kind === "series" ? "s:" + r.meta.name : r.id; (groups.get(k) || groups.set(k, []).get(k)).push(r); });
    const list = [...groups.entries()].map(([k, g]) => ({ k, g, live: g.some((r) => DL_ACTIVE.includes(r.state)), at: Math.max(...g.map((r) => r.added)) })).sort((x, y) => y.live - x.live || y.at - x.at);
    const acts = (r) => `${r.state === "ready" ? `<button class="btn primary small" data-dlplay>${ic("play")} Play</button>` : ""}
        ${[...DL_ACTIVE].includes(r.state) ? `<button class="round-btn sm" data-dlpause aria-label="Pause" title="Pause">${ic("pause")}</button>` : ""}
        ${["paused", "failed"].includes(r.state) ? `<button class="btn secondary small" data-dlgo>${r.state === "failed" ? "Try Again" : "Resume"}</button>` : ""}
        <button class="round-btn sm" data-dlrm aria-label="Remove" title="Remove">${ic("trash")}</button>`;
    const bar = (s) => `<div class="dl-prog ${s.bad ? "bad" : ""}"><i style="width:${s.pct}%"></i></div>`;
    $("#dlList").innerHTML = list.length ? list.map(({ k, g }) => {
      const m = g[0].meta;
      if (m.kind !== "series") { const r = g[0], s = dlState(r, place.get(r.id));
        return `<div class="dl-card" data-id="${esc(r.id)}"><div class="dl-art">${art(r)}</div>
            <div class="dl-body"><b>${esc(m.name)}</b><span class="secondary">${esc(r.quality)} · ${bytes(r.size || 0)}</span>${r.state === "ready" ? "" : bar(s)}<span class="dl-state ${s.bad ? "bad" : ""}">${esc(s.text)}</span></div>
            <div class="dl-acts">${acts(r)}</div></div>`; }
      const sm = dlSummary(g, place), seasons = [...new Set(g.map((r) => r.meta.season))].sort((a, b) => a - b);
      // Episodes asked for as part of a season that the Library doesn't have yet
      const gone = wanted.filter((w) => w.meta.name === m.name).flatMap((w) => w.episodes.filter((e) => !g.some((r) => r.meta.season === w.season && r.meta.episode === e)).map((e) => ({ season: w.season, episode: e, name: (w.names || {})[e], wait: true })));
      const items = [...g.map((r) => ({ season: r.meta.season ?? 0, episode: r.meta.episode ?? 0, r })), ...gone.map((x) => ({ season: x.season, episode: x.episode, x }))].sort((a, b) => a.season - b.season || a.episode - b.episode);
      const total = g.length + gone.length, shut = open.has(k) ? !open.get(k) : !sm.live && sm.ready === g.length;
      return `<div class="dl-card dl-show ${shut ? "" : "is-open"}" data-key="${esc(k)}" data-name="${esc(m.name)}"><button class="dl-head" type="button" aria-expanded="${!shut}"><div class="dl-art">${art(g[0])}</div>
            <div class="dl-body"><b>${esc(m.name)}</b><span class="dl-season">${seasons.map((x) => `<span class="dl-chip">Season ${x}</span>`).join("")}<span class="secondary">${sm.ready} of ${total} ready</span></span>${sm.live || gone.length ? `<div class="dl-prog"><i style="width:${Math.round((sm.done / (sm.total || 1)) * 100 * g.length / total)}%"></i></div>` : ""}
            <span class="dl-state">${esc(sm.text.replace(/^\d+ of \d+ ready( · )?/, ""))}${gone.length ? ` · ${gone.length} not in the Library yet` : ""}${sm.live ? " · " + esc(sm.eta) : ""}</span></div><span class="dl-chev" aria-hidden="true">${ic("chevron")}</span></button>
          <div class="dl-eps" ${shut ? "hidden" : ""}>${items.map((it) => { if (it.x) return `<div class="dl-ep"><div class="dl-ep-body"><b>${esc(epLabel(it.season, it.episode))}${it.x.name ? " · " + esc(nice(it.x.name)) : ""}</b><span class="dl-state">Not in the Library yet · it downloads by itself when the server has saved it</span></div></div>`;
          const r = it.r, s = dlState(r, place.get(r.id)); return `<div class="dl-ep" data-id="${esc(r.id)}"><div class="dl-ep-body"><b>${esc(epLabel(r.meta.season, r.meta.episode))}${r.meta.ep_name ? " · " + esc(nice(r.meta.ep_name)) : ""}</b>
              ${r.state === "ready" ? "" : bar(s)}<span class="dl-state ${s.bad ? "bad" : ""}">${esc(s.text)}</span></div><div class="dl-acts">${acts(r)}</div></div>`; }).join("")}
            <div class="dl-ep dl-group-acts" data-ids="${g.map((r) => esc(r.id)).join(",")}">${sm.live ? `<button class="btn secondary small" data-dlpauseall>Pause all</button>` : ""}${g.some((r) => ["paused", "failed"].includes(r.state)) ? `<button class="btn secondary small" data-dlgoall>Resume all</button>` : ""}<button class="btn secondary small" data-dlrmall>Remove all</button></div></div></div>`;
    }).join("")
      : `<div class="empty"><h2>No downloads yet</h2><p>Open a film or an episode and tap the download button. For a show you can pick the whole season. Downloads play with no connection, so they're good for a trip.</p></div>`;
    const idOf = (b) => b.closest("[data-id]").dataset.id;
    $$("[data-dlplay]").forEach((b) => (b.onclick = () => playDownload(idOf(b))));
    $$("[data-dlpause]").forEach((b) => (b.onclick = () => KinoOffline.pause(idOf(b))));
    $$("[data-dlgo]").forEach((b) => (b.onclick = () => KinoOffline.resume(idOf(b))));
    $$("[data-dlrm]").forEach((b) => (b.onclick = async () => {
      if (await confirmSheet("Remove this download?", "It's deleted from this device. You can download it again later.", "Remove", true)) { await KinoOffline.remove(idOf(b)); toast("Removed"); }
    }));
    const ids = (b) => b.closest("[data-ids]").dataset.ids.split(",");
    $$("[data-dlpauseall]").forEach((b) => (b.onclick = () => ids(b).forEach((id) => KinoOffline.pause(id))));
    $$("[data-dlgoall]").forEach((b) => (b.onclick = async () => { for (const id of ids(b)) { const r = await KinoOffline.get(id); if (r && ["paused", "failed"].includes(r.state)) await KinoOffline.resume(id); } }));
    $$("[data-dlrmall]").forEach((b) => (b.onclick = async () => {
      if (await confirmSheet("Remove all of these?", "They're deleted from this device. You can download them again later.", "Remove all", true)) { const nm = b.closest(".dl-show").dataset.name; await KinoOffline.removeMany(ids(b)); await KinoOffline.unwant(nm, ME.profile.id); toast("Removed"); }
    }));
    $$(".dl-show .dl-head").forEach((b) => (b.onclick = () => { const c = b.closest(".dl-show"), now = !c.classList.contains("is-open"); open.set(c.dataset.key, now); c.classList.toggle("is-open", now); b.setAttribute("aria-expanded", now); c.querySelector(".dl-eps").hidden = !now; }));
  };
  S.DL_UNSUB = KinoOffline.on(draw);
  await draw();
}

async function playDownload(id) {
  try { await loadOffline(); } catch (_) { return; }
  const rec = await KinoOffline.get(id);
  if (!rec || rec.state !== "ready") return;
  // In the iPhone app the saved copy plays in the system player, and where they got to comes back when it is closed
  if (rec.native && KinoOffline.native()) {
    const m = rec.meta || {};
    try {
      const r = await KinoOffline.playNative(id, await KinoOffline.position(rec.file_id) || 0, m.name || "", m.season != null ? [epLabel(m.season, m.episode), nice(m.ep_name || "")].filter(Boolean).join(" ") : "");
      if (r && r.dur > 0) { await KinoOffline.savePos(rec.file_id, r.pos, r.dur); KinoOffline.syncPositions().catch(() => {}); }
    } catch (e) { toast(e && e.message ? String(e.message) : "That download can't be opened, remove it and download it again", 6000); }
    return;
  }
  let src;
  try { src = await KinoOffline.fileUrl(id); } catch (_) { toast("That download can't be opened, remove it and download it again", 6000); return; }
  const m = rec.meta || {};
  const info = { id: rec.file_id, name: m.name, stream: true, src, cdn: null, direct: true, offline: true, offlineId: id, video: { codec: null }, audio: [], default_audio: 0,
    subs: (rec.subs || []).map((s, i) => ({ id: "o" + i, label: s.label, lang: s.label, kind: "offline" })), badges: [], download: null, resume: await KinoOffline.position(rec.file_id),
    season: m.season, episode: m.episode, ep_name: m.ep_name, show_id: null, title_id: null, intro: null, credits: null, next: null, kind: m.kind, video_id: null, ext: ".mp4",
    prefs: (ME.profile && ME.profile.prefs) || {}, is_admin: false, art: null };
  hooks.playFile(rec.file_id, { web: true, offlineInfo: info, name: m.name });
}

export function start_offline() {
  addEventListener("offline", () => { if (offlineAvail() && cachedMe()) { S.OFFLINE = true; toast("You're offline. Your downloads still play", 5000); if (!/^#\/downloads/.test(location.hash)) location.hash = "#/downloads"; } });
  addEventListener("online", async () => {
    try { await api("/api/me"); } catch (_) { return; }
    if (S.OFFLINE) { S.OFFLINE = false; toast("Back online"); hooks.route(); }
    if (window.KinoOffline) { KinoOffline.syncPositions(); if (ME.profile) KinoOffline.resumeAll(ME.profile.id); }
  });
}
