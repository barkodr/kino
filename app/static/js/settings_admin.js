// Admin settings: media manager, devices, live admin, addons.
import { $, $$, TV, ago, bytes, epLabel, esc, img } from "./util.js";
import { ic } from "./icons.js";
import { ME, S } from "./state.js";
import { confirmSheet, sheet, toast } from "./ui.js";
import { api } from "./api.js";
import { searchField, wireSearch } from "./searchfield.js";


// Which folds are open is remembered on this device (the lists inside the cards start open, the sections that are only for set up start closed)
export const foldOpen = (id, def = false) => { try { const v = localStorage.getItem("kino-fold-" + id); return v === null ? def : v === "1"; } catch (_) { return def; } };
// A list inside a card that can be hidden, with the buttons to add things staying where they are underneath
export const listFold = (id, label, body) => `<details class="list-fold" id="${id}" ${foldOpen(id, true) ? "open" : ""}><summary><span>${label}</span><span class="fold-chev" aria-hidden="true">${ic("chevron")}</span></summary>${body}</details>`;

// Downloaded media: everything on the Storage Box, where it came from, and delete. Deleted things are remembered so the sync
// doesnt fetch them again, they only come back if somebody watches that TorBox copy again (or the admin allows it)
export async function drawMediaCard() {
  const box = $("#mediaCard");
  if (!box) return;
  let r;
  try { r = await api("/api/admin/media?skip=0&sort=size"); } catch (e) { box.innerHTML = `<div class="err-note">${esc(e.message)}</div>`; return; }
  if (!$("#mediaCard")) return;
  box.innerHTML = `<h2 class="set-title">Downloaded Media</h2>
      <p class="secondary set-hint">${r.all} file${r.all === 1 ? "" : "s"} on the Storage Box, ${bytes(r.bytes)}. See where each one came from and delete the ones you don't want. Deleted ones are remembered, so the sync doesn't download them again.</p>
      <div class="actions"><button class="btn secondary small" id="mediaOpen">${ic("film")} Manage Downloaded Media</button>${r.deleted ? `<span class="secondary">${r.deleted} deleted and remembered</span>` : ""}</div>`;
  $("#mediaOpen").onclick = () => openMediaManager(drawMediaCard);
}

function openMediaManager(done) {
  const s = sheet(`<h2>Downloaded Media</h2><p class="secondary" id="mmSum">Loading</p>
      <div class="mm-bar"><button class="chip on" data-mmtab="files">On the Storage Box</button><button class="chip" data-mmtab="gone">Deleted</button></div>
      <div id="mmBody"></div>`, { wide: true, onClose: () => done && done() });
  const body = $("#mmBody", s.el), sum = $("#mmSum", s.el);
  const st = { tab: "files", q: "", sort: "size", sel: new Set(), rows: [], next: null, total: 0, confirm: false, busy: false };
  const src = (f) => f.source ? `Source: ${f.source}` : "Source: Storage Box";
  const what = (f) => f.kind === "series" && f.season != null ? `${epLabel(f.season, f.episode)} · ` : "";
  const row = (f) => `<div class="sr-row mm-row"><input type="checkbox" class="switch" data-mmsel="${f.id}" ${st.sel.has(f.id) ? "checked" : ""} aria-label="Select ${esc(f.title)}">
      <span class="grow"><b>${esc(f.title)}${f.year ? ` (${esc(f.year)})` : ""}</b><span class="secondary">${esc(what(f))}${esc(f.name)}</span>
        <span class="secondary">${esc(src(f))}${f.quality ? ` · ${esc(f.quality)}` : ""} · added ${ago(f.added)}</span></span>
      <span class="secondary sr-size">${bytes(f.size)}</span>
      <button class="round-btn sm" data-mmdel="${f.id}" aria-label="Delete ${esc(f.title)}" title="Delete">${ic("trash")}</button></div>`;
  const selSize = () => st.rows.filter((f) => st.sel.has(f.id)).reduce((a, f) => a + f.size, 0);
  function drawFiles() {
    body.innerHTML = `<div class="ip-form">${searchField({ form: "mmForm", input: "mmQ", cls: "grow", label: "Search downloaded media", placeholder: "Search", value: st.q })}
        <select class="plain" id="mmSort" aria-label="Sort by"><option value="size" ${st.sort === "size" ? "selected" : ""}>Biggest First</option><option value="new" ${st.sort === "new" ? "selected" : ""}>Newest First</option><option value="name" ${st.sort === "name" ? "selected" : ""}>Name</option></select></div>
        <div class="mm-list">${st.rows.map(row).join("") || `<p class="secondary sr-empty">${st.q ? "Nothing matches that." : "Nothing on the Storage Box."}</p>`}</div>
        ${st.next != null ? `<div class="actions"><button class="btn secondary small" id="mmMore">Show More</button></div>` : ""}
        <div class="mm-foot">${st.confirm
        ? `<p class="mm-ask">Delete ${st.sel.size} file${st.sel.size === 1 ? "" : "s"} (${bytes(selSize())}) for everyone? The sync won't download ${st.sel.size === 1 ? "it" : "them"} again unless somebody plays ${st.sel.size === 1 ? "it" : "them"} again.</p>
             <div class="actions end"><button class="btn secondary small" id="mmNo">Cancel</button><button class="btn danger-solid small" id="mmYes" ${st.busy ? "disabled" : ""}>${st.busy ? "Deleting" : "Delete"}</button></div>`
        : `<div class="actions end">${st.sel.size ? `<button class="btn danger-solid small" id="mmDelSel">${ic("trash")} Delete ${st.sel.size} Selected (${bytes(selSize())})</button>` : ""}<button class="btn secondary small" data-close>Close</button></div>`}</div>`;
    $("#mmQ", body).oninput = (e) => { clearTimeout(st.qt); st.qt = setTimeout(() => { st.q = e.target.value; load(true, true); }, 300); };
    wireSearch($("#mmForm", body), () => { clearTimeout(st.qt); st.q = $("#mmQ", body).value; load(true, true); });
    $("#mmSort", body).onchange = (e) => { st.sort = e.target.value; load(true); };
    $$("[data-mmsel]", body).forEach((c) => (c.onchange = () => { c.checked ? st.sel.add(c.dataset.mmsel) : st.sel.delete(c.dataset.mmsel); st.confirm = false; drawFiles(); }));
    $$("[data-mmdel]", body).forEach((b) => (b.onclick = () => { st.sel = new Set([b.dataset.mmdel]); st.confirm = true; drawFiles(); const y = $("#mmYes", body); if (y) y.scrollIntoView({ block: "nearest" }); }));
    const more = $("#mmMore", body); if (more) more.onclick = () => load(false);
    const ds = $("#mmDelSel", body); if (ds) ds.onclick = () => { st.confirm = true; drawFiles(); };
    const no = $("#mmNo", body); if (no) no.onclick = () => { st.confirm = false; st.sel = new Set(); drawFiles(); };
    const yes = $("#mmYes", body); if (yes) { yes.onclick = remove; if (TV) yes.focus(); }
    $$("[data-close]", body).forEach((b) => (b.onclick = s.close));
    if (st.keep) { const q = $("#mmQ", body); q.focus(); q.setSelectionRange(q.value.length, q.value.length); st.keep = false; }
  }
  async function load(fresh, keepFocus) {
    if (fresh) { st.rows = []; st.next = null; }
    try {
      const r = await api(`/api/admin/media?q=${encodeURIComponent(st.q)}&sort=${st.sort}&skip=${fresh ? 0 : st.next || 0}`);
      st.rows = st.rows.concat(r.files); st.next = r.next; st.total = r.total;
      sum.textContent = `${r.total} of ${r.all} file${r.all === 1 ? "" : "s"}, ${bytes(r.bytes)}${r.deleted ? `, ${r.deleted} deleted and remembered` : ""}`;
    } catch (e) { body.innerHTML = `<div class="err-note">${esc(e.message)}</div>`; return; }
    st.keep = !!keepFocus;
    drawFiles();
  }
  async function remove() {
    st.busy = true; drawFiles();
    try {
      const r = await api("/api/admin/media/delete", { ids: [...st.sel] });
      toast(r.failed.length ? `Deleted ${r.deleted}, ${r.failed.length} couldn't be deleted: ${r.failed[0].error}` : `Deleted ${r.deleted}, ${bytes(r.freed)} freed`, r.failed.length ? 6000 : 3000);
    } catch (e) { toast(e.message, 5000); }
    st.busy = false; st.confirm = false; st.sel = new Set();
    load(true);
  }
  async function gone() {
    let r;
    try { r = await api("/api/admin/media/deleted"); } catch (e) { body.innerHTML = `<div class="err-note">${esc(e.message)}</div>`; return; }
    sum.textContent = `${r.deleted.length} deleted and remembered`;
    body.innerHTML = `<p class="secondary set-hint">The sync skips these and won't download them again. If somebody plays one again from a source, it is let back in by itself. Allow Again lets it download on the next sync.</p>
        <div class="mm-list">${r.deleted.map((d) => `<div class="sr-row mm-row"><span class="grow"><b>${esc(d.title)}${d.year ? ` (${esc(d.year)})` : ""}</b><span class="secondary">${d.season != null ? esc(epLabel(d.season, d.episode)) + " · " : ""}${esc(d.name)}</span>
            <span class="secondary">Deleted ${ago(d.at)}${d.by ? ` by ${esc(d.by)}` : ""}</span></span><span class="secondary sr-size">${bytes(d.size)}</span>
          <button class="btn secondary small" data-mmok="${d.id}">Allow Again</button></div>`).join("") || `<p class="secondary sr-empty">Nothing deleted yet.</p>`}</div>
        <div class="actions end"><button class="btn secondary small" data-close>Close</button></div>`;
    $$("[data-mmok]", body).forEach((b) => (b.onclick = async () => { try { await api(`/api/admin/media/deleted/${b.dataset.mmok}/allow`, {}); toast("It can download again on the next sync"); gone(); } catch (e) { toast(e.message, 5000); } }));
    $$("[data-close]", body).forEach((b) => (b.onclick = s.close));
  }
  $$("[data-mmtab]", s.el).forEach((b) => (b.onclick = () => {
    st.tab = b.dataset.mmtab;
    $$("[data-mmtab]", s.el).forEach((x) => x.classList.toggle("on", x === b));
    st.tab === "files" ? load(true) : gone();
  }));
  load(true);
}

// Allowed devices: works from any network once approved. Each browser or installed app has its own id
export async function drawDevices() {
  const box = $("#devicesBody");
  if (!box) return;
  let r;
  try { r = await api("/api/admin/devices"); } catch (e) { box.innerHTML = `<div class="err-note">${esc(e.message)}</div>`; return; }
  const kind = (ua) => /KinoTV/.test(ua) ? "TV app" : /KinoAndroid/.test(ua) ? "Android app" : /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /CrKey|TV|Tizen|Web0S/.test(ua) ? "TV" : "Browser";
  const pending = r.devices.filter((d) => d.status === "pending"), allowed = r.devices.filter((d) => d.status === "allowed"), denied = r.devices.filter((d) => d.status === "denied");
  const rm = (d) => `<button class="round-btn sm" data-dev-rm="${d.id}" aria-label="Remove ${esc(d.name)}" title="Remove">${ic("trash")}</button>`;
  const row = (d) => `<div class="li dev"><span class="dev-code mono">${esc(d.code)}</span>
      <span class="grow"><b>${esc(d.name || "Unnamed device")}</b>${d.this ? ` <span class="badge">This Device</span>` : ""}<span class="secondary">${esc(kind(d.ua || ""))} · ${d.status === "allowed" ? `last used ${ago(d.last_seen)}` : `asked ${ago(d.created)}`}${d.ip ? ` · ${esc(d.ip)}` : ""}</span></span>
      ${d.status === "pending" ? `<button class="btn primary small" data-dev-ok="${d.id}">Allow</button><button class="btn secondary small" data-dev-no="${d.id}">Deny</button>`
      : d.status === "denied" ? `<button class="btn secondary small" data-dev-ok="${d.id}">Allow</button>${rm(d)}` : rm(d)}</div>`;
  const badge = $("#devBadge");
  if (badge) { badge.textContent = pending.length ? `${pending.length} waiting` : ""; badge.hidden = !pending.length; }
  box.innerHTML = `
      <p class="secondary set-hint">A device on this list can open Kino from any network, like a phone on mobile data or a laptop on holiday. Open Kino on the device, press Ask for Access, then allow it here or type the code it shows.</p>
      ${pending.length ? `<h3 class="sr-sub">Waiting for You</h3><div class="list">${pending.map(row).join("")}</div>` : ""}
      ${allowed.length ? listFold("devList", `Allowed Devices (${allowed.length})`, `<div class="list">${allowed.map(row).join("")}</div>`) : `<p class="secondary sr-empty">No devices yet, networks are the only way in right now.</p>`}
      ${denied.length ? listFold("devDenied", `Turned Down (${denied.length})`, `<div class="list">${denied.map(row).join("")}</div>`) : ""}
      <form class="ip-form" id="devForm">
        <input id="devCode" placeholder="Code, like K7F-29Q" maxlength="8" required spellcheck="false" autocapitalize="characters" class="mono">
        <input id="devName" placeholder="Name, like Mum's iPad" maxlength="40">
        <button class="btn primary small" type="submit">${ic("plus")} Allow</button>
      </form>
      <div class="note">This device's code is <b class="mono">${esc(r.this_code || "unknown")}</b>${r.this_allowed ? ", it's already allowed." : `. <button class="linkish" id="devThis">Allow This Device</button>`}</div>
      <div class="form-err" id="devErr" role="alert"></div>`;
  $("#devForm").onsubmit = async (e) => {
    e.preventDefault();
    try { await api("/api/admin/devices", { code: $("#devCode").value, name: $("#devName").value }); toast("Device allowed"); drawDevices(); }
    catch (er) { $("#devErr").textContent = er.message; }
  };
  const dt = $("#devThis"); if (dt) dt.onclick = async () => { await api("/api/admin/devices", { this: true, name: "" }); toast("This device is allowed"); drawDevices(); };
  $$("[data-dev-ok]", box).forEach((b) => (b.onclick = async () => { await api(`/api/admin/devices/${b.dataset.devOk}`, { status: "allowed" }, "PUT"); toast("Device allowed"); drawDevices(); }));
  $$("[data-dev-no]", box).forEach((b) => (b.onclick = async () => { await api(`/api/admin/devices/${b.dataset.devNo}`, { status: "denied" }, "PUT"); drawDevices(); }));
  $$("[data-dev-rm]", box).forEach((b) => (b.onclick = async () => {
    if (!(await confirmSheet("Remove this device?", "It won't be able to open Kino anymore unless it's on an allowed network.", "Remove"))) return;
    try { await api(`/api/admin/devices/${b.dataset.devRm}`, undefined, "DELETE"); toast("Device removed"); drawDevices(); } catch (er) { toast(er.message, 5000); }
  }));
}

// Stremio addons, installed by pasting the manifest link like in stremio itself
// IPTV playlists for Live TV. Kino checks the channels in the background and hides ones that dont work, english
// channels (UK, then US) go first. A guide (XMLTV) is optional, lots of playlists name there own
export async function drawLiveAdmin() {
  const box = $("#liveBody");
  if (!box) return;
  let r;
  try { r = await api("/api/admin/live"); } catch (e) { box.innerHTML = `<div class="err-note">${esc(e.message)}</div>`; return; }
  box.innerHTML = `<p class="secondary set-hint">Add IPTV playlists (an M3U link) to fill Live TV. Your own TV server (Tvheadend, Jellyfin, ErsatzTV, an HDHomeRun) can make one too. Add a guide (XMLTV) link for the TV Guide, if the playlist doesn't name its own. Channels that don't work get hidden automatically.</p>
      <div class="list">${r.lists.map((l) => `<div class="addon ${l.enabled ? "" : "off"}">
        <div class="addon-top"><span class="addon-logo">${ic("live")}</span>
          <span class="grow"><b>${esc(l.name)}</b> <span class="secondary">${l.count} channels${l.good || l.bad ? `, ${l.good} working, ${l.bad} not` : ""}, ${l.guided ? `${l.guided} with a guide` : "no guide yet"}</span>
            <span class="addon-desc secondary">${esc(l.url.startsWith("pluto://") ? "Free channels from Pluto TV, with its own guide" : l.url)}${l.epg ? `<br>Guide: ${esc(l.epg)}` : ""}</span></span>
          <input type="checkbox" class="switch" data-lon="${l.id}" ${l.enabled ? "checked" : ""} aria-label="Turn ${esc(l.name)} on or off"></div>
        ${l.error ? `<div class="note warn-text">${esc(l.error)}</div>` : ""}
        ${r.relay && !l.url.startsWith("pluto://") ? `<label class="set-row" style="padding:6px 0"><span><b>Play through the UK server</b><span class="secondary">For channels that only play from the UK</span></span><input type="checkbox" class="switch" data-lrel="${l.id}" ${l.relay ? "checked" : ""}></label>` : ""}
        <div class="addon-foot"><span class="secondary">${l.refreshed ? "Updated " + ago(l.refreshed) : "Loading…"}</span>
          <div class="actions end"><button class="btn secondary small" data-lref="${l.id}">${ic("refresh")} Refresh</button><button class="btn danger small" data-lrm="${l.id}">${ic("trash")} Remove</button></div></div>
      </div>`).join("") || `<div class="secondary" style="padding:8px 0">No playlists yet.</div>`}</div>
      ${r.relay ? `<div class="set-row" style="padding:6px 0"><span><b>UK Server</b><span class="secondary" id="relayState">Set up. Check what country Pluto sees through it</span></span><button class="btn secondary small" type="button" id="relayCheck">Check</button></div>` : ""}
      ${r.lists.some((l) => l.url.startsWith("pluto://")) ? "" : `<div class="addon"><div class="addon-top"><span class="addon-logo">${ic("live")}</span><span class="grow"><b>Pluto TV (UK)</b><span class="addon-desc secondary">About 180 free channels with a guide: films, crime, reality, kids and more. Free and ad supported. Only works if this server is in the UK.</span></span><button class="btn primary small" type="button" id="lvPluto">${ic("plus")} Add</button></div></div>`}
      <form class="live-form" id="liveForm">
        <input id="lvName" placeholder="Name, like UK Freeview" autocomplete="off">
        <input id="lvUrl" placeholder="Playlist link (.m3u)" required spellcheck="false" autocapitalize="none" inputmode="url">
        <input id="lvEpg" placeholder="Guide link (XMLTV), leave empty for the free country guides" spellcheck="false" autocapitalize="none" inputmode="url" list="lvGuides">
        <datalist id="lvGuides">${(r.guides || []).map((g) => `<option value="${esc(g.url)}">${esc(g.name)}</option>`).join("")}</datalist>
        <label class="set-row" style="padding:4px 0"><span><b>On My Network</b><span class="secondary">For a TV server at home, lets Kino reach local addresses for this playlist</span></span><input type="checkbox" class="switch" id="lvLocal"></label>
        <div class="actions end"><button class="btn primary small" type="submit" id="lvGo">${ic("plus")} Add Playlist</button></div>
      </form><div class="form-err" id="lvErr" role="alert"></div>`;
  // Embed sources get there own card underneath so they're easy to find
  const ebox = $("#embedBody") || box;
  ebox.innerHTML = `<p class="secondary set-hint">For services that give you a JSON list of channels or events with a player page for each. Kino shows them on Live TV and opens their player in a locked down frame. If the list only has ids, add the player link with {id} where the id goes, like https://example.com/embed/{id}.</p>
      <div class="list">${(r.embeds || []).map((x) => `<div class="addon ${x.enabled ? "" : "off"}"><div class="addon-top"><span class="addon-logo">${ic("link")}</span>
          <span class="grow"><b>${esc(x.name)}</b><span class="addon-desc secondary">${esc(x.url)}${x.player ? `<br>Player: ${esc(x.player)}` : ""}</span></span>
          <input type="checkbox" class="switch" data-eon="${x.id}" ${x.enabled ? "checked" : ""} aria-label="Turn ${esc(x.name)} on or off"></div>
        ${x.error ? `<div class="note warn-text">${esc(x.error)}</div>` : ""}
        <div class="addon-foot"><span></span><div class="actions end"><button class="btn danger small" data-erm="${x.id}">${ic("trash")} Remove</button></div></div></div>`).join("")}</div>
      <form class="live-form" id="embForm">
        <input id="emName" placeholder="Name" autocomplete="off">
        <input id="emUrl" placeholder="List link (JSON)" required spellcheck="false" autocapitalize="none" inputmode="url">
        <input id="emPlayer" placeholder="Player link, like {base}/embed/{id} or {playerUrl}" spellcheck="false" autocapitalize="none" inputmode="url">
        <details class="emb-adv"><summary>Where things are in the JSON (optional)</summary>
          <p class="secondary set-hint">Kino finds these by itself most of the time. If not, say where the list is, like <b>data.events</b>, and which field is the title and the picture, like <b>channel_name</b> or <b>meta.logo</b>. In the player link any field of an item goes in curly brackets, <b>{channels.0.channel_id}</b> works too, and <b>{base}</b> is the list's own site.</p>
          <input id="emItems" placeholder="List is at, like data.events" spellcheck="false" autocapitalize="none">
          <input id="emTitle" placeholder="Title field, like channel_name" spellcheck="false" autocapitalize="none">
          <input id="emImage" placeholder="Picture field, like logo_url" spellcheck="false" autocapitalize="none"></details>
        <div class="actions end"><button class="btn secondary small" type="button" id="emTest">Test</button><button class="btn primary small" type="submit" id="emGo">${ic("plus")} Add Source</button></div>
      </form><div class="form-err" id="emErr" role="alert"></div><div id="emOut"></div>`;
  const emBody = () => ({ name: $("#emName").value, url: $("#emUrl").value, player: $("#emPlayer").value, items: $("#emItems").value, title_key: $("#emTitle").value, image_key: $("#emImage").value });
  $("#emTest").onclick = async () => {
    $("#emErr").textContent = ""; $("#emOut").innerHTML = `<span class="spin small"></span>`;
    try {
      const x = await api("/api/admin/embeds/test", emBody());
      $("#emOut").innerHTML = `<div class="emb-test"><b>${x.count} found</b>${x.items.map((it) => `<div class="li"><span class="grow">${esc(it.title)}<br><span class="secondary">${esc(it.player)}</span></span></div>`).join("")}
          <p class="secondary">Top of the JSON: ${esc(x.top.join(", "))}</p>${x.fields.length ? `<p class="secondary">Fields in an item: ${esc(x.fields.join(", "))}</p>` : ""}</div>`;
    } catch (er) { $("#emOut").innerHTML = ""; $("#emErr").textContent = er.message; }
  };
  $("#embForm").onsubmit = async (e) => {
    e.preventDefault();
    const go = $("#emGo"); go.disabled = true;
    try {
      const x = await api("/api/admin/embeds", emBody());
      toast(`Found ${x.count}, like ${x.sample.join(", ")}`, 5000);
      ME.features = null; drawLiveAdmin();
    } catch (er) { $("#emErr").textContent = er.message; go.disabled = false; }
  };
  $$("[data-eon]", ebox).forEach((c) => (c.onchange = async () => { await api(`/api/admin/embeds/${c.dataset.eon}`, { enabled: c.checked }, "PUT").catch(() => {}); ME.features = null; drawLiveAdmin(); }));
  $$("[data-erm]", ebox).forEach((b) => (b.onclick = async () => {
    if (!(await confirmSheet("Remove this source?", "Its row comes off Live TV for everyone.", "Remove"))) return;
    await api(`/api/admin/embeds/${b.dataset.erm}`, undefined, "DELETE").catch(() => {}); ME.features = null; drawLiveAdmin();
  }));
  $("#liveForm").onsubmit = async (e) => {
    e.preventDefault();
    const go = $("#lvGo"); go.disabled = true; go.innerHTML = `<span class="spin small"></span> Loading channels…`;
    try {
      const x = await api("/api/admin/live", { name: $("#lvName").value, url: $("#lvUrl").value, epg: $("#lvEpg").value, local: $("#lvLocal").checked });
      toast(x.error ? x.error : `${x.count} channels added, checking which work`, 5000);
      ME.features = null; S.SIDE_KEY = "";
      drawLiveAdmin();
    } catch (er) { $("#lvErr").textContent = er.message; go.disabled = false; go.innerHTML = `${ic("plus")} Add Playlist`; }
  };
  const rc = $("#relayCheck", box);
  if (rc) rc.onclick = async () => {
    rc.disabled = true; $("#relayState", box).textContent = "Checking…";
    try {
      const x = await api("/api/admin/live/relay");
      $("#relayState", box).textContent = x.error ? x.error : `Through the UK server Pluto sees ${x.relay}${x.relay === "GB" ? ", that's right" : ", it needs to be GB"}. This server on its own: ${x.direct || "unknown"}`;
    } catch (er) { $("#relayState", box).textContent = er.message; }
    rc.disabled = false;
  };
  $$("[data-lrel]", box).forEach((c) => (c.onchange = async () => { await api(`/api/admin/live/${c.dataset.lrel}`, { relay: c.checked }, "PUT").catch((er) => toast(er.message, 5000)); drawLiveAdmin(); }));
  const pl = $("#lvPluto", box);
  if (pl) pl.onclick = async () => {
    pl.disabled = true; pl.textContent = "Adding…";
    try {
      const x = await api("/api/admin/live", { url: "pluto://gb" });
      toast(x.error ? x.error : `${x.count} Pluto TV channels added, checking which work`, 6000);
      ME.features = null; S.SIDE_KEY = "";
      drawLiveAdmin();
    } catch (er) { toast(er.message, 6000); pl.disabled = false; pl.innerHTML = `${ic("plus")} Add`; }
  };
  $$("[data-lon]", box).forEach((c) => (c.onchange = async () => { await api(`/api/admin/live/${c.dataset.lon}`, { enabled: c.checked }, "PUT").catch(() => {}); ME.features = null; drawLiveAdmin(); }));
  $$("[data-lref]", box).forEach((b) => (b.onclick = async () => { b.disabled = true; try { await api(`/api/admin/live/${b.dataset.lref}/refresh`, {}); toast("Playlist updated"); } catch (er) { toast(er.message, 5000); } drawLiveAdmin(); }));
  $$("[data-lrm]", box).forEach((b) => (b.onclick = async () => {
    if (!(await confirmSheet("Remove this playlist?", "Its channels come off Live TV for everyone.", "Remove"))) return;
    await api(`/api/admin/live/${b.dataset.lrm}`, undefined, "DELETE").catch(() => {}); ME.features = null; drawLiveAdmin();
  }));
}

export async function drawAddons() {
  const box = $("#addonsBody");
  if (!box) return;
  let r;
  try { r = await api("/api/admin/addons"); } catch (e) { box.innerHTML = `<div class="err-note">${esc(e.message)}</div>`; return; }
  // Youtube style addons with nothing but search catalogs (youtubio without cookies or playlists) cant fill a Home row
  const vidType = (t) => !["movie", "series", "anime", "tv"].includes(t);
  const onlySearch = (a) => a.catalogs.some((c) => vidType(c.type)) && !a.catalogs.some((c) => vidType(c.type) && c.home);
  const uses = (u) => [u.catalogs && "Catalogs", u.meta && "Metadata", u.subtitles && "Subtitles", u.events && "Watch Activity"].filter(Boolean);
  box.innerHTML = `
      <p class="secondary set-hint">Paste the link to any Stremio addon, it ends with manifest.json. Kino uses their catalogs on Home and in Search, their metadata for matching, their subtitles in the player and their watch activity tracking.</p>
      <div class="list">${r.addons.map((a) => `<div class="addon ${a.enabled ? "" : "off"}">
        <div class="addon-top">
          <span class="addon-logo">${a.logo ? `<img src="${img(a.logo)}" alt="" data-fallback="hide">` : ic("puzzle")}</span>
          <span class="grow"><b>${esc(a.name)}</b> <span class="secondary">${esc(a.version ? "v" + a.version : "")}</span>
            ${a.description ? `<span class="addon-desc secondary">${esc(a.description)}</span>` : ""}</span>
          <input type="checkbox" class="switch" data-aon="${a.id}" ${a.enabled ? "checked" : ""} aria-label="Turn ${esc(a.name)} on or off">
        </div>
        <div class="addon-tags">${uses(a.uses).map((u) => `<span class="badge">${u}</span>`).join("")}${a.uses.streams ? `<span class="badge">Streams</span>` : ""}
          ${a.config_required ? `<span class="badge warn">Needs Setting Up</span>` : ""}</div>
        ${a.uses.streams ? `<label class="set-row"><span><b>Source Priority</b><span class="secondary">After your TorBox copies and sources that played fine before, Play tries this addon's sources before the rest. First goes before Second and so on</span></span>
          <select class="plain" data-aprio="${a.id}" aria-label="Source priority for ${esc(a.name)}">${[["0", "Normal"], ["1", "First"], ["2", "Second"], ["3", "Third"], ["4", "Fourth"]].map(([v, l]) => `<option value="${v}" ${Number(a.prio || 0) === Number(v) ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}
        ${a.uses.streams ? `<label class="set-row"><span><b>Play Directly</b><span class="secondary">Browsers fetch this addon's videos themselves instead of through the server. Takes the load off the server and the addon sees each viewer's own address, but it doesn't work if the addon ties links to one address, and the app on TVs and phones still goes through the server</span></span>
          <input type="checkbox" class="switch" data-adir="${a.id}" ${a.direct ? "checked" : ""} aria-label="Play ${esc(a.name)} directly"></label>` : ""}
        ${a.config_required ? `<div class="note">This addon has to be set up on its own website first. Press Configure, set it up, then install the new link it gives you and remove this one.</div>` : ""}
        ${onlySearch(a) ? `<div class="note">${ic("info")} This addon only has search catalogs, so its videos show up in Search but it has nothing to put on Home. In the addon's own settings add your cookies, a playlist or a channel as a catalog, then install the new link it gives you.</div>` : ""}
        <div class="addon-foot">
        ${a.catalogs.filter((c) => c.home).length ? `<details class="addon-cats"><summary>Home Shelves</summary>${a.catalogs.filter((c) => c.home).map((c) => `
          <label class="set-row"><span><b>${esc(c.name)}</b><span class="secondary">${c.type === "series" ? "TV Shows" : c.type === "movie" ? "Movies" : esc(c.type)}${c.problem ? ` · <span class="warn-text">${esc(c.problem)}, so it's not on Home</span>` : ""}</span></span>
          <input type="checkbox" class="switch" data-cat="${a.id}" data-key="${esc(c.key)}" ${c.shown ? "checked" : ""}></label>`).join("")}</details>` : "<span></span>"}
        <div class="actions end">${a.configure_url && /^https?:\/\//.test(a.configure_url) ? `<a class="btn secondary small" href="${esc(a.configure_url)}" target="_blank" rel="noopener noreferrer">Configure</a>` : ""}<button class="btn secondary small" data-aref="${a.id}">${ic("refresh")} Refresh</button>
          <button class="btn danger small" data-arm="${a.id}">${ic("trash")} Remove</button></div></div>
      </div>`).join("") || `<div class="secondary" style="padding:8px 0">No addons installed yet.</div>`}</div>
      <form class="ip-form addon-form" id="addonForm">
        <input id="addonUrl" placeholder="https://example.com/manifest.json" required spellcheck="false" autocapitalize="none" inputmode="url">
        <button class="btn primary small" type="submit" id="addonGo">${ic("plus")} Install</button>
      </form>
      <div class="form-err" id="addonErr" role="alert"></div>`;
  $("#addonForm").onsubmit = async (e) => {
    e.preventDefault();
    const b = $("#addonGo"); b.disabled = true; $("#addonErr").textContent = "";
    try { const x = await api("/api/admin/addons", { url: $("#addonUrl").value }); toast(`${x.name || "Addon"} installed`); ME.features = null; drawAddons(); }
    catch (er) { $("#addonErr").textContent = er.message; b.disabled = false; }
  };
  $$("[data-adir]", box).forEach((c) => (c.onchange = async () => {
    try { await api(`/api/admin/addons/${c.dataset.adir}`, { direct: c.checked }, "PUT"); toast(c.checked ? "Browsers play it directly" : "Back through the server"); } catch (er) { toast(er.message, 5000); c.checked = !c.checked; }
  }));
  $$("[data-aprio]", box).forEach((c) => (c.onchange = async () => {
    try { await api(`/api/admin/addons/${c.dataset.aprio}`, { prio: Number(c.value) }, "PUT"); toast(c.value === "0" ? "Back to the normal order" : `Its sources are tried ${["", "first", "second", "third", "fourth"][Number(c.value)]}`); } catch (er) { toast(er.message, 5000); }
  }));
  $$("[data-aon]", box).forEach((c) => (c.onchange = async () => {
    try { await api(`/api/admin/addons/${c.dataset.aon}`, { enabled: c.checked }, "PUT"); drawAddons(); } catch (er) { toast(er.message, 5000); }
  }));
  $$("[data-cat]", box).forEach((c) => (c.onchange = async () => {
    const id = c.dataset.cat;
    const hidden = $$(`[data-cat="${id}"]`, box).filter((x) => !x.checked).map((x) => x.dataset.key);
    try { await api(`/api/admin/addons/${id}`, { hidden }, "PUT"); toast(c.checked ? "Shelf shown on Home" : "Shelf hidden from Home"); } catch (er) { toast(er.message, 5000); }
  }));
  $$("[data-aref]", box).forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await api(`/api/admin/addons/${b.dataset.aref}`, { refresh: true }, "PUT"); toast("Addon refreshed"); drawAddons(); } catch (er) { toast(er.message, 5000); b.disabled = false; }
  }));
  $$("[data-arm]", box).forEach((b) => (b.onclick = async () => {
    const a = r.addons.find((x) => x.id === Number(b.dataset.arm));
    if (!(await confirmSheet(`Remove ${a.name}?`, "Its shelves, subtitles and metadata won't be used anymore. You can install it again later.", "Remove"))) return;
    try { await api(`/api/admin/addons/${a.id}`, undefined, "DELETE"); toast("Addon removed"); ME.features = null; drawAddons(); } catch (er) { toast(er.message, 5000); }
  }));
}

export function start_settings_admin() {
  document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (d && d.matches && d.id && d.matches("details.list-fold, details.set-fold")) { try { localStorage.setItem("kino-fold-" + d.id, d.open ? "1" : "0"); } catch (_) {} }
  }, true);
}
