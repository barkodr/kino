// Sources on the title page: the Sources sheet, ratings, saving, Fix Match.
import { $, $$, TV, bytes, clock, epLabel, esc, img, nice } from "./util.js";
import { ic } from "./icons.js";
import { S, hooks, isAdmin } from "./state.js";
import { confirmSheet, sheet, toast } from "./ui.js";
import { api } from "./api.js";
import { addTrailerButton } from "./trailers.js";
import { LANG_NAME } from "./player/core.js";
import { searchField, wireSearch } from "./searchfield.js";
import { listBtn, wireListBtn } from "./tiles.js";
import { splashOff, splashUp } from "./player/loader.js";
import { playSource } from "./player/play2.js";
import { playFile } from "./player/play.js";


// What to say about a film that is too new to have a real HD copy yet (the server works the window out from the kind of film)
const tooNewText = (t, dayOf) => `This film came out ${t.age} day${t.age === 1 ? "" : "s"} ago. A real HD copy usually isn't around until about ${t.window} days after release (about ${t.left} more day${t.left === 1 ? "" : "s"}, around ${dayOf(t.from)}), so HD sources before then are probably fakes or camera recordings. The best of what there is is tried first.`;

export async function saveEpisode(vid, t) {
  const r = await api(`/api/streams/series/${encodeURIComponent(vid)}`).catch(() => ({ streams: [] }));
  if (!r.streams.length) { toast("There's no public domain copy of this episode"); return; }
  try { await api(`/api/admin/streams/${r.streams[0].id}/save`, {}); toast(`Saving to the Library`); watchSave(r.streams[0].id, true); }
  catch (e) { toast(e.message, 5000); }
}

// Thumbs for a title from an addon, the same three buttons as a library title has. Rated titles show up in Home's Loved by the Family row
const xRateHtml = (t) => (t.rate_key ? `<span class="rate-group" role="group" aria-label="Rate this">${[[-1, "down", "Not for me"], [1, "up", "I like this"], [2, "love", "Love this"]].map(([v, icon, label]) =>
  `<button class="round-btn ${t.my_rating === v ? "on" : ""}" data-xrate="${v}" aria-pressed="${t.my_rating === v}" aria-label="${label}" title="${label}">${ic(icon)}</button>`).join("")}</span>` : "");
const wireXRate = (box, t) => $$("[data-xrate]", box).forEach((b) => (b.onclick = async () => {
  const v = Number(b.dataset.xrate), nv = t.my_rating === v ? 0 : v;
  try { await api("/api/rate", { title_id: t.rate_key, value: nv }); } catch (e) { toast(e.message, 4000); return; }
  t.my_rating = nv;
  $$("[data-xrate]", box).forEach((x) => { const on = Number(x.dataset.xrate) === nv; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); });
  toast(nv === 2 ? "Glad you love it, the family will see it in Loved by the Family" : nv === 1 ? "Thanks, we'll show more like this" : nv === -1 ? "Got it, we'll show less like this" : "Rating removed");
}));

// Public domain copies from addons, the server only hands back ones that are actually on archive.org
export async function drawStreams(kind, id, t, ep, got) {
  const box = $("#pdBox");
  const none = `<div class="not-lib glass" style="margin-top:14px">${ic("info")}<span>${kind === "movie" || kind === "series" ? "Not in Your Library" : "Nothing Kino Can Play"}</span></div>`;
  const dayOf = (d) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  const url = `/api/streams/${kind}/${encodeURIComponent(id)}`;
  let r = got;
  // First whatever answers in a few seconds (TorBox and the quick addons) so Play shows straight away, then the
  // slow addons fill in the rest of the sources behind it
  if (!r) { try { r = await api(url + "?quick=1"); } catch (_) { r = { streams: [] }; } }
  if (!$("#pdBox") || $("#pdBox") !== box) return;
  if (r.partial) {
    if (!r.streams.length) { try { r = await api(url); } catch (_) {} if (!$("#pdBox") || $("#pdBox") !== box) return; }
    // The full list comes in behind the first one: the buttons stay as they are and only the count and what they use are updated (a full redraw
    // made the whole row flash and, on a TV, moved the selection)
    else box._full = api(url).then((r2) => {
      // The full list always replaces the quick one while a priority addon was still working when that was made (its sources come first in it)
      if ($("#pdBox") !== box || (r2.streams.length <= (box._r || r).streams.length && !box._pend)) return r2;
      box._pend = false;
      if (box._upd) box._upd(r2); else if (!S.sheetClose) drawStreams(kind, id, t, ep, r2);
      return r2;
    }).catch(() => null);
    box._pend = !!(r.prio_pending && r.prio_pending.length);
  }
  const lb = listBtn(t.in_list);
  // Not out yet: whatever is on offer for it is fake, so nothing is shown to play
  if (r.upcoming) {
    box.innerHTML = `<div class="actions">${lb}${xRateHtml(t)}</div><div class="not-lib glass" style="margin-top:14px">${ic("info")}<span>Not out yet, comes out on ${esc(dayOf(r.upcoming))}</span></div>`;
    wireListBtn({ kind, id: t.list_key }, t.list_key); addTrailerButton(kind, id, box); wireXRate(box, t);
    return;
  }
  if (!r.streams.length) {
    // Admins get told why nothing can play, so a missing addon or a slow archive.org is easy to spot
    let why = "";
    if (isAdmin() && r.report) {
      if (!r.report.length) why = r.stream_addons && r.stream_addons.length ? `None of your stream addons (${r.stream_addons.join(", ")}) handle this title.` : "No addon with streams is installed. Install the Archive.org addon to play public domain films.";
      else why = r.report.map((x) => x.error ? `${x.addon} ${x.error}.` : !x.found ? `${x.addon} found nothing for this title.`
        : `${x.addon} found ${x.found}, but none could be used${x.other.length ? ` (${x.other.join(", ")})` : ""}.`).join(" ");
    }
    box.innerHTML = `<div class="actions">${lb}${xRateHtml(t)}</div>` + none + (why ? `<div class="note pd-note">${ic("info")} ${esc(why)}</div>` : "");
    wireListBtn({ kind, id: t.list_key }, t.list_key); addTrailerButton(kind, id, box); wireXRate(box, t);
    if (TV && (document.activeElement === document.body || document.activeElement === S.AUTO_FOCUS)) { const lbb = $("#listBtn"); if (lbb) lbb.focus({ preventScroll: true }); }
    return;
  }
  box._r = r;
  const first = r.streams[0];
  const res = first.progress && !first.progress.watched && first.progress.pos > 30 ? first.progress : null;
  const grabFocus = TV && (document.activeElement === document.body || document.activeElement === S.AUTO_FOCUS || !document.activeElement);
  box.innerHTML = `<div class="actions">
        <button class="btn primary" id="pdPlay">${ic("play")} ${res ? "Resume" : "Play"}${ep ? " " + esc(epLabel(ep.season, ep.episode)) : ""}</button>
        ${r.streams.length > 1 ? `<button class="btn secondary" id="pdMore">${r.streams.length} Sources</button>` : ""}
        ${lb}
        ${xRateHtml(t)}
        ${isAdmin() && (kind === "movie" || kind === "series") ? `<button class="round-btn" id="pdSave" aria-label="Save to Library" title="Save to Library">${ic("download")}</button>` : ""}
      </div>
      ${r.too_new ? `<div class="note pd-note">${ic("info")} ${esc(tooNewText(r.too_new, dayOf))}</div>` : r.fresh ? `<div class="note pd-note">${ic("info")} This only just came out. Some sources can be camera recordings or fakes until it is properly released, the better ones are tried first.</div>` : ""}
      ${res ? `<div class="progress thin" style="max-width:280px;margin-top:16px"><i style="width:${(res.pos / res.dur) * 100}%"></i></div><div class="note">${clock(res.dur - res.pos)} left</div>` : ""}`;
  const play = (s) => playSource(s.id, { from: s.progress && !s.progress.watched ? s.progress.pos : 0, art: { background: t.background, logo: t.logo }, name: t.name });
  $("#pdPlay").onclick = async () => {
    // The addon put first in Settings hadn't answered when this list was made, so Play waits for the full list (a few seconds at most) instead of
    // starting a source from another addon
    if (box._pend && box._full) {
      // The loading screen covers the wait, no toast
      const tok = splashUp(t && { background: t.background, logo: t.logo }, t && t.name, "Finding your best source", 1);
      await Promise.race([box._full, new Promise((ok) => setTimeout(ok, 20000))]);
      if (tok !== S.PLAY_N) return;
      if ($("#pdBox") !== box) { splashOff(); return; }
    }
    play(box._r.streams[0]);
  };
  // When the rest of the sources arrive: the list the buttons use is swapped, and the Sources button's count changes (or the button is added)
  box._upd = (r2) => {
    box._r = r2;
    const m = $("#pdMore");
    if (m) m.textContent = `${r2.streams.length} Sources`; else if (r2.streams.length > 1) drawStreams(kind, id, t, ep, r2);
  };
  if (grabFocus) $("#pdPlay").focus({ preventScroll: true });
  wireListBtn({ kind, id: t.list_key }, t.list_key); addTrailerButton(kind, id, box); wireXRate(box, t);
  const more = $("#pdMore");
  if (more) more.onclick = () => {
    const sh = sheet(`<div class="src-head"><div><h2>Sources</h2><p class="secondary">${esc(t.name)}${ep ? ` · ${esc(epLabel(ep.season, ep.episode))}` : ""}${box._r.hidden_lang ? ` · ${box._r.hidden_lang} without English hidden (Settings, English Sources Only)` : ""}</p></div>
          <button class="round-btn sm" data-close aria-label="Close">${ic("close")}</button></div>
        <div class="src-list">${box._r.streams.map((s, i) => {
        const sect = s.alt && !(box._r.streams[i - 1] || {}).alt ? `<div class="src-sect">German and French sources<span>Only played when you pick one</span></div>` : "";
        const p = s.progress && !s.progress.watched && s.progress.dur ? s.progress.pos / s.progress.dur : 0;
        const meta = [s.lang && s.lang !== "en" ? LANG_NAME[s.lang] : "", s.format, s.sound ? `Sound ${s.sound}` : "", s.bytes ? bytes(s.bytes) : "", s.seeders != null && !(s.tb && s.tb.cached) ? `${s.seeders} seeder${s.seeders === 1 ? "" : "s"}` : "", s.peers != null && !(s.tb && s.tb.cached) ? `${s.peers} peer${s.peers === 1 ? "" : "s"}` : "", s.addon, s.tier].filter(Boolean);
        return `${sect}<button class="src ${i === 0 ? "best" : ""} ${s.health === "dead" ? "dead" : ""} ${s.alt ? "alt" : ""}" data-src="${i}">
            <span class="src-q ${s.height >= 720 ? "hd" : ""}">${esc(s.quality)}</span>
            <span class="src-body"><b>${esc(nice(s.label))}</b>
              <span class="src-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join("")}</span>
              ${s.health === "dead" ? `<span class="src-warn">${ic("info")} Not answering right now${s.why ? `, it ${esc(s.why)}` : ""}</span>` : ""}
              ${s.slow ? `<span class="src-warn">${ic("info")} Slow to start: ${esc(s.slow)}</span>` : ""}
              ${s.suspect && s.suspect.length ? `<span class="src-warn">${ic("info")} Probably not the real thing: ${esc(s.suspect.join(", "))}</span>` : ""}
              ${!s.plays ? `<span class="src-warn">${ic("info")} Might not play in this browser, saving it to the Library always works</span>` : ""}
              ${p > 0.02 ? `<span class="src-prog"><i style="width:${p * 100}%"></i></span>` : ""}</span>
            ${i === 0 ? `<span class="src-tag">Best</span>` : ""}
            <span class="src-play">${ic("play")}</span></button>`;
      }).join("")}</div>`, { wide: true });
    $$("[data-src]", sh.el).forEach((b) => (b.onclick = () => { sh.close(); play(box._r.streams[Number(b.dataset.src)]); }));
  };
  const save = $("#pdSave");
  if (save) save.onclick = async () => {
    if (!(await confirmSheet(`Save ${t.name}${ep ? " " + epLabel(ep.season, ep.episode) : ""} to the Library?`, "Kino downloads this copy to the Storage Box, so it plays like everything else. Big films can take a while.", "Save to Library", false))) return;
    try { const f1 = box._r.streams[0]; await api(`/api/admin/streams/${f1.id}/save`, {}); toast("Saving to the Library, you can keep browsing"); watchSave(f1.id, !!ep); }
    catch (e) { toast(e.message, 5000); }
  };
}

// Sources for something that is in the Library already. The Storage Box copy is listed first and the sources from addons (and your
// TorBox) come after it, so a title in the Library doesnt hide the other ways to watch it. file is the episode (nothing for a film)
export async function openSources(t, file) {
  const ep = t.kind === "series" && file ? file : null;
  const vid = t.kind === "series" ? (ep ? `${t.imdb}:${ep.season}:${ep.episode}` : null) : t.imdb;
  if (!vid) return;
  const own = t.files.filter((f) => !ep || (f.season === ep.season && f.episode === ep.episode));
  const head = `<div class="src-head"><div><h2>Sources</h2><p class="secondary">${esc(t.name)}${ep ? ` · ${esc(epLabel(ep.season, ep.episode))}` : ""}</p></div>
      <button class="round-btn sm" data-close aria-label="Close">${ic("close")}</button></div>`;
  const sh = sheet(head + (isAdmin() ? `<div class="src-test"><button class="btn secondary small" id="srcTest">Test these sources</button><span class="secondary" id="srcTestNote"></span></div>` : "") + `<div class="src-list" id="srcList"></div>`, { wide: true });
  const list = $("#srcList", sh.el);
  let streams = null, err = "", tooNew = null;
  const dayOf2 = (d) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  // Admin only: opens each addon source the way the player does and says what it found (container, codecs, or why it isn't a video)
  const TESTED = {};
  const testLine = (x) => { const r = TESTED[x.id]; if (!r) return ""; return `<span class="src-warn ${r.ok ? "src-ok" : ""}">${ic("info")} ${esc(r.verdict)}${r.ok ? `: ${esc([r.container, r.video, (r.audio || []).join(" + ")].filter(Boolean).join(" · "))}` : ""}${r.secs ? ` (${r.secs}s)` : ""}</span>`; };
  const tb = $("#srcTest", sh.el);
  if (tb) tb.onclick = async () => {
    if (!streams || !streams.length) return;
    tb.disabled = true;
    const todo = streams.slice(0, 12);
    for (let i = 0; i < todo.length; i++) {
      $("#srcTestNote", sh.el).textContent = ` Testing ${i + 1} of ${todo.length}`;
      try { TESTED[todo[i].id] = await api(`/api/admin/source-test/${todo[i].id}`, {}); } catch (e) { TESTED[todo[i].id] = { ok: false, verdict: e.message }; }
      draw(false);
    }
    $("#srcTestNote", sh.el).textContent = " Done";
    tb.disabled = false;
  };
  const draw = (loading) => {
    list.innerHTML = `<h3 class="sr-sub">On the Storage Box</h3>` + (own.map((f, i) => {
      const p = f.progress && !f.watched && f.progress.dur ? f.progress.pos / f.progress.dur : 0;
      return `<button class="src ${i === 0 ? "best" : ""}" data-own="${f.id}">
          <span class="src-q ${/2160|1080|720|4k/i.test(f.name) ? "hd" : ""}">${esc((f.name.match(/\b(2160p|1440p|1080p|720p|576p|480p)\b/i) || (/\b4k\b/i.test(f.name) ? ["4K"] : ["Library"]))[0])}</span>
          <span class="src-body"><b>${esc(nice(f.name))}</b><span class="src-meta"><span>${bytes(f.size)}</span><span>Storage Box</span></span>
            ${p > 0.02 ? `<span class="src-prog"><i style="width:${p * 100}%"></i></span>` : ""}</span>
          <span class="src-play">${ic("play")}</span></button>`;
    }).join("") || `<p class="secondary sr-empty">Not on the Storage Box.</p>`)
      + `<h3 class="sr-sub">From Addons</h3>` + (tooNew ? `<div class="note pd-note">${ic("info")} ${esc(tooNewText(tooNew, dayOf2))}</div>` : "") + (streams ? (streams.length ? streams.map((x, i) => {
      const p = x.progress && !x.progress.watched && x.progress.dur ? x.progress.pos / x.progress.dur : 0;
      const meta = [x.format, x.bytes ? bytes(x.bytes) : "", x.seeders != null && !(x.tb && x.tb.cached) ? `${x.seeders} seeder${x.seeders === 1 ? "" : "s"}` : "", x.peers != null && !(x.tb && x.tb.cached) ? `${x.peers} peer${x.peers === 1 ? "" : "s"}` : "", x.addon, x.tier].filter(Boolean);
      return `<button class="src ${x.health === "dead" ? "dead" : ""}" data-str="${i}">
          <span class="src-q ${x.height >= 720 ? "hd" : ""}">${esc(x.quality)}</span>
          <span class="src-body"><b>${esc(nice(x.label))}</b><span class="src-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join("")}</span>
            ${x.health === "dead" ? `<span class="src-warn">${ic("info")} Not answering right now${x.why ? `, it ${esc(x.why)}` : ""}</span>` : ""}
            ${x.slow ? `<span class="src-warn">${ic("info")} Slow to start: ${esc(x.slow)}</span>` : ""}
            ${x.suspect && x.suspect.length ? `<span class="src-warn">${ic("info")} Probably not the real thing: ${esc(x.suspect.join(", "))}</span>` : ""}
            ${testLine(x)}
            ${!x.plays ? `<span class="src-warn">${ic("info")} Might not play in this browser, saving it to the Library always works</span>` : ""}
            ${p > 0.02 ? `<span class="src-prog"><i style="width:${p * 100}%"></i></span>` : ""}</span>
          <span class="src-play">${ic("play")}</span></button>`;
    }).join("") : `<p class="secondary sr-empty">${esc(err || "No addon has a source for this.")}</p>`) : `<p class="secondary sr-empty">${loading ? "Looking for sources" : ""}</p>`);
    $$("[data-own]", list).forEach((b) => (b.onclick = () => { const f = own.find((x) => x.id === b.dataset.own); sh.close(); playFile(f.id, { title: t, from: f.progress && !f.watched ? f.progress.pos : 0 }); }));
    $$("[data-str]", list).forEach((b) => (b.onclick = () => {
      const x = streams[Number(b.dataset.str)];
      sh.close();
      playSource(x.id, { from: x.progress && !x.progress.watched ? x.progress.pos : 0 });
    }));
    if (TV) { const f = $("[data-own], [data-str]", list); if (f && !list.contains(document.activeElement)) f.focus({ preventScroll: true }); }
  };
  draw(true);
  const url = `/api/streams/${t.kind}/${encodeURIComponent(vid)}`;
  try {
    let r = await api(url + "?quick=1");
    streams = r.streams; tooNew = r.too_new || null; if (r.upcoming) err = `Not out yet, comes out on ${new Date(r.upcoming + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}`;
    draw(!!r.partial);
    if (r.partial) { r = await api(url); if (!sh.el.isConnected) return; streams = r.streams; tooNew = r.too_new || null; draw(false); }
  } catch (e) { err = e.message; streams = []; draw(false); }
}

function watchSave(sid, stay) {
  const t = setInterval(async () => {
    let s;
    try { s = await api(`/api/admin/streams/${sid}/save`); } catch (_) { clearInterval(t); return; }
    if (s.state === "done") { clearInterval(t); toast("Saved to the Library"); if (s.title_id && !stay && location.hash.startsWith("#/discover/")) location.hash = `#/title/${s.title_id}`; }
    else if (s.state === "failed") { clearInterval(t); toast(`Saving failed: ${s.error || "unknown error"}`, 6000); }
  }, 4000);
}

// Fix match: search cinemeta and pick the right title, it sticks even after rescans
export function fixMatch(t) {
  const s = sheet(`<h2>Fix Match</h2><p class="secondary">The file is named <b>${esc(t.guess_name)}</b>. Search for the right film or show. Installed addons with search are included too.</p>
      <div class="toolbar" style="margin:14px 0">
        ${searchField({ form: "fmForm", input: "fmq", cls: "grow", label: "Title to search for", placeholder: "Title", value: t.guess_name, go: "fmGo" })}
        <select class="plain" id="fmk" aria-label="Movie or TV Show"><option value="movie" ${t.kind === "movie" ? "selected" : ""}>Movie</option><option value="series" ${t.kind === "series" ? "selected" : ""}>TV Show</option></select>
      </div>
      ${t.files.length ? `<label class="fm-ep"><input type="checkbox" class="switch" id="fmEp"> <span><b>This is one episode of a show</b><span class="secondary">For a clip or a file whose name has no season and episode. Pick the show below and say which episode it is.</span></span></label>
        <div class="fm-epbox" id="fmEpBox" hidden>${t.files.length > 1 ? `<select class="plain" id="fmFile" aria-label="Which file">${t.files.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select>` : ""}
          <label>Season <input class="plain" id="fmS" type="number" min="0" max="200" inputmode="numeric"></label><label>Episode <input class="plain" id="fmE" type="number" min="0" max="5000" inputmode="numeric"></label>
          <button class="btn secondary small" id="fmUndo" hidden>Undo</button></div>` : ""}
      <div class="fm-results" id="fmr"></div>
      <div class="actions end"><button class="btn secondary small" data-close>Close</button></div>`, { wide: true });
  const epOn = () => !!($("#fmEp", s.el) && $("#fmEp", s.el).checked);
  const curFile = () => t.files.find((f) => f.id === (($("#fmFile", s.el) || {}).value || (t.files[0] || {}).id)) || t.files[0];
  const fillEp = () => { const f = curFile(); if (!f) return; $("#fmS", s.el).value = f.season != null ? f.season : 1; $("#fmE", s.el).value = f.episode != null ? f.episode : 1; $("#fmUndo", s.el).hidden = !f.hand; };
  if ($("#fmEp", s.el)) {
    $("#fmEp", s.el).onchange = () => { $("#fmEpBox", s.el).hidden = !epOn(); if (epOn()) { $("#fmk", s.el).value = "series"; fillEp(); go(); } };
    if ($("#fmFile", s.el)) $("#fmFile", s.el).onchange = fillEp;
    $("#fmUndo", s.el).onclick = async () => { try { const r = await api(`/api/admin/match/episode/${curFile().id}`, undefined, "DELETE"); s.close(); toast("Back to how it was named"); location.hash = r.title_id ? "#/title/" + r.title_id : "#/movies"; hooks.route(); } catch (e) { toast(e.message, 5000); } };
  }
  const go = async () => {
    const box = $("#fmr", s.el);
    box.innerHTML = `<div class="secondary">Searching…</div>`;
    try {
      const r = await api(`/api/admin/match/search?kind=${$("#fmk", s.el).value}&q=${encodeURIComponent($("#fmq", s.el).value)}`);
      box.innerHTML = r.results.length ? r.results.map((m) => `<button class="fm-item" data-id="${m.id}" data-kind="${m.kind}">
          <span class="fm-post">${m.poster ? `<img src="${img(m.poster, 0, 342)}" alt="" data-fallback="hide">` : ""}</span>
          <span class="grow"><b>${esc(m.name)}</b><span class="secondary">${esc([m.releaseInfo, m.source].filter(Boolean).join(" · "))}</span></span>${m.id === t.imdb ? `<span class="badge">Current</span>` : ""}</button>`).join("")
        : `<div class="secondary">No results, try a different spelling or switch Movie and TV Show.</div>`;
      $$(".fm-item", box).forEach((b) => (b.onclick = async () => {
        b.disabled = true;
        try {
          if (epOn()) {
            const r = await api("/api/admin/match/episode", { file_id: curFile().id, imdb_id: b.dataset.id, season: Number($("#fmS", s.el).value), episode: Number($("#fmE", s.el).value) });
            s.close(); toast("Filed under the show as that episode"); location.hash = r.title_id ? "#/title/" + r.title_id : "#/shows"; hooks.route();
          } else { await api("/api/admin/match", { title_id: t.id, imdb_id: b.dataset.id, kind: b.dataset.kind }); s.close(); toast("Match updated"); hooks.route(); }
        }
        catch (e) { toast(e.message, 5000); b.disabled = false; }
      }));
    } catch (e) { box.innerHTML = `<div class="err-note">${esc(e.message)}</div>`; }
  };
  wireSearch($("#fmForm", s.el), go);
  go();
}