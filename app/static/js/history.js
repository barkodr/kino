// History and interests.
import { $, $$, ago, app, clock, epLabel, esc, hue, img, nice } from "./util.js";
import { ic } from "./icons.js";
import { ME, S, hooks } from "./state.js";
import { confirmSheet, toast } from "./ui.js";
import { api } from "./api.js";
import { topbar, wireTopbar } from "./sidebar.js";
import { playFile } from "./player/play.js";


// ---------------------------------------------------------- interests
// Things this profile is into, strongest first. Kino picks them up from everything watched (the Library and the addons, marked Picked Up),
// a person can add, keep or remove them. A line says when they were worked out and from how much, or why there are none yet.
// Personalised Rows sets how much of Home comes from them (see docs/interests.md)
function interestStatus(s) {
  if (!s) return "";
  if (s.error) return s.error;
  if (s.code === "ok") return `Updated ${ago(s.at).replace(/^Just now$/, "just now")} from ${s.titles} ${s.titles === 1 ? "thing" : "things"} you watched${s.source === "claude" ? ", with help from Claude" : ""}.`;
  if (s.code === "waiting") return `Waiting for details of ${s.waiting} ${s.waiting === 1 ? "title" : "titles"}. Kino looks them up in the background.`;
  if (s.code === "few") return `Not enough watched yet (${s.titles} of ${s.need}). Kino picks some up once you've watched ${s.need} things.`;
  return "";
}

export async function drawInterests() {
  const box = $("#intCard");
  if (!box) return;
  let r;
  try { r = await api("/api/interests"); } catch (e) { box.innerHTML = `<h2 class="set-title">Your Interests</h2><div class="err-note">${esc(e.message)}</div>`; return; }
  const kindName = { genre: "Genre", person: "Person", word: "Topic" };
  const s = r.status || {};
  const line = interestStatus(s);
  const none = s.code === "empty" || s.code === "new" || !s.code;
  const strength = (w) => `<span class="int-meter" aria-hidden="true"><i style="width:${Math.round(Math.max(0.08, Math.min(1, w || 0)) * 100)}%"></i></span>`;
  box.innerHTML = `<h2 class="set-title">Your Interests</h2>
      <p class="secondary set-hint">Tell Kino what you're into, like a genre, an actor or director, or a topic like Heists or Space. Recommendations lean towards these but still show other things you might like. Kino adds some itself from what you've been watching, strongest first.</p>
      ${line ? `<p class="int-status" id="intStatus">${esc(line)}</p>` : ""}
      ${s.ai_text && !none ? `<p class="secondary int-ai">${esc(s.ai_text)}</p>` : ""}
      <div class="int-list">${r.interests.length ? r.interests.map((i) => `<span class="int-item"><button class="int-chip ${i.auto ? "auto" : ""}" data-int="${esc(i.name)}" aria-label="Remove ${esc(i.name)}" title="Remove">
          <span>${esc(i.name)}</span><span class="int-kind">${i.auto ? "Picked Up" : i.pinned ? "Kept" : kindName[i.kind] || ""}</span>${strength(i.weight)}${ic("close")}</button>${i.auto ? `<button class="int-keep" data-pin="${esc(i.name)}" aria-label="Keep ${esc(i.name)}" title="Keep">${ic("check")}<span>Keep</span></button>` : ""}</span>`).join("")
      : none ? `<span class="secondary">No interests yet. Add some below, or watch a few things and Kino will pick some up.</span>` : ""}</div>
      <form class="int-add" id="intForm"><input id="intIn" placeholder="Add an interest" maxlength="40" autocomplete="off" enterkeyhint="done"><button class="btn primary small" type="submit">${ic("plus")} Add</button></form>
      <div class="form-err" id="intErr" role="alert"></div>
      ${r.suggestions.length ? `<div class="menu-label" style="padding-left:0">Ideas</div><div class="int-list">${r.suggestions.map((x) => `<button class="int-chip sugg" data-add="${esc(x.name)}" data-kind="${x.kind}">${ic("plus")}<span>${esc(x.name)}</span></button>`).join("")}</div>` : ""}
      <div class="set-row"><span><b>Refresh Now</b><span class="secondary">Looks at what you've watched again straight away. Kino also does this once a day.</span></span>
        <button class="btn secondary small" id="intRefresh" ${r.busy ? "disabled" : ""}>${r.busy ? "Working..." : "Refresh Now"}</button></div>
      <label class="set-row"><span><b>Personalised Rows</b><span class="secondary">How much of Home comes from your interests. Normal is about a quarter of the rows, the rest is new and popular.</span></span>
        <select class="plain" id="intMode" aria-label="Personalised Rows">${[["normal", "Normal"], ["fewer", "Fewer"], ["off", "Off"]].map(([v, t]) => `<option value="${v}" ${r.mode === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <div class="set-row"><span><b>Start Over</b><span class="secondary">Forgets your interests and what you've watched so far for recommendations. Your history and ratings stay.</span></span>
        <button class="btn secondary small" id="intReset">Reset Recommendations</button></div>`;
  const add = async (name, kind) => {
    try { await api("/api/interests", { name, kind }); toast(`Added ${name}`); drawInterests(); }
    catch (e) { $("#intErr").textContent = e.message; }
  };
  $("#intForm").onsubmit = (e) => { e.preventDefault(); const v = $("#intIn").value.trim(); if (v) add(v); };
  $$("[data-add]", box).forEach((b) => (b.onclick = () => add(b.dataset.add, b.dataset.kind)));
  $$("[data-int]", box).forEach((b) => (b.onclick = async () => {
    await api("/api/interests?name=" + encodeURIComponent(b.dataset.int), undefined, "DELETE").catch(() => {});
    toast(`Removed ${b.dataset.int}`);
    drawInterests();
  }));
  $$("[data-pin]", box).forEach((b) => (b.onclick = async () => {
    try { await api("/api/interests/pin", { name: b.dataset.pin }); toast(`Kept ${b.dataset.pin}`); drawInterests(); }
    catch (e) { $("#intErr").textContent = e.message; }
  }));
  $("#intRefresh").onclick = async () => {
    const b = $("#intRefresh");
    b.disabled = true;
    b.textContent = "Working...";
    try { await api("/api/interests/refresh", {}); toast("Interests updated"); }
    catch (e) { $("#intErr").textContent = e.message; }
    drawInterests();
  };
  $("#intMode").onchange = async (e) => {
    try { await api("/api/interests/mode", { mode: e.target.value }); toast("Saved"); }
    catch (err) { $("#intErr").textContent = err.message; }
  };
  $("#intReset").onclick = async () => {
    if (!(await confirmSheet("Reset your recommendations?", "Your interests are cleared and what you've watched and rated so far stops counting towards Top Picks. Your history and ratings are kept.", "Reset", true))) return;
    await api("/api/interests/reset", {});
    toast("Recommendations reset");
    drawInterests();
  };
}

// ---------------------------------------------------------- history
// Everything this profile has watched, newest first and grouped by day. Removing something takes away its
// progress too, like it was never started
export async function pageHistory() {
  const n = S.ROUTE_N;
  let items = [], next = null;
  const r = await api("/api/history");
  if (n !== S.ROUTE_N) return;
  items = r.items; next = r.next;
  const dayOf = (ts) => {
    const d = new Date(ts * 1000), now = new Date();
    const diff = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
    if (diff === 0) return "Today";
    if (diff === 1) return "Yesterday";
    if (diff < 7) return d.toLocaleDateString([], { weekday: "long" });
    return d.toLocaleDateString([], { day: "numeric", month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
  };
  const entry = (h) => {
    const pct = h.watched ? 1 : h.dur ? Math.min(1, h.pos / h.dur) : 0;
    const pic = h.thumbnail || h.background || h.poster;
    const what = [h.season != null ? epLabel(h.season, h.episode) : h.kind === "series" ? "TV Show" : h.kind === "movie" ? "Movie" : "Video", h.ep_name ? nice(h.ep_name) : ""].filter(Boolean).join(" · ");
    const state = h.watched ? "Watched" : h.dur ? `${clock(Math.max(0, h.dur - h.pos))} left` : "Started";
    return `<div class="hist" data-fid="${esc(h.file_id)}">
        <a class="hist-art" href="${esc(h.href)}" tabindex="-1" aria-hidden="true">${pic ? `<img loading="lazy" decoding="async" src="${img(pic, 0, 480)}" alt="" data-fallback="ph">` : `<div class="ph" style="--h:${hue(h.name)}">${esc(h.name)}</div>`}
          ${pct ? `<div class="bar"><i style="width:${pct * 100}%"></i></div>` : ""}</a>
        <div class="hist-body"><a class="hist-name" href="${esc(h.href)}">${esc(h.name)}</a><div class="secondary">${esc(what)}</div>
          <div class="tertiary">${esc(state)} · ${new Date(h.updated * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</div></div>
        <div class="hist-act">
          <button class="round-btn sm" data-hplay="${esc(h.file_id)}" data-tid="${esc(h.title_id || "")}" data-pos="${h.watched ? 0 : h.pos}" aria-label="Play ${esc(h.name)}" title="${h.watched ? "Play Again" : "Resume"}">${ic("play")}</button>
          <button class="round-btn sm" data-hdel="${esc(h.file_id)}" aria-label="Remove ${esc(h.name)} from History" title="Remove from History">${ic("trash")}</button>
        </div></div>`;
  };
  const draw = () => {
    let last = "", html = "";
    for (const h of items) {
      const d = dayOf(h.updated);
      if (d !== last) { html += `${last ? "</div>" : ""}<h2 class="section-title hist-day">${esc(d)}</h2><div class="hist-list">`; last = d; }
      html += entry(h);
    }
    if (last) html += "</div>";
    return html;
  };
  app.innerHTML = topbar("history") + `<main class="page admin-page history">
      <h1 class="large-title">History</h1>
      <p class="secondary set-hint">Everything ${esc(ME.profile.name)} has watched. Removing something also clears its progress.</p>
      <div id="histBody">${items.length ? draw() : `<div class="empty"><h2>Nothing watched yet</h2><p>Films and episodes show up here once you start them.</p></div>`}</div>
      ${next ? `<div class="actions" style="justify-content:center;margin-top:24px"><button class="btn secondary small" id="histMore">Show Older</button></div>` : ""}
      ${items.length ? `<div class="actions end" style="margin-top:28px"><button class="btn danger small" id="histClear">${ic("trash")} Clear History</button></div>` : ""}
    </main>`;
  wireTopbar();
  const body = $("#histBody");
  body.addEventListener("click", async (e) => {
    const del = e.target.closest("[data-hdel]");
    if (del) {
      await api("/api/history?file_id=" + encodeURIComponent(del.dataset.hdel), undefined, "DELETE").catch((x) => toast(x.message));
      const row = del.closest(".hist"), list = row.parentElement;
      const nextFocus = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      items = items.filter((x) => x.file_id !== del.dataset.hdel);
      if (!list.children.length) { list.previousElementSibling.remove(); list.remove(); }
      if (nextFocus) $("[data-hdel]", nextFocus).focus();
      toast("Removed from History");
      return;
    }
    const pb = e.target.closest("[data-hplay]");
    if (pb) {
      const fid = pb.dataset.hplay, from = Number(pb.dataset.pos) || 0;
      if (fid.startsWith("s") || !pb.dataset.tid) return playFile(fid, { from });
      const t = await api(`/api/title/${pb.dataset.tid}`).catch(() => null);
      playFile(fid, { title: t, from });
    }
  });
  const more = $("#histMore");
  if (more) more.onclick = async () => {
    const r2 = await api("/api/history?before=" + next);
    items = items.concat(r2.items); next = r2.next;
    body.innerHTML = draw();
    if (!next) more.remove();
  };
  const clr = $("#histClear");
  if (clr) clr.onclick = async () => {
    if (!(await confirmSheet("Clear all of your history?", `Everything ${ME.profile.name} has watched is forgotten, including where you got to and what's marked as watched. This can't be undone.`, "Clear History"))) return;
    await api("/api/history", undefined, "DELETE");
    toast("History cleared");
    hooks.route();
  };
}