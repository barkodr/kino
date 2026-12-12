// The Server page: stats, logs, error reports.
import { $, $$, PW, TV, ago, app, bytes, clock, dur, esc, img, rate, when } from "./util.js";
import { ic, pav } from "./icons.js";
import { S } from "./state.js";
import { confirmSheet, toast } from "./ui.js";
import { api } from "./api.js";
import { startPoll } from "./poll.js";
import { topbar, wireTopbar } from "./sidebar.js";


// ---------------------------------------------------------- server page
function spark(vals, max, color, fill = true) {
  const w = 300, h = 64, n = vals.length;
  if (n < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"></svg>`;
  const m = max || Math.max(...vals, 1);
  const pts = vals.map((v, i) => `${((i / (n - 1)) * w).toFixed(1)},${(h - 2 - (Math.min(v, m) / m) * (h - 6)).toFixed(1)}`);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      ${fill ? `<polygon points="0,${h} ${pts.join(" ")} ${w},${h}" fill="${color}" opacity="0.18"/>` : ""}
      <polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}
function storageCard(title, d, color, sub) {
  if (!d) return `<section class="card span-6"><h3>${title}</h3><div class="big" style="font-size:24px">Not mounted</div><div class="note err-note">${sub || ""}</div></section>`;
  const p = d.used / d.total;
  const cls = p > 0.92 ? "red" : p > 0.8 ? "orange" : color;
  return `<section class="card span-6"><h3>${title}</h3>
      <div class="storage-big"><span class="big">${bytes(d.free)}</span><span class="secondary">free of ${bytes(d.total)}</span></div>
      <div class="progress ${cls}"><i style="width:${p * 100}%"></i></div>
      <div class="kv"><span><b>${bytes(d.used)}</b> used</span><span><b>${Math.round(p * 100)}%</b> full</span></div></section>`;
}

// What is worth a look in the library: shows with missing seasons or episodes, titles that were not matched, and two titles that are the same show
export async function pageHealth() {
  const n = S.ROUTE_N;
  app.innerHTML = topbar("health") + `<main class="page admin-page"><h1 class="large-title">Library Health</h1><div id="hBody"><div class="card skel" style="height:220px"></div></div></main>`;
  wireTopbar();
  let whole = false;
  try { whole = localStorage.getItem("kino-health-whole") === "1"; } catch (_) {}
  const plural = (k, one, many) => `${k} ${k === 1 ? one : many || one + "s"}`;
  const ext = (name) => ((/\.[a-z0-9]{2,4}$/i.exec(name || "") || [".mkv"])[0]);
  const seasonLine = (x) => x.whole
    ? `Season ${x.season}: no files${x.of ? ` (${plural(x.missing.length, "episode")} aired)` : ""}`
    : `Season ${x.season}: ${plural(x.missing.length, "episode")} missing (${esc(x.ranges)})`;
  const gapSummary = (g) => {
    const inside = g.seasons.filter((x) => !x.whole), gapS = g.seasons.filter((x) => x.whole);
    // seasons 1 to 13 and 15 to 30: runs of three or more are written as a range
    const list = (xs) => {
      const n = xs.map((x) => x.season), runs = [];
      n.forEach((s) => { const r = runs[runs.length - 1]; if (r && s === r[1] + 1) r[1] = s; else runs.push([s, s]); });
      const parts = runs.flatMap(([a, b]) => b - a >= 2 ? [`${a} to ${b}`] : a === b ? [String(a)] : [String(a), String(b)]);
      return (n.length === 1 ? "season " : "seasons ") + (parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);
    };
    const parts = [`${plural(g.missing, "episode")} missing`];
    if (inside.length) parts[0] += ` in ${list(inside)}`;
    if (gapS.length) parts.push(`no files for ${list(gapS)}`);
    return parts.join(", ");
  };
  const draw = async () => {
    const r = await api("/api/admin/library-health" + (whole ? "?whole=1" : ""));
    if (n !== S.ROUTE_N) return;
    const box = $("#hBody");
    if (!box) return;
    const link = (id, name) => `<a class="plain-link" href="#/title/${esc(id)}">${esc(name)}</a>`;
    const nothing = !r.unmatched.length && !r.series_gaps.length && !r.same_show.length;
    const fixBtn = (id) => `<button class="btn secondary small" data-hfix="${esc(id)}">Fix Match</button>`;
    box.innerHTML = `<div class="hl-intro"><p class="secondary hl-prose">This page is only about files you keep. Everything else is streamed when you press Play.</p>
        <p class="secondary hl-prose">Looked at ${plural(r.checked, "title")} in your Library${r.pending ? `, ${r.pending} not looked up yet (that happens in the background, check again in a few minutes)` : ""}. It only reads what Kino already knows and never asks the internet.</p></div>
        ${nothing ? `<section class="card set-card"><h2 class="set-title">All Good</h2><p class="secondary hl-prose">Every file is matched, no show you keep has a hole in it, and nothing is listed twice.</p></section>` : ""}
        <section class="card set-card hl-card" id="hlMissing"><div class="set-card-head"><h2 class="set-title">Missing Episodes (${plural(r.series_gaps.length, "show")})</h2></div>
          <p class="secondary set-hint hl-prose">Episodes missing inside a season you keep, and seasons missing between two seasons you keep. Seasons before or after the ones you keep are not listed, and nothing counts before it has aired.</p>
          <label class="set-row"><span><b>Show Whole Missing Seasons</b><span class="secondary">Also list every aired season with no files, before or after the ones you keep</span></span><input type="checkbox" class="switch" id="hlWhole" ${whole ? "checked" : ""}></label>
          ${r.series_gaps.length ? `<div class="list hl-list">${r.series_gaps.map((g) => `<div class="li hl-row">
            <details class="hl-det grow"><summary><span class="hl-name">${esc(g.name)}</span><span class="secondary hl-sum">${esc(gapSummary(g))}</span></summary>
              <div class="hl-more">${g.seasons.map((x) => `<div class="secondary">${seasonLine(x)}</div>`).join("")}
                <div class="secondary hl-kept">You keep season${g.kept.length === 1 ? "" : "s"} ${g.kept.join(", ")}. ${link(g.id, "Open the show")}</div></div></details>
            <button class="btn secondary small" data-hignore="${esc(g.show)}" data-hname="${esc(g.name)}">Ignore</button></div>`).join("")}</div>`
          : `<p class="secondary hl-prose">No holes in the shows you keep.</p>`}
        </section>
        ${r.ignored.length ? `<section class="card set-card hl-card" id="hlIgnored"><h2 class="set-title">Ignored (${plural(r.ignored.length, "show")})</h2>
          <p class="secondary set-hint hl-prose">Shows you keep only partly on purpose. Missing Episodes leaves them out.</p>
          <div class="list">${r.ignored.map((x) => `<div class="li"><span class="grow">${esc(x.name)}${x.missing ? ` <span class="secondary">${plural(x.missing, "episode")} missing</span>` : ""}</span><button class="btn secondary small" data-hundo="${esc(x.show)}">Undo</button></div>`).join("")}</div></section>` : ""}
        ${r.unmatched.length ? `<section class="card set-card hl-card"><h2 class="set-title">Not Matched (${plural(r.unmatched.length, "title")})</h2>
          <p class="secondary set-hint hl-prose">Files in your Library that Kino couldn't name, so they show with the name from the file. Streamed titles are never listed here. Use Fix Match to pick the right title, or rename the file like the hint and Kino finds it on the next scan.</p>
          <div class="list">${r.unmatched.map((u) => `<div class="li hl-row"><span class="grow hl-text"><b>${link(u.id, u.name + (u.year ? ` (${u.year})` : ""))}</b>
            <span class="secondary mono hl-file">${esc(u.example)}${u.files > 1 ? ` and ${plural(u.files - 1, "more file")}` : ""}</span>
            <span class="secondary hl-hint">Rename hint: <span class="mono">${esc(u.kind === "series" ? `Show Name S01E01${ext(u.example)}` : `Full Title (Year)${ext(u.example)}`)}</span></span></span>
            ${fixBtn(u.id)}</div>`).join("")}</div></section>` : ""}
        ${r.same_show.length ? `<section class="card set-card hl-card"><h2 class="set-title">Same Show Twice (${plural(r.same_show.length, "title")})</h2>
          <p class="secondary set-hint hl-prose">Two Library titles were matched to the same show or film but are kept apart, so its files are split.</p>
          <div class="list">${r.same_show.map((g) => `<div class="li hl-row"><span class="grow hl-text"><b>${esc(g.matched || "")}</b>
            ${g.titles.map((t) => `<span class="secondary">${link(t.id, t.name)}: ${plural(t.files, "file")}, read as ${t.kind === "series" ? "a show" : "a film"}${t.files === 1 && t.example ? ` <span class="mono hl-file">${esc(t.example)}</span>` : ""}</span>`).join("")}
            <span class="secondary hl-hint">${g.why === "kind" ? "One part was read as a film because Kino couldn't read a season and episode in its file name. Use Fix Match and tick This is one episode of a show, or rename it like Show Name S01E03." : "Both have the same match but different names. Rename the files so the show's name is the same in all of them, and they join on the next scan."}</span></span>
            ${fixBtn(g.titles[g.titles.length - 1].id)}</div>`).join("")}</div></section>` : ""}`;
    const wh = $("#hlWhole");
    if (wh) wh.onchange = () => { whole = wh.checked; try { localStorage.setItem("kino-health-whole", whole ? "1" : "0"); } catch (_) {} draw(); };
    $$("[data-hignore]", box).forEach((b) => (b.onclick = async () => {
      try { await api("/api/admin/library-health/ignore", { show: b.dataset.hignore, name: b.dataset.hname }); toast(`${b.dataset.hname} is ignored`); draw(); } catch (e) { toast(e.message, 4000); }
    }));
    $$("[data-hundo]", box).forEach((b) => (b.onclick = async () => {
      try { await api(`/api/admin/library-health/ignore/${encodeURIComponent(b.dataset.hundo)}`, undefined, "DELETE"); draw(); } catch (e) { toast(e.message, 4000); }
    }));
    $$("[data-hfix]", box).forEach((b) => (b.onclick = () => { S.OPEN_FIX = b.dataset.hfix; location.hash = "#/title/" + b.dataset.hfix; }));
  };
  await draw();
}

// ---- activity: who is on Kino and what they are watching (admin)
export async function pageActivity() {
  const n = S.ROUTE_N;
  let days = 7;
  app.innerHTML = topbar("activity") + `<main class="page admin-page"><h1 class="large-title">Activity</h1><div id="acBody"><div class="card skel" style="height:220px"></div></div></main>`;
  wireTopbar();
  const draw = async () => {
    const r = await api("/api/admin/activity?days=" + days);
    if (n !== S.ROUTE_N) return;
    const kind = { live: "Live TV", episode: "Episode", movie: "Movie", stream: "Online source" };
    const nameLink = (x) => x.title_id ? `<a class="plain-link" href="#/title/${esc(x.title_id)}">${esc(x.name)}</a>` : esc(x.name);
    const peak = Math.max(1, ...r.strip.map((d) => d.secs));
    const dayName = (d) => new Date(d + "T12:00:00").toLocaleDateString([], { weekday: "short" });
    const body = `<div class="actions" style="margin:0 0 12px"><select class="plain" id="acDays" aria-label="Time range">${[[1, "Last 24 hours"], [7, "Last 7 days"], [30, "Last 30 days"], [r.keep_days, `Last ${r.keep_days} days`]].map(([v, l]) => `<option value="${v}" ${v === days ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <section class="card set-card"><h2 class="set-title">On Kino Now</h2>
          ${r.now.length ? `<div class="list">${r.now.map((x) => `<div class="li ac-li">${pav({ icon: x.icon, image: x.image }, "sm")}<span class="grow ac-text"><b>${esc(x.name)}</b>${x.kids ? ` <span class="secondary">Kids</span>` : ""}<br>${x.watching
          ? `<span>${x.watching.paused ? "Paused" : "Watching"} ${esc(x.watching.name)}${x.watching.sub ? `, ${esc(x.watching.sub)}` : ""}</span><br><span class="secondary">${esc(x.watching.device.replace("/", " on "))} · for ${esc(dur(x.watching.secs))}${x.watching.dur ? ` · ${Math.min(100, Math.round(100 * x.watching.pos / x.watching.dur))}% through` : ""}</span>`
          : `<span class="secondary">Browsing · ${esc(ago(x.last))} · ${esc(x.devices.map((d) => d.label.replace("/", " on ")).join(", "))}</span>`}</span></div>`).join("")}</div>`
          : `<p class="secondary">Nobody is on Kino right now.</p>`}</section>
        <section class="card set-card"><h2 class="set-title">Watch Time</h2>
          <div class="ac-strip" role="img" aria-label="Watch time per day">${r.strip.map((d) => `<div class="ac-day" title="${esc(d.day)}: ${esc(dur(d.secs))}"><span class="ac-bar" style="height:${Math.max(2, Math.round(100 * d.secs / peak))}%"></span>${r.strip.length <= 14 ? `<span class="ac-lbl">${esc(dayName(d.day))}</span>` : ""}</div>`).join("")}</div>
          ${r.people.length ? `<div class="list">${r.people.map((x) => `<div class="li ac-li">${pav({ icon: x.icon, image: x.image }, "sm")}<span class="grow ac-text"><b>${esc(x.name)}</b><br><span class="secondary">${esc(dur(x.secs))} in ${x.plays} play${x.plays === 1 ? "" : "s"}${x.top ? ` · most: ${esc(x.top)}` : ""} · last ${esc(ago(x.last))}</span></span></div>`).join("")}</div>` : `<p class="secondary">Nothing watched in this time.</p>`}</section>
        <section class="card set-card"><h2 class="set-title">Recent Plays</h2><p class="secondary set-hint">Only plays of 30 seconds or more. Time counts while the picture is moving, not while it is paused.</p>
          ${r.recent.length ? `<div class="list">${r.recent.map((x) => `<div class="li ac-li">${pav({ icon: x.icon, image: x.image }, "sm")}<span class="grow ac-text"><b>${nameLink(x)}</b>${x.sub ? ` <span class="secondary">${esc(x.sub)}</span>` : ""}<br><span class="secondary">${esc(x.profile)} · ${esc(kind[x.kind] || "")} · ${esc(dur(x.secs))} · ${esc(x.device.replace("/", " on "))} · ${esc(ago(x.last))}</span></span></div>`).join("")}</div>` : `<p class="secondary">Nothing yet.</p>`}</section>
        <section class="card set-card"><h2 class="set-title">AI Search</h2>${r.ai && r.ai.on
        ? `<p class="secondary set-hint">Claude reads the words of an idea search first, nothing else is sent. This month: ${r.ai.calls} search${r.ai.calls === 1 ? "" : "es"}, about $${r.ai.usd.toFixed(2)} of the $${r.ai.cap.toFixed(2)} limit. Each profile can use it ${r.ai.day_cap} times a day. Over a limit, search carries on without it.</p>`
        : `<p class="secondary set-hint">Off. Add ANTHROPIC_API_KEY to the server settings to let a small Claude model understand searches in any language.</p>`}</section>
        <section class="card set-card"><h2 class="set-title">Privacy</h2><p class="secondary set-hint">Only admins can see this page. Plays are kept for ${r.keep_days} days, then deleted by themselves.</p>
          <div class="actions"><button class="btn secondary small" id="acClear">Clear Activity</button></div></section>`;
    const box = $("#acBody");
    if (!box) return;
    box.innerHTML = body;
    $("#acDays").onchange = (e) => { days = +e.target.value; draw(); };
    $("#acClear").onclick = async () => {
      if (!(await confirmSheet("Clear activity?", "This deletes the list of who watched what. It does not touch anyone's watch history or Continue Watching.", "Clear"))) return;
      await api("/api/admin/activity/clear", {});
      toast("Activity cleared");
      draw();
    };
  };
  startPoll(draw, 10000);
}

export async function pageServer() {
  app.innerHTML = topbar("server") + `<main class="page admin-page"><h1 class="large-title">Server</h1><div id="srvBody"><div class="card skel" style="height:220px"></div></div>
      <div id="stress"></div><div id="srvErrors"></div><div id="errorReports"></div><div id="handoffLog"></div><div id="playLog"></div><div id="backups"></div><div id="appLog"></div><div id="storageReview"></div></main>`;
  wireTopbar();
  startPoll(drawServer, 3000);
  drawStress();
  drawSrvErrors();
  drawErrorReports();
  drawHandoffLog();
  drawPlayLog();
  drawBackups();
  drawAppLog();
  drawStorageReview();
}

// Stress test: pretend viewers on the server to see if it copes before handing out access
async function drawStress() {
  const box = $("#stress");
  if (!box) return;
  const r = await api("/api/admin/stress").catch(() => null);
  if (!r || !$("#stress")) return;
  const running = r.state === "running" || r.state === "starting";
  const res = r.result;
  const last = (r.samples || []).slice(-1)[0];
  const pct = running && r.seconds ? Math.min(100, ((r.samples || []).length / r.seconds) * 100) : 0;
  const f1 = (x) => (x == null ? "-" : x.toFixed(2));
  box.innerHTML = `<section class="card backups"><h2 class="set-title">Stress Test</h2>
      <p class="secondary set-hint">Runs pretend viewers on the server for a while: some converting a film exactly like the player does, the rest reading a film off the Storage Box at a normal streaming rate like direct play. Each one either keeps up with real time or it doesn't, that's what decides if playback would stutter. Real people watching at the same time might notice it. It can't test your internet upload, for that you need about 8 Mbps per person.</p>
      ${running ? `<div class="state-line running"><span class="dot"></span>Running ${r.viewers} pretend viewers (${r.converting} converting, ${r.direct} direct)…</div>
          <div class="progress thin" style="margin:12px 0"><i style="width:${pct}%"></i></div>
          ${last ? `<div class="note">CPU ${Math.round(last.cpu)}% · memory ${bytes(last.mem)} · Storage Box ${rate(last.disk)}</div>` : ""}
          <div class="actions"><button class="btn secondary small" id="stStop">Stop</button></div>`
      : `<div class="stress-form">
          <label><span>People</span><input type="number" id="stN" min="1" max="40" value="${r.viewers || 20}"></label>
          <label><span>Converting</span><select class="plain" id="stC">${[0, 25, 50, 75, 100].map((x) => `<option value="${x}" ${x === 50 ? "selected" : ""}>${x}%</option>`).join("")}</select></label>
          <label><span>For</span><select class="plain" id="stS">${[30, 60, 120, 300].map((x) => `<option value="${x}" ${x === 60 ? "selected" : ""}>${x < 60 ? x + " seconds" : x / 60 + " minute" + (x > 60 ? "s" : "")}</option>`).join("")}</select></label>
          <button class="btn primary small" id="stGo">Run Test</button></div>`}
      ${res ? `<div class="stress-res ${res.ok ? "good" : "bad"}"><b>${res.ok ? `${r.viewers} people at once looks fine` : "It struggled: " + esc(res.problems.join(", "))}</b>
          <div class="list">
            ${res.convert.n ? `<div class="li"><span class="grow">Converted streams</span><span class="r">${res.convert.ok} of ${res.convert.n} kept up, slowest ${f1(res.convert.slowest)}× real time${res.convert.reencoding ? `, ${res.convert.reencoding} fully re-encoding` : ""}</span></div>` : ""}
            ${res.direct.n ? `<div class="li"><span class="grow">Direct play from the Storage Box</span><span class="r">${res.direct.ok} of ${res.direct.n} kept up, ${f1(res.direct.total_mbps)} Mbps in total</span></div>` : ""}
            <div class="li"><span class="grow">CPU</span><span class="r">peak ${Math.round(res.cpu_peak)}%, average ${Math.round(res.cpu_avg)}%</span></div>
            <div class="li"><span class="grow">Memory</span><span class="r">peak ${bytes(res.mem_peak)} (${Math.round(res.mem_pct_peak)}%)</span></div>
            <div class="li"><span class="grow">Internet upload needed</span><span class="r">about ${res.upload_needed_mbps} Mbps for ${r.viewers} people in 1080p</span></div>
          </div></div>` : r.state === "failed" ? `<div class="err-note">${esc(r.error || "The test failed")}</div>` : ""}
    </section>`;
  const go = $("#stGo");
  if (go) go.onclick = async () => {
    try { await api("/api/admin/stress", { viewers: Number($("#stN").value), converted: Number($("#stC").value), seconds: Number($("#stS").value) }); setTimeout(drawStress, 800); }
    catch (e) { toast(e.message, 5000); }
  };
  const sp = $("#stStop"); if (sp) sp.onclick = async () => { await api("/api/admin/stress/stop", {}).catch(() => {}); };
  if (running) setTimeout(() => { if ($("#stress") === box) drawStress(); }, 2000);
}

// Errors on the server that weren't handled, so a "Request failed" on someone's phone can be looked up
async function drawSrvErrors() {
  const r = await api("/api/admin/errors").catch(() => null);
  const box = $("#srvErrors");
  if (!r || !box) return;
  box.innerHTML = `<section class="card backups"><h2 class="set-title">Server Errors</h2>
      <p class="secondary set-hint">Things that went wrong on the server since it last started. Cleared when Kino restarts.</p>
      ${r.items.length ? "" : `<div class="note">Nothing has gone wrong since Kino last started.</div>`}
      <div class="list">${r.items.slice(0, 15).map((x) => `<div class="li"><span class="grow"><b>${esc(x.path)}</b><br><span class="secondary">${esc(x.error)}</span></span><span class="r">${esc(when(x.at))}</span></div>`).join("")}</div></section>`;
}

// When and why videos stopped to load, from the players and the server, so a "it keeps buffering" can be looked up
const PLOG_NAMES = { handoff: "Next episode", start: "Slow start", stall: "Stopped to load", seek_wait: "Wait after skipping", slow_piece: "Slow piece", hls_error: "Player error", hls_restart: "Stream restarted", error: "Error", hls_start: "Converting started", ffmpeg_died: "Converting stopped", slow_storage: "Storage Box slow", play_info: "Played", no_picture: "No picture" };
async function drawPlayLog() {
  const r = await api("/api/admin/playlog").catch(() => null);
  const box = $("#playLog");
  if (!r || !box) return;
  const sum = {};
  for (const x of r.day) if (x.kind === "stall") { const k = `${x.platform || "Server"} · ${x.src}`; sum[k] = sum[k] || { n: 0, s: 0 }; sum[k].n += x.n; sum[k].s += x.s || 0; }
  const sumLine = Object.entries(sum).map(([k, v]) => `${esc(k)}: ${v.n} ${v.n === 1 ? "stop" : "stops"}, ${Math.round(v.s)} s`).join("<br>");
  // Starts are logged every time, only slow ones (over 5 seconds) are worth showing
  // Moving on to the next episode logs every step, only the ones where something went wrong show here
  // A play that went well (direct, first picture quickly, nothing dropped) isn't a problem: Played shows only when it was converted, slow or rough
  const fine = (x) => { const d = x.data || {}; return x.kind === "play_info" && d.mode === "direct" && (d.first_frame == null || d.first_frame < 8) && !(d.dropped > 30) && !d.retries; };
  const items = r.items.filter((x) => !((x.kind === "start" || x.kind === "hls_start") && (x.secs || 0) < 5) && !fine(x)
    && !(x.kind === "handoff" && ["chain_start", "lookup_ok", "native_open"].includes((x.data || {}).stage))).slice(0, 25);
  const MODE = { hls: "converted", direct: "direct play", copy: "picture copied", transcode: "picture converted" };
  const PLAYER = { android: "Android player", web: "web player", exo: "Kino player" };
  // The video and what was done with it (Played and No picture come from the players and the converter), so "sound but no picture" can be read here
  const detail = (x) => { const d = x.data || {}; return [x.platform, x.profile, PLAYER[d.engine] || "", MODE[d.mode] || "", d.codec, d.format && d.format !== d.codec ? `decoder sees ${d.format}` : "", d.decoder,
    d.first_frame != null ? `first picture ${d.first_frame} s` : "", d.dropped ? `${d.dropped} dropped` : "", d.retries ? `${d.retries} reconnects` : "", d.ahead != null ? `${d.ahead} s ready` : "",
    d.pos != null ? `at ${clock(d.pos)}` : "", d.details, d.code ? `answer ${d.code}` : "", d.error, d.mb ? `${d.mb} MB` : "", d.stage, d.why,
    d.caps && String(d.caps).length > 12 ? `decodes: ${d.caps}` : "", d.app ? `app ${d.app}` : ""].filter(Boolean).map(String).join(" · "); };
  box.innerHTML = `<section class="card backups"><h2 class="set-title">Playback Problems</h2>
      <p class="secondary set-hint">When videos stopped to load, started slowly or broke off, from the players and from the server. Kept for 2 weeks.</p>
      <p class="set-hint">${sumLine ? `<b>Last 24 hours</b><br>${sumLine}` : "No stops to load in the last 24 hours."}${r.top.length ? `<br>Most stops: ${r.top.map((x) => `${esc(x.name || "?")} (${x.n}, ${Math.round(x.s || 0)} s)`).join(", ")}` : ""}</p>
      <div class="list">${items.map((x) => `<div class="li"><span class="grow" style="white-space:normal;overflow-wrap:anywhere"><b>${esc(PLOG_NAMES[x.kind] || x.kind)}${x.secs != null ? ` ${x.secs < 10 ? x.secs.toFixed(1) : Math.round(x.secs)} s` : ""}</b> ${esc(x.name || "")}<br><span class="secondary">${esc(detail(x))}</span></span><span class="r">${esc(when(x.at))}</span></div>`).join("")}</div></section>`;
}

// The reports sent with Report Error from any player, newest first, each with a Copy button that puts it on the clipboard as plain text
async function drawErrorReports() {
  const r = await api("/api/admin/error-reports").catch(() => null);
  const box = $("#errorReports");
  if (!r || !box) return;
  const text = (x) => { const t = new Date(x.at * 1000), d = x.detail || {};
    return [`${t.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${t.toLocaleTimeString()}  ${x.auto ? "automatic" : "reported"}${x.n > 1 ? " x" + x.n : ""}  ${x.platform || ""}  app ${x.app || "?"}  ${x.profile || ""}`, `${x.title || x.name || ""}  ${x.media || ""}`, `${x.stage}: ${x.message}`,
      d.state ? `state: ${d.state}` : "", d.page ? `page: ${d.page}` : "", "steps:", ...(d.client || []).map((l) => "  " + l), "server:", ...(d.server || []).map((l) => "  " + l)].filter((l) => l !== "").join("\n"); };
  box.innerHTML = `<section class="card backups"><h2 class="set-title">Error Reports</h2>
      <p class="secondary set-hint">Sent with Report Error in a player's error box, newest first. Kept for 30 days.</p>
      ${r.items.length ? `<button class="btn primary small" id="ercAll">Copy the Last 10</button>` : ""}
      ${r.items.length ? "" : `<div class="note">No reports yet.</div>`}
      <div class="list">${r.items.slice(0, 20).map((x, i) => `<div class="li"><span class="grow" style="white-space:normal;overflow-wrap:anywhere"><b>${esc(x.stage)}</b> ${esc(x.title || x.name || "")}${x.n > 1 ? ` <span class="secondary">×${x.n}</span>` : ""}<br><span class="secondary">${esc([x.auto ? "automatic" : "reported", x.platform, x.app && "app " + x.app, x.profile, x.message].filter(Boolean).join(" · "))}</span></span>
        <span class="r">${esc(when(x.at))}</span><button class="btn secondary small" data-erc="${i}">Copy</button></div>`).join("")}</div></section>`;
  const all = $("#ercAll", box);
  if (all) all.onclick = async () => { try { await navigator.clipboard.writeText(r.items.slice(0, 10).map(text).join("\n\n----\n\n")); toast("Copied the last 10"); } catch (_) { toast("Couldn't copy", 3000); } };
  $$("[data-erc]", box).forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(text(r.items[Number(b.dataset.erc)])); toast("Copied"); } catch (_) { toast("Couldn't copy", 3000); } }));
}
// Every step of moving on to the next episode in order (the page's and the app player's), with a button that copies it as text to send on
async function drawHandoffLog() {
  const r = await api("/api/admin/playlog/handoff").catch(() => null);
  const box = $("#handoffLog");
  if (!r || !box) return;
  const line = (x) => { const d = x.data || {}; const { stage, app, tv, ...rest } = d; const t = new Date(x.at * 1000);
    return `${t.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${t.toLocaleTimeString()}  ${x.platform || ""}  ${stage || "?"}  ${x.media || ""}  ${Object.entries(rest).map(([k, v]) => `${k}=${v}`).join(" ")}${app ? `  app ${app}` : ""}`; };
  const text = r.items.slice(-120).map(line).join("\n");
  box.innerHTML = `<section class="card backups"><div class="sr-head"><div><h2 class="set-title">Next Episode Log</h2>
      <p class="secondary set-hint">Every step of moving on to the next episode, from the page and the app's player, newest last. Press Copy and send it on.</p></div>
      <button class="btn secondary small" id="hoCopy">Copy</button></div>
      <pre class="note" style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;max-height:340px;overflow:auto">${r.items.length ? esc(text) : "Nothing yet. Play an episode and go on to the next one."}</pre></section>`;
  $("#hoCopy").onclick = async () => { try { await navigator.clipboard.writeText(text); toast("Copied"); } catch (_) { toast("Couldn't copy, select the text instead", 4000); } };
}

// What the tv apps reported, mainly the page crashing or being closed by android for memory
async function drawAppLog() {
  const r = await api("/api/admin/clientlog").catch(() => null);
  const box = $("#appLog");
  if (!r || !box || !r.items.length) return;
  box.innerHTML = `<section class="card backups"><h2 class="set-title">App Problems</h2>
      <p class="secondary set-hint">When the Kino app on a TV or phone has to reload a page it reports it here, so it's clear which pages are too heavy for which devices. Cleared when Kino restarts.</p>
      <div class="list">${r.items.slice(0, 15).map((x) => `<div class="li"><span class="grow"><b>${esc(x.kind)}</b> on ${esc(x.page || "?")}<br><span class="secondary">${esc([x.device, x.profile, x.detail].filter(Boolean).join(" · "))}</span></span><span class="r">${esc(when(x.at))}</span></div>`).join("")}</div></section>`;
}

// Nightly copies of the database on the Storage Box
async function drawBackups() {
  const r = await api("/api/admin/backups").catch(() => null);
  const box = $("#backups");
  if (!r || !box) return;
  const okLine = r.error && (!r.last || r.error_at > r.last)
    ? `<div class="state-line error"><span class="dot"></span>Last backup failed: ${esc(r.error)}</div>`
    : r.last ? `<div class="state-line running"><span class="dot"></span>Last backup ${esc(when(r.last))}</div>` : `<div class="state-line"><span class="dot"></span>No backup yet, the first one runs a few minutes after Kino starts</div>`;
  box.innerHTML = `<section class="card backups">
      <div class="sr-head"><div><h2 class="set-title">Backups</h2>
        <p class="secondary set-hint">Profiles, watch history, ratings, addons and devices are copied to the Storage Box every night. The last 14 nights and one a month for 6 months are kept.</p></div>
        <button class="btn secondary small" id="bkNow">${ic("refresh")} Back Up Now</button></div>
      ${okLine}
      ${r.backups.length ? `<div class="list bk-list">${r.backups.slice(0, 8).map((b) => `<div class="li"><span class="grow">${esc(when(b.at))}</span><span class="r">${bytes(b.size)}</span>
        <a class="round-btn sm" href="/api/admin/backups/${encodeURIComponent(b.name)}" download aria-label="Download backup from ${esc(when(b.at))}" title="Download">${ic("download")}</a></div>`).join("")}</div>
        ${r.backups.length > 8 ? `<p class="secondary sr-empty">${r.backups.length - 8} older backup${r.backups.length - 8 === 1 ? "" : "s"} kept as well.</p>` : ""}` : ""}
      <p class="secondary sr-empty">To restore one, see Restoring a Backup in the README.</p>
    </section>`;
  $("#bkNow").onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { await api("/api/admin/backups", {}); toast("Backup saved"); } catch (x) { toast(x.message, 6000); }
    drawBackups();
  };
}

// What could be cleared off the Storage Box, things everyone has watched and things nobody started in months
async function drawStorageReview() {
  const r = await api("/api/admin/storage").catch(() => null);
  const box = $("#storageReview");
  if (!r || !box) return;
  const row = (t, sub) => `<div class="sr-row"><span class="fm-post">${t.poster ? `<img src="${img(t.poster, 0, PW())}" alt="" data-fallback="hide">` : ""}</span>
      <span class="grow"><b>${esc(t.name)}</b><span class="secondary">${esc(sub)}</span></span><span class="secondary sr-size">${bytes(t.size)}</span>
      <button class="round-btn sm" data-clear="${t.id}" data-name="${esc(t.name)}" data-size="${t.size}" aria-label="Delete ${esc(t.name)}" title="Delete from Library">${ic("trash")}</button></div>`;
  const sum = (l) => l.reduce((a, t) => a + t.size, 0);
  const st = r.storage;
  box.innerHTML = `<section class="card storage-review">
      <div class="sr-head"><div><h2 class="set-title">Free Up Space</h2>
        <p class="secondary set-hint">${st ? `The Storage Box is ${Math.round(st.pct)}% full with ${bytes(st.free)} left.${st.warn ? " It's getting full, these are the easiest things to clear." : ""}` : "The Storage Box isn't connected right now."}</p></div></div>
      <h3 class="sr-sub">Watched by Everyone <span class="secondary">${r.watched_by_everyone.length ? bytes(sum(r.watched_by_everyone)) : ""}</span></h3>
      ${r.watched_by_everyone.length ? r.watched_by_everyone.map((t) => row(t, `${t.kind === "series" ? `${t.count} episodes` : "Movie"} · last watched ${ago(t.last)}`)).join("") : `<p class="secondary sr-empty">Nothing yet, every profile has to have finished it.</p>`}
      <h3 class="sr-sub">Not Started in 3 Months <span class="secondary">${r.never_watched.length ? bytes(sum(r.never_watched)) : ""}</span></h3>
      ${r.never_watched.length ? r.never_watched.map((t) => row(t, `${t.kind === "series" ? `${t.count} episodes` : "Movie"} · added ${ago(t.added)}`)).join("") : `<p class="secondary sr-empty">Nothing, everything older has been watched by someone.</p>`}
    </section>`;
  $$("[data-clear]", box).forEach((b) => (b.onclick = async () => {
    if (!(await confirmSheet(`Delete ${b.dataset.name}?`, `${bytes(Number(b.dataset.size))} is removed from the Storage Box for everyone. The sync won't download it again.`, "Delete"))) return;
    try { const x = await api(`/api/admin/title/${b.dataset.clear}`, undefined, "DELETE"); toast(`Deleted, ${bytes(x.freed)} freed`); drawStorageReview(); }
    catch (e) { toast(e.message, 5000); }
  }));
}

async function drawServer() {
  const s = await api("/api/admin/stats");
  const up = await api("/api/admin/upstream").catch(() => null);
  const b = $("#srvBody");
  if (!b) return;
  const h = s.hist, last = h[h.length - 1] || { cpu: 0, mem: 0, rx: 0, tx: 0, rd: 0, wr: 0 };
  const netMax = Math.max(...h.map((x) => Math.max(x.rx, x.tx)), 1024);
  const ioMax = Math.max(...h.map((x) => Math.max(x.rd, x.wr)), 1024);
  const wd = s.watchdog;
  b.innerHTML = `<div class="cards">
      <section class="card span-3"><h3>CPU</h3><div class="big">${Math.round(last.cpu)}<small>%</small></div>${spark(h.map((x) => x.cpu), 100, "#0a84ff")}
        <div class="note">${s.cores} cores, load ${s.load.map((l) => l.toFixed(2)).join(" ")}</div></section>
      <section class="card span-3"><h3>Memory</h3><div class="big">${Math.round(s.mem.percent)}<small>%</small></div>${spark(h.map((x) => x.mem), 100, "#30d158")}
        <div class="note">${bytes(s.mem.used)} of ${bytes(s.mem.total)}${s.swap.total ? `, swap ${bytes(s.swap.used)}` : ""}</div></section>
      <section class="card span-3"><h3>Network</h3><div class="big" style="font-size:26px">${rate(last.rx)}</div>${spark(h.map((x) => x.rx), netMax, "#64d2ff")}
        <div class="legend"><span><i style="background:#64d2ff"></i>In ${rate(last.rx)}</span><span><i style="background:#bf5af2"></i>Out ${rate(last.tx)}</span></div></section>
      <section class="card span-3"><h3>Disk Activity</h3><div class="big" style="font-size:26px">${rate(last.rd + last.wr)}</div>${spark(h.map((x) => x.rd + x.wr), ioMax, "#ff9f0a")}
        <div class="legend"><span>Read ${rate(last.rd)}</span><span>Write ${rate(last.wr)}</span></div></section>
      ${up ? `<section class="card span-12"><h3>Source Hosts</h3>
        <div class="note" style="margin:2px 0 10px">What the server asked other hosts for in the last hour. A host that says "too many requests" is left alone for as long as it asks.
          ${up.merged ? `${up.merged} identical request${up.merged === 1 ? " was" : "s were"} merged into one. ` : ""}${up.stale ? `${up.stale} time${up.stale === 1 ? "" : "s"} an older answer was used. ` : ""}${up.ips.length ? `Leaving from ${up.ips.length} addresses.` : "Leaving from one address (set OUTBOUND_IPS to spread it)."}</div>
        ${up.banners ? `<div class="note" style="margin:0 0 10px">${up.banners.on ? `Titles without a banner picture are hidden from Home, browse and search: ${up.banners.dropped} left out since the server started, ${up.banners.missing} known without one and ${up.banners.with} with one.${up.banners.pending ? ` ${up.banners.pending} were still being checked.` : ""}${up.banners.errors ? ` ${up.banners.errors} checks couldn't reach the picture host (those titles stay).` : ""}` : "Titles without a banner picture are shown (HIDE_NO_BANNER=0)."}</div>` : ""}
        ${up.hosts.length ? `<div class="list">${up.hosts.map((h) => `<div class="li"><span class="grow"><b>${esc(h.host)}</b> <span class="secondary">${h.list} data, ${h.check} checks, ${h.play} video · ${h.open} open now, most at once ${h.peak}</span>
          ${h.last.length ? `<span class="addon-desc secondary">Said too many requests ${h.last.map((l) => `${l.ago < 90 ? l.ago + "s" : Math.round(l.ago / 60) + " min"} ago with ${l.open} open and ${l.recent} requests in the minute before`).join(", ")}</span>` : ""}</span>
          <span class="r">${h.wait ? `<span class="badge warn">Waiting ${h.wait}s</span>` : h.limited ? `<span class="badge warn">${h.limited} limited</span>` : `<span class="badge">Fine</span>`}</span></div>`).join("")}</div>` : `<div class="secondary">Nothing asked yet.</div>`}</section>` : ""}
      ${storageCard("Storage Box", s.disks.box, "blue", "The watchdog reconnects it automatically within a minute.")}
      ${storageCard("VPS Disk", s.disks.vps, "")}
      <section class="card span-8"><h3>Busiest Processes</h3><div class="list">${s.procs.map((p) => `<div class="li"><span class="grow">${esc(p.name)} <span class="tertiary">${esc(p.user || "")}</span></span><span class="r">${p.cpu.toFixed(1)}% CPU</span><span class="r">${bytes(p.mem)}</span></div>`).join("")}</div></section>
      <section class="card span-4"><h3>Mount Watchdog</h3>
        ${wd ? `<div class="state-line ${wd.ok ? "running" : "error"}" style="margin-top:6px"><span class="dot"></span>${wd.ok ? "Storage Box connected" : "Reconnecting"}</div>
          <div class="note">Checked ${ago(wd.last_check)}. ${wd.remounts ? `Reconnected ${wd.remounts} time${wd.remounts === 1 ? "" : "s"}, last ${ago(wd.last_remount)}.` : "No reconnects needed."}${wd.last_error ? `<br><span class="err-note">${esc(wd.last_error)}</span>` : ""}</div>`
        : `<div class="note">The watchdog hasn't reported yet. It runs every minute once installed.</div>`}
        <h3 style="margin-top:18px">Uptime</h3><div class="big" style="font-size:22px">${dur(s.uptime)}</div>
        <div class="note">${s.players} active player${s.players === 1 ? "" : "s"}</div></section>
    </div>`;
  // On a tv the cards with nothing to press in them can still be landed on, so the remote steps down through them
  if (TV) $$(".card", b).forEach((c, n) => { if (!$("a,button,input,select", c)) { c.tabIndex = 0; c.dataset.card = String(n); } });
}