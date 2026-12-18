// The Sync page.
import { $, ago, app, bytes, dur, epLabel, esc, hue, img, rate, when } from "./util.js";
import { ic } from "./icons.js";
import { S } from "./state.js";
import { toast } from "./ui.js";
import { api } from "./api.js";
import { drawMediaCard } from "./settings_admin.js";
import { startPoll } from "./poll.js";
import { setActive, syncState, topbar, updateSyncChip, wireTopbar } from "./sidebar.js";
import { pageActivity, pageHealth, pageServer } from "./server.js";


// ---------------------------------------------------------- sync page
// One Admin page with a switch between Server, Sync, Library Health and Activity. Each of those draws itself the way it always did (they put
// themselves on screen before their first wait), then the heading and the switch are put on top of what they drew
const ADMIN_TABS = [["server", "Server"], ["sync", "Sync"], ["health", "Library Health"], ["activity", "Activity"]];
export async function pageAdmin(tab) {
  const t = ADMIN_TABS.some(([k]) => k === tab) ? tab : "server";
  const run = { server: pageServer, sync: pageSync, health: pageHealth, activity: pageActivity }[t]();
  const main = $("main.page", app), h1 = main && $(".large-title", main);
  if (h1) {
    h1.textContent = "Admin";
    h1.insertAdjacentHTML("afterend", `<nav class="admin-tabs" aria-label="Admin sections">${ADMIN_TABS.map(([k, l]) => `<a href="#/admin/${k}" ${k === t ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`);
  }
  setActive("admin");
  return run;
}

async function pageSync() {
  app.innerHTML = topbar("sync") + `<main class="page admin-page"><h1 class="large-title">Sync</h1><div id="syncBody"><div class="card skel" style="height:220px"></div></div>
      <section class="card set-card" id="mediaCard" style="margin-top:18px"><div class="skel" style="height:80px"></div></section></main>`;
  wireTopbar();
  startPoll(drawSync, 2000);
  drawMediaCard();
}

async function drawSync() {
  S.SYNC = await api("/api/admin/sync");
  updateSyncChip();
  const b = $("#syncBody");
  if (!b) return;
  const s = S.SYNC, st = s.status || {}, c = s.current, svc = s.service;
  const running = svc.state === "active" || svc.state === "activating";
  const ss = syncState(s);
  const pct = c && c.total ? c.bytes / c.total : 0;
  const eta = c && c.speed > 0 ? (c.total - c.bytes) / c.speed : null;
  const last = st.last_run;
  const failed = st.failed || [];
  const skipped = st.skipped || [];
  let headline, line;
  if (s.paused) {
    const forever = s.paused.until > 32000000000;
    headline = forever ? "Paused until you resume" : `Paused until ${when(s.paused.until)}`;
    line = "Scheduled syncs are skipped while paused.";
  } else if (running && c) {
    headline = c.title ? `${c.title}${c.episode != null ? " " + epLabel(c.season, c.episode) : ""}` : c.name;
    line = c.name;
  } else if (running) {
    headline = st.state === "listing" ? "Checking TorBox for new downloads" : "Starting";
    line = "";
  } else {
    headline = last ? (last.result === "ok" ? (last.new ? `Downloaded ${last.new} new file${last.new === 1 ? "" : "s"}` : "Everything is up to date")
      : last.result === "error" ? "The last sync failed" : last.result === "stopped" ? "The last sync was stopped" : "Waiting for the next sync") : "No sync has run yet";
    line = last ? `${last.message ? last.message + ". " : ""}Finished ${ago(last.finished)}.` : "";
  }
  // With nothing downloading and no poster, an empty coloured box sat next to "No sync has run yet", so it is left out
  const post = s.poster ? `<img src="${img(s.poster, 0, 342)}" alt="" data-fallback="hide">` : running ? `<div class="ph" style="--h:${hue(headline)}"></div>` : "";

  b.innerHTML = `<div class="cards">
      <section class="card now-card span-12">
        ${c && c.background ? `<div class="bgblur" style="background-image:url(&quot;${esc(img(c.background, 0, 640))}&quot;)"></div>` : ""}
        ${post ? `<div class="post">${post}</div>` : ""}
        <div style="min-width:0">
          <div class="state-line ${ss.cls}"><span class="dot"></span>${running ? (c ? "Downloading" : "Running") : s.paused ? "Paused" : ss.cls === "error" ? "Needs attention" : "Idle"}</div>
          <div class="now-title">${esc(headline)}</div>
          ${line ? `<div class="secondary" style="font-size:14px;overflow-wrap:anywhere">${esc(line)}</div>` : ""}
          ${running && c ? `<div class="progress"><i style="width:${pct * 100}%"></i></div>
            <div class="kv"><span><b>${Math.floor(pct * 100)}%</b></span><span><b>${bytes(c.bytes)}</b> of ${bytes(c.total)}</span><span><b>${rate(c.speed)}</b></span>${eta != null ? `<span><b>${dur(eta)}</b> left</span>` : ""}
            ${st.queue_total ? `<span>File <b>${Math.min(st.queue_done + 1, st.queue_total)}</b> of ${st.queue_total}</span>` : ""}</div>` : ""}
          <div class="actions" style="margin-top:18px">
            ${running ? `<button class="btn danger small" data-act="stop">${ic("stop")} Stop Sync</button>`
            : `<button class="btn primary small" data-act="start">${ic("refresh")} Sync Now</button>`}
            ${s.paused ? `<button class="btn secondary small" data-act="resume">${ic("play")} Resume</button>` : ""}
          </div>
        </div>
      </section>
      <section class="card span-4"><h3>Next Sync</h3>
        <div class="big" style="font-size:26px">${s.paused ? "Paused" : esc(when(s.timer.next))}</div>
        <div class="note">${s.timer.last ? `Last started ${esc(when(s.timer.last))}` : "Runs every day on the timer"}${s.timer.state && s.timer.state !== "active" ? ". The timer is off, enable it with systemctl" : ""}</div></section>
      <section class="card span-4"><h3>Last Run</h3>
        <div class="big" style="font-size:26px">${last ? `${last.new} new` : "–"}</div>
        <div class="note ${last && last.result === "error" ? "err-note" : ""}">${last ? `${last.failed ? `${last.failed} failed, ` : ""}${last.skipped ? `${last.skipped} skipped, ` : ""}took ${dur(last.finished - last.started)}${last.result === "error" && last.message ? `. ${esc(last.message)}` : ""}` : "Nothing yet"}</div></section>
      <section class="card span-4"><h3>Service</h3>
        <div class="big" style="font-size:26px;text-transform:capitalize">${esc(svc.state || "unknown")}</div>
        <div class="note">${svc.error ? esc(svc.error) : `Result: ${esc(svc.result || "–")}`}</div></section>
      <section class="card span-6"><h3>Pause Syncing</h3>
        <div class="secondary" style="font-size:15px">Stops the current download and skips scheduled syncs until the time runs out.</div>
        <div class="presets">${[[24, "1 day"], [48, "2 days"], [72, "3 days"], [168, "1 week"], [336, "2 weeks"], [0, "Until I resume"]]
        .map(([h, l]) => `<button class="btn secondary small" data-pause="${h}">${l}</button>`).join("")}</div>
        <form class="custom-pause" id="customPause"><label for="ph">Or pause for</label><input id="ph" type="number" min="1" max="2000" step="1" value="6" inputmode="numeric"><span>hours</span>
          <button class="btn secondary small" type="submit">Pause</button></form></section>
      <section class="card span-6"><h3>Recently Downloaded</h3>
        <div class="list">${(st.recent || []).slice(0, 8).map((r) => `<div class="li"><span class="grow">${esc(r.name)}</span><span class="r">${bytes(r.size)}</span><span class="r">${ago(r.at)}</span></div>`).join("") || `<div class="secondary" style="font-size:15px;padding-top:8px">Finished downloads show up here.</div>`}</div>
      </section>
      ${failed.length ? `<section class="card span-6"><h3 style="display:flex;align-items:center">Failed Downloads<button class="btn secondary small" style="margin-left:auto" data-act="retry" ${running ? "disabled" : ""}>${ic("refresh")} Retry Failed</button></h3>
        <div class="list">${failed.slice(0, 8).map((f) => `<div class="li"><span class="grow" title="${esc(f.error)}">${esc(f.name)}</span><span class="r err-note">${esc((f.error || "Failed").slice(0, 40))}</span></div>`).join("")}</div>
        <div class="note">Failed files are tried again on every sync, Retry just does it now.</div></section>` : ""}
      ${skipped.length ? `<section class="card span-6"><h3>Skipped as Duplicates</h3>
        <div class="list">${skipped.slice(0, 8).map((f) => `<div class="li"><span class="grow" title="${esc(f.name)}">${esc(f.name)}</span><span class="r">${esc(f.reason)}</span></div>`).join("")}</div>
        <div class="note">Kino skips copies of something you already have in 1080p or better, and only keeps one copy when TorBox has several.</div></section>` : ""}
      <section class="card span-12" style="display:flex;align-items:center;gap:16px;flex-wrap:wrap">
        <div style="flex:1;min-width:220px"><h3>Library</h3><div style="font-size:15px">${s.library.files} files, last scanned ${s.library.scanned_at ? ago(s.library.scanned_at) : "never"}</div></div>
        <button class="btn secondary small" id="rescan">${ic("refresh")} Rescan Library</button></section>
    </div>`;

  b.querySelectorAll("[data-act]").forEach((x) => (x.onclick = () => syncAction(x.dataset.act)));
  b.querySelectorAll("[data-pause]").forEach((x) => (x.onclick = () => syncAction("pause", { hours: Number(x.dataset.pause) })));
  $("#customPause").onsubmit = (e) => { e.preventDefault(); const h = Number($("#ph").value); if (h > 0) syncAction("pause", { hours: h }); };
  $("#rescan").onclick = async () => { await api("/api/admin/rescan", {}); toast("Rescanning the library"); };
}

async function syncAction(act, body = {}) {
  const msgs = { start: "Sync started", retry: "Retrying failed downloads", stop: "Stopping the sync", resume: "Sync resumed", pause: "Sync paused" };
  try {
    await api(`/api/admin/sync/${act}`, body);
    toast(msgs[act]);
    setTimeout(drawSync, 600);
  } catch (e) { toast(e.message, 6000); }
}